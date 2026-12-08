import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { faceHeading } from '../lib/materials.js';
import { FIELD, heightAt, dikeFactor, dikeDistance, outsideField } from '../lib/world.js';
import { mulberry, sunDir, TOD } from '../lib/palette.js';
import { SU, SEASON } from '../lib/seasons.js';
import { WEATHER } from '../lib/weather.js';
import { LAYOUT } from '../lib/layout.js';
import { toon } from '../lib/materials.js';
import { corridorClearance } from '../lib/corridor.js';
import { store } from '../store.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();

// ---------- 野花：田埂和田边草地上的小白花、黄花、紫花 ----------
export function Wildflowers({ count = 5000 }) {
  const heads = useRef(), stems = useRef();
  const placed = useRef(0);
  // 季节：春天开满、夏天七成、秋天零星、冬天没有（实例本身是随机顺序，取前 N 个即均匀变少）
  useFrame(() => {
    const n = Math.floor(placed.current * SEASON.flowers);
    if (heads.current.count !== n) heads.current.count = stems.current.count = n;
  });
  const geos = useMemo(() => {
    const head = new THREE.IcosahedronGeometry(0.055, 0);
    head.scale(1, 0.55, 1);
    const stem = new THREE.CylinderGeometry(0.006, 0.008, 1, 3);
    stem.translate(0, 0.5, 0);
    return { head, stem };
  }, []);

  useLayoutEffect(() => {
    const rand = mulberry(5150);
    const palette = ['#fffdf4', '#fffdf4', '#ffe27a', '#f6c14f', '#c9a8ee', '#f4a7b9'];
    let n = 0;
    for (let tries = 0; n < count && tries < count * 30; tries++) {
      const onDike = rand() < 0.55;
      let x, z;
      if (onDike) {
        x = (rand() * 2 - 1) * FIELD.half; z = (rand() * 2 - 1) * FIELD.half;
        if (dikeFactor(x, z) < 0.9) continue;
      } else {
        const r = FIELD.half + 1 + Math.pow(rand(), 2) * 30;
        const a = rand() * Math.PI * 2;
        x = Math.cos(a) * r * 1.2; z = Math.sin(a) * r * 1.2;
        if (outsideField(x, z) < 0.8 || corridorClearance(x, z) < 1.8) continue;
      }
      // 成簇分布
      if (Math.sin(x * 0.7) * Math.cos(z * 0.6) + rand() * 0.8 < 0.35) continue;
      const h = 0.18 + rand() * 0.25;
      const y = heightAt(x, z) - 0.02;
      _q.setFromEuler(_e.set((rand() - 0.5) * 0.3, 0, (rand() - 0.5) * 0.3));
      stems.current.setMatrixAt(n, _m.compose(_p.set(x, y, z), _q, _s.set(1, h, 1)));
      const sc = 0.7 + rand() * 0.7;
      heads.current.setMatrixAt(n, _m.compose(_p.set(x, y + h, z), _q, _s.set(sc, sc, sc)));
      heads.current.setColorAt(n, _c.set(palette[Math.floor(rand() * palette.length)]));
      n++;
    }
    placed.current = n;
    heads.current.count = stems.current.count = Math.floor(n * SEASON.flowers);
    heads.current.instanceMatrix.needsUpdate = stems.current.instanceMatrix.needsUpdate = true;
    heads.current.instanceColor.needsUpdate = true;
  }, [count]);

  return (
    <group>
      <instancedMesh ref={stems} args={[geos.stem, undefined, count]}>
        <meshLambertMaterial color="#5f8a30" />
      </instancedMesh>
      <instancedMesh ref={heads} args={[geos.head, undefined, count]}>
        <meshLambertMaterial emissive="#ffffff" emissiveIntensity={0.12} />
      </instancedMesh>
    </group>
  );
}

