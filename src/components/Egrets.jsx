import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FIELD, heightAt, dikeFactor } from '../lib/world.js';
import { getRiverPath, RIVER } from '../lib/corridor.js';
import { charToon, outlineFor } from '../lib/materials.js';
import { mulberry, TOD } from '../lib/palette.js';
import { store } from '../store.js';
import { SEASON } from '../lib/seasons.js';
import { WEATHER } from '../lib/weather.js';
import { useModelPack } from '../lib/models.js';

// 白鹭（Blender 雕塑感分段模型）：几只站在河边浅水和水田里，人走近会飞走；另外隔一阵会有一两只从头顶飞过。
const EGRET_BODY_MAT = charToon('#ffffff', { rim: 0.18, vertexColors: true });
const EGRET_WING_MAT = charToon('#ffffff', { rim: 0.10, side: THREE.DoubleSide, vertexColors: true });
const EGRET_LINE_MAT = outlineFor('#c9cfd8', 0.005);
const UP_Y = new THREE.Vector3(0, 1, 0);
const _egDir = new THREE.Vector3(), _egSide = new THREE.Vector3(), _egCenter = new THREE.Vector3();
const _egOff = new THREE.Vector3(), _egFrom = new THREE.Vector3(), _egTo = new THREE.Vector3(), _egAway = new THREE.Vector3();

