import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE, TOD, sunDir, mulberry } from '../lib/palette.js';
import { WEATHER, WU } from '../lib/weather.js';

// 云：三层，都随时刻（颜色）和天气（数量、大小、高度）变化
//   <Clouds>    一朵朵立体的积云；雷雨时远处还有积雨云塔
//   <CloudDeck> 整片的云幕（多云、雨、雷雨、雾）
//   <Cirrus>    高空的卷云 / 黄昏的霞光云

// ---------- 积云 ----------
// 每朵云由一组球体合并成一个网格：底层宽、上层堆高；顶点用噪声扰动成团块状，底部压平。
// 把一组球团（x, y, z, 半径）合并成一朵云：顶点用噪声扰动成团块状，底部压平
function puffsToGeometry(puffs, rand, flatBottom = true) {
  const parts = puffs.map(([x, y, z, r]) => {
    const g = new THREE.IcosahedronGeometry(1, 2);
    const pos = g.attributes.position;
    const seed = rand() * 100;
    for (let k = 0; k < pos.count; k++) {
      const vx = pos.getX(k), vy = pos.getY(k), vz = pos.getZ(k);
      const bump = 1 + 0.07 * Math.sin(vx * 2.7 + seed) * Math.cos(vz * 2.9 - seed);
      let wy = y + vy * r * 0.86 * bump;
      if (flatBottom && wy < 0) wy = wy * 0.04; // 平底
      pos.setXYZ(k, x + vx * r * bump, wy, z + vz * r * bump);
    }
    g.computeVertexNormals();
    return g;
  });
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  // 记录每个顶点在云中的相对高度（0 = 底，1 = 顶），用于底部暗、顶部亮
  merged.computeBoundingBox();
  const { min, max } = merged.boundingBox;
  const h = new Float32Array(merged.attributes.position.count);
  for (let k = 0; k < h.length; k++) h[k] = (merged.attributes.position.getY(k) - min.y) / (max.y - min.y);
  merged.setAttribute('aH', new THREE.BufferAttribute(h, 1));
  return merged;
}

// 普通积云：底层宽、上层堆高
function buildCloudGeometry(rand) {
  const puffs = [];
  const width = 40 + rand() * 50;
  const baseCount = 4 + Math.floor(rand() * 3);
  for (let i = 0; i < baseCount; i++) {
    const t = baseCount === 1 ? 0.5 : i / (baseCount - 1);
    const r = 9 + rand() * 6 + Math.sin(t * Math.PI) * 6;
    puffs.push([(t - 0.5) * width, r * 0.35, (rand() - 0.5) * 10, r]);
  }
  const midCount = 2 + Math.floor(rand() * 3);
  for (let i = 0; i < midCount; i++) {
    const r = 10 + rand() * 7;
    puffs.push([(rand() - 0.5) * width * 0.55, 10 + rand() * 6, (rand() - 0.5) * 8, r]);
  }
  if (rand() < 0.75) puffs.push([(rand() - 0.5) * width * 0.25, 20 + rand() * 6, 0, 8 + rand() * 5]);
  return puffsToGeometry(puffs, rand);
}

// 积雨云（雷雨时远处出现）：宽厚的云底，一路向上堆成高塔，顶上摊开成铁砧状
function buildTowerGeometry(rand) {
  const puffs = [];
  for (let i = 0; i < 7; i++) puffs.push([(i / 6 - 0.5) * 90, 10, (rand() - 0.5) * 30, 18 + rand() * 6]);   // 云底
  for (let y = 25; y < 150; y += 14) {                                                                   // 塔身
    const w = 30 - y * 0.08;
    for (let k = 0; k < 3; k++) puffs.push([(rand() - 0.5) * w, y + rand() * 6, (rand() - 0.5) * w * 0.6, 16 + rand() * 6]);
  }
  for (let i = 0; i < 9; i++) {                                                                          // 铁砧顶
    const t = i / 8 - 0.5;
    puffs.push([t * 170 + 20, 160 + Math.abs(t) * -14 + rand() * 4, (rand() - 0.5) * 40, 14 + rand() * 5]);
  }
  return puffsToGeometry(puffs, rand);
}

