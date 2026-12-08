import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FIELD, heightAt, dikeFactor } from '../lib/world.js';
import { getRiverPath, RIVER } from '../lib/corridor.js';
import { charToon, OUTLINE } from '../lib/materials.js';
import { mulberry } from '../lib/palette.js';
import { store } from '../store.js';
import { SEASON } from '../lib/seasons.js';

// 白鹭：几只站在河边浅水和水田里，人走近会飞走；另外隔一阵会有一两只从头顶飞过。

const WHITE = '#fbfaf6', BEAK = '#e8b23a', LEG = '#2a2522';

function useEgretGeometry() {
  return useMemo(() => {
    const wing = (() => {
      // 翅膀形状：前缘圆润、后缘略带羽毛锯齿，沿 +x 展开
      const s = new THREE.Shape();
      s.moveTo(0, 0.1);
      s.bezierCurveTo(0.18, 0.16, 0.42, 0.14, 0.5, 0.06);
      s.lineTo(0.5, -0.12);
      s.lineTo(0.38, -0.16); s.lineTo(0.3, -0.12); s.lineTo(0.2, -0.17); s.lineTo(0.1, -0.13);
      s.lineTo(0, -0.16);
      const g = new THREE.ShapeGeometry(s, 8);
      g.rotateX(-Math.PI / 2);
      return g;
    })();
    const tip = (() => {
      const s = new THREE.Shape();
      s.moveTo(0, 0.06);
      s.bezierCurveTo(0.2, 0.08, 0.38, 0.02, 0.46, -0.06);
      s.lineTo(0.3, -0.1); s.lineTo(0.2, -0.08); s.lineTo(0.1, -0.12); s.lineTo(0, -0.12);
      const g = new THREE.ShapeGeometry(s, 8);
      g.rotateX(-Math.PI / 2);
      return g;
    })();
    return {
      body: new THREE.SphereGeometry(1, 16, 12),
      neck: (() => { const g = new THREE.CapsuleGeometry(0.028, 0.2, 4, 8); g.translate(0, 0.13, 0); return g; })(),
      head: new THREE.SphereGeometry(0.05, 12, 10),
      beak: (() => { const g = new THREE.ConeGeometry(0.014, 0.15, 6); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.1); return g; })(),
      leg: (() => { const g = new THREE.CylinderGeometry(0.009, 0.009, 0.55, 5); g.translate(0, -0.275, 0); return g; })(),
      foot: new THREE.BoxGeometry(0.08, 0.008, 0.1),
      tail: (() => { const g = new THREE.ConeGeometry(0.07, 0.18, 8); g.rotateX(-Math.PI / 2); return g; })(),
      wing, tip,
    };
  }, []);
}

