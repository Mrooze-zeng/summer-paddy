import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getRiverPath, buildRibbon, roadQuery, RIVER, ROAD } from '../lib/corridor.js';
import { heightAt, outsideField, fbm } from '../lib/world.js';
import { PALETTE, TOD, sunDir, mulberry } from '../lib/palette.js';
import { CLOUD_SHADOW_GLSL } from '../lib/cloudShadow.js';
import { buildTiles } from '../lib/chunks.js';
import { FoliageField } from './FoliageField.jsx';
import { SU } from '../lib/seasons.js';
import { WU } from '../lib/weather.js';
import { withSnow } from '../lib/seasonShader.js';
import { SY } from '../lib/style.js';
import { useModelPack } from '../lib/models.js';

// ---------- 河水：顺流移动的波纹、天空倒影、岸边白沫，浅处能看见河底卵石 ----------
const vertexShader = /* glsl */`
  varying vec2 vUv;
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main(){
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vec4 mvPosition = viewMatrix * w;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const fragmentShader = /* glsl */`
  uniform float uTime;
  uniform vec3 uSunDir, uZenith, uMid, uHorizon, uSun, uMud;
  uniform float uIce;
  uniform float uRain;
  uniform float uAfternoon;
  varying vec2 vUv;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  ${CLOUD_SHADOW_GLSL}
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y);
  }
  // 沿水流方向（uv.y 增大 = 下游）拉长、滚动的波纹
  float wave(vec2 q){
    return n(q * vec2(5.0, 0.9) + vec2(0.0, -uTime * 1.3)) + 0.5 * n(q * vec2(11.0, 2.3) + vec2(3.1, -uTime * 2.1));
  }
  void main(){
    vec2 q = vec2(vUv.x, vUv.y * 0.5);
    float e = 0.02;
    float a = wave(q);
    vec3 N = normalize(vec3((a - wave(q + vec2(e, 0.0))) * 0.5, 1.0, (a - wave(q + vec2(0.0, e))) * 0.25));
    vec3 vDiff = cameraPosition - vWorld;
    vec3 V = vDiff / max(length(vDiff), 1e-4);
    vec3 R = reflect(-V, N);
    float fres = pow(max(1.0 - max(dot(N, V), 0.0), 1e-4), 3.0);
    vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.18, R.y));
    sky = mix(sky, uZenith, smoothstep(0.12, 0.7, R.y));
    vec3 deep = uMud * vec3(0.85, 1.02, 1.06);
    vec3 col = mix(deep, sky * mix(vec3(1.0, 0.96, 0.9), vec3(0.92, 0.98, 1.0), uAfternoon), 0.28 + fres * 0.58);
    float shade = cloudShadow(vWorld.xz, uTime);
    col *= mix(1.0, shade, 0.55);
    float waveGlint = smoothstep(1.10, 1.30, a) * (1.0 - uIce);
    col += vec3(0.95, 0.98, 1.0) * waveGlint * 0.22 * uAfternoon * shade;
    col += uSun * pow(max(dot(R, uSunDir), 1e-4), 160.0) * mix(2.4, 0.32, uAfternoon) * smoothstep(0.8, 1.0, shade);
    // 岸边的细碎白沫
    float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
    float foam = smoothstep(0.16, 0.02, edge) * smoothstep(0.45, 0.75, n(vec2(vUv.x * 30.0, vUv.y * 2.0 - uTime * 1.5)));
    col = mix(col, vec3(0.95, 0.93, 0.88) * (0.6 + 0.4 * shade), foam * 0.6);

    // 下雨：水面上此起彼伏的小涟漪
    if (uRain > 0.01) {
      vec2 rp = vWorld.xz * 1.6;
      for (int L = 0; L < 2; L++) {
        vec2 q = rp + float(L) * 0.5;
        vec2 cell = floor(q), fr = fract(q) - 0.5;
        float rh = h(cell + float(L) * 13.0);
        float tt = fract(uTime * 0.9 + rh);
        vec2 c0 = (vec2(h(cell + 3.1), h(cell + 7.7)) - 0.5) * 0.5;
        float rr = length(fr - c0);
        float ring = smoothstep(0.04, 0.0, abs(rr - tt * 0.45)) * (1.0 - tt) * step(rh, uRain);
        col += vec3(0.55, 0.6, 0.68) * ring * 0.4 * (1.0 - uIce);
      }
    }
    // 冬天两岸结冰，只有河心还在流（春夏秋 uIce == 0 时跳过冰面噪声）
    float frozen = 0.0;
    if (uIce > 0.001) {
      vec2 ip = vWorld.xz;
      float crack = smoothstep(0.035, 0.0, abs(n(ip * 0.9) - 0.5)) + smoothstep(0.03, 0.0, abs(n(ip * 2.3 + 5.0) - 0.5)) * 0.6;
      vec3 ice = mix(vec3(0.70, 0.80, 0.88), vec3(0.88, 0.93, 0.97), n(ip * 0.25));
      ice -= crack * 0.12;
      ice = mix(ice, vec3(0.94, 0.95, 0.98), smoothstep(0.5, 0.72, n(ip * 0.18 + 3.0)));
      ice *= 0.75 + 0.25 * shade;
      frozen = uIce * smoothstep(0.62, 0.38, edge + (n(ip * 0.6) - 0.5) * 0.15);
      col = mix(col, ice, frozen);
    }
    // 中间深、两岸浅且更透明
    float alpha = mix(mix(0.45, 0.9, smoothstep(0.0, 0.4, edge)), 1.0, frozen);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

