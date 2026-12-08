import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { charToon, outlineFor } from '../lib/materials.js';

// 原创角色：戴斗笠、脖子上搭着毛巾、背着捕虫网的乡下小孩
const C = {
  skin: '#f2c094',
  skinShade: '#e3a77a',
  hair: '#2e2119',
  shirt: '#f7f3ea',
  shorts: '#3f6fb5',
  shortsHem: '#355f9c',
  straw: '#e6c47c',
  strawDark: '#c9a45e',
  band: '#c8483b',
  towel: '#fbfaf5',
  towelStripe: '#5b8fd6',
  sandal: '#2f4f7a',
  eye: '#24180f',
  mouth: '#a8473a',
  cheek: '#f29a8a',
  netPole: '#b88a4f',
  net: '#ffffff',
};

// 四季衣着：sleeve = 0 无袖 / 1 短袖 / 2 长袖；longPants = 长裤；hat = 斗笠 / 毛线帽；towel = 毛巾或围巾配色
const OUTFITS = {
  spring: { shirt: '#9fcbe6', sleeve: 1, shorts: '#3f6fb5', hem: '#355f9c', longPants: false, hat: 'straw', towel: C.towel, stripe: C.towelStripe, bulk: 1 },
  summer: { shirt: C.shirt, sleeve: 0, shorts: C.shorts, hem: C.shortsHem, longPants: false, hat: 'straw', towel: C.towel, stripe: C.towelStripe, bulk: 1 },
  autumn: { shirt: '#e6d0a0', sleeve: 2, shorts: '#6b5a45', hem: '#5a4a38', longPants: true, hat: 'straw', towel: C.towel, stripe: '#c8483b', bulk: 1.03 },
  winter: { shirt: '#c8483b', sleeve: 2, shorts: '#3f4f6b', hem: '#34425a', longPants: true, hat: 'beanie', towel: '#f0b03a', stripe: '#fff4dc', bulk: 1.12 },
};

// 一个零件：toon 材质 + 可选描边
function Part({ geo, color, outline = false, rim, side, ...props }) {
  const mat = charToon(color, { rim, side });
  return (
    <group {...props}>
      <mesh geometry={geo} material={mat} castShadow />
      {outline && <mesh geometry={geo} material={outlineFor(color)} />}
    </group>
  );
}

// 共享几何体（只创建一次）
function useGeometries() {
  return useMemo(() => {
    const g = {
      sphere: new THREE.SphereGeometry(1, 24, 18),
      sphereLow: new THREE.SphereGeometry(1, 10, 8),
      torso: new THREE.CapsuleGeometry(0.19, 0.24, 8, 18),
      upperArm: new THREE.CapsuleGeometry(0.058, 0.15, 6, 12),
      foreArm: new THREE.CapsuleGeometry(0.052, 0.14, 6, 12),
      thigh: new THREE.CapsuleGeometry(0.075, 0.13, 6, 12),
      shin: new THREE.CapsuleGeometry(0.066, 0.15, 6, 12),
      shortsBody: new THREE.CylinderGeometry(0.2, 0.225, 0.18, 20),
      shortsLeg: new THREE.CylinderGeometry(0.092, 0.1, 0.14, 14),
      hatCone: new THREE.ConeGeometry(0.56, 0.27, 40, 1, true),
      hatUnder: new THREE.ConeGeometry(0.55, 0.26, 40, 1, true),
      ring: new THREE.TorusGeometry(1, 0.012, 4, 40),
      band: new THREE.TorusGeometry(0.205, 0.024, 8, 32),
      towelLoop: new THREE.TorusGeometry(0.15, 0.035, 8, 28, Math.PI * 1.35),
      towelEnd: new THREE.BoxGeometry(0.075, 0.2, 0.025),
      towelStripe: new THREE.BoxGeometry(0.078, 0.022, 0.027),
      sole: new THREE.BoxGeometry(0.1, 0.022, 0.19),
      foot: new THREE.CapsuleGeometry(0.045, 0.08, 4, 8),
      strap: new THREE.TorusGeometry(0.045, 0.01, 4, 12, Math.PI),
      brow: new THREE.CapsuleGeometry(0.009, 0.045, 3, 6),
      mouth: new THREE.TorusGeometry(0.03, 0.008, 4, 12, Math.PI * 0.8),
      pole: new THREE.CylinderGeometry(0.012, 0.012, 1.05, 6),
      netRing: new THREE.TorusGeometry(0.15, 0.01, 4, 20),
      netBag: new THREE.ConeGeometry(0.15, 0.26, 14, 1, true),
    };
    g.bangs = (() => {
      const c = new THREE.ConeGeometry(0.06, 0.13, 6);
      c.rotateX(Math.PI);
      return c;
    })();
    // 头发：只保留上半球的后侧，额头露出来
    g.hair = new THREE.SphereGeometry(1, 24, 16, Math.PI * 0.1, Math.PI * 2, 0, Math.PI * 0.55);
    // 下巴系带：一条从斗笠两侧绕过下巴的细线
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.2, 0.12, -0.02), new THREE.Vector3(-0.17, -0.12, 0.05),
      new THREE.Vector3(0, -0.25, 0.1), new THREE.Vector3(0.17, -0.12, 0.05), new THREE.Vector3(0.2, 0.12, -0.02),
    ]);
    g.chinStrap = new THREE.TubeGeometry(curve, 24, 0.006, 4);
    return g;
  }, []);
}

