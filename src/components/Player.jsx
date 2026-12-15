import { useEffect, useMemo, useRef } from 'react';
import { getForest } from '../lib/forest.js';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { heightAt, waterLevelAt, surfaceAt, outsideField } from '../lib/world.js';
import { roadQuery, riverQuery, ROAD, RIVER } from '../lib/corridor.js';
import { SU, SEASON } from '../lib/seasons.js';
import { WEATHER } from '../lib/weather.js';
import { sunDir } from '../lib/palette.js';
import { LAYOUT } from '../lib/layout.js';
import { store } from '../store.js';
import { Character } from './Character.jsx';

const GRAVITY = 16;
const WALK = 4.2, RUN = 7.2, WADE = 0.62;
const INTRO_DIST = 68;
const INTRO_PITCH = 0.36;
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
  useEffect(() => () => blobTex.dispose(), [blobTex]);
  const camera = useThree((s) => s.camera);
  const tmp = useRef({
    camTarget: new THREE.Vector3(store.player.pos.x * 0.65 - 10, store.player.pos.y + 2.8, store.player.pos.z * 0.65 - 6),
    camDest: new THREE.Vector3(),
    introDest: new THREE.Vector3(),
    camPos: new THREE.Vector3(),
    rippleTimer: 0,
    idle: 0,
    introMix: store.started ? 1 : 0,
    manualCooldown: 0,
    anchor: new THREE.Vector2(store.player.pos.x, store.player.pos.z),
    curAngle: 0.4,
    goalAngle: 0.4,
    wanderBias: 0.8,
    autoTimer: 0,
    pauseTimer: 0,
    hopTimer: 0.45,
    prevPos: new THREE.Vector2(store.player.pos.x, store.player.pos.z),
  });

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20);
    const input = store.input;
    if (!input) return;
    const p = store.player;
    const t = tmp.current;

    // ---------- 移动（人工输入优先，无操作时随大雨慌张乱跑 / 下雪开心跳跳） ----------
    let ax = 0, ay = 0;
    if (store.started) {
      const axis = input.axis();
      ax = axis[0]; ay = axis[1];
    }
    const fx = -Math.sin(input.yaw), fz = -Math.cos(input.yaw);
    const rx = Math.cos(input.yaw), rz = -Math.sin(input.yaw);
    let dx = fx * ay + rx * ax, dz = fz * ay + rz * ax;

    const surf = surfaceAt(p.pos.x, p.pos.z);   // 冬天结冰的地方可以直接走在冰面上
    const waterY = surf.water;
    const wading = surf.ground < waterY - 0.02;

    const manualMove = Math.hypot(ax, ay) > 0.01;
    const manualJump = store.started && input.consumeJump();
    const isWinter = SEASON.current === 'winter';
    const heavyRain = !isWinter && WEATHER.p.rain >= 0.45;
    const happySnow = isWinter && WEATHER.p.rain >= 0.35;

    if (!store.started || manualMove || manualJump) {
      t.manualCooldown = manualMove || manualJump ? 1.4 : 0;
      t.anchor.set(p.pos.x, p.pos.z);
      t.autoTimer = 0;
    } else {
      t.manualCooldown = Math.max(0, t.manualCooldown - dt);
    }

    let autoRunMul = 0;
    let autoJump = false;
    const autoActive = store.started && t.manualCooldown <= 0 && (heavyRain || happySnow);

    if (autoActive) {
      const movedDist = Math.hypot(p.pos.x - t.prevPos.x, p.pos.z - t.prevPos.z);
      const fromAnchorX = t.anchor.x - p.pos.x;
      const fromAnchorZ = t.anchor.y - p.pos.z;
      const distFromAnchor = Math.hypot(fromAnchorX, fromAnchorZ);
      const maxRadius = heavyRain ? 13 : 8.5;
      const nearRiver = riverQuery(p.pos.x, p.pos.z).d < RIVER.half + 2.4;
      const stuck = t.pauseTimer <= 0 && t.autoTimer > 0 && movedDist < 0.012 && dt > 0.004 && p.grounded;

      t.autoTimer -= dt;
      if (t.pauseTimer > 0) t.pauseTimer -= dt;
      if (t.autoTimer <= 0 || distFromAnchor > maxRadius || nearRiver || stuck) {
        if (distFromAnchor > maxRadius) {
          t.goalAngle = Math.atan2(fromAnchorZ, fromAnchorX) + (Math.random() - 0.5) * 0.9;
        } else if (nearRiver) {
          t.goalAngle = Math.atan2(-p.pos.z * 0.2 + fromAnchorZ, -p.pos.x + fromAnchorX) + (Math.random() - 0.5) * 1.1;
        } else {
          // 在当前朝向基础上自然转弯，避免生硬的 180° 原地折返
          t.goalAngle = t.curAngle + (Math.random() - 0.5) * (heavyRain ? 2.4 : 1.9);
          t.wanderBias = (Math.random() - 0.5) * (heavyRain ? 1.8 : 1.3);
        }
        t.autoTimer = heavyRain ? (1.0 + Math.random() * 1.3) : (1.2 + Math.random() * 1.5);
        if (heavyRain && Math.random() < 0.22 && t.pauseTimer <= 0) {
          t.pauseTimer = 0.22 + Math.random() * 0.22; // 下雨时偶尔短暂停顿四顾再急跑
        }
      }

      // 连续平滑转向（curAngle 慢慢追赶曲线移动的 goalAngle）
      t.goalAngle += t.wanderBias * dt;
      let aDiff = Math.atan2(Math.sin(t.goalAngle - t.curAngle), Math.cos(t.goalAngle - t.curAngle));
      const maxTurn = (heavyRain ? 3.8 : 2.8) * dt;
      t.curAngle += THREE.MathUtils.clamp(aDiff, -maxTurn, maxTurn);
      dx = Math.cos(t.curAngle);
      dz = Math.sin(t.curAngle);

      if (heavyRain) {
        autoRunMul = t.pauseTimer > 0 ? 0 : (0.82 + 0.14 * Math.sin(t.autoTimer * 3.1));
        if (wading && p.grounded && Math.random() < dt * 0.55) autoJump = true; // 踩水偶尔急跳一步
      } else if (happySnow) {
        // 下雪时小跑几步 -> 轻快一跃 -> 缓冲滑步的自然节奏
        autoRunMul = WEATHER.p.rain >= 0.45 ? 0.64 : 0.52;
        if (p.grounded) {
          t.hopTimer -= dt;
          if (t.hopTimer <= 0) {
            autoJump = true;
            t.hopTimer = WEATHER.p.rain >= 0.45 ? (0.32 + Math.random() * 0.35) : (0.55 + Math.random() * 0.55);
          }
        }
      }
    }
    t.prevPos.set(p.pos.x, p.pos.z);

    const targetMax = autoActive
      ? RUN * autoRunMul * (wading ? Math.max(WADE, 0.78) : 1)
      : (input.running ? RUN : WALK) * (wading ? WADE : 1);
    const accel = Math.min(1, (p.grounded ? (autoActive ? 10 : 14) : 4) * dt);
    p.vel.x += (dx * targetMax - p.vel.x) * accel;
    p.vel.z += (dz * targetMax - p.vel.z) * accel;

    if (p.grounded && (manualJump || autoJump)) {
      const snowHop = autoJump && happySnow ? (4.4 + Math.random() * 0.9) : (wading ? 4.6 : 5.6);
      p.vel.y = snowHop;
      p.grounded = false;
      if (wading) store.spawnRipple(p.pos.x, p.pos.z, 2, waterY);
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
      if (!p.grounded && g < waterY) store.spawnRipple(p.pos.x, p.pos.z, 3, waterY);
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
      const dFacing = diff * Math.min(1, dt * 8.5);
      p.facing += dFacing;
      p.turn = dFacing / Math.max(dt, 1e-3);   // 转向角速度，人物转弯时会往内侧倾斜
    }
    if (wading && p.grounded && speed > 0.5) {
      t.rippleTimer -= dt;
      if (t.rippleTimer <= 0) { store.spawnRipple(p.pos.x, p.pos.z, speed > 4 ? 1.5 : 0.75, waterY); t.rippleTimer = 0.28; }
    }
    p.speed = speed;
    p.wading = wading;
    p.frozen = surf.frozen;
    const rd = riverQuery(p.pos.x, p.pos.z).d;
    p.riverNear = wading ? 1 : Math.max(0, 1 - Math.max(0, rd - RIVER.half) / 24);

    hero.current.position.copy(p.pos);
    hero.current.rotation.y = p.facing;
    if (speed <= 0.2) p.turn = 0;
    const footDown = model.current.animate(dt, speed, !p.grounded, wading, p.vel.y, p.turn || 0, heavyRain);
    if (footDown) store.footstep(groundKind(p.pos.x, p.pos.z, surf, wading), speed > 5 ? 1.35 : 0.9 + speed * 0.04);

    // 脚下的柔和接触阴影：离地越高越淡越小
    const groundY = Math.max(g, waterY);
    const lift = Math.max(0, p.pos.y - g);
    blob.current.position.set(p.pos.x, groundY + 0.015, p.pos.z);
    blob.current.scale.setScalar(Math.max(0.4, 1 - lift * 0.35));
    blob.current.material.opacity = Math.max(0, 0.55 - lift * 0.25);

    // ---------- 相机（开场全场景俯瞰全景，点击进入田野后平滑拉近至人物近景）----------
    if (!store.started) {
      t.idle += dt * 0.032; // 开场缓慢环绕全场景
    } else {
      if (t.idle) { input.yaw += t.idle; t.idle = 0; } // 开始游戏时把环绕角度并入 yaw，避免镜头跳动
      if (t.introMix < 1) t.introMix = Math.min(1, t.introMix + dt / 1.65);
    }
    const e = t.introMix * t.introMix * (3 - 2 * t.introMix);
    const yaw = input.yaw + t.idle;
    const pitch = THREE.MathUtils.lerp(INTRO_PITCH, input.pitch, e);
    const dist = THREE.MathUtils.lerp(INTRO_DIST, input.dist, e);
    t.introDest.set(p.pos.x * 0.65 - 10, p.pos.y + 2.8, p.pos.z * 0.65 - 6);
    t.camDest.set(p.pos.x, p.pos.y + 1.12, p.pos.z);
    t.camDest.lerpVectors(t.introDest, t.camDest, e);
    t.camTarget.lerp(t.camDest, 1 - Math.exp(-dt * (e < 1 ? 14 : 8)));
    const cp = Math.cos(pitch);
    t.camPos.set(
      t.camTarget.x + Math.sin(yaw) * cp * dist,
      t.camTarget.y + Math.sin(pitch) * dist,
      t.camTarget.z + Math.cos(yaw) * cp * dist,
    );
    const floor = Math.max(heightAt(t.camPos.x, t.camPos.z), waterLevelAt(t.camPos.x, t.camPos.z)) + 0.6;
    if (t.camPos.y < floor) t.camPos.y = floor;
    camera.position.lerp(t.camPos, 1 - Math.exp(-dt * (e < 1 ? 12 : 10)));
    camera.lookAt(t.camTarget);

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