const Egret = forwardRef(function Egret({ g }, ref) {
  const root = useRef(), body = useRef(), neckA = useRef(), neckB = useRef(), head = useRef(), legs = useRef();
  const wingL = useRef(), wingR = useRef(), tipL = useRef(), tipR = useRef();
  const white = charToon(WHITE, { rim: 0.3 }), whiteDS = charToon(WHITE, { rim: 0.2, side: THREE.DoubleSide });
  const beak = charToon(BEAK, { rim: 0 }), leg = charToon(LEG, { rim: 0 });

  // pose: 0 = 站立，1 = 飞行；flap: 拍翅相位；peck: 低头啄食 0..1
  useImperativeHandle(ref, () => ({
    root: root.current,
    pose(fly, flap, peck, look) {
      const stand = 1 - fly;
      // 站立：脖子 S 形竖起；飞行：脖子缩成 S 贴在身前
      neckA.current.rotation.x = stand * (0.25 + peck * 1.5) + fly * -0.5;
      neckB.current.rotation.x = stand * (-0.75 + peck * 0.4) + fly * 2.2;
      head.current.rotation.x = stand * (0.5 + peck * 0.3) + fly * -1.6;
      neckA.current.rotation.y = look * stand;
      body.current.rotation.x = stand * (-0.35 + peck * 0.25) + fly * 0.05;
      legs.current.rotation.x = fly * 1.45;          // 飞行时长腿向后伸直
      const show = fly > 0.05;
      wingL.current.visible = wingR.current.visible = show;
      const amp = 0.95 * fly;
      wingL.current.rotation.z = Math.sin(flap) * amp;
      wingR.current.rotation.z = -Math.sin(flap) * amp;
      tipL.current.rotation.z = Math.sin(flap - 0.9) * amp * 0.6;
      tipR.current.rotation.z = -Math.sin(flap - 0.9) * amp * 0.6;
    },
  }));

  const part = (geo, mat, props, outline) => (
    <group {...props}>
      <mesh geometry={geo} material={mat} castShadow />
      {outline && <mesh geometry={geo} material={OUTLINE} />}
    </group>
  );

  return (
    <group ref={root} scale={1.35}>
      <group position={[0, 0.58, 0]}>
        <group ref={body}>
          {part(g.body, white, { scale: [0.1, 0.1, 0.22] }, true)}
          {part(g.tail, white, { position: [0, -0.01, -0.24] })}
          {/* 脖子（两节）和头 */}
          <group ref={neckA} position={[0, 0.04, 0.17]}>
            {part(g.neck, white, {}, true)}
            <group ref={neckB} position={[0, 0.26, 0]}>
              {part(g.neck, white, {}, true)}
              <group ref={head} position={[0, 0.27, 0]}>
                {part(g.head, white, {}, true)}
                {part(g.beak, beak, { position: [0, -0.005, 0.01] })}
              </group>
            </group>
          </group>
          {/* 翅膀：内段 + 外段，拍动时外段略有滞后 */}
          <group ref={wingR} position={[0.07, 0.03, 0.03]}>
            {part(g.wing, whiteDS, {})}
            <group ref={tipR} position={[0.5, 0, -0.02]}>{part(g.tip, whiteDS, {})}</group>
          </group>
          <group scale-x={-1}>
            <group ref={wingL} position={[0.07, 0.03, 0.03]}>
              {part(g.wing, whiteDS, {})}
              <group ref={tipL} position={[0.5, 0, -0.02]}>{part(g.tip, whiteDS, {})}</group>
            </group>
          </group>
        </group>
        {/* 细长的黑腿 */}
        <group ref={legs} position={[0, -0.02, -0.02]}>
          {[-0.035, 0.035].map((x) => (
            <group key={x} position={[x, 0, 0]}>
              {part(g.leg, leg, {})}
              {part(g.foot, leg, { position: [0, -0.55, 0.02] })}
            </group>
          ))}
        </group>
      </group>
    </group>
  );
});

// 可以站立的地点：河边浅水、水田里（离出生点远一些）
function buildSpots() {
  const rand = mulberry(515);
  const spots = [];
  const river = getRiverPath();
  for (let tries = 0; spots.length < 10 && tries < 400; tries++) {
    const i = Math.floor(rand() * (river.xs.length - 1));
    const x0 = river.xs[i], z0 = river.zs[i];
    if (Math.hypot(x0, z0) > 170) continue;
    const tx = river.xs[i + 1] - x0, tz = river.zs[i + 1] - z0, l = Math.hypot(tx, tz);
    const side = rand() < 0.5 ? -1 : 1, d = (RIVER.half - 0.7) * side;
    const x = x0 + (tz / l) * d, z = z0 + (-tx / l) * d;
    spots.push({ x, z });
  }
  for (let tries = 0; spots.length < 18 && tries < 400; tries++) {
    const x = (rand() * 2 - 1) * (FIELD.half - 5), z = (rand() * 2 - 1) * (FIELD.half - 5);
    if (dikeFactor(x, z) > 0 || Math.hypot(x, z) < 18) continue;
    spots.push({ x, z });
  }
  return spots.map((s) => ({ ...s, y: heightAt(s.x, s.z) }));
}

const STANDING = 3, FLYERS = 2;

