import { useMemo, useRef } from 'react';
import { getForest } from '../lib/forest.js';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { heightAt, waterLevelAt, surfaceAt, outsideField } from '../lib/world.js';
import { roadQuery, riverQuery, ROAD, RIVER } from '../lib/corridor.js';
import { SU } from '../lib/seasons.js';
import { sunDir } from '../lib/palette.js';
import { LAYOUT } from '../lib/layout.js';
import { store } from '../store.js';
import { Character } from './Character.jsx';

const GRAVITY = 16;
const WALK = 4.2, RUN = 7.2, WADE = 0.62;
// 稻田里的树、小屋等 + 山脚的树林（树林只取角色能走到的范围）
const COLLIDERS = [...LAYOUT.colliders, ...getForest().colliders];
const LIMIT = 170;

// 脚下是什么地面：决定脚步声
function groundKind(x, z, surf, wading) {
  if (wading) return 'water';
  if (surf.frozen) return 'ice';
  if (roadQuery(x, z).d < ROAD.half + 0.4) return 'asphalt';
  if (SU.snow.value > 0.5) return 'snow';
  if (riverQuery(x, z).d < RIVER.half + 2.4) return 'pebble';
  return outsideField(x, z) < 0.5 ? 'dirt' : 'grass';
}

// 角色移动 + 跳跃 + 碰撞，第三人称相机跟随，阳光阴影相机跟随
export function Player({ sunRef, season }) {
  const hero = useRef();
  const model = useRef();
  const blob = useRef();
  const blobTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(40,25,10,1)');
    grd.addColorStop(1, 'rgba(40,25,10,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }, []);
  const camera = useThree((s) => s.camera);
  const tmp = useRef({
    camTarget: new THREE.Vector3(0, 1.25, 0),
    camDest: new THREE.Vector3(),
    camPos: new THREE.Vector3(),
    rippleTimer: 0,
    idle: 0,
  });

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20);
    const input = store.input;
    if (!input) return;
    const p = store.player;
    const t = tmp.current;

    // ---------- 移动 ----------
    const [ax, ay] = store.started ? input.axis() : [0, 0];
    const fx = -Math.sin(input.yaw), fz = -Math.cos(input.yaw);
    const rx = Math.cos(input.yaw), rz = -Math.sin(input.yaw);
    const dx = fx * ay + rx * ax, dz = fz * ay + rz * ax;

    const surf = surfaceAt(p.pos.x, p.pos.z);   // 冬天结冰的地方可以直接走在冰面上
    const waterY = surf.water;
    const wading = surf.ground < waterY - 0.02;
    const ripple = (splash) => store.spawnRipple(p.pos.x, p.pos.z, splash, waterY);
    const maxSpeed = (input.running ? RUN : WALK) * (wading ? WADE : 1);
    const accel = Math.min(1, (p.grounded ? 14 : 4) * dt);
    p.vel.x += (dx * maxSpeed - p.vel.x) * accel;
    p.vel.z += (dz * maxSpeed - p.vel.z) * accel;

    if (store.started && p.grounded && input.consumeJump()) {
      p.vel.y = wading ? 4.6 : 5.6;
      p.grounded = false;
      if (wading) ripple(2);
    }
    p.vel.y -= GRAVITY * dt;
    p.pos.addScaledVector(p.vel, dt);

    // ---------- 碰撞 ----------
    for (const c of COLLIDERS) {
      const ox = p.pos.x - c.x, oz = p.pos.z - c.z;
      const d = Math.hypot(ox, oz), min = c.r + 0.3;
      if (d < min && d > 1e-4) { p.pos.x = c.x + (ox / d) * min; p.pos.z = c.z + (oz / d) * min; }
    }
    p.pos.x = THREE.MathUtils.clamp(p.pos.x, -LIMIT, LIMIT);
    p.pos.z = THREE.MathUtils.clamp(p.pos.z, -LIMIT, LIMIT);

    const g = surfaceAt(p.pos.x, p.pos.z).ground;
    if (p.pos.y <= g) {
      if (!p.grounded && g < waterY) ripple(3);
      // 落地声：下落越快越重
      if (!p.grounded && p.vel.y < -2) {
        const s2 = surfaceAt(p.pos.x, p.pos.z);
        store.footstep(groundKind(p.pos.x, p.pos.z, s2, s2.ground < s2.water - 0.02), Math.min(2.2, 1.2 - p.vel.y * 0.1));
      }
      p.pos.y = g; p.vel.y = 0; p.grounded = true;
    } else if (p.pos.y > g + 0.05) {
      p.grounded = false;
    }

    const speed = Math.hypot(p.vel.x, p.vel.z);
    if (speed > 0.2) {
      let diff = Math.atan2(p.vel.x, p.vel.z) - p.facing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      const dFacing = diff * Math.min(1, dt * 12);
      p.facing += dFacing;
      p.turn = dFacing / Math.max(dt, 1e-3);   // 转向角速度，人物转弯时会往内侧倾斜
    }
    if (wading && p.grounded && speed > 0.5) {
      t.rippleTimer -= dt;
      if (t.rippleTimer <= 0) { ripple(speed > 4 ? 1.5 : 0.75); t.rippleTimer = 0.28; }
    }
    p.speed = speed;
    p.wading = wading;

    hero.current.position.copy(p.pos);
    hero.current.rotation.y = p.facing;
    if (speed <= 0.2) p.turn = 0;
    const anim = model.current.animate(dt, { speed, airborne: !p.grounded, wading, vy: p.vel.y, turn: p.turn || 0 });
    if (anim?.footDown) store.footstep(groundKind(p.pos.x, p.pos.z, surf, wading), speed > 5 ? 1.35 : 0.9 + speed * 0.04);

    // 脚下的柔和接触阴影：离地越高越淡越小
    const groundY = Math.max(g, waterY);
    const lift = Math.max(0, p.pos.y - g);
    blob.current.position.set(p.pos.x, groundY + 0.015, p.pos.z);
    blob.current.scale.setScalar(Math.max(0.4, 1 - lift * 0.35));
    blob.current.material.opacity = Math.max(0, 0.55 - lift * 0.25);

    // ---------- 相机 ----------
    if (!store.started) t.idle += dt * 0.04; // 开场缓慢环绕
    const yaw = input.yaw + t.idle;
    t.camTarget.lerp(t.camDest.set(p.pos.x, p.pos.y + 1.25, p.pos.z), 1 - Math.exp(-dt * 8));
    const cp = Math.cos(input.pitch);
    t.camPos.set(
      t.camTarget.x + Math.sin(yaw) * cp * input.dist,
      t.camTarget.y + Math.sin(input.pitch) * input.dist,
      t.camTarget.z + Math.cos(yaw) * cp * input.dist,
    );
    const floor = Math.max(heightAt(t.camPos.x, t.camPos.z), waterLevelAt(t.camPos.x, t.camPos.z)) + 0.6;
    if (t.camPos.y < floor) t.camPos.y = floor;
    camera.position.lerp(t.camPos, 1 - Math.exp(-dt * 10));
    camera.lookAt(t.camTarget);

    // 开始游戏时把环绕角度并入 yaw，避免镜头跳动
    if (store.started && t.idle) { input.yaw += t.idle; t.idle = 0; }

    // ---------- 阴影相机跟随（贴合地面高度，跳跃时不晃动阴影投影）----------
    const sun = sunRef.current;
    if (sun) {
      sun.target.position.set(p.pos.x, g, p.pos.z);
      sun.target.updateMatrixWorld();
      sun.position.set(p.pos.x, g, p.pos.z).addScaledVector(sunDir, 70);
    }
  });

  return (
    <>
      <group ref={hero}>
        <Character ref={model} season={season} />
      </group>
      <mesh ref={blob} rotation-x={-Math.PI / 2} renderOrder={1}>
        <planeGeometry args={[0.9, 0.9]} />
        <meshBasicMaterial map={blobTex} transparent depthWrite={false} opacity={0.55} />
      </mesh>
    </>
  );
}
