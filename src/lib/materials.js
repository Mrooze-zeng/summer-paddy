import * as THREE from 'three';

// 三阶色调的渐变贴图：让模型呈现插画式的柔和明暗分层
export const TOON_GRADIENT = (() => {
  const data = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
})();

const cache = new Map();
export function toon(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!cache.has(key)) {
    cache.set(key, new THREE.MeshToonMaterial({ color, gradientMap: TOON_GRADIENT, ...opts }));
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
        vec4 wp = modelMatrix * vec4(transformed, 1.0);
        float sway = sin(uTime * 1.3 + wp.x * 0.15 + wp.z * 0.1) + 0.5 * sin(uTime * 2.7 + wp.y);
        transformed.x += sway * uWindAmp * ${strength.toFixed(3)} * max(wp.y - 1.5, 0.0) * 0.12;
        transformed.z += sway * uWindAmp * ${(strength * 0.6).toFixed(3)} * max(wp.y - 1.5, 0.0) * 0.12;`);
  };
  m.customProgramCacheKey = () => 'sway' + strength;
  return m;
}

// 让小飞虫朝向水平运动方向（只用水平分量，避免垂直运动时 lookAt 产生 NaN）
export function faceHeading(obj, prevPos) {
  const dx = obj.position.x - prevPos.x, dz = obj.position.z - prevPos.z;
  if (dx * dx + dz * dz < 1e-8) return;
  obj.rotation.set(0, Math.atan2(dx, dz), 0);
}

// ---------- 角色材质 ----------
// 柔和的明暗渐变（线性插值、暗部抬亮），比三阶色块更像手绘插画，不会显得生硬
export const SOFT_GRADIENT = (() => {
  const n = 32, data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    // 暗部 0.68 → 亮部 1.0，中间一段柔和过渡，保留一点插画式的分界
    const s = t < 0.35 ? 0 : t > 0.65 ? 1 : (t - 0.35) / 0.3;
    const v = Math.round(255 * (0.68 + 0.32 * s * s * (3 - 2 * s)));
    data.set([v, v, v, 255], i * 4);
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
})();

// 柔和明暗 + 暖色漫反射补光（暗部不发灰）+ 宽而淡的轮廓光
const charCache = new Map();
export function charToon(color, { rim = 0.22, side = THREE.FrontSide } = {}) {
  const key = `${color}|${rim}|${side}`;
  if (charCache.has(key)) return charCache.get(key);
  const m = new THREE.MeshToonMaterial({ color, gradientMap: SOFT_GRADIENT, side });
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
export function outlineFor(color, width = 0.0065) {
  const key = color + '|' + width;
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
  outlineCache.set(key, m);
  return m;
}
// 兼容旧代码：默认的深棕描边
export const OUTLINE = outlineFor('#8a6a50');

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
