import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { faceHeading } from '../lib/materials.js';
import { FIELD } from '../lib/world.js';
import { mulberry } from '../lib/palette.js';
import { LAYOUT } from '../lib/layout.js';
import { toon, swaying, TOON_GRADIENT } from '../lib/materials.js';
import { SU, SEASON } from '../lib/seasons.js';
import { WEATHER } from '../lib/weather.js';
import { TOD } from '../lib/palette.js';
import { withSnow } from '../lib/seasonShader.js';
import { useStyle } from '../lib/style.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ---------- 树 ----------
// 三种树冠颜色各一个材质，颜色和大小每帧从季节参数同步（春天其中一种变成粉色花树）
const LEAVES = ['#5f9a34', '#78ad42', '#4f8a2e'];
const CANOPY = Object.fromEntries(LEAVES.map((c) => [c, swaying(new THREE.MeshToonMaterial({ color: c, gradientMap: TOON_GRADIENT }), 0.14, SU.leaf)]));
const BARK = toon('#6b4a2f');

// 树冠几何：经典 = 多面体（棱角分明的低多边形）；插画 = 更圆的平滑球体（顶点法线平滑，明暗过渡柔和）
const blobGeoCache = new Map();
function blobGeo(r, smooth) {
  const key = r.toFixed(3) + smooth;
  if (!blobGeoCache.has(key)) {
    let g = new THREE.IcosahedronGeometry(r, smooth ? 2 : 1);
    if (smooth) { g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g); g.computeVertexNormals(); }
    blobGeoCache.set(key, g);
  }
  return blobGeoCache.get(key);
}

function Tree({ x, y, z, scale, rot, seed }) {
  const smooth = useStyle() === 'painterly';
  const blobs = useMemo(() => {
    const rand = mulberry(seed * 97);
    const n = 4 + Math.floor(rand() * 3);
    return Array.from({ length: n }, (_, i) => ({
      r: 1.1 + rand() * 0.9,
      pos: [(rand() - 0.5) * 2.2, 2.9 + rand() * 1.6, (rand() - 0.5) * 2.2],
      color: LEAVES[(i + seed) % 3],
    }));
  }, [seed]);
  // 枝干：平时藏在树冠里，冬天叶子落光后露出来
  const branches = useMemo(() => {
    const rand = mulberry(seed * 131);
    return Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2 + rand() * 0.5;
      const tilt = 0.5 + rand() * 0.5;
      const len = 1.4 + rand() * 1.1;
      return { a, tilt, len, y: 2.1 + rand() * 0.8 };
    });
  }, [seed]);
  return (
    <group position={[x, y, z]} rotation-y={rot} scale={scale}>
      <mesh position-y={1.3} castShadow>
        <cylinderGeometry args={[0.18, 0.3, 2.6, 7]} />
        <primitive object={BARK} attach="material" />
      </mesh>
      {branches.map((b, i) => (
        <group key={'b' + i} position-y={b.y} rotation={[0, b.a, b.tilt]}>
          <mesh position-y={b.len / 2} material={BARK} castShadow>
            <cylinderGeometry args={[0.035, 0.08, b.len, 5]} />
          </mesh>
        </group>
      ))}
      {blobs.map((b, i) => (
        <mesh key={i} position={b.pos} geometry={blobGeo(b.r, smooth)} castShadow receiveShadow userData={{ canopy: true }}>
          <primitive object={CANOPY[b.color]} attach="material" />
        </mesh>
      ))}
    </group>
  );
}

// ---------- 稻草人 ----------
function Scarecrow({ x, y, z, rot }) {
  const wood = '#7a5a36';
  return (
    <group position={[x, y, z]} rotation-y={rot}>
      <mesh position-y={1.1} castShadow><cylinderGeometry args={[0.05, 0.05, 2.2, 6]} /><meshToonMaterial color={wood} gradientMap={TOON_GRADIENT} /></mesh>
      <mesh position-y={1.6} rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[0.04, 0.04, 1.4, 6]} /><meshToonMaterial color={wood} gradientMap={TOON_GRADIENT} /></mesh>
      <mesh position-y={1.45} castShadow><cylinderGeometry args={[0.22, 0.32, 0.8, 8]} /><meshToonMaterial color="#b8563e" gradientMap={TOON_GRADIENT} /></mesh>
      <mesh position-y={2.05} castShadow><sphereGeometry args={[0.2, 12, 10]} /><meshToonMaterial color="#e8d6a8" gradientMap={TOON_GRADIENT} /></mesh>
      <mesh position-y={2.28} castShadow><coneGeometry args={[0.42, 0.22, 16]} /><meshToonMaterial color="#d9b870" gradientMap={TOON_GRADIENT} /></mesh>
    </group>
  );
}