export function RiverWater() {
  const { geometry, material } = useMemo(() => {
    const w = RIVER.half + 0.45;
    const geometry = buildRibbon(getRiverPath(), [-w, -w / 2, 0, w / 2, w], { yOffset: 0 });
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      vertexShader,
      fragmentShader,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
    });
    Object.assign(material.uniforms, {
      uSunDir: { value: sunDir },
      uZenith: { value: PALETTE.zenith },
      uMid: { value: PALETTE.skyMid },
      uHorizon: { value: PALETTE.horizon },
      uSun: { value: PALETTE.sun },
      uMud: { value: PALETTE.waterMud },
      uCsStrength: TOD.cloudShadow,
      uIce: SU.ice,
      uRain: WU.rain,
      uAfternoon: SY.a,
    });
    return { geometry, material };
  }, []);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  useFrame(({ clock }) => { material.uniforms.uTime.value = clock.elapsedTime; });
  return <mesh geometry={geometry} material={material} renderOrder={1} />;
}

// 在河道附近（离原点 maxR 以内）沿河随机取点
function* riverSamples(rand, perMeter, maxR, dMin, dMax) {
  const path = getRiverPath();
  for (let i = 0; i < path.xs.length - 1; i++) {
    if (Math.hypot(path.xs[i], path.zs[i]) > maxR) continue;
    const tx = path.xs[i + 1] - path.xs[i], tz = path.zs[i + 1] - path.zs[i];
    const l = Math.hypot(tx, tz) || 1;
    const nx = tz / l, nz = -tx / l;
    const count = Math.round(perMeter * l * (0.7 + rand() * 0.6));
    for (let k = 0; k < count; k++) {
      const t = rand();
      const side = rand() < 0.5 ? -1 : 1;
      const d = dMin + rand() * (dMax - dMin);
      yield { x: path.xs[i] + tx * t + nx * d * side, z: path.zs[i] + tz * t + nz * d * side, d };
    }
  }
}

// ---------- 鹅卵石河沿（Blender 有机鹅卵石几何 + 冬天积雪）----------
const PEBBLE_COLORS = ['#b9b3a5', '#a49c8c', '#cfc8b8', '#8e8a80', '#c2ab8e', '#9fa3a0', '#d8d2c4'];