const cloudVertex = /* glsl */`
  attribute float aH;
  varying vec3 vN;
  varying vec3 vWorld;
  varying float vH;
  void main(){
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vH = aH;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const cloudFragment = /* glsl */`
  uniform vec3 uSunDir, uLit, uShade, uWarm, uRim, uHorizon, uMid;
  varying vec3 vN;
  varying vec3 vWorld;
  varying float vH;
  void main(){
    vec3 N = normalize(vN);
    vec3 vDiff = cameraPosition - vWorld;
    vec3 V = vDiff / max(length(vDiff), 1e-4);
    float ndl = dot(N, uSunDir) * 0.5 + 0.5;               // Summer Afternoon 两阶平涂云影
    float bands = smoothstep(0.38, 0.56, ndl);
    vec3 col = mix(uShade, uLit, bands);
    col = mix(uWarm, col, smoothstep(0.0, 0.32, vH));        // 云底柔和奶油杏色
    float dusk = 1.0 - smoothstep(0.08, 0.28, uSunDir.y);
    col += uWarm * max(-N.y, 0.0) * dusk * 0.85;
    vec2 cDiff = vWorld.xz - cameraPosition.xz;
    vec2 toCloud = cDiff / max(length(cDiff), 1e-4);
    vec2 sunXZ = uSunDir.xz / max(length(uSunDir.xz), 1e-4);
    float sunward = clamp(dot(toCloud, sunXZ) * 0.5 + 0.5, 0.0, 1.0);
    col *= mix(1.0, mix(0.6, 1.30, pow(max(sunward, 1e-4), 1.5)), dusk);
    float facing = max(1.0 - max(dot(N, V), 0.0), 1e-4);
    float back = pow(max(dot(-V, uSunDir), 1e-4), 3.0);
    col += uRim * pow(facing, 3.0) * (0.04 + back * 0.18);
    vec3 dirDiff = vWorld - cameraPosition;
    vec3 dir = dirDiff / max(length(dirDiff), 1e-4);
    vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.18, dir.y));
    col = mix(col, sky, smoothstep(0.22, 0.0, vH) * 0.45);
    col = mix(col, sky, pow(facing, 4.5) * 0.40);
    float dist = length(vWorld.xz - cameraPosition.xz);
    col = mix(col, sky, smoothstep(420.0, 950.0, dist) * 0.45);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 积云会随天气变化：晴天只有零星几朵小云，多云时满天大云，雨天云层压低、变扁、连成一片，
// 雷雨时远处耸起积雨云塔。数量变化时按每朵云的随机次序逐朵长出 / 消散，而不是突然出现。
export function Clouds({ count = 28 }) {
  const { clouds, towers, material } = useMemo(() => {
    const rand = mulberry(7);
    const clouds = Array.from({ length: count }, (_, i) => {
      const ang = rand() * Math.PI * 2;
      const r = 220 + rand() * 380;
      const s = 0.8 + rand() * 0.7;
      return {
        key: i,
        geometry: buildCloudGeometry(rand),
        x: Math.cos(ang) * r, y: 66 + rand() * 58, z: Math.sin(ang) * r,
        rot: rand() * Math.PI,
        s, sy: 0.8 + rand() * 0.3,
        speed: 1.4 + rand() * 1.2,
        rank: rand(),               // 显现次序：天气的 cloudCount 越大，越多云出现
      };
    });
    // 积雨云塔：放在远处几个方向，雷雨时才长出来
    const towers = [0.6, 2.4, 4.3].map((ang, i) => ({
      key: 't' + i,
      geometry: buildTowerGeometry(rand),
      x: Math.cos(ang) * (480 + i * 60), y: 40, z: Math.sin(ang) * (480 + i * 60),
      rot: rand() * Math.PI, s: 1.1 + rand() * 0.3,
      speed: 0.6,
    }));
    const material = new THREE.ShaderMaterial({
      vertexShader: cloudVertex,
      fragmentShader: cloudFragment,
      uniforms: {
        uSunDir: { value: sunDir },
        uLit: { value: PALETTE.cloudLit },
        uShade: { value: PALETTE.cloudShade },
        uWarm: { value: PALETTE.cloudWarm },
        uRim: { value: PALETTE.cloudRim },
        uHorizon: { value: PALETTE.horizon },
        uMid: { value: PALETTE.skyMid },
      },
    });
    return { clouds, towers, material };
  }, [count]);

  useEffect(() => () => {
    clouds.forEach((c) => c.geometry.dispose());
    towers.forEach((c) => c.geometry.dispose());
    material.dispose();
  }, [clouds, towers, material]);

  const refs = useRef([]);
  const towerRefs = useRef([]);
  useFrame((_, dt) => {
    const w = WEATHER.p, wind = WU.wind.value;
    clouds.forEach((c, i) => {
      const m = refs.current[i];
      if (!m) return;
      c.x += c.speed * dt * wind;                       // 风大时云飘得快
      if (c.x > 700) c.x = -700;
      // 逐朵显现 / 消散：rank 小的先出现
      const v = ss(c.rank, c.rank + 0.12, w.cloudCount);
      m.visible = v > 0.01;
      if (!m.visible) return;
      const s = c.s * w.cloudScale * (0.35 + 0.65 * v) * 1.48;
      m.scale.set(s, s * c.sy * w.cloudFlat, s);
      m.position.set(c.x, c.y + w.cloudLower, c.z);
    });
    towers.forEach((c, i) => {
      const m = towerRefs.current[i];
      if (!m) return;
      c.x += c.speed * dt * wind;
      if (c.x > 760) c.x = -760;
      const v = w.tower;
      m.visible = v > 0.01;
      if (!m.visible) return;
      // 积雨云从地平线下“长”上来
      m.scale.set(c.s * (0.6 + 0.4 * v), c.s * v, c.s * (0.6 + 0.4 * v));
      m.position.set(c.x, c.y - (1 - v) * 40, c.z);
    });
  });

  return (
    <group>
      {clouds.map((c, i) => (
        <mesh key={c.key} ref={(el) => (refs.current[i] = el)} geometry={c.geometry} material={material} rotation-y={c.rot} position={[c.x, c.y, c.z]} />
      ))}
      {towers.map((c, i) => (
        <mesh key={c.key} ref={(el) => (towerRefs.current[i] = el)} geometry={c.geometry} material={material} rotation-y={c.rot} visible={false} />
      ))}
    </group>
  );
}