// ---------- 田边小屋（冬天屋顶积雪）----------
const ROOF = withSnow(new THREE.MeshToonMaterial({ color: '#8a4b37', gradientMap: TOON_GRADIENT }), 1);
// 窗户：白天是暗色玻璃，入夜亮起暖黄的灯光（亮度 > 1，带一点辉光）
const WINDOW = new THREE.MeshBasicMaterial({ color: '#3a4048' });
const WINDOW_DAY = new THREE.Color('#3a4048'), WINDOW_NIGHT = new THREE.Color('#ffc878').multiplyScalar(2.2);
function Hut({ x, y, z, rot }) {
  return (
    <group position={[x, y, z]} rotation-y={rot}>
      <mesh position-y={1.2} castShadow receiveShadow><boxGeometry args={[4, 2.4, 3.2]} /><meshToonMaterial color="#e9dcc0" gradientMap={TOON_GRADIENT} /></mesh>
      <mesh position-y={3.3} rotation-y={Math.PI / 4} scale={[1, 1, 0.82]} castShadow material={ROOF}><coneGeometry args={[3.4, 1.8, 4]} /></mesh>
      <mesh position={[0, 0.75, 1.62]}><boxGeometry args={[0.9, 1.5, 0.05]} /><meshToonMaterial color="#5d3d28" gradientMap={TOON_GRADIENT} /></mesh>
      {/* 门旁和两侧的窗户 */}
      <mesh position={[1.25, 1.35, 1.615]} material={WINDOW}><planeGeometry args={[0.8, 0.6]} /></mesh>
      <mesh position={[2.015, 1.35, 0]} rotation-y={Math.PI / 2} material={WINDOW}><planeGeometry args={[0.9, 0.6]} /></mesh>
      <mesh position={[-2.015, 1.35, 0]} rotation-y={-Math.PI / 2} material={WINDOW}><planeGeometry args={[0.9, 0.6]} /></mesh>
      <mesh position={[1.25, 1.35, 1.625]}><boxGeometry args={[0.84, 0.05, 0.03]} /><meshToonMaterial color="#5d3d28" gradientMap={TOON_GRADIENT} /></mesh>
    </group>
  );
}

// ---------- 电线杆与下垂的电线 ----------
function PowerLine({ poles }) {
  const wires = useMemo(() => [-0.7, 0.7].map((off) => {
    const pts = [];
    for (let i = 0; i < poles.length - 1; i++) {
      const a = poles[i], b = poles[i + 1];
      for (let k = 0; k <= 12; k++) {
        const t = k / 12;
        pts.push(new THREE.Vector3(
          a.x + (b.x - a.x) * t + off,
          a.y + 6.65 + (b.y - a.y) * t - Math.sin(t * Math.PI) * 0.9,
          a.z,
        ));
      }
    }
    return new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: '#2d2a26' }),
    );
  }), [poles]);

  return (
    <group>
      {poles.map((p, i) => (
        <group key={i} position={[p.x, p.y, p.z]}>
          <mesh position-y={3.5} castShadow><cylinderGeometry args={[0.1, 0.14, 7, 6]} /><meshToonMaterial color="#5b4632" gradientMap={TOON_GRADIENT} /></mesh>
          <mesh position-y={6.6} castShadow><boxGeometry args={[1.6, 0.1, 0.1]} /><meshToonMaterial color="#5b4632" gradientMap={TOON_GRADIENT} /></mesh>
        </group>
      ))}
      {wires.map((w, i) => <primitive key={i} object={w} />)}
    </group>
  );
}

