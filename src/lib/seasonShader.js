import { windUniforms } from './materials.js';
import { TOD, sunDir, PALETTE } from './palette.js';
import { SU } from './seasons.js';
import { CLOUD_SHADOW_GLSL } from './cloudShadow.js';
import { WU } from './weather.js';
import { SY } from './style.js';
import { getRampTexture } from './ramps.js';

// 积雪：平地和朝上的面先积雪，用噪声做出斑驳的边缘；海拔高于雪线的山顶常年覆雪
const SNOW_GLSL = /* glsl */`
  uniform float uSnow, uSnowLine;
  float snHash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float snNoise(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(snHash(i), snHash(i + vec2(1, 0)), f.x), mix(snHash(i + vec2(0, 1)), snHash(i + vec2(1, 1)), f.x), f.y);
  }
  float snowCover(vec3 wp, vec3 wn){
    if (uSnow <= 0.001 && wp.y < uSnowLine - 10.0) return 0.0;
    float n = snNoise(wp.xz * 0.35) * 0.6 + snNoise(wp.xz * 1.7) * 0.4;
    float flat_ = smoothstep(0.35, 0.85, wn.y);
    float ground = smoothstep(1.0 - uSnow, 1.15 - uSnow * 0.9, n * 0.55 + flat_ * 0.55);
    float peak = smoothstep(uSnowLine, uSnowLine + 16.0, wp.y + n * 10.0) * smoothstep(0.2, 0.6, wn.y);
    return clamp(max(ground * step(0.001, uSnow), peak), 0.0, 1.0);
  }
`;

const SNOW_COLOR = 'vec3(0.93, 0.95, 0.985)';

// 地形：Summer Afternoon 色带 (ramps.png) + 云影 + HSV 空气透视 + 季节枯黄与积雪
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
      uGreenShift: SU.greenShift,
      tRamp: { value: getRampTexture() },
      uSunDir: { value: sunDir },
      uDayTint: { value: PALETTE.foliageTint },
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
        uniform float uGreenShift;
        uniform sampler2D tRamp;
        uniform vec3 uSunDir;
        uniform vec3 uDayTint;
        varying float vGrass;
        varying vec3 vWPos;
        varying vec3 vWN;
        ${CLOUD_SHADOW_GLSL}
        ${SNOW_GLSL}
        float terrRampY(float idx){ return 1.0 - idx * 0.01 + 0.005; }
        vec3 rgb2hsvT(vec3 c){
          vec4 K=vec4(0.0,-1.0/3.0,2.0/3.0,-1.0);
          vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));
          vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r));
          float d=q.x-min(q.w,q.y); float e=1.0e-10;
          return vec3(abs(q.z+(q.w-q.y)/(6.0*d+e)),d/(q.x+e),q.x);
        }
        vec3 hsv2rgbT(vec3 c){
          vec3 rgb=clamp(abs(mod(c.x*6.0+vec3(0.0,4.0,2.0),6.0)-3.0)-1.0,0.0,1.0);
          return c.z*mix(vec3(1.0),rgb,c.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 tWN = normalize(vWN);
        float gLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 dryGrass = vec3(gLuma * 1.18, gLuma * 0.98, gLuma * 0.68);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(dryGrass, diffuseColor.rgb, uGreenShift) * uGrassTint, vGrass);
        float snowK = snowCover(vWPos, tWN);
        diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW_COLOR}, snowK);
        diffuseColor.rgb *= 1.0 - 0.3 * uWet * (1.0 - snowK);`)
      .replace('#include <opaque_fragment>', `
        #include <opaque_fragment>
        float shade = cloudShadow(vWPos.xz, uTime);
        vec3 baseShadeCol = gl_FragColor.rgb * mix(vec3(0.74, 0.88, 0.95), vec3(1.0), shade);
        float afBlend = uAfternoon * uGreenShift * (1.0 - snowK);
        if (afBlend > 0.001) {
          float albL = max(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)), 0.05);
          float litL = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
          float castLight = smoothstep(0.18, 0.92, clamp(litL / albL, 0.0, 1.5));
          float shadowCut = mix(0.46, 1.0, castLight);
          float sunDot = clamp(dot(tWN, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
          float rx = clamp(sunDot * shadowCut * mix(0.54, 1.0, shade), 0.02, 0.98);
          vec3 rGrass = vec3(0.0);
          if (vGrass > 0.001) {
            vec3 rGrassRamp = mix(texture2D(tRamp, vec2(rx, terrRampY(48.0))).rgb, texture2D(tRamp, vec2(rx, terrRampY(49.0))).rgb, snNoise(vWPos.xz * 0.14));
            rGrass = mix(rGrassRamp, vec3(0.525, 0.745, 0.580) * mix(0.50, 1.04, sunDot * shadowCut), 0.45);
            vec3 rDetail = mix(vec3(0.38, 0.62, 0.48), vec3(0.66, 0.82, 0.68), snNoise(vWPos.xz * 0.35 + 4.1));
            rGrass = mix(rGrass, rDetail * mix(0.52, 1.04, sunDot * shadowCut), smoothstep(0.55, 0.95, snNoise(vWPos.xz * 0.22)) * 0.30);
          }
          vec3 rRoad = vec3(0.0);
          if (vGrass < 0.999) {
            vec3 rSandRamp = texture2D(tRamp, vec2(rx, terrRampY(56.0))).rgb;
            vec3 rPath = mix(texture2D(tRamp, vec2(rx, terrRampY(50.0))).rgb, rSandRamp, 0.62);
            rRoad = mix(rPath, vec3(0.831, 0.745, 0.596) * mix(0.54, 1.02, sunDot * shadowCut), 0.48);
          }
          vec3 afCol = mix(rRoad, rGrass, vGrass);
          afCol *= shadowCut;
          afCol *= clamp(0.88 + (gLuma - 0.35) * 0.38, 0.78, 1.12);
          afCol *= uDayTint * (1.0 - 0.28 * uWet);
          gl_FragColor.rgb = mix(baseShadeCol, afCol, afBlend * 0.94);
        } else {
          gl_FragColor.rgb = baseShadeCol;
        }
        // Summer Afternoon HSV 空气透视（柔化远山饱和度而不糊黄色浓雾）
        float camDist = length(vWPos - cameraPosition);
        float hsvFog = clamp((camDist - 55.0) / 280.0, 0.0, 1.0) * (1.0 - snowK);
        if (hsvFog > 0.001) {
          vec3 hv = rgb2hsvT(gl_FragColor.rgb);
          hv.y = mix(hv.y, min(hv.y, 0.32), hsvFog * 0.85);
          hv.z = mix(hv.z, 0.62, hsvFog * 0.65);
          gl_FragColor.rgb = hsv2rgbT(hv);
        }`);
  };
  material.customProgramCacheKey = () => 'seasonTerrainRamp';
  return material;
}

// 普通物体（卵石、屋顶、路面等）：朝上的面积雪，可与 withCloudShadow 等其他 hook 组合（若传入缓存材质则先克隆防污染）
export function withSnow(srcMaterial, strength = 1) {
  const material = srcMaterial.userData?.sharedToon ? srcMaterial.clone() : srcMaterial;
  const prevCompile = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile && prevCompile !== material.onBeforeCompile) prevCompile.call(material, shader, renderer);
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
  material.customProgramCacheKey = () => (prevKey ? prevKey.call(material) + '_' : '') + 'snow' + strength;
  return material;
}
