import * as THREE from 'three';
import { TOON_RAMP, CHAR_RAMP, onStyleOutline } from './style.js';

// 卡通明暗渐变：由画风系统管理（经典 = 三阶色块，插画 = 柔和过渡），切换画风时原地改写
export const TOON_GRADIENT = TOON_RAMP;

const cache = new Map();
export function toon(color, opts = {}) {
  const cKey = color?.isColor ? '#' + color.getHexString() : String(color);
  const key = cKey + JSON.stringify(opts);
  if (!cache.has(key)) {
    const m = new THREE.MeshToonMaterial({ color, gradientMap: TOON_GRADIENT, ...opts });
    m.userData.sharedToon = true;
    cache.set(key, m);
  }
  return cache.get(key);
}

// 全局风场时间（由 <Scene> 每帧更新），供树冠摆动等材质共享
export const windUniforms = { uTime: { value: 0 }, uWindAmp: { value: 1 } };   // uWindAmp 由天气系统每帧同步

// 让树冠随风轻摆：在顶点着色器里按世界高度加一点偏移
// leaf：可选的 uniform 对象，控制树冠大小（季节落叶时缩到 0）
export function swaying(material, strength = 0.12, leaf = { value: 1 }) {
  const m = material.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uLeaf = leaf;
    shader.uniforms.uWindAmp = windUniforms.uWindAmp;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uLeaf;\nuniform float uWindAmp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed *= uLeaf;
        // 实例化网格：用实例矩阵算世界坐标，偏移量除以实例缩放，摆幅和普通网格一致
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          float invS = 1.0 / max(length(instanceMatrix[0].xyz), 0.001);
        #else
          vec4 wp = modelMatrix * vec4(transformed, 1.0);
          float invS = 1.0;
        #endif
        float sway = sin(uTime * 1.3 + wp.x * 0.15 + wp.z * 0.1) + 0.5 * sin(uTime * 2.7 + wp.y);
        float amp = sway * uWindAmp * max(wp.y - 1.5, 0.0) * 0.12 * invS;
        transformed.x += amp * ${strength.toFixed(3)};
        transformed.z += amp * ${(strength * 0.6).toFixed(3)};`);
  };
  m.customProgramCacheKey = () => 'sway' + strength;
  return m;
}


// ---------- 角色材质 ----------
// 柔和的明暗渐变（线性插值、暗部抬亮），比三阶色块更像手绘插画，不会显得生硬
export const SOFT_GRADIENT = CHAR_RAMP;

// 柔和明暗 + 暖色漫反射补光（暗部不发灰）+ 宽而淡的轮廓光
const charCache = new Map();
export function charToon(color, { rim = 0.22, side = THREE.FrontSide, vertexColors = false } = {}) {
  const key = `${color}|${rim}|${side}|${vertexColors ? 1 : 0}`;
  if (charCache.has(key)) return charCache.get(key);
  const m = new THREE.MeshToonMaterial({ color, gradientMap: SOFT_GRADIENT, side, vertexColors });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float rimF = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
       outgoingLight += diffuseColor.rgb * vec3(0.10, 0.07, 0.04);                       // 暖色补光
       outgoingLight += vec3(1.0, 0.86, 0.66) * smoothstep(0.45, 1.0, rimF) * ${rim.toFixed(2)};
       #include <opaque_fragment>`,
    );
  };
  m.customProgramCacheKey = () => 'charToonSoft' + rim;
  charCache.set(key, m);
  return m;
}

// 描边：沿法线外扩的背面网格（inverted hull）。
// 线条用部件本身颜色的深色版本，而不是统一的深棕，所以更柔和、不显得像贴了黑边
const outlineCache = new Map();
const OUTLINE_VERT = /* glsl */`
  uniform float uWidth;
  void main(){
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normal);
    mv.xyz += n * uWidth * clamp(-mv.z * 0.1, 1.0, 2.2);   // 远看略加粗，不会消失
    gl_Position = projectionMatrix * mv;
  }`;
const OUTLINE_FRAG = /* glsl */`
  uniform vec3 uColor;
  void main(){
    gl_FragColor = vec4(uColor, 1.0);
    #include <colorspace_fragment>
  }`;
const HIDDEN_OUTLINE_MAT = new THREE.MeshBasicMaterial({ visible: false });
export function outlineFor(color, width = 0.0065) {
  let outlineFactor = 0;
  onStyleOutline((k) => { outlineFactor = k; });
  if (outlineFactor <= 0.01) return HIDDEN_OUTLINE_MAT;

  const cKey = color?.isColor ? '#' + color.getHexString() : String(color);
  const key = cKey + '|' + width;
  if (outlineCache.has(key)) return outlineCache.get(key);
  const c = new THREE.Color(color);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, hsl.s * 0.9 + 0.1), hsl.l * 0.42);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { uColor: { value: c }, uWidth: { value: width } },
    vertexShader: OUTLINE_VERT,
    fragmentShader: OUTLINE_FRAG,
  });
  onStyleOutline((k) => {
    m.uniforms.uWidth.value = width * k;
    m.visible = k > 0.01;
  });   // 插画风格下描边变细，午后风格下隐藏描边
  outlineCache.set(key, m);
  return m;
}

// 实例化网格用的摆动材质（白杨树冠）：按实例的世界位置决定相位，叶子沙沙地抖
export function swayingInstanced(material, strength = 0.1, leaf = { value: 1 }) {
  const m = material.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uLeaf = leaf;
    shader.uniforms.uWindAmp = windUniforms.uWindAmp;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uLeaf;\nuniform float uWindAmp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed *= uLeaf;
        #ifdef USE_INSTANCING
          vec3 ip = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          vec3 ip = vec3(0.0);
        #endif
        float ph = ip.x * 0.21 + ip.z * 0.17;
        float sway = sin(uTime * 1.4 + ph) + 0.35 * sin(uTime * 5.3 + ph * 3.0 + transformed.y * 2.0);
        float k = (transformed.y + 1.2) * ${strength.toFixed(3)} * uWindAmp;
        transformed.x += sway * k;
        transformed.z += sway * k * 0.5;`);
  };
  m.customProgramCacheKey = () => 'swayInst' + strength;
  return m;
}