// ---------- 浮萍：贴着田埂边缘漂在水面上 ----------
export function Duckweed({ count = 9000 }) {
  const ref = useRef();
  const geo = useMemo(() => {
    const g = new THREE.CircleGeometry(0.06, 6);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  useLayoutEffect(() => {
    const rand = mulberry(808);
    let n = 0;
    for (let tries = 0; n < count && tries < count * 20; tries++) {
      const x = (rand() * 2 - 1) * FIELD.half, z = (rand() * 2 - 1) * FIELD.half;
      const d = dikeDistance(x, z);
      if (d < FIELD.dike + 0.05 || d > FIELD.dike + 0.4 + rand() * 0.8) continue;
      _q.setFromEuler(_e.set(0, rand() * 6, 0));
      const sc = 0.5 + rand() * 1.2;
      ref.current.setMatrixAt(n, _m.compose(_p.set(x, FIELD.water + 0.012, z), _q, _s.set(sc, 1, sc)));
      ref.current.setColorAt(n, _c.set(rand() < 0.8 ? '#7fae3a' : '#a7c44f'));
      n++;
    }
    ref.current.count = n;
    ref.current.instanceMatrix.needsUpdate = true;
    ref.current.instanceColor.needsUpdate = true;
  }, [count]);
  useFrame(() => { ref.current.visible = SU.ice.value < 0.5; }); // 冬天水面结冰，看不到浮萍
  return (
    <instancedMesh ref={ref} args={[geo, undefined, count]}>
      <meshLambertMaterial />
    </instancedMesh>
  );
}

// ---------- 随季节变化的飘浮粒子（始终围绕角色）----------
// 春：飘落的花瓣　夏：阳光里的花粉，黄昏变萤火虫　秋：旋转落下的树叶　冬：雪花
export function Pollen({ count = 1200, box = 36 }) {
  const { geometry, material } = useMemo(() => {
    const rand = mulberry(99);
    const pos = new Float32Array(count * 3), seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = rand() * box; pos[i * 3 + 1] = rand() * 8; pos[i * 3 + 2] = rand() * box;
      seed[i] = rand();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uBox: { value: box },
        uSunDir: { value: sunDir },
        uPixel: { value: 1 },
        uDusk: { value: 0 },
        uFirefly: { value: new THREE.Color('#d9ff6a').multiplyScalar(2.4) },
        uColorA: SU.particleA, uColorB: SU.particleB,
        uWeatherMul: { value: 1 }, uSizeMul: { value: 1 },
        uSize: SU.particleSize, uFallOffset: SU.particleFallOffset, uShape: SU.particleShape, uDensity: SU.particleDensity,
      },
      vertexShader: /* glsl */`
        attribute float aSeed;
        uniform float uTime, uBox, uPixel, uDusk, uSize, uFallOffset, uShape, uDensity, uWeatherMul, uSizeMul;
        uniform vec3 uCenter, uSunDir;
        varying float vAlpha;
        varying float vBack;
        varying float vBlink;
        varying float vSeed;
        varying float vSpin;
        void main(){
          vSeed = aSeed;
          if (aSeed > uDensity * uWeatherMul) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
          vec3 p = position;
          p.x += uTime * (0.35 + aSeed * 0.3);            // 随风漂移
          p.z += uTime * (0.25 + aSeed * 0.2);
          p.y += sin(uTime * 0.6 + aSeed * 30.0) * 0.6;
          p.x += sin(uTime * (0.9 + uShape * 0.6) + aSeed * 50.0) * (0.4 + uShape * 0.5); // 花瓣、树叶左右飘摇
          p.y -= uFallOffset * (0.6 + aSeed * 0.8);       // 下落（累计量，切换季节时不会跳）
          vec3 origin = uCenter - vec3(uBox * 0.5, 0.0, uBox * 0.5);
          p.xz = mod(p.xz - origin.xz, uBox) + origin.xz;
          // 黄昏的萤火虫飞得更低，贴着稻穗
          p.y = uCenter.y + mod(p.y, 8.0) * mix(1.0, 0.35, uDusk) - mix(0.5, 0.2, uDusk);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = -mv.z;
          gl_PointSize = (1.5 + aSeed * 2.5) * uSize * uSizeMul * mix(1.0, 1.3, uDusk) * uPixel * (18.0 / max(dist, 1.0));
          vec3 vd = normalize(p - cameraPosition);
          vBack = pow(max(dot(vd, uSunDir), 0.0), 3.0);
          vBlink = pow(sin(uTime * (1.2 + aSeed) + aSeed * 40.0) * 0.5 + 0.5, 5.0);
          vSpin = uTime * (1.5 + aSeed * 2.0) + aSeed * 20.0;
          vAlpha = smoothstep(uBox * 0.5, uBox * 0.3, length(p.xz - uCenter.xz)) * smoothstep(0.5, 2.5, dist)
                 * mix(0.55 + 0.45 * sin(uTime * 2.0 + aSeed * 40.0), 1.0, step(0.5, uShape));
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColorA, uColorB, uFirefly;
        uniform float uDusk, uShape;
        varying float vAlpha;
        varying float vBack;
        varying float vBlink;
        varying float vSeed;
        varying float vSpin;
        void main(){
          vec2 q = gl_PointCoord - 0.5;
          float a;
          if (uShape > 0.5) {
            // 花瓣 / 树叶：旋转的椭圆，翻转时变窄
            float c = cos(vSpin), s = sin(vSpin);
            q = mat2(c, -s, s, c) * q;
            q.y /= 0.35 + 0.3 * abs(sin(vSpin * 0.7));
            a = smoothstep(0.5, 0.38, length(q));
          } else {
            a = smoothstep(0.5, 0.0, length(q));
          }
          vec3 base = mix(uColorA, uColorB, vSeed);
          vec3 col = base * (0.8 + vBack * mix(1.4, 0.5, uShape));
          col = mix(col, uFirefly * (0.15 + vBlink * 1.6), uDusk);   // 夏天黄昏：萤火虫
          gl_FragColor = vec4(col, a * vAlpha);
        }`,
    });
    return { geometry, material };
  }, [count, box]);

  useFrame(({ clock, gl }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
    material.uniforms.uCenter.value.copy(store.player.pos);
    material.uniforms.uPixel.value = gl.getPixelRatio();
    const rain = WEATHER.p.rain;
    const snowing = SEASON.current === 'winter';
    // 萤火虫：傍晚到夜里出现（夏天），下雨就躲起来
    material.uniforms.uDusk.value = TOD.firefly * SEASON.firefly * (1 - Math.min(1, rain * 1.5)) * (snowing ? 0 : 1);
    // 雨把花瓣、花粉、落叶都打下来了；冬天的“雨”就是更大的雪
    material.uniforms.uWeatherMul.value = snowing ? 1 : 1 - Math.min(1, rain * 1.4);
    material.uniforms.uSizeMul.value = snowing ? 1 + rain * 0.5 : 1;
    SU.particleFallBoost.value = snowing ? 1 + rain * 1.6 : 1;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} />;
}