export function Egrets() {
  const g = useEgretGeometry();
  const refs = useRef([]);
  const spots = useMemo(buildSpots, []);
  const birds = useMemo(() => {
    const rand = mulberry(99);
    return Array.from({ length: STANDING + FLYERS }, (_, i) => {
      const spot = spots[(i * 5) % spots.length];
      return {
        mode: i < STANDING ? 'stand' : 'hidden',
        pos: new THREE.Vector3(spot.x, spot.y, spot.z),
        heading: rand() * Math.PI * 2,
        fly: 0, flap: rand() * 6, peck: 0, peckT: 2 + rand() * 4, look: 0, lookT: 1,
        from: new THREE.Vector3(), to: new THREE.Vector3(), t: 0, dur: 1, arc: 0, takeoff: false,
        rand: mulberry(1000 + i),
      };
    });
  }, [spots]);
  const flyoverTimer = useRef(8);

  const startFlight = (b, from, to, arc, takeoff) => {
    b.mode = 'fly';
    b.from.copy(from); b.to.copy(to);
    b.t = 0; b.dur = from.distanceTo(to) / 7.5; b.arc = arc; b.takeoff = takeoff;
  };

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const player = store.player.pos;

    // 冬天白鹭南飞，场景里没有它们
    const present = SEASON.egrets > 0.5;

    // 隔一阵安排一次飞越：一只或两只，沿着大致平行于河或横穿稻田的方向
    flyoverTimer.current -= dt;
    if (present && flyoverTimer.current <= 0) {
      flyoverTimer.current = 20 + Math.random() * 25;
      const free = birds.filter((b) => b.mode === 'hidden');
      const n = Math.min(free.length, Math.random() < 0.5 ? 1 : 2);
      const ang = Math.random() < 0.6 ? Math.PI * (Math.random() < 0.5 ? 0 : 1) + (Math.random() - 0.5) * 0.6 : Math.random() * Math.PI * 2;
      const dir = new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang));
      const side = new THREE.Vector3(dir.z, 0, -dir.x);
      const center = player.clone().addScaledVector(side, (Math.random() - 0.5) * 40);
      const alt = player.y + 9 + Math.random() * 6;
      for (let k = 0; k < n; k++) {
        const off = side.clone().multiplyScalar(k * 3.2).addScaledVector(dir, -k * 2.5);
        const from = center.clone().addScaledVector(dir, -130).add(off); from.y = alt + k;
        const to = center.clone().addScaledVector(dir, 130).add(off); to.y = alt + k + 4;
        startFlight(free[k], from, to, 3, false);
      }
    }

    birds.forEach((b, i) => {
      const r = refs.current[i];
      if (!r) return;
      r.root.visible = present && b.mode !== 'hidden';
      if (!present || b.mode === 'hidden') return;

      if (b.mode === 'stand') {
        b.fly = Math.max(0, b.fly - dt * 3);
        // 偶尔低头啄食、转头张望
        b.peckT -= dt;
        if (b.peckT <= 0) { b.peck = 1; b.peckT = 3 + b.rand() * 6; }
        b.peck = Math.max(0, b.peck - dt * 1.6);
        b.lookT -= dt;
        if (b.lookT <= 0) { b.look = (b.rand() - 0.5) * 1.4; b.lookT = 1.5 + b.rand() * 3; }
        // 人走近就飞走
        if (b.pos.distanceTo(player) < 7) {
          const away = b.pos.clone().sub(player).setY(0).normalize();
          away.applyAxisAngle(new THREE.Vector3(0, 1, 0), (b.rand() - 0.5) * 0.8);
          const to = b.pos.clone().addScaledVector(away, 160);
          to.y = b.pos.y + 22;
          startFlight(b, b.pos.clone(), to, 0, true);
        }
      } else if (b.mode === 'fly') {
        b.fly = Math.min(1, b.fly + dt * 4);
        b.t += dt / b.dur;
        const t = b.t;
        // 起飞时先猛地爬升，再平稳飞远
        const k = b.takeoff ? 1 - Math.pow(1 - Math.min(t * 1.6, 1), 2) : t;
        const prev = b.pos.clone();
        b.pos.lerpVectors(b.from, b.to, t);
        b.pos.y = b.from.y + (b.to.y - b.from.y) * k + Math.sin(t * Math.PI) * b.arc;
        const dx = b.pos.x - prev.x, dz = b.pos.z - prev.z;
        if (dx * dx + dz * dz > 1e-8) b.heading = Math.atan2(dx, dz);
        // 拍几下、滑翔一会儿
        const glide = !b.takeoff && Math.sin(t * 9.0 + i) > 0.55;
        b.flap += dt * (b.takeoff && t < 0.25 ? 13 : glide ? 1.5 : 8.5);
        if (t >= 1) {
          if (i < STANDING) {
            // 落到远处另一个地点，等着下次被惊飞
            const far = spots.filter((s) => Math.hypot(s.x - player.x, s.z - player.z) > 45);
            const s = far[Math.floor(b.rand() * far.length)] || spots[0];
            b.pos.set(s.x, s.y, s.z);
            b.heading = b.rand() * Math.PI * 2;
            b.mode = 'stand';
            b.fly = 0;
          } else {
            b.mode = 'hidden';
          }
        }
      }

      r.root.position.copy(b.pos);
      r.root.rotation.y = b.heading;
      r.root.rotation.z = b.mode === 'fly' ? Math.sin(b.t * 6 + i) * 0.08 : 0;
      r.pose(b.fly, b.flap, b.peck, b.look);
    });
  });

  return birds.map((_, i) => <Egret key={i} g={g} ref={(el) => (refs.current[i] = el)} />);
}
