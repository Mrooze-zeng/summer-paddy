import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FIELD, heightAt, dikeFactor, dikeDistance, outsideField } from '../lib/world.js';
import { mulberry, sunDir, TOD } from '../lib/palette.js';
import { SU, SEASON } from '../lib/seasons.js';
import { SY } from '../lib/style.js';
import { WEATHER } from '../lib/weather.js';
import { LAYOUT } from '../lib/layout.js';
import { corridorClearance } from '../lib/corridor.js';
import { store } from '../store.js';
import { TOON_GRADIENT } from '../lib/materials.js';
import { withSnow } from '../lib/seasonShader.js';
import { useModelPack } from '../lib/models.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();

// ---------- 野花：Blender 建模六瓣花冠 + 带叶花茎 ----------
export function Wildflowers({ count = 2400 }) {
  const pack = useModelPack('models/foliage_props.bin');
  const heads = useRef(), stems = useRef(), stemMat = useRef();
  const placed = useRef(0);
  const afStem = useMemo(() => new THREE.Color('#669b74'), []);
  useFrame(() => {
    if (!heads.current || !stems.current) return;
    const n = Math.floor(placed.current * SEASON.flowers);
    if (heads.current.count !== n) heads.current.count = stems.current.count = n;
    if (stemMat.current) {
      stemMat.current.color.copy(SU.meadow.uMid.value);
      const af = SY.a.value * SU.greenShift.value;
      if (af > 0.001) stemMat.current.color.lerp(afStem, af * 0.72);
    }
  });

  useLayoutEffect(() => {
    if (!pack || !heads.current || !stems.current) return;
    const rand = mulberry(5150);
    const palette = ['#fffdf4', '#fffdf4', '#ffe27a', '#f6c14f', '#c9a8ee', '#f4a7b9'];
    let n = 0;
    for (let tries = 0; n < count && tries < count * 30; tries++) {
      const onDike = rand() < 0.55;
      let x, z;
      if (onDike) {
        x = (rand() * 2 - 1) * FIELD.half; z = (rand() * 2 - 1) * FIELD.half;
        if (dikeFactor(x, z) < 0.9) continue;
      } else {
        const r = FIELD.half + 1 + Math.pow(rand(), 2) * 30;
        const a = rand() * Math.PI * 2;
        x = Math.cos(a) * r * 1.2; z = Math.sin(a) * r * 1.2;
        if (outsideField(x, z) < 0.8 || corridorClearance(x, z) < 1.8) continue;
      }
      if (Math.sin(x * 0.7) * Math.cos(z * 0.6) + rand() * 0.8 < 0.35) continue;
      const h = 0.18 + rand() * 0.25;
      const y = heightAt(x, z) - 0.02;
      const tiltX = (rand() - 0.5) * 0.3, tiltZ = (rand() - 0.5) * 0.3, yaw = rand() * 6;
      _q.setFromEuler(_e.set(tiltX, yaw, tiltZ));
      stems.current.setMatrixAt(n, _m.compose(_p.set(x, y, z), _q, _s.set(1, h, 1)));
      const sc = 0.75 + rand() * 0.7;
      heads.current.setMatrixAt(n, _m.compose(_p.set(x, y + h, z), _q, _s.set(sc, sc, sc)));
      heads.current.setColorAt(n, _c.set(palette[Math.floor(rand() * palette.length)]));
      n++;
    }
    placed.current = n;
    heads.current.count = stems.current.count = Math.floor(n * SEASON.flowers);
    heads.current.instanceMatrix.needsUpdate = stems.current.instanceMatrix.needsUpdate = true;
    if (heads.current.instanceColor) heads.current.instanceColor.needsUpdate = true;
  }, [count, pack]);

  if (!pack) return null;
  return (
    <group>
      <instancedMesh ref={stems} args={[pack.wildflower_stem, undefined, count]}>
        <meshLambertMaterial ref={stemMat} color="#5f8a30" />
      </instancedMesh>
      <instancedMesh ref={heads} args={[pack.wildflower_head, undefined, count]}>
        <meshLambertMaterial emissive="#ffffff" emissiveIntensity={0.12} vertexColors />
      </instancedMesh>
    </group>
  );
}

