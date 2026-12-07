import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { FIELD, heightAt } from '../lib/world.js';
import { sunDir } from '../lib/palette.js';
import { LAYOUT } from '../lib/layout.js';
import { store } from '../store.js';
import { Character } from './Character.jsx';

const GRAVITY = 16;
const WALK = 4.2, RUN = 7.2, WADE = 0.62;
const LIMIT = 170;

// 角色移动 + 跳跃 + 碰撞，第三人称相机跟随，阳光阴影相机跟随
export function Player({ sunRef }) {
  const hero = useRef();
  const model = useRef();
  const camera = useThree((s) => s.camera);
  const tmp = useRef({
    camTarget: new THREE.Vector3(0, 1.25, 0),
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

    const wading = heightAt(p.pos.x, p.pos.z) < FIELD.water - 0.02;
    const maxSpeed = (input.running ? RUN : WALK) * (wading ? WADE : 1);
    const accel = Math.min(1, (p.grounded ? 14 : 4) * dt);
    p.vel.x += (dx * maxSpeed - p.vel.x) * accel;
    p.vel.z += (dz * maxSpeed - p.vel.z) * accel;

    if (store.started && p.grounded && input.consumeJump()) {
      p.vel.y = wading ? 4.6 : 5.6;
      p.grounded = false;
      if (wading) store.spawnRipple(p.pos.x, p.pos.z, 2);
    }
    p.vel.y -= GRAVITY * dt;
    p.pos.addScaledVector(p.vel, dt);

    // ---------- 碰撞 ----------
    for (const c of LAYOUT.colliders) {
      const ox = p.pos.x - c.x, oz = p.pos.z - c.z;
      const d = Math.hypot(ox, oz), min = c.r + 0.3;
      if (d < min && d > 1e-4) { p.pos.x = c.x + (ox / d) * min; p.pos.z = c.z + (oz / d) * min; }
    }
    p.pos.x = THREE.MathUtils.clamp(p.pos.x, -LIMIT, LIMIT);
    p.pos.z = THREE.MathUtils.clamp(p.pos.z, -LIMIT, LIMIT);

    const g = heightAt(p.pos.x, p.pos.z);
    if (p.pos.y <= g) {
      if (!p.grounded && g < FIELD.water) store.spawnRipple(p.pos.x, p.pos.z, 3);
      p.pos.y = g; p.vel.y = 0; p.grounded = true;
    } else if (p.pos.y > g + 0.05) {
      p.grounded = false;
    }

    const speed = Math.hypot(p.vel.x, p.vel.z);
    if (speed > 0.2) {
      let diff = Math.atan2(p.vel.x, p.vel.z) - p.facing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      p.facing += diff * Math.min(1, dt * 12);
    }
    if (wading && p.grounded && speed > 0.5) {
      t.rippleTimer -= dt;
      if (t.rippleTimer <= 0) { store.spawnRipple(p.pos.x, p.pos.z, speed > 4 ? 1.5 : 0.75); t.rippleTimer = 0.28; }
    }
    p.speed = speed;
    p.wading = wading;

    hero.current.position.copy(p.pos);
    hero.current.rotation.y = p.facing;
    model.current.animate(dt, speed, !p.grounded, wading);

    // ---------- 相机 ----------
    if (!store.started) t.idle += dt * 0.04; // 开场缓慢环绕
    const yaw = input.yaw + t.idle;
    t.camTarget.lerp(new THREE.Vector3(p.pos.x, p.pos.y + 1.25, p.pos.z), 1 - Math.exp(-dt * 8));
    const cp = Math.cos(input.pitch);
    t.camPos.set(
      t.camTarget.x + Math.sin(yaw) * cp * input.dist,
      t.camTarget.y + Math.sin(input.pitch) * input.dist,
      t.camTarget.z + Math.cos(yaw) * cp * input.dist,
    );
    const floor = Math.max(heightAt(t.camPos.x, t.camPos.z), FIELD.water) + 0.6;
    if (t.camPos.y < floor) t.camPos.y = floor;
    camera.position.lerp(t.camPos, 1 - Math.exp(-dt * 10));
    camera.lookAt(t.camTarget);

    // 开始游戏时把环绕角度并入 yaw，避免镜头跳动
    if (store.started && t.idle) { input.yaw += t.idle; t.idle = 0; }

    // ---------- 阴影相机跟随 ----------
    const sun = sunRef.current;
    if (sun) {
      sun.target.position.copy(p.pos);
      sun.target.updateMatrixWorld();
      sun.position.copy(p.pos).addScaledVector(sunDir, 70);
    }
  });

  return (
    <group ref={hero}>
      <Character ref={model} />
    </group>
  );
}
