import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FIELD, heightAt, dikeFactor } from '../lib/world.js';
import { getRiverPath, RIVER } from '../lib/corridor.js';
import { charToon, outlineFor } from '../lib/materials.js';
import { mulberry } from '../lib/palette.js';
import { store } from '../store.js';
import { SEASON } from '../lib/seasons.js';
import { WEATHER } from '../lib/weather.js';
import { TOD } from '../lib/palette.js';

// 白鹭：几只站在河边浅水和水田里，人走近会飞走；另外隔一阵会有一两只从头顶飞过。
// 造型用柔和明暗 + 浅色描边；所有动作（转头、啄食、收翅、转弯）都是缓动过渡，避免僵硬。

const WHITE = '#fbfaf6', BEAK = '#e8b23a', LEG = '#2f2925';

// 翅膀：外形带几根分开的飞羽，展向略微下弯、弦向有弧度，不像一张平板
function wingGeometry(span, chord, fingers) {
  const s = new THREE.Shape();
  s.moveTo(0, chord * 0.55);
  s.bezierCurveTo(span * 0.35, chord * 0.75, span * 0.75, chord * 0.6, span, chord * 0.2);
  const step = chord * 0.7 / fingers;
  for (let f = 0; f < fingers; f++) {
    const y = chord * 0.2 - step * f;
    s.lineTo(span * (0.98 - f * 0.05), y - step * 0.5);
    s.lineTo(span * (0.88 - f * 0.06), y - step);
  }
  s.bezierCurveTo(span * 0.6, -chord * 0.55, span * 0.25, -chord * 0.4, 0, -chord * 0.45);
  const g = new THREE.ShapeGeometry(s, 10);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const u = x / span, v = z / chord;
    p.setY(i, -0.12 * span * u * u + 0.05 * chord * (1 - v * v * 4)); // 下弯 + 弦向弧度
  }
  g.computeVertexNormals();
  return g;
}

function useEgretGeometry() {
  return useMemo(() => {
    // 身体：前圆后尖的水滴形
    const body = new THREE.SphereGeometry(1, 24, 18);
    const bp = body.attributes.position;
    for (let i = 0; i < bp.count; i++) {
      const z = bp.getZ(i);
      const taper = z < 0 ? 1 + z * 0.55 : 1 - z * z * 0.1;
      bp.setXYZ(i, bp.getX(i) * 0.1 * taper, bp.getY(i) * 0.1 * taper + (z < 0 ? -z * 0.02 : 0), z * 0.23);
    }
    body.computeVertexNormals();
    const seg = (r0, r1, len) => {
      const c = new THREE.CylinderGeometry(r1, r0, len, 10, 1, true);
      c.translate(0, len / 2, 0);
      return c;
    };
    return {
      body,
      neck: [seg(0.03, 0.026, 0.12), seg(0.026, 0.022, 0.12), seg(0.022, 0.019, 0.11)],
      joint: [0.03, 0.026, 0.022].map((r) => new THREE.SphereGeometry(r, 10, 8)),
      head: (() => { const g = new THREE.SphereGeometry(0.045, 14, 12); g.scale(1, 0.9, 1.2); return g; })(),
      beak: (() => { const g = new THREE.ConeGeometry(0.013, 0.15, 8); g.rotateX(Math.PI / 2); g.translate(0, -0.005, 0.11); return g; })(),
      leg: (() => { const g = new THREE.CylinderGeometry(0.008, 0.01, 0.55, 6); g.translate(0, -0.275, 0); return g; })(),
      foot: new THREE.BoxGeometry(0.08, 0.008, 0.1),
      tail: (() => { const g = new THREE.ConeGeometry(0.06, 0.16, 10); g.rotateX(-Math.PI / 2); g.scale(1, 0.45, 1); return g; })(),
      wing: wingGeometry(0.5, 0.32, 1),
      tip: wingGeometry(0.46, 0.24, 4),
    };
  }, []);
}