export function Props() {
  const { trees, bigTree, scarecrows, hut, poles } = LAYOUT;
  const group = useRef();
  const canopies = useRef(null);
  const lamp = useRef();
  useFrame(() => {
    // 入夜：窗户亮灯，屋前地面上洒一小片暖光
    WINDOW.color.copy(WINDOW_DAY).lerp(WINDOW_NIGHT, TOD.night);
    lamp.current.intensity = TOD.night * 7;
    lamp.current.visible = TOD.night > 0.02;
    // 树冠颜色随季节变化；落光叶子时不再投影、也不渲染
    LEAVES.forEach((c, i) => CANOPY[c].color.copy(SU.canopy[i]));
    if (!canopies.current) {
      canopies.current = [];
      group.current.traverse((o) => o.userData.canopy && canopies.current.push(o));
    }
    const leafy = SU.leaf.value > 0.02;
    for (const m of canopies.current) { m.visible = leafy; m.castShadow = SU.leaf.value > 0.3; }
  });
  return (
    <group ref={group}>
      {trees.map((t, i) => <Tree key={i} {...t} />)}
      <Tree {...bigTree} />
      {scarecrows.map((s, i) => <Scarecrow key={i} {...s} />)}
      <Hut {...hut} />
      {/* 小屋门前的灯光：门朝公路（-x 方向） */}
      <pointLight ref={lamp} position={[hut.x - 2.6, hut.y + 1.6, hut.z + 0.8]} color="#ffb565" intensity={0} distance={16} decay={1.6} />
      <PowerLine poles={poles} />
    </group>
  );
}

// ---------- 蜻蜓：在稻田上空绕圈、走走停停 ----------
const WING_POSE = [[1, 0.04], [-1, 0.04], [1, -0.03], [-1, -0.03]];

export function Dragonflies({ count = 26 }) {
  const flies = useMemo(() => {
    const rand = mulberry(31);
    return Array.from({ length: count }, () => ({
      cx: (rand() * 2 - 1) * FIELD.half * 0.9,
      cz: (rand() * 2 - 1) * FIELD.half * 0.9,
      r: 2 + rand() * 6,
      sp: 0.3 + rand() * 0.5,
      ph: rand() * 10,
      hgt: 1.6 + rand() * 1.8,
    }));
  }, [count]);

  const { body, wing } = useMemo(() => {
    const body = new THREE.CylinderGeometry(0.018, 0.012, 0.32, 5);
    body.rotateX(Math.PI / 2);
    const wing = new THREE.PlaneGeometry(0.22, 0.05);
    wing.translate(0.11, 0, 0);
    wing.rotateX(-Math.PI / 2);
    return { body, wing };
  }, []);

  const group = useRef();
  const prev = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    group.current.children.forEach((d, i) => {
      const u = flies[i];
      // 秋天红蜻蜓最多，冬天没有；下雨天、夜里不出来
      d.visible = i / flies.length < SEASON.dragonflies * (1 - Math.min(1, WEATHER.p.rain * 2)) * (1 - TOD.night);
      if (!d.visible) return;
      prev.copy(d.position);
      const tt = t * u.sp + u.ph;
      const jerk = tt + Math.sin(tt * 2.3) * 0.35;
      d.position.set(
        u.cx + Math.cos(jerk) * u.r + Math.sin(jerk * 1.7) * 1.2,
        u.hgt + Math.sin(tt * 3.1) * 0.25,
        u.cz + Math.sin(jerk * 0.8) * u.r,
      );
      faceHeading(d, prev);
      const flap = Math.sin(t * 60 + u.ph) * 0.5;
      for (let w = 1; w < d.children.length; w++) d.children[w].rotation.z = (w % 2 ? 1 : -1) * flap;
    });
  });

  return (
    <group ref={group}>
      {flies.map((_, i) => (
        <group key={i}>
          <mesh geometry={body}><meshToonMaterial color="#c24a2c" gradientMap={TOON_GRADIENT} /></mesh>
          {WING_POSE.map(([side, z], w) => (
            <mesh key={w} geometry={wing} position-z={z} scale-x={side}>
              <meshBasicMaterial color="#ffffff" transparent opacity={0.45} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}