const Egret = forwardRef(function Egret({ pack }, ref) {
  const root = useRef(), body = useRef(), legs = useRef(), head = useRef();
  const neck0 = useRef(), neck1 = useRef(), neck2 = useRef();
  const wingL = useRef(), wingR = useRef(), tipL = useRef(), tipR = useRef();

  useImperativeHandle(ref, () => ({
    get root() { return root.current; },
    pose(fly, wing, tip, peck, look, sway) {
      const stand = 1 - fly;
      const j0 = stand * (0.35 + peck * 1.1 + sway * 0.06) + fly * -1.0;
      const j1 = stand * (-0.9 + peck * 0.5 - sway * 0.08) + fly * 2.1;
      const j2 = stand * (0.55 + peck * 0.2) + fly * -0.5;
      neck0.current.rotation.x = j0;
      neck1.current.rotation.x = j1;
      neck2.current.rotation.x = j2;
      neck0.current.rotation.y = look * stand * 0.6;
      neck2.current.rotation.y = look * stand * 0.4;
      head.current.rotation.x = -(j0 + j1 + j2) + stand * peck * 0.6;
      body.current.rotation.x = stand * (-0.32 + peck * 0.22) + fly * 0.04;
      legs.current.rotation.x = fly * 1.45;
      legs.current.rotation.z = 0;

      const wy = stand * 1.35, wz = stand * -0.25 + fly * wing, ws = 0.55 + 0.45 * fly;
      const ty = stand * 0.4, tz = fly * tip, ts = 0.4 + 0.6 * fly;
      wingR.current.rotation.set(0, wy, wz);
      wingR.current.scale.setScalar(ws);
      tipR.current.rotation.set(0, ty, tz);
      tipR.current.scale.setScalar(ts);
      wingL.current.rotation.set(0, wy, wz);
      wingL.current.scale.setScalar(ws);
      tipL.current.rotation.set(0, ty, tz);
      tipL.current.scale.setScalar(ts);
    },
  }), []);

  const part = (geo, mat, props, outline) => (
    <group {...props}>
      <mesh geometry={geo} material={mat} castShadow />
      {outline && EGRET_LINE_MAT.visible && <mesh geometry={geo} material={EGRET_LINE_MAT} />}
    </group>
  );

  return (
    <group ref={root} scale={1.35} rotation-order="YXZ">
      <group position={[0, 0.58, 0]}>
        <group ref={body}>
          {part(pack.egret_body, EGRET_BODY_MAT, {}, true)}
          {/* 脖子三段 + 冠羽与长喙头部 */}
          <group ref={neck0} position={[0, 0.04, 0.16]}>
            {part(pack.egret_neck_0, EGRET_BODY_MAT, {}, true)}
            <group ref={neck1} position={[0, 0.12, 0]}>
              {part(pack.egret_neck_1, EGRET_BODY_MAT, {}, true)}
              <group ref={neck2} position={[0, 0.12, 0]}>
                {part(pack.egret_neck_2, EGRET_BODY_MAT, {}, true)}
                <group ref={head} position={[0, 0.11, 0.01]}>
                  {part(pack.egret_head, EGRET_BODY_MAT, {}, true)}
                </group>
              </group>
            </group>
          </group>
          {/* 翅膀：内段 + 外段飞羽 */}
          <group ref={wingR} position={[0.06, 0.035, 0.02]}>
            {part(pack.egret_wing, EGRET_WING_MAT, {})}
            <group ref={tipR} position={[0.49, -0.048, 0.0]}>{part(pack.egret_tip, EGRET_WING_MAT, {})}</group>
          </group>
          <group scale-x={-1}>
            <group ref={wingL} position={[0.06, 0.035, 0.02]}>
              {part(pack.egret_wing, EGRET_WING_MAT, {})}
              <group ref={tipL} position={[0.49, -0.048, 0.0]}>{part(pack.egret_tip, EGRET_WING_MAT, {})}</group>
            </group>
          </group>
        </group>
        {/* 细长涉水腿与三趾 */}
        <group ref={legs} position={[0, -0.02, -0.02]}>
          {part(pack.egret_legs, EGRET_BODY_MAT, {})}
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
  const pack = useModelPack('models/creatures.bin');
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
      const ang = Math.random() < 0.6 ? Math.PI * (Math.random() < 0.5 ? 0 : 1) + (Math.random() - 0.5) * 0.6 : Math.random() * Math.PI * 2;
      _egDir.set(Math.sin(ang), 0, Math.cos(ang));
      _egSide.set(_egDir.z, 0, -_egDir.x);
      _egCenter.copy(player).addScaledVector(_egSide, (Math.random() - 0.5) * 40);
      const alt = player.y + 9 + Math.random() * 6;
      const want = Math.random() < 0.5 ? 1 : 2;
      let launched = 0;
      for (let idx = 0; idx < birds.length && launched < want; idx++) {
        if (birds[idx].mode !== 'hidden') continue;
        _egOff.copy(_egSide).multiplyScalar(launched * 3.2).addScaledVector(_egDir, -launched * 2.5);
        _egFrom.copy(_egCenter).addScaledVector(_egDir, -130).add(_egOff); _egFrom.y = alt + launched;
        _egTo.copy(_egCenter).addScaledVector(_egDir, 130).add(_egOff); _egTo.y = alt + launched + 4;
        startFlight(birds[idx], _egFrom, _egTo, 3, false);
        birds[idx].flap = launched * 1.3;   // 两只不同步拍翅
        launched++;
      }
    }

    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      const r = refs.current[i];
      const rootObj = r?.root;
      if (!rootObj) continue;
      rootObj.visible = present && b.mode !== 'hidden';
      if (!present || b.mode === 'hidden') continue;
      const now = clock.current + i * 3.1;
      const k3 = 1 - Math.exp(-dt * 3), k4 = 1 - Math.exp(-dt * 4);

      if (b.mode === 'stand') {
        b.fly += (0 - b.fly) * k3;                 // 慢慢收翅
        b.flapAmp += (0 - b.flapAmp) * k4;
        b.bank += (0 - b.bank) * k4;
        b.pitch += (0 - b.pitch) * k4;
        // 啄食：一次完整的低头—抬头（正弦曲线，缓入缓出）
        b.peckT -= dt;
        if (b.peckT <= 0) { b.peck = 0.0001; b.peckT = 3.5 + b.rand() * 6; }
        if (b.peck > 0) { b.peck += dt / 1.1; if (b.peck >= 1) b.peck = 0; }
        // 转头：目标随机变化，头慢慢转过去
        b.lookT -= dt;
        if (b.lookT <= 0) { b.look = (b.rand() - 0.5) * 1.3; b.lookT = 1.8 + b.rand() * 3.5; }
        b.lookCur += (b.look - b.lookCur) * (1 - Math.exp(-dt * 2.2));
        // 人走近就飞走
        if (b.pos.distanceToSquared(player) < 49) {
          _egAway.copy(b.pos).sub(player).setY(0).normalize();
          _egAway.applyAxisAngle(UP_Y, (b.rand() - 0.5) * 0.8);
          _egTo.copy(b.pos).addScaledVector(_egAway, 160);
          _egTo.y = b.pos.y + 22;
          _egFrom.copy(b.pos);
          startFlight(b, _egFrom, _egTo, 0, true);
        }
      } else if (b.mode === 'fly') {
        b.fly += (1 - b.fly) * (b.takeoff ? (1 - Math.exp(-dt * 6)) : k3);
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
          b.heading = lerpAngle(b.heading, target, k3);
          const turnRate = Math.atan2(Math.sin(b.heading - before), Math.cos(b.heading - before)) / dt;
          b.bank += (THREE.MathUtils.clamp(-turnRate * 0.5, -0.5, 0.5) - b.bank) * k3;
          b.pitch += (THREE.MathUtils.clamp(-Math.atan2(dy, hd) * 0.7, -0.4, 0.4) - b.pitch) * k3;
        }
        // 拍翅：一阵拍、一阵滑翔，强弱之间平滑过渡；起飞初期拍得又快又用力
        const gliding = !b.takeoff && Math.sin(t * 9.0 + i) > 0.55;
        const starting = b.takeoff && t < 0.25;
        b.flapAmp += ((gliding ? 0.15 : starting ? 1.15 : 0.9) - b.flapAmp) * k3;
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

      rootObj.position.set(b.pos.x, b.pos.y + bob + breathe, b.pos.z);
      rootObj.rotation.set(b.pitch, b.heading, b.bank);
      r.pose(b.fly, wing, tip, peck, b.lookCur, sway);
    }
  });

  if (!pack) return null;
  return birds.map((_, i) => <Egret key={i} pack={pack} ref={(el) => (refs.current[i] = el)} />);
}