// 手臂 / 腿：两节，带肘 / 膝关节
const Arm = forwardRef(function Arm({ g, side, o }, ref) {
  const upper = useRef(), elbow = useRef();
  useImperativeHandle(ref, () => ({ upper: upper.current, elbow: elbow.current }));
  return (
    <group ref={upper} position={[side * 0.25, 0.97, 0]}>
      <Part geo={g.upperArm} color={o.sleeve >= 1 ? o.shirt : C.skin} outline position={[0, -0.11, 0]} scale={o.sleeve >= 1 ? [o.bulk * 1.12, 1, o.bulk * 1.12] : 1} />
      <group ref={elbow} position={[0, -0.22, 0]}>
        <Part geo={g.foreArm} color={o.sleeve >= 2 ? o.shirt : C.skin} outline position={[0, -0.1, 0]} scale={o.sleeve >= 2 ? [o.bulk * 1.1, 1, o.bulk * 1.1] : 1} />
        <Part geo={g.sphere} color={C.skin} outline position={[0, -0.22, 0.01]} scale={[0.058, 0.064, 0.05]} />
      </group>
    </group>
  );
});

const Leg = forwardRef(function Leg({ g, side, o }, ref) {
  const hip = useRef(), knee = useRef();
  useImperativeHandle(ref, () => ({ hip: hip.current, knee: knee.current }));
  return (
    <group ref={hip} position={[side * 0.1, 0.47, 0]}>
      <Part geo={g.shortsLeg} color={o.shorts} outline position={[0, -0.03, 0]} />
      <Part geo={g.thigh} color={o.longPants ? o.shorts : C.skin} outline position={[0, -0.1, 0]} scale={o.longPants ? [1.12, 1, 1.12] : 1} />
      <group ref={knee} position={[0, -0.19, 0]}>
        <Part geo={g.shin} color={o.longPants ? o.shorts : C.skin} outline position={[0, -0.11, 0]} scale={o.longPants ? [1.15, 1, 1.15] : 1} />
        {/* 夹脚拖鞋 */}
        <group position={[0, -0.255, 0.03]}>
          <Part geo={g.foot} color={C.skin} rotation-x={Math.PI / 2} position={[0, 0.03, 0.01]} />
          <Part geo={g.sole} color={C.sandal} position={[0, 0, 0.01]} />
          <Part geo={g.strap} color={C.sandal} position={[0, 0.03, 0.03]} rotation-x={-0.4} />
        </group>
      </group>
    </group>
  );
});