const Egret = forwardRef(function Egret({ g }, ref) {
  const root = useRef(), body = useRef(), legs = useRef(), head = useRef();
  const neck = [useRef(), useRef(), useRef()];
  const wingL = useRef(), wingR = useRef(), tipL = useRef(), tipR = useRef();
  const white = charToon(WHITE, { rim: 0.18 }), whiteDS = charToon(WHITE, { rim: 0.1, side: THREE.DoubleSide });
  const beak = charToon(BEAK, { rim: 0 }), leg = charToon(LEG, { rim: 0 });
  const line = outlineFor('#c9cfd8', 0.005);   // 白鹭用很浅的灰蓝描边，只勾一下轮廓

  // 姿势参数（都已在外部缓动过）：
  // fly 0 = 站立 / 1 = 飞行；wing / tip 翅膀内段、外段角度；peck 啄食 0..1；look 转头；sway 颈部轻摆
  useImperativeHandle(ref, () => ({
    root: root.current,
    pose({ fly, wing, tip, peck, look, sway }) {
      const stand = 1 - fly;
      // 脖子三节：站立时 S 形竖起，啄食时向前下探；飞行时缩成 S 贴在胸前
      const j0 = stand * (0.35 + peck * 1.1 + sway * 0.06) + fly * -1.0;
      const j1 = stand * (-0.9 + peck * 0.5 - sway * 0.08) + fly * 2.1;
      const j2 = stand * (0.55 + peck * 0.2) + fly * -0.5;
      neck[0].current.rotation.x = j0;
      neck[1].current.rotation.x = j1;
      neck[2].current.rotation.x = j2;
      neck[0].current.rotation.y = look * stand * 0.6;
      neck[2].current.rotation.y = look * stand * 0.4;
      head.current.rotation.x = -(j0 + j1 + j2) + stand * peck * 0.6;   // 头基本保持水平，啄食时喙朝下
      body.current.rotation.x = stand * (-0.32 + peck * 0.22) + fly * 0.04;
      legs.current.rotation.x = fly * 1.45;                               // 飞行时长腿向后伸直
      legs.current.rotation.z = 0;
      // 翅膀：站立时收拢贴在背上（向后折、缩小），飞行时展开拍动
      for (const [w, t, sgn] of [[wingR, tipR, 1], [wingL, tipL, 1]]) {
        w.current.rotation.set(0, stand * 1.35, stand * -0.25 + fly * wing * sgn);
        w.current.scale.setScalar(0.55 + 0.45 * fly);
        t.current.rotation.set(0, stand * 0.4, fly * tip);
        t.current.scale.setScalar(0.4 + 0.6 * fly);
      }
    },
  }));

  const part = (geo, mat, props, outline) => (
    <group {...props}>
      <mesh geometry={geo} material={mat} castShadow />
      {outline && <mesh geometry={geo} material={line} />}
    </group>
  );

  return (
    <group ref={root} scale={1.35} rotation-order="YXZ">
      <group position={[0, 0.58, 0]}>
        <group ref={body}>
          {part(g.body, white, {}, true)}
          {part(g.tail, white, { position: [0, 0.0, -0.24] })}
          {/* 脖子（三节，关节处有球体衔接，弯曲时是一条顺滑的 S 线）和头 */}
          <group ref={neck[0]} position={[0, 0.04, 0.16]}>
            {part(g.joint[0], white, {})}
            {part(g.neck[0], white, {}, true)}
            <group ref={neck[1]} position={[0, 0.12, 0]}>
              {part(g.joint[1], white, {})}
              {part(g.neck[1], white, {}, true)}
              <group ref={neck[2]} position={[0, 0.12, 0]}>
                {part(g.joint[2], white, {})}
                {part(g.neck[2], white, {}, true)}
                <group ref={head} position={[0, 0.12, 0.01]}>
                  {part(g.head, white, {}, true)}
                  {part(g.beak, beak, {})}
                </group>
              </group>
            </group>
          </group>
          {/* 翅膀：内段 + 外段（外段拍动略有滞后） */}
          <group ref={wingR} position={[0.06, 0.035, 0.02]}>
            {part(g.wing, whiteDS, {})}
            <group ref={tipR} position={[0.49, -0.03, -0.02]}>{part(g.tip, whiteDS, {})}</group>
          </group>
          <group scale-x={-1}>
            <group ref={wingL} position={[0.06, 0.035, 0.02]}>
              {part(g.wing, whiteDS, {})}
              <group ref={tipL} position={[0.49, -0.03, -0.02]}>{part(g.tip, whiteDS, {})}</group>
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

// 角度插值（走最短的方向）
const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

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
        heading: rand() * Math.PI * 2, bank: 0, pitch: 0,
        fly: 0, flap: rand() * 6, flapAmp: 0,
        peck: 0, peckT: 2 + rand() * 4, look: 0, lookCur: 0, lookT: 1,
        from: new THREE.Vector3(), to: new THREE.Vector3(), t: 0, dur: 1, arc: 0, takeoff: false,
        rand: mulberry(1000 + i),
        prev: new THREE.Vector3(),
      };
    });
  }, [spots]);
  const flyoverTimer = useRef(8);
  const clock = useRef(0);

  const startFlight = (b, from, to, arc, takeoff) => {
    b.mode = 'fly';
    b.from.copy(from); b.to.copy(to);
    b.t = 0; b.dur = from.distanceTo(to) / 7; b.arc = arc; b.takeoff = takeoff;
    if (!takeoff) b.heading = Math.atan2(to.x - from.x, to.z - from.z);
  };

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const k = (rate) => 1 - Math.exp(-dt * rate);
    clock.current += dt;
    const player = store.player.pos;

    // 冬天白鹭南飞，场景里没有它们
    // 夜里回巢、大雨天不出来
    const present = SEASON.egrets > 0.5 && WEATHER.p.rain < 0.5 && TOD.night < 0.6;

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
      for (let j = 0; j < n; j++) {
        const off = side.clone().multiplyScalar(j * 3.2).addScaledVector(dir, -j * 2.5);
        const from = center.clone().addScaledVector(dir, -130).add(off); from.y = alt + j;
        const to = center.clone().addScaledVector(dir, 130).add(off); to.y = alt + j + 4;
        startFlight(free[j], from, to, 3, false);
        free[j].flap = j * 1.3;   // 两只不同步拍翅
      }
    }

    birds.forEach((b, i) => {
      const r = refs.current[i];
      if (!r) return;
      r.root.visible = present && b.mode !== 'hidden';
      if (!present || b.mode === 'hidden') return;
      const now = clock.current + i * 3.1;

      if (b.mode === 'stand') {
        b.fly += (0 - b.fly) * k(3);                 // 慢慢收翅
        b.flapAmp += (0 - b.flapAmp) * k(4);
        b.bank += (0 - b.bank) * k(4);
        b.pitch += (0 - b.pitch) * k(4);
        // 啄食：一次完整的低头—抬头（正弦曲线，缓入缓出）
        b.peckT -= dt;
        if (b.peckT <= 0) { b.peck = 0.0001; b.peckT = 3.5 + b.rand() * 6; }
        if (b.peck > 0) { b.peck += dt / 1.1; if (b.peck >= 1) b.peck = 0; }
        // 转头：目标随机变化，头慢慢转过去
        b.lookT -= dt;
        if (b.lookT <= 0) { b.look = (b.rand() - 0.5) * 1.3; b.lookT = 1.8 + b.rand() * 3.5; }
        b.lookCur += (b.look - b.lookCur) * k(2.2);
        // 人走近就飞走
        if (b.pos.distanceTo(player) < 7) {
          const away = b.pos.clone().sub(player).setY(0).normalize();
          away.applyAxisAngle(new THREE.Vector3(0, 1, 0), (b.rand() - 0.5) * 0.8);
          const to = b.pos.clone().addScaledVector(away, 160);
          to.y = b.pos.y + 22;
          startFlight(b, b.pos.clone(), to, 0, true);
        }
      } else if (b.mode === 'fly') {
        b.fly += (1 - b.fly) * k(b.takeoff ? 6 : 3);
        b.t += dt / b.dur;
        const t = Math.min(b.t, 1);
        // 起飞时先用力爬升，再平稳飞远（缓出曲线）
        const climb = b.takeoff ? 1 - Math.pow(1 - Math.min(t * 1.6, 1), 2.2) : t;
        b.prev.copy(b.pos);
        b.pos.lerpVectors(b.from, b.to, t);
        b.pos.y = b.from.y + (b.to.y - b.from.y) * climb + Math.sin(t * Math.PI) * b.arc;
        // 朝向、侧倾、俯仰都缓动：转弯时向内侧倾斜，爬升时抬头
        const dx = b.pos.x - b.prev.x, dz = b.pos.z - b.prev.z, dy = b.pos.y - b.prev.y;
        const hd = Math.hypot(dx, dz);
        if (hd > 1e-5) {
          const target = Math.atan2(dx, dz);
          const before = b.heading;
          b.heading = lerpAngle(b.heading, target, k(3));
          const turnRate = Math.atan2(Math.sin(b.heading - before), Math.cos(b.heading - before)) / dt;
          b.bank += (THREE.MathUtils.clamp(-turnRate * 0.5, -0.5, 0.5) - b.bank) * k(3);
          b.pitch += (THREE.MathUtils.clamp(-Math.atan2(dy, hd) * 0.7, -0.4, 0.4) - b.pitch) * k(3);
        }
        // 拍翅：一阵拍、一阵滑翔，强弱之间平滑过渡；起飞初期拍得又快又用力
        const gliding = !b.takeoff && Math.sin(t * 9.0 + i) > 0.55;
        const starting = b.takeoff && t < 0.25;
        b.flapAmp += ((gliding ? 0.15 : starting ? 1.15 : 0.9) - b.flapAmp) * k(3);
        b.flap += dt * (starting ? 11 : gliding ? 3 : 7);
        if (b.t >= 1) {
          if (i < STANDING) {
            // 落到远处另一个地点，等着下次被惊飞
            const far = spots.filter((s) => Math.hypot(s.x - player.x, s.z - player.z) > 45);
            const s = far[Math.floor(b.rand() * far.length)] || spots[0];
            b.pos.set(s.x, s.y, s.z);
            b.heading = b.rand() * Math.PI * 2;
            b.mode = 'stand';
            b.fly = 0; b.flapAmp = 0; b.bank = 0; b.pitch = 0;
          } else {
            b.mode = 'hidden';
          }
        }
      }

      // 拍翅曲线：下拍快、上抬慢（非对称），外段比内段晚一点；身体随拍翅轻微起伏
      const ph = b.flap;
      const stroke = Math.sin(ph) + 0.28 * Math.sin(2 * ph - 0.6);
      const wing = b.flapAmp * stroke * 0.75 + 0.12 * b.fly;           // 0.12：滑翔时翅膀微微上翘
      const tip = b.flapAmp * Math.sin(ph - 0.8) * 0.55 - 0.05 * b.fly;
      const bob = -Math.sin(ph) * 0.05 * b.flapAmp;
      const breathe = Math.sin(now * 1.6) * 0.006 * (1 - b.fly);
      const peck = b.peck > 0 ? Math.sin(Math.PI * b.peck) : 0;
      const sway = Math.sin(now * 0.7);

      r.root.position.set(b.pos.x, b.pos.y + bob + breathe, b.pos.z);
      r.root.rotation.set(b.pitch, b.heading, b.bank);
      r.pose({ fly: b.fly, wing, tip, peck, look: b.lookCur, sway });
    });
  });

  return birds.map((_, i) => <Egret key={i} g={g} ref={(el) => (refs.current[i] = el)} />);
}
