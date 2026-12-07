import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE, TOD, sunDir, mulberry } from '../lib/palette.js';

const skyVertex = /* glsl */`
  varying vec3 vDir;
  void main(){
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }`;

const skyFragment = /* glsl */`
  uniform vec3 uZenith, uMid, uHorizon, uSun, uSunDir, uGlow, uBelt;
  varying vec3 vDir;
  void main(){
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    // 地平线暖杏色 → 浅天蓝 → 天顶蓝，经过中间色避免混出灰紫
    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.18, h));
    col = mix(col, uZenith, smoothstep(0.12, 0.7, h));
    col = mix(col, uHorizon * 0.95, smoothstep(0.0, -0.15, d.y));
    float s = max(dot(d, uSunDir), 0.0);
    col += uSun * pow(s, 900.0) * 6.0;   // 太阳盘
    col += uSun * pow(s, 18.0) * 0.45;   // 光晕
    // 太阳方向的大片霞光：贴近地平线最浓，沿地平线向两侧铺开
    vec2 sunXZ = normalize(uSunDir.xz);
    float azim = dot(normalize(d.xz + 1e-5), sunXZ) * 0.5 + 0.5;
    col += uGlow * (pow(s, 4.0) + pow(azim, 3.0) * 0.6) * (1.0 - smoothstep(0.0, 0.45, h));
    // 太阳对面：地平线上方一条粉色带（黄昏时的“维纳斯带”）
    float anti = pow(1.0 - azim, 2.0);
    col += uBelt * anti * smoothstep(0.0, 0.05, h) * (1.0 - smoothstep(0.08, 0.28, h));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function Sky() {
  const uniforms = useMemo(() => ({
    uZenith: { value: PALETTE.zenith },
    uMid: { value: PALETTE.skyMid },
    uHorizon: { value: PALETTE.horizon },
    uSun: { value: PALETTE.sun },
    uSunDir: { value: sunDir },
    uGlow: { value: PALETTE.skyGlow },
    uBelt: { value: PALETTE.belt },
  }), []);
  return (
    <mesh frustumCulled={false} renderOrder={-1}>
      <sphereGeometry args={[900, 48, 24]} />
      <shaderMaterial
        side={THREE.BackSide}
        depthWrite={false}
        uniforms={uniforms}
        vertexShader={skyVertex}
        fragmentShader={skyFragment}
      />
    </mesh>
  );
}

// ---------- 积云 ----------
// 每朵云由一组球体合并成一个网格：底层宽、上层堆高；顶点用噪声扰动成团块状，底部压平。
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

  const parts = puffs.map(([x, y, z, r]) => {
    const g = new THREE.IcosahedronGeometry(1, 3);
    const pos = g.attributes.position;
    const seed = rand() * 100;
    for (let k = 0; k < pos.count; k++) {
      const vx = pos.getX(k), vy = pos.getY(k), vz = pos.getZ(k);
      // 团块感：低频 + 高频的凸起
      const bump = 1 + 0.16 * Math.sin(vx * 3.1 + seed) * Math.sin(vy * 2.7 + seed * 1.3) * Math.sin(vz * 3.3 - seed)
                     + 0.06 * Math.sin(vx * 9.0 + vz * 7.0 + seed);
      let wy = y + vy * r * 0.82 * bump;
      if (wy < 0) wy = 0 + wy * 0.06; // 平底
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
    vec3 V = normalize(cameraPosition - vWorld);
    float ndl = dot(N, uSunDir) * 0.5 + 0.5;               // 包裹光照，明暗过渡柔和
    float bands = smoothstep(0.25, 0.75, ndl);
    vec3 col = mix(uShade, uLit, bands);
    col = mix(uWarm, col, smoothstep(0.0, 0.45, vH));        // 云底透出暖色
    // 黄昏：太阳低于云底，云的下表面被照得通红（火烧云）；越靠近太阳方向越亮
    float dusk = 1.0 - smoothstep(0.08, 0.28, uSunDir.y);
    col += uWarm * max(-N.y, 0.0) * dusk * 0.9;
    vec2 toCloud = normalize(vWorld.xz - cameraPosition.xz);
    float sunward = dot(toCloud, normalize(uSunDir.xz)) * 0.5 + 0.5;
    col *= mix(1.0, mix(0.6, 1.35, pow(sunward, 1.5)), dusk);
    // 逆光时的银边：视线朝向太阳，云的轮廓发亮
    float facing = 1.0 - max(dot(N, V), 0.0);
    float back = pow(max(dot(-V, uSunDir), 0.0), 3.0);
    col += uRim * pow(facing, 3.0) * (0.35 + back * 2.2);
    // 轮廓边缘融进天空色，模拟云边的柔软
    vec3 dir = normalize(vWorld - cameraPosition);
    vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.18, dir.y));
    col = mix(col, sky, pow(facing, 5.0) * 0.55);
    // 越远越淡（空气透视）
    float dist = length(vWorld.xz - cameraPosition.xz);
    col = mix(col, sky, smoothstep(350.0, 900.0, dist) * 0.55);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function Clouds({ count = 18 }) {
  const { clouds, material } = useMemo(() => {
    const rand = mulberry(7);
    const clouds = Array.from({ length: count }, (_, i) => {
      const ang = rand() * Math.PI * 2;
      const r = 260 + rand() * 340;
      const s = 0.8 + rand() * 0.7;
      return {
        key: i,
        geometry: buildCloudGeometry(rand),
        pos: [Math.cos(ang) * r, 95 + rand() * 80, Math.sin(ang) * r],
        rot: rand() * Math.PI,
        scale: [s, s * (0.8 + rand() * 0.3), s],
        speed: 1.4 + rand() * 1.2,
      };
    });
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
    return { clouds, material };
  }, [count]);

  useEffect(() => () => {
    clouds.forEach((c) => c.geometry.dispose());
    material.dispose();
  }, [clouds, material]);

  const group = useRef();
  useFrame((_, dt) => {
    group.current.children.forEach((c, i) => {
      c.position.x += clouds[i].speed * dt;
      if (c.position.x > 700) c.position.x = -700;
    });
  });

  return (
    <group ref={group}>
      {clouds.map((c) => (
        <mesh key={c.key} geometry={c.geometry} material={material} position={c.pos} rotation-y={c.rot} scale={c.scale} />
      ))}
    </group>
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
    vec2 toCloud = normalize(vWorld.xz - cameraPosition.xz);
    float sunward = dot(toCloud, normalize(uSunDir.xz)) * 0.5 + 0.5;
    vec3 col = mix(uFar, uNear, pow(sunward, 2.0));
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
  useEffect(() => () => wisps.forEach((w) => w.material.dispose()), [wisps]);
  useFrame(({ clock }) => wisps.forEach((w) => {
    const u = w.material.uniforms;
    u.uTime.value = clock.elapsedTime;
    u.uCover.value = TOD.streakCover;
    u.uAlpha.value = w.always ? 0.5 + (TOD.streakAlpha - 0.5) * TOD.value : TOD.streakAlpha;
  }));
  return wisps.map((w) => (
    <mesh key={w.key} position={w.pos} rotation={[-Math.PI / 2, 0, w.rotZ]} material={w.material} renderOrder={-0.5}>
      <planeGeometry args={[w.size[0], w.size[1]]} />
    </mesh>
  ));
}
