import { forwardRef, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { TOON_GRADIENT } from '../lib/materials.js';

// 原创角色：戴斗笠、穿白背心和蓝短裤的小孩
const C = {
  skin: '#f0bf8f',
  shirt: '#f7f3ea',
  shorts: '#3f6fb5',
  straw: '#e2c27a',
  band: '#c8483b',
  eye: '#2b2118',
  cheek: '#f29a8a',
};

function Part({ children, color, basic, doubleSide, ...props }) {
  return (
    <mesh castShadow {...props}>
      {children}
      {basic
        ? <meshBasicMaterial color={color} />
        : <meshToonMaterial color={color} gradientMap={TOON_GRADIENT} side={doubleSide ? THREE.DoubleSide : THREE.FrontSide} />}
    </mesh>
  );
}

const Limb = forwardRef(function Limb({ position, len, r, color }, ref) {
  return (
    <group ref={ref} position={position}>
      <Part color={color} position={[0, -len / 2 - r * 0.5, 0]}>
        <capsuleGeometry args={[r, len, 4, 8]} />
      </Part>
    </group>
  );
});

// 通过 ref 暴露 animate(dt, speed, airborne, wading)，由 <Player> 每帧调用
export const Character = forwardRef(function Character(props, ref) {
  const body = useRef(), head = useRef();
  const armL = useRef(), armR = useRef(), legL = useRef(), legR = useRef();
  const phase = useRef(0);

  useImperativeHandle(ref, () => ({
    animate(dt, speed, airborne, wading) {
      const moving = speed > 0.3;
      phase.current += dt * (moving ? 9 + speed : 2);
      const p = phase.current;
      const amp = moving ? Math.min(speed / 5, 1) * (wading ? 0.5 : 0.8) : 0;
      const sw = Math.sin(p) * amp;
      legL.current.rotation.x = airborne ? -0.6 : sw;
      legR.current.rotation.x = airborne ? 0.3 : -sw;
      armL.current.rotation.x = airborne ? -2.4 : -sw * 0.9;
      armR.current.rotation.x = airborne ? -2.4 : sw * 0.9;
      armL.current.rotation.z = -0.12;
      armR.current.rotation.z = 0.12;
      body.current.position.y = moving && !airborne ? Math.abs(Math.cos(p)) * 0.06 : Math.sin(p) * 0.008;
      head.current.rotation.z = moving ? Math.sin(p * 0.5) * 0.05 : 0;
    },
  }));

  return (
    <group {...props}>
      <group ref={body}>
        {/* 躯干 */}
        <Part color={C.shirt} position={[0, 0.78, 0]}><capsuleGeometry args={[0.2, 0.28, 6, 12]} /></Part>
        <Part color={C.shorts} position={[0, 0.52, 0]}><cylinderGeometry args={[0.215, 0.23, 0.2, 14]} /></Part>

        {/* 头和斗笠 */}
        <group ref={head} position={[0, 1.22, 0]}>
          <Part color={C.skin}><sphereGeometry args={[0.24, 20, 16]} /></Part>
          <Part basic color={C.eye} position={[-0.085, 0.02, 0.215]}><sphereGeometry args={[0.028, 8, 8]} /></Part>
          <Part basic color={C.eye} position={[0.085, 0.02, 0.215]}><sphereGeometry args={[0.028, 8, 8]} /></Part>
          <Part basic color={C.cheek} position={[-0.14, -0.05, 0.18]} scale={[1, 0.6, 0.5]}><sphereGeometry args={[0.035, 8, 8]} /></Part>
          <Part basic color={C.cheek} position={[0.14, -0.05, 0.18]} scale={[1, 0.6, 0.5]}><sphereGeometry args={[0.035, 8, 8]} /></Part>
          <Part color={C.straw} doubleSide position={[0, 0.24, 0]}><coneGeometry args={[0.52, 0.26, 28, 1, true]} /></Part>
          <Part color={C.band} position={[0, 0.13, 0]} rotation-x={Math.PI / 2}><torusGeometry args={[0.235, 0.022, 6, 24]} /></Part>
        </group>

        {/* 四肢 */}
        <Limb ref={armL} position={[-0.27, 0.98, 0]} len={0.3} r={0.06} color={C.skin} />
        <Limb ref={armR} position={[0.27, 0.98, 0]} len={0.3} r={0.06} color={C.skin} />
        <Limb ref={legL} position={[-0.1, 0.45, 0]} len={0.28} r={0.075} color={C.skin} />
        <Limb ref={legR} position={[0.1, 0.45, 0]} len={0.28} r={0.075} color={C.skin} />
      </group>
    </group>
  );
});
