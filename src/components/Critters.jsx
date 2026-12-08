import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FIELD, heightAt } from '../lib/world.js';
import { mulberry, TOD } from '../lib/palette.js';
import { SEASON } from '../lib/seasons.js';
import { WEATHER } from '../lib/weather.js';
import { LAYOUT } from '../lib/layout.js';
import { toon } from '../lib/materials.js';

// 田间的小生物：蜻蜓、蝴蝶、电线上的小鸟（白鹭单独在 Egrets.jsx）。
// 数量多、每帧都在动的都用 InstancedMesh，每帧直接改实例矩阵，不走 React 渲染。

// ---------- 蜻蜓：在稻田上空绕圈、走走停停 ----------
// 身体一个 InstancedMesh、翅膀一个 InstancedMesh（每只 4 片），每帧直接写矩阵
const WING_POSE = [[1, 0.04], [-1, 0.04], [1, -0.03], [-1, -0.03]];
const FLY_BODY_MAT = toon('#c24a2c');
const FLY_WING_MAT = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });

export function Dragonflies({ count = 26 }) {
  const flies = useMemo(() => {
    const rand = mulberry(31);
    return Array.from({ length: count }, () => ({
      cx: (rand() * 2 - 1) * FIELD.half * 0.9,
      cz: (rand() * 2 - 1) * FIELD.half * 0.9,
      r: 2 + rand() * 6,
      sp: 0.3 + rand() * 0.5,
      ph: rand() * 10,
      hgt: 1.6 + rand() * 1.8,
      pos: new THREE.Vector3(),
      yaw: 0,
    }));
  }, [count]);

  const geo = useMemo(() => {
    const body = new THREE.CylinderGeometry(0.018, 0.012, 0.32, 5);
    body.rotateX(Math.PI / 2);
    const wing = new THREE.PlaneGeometry(0.22, 0.05);
    wing.translate(0.11, 0, 0);
    wing.rotateX(-Math.PI / 2);
    return { body, wing };
  }, []);

  const bodies = useRef(), wings = useRef();
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), w: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), s: new THREE.Vector3(), p: new THREE.Vector3(), zero: new THREE.Matrix4().makeScale(0, 0, 0) }), []);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime, { m, w, q, e, s, p, zero } = tmp;
    // 秋天红蜻蜓最多，冬天没有；下雨天、夜里不出来
    const shown = SEASON.dragonflies * (1 - Math.min(1, WEATHER.p.rain * 2)) * (1 - TOD.night);
    flies.forEach((u, i) => {
      if (i / flies.length >= shown) {
        bodies.current.setMatrixAt(i, zero);
        for (let k = 0; k < 4; k++) wings.current.setMatrixAt(i * 4 + k, zero);
        return;
      }
      const tt = t * u.sp + u.ph;
      const jerk = tt + Math.sin(tt * 2.3) * 0.35;
      p.set(u.cx + Math.cos(jerk) * u.r + Math.sin(jerk * 1.7) * 1.2, u.hgt + Math.sin(tt * 3.1) * 0.25, u.cz + Math.sin(jerk * 0.8) * u.r);
      const dx = p.x - u.pos.x, dz = p.z - u.pos.z;
      if (dx * dx + dz * dz > 1e-8) u.yaw = Math.atan2(dx, dz);   // 朝向水平运动方向
      u.pos.copy(p);
      m.compose(p, q.setFromEuler(e.set(0, u.yaw, 0)), s.set(1, 1, 1));
      bodies.current.setMatrixAt(i, m);
      const flap = Math.sin(t * 60 + u.ph) * 0.5;
      WING_POSE.forEach(([side, z], k) => {
        w.compose(p.set(0, 0, z), q.setFromEuler(e.set(0, 0, (k % 2 ? -1 : 1) * flap)), s.set(side, 1, 1));
        wings.current.setMatrixAt(i * 4 + k, w.premultiply(m));
      });
    });
    bodies.current.instanceMatrix.needsUpdate = true;
    wings.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group name="dragonflies">
      <instancedMesh ref={bodies} args={[geo.body, FLY_BODY_MAT, count]} frustumCulled={false} />
      <instancedMesh ref={wings} args={[geo.wing, FLY_WING_MAT, count * 4]} frustumCulled={false} />
    </group>
  );
}

// ---------- 蝴蝶：贴着田埂和花丛翩翩飞 ----------
const BUTTERFLY_MAT = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide });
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

  // 所有翅膀合成一个 InstancedMesh（每只 2 片，颜色写在实例颜色里），每帧直接写矩阵
  const ref = useRef();
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), w: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), s: new THREE.Vector3(), p: new THREE.Vector3(), zero: new THREE.Matrix4().makeScale(0, 0, 0) }), []);
  useLayoutEffect(() => {
    const c = new THREE.Color();
    flies.forEach((f, i) => { ref.current.setColorAt(i * 2, c.set(f.color)); ref.current.setColorAt(i * 2 + 1, c); });
    ref.current.instanceColor.needsUpdate = true;
  }, [flies]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime, { m, w, q, e, s, p, zero } = tmp;
    // 春夏多，秋天少，冬天没有；下雨天、夜里都躲起来
    const shown = SEASON.butterflies * (1 - Math.min(1, WEATHER.p.rain * 2)) * (1 - TOD.night);
    flies.forEach((u, i) => {
      if (i / flies.length >= shown) { ref.current.setMatrixAt(i * 2, zero); ref.current.setMatrixAt(i * 2 + 1, zero); return; }
      const tt = t * u.sp + u.ph;
      const a = Math.sin(tt) * u.span;
      const wob = Math.sin(tt * 3.7) * 0.6 + Math.sin(tt * 1.9) * 0.4;
      const x = u.vertical ? u.cx + wob : u.cx + a;
      const z = u.vertical ? u.cz + a : u.cz + wob;
      p.set(x, heightAt(x, z) + 0.6 + Math.abs(Math.sin(tt * 5.0)) * 0.35 + Math.sin(tt * 1.3) * 0.25, z);
      const dx = x - (u.px ?? x), dz = z - (u.pz ?? z);
      if (dx * dx + dz * dz > 1e-8) u.yaw = Math.atan2(dx, dz);   // 朝向水平运动方向
      u.px = x; u.pz = z;
      m.compose(p, q.setFromEuler(e.set(0, u.yaw || 0, 0)), s.set(1, 1, 1));
      const flap = Math.sin(t * 22 + u.ph) * 1.1;
      for (const side of [1, -1]) {
        w.compose(p.set(0, 0, 0), q.setFromEuler(e.set(0, 0, flap * side)), s.set(side, 1, 1));
        ref.current.setMatrixAt(i * 2 + (side > 0 ? 0 : 1), w.premultiply(m));
      }
    });
    ref.current.instanceMatrix.needsUpdate = true;
  });

  return <instancedMesh ref={ref} args={[wing, BUTTERFLY_MAT, count * 2]} frustumCulled={false} />;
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
