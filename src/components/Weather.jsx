import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mulberry } from '../lib/palette.js';
import { SEASON } from '../lib/seasons.js';
import { WEATHER } from '../lib/weather.js';
import { store } from '../store.js';
import { heightAt } from '../lib/world.js';

// ---------- 雨：围绕角色循环的细长雨丝，随风倾斜 ----------
export function Rain({ count = 5000, box = 44, height = 20 }) {
  const { geometry, material } = useMemo(() => {
    const rand = mulberry(777);
    const pos = new Float32Array(count * 6), end = new Float32Array(count * 2), rnd = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const x = rand() * box, y = rand() * height, z = rand() * box, r = rand();
      pos.set([x, y, z, x, y, z], i * 6);   // 每根雨丝两个端点共享同一个种子位置
      end.set([0, 1], i * 2);
      rnd.set([r, r], i * 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    geometry.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uRain: { value: 0 },
        uBox: { value: box }, uHeight: { value: height }, uWind: { value: new THREE.Vector2(0.8, 0.6) },
        uColor: { value: new THREE.Color('#c9d3e2') }, uFlash: { value: 0 },
      },
      vertexShader: /* glsl */`
        attribute float aEnd;
        attribute float aRand;
        uniform float uTime, uRain, uBox, uHeight;
        uniform vec3 uCenter;
        uniform vec2 uWind;
        varying float vAlpha;
        void main(){
          if (aRand > uRain) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float speed = 13.0 + aRand * 5.0;
          vec3 vel = vec3(uWind.x * 2.5, -speed, uWind.y * 2.5);
          vec3 p = position + vel * uTime;
          vec3 origin = uCenter - vec3(uBox * 0.5, 0.0, uBox * 0.5);
          p.xz = mod(p.xz - origin.xz, uBox) + origin.xz;
          p.y = uCenter.y - 3.0 + mod(p.y, uHeight);
          p -= normalize(vel) * (0.45 + aRand * 0.35) * aEnd;      // 沿速度方向拉成一道细线
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          vAlpha = (0.18 + 0.22 * aRand) * smoothstep(uBox * 0.5, uBox * 0.3, length(p.xz - uCenter.xz)) * mix(0.4, 1.0, aEnd);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColor;
        uniform float uFlash;
        varying float vAlpha;
        void main(){ gl_FragColor = vec4(uColor * (1.0 + uFlash * 1.5), vAlpha); }`,
    });
    return { geometry, material };
  }, [count, box, height]);

  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);

  const mesh = useRef();
  const centerY = useRef(null);
  useFrame(({ clock }, rawDt) => {
    // 冬天不下雨，降水交给雪花粒子；无雨时直接早退跳过地形查询与 uniform 更新
    const rain = SEASON.current === 'winter' ? 0 : WEATHER.p.rain;
    const vis = rain > 0.01;
    if (mesh.current) mesh.current.visible = vis;
    if (!vis) return;
    const dt = Math.min(rawDt, 0.1);
    const p = store.player.pos;
    const groundY = heightAt(p.x, p.z);
    if (centerY.current === null) centerY.current = groundY;
    else centerY.current += (groundY - centerY.current) * Math.min(1, dt * 3);
    const u = material.uniforms;
    u.uTime.value = clock.elapsedTime;
    u.uRain.value = rain;
    u.uCenter.value.set(p.x, centerY.current, p.z);
    u.uWind.value.set(0.8, 0.6).multiplyScalar(WEATHER.p.wind);
    u.uFlash.value = WEATHER.flash;
  });
  return <lineSegments ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={2} />;
}

// ---------- 闪电：远处天空里一道分叉的亮线，和闪光同步出现 ----------
function boltGeometry(seed, az) {
  const rand = mulberry(Math.floor(seed) + 1);
  const dist = 220 + rand() * 180;
  const x0 = Math.sin(az) * dist, z0 = Math.cos(az) * dist;
  const side = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
  const pts = [];
  const branch = [];
  let p = new THREE.Vector3(x0, 150, z0);
  for (let i = 0; i < 18; i++) {
    const next = p.clone().add(new THREE.Vector3(0, -8 - rand() * 4, 0)).addScaledVector(side, (rand() - 0.5) * 12);
    pts.push(p, next);
    // 偶尔分出一条短枝
    if (i > 3 && rand() < 0.22) {
      let q = next.clone();
      const dir = rand() < 0.5 ? -1 : 1;
      for (let k = 0; k < 4; k++) {
        const qn = q.clone().add(new THREE.Vector3(0, -5 - rand() * 3, 0)).addScaledVector(side, dir * (3 + rand() * 6));
        branch.push(q, qn);
        q = qn;
      }
    }
    p = next;
  }
  return new THREE.BufferGeometry().setFromPoints(pts.concat(branch));
}

export function Lightning() {
  const line = useRef();
  const lastSeed = useRef(-1);
  const material = useMemo(() => new THREE.LineBasicMaterial({ color: new THREE.Color('#eef2ff').multiplyScalar(4), transparent: true, fog: false }), []);
  useEffect(() => () => {
    line.current?.geometry?.dispose();
    material.dispose();
  }, [material]);
  useFrame(() => {
    const b = WEATHER.bolt;
    if (b.seed !== lastSeed.current) {
      lastSeed.current = b.seed;
      line.current.geometry.dispose();
      line.current.geometry = boltGeometry(b.seed, b.az);
    }
    line.current.visible = b.visible > 0.05;
    material.opacity = Math.min(1, b.visible * 1.5);
  });
  return <lineSegments ref={line} material={material} frustumCulled={false} />;
}