// ---------- 蝴蝶：贴着田埂和花丛翩翩飞 ----------
export function Butterflies({ count = 16 }) {
  const flies = useMemo(() => {
    const rand = mulberry(616);
    const colors = ['#fff8e6', '#ffe066', '#ffd2a1', '#ffffff'];
    return Array.from({ length: count }, () => {
      const cellX = Math.round(((rand() * 2 - 1) * FIELD.half) / FIELD.cell) * FIELD.cell;
      const along = (rand() * 2 - 1) * FIELD.half;
      const vertical = rand() < 0.5;
      return {
        cx: vertical ? cellX : along, cz: vertical ? along : cellX,
        vertical,
        span: 3 + rand() * 6,
        sp: 0.25 + rand() * 0.35,
        ph: rand() * 20,
        color: colors[Math.floor(rand() * colors.length)],
      };
    });
  }, [count]);

  const wing = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.05, 0.09, 0.15, 0.1, 0.14, 0.02);
    shape.bezierCurveTo(0.14, -0.04, 0.08, -0.09, 0, 0);
    const g = new THREE.ShapeGeometry(shape, 6);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);

  const group = useRef();
  const prev = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    group.current.children.forEach((b, i) => {
      const u = flies[i];
      // 春夏多，秋天少，冬天没有；下雨天、夜里都躲起来
      b.visible = i / flies.length < SEASON.butterflies * (1 - Math.min(1, WEATHER.p.rain * 2)) * (1 - TOD.night);
      if (!b.visible) return;
      prev.copy(b.position);
      const tt = t * u.sp + u.ph;
      const a = Math.sin(tt) * u.span;
      const wob = Math.sin(tt * 3.7) * 0.6 + Math.sin(tt * 1.9) * 0.4;
      const x = u.vertical ? u.cx + wob : u.cx + a;
      const z = u.vertical ? u.cz + a : u.cz + wob;
      b.position.set(x, heightAt(x, z) + 0.6 + Math.abs(Math.sin(tt * 5.0)) * 0.35 + Math.sin(tt * 1.3) * 0.25, z);
      faceHeading(b, prev);
      const flap = Math.sin(t * 22 + u.ph) * 1.1;
      b.children[0].rotation.z = flap;
      b.children[1].rotation.z = -flap;
    });
  });

  return (
    <group ref={group}>
      {flies.map((f, i) => (
        <group key={i}>
          <mesh geometry={wing}><meshBasicMaterial color={f.color} side={THREE.DoubleSide} /></mesh>
          <mesh geometry={wing} scale-x={-1}><meshBasicMaterial color={f.color} side={THREE.DoubleSide} /></mesh>
        </group>
      ))}
    </group>
  );
}

