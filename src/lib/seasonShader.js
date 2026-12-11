import { windUniforms } from './materials.js';
import { TOD } from './palette.js';
import { SU } from './seasons.js';
import { CLOUD_SHADOW_GLSL } from './cloudShadow.js';
import { WU } from './weather.js';
import { SY } from './style.js';

// 积雪：平地和朝上的面先积雪，用噪声做出斑驳的边缘；海拔高于雪线的山顶常年覆雪
const SNOW_GLSL = /* glsl */`
  uniform float uSnow, uSnowLine;
  float snHash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float snNoise(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(snHash(i), snHash(i + vec2(1, 0)), f.x), mix(snHash(i + vec2(0, 1)), snHash(i + vec2(1, 1)), f.x), f.y);
  }
  float snowCover(vec3 wp, vec3 wn){
    float n = snNoise(wp.xz * 0.35) * 0.6 + snNoise(wp.xz * 1.7) * 0.4;
    float flat_ = smoothstep(0.35, 0.85, wn.y);
    float ground = smoothstep(1.0 - uSnow, 1.15 - uSnow * 0.9, n * 0.55 + flat_ * 0.55);
    float peak = smoothstep(uSnowLine, uSnowLine + 16.0, wp.y + n * 10.0) * smoothstep(0.2, 0.6, wn.y);
    return clamp(max(ground * step(0.001, uSnow), peak), 0.0, 1.0);
  }
`;

const SNOW_COLOR = 'vec3(0.93, 0.95, 0.985)';

// 地形：云影 + 草地季节色调（只作用于 aGrass = 1 的草地部分）+ 积雪
export function withSeasonTerrain(material) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uTime: windUniforms.uTime,
      uCsStrength: TOD.cloudShadow,
      uGrassTint: SU.grassTint,
      uSnow: SU.snow,
      uSnowLine: SU.snowLine,
      uWet: WU.wet,
      uAfternoon: SY.a,
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGrass;\nvarying float vGrass;\nvarying vec3 vWPos;\nvarying vec3 vWN;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWN = normalize(mat3(modelMatrix) * objectNormal);
        vGrass = aGrass;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        uniform vec3 uGrassTint;
        uniform float uWet;
        uniform float uAfternoon;
        varying float vGrass;
        varying vec3 vWPos;
        varying vec3 vWN;
        ${CLOUD_SHADOW_GLSL}
        ${SNOW_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(vec3(1.0), uGrassTint, vGrass);
        float snowK = snowCover(vWPos, normalize(vWN));
        if (uAfternoon > 0.001) {
          float grain = (snNoise(vWPos.xz * 2.4) - 0.5) * 0.09;
          vec3 afGrass = vec3(diffuseColor.r * 0.72 + 0.02, diffuseColor.g * 0.98 + 0.02, max(diffuseColor.b, diffuseColor.g * 0.58) + 0.03);
          vec3 afDirt = vec3(diffuseColor.r * 1.18 + 0.08, diffuseColor.g * 1.08 + 0.06, diffuseColor.b * 0.96 + 0.04);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(afDirt, afGrass, vGrass) * (1.0 + grain), uAfternoon * (1.0 - snowK) * 0.88);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW_COLOR}, snowK);
        diffuseColor.rgb *= 1.0 - 0.3 * uWet * (1.0 - snowK);   // 淋湿的地面颜色更深`)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb *= cloudShadow(vWPos.xz, uTime);');
  };
  material.customProgramCacheKey = () => 'seasonTerrain';
  return material;
}

// 普通物体（卵石、屋顶等）：朝上的面积雪
export function withSnow(material, strength = 1) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uSnow: SU.snow, uSnowLine: SU.snowLine });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWN;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          vWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vWN = normalize(mat3(modelMatrix) * objectNormal);
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWN;\n${SNOW_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW_COLOR}, snowCover(vWPos, normalize(vWN)) * ${strength.toFixed(2)});`);
  };
  material.customProgramCacheKey = () => 'snow' + strength;
  return material;
}
