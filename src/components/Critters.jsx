import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FIELD, heightAt } from '../lib/world.js';
import { mulberry, TOD } from '../lib/palette.js';
import { SEASON } from '../lib/seasons.js';
import { WEATHER } from '../lib/weather.js';
import { LAYOUT } from '../lib/layout.js';
import { toon } from '../lib/materials.js';
import { useModelPack } from '../lib/models.js';

// 田间的小生物（Blender 建模）：蜻蜓、蝴蝶、电线上的小鸟。

// ---------- 蜻蜓：在稻田上空绕圈、走走停停 ----------
const WING_POSE = [[1, 0.04], [-1, 0.04], [1, -0.03], [-1, -0.03]];
const FLY_BODY_MAT = toon('#ffffff', { vertexColors: true });
const FLY_WING_MAT = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });

export function Dragonflies({ count = 26 }) {
  const pack = useModelPack('models/creatures.bin');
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

  const bodies = useRef(), wings = useRef();
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), w: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), s: new THREE.Vector3(), p: new THREE.Vector3(), zero: new THREE.Matrix4().makeTranslation(0, -9999, 0) }), []);

  useFrame(({ clock }) => {
    if (!pack || !bodies.current || !wings.current) return;
    const shown = SEASON.dragonflies * (1 - Math.min(1, WEATHER.p.rain * 2)) * (1 - TOD.night);
    const visibleCount = Math.min(flies.length, Math.max(0, Math.ceil(shown * flies.length)));
    bodies.current.count = visibleCount;
    wings.current.count = visibleCount * 4;
    const vis = visibleCount > 0;
    bodies.current.visible = vis;
    wings.current.visible = vis;
    if (!vis) return;

    const t = clock.elapsedTime, { m, w, q, e, s, p } = tmp;
    for (let i = 0; i < visibleCount; i++) {
      const u = flies[i];
      const tt = t * u.sp + u.ph;
      const jerk = tt + Math.sin(tt * 2.3) * 0.35;
      p.set(u.cx + Math.cos(jerk) * u.r + Math.sin(jerk * 1.7) * 1.2, u.hgt + Math.sin(tt * 3.1) * 0.25, u.cz + Math.sin(jerk * 0.8) * u.r);
      const dx = p.x - u.pos.x, dz = p.z - u.pos.z;
      if (dx * dx + dz * dz > 1e-8) u.yaw = Math.atan2(dx, dz);
      u.pos.copy(p);
      m.compose(p, q.setFromEuler(e.set(0, u.yaw, 0)), s.set(1, 1, 1));
      bodies.current.setMatrixAt(i, m);
      const flap = Math.sin(t * 60 + u.ph) * 0.5;
      for (let k = 0; k < 4; k++) {
        const side = WING_POSE[k][0], wz = WING_POSE[k][1];
        w.compose(p.set(0, 0, wz), q.setFromEuler(e.set(0, 0, (k % 2 ? -1 : 1) * flap)), s.set(side, 1, 1));
        wings.current.setMatrixAt(i * 4 + k, w.premultiply(m));
      }
    }
    bodies.current.instanceMatrix.needsUpdate = true;
    wings.current.instanceMatrix.needsUpdate = true;
  });

  if (!pack) return null;
  return (
    <group name="dragonflies">
      <instancedMesh ref={bodies} args={[pack.dragonfly_body, FLY_BODY_MAT, count]} frustumCulled={false} />
      <instancedMesh ref={wings} args={[pack.dragonfly_wing, FLY_WING_MAT, count * 4]} frustumCulled={false} />
    </group>
  );
}

