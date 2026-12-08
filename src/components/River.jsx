import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getRiverPath, buildRibbon, riverQuery, roadQuery, RIVER, ROAD } from '../lib/corridor.js';
import { heightAt, outsideField, fbm } from '../lib/world.js';
import { PALETTE, TOD, sunDir, mulberry } from '../lib/palette.js';
import { CLOUD_SHADOW_GLSL } from '../lib/cloudShadow.js';
import { createFoliageMaterial, setInstances } from '../lib/foliage.js';
import { store } from '../store.js';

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
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 R = reflect(-V, N);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.18, R.y));
    sky = mix(sky, uZenith, smoothstep(0.12, 0.7, R.y));
    vec3 deep = uMud * vec3(0.8, 1.05, 1.0);
    vec3 col = mix(deep, sky * vec3(1.0, 0.96, 0.9), 0.25 + fres * 0.6);
    float shade = cloudShadow(vWorld.xz, uTime);
    col *= mix(1.0, shade, 0.6);
    col += uSun * pow(max(dot(R, uSunDir), 0.0), 160.0) * 2.6 * smoothstep(0.8, 1.0, shade);
    // 岸边的细碎白沫
    float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
    float foam = smoothstep(0.16, 0.02, edge) * smoothstep(0.45, 0.75, n(vec2(vUv.x * 30.0, vUv.y * 2.0 - uTime * 1.5)));
    col = mix(col, vec3(0.95, 0.93, 0.88) * (0.6 + 0.4 * shade), foam * 0.6);
    // 中间深、两岸浅且更透明
    float alpha = mix(0.45, 0.9, smoothstep(0.0, 0.4, edge));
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
    });
    return { geometry, material };
  }, []);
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

// ---------- 鹅卵石河沿 ----------
const PEBBLE_COLORS = ['#b9b3a5', '#a49c8c', '#cfc8b8', '#8e8a80', '#c2ab8e', '#9fa3a0', '#d8d2c4'];

export function Pebbles({ max = 11000 }) {
  const ref = useRef();
  const geo = useMemo(() => new THREE.IcosahedronGeometry(1, 1), []);
  useLayoutEffect(() => {
    const rand = mulberry(4040);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    let n = 0;
    for (const pt of riverSamples(rand, 7, 300, RIVER.half - 1.0, RIVER.half + 2.3)) {
      if (n >= max) break;
      if (roadQuery(pt.x, pt.z).d < ROAD.half + 0.5) continue;
      const r = 0.07 + Math.pow(rand(), 2.5) * 0.28;   // 大多是小石子，偶尔几块大的
      q.setFromEuler(e.set((rand() - 0.5) * 0.3, rand() * 6, (rand() - 0.5) * 0.3));
      s.set(r * (1 + rand() * 0.5), r * (0.4 + rand() * 0.25), r);
      p.set(pt.x, heightAt(pt.x, pt.z) + s.y * 0.35, pt.z);
      ref.current.setMatrixAt(n, m.compose(p, q, s));
      ref.current.setColorAt(n, c.set(PEBBLE_COLORS[Math.floor(rand() * PEBBLE_COLORS.length)]).multiplyScalar(0.85 + rand() * 0.3));
      n++;
    }
    ref.current.count = n;
    ref.current.instanceMatrix.needsUpdate = true;
    ref.current.instanceColor.needsUpdate = true;
  }, [max]);
  return (
    <instancedMesh ref={ref} args={[geo, undefined, max]} receiveShadow castShadow={false}>
      <meshLambertMaterial />
    </instancedMesh>
  );
}

// ---------- 芦苇：细长的叶 + 顶端蓬松下垂的穗 ----------
function buildReedCluster() {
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
  for (let b = 0; b < 4; b++) {
    const ang = (b / 4) * Math.PI * 2 + b * 0.7;
    const h = 1.7 + (b % 2) * 0.45;
    const pts = [];
    for (let s = 0; s <= 4; s++) {
      const t = s / 4;
      const [x, z] = rot(0.12 * t * t, 0, ang);
      pts.push([x, h * t, z, t * 0.8]);
    }
    strip(pts, 0.022);
    if (b < 2) {
      // 穗：从茎顶垂下来的几缕
      for (let k = 0; k < 6; k++) {
        const a2 = ang + (k - 2.5) * 0.35;
        const top = pts[pts.length - 1];
        const plume = [];
        for (let s = 0; s <= 3; s++) {
          const t = s / 3;
          const [dx, dz] = rot((0.12 + (k % 3) * 0.04) * t, 0, a2);
          plume.push([top[0] + dx, top[1] + 0.03 + t * 0.12 - t * t * (0.22 + (k % 2) * 0.08), top[2] + dz, 0.86 + t * 0.14]);
        }
        strip(plume, 0.022);
      }
    }
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aT', new THREE.Float32BufferAttribute(ts, 1));
  geo.setIndex(indices);
  return geo;
}

export function Reeds({ density = 40 }) {
  const geometry = useMemo(() => {
    const geo = buildReedCluster();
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
    return setInstances(geo, offsets, params);
  }, [density]);

  const material = useMemo(() => {
    const m = createFoliageMaterial({ stiff: 1.35 });
    m.uniforms.uBase.value.set('#43572a');
    m.uniforms.uMid.value.set('#7e9a4a');
    m.uniforms.uTip.value.set('#e2d3b2'); // 芦花：米黄偏银
    return m;
  }, []);
  useFrame(({ clock }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
    material.uniforms.uPlayer.value.copy(store.player.pos);
  });
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} material={material} frustumCulled={false} />;
}
