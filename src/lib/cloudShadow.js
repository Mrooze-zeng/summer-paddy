import { windUniforms } from './materials.js';
import { TOD } from './palette.js';

// 云影：在地面、稻田、水面上缓缓移动的大片柔和阴影。
// 返回 1（阳光下）到约 0.66（云影里）的亮度系数。
export const CLOUD_SHADOW_GLSL = /* glsl */`
  uniform float uCsStrength;
  float csHash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }
  float csNoise(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(csHash(i), csHash(i + vec2(1, 0)), f.x), mix(csHash(i + vec2(0, 1)), csHash(i + vec2(1, 1)), f.x), f.y);
  }
  float cloudShadow(vec2 xz, float t){
    if (uCsStrength < 0.001) return 1.0;
    vec2 p = (xz - vec2(t * 1.8, t * 0.45)) * 0.011;   // 与云的飘动方向一致
    float n = csNoise(p) * 0.6 + csNoise(p * 2.3 + 7.1) * 0.28 + csNoise(p * 5.7 - 3.3) * 0.12;
    return 1.0 - smoothstep(0.54, 0.7, n) * uCsStrength;
  }
`;

// 给内置材质（如地形的 MeshLambertMaterial）注入云影（保留前序 onBeforeCompile 链）
export function withCloudShadow(material) {
  const prevCompile = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile && prevCompile !== material.onBeforeCompile) prevCompile.call(material, shader, renderer);
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uCsStrength = TOD.cloudShadow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCsXZ;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCsXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec2 vCsXZ;\n${CLOUD_SHADOW_GLSL}`)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb *= cloudShadow(vCsXZ, uTime);');
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey.call(material) + '_' : '') + 'cloudShadow';
  return material;
}