// ---------- 蝴蝶：贴着田埂和花丛翩翩飞 ----------
const BUTTERFLY_MAT = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide });
export function Butterflies({ count = 16 }) {
  const pack = useModelPack('models/creatures.bin');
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

  const ref = useRef();
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), w: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), s: new THREE.Vector3(), p: new THREE.Vector3(), zero: new THREE.Matrix4().makeTranslation(0, -9999, 0) }), []);
  useLayoutEffect(() => {
    if (!pack || !ref.current) return;
    const c = new THREE.Color();
    flies.forEach((f, i) => { ref.current.setColorAt(i * 2, c.set(f.color)); ref.current.setColorAt(i * 2 + 1, c); });
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [flies, pack]);
  useFrame(({ clock }) => {
    if (!pack || !ref.current) return;
    const shown = SEASON.butterflies * (1 - Math.min(1, WEATHER.p.rain * 2)) * (1 - TOD.night);
    const visibleCount = Math.min(flies.length, Math.max(0, Math.ceil(shown * flies.length)));
    ref.current.count = visibleCount * 2;
    const vis = visibleCount > 0;
    ref.current.visible = vis;
    if (!vis) return;

    const t = clock.elapsedTime, { m, w, q, e, s, p } = tmp;
    for (let i = 0; i < visibleCount; i++) {
      const u = flies[i];
      const tt = t * u.sp + u.ph;
      const a = Math.sin(tt) * u.span;
      const wob = Math.sin(tt * 3.7) * 0.6 + Math.sin(tt * 1.9) * 0.4;
      const x = u.vertical ? u.cx + wob : u.cx + a;
      const z = u.vertical ? u.cz + a : u.cz + wob;
      p.set(x, heightAt(x, z) + 0.6 + Math.abs(Math.sin(tt * 5.0)) * 0.35 + Math.sin(tt * 1.3) * 0.25, z);
      const dx = x - (u.px ?? x), dz = z - (u.pz ?? z);
      if (dx * dx + dz * dz > 1e-8) u.yaw = Math.atan2(dx, dz);
      u.px = x; u.pz = z;
      m.compose(p, q.setFromEuler(e.set(0, u.yaw || 0, 0)), s.set(1, 1, 1));
      const flap = Math.sin(t * 22 + u.ph) * 1.1;
      w.compose(p.set(0, 0, 0), q.setFromEuler(e.set(0, 0, flap)), s.set(1, 1, 1));
      ref.current.setMatrixAt(i * 2, w.premultiply(m));
      w.compose(p.set(0, 0, 0), q.setFromEuler(e.set(0, 0, -flap)), s.set(-1, 1, 1));
      ref.current.setMatrixAt(i * 2 + 1, w.premultiply(m));
    }
    ref.current.instanceMatrix.needsUpdate = true;
  });

  if (!pack) return null;
  return <instancedMesh ref={ref} args={[pack.butterfly_wing, BUTTERFLY_MAT, count * 2]} frustumCulled={false} />;
}

// ---------- 停在电线上的小鸟（Blender 建模 + 偶尔转头） ----------
const BIRD_MAT = toon('#ffffff', { vertexColors: true });
export function WireBirds({ count = 9 }) {
  const pack = useModelPack('models/creatures.bin');
  const birds = useMemo(() => {
    const rand = mulberry(2024);
    const poles = LAYOUT.poles;
    return Array.from({ length: count }, () => {
      const i = Math.floor(rand() * (poles.length - 1));
      const t = 0.15 + rand() * 0.7;
      const a = poles[i], b = poles[i + 1];
      const off = rand() < 0.5 ? -0.7 : 0.7;
      return {
        pos: [a.x + (b.x - a.x) * t + off, a.y + 6.65 + (b.y - a.y) * t - Math.sin(t * Math.PI) * 0.9, a.z],
        rot: rand() < 0.5 ? 0 : Math.PI,
        ph: rand() * 10,
      };
    });
  }, [count]);
  const refs = useRef([]);
  const groupRef = useRef();
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (groupRef.current) groupRef.current.visible = WEATHER.p.rain < 0.45;
    refs.current.forEach((h, i) => {
      if (!h) return;
      const ph = birds[i].ph;
      h.rotation.y = Math.sin(Math.floor(t * 0.7 + ph) * 12.9898) * 0.9;
    });
  });
  if (!pack) return null;
  return (
    <group ref={groupRef}>
      {birds.map((b, i) => (
        <group key={i} position={b.pos} rotation-y={b.rot}>
          <mesh geometry={pack.wire_bird_body} material={BIRD_MAT} castShadow />
          <group ref={(el) => (refs.current[i] = el)} position={[0, 0.132, 0.045]}>
            <mesh geometry={pack.wire_bird_head} material={BIRD_MAT} castShadow />
          </group>
        </group>
      ))}
    </group>
  );
}