// ---------- 停在电线上的小鸟（偶尔转头） ----------
export function WireBirds({ count = 9 }) {
  const birds = useMemo(() => {
    const rand = mulberry(2024);
    const poles = LAYOUT.poles;
    return Array.from({ length: count }, () => {
      const i = Math.floor(rand() * (poles.length - 1));
      const t = 0.15 + rand() * 0.7;
      const a = poles[i], b = poles[i + 1];
      const off = rand() < 0.5 ? -0.7 : 0.7;
      return {
        pos: [a.x + (b.x - a.x) * t + off, a.y + 6.65 + (b.y - a.y) * t - Math.sin(t * Math.PI) * 0.9 + 0.08, a.z],
        rot: rand() < 0.5 ? 0 : Math.PI,
        ph: rand() * 10,
      };
    });
  }, [count]);
  const refs = useRef([]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    refs.current.forEach((h, i) => {
      const ph = birds[i].ph;
      h.rotation.y = Math.sin(Math.floor(t * 0.7 + ph) * 12.9898) * 0.9; // 一顿一顿地转头
    });
  });
  const body = toon('#4a3b30'), belly = toon('#e8dcc4'), beak = toon('#e0a040');
  return birds.map((b, i) => (
    <group key={i} position={b.pos} rotation-y={b.rot}>
      <mesh material={body} position-y={0.07} scale={[0.7, 0.75, 1.1]} castShadow><sphereGeometry args={[0.09, 10, 8]} /></mesh>
      <mesh material={belly} position={[0, 0.05, 0.04]} scale={[0.55, 0.6, 0.8]}><sphereGeometry args={[0.09, 10, 8]} /></mesh>
      <mesh material={body} position={[0, 0.07, -0.13]} rotation-x={-0.5}><boxGeometry args={[0.05, 0.015, 0.1]} /></mesh>
      <group ref={(el) => (refs.current[i] = el)} position={[0, 0.16, 0.05]}>
        <mesh material={body}><sphereGeometry args={[0.055, 10, 8]} /></mesh>
        <mesh material={beak} position-z={0.06} rotation-x={Math.PI / 2}><coneGeometry args={[0.015, 0.04, 5]} /></mesh>
      </group>
    </group>
  ));
}

// ---------- 靠在大树下的旧自行车 ----------
export function Bicycle() {
  const { x, z } = LAYOUT.bigTree;
  const bx = x + 1.6, bz = z + 1.1;
  const frame = toon('#3f7f7a'), tire = toon('#2c2622'), metal = toon('#bdb6a8'), seat = toon('#5a3a26'), basket = toon('#c99a58');
  const tube = (len, pos, rotZ) => (
    <mesh material={frame} position={pos} rotation-z={rotZ} castShadow>
      <cylinderGeometry args={[0.022, 0.022, len, 6]} />
    </mesh>
  );
  return (
    <group position={[bx, heightAt(bx, bz), bz]} rotation={[0, 0.7, -0.22]}>
      {[-0.52, 0.52].map((wx) => (
        <group key={wx} position={[wx, 0.34, 0]}>
          <mesh material={tire} castShadow><torusGeometry args={[0.32, 0.025, 6, 28]} /></mesh>
          <mesh material={metal}><torusGeometry args={[0.03, 0.02, 4, 8]} /></mesh>
        </group>
      ))}
      {tube(0.62, [-0.2, 0.52, 0], 1.1)}
      {tube(0.6, [0.18, 0.5, 0], -1.0)}
      {tube(0.55, [0.02, 0.76, 0], Math.PI / 2)}
      {tube(0.5, [0.45, 0.6, 0], 0.35)}
      {tube(0.42, [-0.42, 0.52, 0], -0.7)}
      <mesh material={seat} position={[-0.1, 0.92, 0]} castShadow><boxGeometry args={[0.2, 0.05, 0.1]} /></mesh>
      <mesh material={metal} position={[0.5, 0.92, 0]} rotation-x={Math.PI / 2}><cylinderGeometry args={[0.015, 0.015, 0.5, 6]} /></mesh>
      <mesh material={basket} position={[0.66, 0.78, 0]} castShadow><boxGeometry args={[0.24, 0.18, 0.3]} /></mesh>
    </group>
  );
}