export function Pebbles({ max = 7000 }) {
  const pack = useModelPack('models/foliage_props.bin');
  const ref = useRef();
  const pebbleMat = useMemo(() => withSnow(new THREE.MeshLambertMaterial(), 0.8), []);
  useEffect(() => () => pebbleMat.dispose(), [pebbleMat]);
  useLayoutEffect(() => {
    if (!pack || !ref.current) return;
    const rand = mulberry(4040);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    let n = 0;
    for (const pt of riverSamples(rand, 7, 300, RIVER.half - 1.0, RIVER.half + 2.3)) {
      if (n >= max) break;
      if (roadQuery(pt.x, pt.z).d < ROAD.half + 0.5) continue;
      const r = 0.07 + Math.pow(rand(), 2.5) * 0.28;
      q.setFromEuler(e.set((rand() - 0.5) * 0.3, rand() * 6, (rand() - 0.5) * 0.3));
      s.set(r * (1 + rand() * 0.5), r * (0.4 + rand() * 0.25), r);
      p.set(pt.x, heightAt(pt.x, pt.z) + s.y * 0.35, pt.z);
      ref.current.setMatrixAt(n, m.compose(p, q, s));
      ref.current.setColorAt(n, c.set(PEBBLE_COLORS[Math.floor(rand() * PEBBLE_COLORS.length)]).multiplyScalar(0.85 + rand() * 0.3));
      n++;
    }
    ref.current.count = n;
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [max, pack]);
  if (!pack) return null;
  return (
    <instancedMesh ref={ref} args={[pack.pebble, pebbleMat, max]} receiveShadow castShadow={false} />
  );
}

// ---------- 芦苇：细长的叶 + 顶端蓬松下垂的穗 ----------
// stems：茎数，plumes：几根茎带穗，strands：每个穗几缕，segs：每段的节数（远处的芦苇用更简化的版本）
function buildReedCluster({ stems = 4, plumes = 2, strands = 6, segs = 4, width = 0.022 } = {}) {
  const positions = [], ts = [], indices = [];
  const strip = (pts, width) => {
    const base = positions.length / 3;
    pts.forEach(([x, y, z, t], i) => {
      const w = width * (1 - (i / (pts.length - 1)) * 0.7);
      positions.push(x - w, y, z, x + w, y, z);
      ts.push(t, t);
    });
    for (let i = 0; i < pts.length - 1; i++) {
      const a = base + i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  };
  const rot = (x, z, a) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];
  // 茎和叶：aT 只到 0.8，保持绿色；穗：aT 0.85～1，颜色走向米白
  for (let b = 0; b < stems; b++) {
    const ang = (b / stems) * Math.PI * 2 + b * 0.7;
    const h = 1.7 + (b % 2) * 0.45;
    const pts = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const [x, z] = rot(0.12 * t * t, 0, ang);
      pts.push([x, h * t, z, t * 0.8]);
    }
    strip(pts, width);
    if (b < plumes) {
      // 穗：从茎顶垂下来的几缕
      for (let k = 0; k < strands; k++) {
        const a2 = ang + (k - (strands - 1) / 2) * 0.35 * (6 / strands);
        const top = pts[pts.length - 1];
        const plume = [];
        const ps = Math.max(1, segs - 1);
        for (let s = 0; s <= ps; s++) {
          const t = s / ps;
          const [dx, dz] = rot((0.12 + (k % 3) * 0.04) * t, 0, a2);
          plume.push([top[0] + dx, top[1] + 0.03 + t * 0.12 - t * t * (0.22 + (k % 2) * 0.08), top[2] + dz, 0.86 + t * 0.14]);
        }
        strip(plume, width);
      }
    }
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aT', new THREE.Float32BufferAttribute(ts, 1));
  geo.setIndex(indices);
  return geo;
}

// 芦苇：近处完整（4 茎 2 穗），中距离简化，远处只剩 2 茎 1 穗
const REED_LODS = () => [
  { geometry: buildReedCluster(), dist: 30 },
  { geometry: buildReedCluster({ stems: 3, plumes: 2, strands: 4, segs: 3, width: 0.028 }), dist: 80 },
  { geometry: buildReedCluster({ stems: 2, plumes: 1, strands: 3, segs: 2, width: 0.04 }), dist: Infinity },
];
const reedKeep = (d) => Math.min(1, Math.max(0.4, 1.3 - d / 140));

export function Reeds({ density = 40 }) {
  const data = useMemo(() => {
    const rand = mulberry(2468);
    const offsets = [], params = [];
    // 河两岸各一条芦苇带，浅水边也有一些；用噪声做出一丛一丛的疏密
    for (const pt of riverSamples(rand, density, 280, RIVER.half - 0.6, RIVER.half + 7.5)) {
      if (pt.d > RIVER.half + 0.2 && pt.d < RIVER.half + 2.0 && rand() < 0.8) continue; // 卵石滩上稀疏
      if (fbm(pt.x * 0.07, pt.z * 0.07, 3) < 0.36) continue;
      if (roadQuery(pt.x, pt.z).d < ROAD.half + 1.6) continue;
      if (outsideField(pt.x, pt.z) < 1) continue;
      offsets.push(pt.x, heightAt(pt.x, pt.z) - 0.05, pt.z);
      params.push(rand() * Math.PI * 2, 0.8 + rand() * 0.45, rand());
    }
    return buildTiles(offsets, params, { tile: 36, lods: REED_LODS(), height: 3, seed: 9 });
  }, [density]);
  // 颜色随季节变化（lib/seasons.js）
  return <FoliageField name="reeds" data={data} kind="reeds" stiff={1.35} keep={reedKeep} />;
}