// 通过 ref 暴露 animate(dt, state)，由 <Player> 每帧调用
export const Character = forwardRef(function Character({ season = 'summer', ...props }, ref) {
  const o = OUTFITS[season] || OUTFITS.summer;
  const g = useGeometries();
  const r = {
    body: useRef(), torso: useRef(), head: useRef(), hat: useRef(),
    eyeL: useRef(), eyeR: useRef(), towelL: useRef(), towelR: useRef(),
    armL: useRef(), armR: useRef(), legL: useRef(), legR: useRef(),
  };
  const st = useRef({
    phase: 0, t: 0,
    amp: 0, run: 0, air: 0, wade: 0, tuck: 0.6, turn: 0,
    blink: 3, blinkT: 0,
    look: 0, lookTarget: 0, lookTimer: 2,
    hatVel: 0, hatAng: 0, prevBob: 0,
    squash: 0, wasAir: false,
    lean: 0,
  });

  // 所有关节都是“朝目标缓动”而不是直接设值：起步、停下、起跳、落地都会自然过渡
  const ease = (obj, axis, target, k) => { obj.rotation[axis] += (target - obj.rotation[axis]) * k; };

  useImperativeHandle(ref, () => ({
    animate(dt, { speed, airborne, wading, vy, turn = 0 }) {
      const s = st.current;
      s.t += dt;
      const k = (rate) => 1 - Math.exp(-dt * rate);
      const moving = speed > 0.3;

      // ---------- 动作强度平滑过渡 ----------
      s.amp += ((moving ? Math.min(speed / 4.5, 1.25) : 0) - s.amp) * k(5);
      s.run += ((speed > 5 ? 1 : 0) - s.run) * k(4);
      s.air += ((airborne ? 1 : 0) - s.air) * k(10);
      s.wade += ((wading ? 1 : 0) - s.wade) * k(4);
      s.tuck += ((vy > 0 ? 1 : 0.6) - s.tuck) * k(6);
      s.turn += (THREE.MathUtils.clamp(turn, -4, 4) - s.turn) * k(5);
      const prevPhase = s.phase;
      if (s.amp > 0.02) s.phase += dt * (7 + speed * 1.1);
      // 脚着地的时刻（身体最低点，cos(phase) 过零）：返回给 <Player> 播放脚步声
      const footDown = Math.floor((s.phase - Math.PI / 2) / Math.PI) !== Math.floor((prevPhase - Math.PI / 2) / Math.PI);
      const { amp, run, air, wade, tuck } = s;
      const ground = 1 - air, p = s.phase;
      const breath = Math.sin(s.t * 2.2);
      const idle = 1 - Math.min(amp, 1);

      // ---------- 腿：大腿摆动，膝盖在后摆时弯曲；站着时膝盖也微微弯，不僵直 ----------
      const swing = Math.sin(p) * amp * (0.7 - 0.15 * wade);
      const kneeA = Math.max(0, Math.sin(p + 1.3)) * amp * (0.9 + 0.5 * wade);
      const kneeB = Math.max(0, Math.sin(p + 1.3 + Math.PI)) * amp * (0.9 + 0.5 * wade);
      const { legL, legR, armL, armR } = r;
      const kl = k(18);
      ease(legL.current.hip, 'x', ground * (-swing - wade * kneeA * 0.35) + air * -0.9 * tuck, kl);
      ease(legR.current.hip, 'x', ground * (swing - wade * kneeB * 0.35) + air * -0.3 * tuck, kl);
      ease(legL.current.knee, 'x', ground * (kneeA + 0.06) + air * 1.4 * tuck, kl);
      ease(legR.current.knee, 'x', ground * (kneeB + 0.06) + air * 0.8 * tuck, kl);

      // ---------- 手臂：和腿反向摆动，小臂比大臂慢半拍（跟随），站着时轻轻晃 ----------
      const lag = Math.sin(p - 0.6) * amp * 0.7;
      const ka = k(11);
      const out = 0.1 + 0.35 * wade;                 // 蹚水时张开手臂保持平衡
      ease(armL.current.upper, 'x', ground * (swing * 0.85 + breath * 0.025 + Math.sin(s.t * 0.9) * 0.05 * idle) + air * -2.3, ka);
      ease(armR.current.upper, 'x', ground * (-swing * 0.85 + breath * 0.025 + Math.sin(s.t * 0.9 + 1.7) * 0.05 * idle) + air * -2.3, ka);
      ease(armL.current.upper, 'z', ground * (-out - breath * 0.015) + air * -0.35, ka);
      ease(armR.current.upper, 'z', ground * (out + breath * 0.015) + air * 0.35, ka);
      ease(armL.current.elbow, 'x', ground * (-0.3 - Math.max(0, lag) * (0.6 + 0.7 * run)) + air * -0.6, k(8));
      ease(armR.current.elbow, 'x', ground * (-0.3 - Math.max(0, -lag) * (0.6 + 0.7 * run)) + air * -0.6, k(8));

      // ---------- 身体：上下颠、左右重心转移、肩胯扭转、前倾、转弯侧倾、呼吸 ----------
      if (s.wasAir && !airborne) s.squash = 1;
      s.wasAir = airborne;
      s.squash = Math.max(0, s.squash - dt * 4);
      const bob = ground * Math.abs(Math.cos(p)) * 0.045 * amp;
      const body = r.body.current;
      body.position.y = bob;
      body.position.x += (ground * Math.sin(p) * 0.02 * amp - body.position.x) * k(10);
      const sq = Math.sin(s.squash * Math.PI) * 0.08;
      body.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);
      s.lean += ((0.07 * Math.min(amp, 1) + 0.13 * run) * ground - 0.08 * air - s.lean) * k(5);
      ease(body, 'x', s.lean, 1);
      const twist = Math.sin(p) * 0.09 * amp * ground;
      ease(body, 'y', twist, k(10));
      const roll = Math.sin(p) * 0.04 * amp * ground + Math.sin(s.t * 0.8) * 0.012 * idle - s.turn * 0.05;
      ease(body, 'z', roll, k(8));
      r.torso.current.scale.set(1 + breath * 0.012, 1 + breath * 0.008, 1 + breath * 0.012);

      // ---------- 头：东张西望（慢慢转过去），抵消身体扭转，保持视线稳定 ----------
      s.lookTimer -= dt;
      if (s.lookTimer <= 0) {
        s.lookTarget = moving ? (Math.random() - 0.5) * 0.4 : (Math.random() - 0.5) * 1.2;
        s.lookTimer = 1.8 + Math.random() * 3;
      }
      s.look += (s.lookTarget - s.look) * k(2.5);
      const head = r.head.current;
      ease(head, 'y', s.look - twist * 0.8 + s.turn * 0.06, k(10));
      ease(head, 'z', -roll * 0.6 + Math.sin(s.t * 0.7) * 0.025 * idle, k(8));
      ease(head, 'x', -s.lean * 0.6 + Math.sin(s.t * 0.5) * 0.035 * idle + air * -0.1, k(8));

      // ---------- 眨眼：快速闭上、稍慢睁开 ----------
      s.blink -= dt;
      if (s.blink <= 0) { s.blinkT = 0.18; s.blink = 2 + Math.random() * 3.5; }
      s.blinkT = Math.max(0, s.blinkT - dt);
      const bp = 1 - s.blinkT / 0.18;
      const eyeY = s.blinkT > 0 ? 1 - 0.88 * Math.sin(Math.PI * Math.pow(bp, 0.7)) : 1;
      r.eyeL.current.scale.y = r.eyeR.current.scale.y = eyeY;

      // ---------- 帽子：柔和的弹簧滞后 ----------
      const accel = (bob - s.prevBob) / Math.max(dt, 1e-3) + air * vy * 0.12;
      s.prevBob = bob;
      s.hatVel += (-s.hatAng * 60 - s.hatVel * 7 - accel * 1.0) * dt;
      s.hatAng += s.hatVel * dt;
      r.hat.current.rotation.x = -0.12 + THREE.MathUtils.clamp(s.hatAng, -0.22, 0.22);
      r.hat.current.rotation.z = -roll * 0.4;

      // ---------- 毛巾 / 围巾：随步伐摆动、跑起来往后飘 ----------
      const flow = -Math.min(speed / 7, 1) * 0.7 - air * 0.3;
      ease(r.towelL.current, 'x', flow + Math.sin(p + 0.6) * 0.18 * amp, k(6));
      ease(r.towelR.current, 'x', flow + Math.sin(p + 2.2) * 0.18 * amp, k(6));
      return { footDown: footDown && !airborne && speed > 0.4 };
    },
  }));

  return (
    <group {...props}>
      <group ref={r.body}>
        {/* ---------- 躯干 ---------- */}
        <group ref={r.torso}>
          <Part geo={g.torso} color={o.shirt} outline position={[0, 0.76, 0]} scale={[o.bulk, 1, 0.85 * o.bulk]} />
          {/* 背心肩带下露出的肩膀 */}
          <Part geo={g.sphere} color={o.sleeve ? o.shirt : C.skin} position={[-0.17, 0.95, 0]} scale={0.075 * o.bulk} />
          <Part geo={g.sphere} color={o.sleeve ? o.shirt : C.skin} position={[0.17, 0.95, 0]} scale={0.075 * o.bulk} />
          <Part geo={g.shortsBody} color={o.shorts} outline position={[0, 0.53, 0]} scale={[o.bulk, 1, o.bulk]} />
          <Part geo={g.ring} color={o.hem} position={[0, 0.6, 0]} rotation-x={Math.PI / 2} scale={[0.205 * o.bulk, 0.205 * o.bulk, 1.6]} />
          {/* 脖子 */}
          <Part geo={g.sphere} color={C.skinShade} position={[0, 1.02, 0]} scale={[0.07, 0.06, 0.07]} />

          {/* 毛巾：绕过后颈，两端垂在胸前 */}
          <group position={[0, 1.0, 0]}>
            <Part geo={g.towelLoop} color={o.towel} rotation={[Math.PI / 2, 0, Math.PI * 0.325]} scale={o.hat === 'beanie' ? [1.1, 1.15, 1.6] : [1, 1.05, 1]} />
            {[-1, 1].map((sd) => (
              <group key={sd} ref={sd < 0 ? r.towelL : r.towelR} position={[sd * 0.1, 0, 0.12]}>
                <Part geo={g.towelEnd} color={o.towel} position={[0, -0.1, 0]} scale={o.hat === 'beanie' ? [1.2, 1.25, 1.6] : 1} />
                <Part geo={g.towelStripe} color={o.stripe} position={[0, -0.16, 0]} scale={o.hat === 'beanie' ? [1.2, 1, 1.6] : 1} />
              </group>
            ))}
          </group>

          {/* 背后斜挎的捕虫网 */}
          <group position={[0, 0.85, -0.2]} rotation={[0.1, 0, 0.55]}>
            <Part geo={g.pole} color={C.netPole} />
            <group position={[0, 0.62, 0]} rotation-x={Math.PI / 2}>
              <Part geo={g.netRing} color={C.netPole} />
              <mesh geometry={g.netBag} position={[0, 0, -0.13]} rotation-x={-Math.PI / 2}>
                <meshBasicMaterial color={C.net} transparent opacity={0.45} side={THREE.DoubleSide} depthWrite={false} />
              </mesh>
            </group>
          </group>
        </group>

        {/* ---------- 头 ---------- */}
        <group ref={r.head} position={[0, 1.21, 0]}>
          <Part geo={g.sphere} color={C.skin} outline scale={[0.235, 0.225, 0.225]} />
          {/* 耳朵 */}
          <Part geo={g.sphere} color={C.skinShade} outline position={[-0.228, -0.01, 0]} scale={[0.035, 0.055, 0.04]} />
          <Part geo={g.sphere} color={C.skinShade} outline position={[0.228, -0.01, 0]} scale={[0.035, 0.055, 0.04]} />
          {/* 头发与刘海 */}
          <Part geo={g.hair} color={C.hair} outline position={[0, 0.02, -0.012]} scale={[0.245, 0.24, 0.245]} rotation-x={-0.35} />
          {[-0.11, -0.04, 0.035, 0.1].map((x, i) => (
            <Part key={i} geo={g.bangs} color={C.hair} position={[x, 0.135 - Math.abs(x) * 0.25, 0.19 - Math.abs(x) * 0.15]} rotation={[0.5, 0, x * 1.5]} scale={[1, 0.8 + (i % 2) * 0.3, 0.6]} />
          ))}
          {/* 眼睛（带高光）、眉毛、鼻子、嘴、腮红 */}
          {[-1, 1].map((sd) => (
            <group key={sd} ref={sd < 0 ? r.eyeL : r.eyeR} position={[sd * 0.082, 0.01, 0.208]}>
              <mesh geometry={g.sphereLow} scale={[0.026, 0.034, 0.016]}><meshBasicMaterial color={C.eye} /></mesh>
              <mesh geometry={g.sphereLow} position={[sd * -0.008, 0.012, 0.012]} scale={0.008}><meshBasicMaterial color="#ffffff" /></mesh>
            </group>
          ))}
          <mesh geometry={g.brow} position={[-0.085, 0.072, 0.205]} rotation={[0, 0, Math.PI / 2 - 0.12]}><meshBasicMaterial color={C.hair} /></mesh>
          <mesh geometry={g.brow} position={[0.085, 0.072, 0.205]} rotation={[0, 0, Math.PI / 2 + 0.12]}><meshBasicMaterial color={C.hair} /></mesh>
          <Part geo={g.sphere} color={C.skinShade} position={[0, -0.035, 0.228]} scale={[0.022, 0.018, 0.015]} />
          <mesh geometry={g.mouth} position={[0, -0.085, 0.208]} rotation={[0.25, 0, Math.PI + Math.PI * 0.1]}><meshBasicMaterial color={C.mouth} /></mesh>
          <mesh geometry={g.sphereLow} position={[-0.145, -0.05, 0.172]} scale={[0.038, 0.022, 0.015]}><meshBasicMaterial color={C.cheek} transparent opacity={0.75} /></mesh>
          <mesh geometry={g.sphereLow} position={[0.145, -0.05, 0.172]} scale={[0.038, 0.022, 0.015]}><meshBasicMaterial color={C.cheek} transparent opacity={0.75} /></mesh>

          {o.hat === 'beanie' ? (
            /* ---------- 冬天：毛线帽（罗纹帽边 + 红色绒球） ---------- */
            <group ref={r.hat} position={[0, 0.0, 0]}>
              <Part geo={g.hair} color="#ece6d8" outline position={[0, 0.03, -0.005]} scale={[0.262, 0.27, 0.262]} rotation-x={-0.2} />
              <Part geo={g.band} color="#d8cfbd" position={[0, 0.075, 0.005]} rotation-x={Math.PI / 2 - 0.2} scale={[1.22, 1.22, 2.4]} />
              <Part geo={g.sphere} color="#c8483b" outline position={[0, 0.3, -0.04]} scale={0.065} />
            </group>
          ) : (
            <>
            {/* ---------- 斗笠：编织纹 + 红布带 + 下巴系带 ---------- */}
            <group ref={r.hat} position={[0, 0.17, 0]}>
              <Part geo={g.hatCone} color={C.straw} outline position={[0, 0.115, 0]} side={THREE.FrontSide} />
              <Part geo={g.hatUnder} color={C.strawDark} position={[0, 0.11, 0]} side={THREE.BackSide} rim={0} />
              {[0.18, 0.31, 0.44].map((rr, i) => (
                <Part key={i} geo={g.ring} color={C.strawDark} position={[0, 0.115 - 0.135 + (1 - rr / 0.56) * 0.27, 0]} rotation-x={Math.PI / 2} scale={[rr, rr, 1]} />
              ))}
              <Part geo={g.band} color={C.band} position={[0, 0.125, 0]} rotation-x={Math.PI / 2} scale={[1.23, 1.23, 1]} />
              <Part geo={g.sphereLow} color={C.strawDark} position={[0, 0.255, 0]} scale={0.03} />
              <Part geo={g.chinStrap} color="#6b4a2a" position={[0, -0.17, 0]} />
            </group>
            </>
          )}
        </group>

        {/* ---------- 四肢 ---------- */}
        <Arm ref={r.armL} g={g} side={-1} o={o} />
        <Arm ref={r.armR} g={g} side={1} o={o} />
        <Leg ref={r.legL} g={g} side={-1} o={o} />
        <Leg ref={r.legR} g={g} side={1} o={o} />
      </group>
    </group>
  );
});
