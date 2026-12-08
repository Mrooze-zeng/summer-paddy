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
export const windUniforms = { uTime: { value: 0 } };

// 让树冠随风轻摆：在顶点着色器里按世界高度加一点偏移
// leaf：可选的 uniform 对象，控制树冠大小（季节落叶时缩到 0）
export function swaying(material, strength = 0.12, leaf = { value: 1 }) {
  const m = material.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uLeaf = leaf;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uLeaf;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed *= uLeaf;
        vec4 wp = modelMatrix * vec4(transformed, 1.0);
        float sway = sin(uTime * 1.3 + wp.x * 0.15 + wp.z * 0.1) + 0.5 * sin(uTime * 2.7 + wp.y);
        transformed.x += sway * ${strength.toFixed(3)} * max(wp.y - 1.5, 0.0) * 0.12;
        transformed.z += sway * ${(strength * 0.6).toFixed(3)} * max(wp.y - 1.5, 0.0) * 0.12;`);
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
// toon 明暗 + 暖色轮廓光（rim light），让角色从背景里“跳”出来
const charCache = new Map();
export function charToon(color, { rim = 0.45, side = THREE.FrontSide } = {}) {
  const key = `${color}|${rim}|${side}`;
  if (charCache.has(key)) return charCache.get(key);
  const m = new THREE.MeshToonMaterial({ color, gradientMap: TOON_GRADIENT, side });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float rimF = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
       outgoingLight += vec3(1.0, 0.82, 0.58) * pow(rimF, 3.0) * ${rim.toFixed(2)};
       #include <opaque_fragment>`,
    );
  };
  m.customProgramCacheKey = () => 'charToon' + rim;
  charCache.set(key, m);
  return m;
}

// 描边：沿法线外扩的背面网格（inverted hull），线条颜色是深棕而不是纯黑，更柔和
export const OUTLINE = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  uniforms: { uColor: { value: new THREE.Color('#3b2618') }, uWidth: { value: 0.011 } },
  vertexShader: /* glsl */`
    uniform float uWidth;
    void main(){
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vec3 n = normalize(normalMatrix * normal);
      // 线宽随距离略微补偿，远看也不会消失
      mv.xyz += n * uWidth * clamp(-mv.z * 0.12, 1.0, 3.0);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */`
    uniform vec3 uColor;
    void main(){
      gl_FragColor = vec4(uColor, 1.0);
      #include <colorspace_fragment>
    }`,
});

// 实例化网格用的摆动材质（白杨树冠）：按实例的世界位置决定相位，叶子沙沙地抖
export function swayingInstanced(material, strength = 0.1, leaf = { value: 1 }) {
  const m = material.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uLeaf = leaf;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uLeaf;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed *= uLeaf;
        #ifdef USE_INSTANCING
          vec3 ip = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          vec3 ip = vec3(0.0);
        #endif
        float ph = ip.x * 0.21 + ip.z * 0.17;
        float sway = sin(uTime * 1.4 + ph) + 0.35 * sin(uTime * 5.3 + ph * 3.0 + transformed.y * 2.0);
        float k = (transformed.y + 1.2) * ${strength.toFixed(3)};
        transformed.x += sway * k;
        transformed.z += sway * k * 0.5;`);
  };
  m.customProgramCacheKey = () => 'swayInst' + strength;
  return m;
}