// ---------- 整片云层：晴天没有，多云时是破碎的云块，雨天几乎铺满整个天空，雾天低而薄 ----------
const deckFragment = /* glsl */`
  uniform float uTime, uCover, uDark, uWind;
  uniform vec3 uLit, uShade, uHorizon, uMid;
  varying vec3 vWorld;
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y);
  }
  float fbm4(vec2 p){ float s = 0.0, a = 0.533; for (int i = 0; i < 4; i++){ s += a * n(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
  float fbm3(vec2 p){ float s = 0.0, a = 0.571; for (int i = 0; i < 3; i++){ s += a * n(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
  void main(){
    float dist = length(vWorld.xz - cameraPosition.xz);
    if (dist > 900.0 || uCover <= 0.005) discard;
    vec2 p = vWorld.xz * 0.0045 + vec2(uTime * 0.006, uTime * 0.002) * uWind;
    float base = fbm4(p);
    float detail = fbm3(p * 3.1 + 7.0);
    float d = base * 0.78 + detail * 0.32;
    // 覆盖度越高，阈值越低，云越连成片
    float th = mix(0.95, 0.18, uCover);
    float dens = smoothstep(th, th + 0.28, d);
    if (dens <= 0.002) discard;
    // 厚的地方是灰暗的云底，薄的边缘透光偏亮
    vec3 col = mix(uLit, uShade, clamp(smoothstep(0.25, 0.95, dens) * 0.85 + uDark * 0.35, 0.0, 1.0));
    col *= 1.0 - uDark * 0.35 * smoothstep(0.5, 1.0, detail);
    // 远处融进地平线的天色
    vec3 deckDirDiff = vWorld - cameraPosition;
    vec3 dir = deckDirDiff / max(length(deckDirDiff), 1e-4);
    vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.18, dir.y));
    col = mix(col, sky, smoothstep(250.0, 820.0, dist) * 0.75);
    float alpha = dens * smoothstep(900.0, 520.0, dist) * clamp(uCover * 4.0, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha * 0.96);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function CloudDeck() {
  const mesh = useRef();
  const material = useMemo(() => new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 }, uCover: { value: 0 }, uDark: { value: 0 }, uWind: { value: 1 },
      uLit: { value: PALETTE.cloudLit }, uShade: { value: PALETTE.cloudShade },
      uHorizon: { value: PALETTE.horizon }, uMid: { value: PALETTE.skyMid },
    },
    vertexShader: 'varying vec3 vWorld; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: deckFragment,
  }), []);
  useEffect(() => () => material.dispose(), [material]);
  const windTime = useRef(0);
  useFrame(({ camera }, rawDt) => {
    const w = WEATHER.p;
    const vis = w.deck > 0.01;
    if (mesh.current) mesh.current.visible = vis;
    if (!vis) return;
    const dt = Math.min(rawDt, 0.1);
    const u = material.uniforms;
    windTime.current += dt * WU.wind.value;     // 云层飘动速度跟着风
    u.uTime.value = windTime.current;
    u.uWind.value = 1;
    u.uCover.value = w.deck;
    u.uDark.value = w.cloudDark;
    mesh.current.position.set(camera.position.x, w.deckH, camera.position.z);   // 始终罩在头顶
  });
  return (
    <mesh ref={mesh} rotation-x={-Math.PI / 2} material={material} renderOrder={-0.4} frustumCulled={false}>
      <planeGeometry args={[1900, 1900, 1, 1]} />
    </mesh>
  );
}

// ---------- 高空云层：午后是几缕卷云，黄昏变成铺满半边天的霞光云 ----------
const streakVertex = /* glsl */`
  varying vec2 vUv;
  varying vec3 vWorld;
  void main(){
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const streakFragment = /* glsl */`
  uniform float uTime, uSeed, uCover, uAlpha;
  uniform vec3 uNear, uFar, uSunDir;
  varying vec2 vUv;
  varying vec3 vWorld;
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y);
  }
  float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * n(p); p *= 2.1; a *= 0.5; } return s; }
  void main(){
    vec2 p = vUv * vec2(3.0, 12.0) + vec2(uTime * 0.004 + uSeed, uSeed * 2.0);
    p.x += fbm(p * 0.5) * 1.5;                       // 被风梳过的扭曲
    float c = fbm(vec2(p.x * 0.6, p.y));
    // 覆盖度越高，云越多越厚；再叠一层细碎的“鱼鳞”纹
    float scales = n(vUv * vec2(40.0, 90.0) + uSeed);
    c += (scales - 0.5) * 0.12 * uCover;
    c = smoothstep(mix(0.52, 0.36, uCover), mix(0.85, 0.66, uCover), c);
    float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x) * smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
    // 颜色随方位变化：朝太阳一侧橙金，背对太阳一侧玫红
    vec2 cDiff = vWorld.xz - cameraPosition.xz;
    vec2 toCloud = cDiff / max(length(cDiff), 1e-4);
    vec2 sunXZ = uSunDir.xz / max(length(uSunDir.xz), 1e-4);
    float sunward = clamp(dot(toCloud, sunXZ) * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = mix(uFar, uNear, pow(max(sunward, 1e-4), 2.0));
    col *= 0.75 + 0.35 * c;                          // 厚处更亮
    gl_FragColor = vec4(col, c * edge * uAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function Cirrus({ count = 10 }) {
  const wisps = useMemo(() => {
    const rand = mulberry(19);
    return Array.from({ length: count }, (_, i) => {
      const ang = rand() * Math.PI * 2, r = 160 + rand() * 420;
      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 }, uSeed: { value: rand() * 50 },
          uCover: { value: 0 }, uAlpha: { value: 0 },
          uNear: { value: PALETTE.streakNear }, uFar: { value: PALETTE.streakFar }, uSunDir: { value: sunDir },
        },
        vertexShader: streakVertex,
        fragmentShader: streakFragment,
      });
      return {
        key: i, material,
        // 前 5 片是午后也能看到的卷云，其余只在黄昏出现
        always: i < 5,
        pos: [Math.cos(ang) * r, 150 + rand() * 130, Math.sin(ang) * r],
        rotZ: rand() * Math.PI,
        size: [320 + rand() * 260, 150 + rand() * 120],
      };
    });
  }, [count]);
  const meshRefs = useRef([]);
  useEffect(() => () => wisps.forEach((w) => w.material.dispose()), [wisps]);
  useFrame(({ clock }) => {
    const arr = meshRefs.current;
    for (let i = 0; i < wisps.length; i++) {
      const w = wisps[i];
      const alpha = w.always ? Math.max(0.45, TOD.streakAlpha) : TOD.streakAlpha;
      const vis = alpha > 0.005;
      const m = arr[i];
      if (m) m.visible = vis;
      if (!vis) continue;
      const u = w.material.uniforms;
      u.uTime.value = clock.elapsedTime;
      u.uCover.value = TOD.streakCover;
      u.uAlpha.value = alpha;
    }
  });
  return wisps.map((w, i) => (
    <mesh key={w.key} ref={(el) => { meshRefs.current[i] = el; }} position={w.pos} rotation={[-Math.PI / 2, 0, w.rotZ]} material={w.material} renderOrder={-0.5}>
      <planeGeometry args={[w.size[0], w.size[1]]} />
    </mesh>
  ));
}
