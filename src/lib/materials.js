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
export function swaying(material, strength = 0.12) {
  const m = material.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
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
