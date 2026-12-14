import * as THREE from 'three';
import { sunDir, PALETTE, TOD } from './palette.js';
import { CLOUD_SHADOW_GLSL } from './cloudShadow.js';
import { SU } from './seasons.js';
import { WU } from './weather.js';
import { SY } from './style.js';
import { getRampTexture } from './ramps.js';

// 稻子和草地共用的叶片着色器：风、阵风稻浪、角色推开、逆光透光
const vertexShader = /* glsl */`
  attribute vec3 aOffset;
  attribute vec3 aParams;   // x: 旋转, y: 缩放, z: 随机值
  attribute float aT;       // 0 = 叶根, 1 = 叶尖
  uniform float uTime;
  uniform vec3 uPlayer;
  uniform vec2 uWindDir;
  uniform vec3 uSunDir;
  uniform float uStiff;
  uniform float uGlowMix;
  uniform float uGrow, uDensity, uDroop;   // 季节：高度、显示比例、下垂
  uniform float uWind;                     // 天气：风力倍数
  uniform float uStyle;                    // 画风：0 经典，1 插画
  uniform float uAfternoon;                // 午后画风：0..1
  varying float vT;
  varying float vHue;
  varying float vGust;
  varying float vBack;
  varying float vDepth;
  varying float vWorldY;
  varying vec2 vXZ;
  #include <fog_pars_vertex>
  void main(){
    float s = sin(aParams.x), c = cos(aParams.x);
    // 季节密度：随机值超过 uDensity 的那几丛直接隐藏（例如春天秧苗稀疏、冬天稻茬）
    if (aParams.z > uDensity) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec3 p = position * aParams.y;
    // 季节生长：高度按 uGrow 缩放；秋天稻穗沉，叶尖向外下垂
    float sf = clamp(uStyle + uAfternoon * 0.85, 0.0, 1.0);
    float tt = aT * aT;
    p.y *= uGrow * (1.0 + 0.18 * sf);   // 插画 / 午后风格：草更高更蓬
    p.xz *= 1.0 + 0.15 * sf;
    p.xz *= mix(0.6, 1.0, clamp(uGrow, 0.0, 1.0)) * (1.0 + uDroop * tt * 1.2);
    p.y -= uDroop * 0.3 * tt * aT * aParams.y * uGrow;
    p.xz = mat2(c, -s, s, c) * p.xz;
    vec3 world = aOffset + p;

    float phase = dot(aOffset.xz, uWindDir);
    // 大尺度阵风：一道道浪掠过田野
    float gust = sin(phase * 0.09 - uTime * 1.25) * 0.5 + 0.5;
    gust = pow(max(gust, 1e-4), 3.0) + 0.35 * (sin(phase * 0.23 + aOffset.x * 0.05 - uTime * 0.7) * 0.5 + 0.5);
    float flutter = sin(uTime * 3.1 + aOffset.x * 1.7 + aOffset.z * 1.3) * 0.06
                  + sin(uTime * 7.3 + aOffset.z * 2.9) * 0.03 * max(uWind - 1.0, 0.0);   // 大风时叶子抖得更碎
    float k = aT * aT;
    float wa = min(uWind, 2.2);
    float bend = k * (0.12 * wa + gust * 0.55 * mix(1.0, wa, 0.8) + flutter * wa) * uStiff * (1.0 + 0.3 * sf);   // 插画 / 午后风格：随风起伏更大更柔
    world.xz += uWindDir * bend;
    world.y -= bend * bend * 0.35;

    // 角色经过时向两侧分开
    vec2 d = world.xz - uPlayer.xz;
    float dist = length(d);
    float push = (1.0 - smoothstep(0.2, 1.5, dist)) * k * step(abs(uPlayer.y - aOffset.y), 2.5);
    world.xz += (d / max(dist, 0.001)) * push * 0.65;
    world.y -= push * 0.35;

    // 逆光：视线方向越接近太阳方向，叶片越透亮
    vec3 viewDiff = world - cameraPosition;
    vec3 viewDir = viewDiff / max(length(viewDiff), 1e-4);
    // 黄昏时太阳低，逆光范围更宽、过渡更柔和
    vBack = pow(max(dot(viewDir, uSunDir), 1e-4), mix(4.0, 1.8, uGlowMix));

    vT = aT; vHue = aParams.z; vGust = gust; vXZ = world.xz; vWorldY = world.y;
    vec4 mvPosition = viewMatrix * vec4(world, 1.0);
    vDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const fragmentShader = /* glsl */`
  uniform vec3 uBase, uMid, uTip, uSun, uGlow, uTint;
  uniform float uTime;
  uniform float uSnow;
  uniform float uGlowMix;
  uniform float uStyle;
  uniform float uAfternoon;
  uniform float uGreenShift;
  uniform sampler2D tRamp;
  varying vec2 vXZ;
  varying float vT;
  varying float vHue;
  varying float vGust;
  varying float vBack;
  varying float vDepth;
  varying float vWorldY;
  #include <fog_pars_fragment>
  ${CLOUD_SHADOW_GLSL}
  void main(){
    float sf = clamp(uStyle + uAfternoon * 0.65, 0.0, 1.0);
    vec3 col = mix(uBase, uMid, smoothstep(0.0, 0.52, vT));
    col = mix(col, uTip, smoothstep(0.48, 1.0, vT) * (0.45 + vHue * 0.5));
    col *= mix(0.86 + vHue * 0.24, 0.92 + vHue * 0.14, sf);
    col += uSun * vGust * vT * mix(0.24, 0.36, sf);  // 稻浪阳光高光波纹
    // 冷青深根部阴影 → 暖润受光叶尖，增强草丛立体层次
    col *= mix(vec3(0.38, 0.52, 0.52), vec3(1.04, 1.02, 0.94), smoothstep(0.0, 0.46, vT));
    col += uGlow * sf * 0.05 * vT;
    col = mix(col, vec3(0.92, 0.94, 0.97), uSnow * smoothstep(0.25, 0.95, vT) * (0.55 + vHue * 0.3)); // 冬天叶尖积雪
    // 冬天冰面(-0.12)接壤处压暗接触阴影，避免枯稻茬看起来浮在雪面上
    if (uSnow > 0.05) {
      float iceContact = mix(0.55, 1.0, smoothstep(-0.14, -0.02, vWorldY));
      col *= mix(1.0, iceContact, uSnow);
    }
    // 逆光透光与云影明暗对比（云影下偏冷青）
    float shade = cloudShadow(vXZ, uTime);
    col *= mix(vec3(0.76, 0.90, 0.96), vec3(1.0), shade) * uTint;
    float tipGlow = pow(max(vT, 1e-4), 1.6) * vBack * smoothstep(0.75, 1.0, shade);
    float g = tipGlow * (0.6 + vGust * 0.6) * smoothstep(0.5, 6.0, vDepth);
    col *= 1.0 - clamp(g, 0.0, 1.0) * uGlowMix * 0.7;
    col += uGlow * g;
    if (uAfternoon > 0.001 && uGreenShift > 0.001) {
      float rampID = 58.0 + step(0.75, vHue);
      float rampY = 1.0 - rampID * 0.01 + 0.005;
      float rx = clamp(mix(0.28, 0.98, shade * (0.38 + 0.62 * vT)) + vGust * 0.14, 0.05, 0.98);
      vec3 rCol = texture2D(tRamp, vec2(rx, rampY)).rgb;
      rCol *= mix(0.86, 1.32, smoothstep(0.0, 0.72, vT));
      rCol *= (0.90 + vHue * 0.16) * uTint;
      rCol += uGlow * g * 0.65;
      col = mix(col, rCol, uAfternoon * uGreenShift * (1.0 - uSnow));
    }
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

export function createFoliageMaterial({ stiff = 1, kind = 'rice' } = {}) {
  const material = new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    vertexShader,
    fragmentShader,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uPlayer: { value: new THREE.Vector3(0, -99, 0) },
        uWindDir: { value: new THREE.Vector2(0.8, 0.6).normalize() },
        uStiff: { value: stiff },
      },
    ]),
  });
  // UniformsUtils.merge 会复制对象，所以随时间段变化的共享值要在合并之后再挂上去
  Object.assign(material.uniforms, {
    uSunDir: { value: sunDir },
    uSun: { value: PALETTE.foliageSun },
    uGlow: { value: PALETTE.foliageGlow },
    uTint: { value: PALETTE.foliageTint },
    uCsStrength: TOD.cloudShadow,
    uGlowMix: TOD.glowMix,
    // 颜色、高度、密度、下垂都来自当前季节（稻田 / 草地 / 芦苇各一套）
    ...SU[kind],
    uSnow: SU.snow,
    uWind: WU.wind,
    uStyle: SY.k,
    uAfternoon: SY.a,
    uGreenShift: SU.greenShift,
    tRamp: { value: getRampTexture() },
  });
  return material;
}

// 一丛叶片：blades 片向外弯曲的细长叶
export function buildBladeCluster({ blades = 7, segs = 3, height = 1, width = 0.05, lean = 0.22 }) {
  const positions = [], ts = [], indices = [];
  let base = 0;
  for (let b = 0; b < blades; b++) {
    const ang = (b / blades) * Math.PI * 2 + (b % 2) * 0.4;
    const ln = lean + (b % 3) * 0.1;
    const h = height * (1.0 + ((b * 37) % 5) * 0.09);
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const sx = -dz, sz = dx;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const out = ln * t * t * h;
      const y = h * t - out * 0.25;
      const ww = width * (1 - t * 0.9);
      const cx = dx * out, cz = dz * out;
      positions.push(cx + sx * ww, y, cz + sz * ww, cx - sx * ww, y, cz - sz * ww);
      ts.push(t, t);
    }
    for (let s = 0; s < segs; s++) {
      const i = base + s * 2;
      indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
    base += (segs + 1) * 2;
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aT', new THREE.Float32BufferAttribute(ts, 1));
  geo.setIndex(indices);
  return geo;
}