// ---------- 浮萍：Blender 三叶簇浮在水面（随季节变色，冬天冰封隐藏）----------
export function Duckweed({ count = 4500 }) {
  const pack = useModelPack('models/foliage_props.bin');
  const ref = useRef(), mat = useRef();
  useLayoutEffect(() => {
    if (!pack || !ref.current) return;
    const rand = mulberry(808);
    let n = 0;
    for (let tries = 0; n < count && tries < count * 20; tries++) {
      const x = (rand() * 2 - 1) * FIELD.half, z = (rand() * 2 - 1) * FIELD.half;
      const d = dikeDistance(x, z);
      if (d < FIELD.dike + 0.05 || d > FIELD.dike + 0.4 + rand() * 0.8) continue;
      _q.setFromEuler(_e.set(0, rand() * 6, 0));
      const sc = 0.65 + rand() * 1.2;
      ref.current.setMatrixAt(n, _m.compose(_p.set(x, FIELD.water + 0.012, z), _q, _s.set(sc, 1, sc)));
      ref.current.setColorAt(n, _c.set(rand() < 0.8 ? '#94bd62' : '#b7d478'));
      n++;
    }
    ref.current.count = n;
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [count, pack]);
  useFrame(() => {
    if (!ref.current) return;
    ref.current.visible = SU.ice.value < 0.5;
    if (mat.current) mat.current.color.copy(SU.duckweed);
  });
  if (!pack) return null;
  return (
    <instancedMesh ref={ref} args={[pack.duckweed_cluster, undefined, count]}>
      <meshLambertMaterial ref={mat} />
    </instancedMesh>
  );
}

// ---------- 随季节变化的飘浮粒子（始终围绕角色）----------
// 春：飘落的花瓣　夏：阳光里的花粉，黄昏变萤火虫　秋：旋转落下的树叶　冬：雪花
export function Pollen({ count = 1200, box = 36 }) {
  const { geometry, material } = useMemo(() => {
    const rand = mulberry(99);
    const pos = new Float32Array(count * 3), seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = rand() * box; pos[i * 3 + 1] = rand() * 8; pos[i * 3 + 2] = rand() * box;
      seed[i] = rand();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uBox: { value: box },
        uSunDir: { value: sunDir },
        uPixel: { value: 1 },
        uDusk: { value: 0 },
        uFirefly: { value: new THREE.Color('#d9ff6a').multiplyScalar(2.4) },
        uColorA: SU.particleA, uColorB: SU.particleB,
        uWeatherMul: { value: 1 }, uSizeMul: { value: 1 },
        uSize: SU.particleSize, uFallOffset: SU.particleFallOffset, uShape: SU.particleShape, uDensity: SU.particleDensity,
      },
      vertexShader: /* glsl */`
        attribute float aSeed;
        uniform float uTime, uBox, uPixel, uDusk, uSize, uFallOffset, uShape, uDensity, uWeatherMul, uSizeMul;
        uniform vec3 uCenter, uSunDir;
        varying float vAlpha;
        varying float vBack;
        varying float vBlink;
        varying float vSeed;
        varying float vSpin;
        void main(){
          vSeed = aSeed;
          if (aSeed > uDensity * uWeatherMul) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
          vec3 p = position;
          p.x += uTime * (0.35 + aSeed * 0.3);            // 随风漂移
          p.z += uTime * (0.25 + aSeed * 0.2);
          p.y += sin(uTime * 0.6 + aSeed * 30.0) * 0.6;
          p.x += sin(uTime * (0.9 + uShape * 0.6) + aSeed * 50.0) * (0.4 + uShape * 0.5); // 花瓣、树叶左右飘摇
          p.y -= uFallOffset * (0.6 + aSeed * 0.8);       // 下落（累计量，切换季节时不会跳）
          vec3 origin = uCenter - vec3(uBox * 0.5, 0.0, uBox * 0.5);
          p.xz = mod(p.xz - origin.xz, uBox) + origin.xz;
          // 黄昏的萤火虫飞得更低，贴着稻穗
          p.y = uCenter.y + mod(p.y, 8.0) * mix(1.0, 0.35, uDusk) - mix(0.5, 0.2, uDusk);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = -mv.z;
          gl_PointSize = (1.5 + aSeed * 2.5) * uSize * uSizeMul * mix(1.0, 1.3, uDusk) * uPixel * (18.0 / max(dist, 1.0));
          vec3 vdDiff = p - cameraPosition;
          vec3 vd = vdDiff / max(length(vdDiff), 1e-4);
          vBack = pow(max(dot(vd, uSunDir), 1e-4), 3.0);
          vBlink = pow(max(sin(uTime * (1.2 + aSeed) + aSeed * 40.0) * 0.5 + 0.5, 1e-4), 5.0);
          vSpin = uTime * (1.5 + aSeed * 2.0) + aSeed * 20.0;
          vAlpha = smoothstep(uBox * 0.5, uBox * 0.3, length(p.xz - uCenter.xz)) * smoothstep(0.5, 2.5, dist)
                 * mix(0.55 + 0.45 * sin(uTime * 2.0 + aSeed * 40.0), 1.0, step(0.5, uShape));
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColorA, uColorB, uFirefly;
        uniform float uDusk, uShape;
        varying float vAlpha;
        varying float vBack;
        varying float vBlink;
        varying float vSeed;
        varying float vSpin;
        void main(){
          vec2 q = gl_PointCoord - 0.5;
          float a;
          if (uShape > 0.5) {
            // 花瓣 / 树叶：旋转的椭圆，翻转时变窄
            float c = cos(vSpin), s = sin(vSpin);
            q = mat2(c, -s, s, c) * q;
            q.y /= 0.35 + 0.3 * abs(sin(vSpin * 0.7));
            a = smoothstep(0.5, 0.38, length(q));
          } else {
            a = smoothstep(0.5, 0.0, length(q));
          }
          vec3 base = mix(uColorA, uColorB, vSeed);
          vec3 col = base * (0.8 + vBack * mix(1.4, 0.5, uShape));
          col = mix(col, uFirefly * (0.15 + vBlink * 1.6), uDusk);   // 夏天黄昏：萤火虫
          gl_FragColor = vec4(col, a * vAlpha);
        }`,
    });
    return { geometry, material };
  }, [count, box]);
  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);

  const centerY = useRef(null);
  useFrame(({ clock, gl }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const p = store.player.pos;
    // 只随脚下地形高度平滑移动，人物跳跃时不带着空中的花粉/花瓣/落叶/雪花/萤火虫一起跳
    const groundY = heightAt(p.x, p.z);
    if (centerY.current === null) centerY.current = groundY;
    else centerY.current += (groundY - centerY.current) * Math.min(1, dt * 3);
    material.uniforms.uTime.value = clock.elapsedTime;
    material.uniforms.uCenter.value.set(p.x, centerY.current, p.z);
    material.uniforms.uPixel.value = gl.getPixelRatio();
    const rain = WEATHER.p.rain;
    const isWinter = SEASON.current === 'winter';
    // 萤火虫：傍晚到夜里出现（夏天），下雨或冬天就躲起来
    material.uniforms.uDusk.value = TOD.firefly * SEASON.firefly * (1 - Math.min(1, rain * 1.5)) * (isWinter ? 0 : 1);
    // 冬天只有切到「雪 / 暴雪」（rain > 0）才飘雪；晴天 / 多云 / 雾天不飘雪
    material.uniforms.uWeatherMul.value = isWinter ? Math.min(1, rain * 1.15) : 1 - Math.min(1, rain * 1.4);
    material.uniforms.uSizeMul.value = isWinter ? 0.9 + rain * 0.45 : 1;
    SU.particleFallBoost.value = isWinter ? 0.8 + rain * 1.8 : 1;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} />;
}

// ---------- 靠在大树下的旧自行车（Blender 建模：车架辐条车筐与铃铛）----------
const BIKE_MAT = withSnow(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: TOON_GRADIENT }), 0.5);
export function Bicycle() {
  const pack = useModelPack('models/props.bin');
  const { x, z } = LAYOUT.bigTree;
  const bx = x + 1.6, bz = z + 1.1;
  if (!pack) return null;
  return (
    <mesh
      position={[bx, heightAt(bx, bz), bz]}
      rotation={[0, 0.7, -0.22]}
      geometry={pack.bicycle}
      material={BIKE_MAT}
      castShadow
      receiveShadow
    />
  );
}
