import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mulberry } from '../lib/palette.js';
import { LAYOUT } from '../lib/layout.js';
import { toon, swaying, TOON_GRADIENT } from '../lib/materials.js';
import { SU } from '../lib/seasons.js';
import { TOD } from '../lib/palette.js';
import { withSnow } from '../lib/seasonShader.js';
import { SY, useStyle } from '../lib/style.js';
import { SEASON } from '../lib/seasons.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ---------- 树 ----------
// 三种树冠颜色各一个材质，颜色和大小每帧从季节参数同步（春天其中一种变成粉色花树）
const LEAVES = ['#5f9a34', '#78ad42', '#4f8a2e'];
const CANOPY = Object.fromEntries(LEAVES.map((c) => [c, swaying(new THREE.MeshToonMaterial({ color: c, gradientMap: TOON_GRADIENT }), 0.14, SU.leaf)]));
const BARK = toon('#6b4a2f');

// 树冠几何：经典 = 多面体（棱角分明的低多边形）；插画 = 平滑法线的圆球（面数相同，明暗过渡柔和）
// 半径 1 的单位球，每个树冠块的大小写进实例矩阵
function unitBlob(smooth) {
  let g = new THREE.IcosahedronGeometry(1, 1);
  if (smooth) { g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g); g.computeVertexNormals(); }
  return g;
}
const TRUNK_GEO = (() => { const g = new THREE.CylinderGeometry(0.18, 0.3, 2.6, 7); g.translate(0, 1.3, 0); return g; })();
const BRANCH_GEO = (() => { const g = new THREE.CylinderGeometry(0.035, 0.08, 1, 5); g.translate(0, 0.5, 0); return g; })();

// 每棵树拆成：树干、6 根枝干、4～6 个树冠块（三种颜色）。
// 所有树的同类部件合成一个 InstancedMesh，几十棵树只要 5 次绘制（原来每棵十几次）。
function buildTreeInstances(list) {
  const m4 = () => new THREE.Matrix4();
  const trunks = [], branches = [], blobs = [[], [], []];
  const e = new THREE.Euler(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  for (const t of list) {
    const tree = m4().compose(p.set(t.x, t.y, t.z), q.setFromEuler(e.set(0, t.rot, 0)), sc.setScalar(t.scale));
    trunks.push(tree);
    // 枝干：平时藏在树冠里，冬天叶子落光后露出来
    const rb = mulberry(t.seed * 131);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + rb() * 0.5, tilt = 0.5 + rb() * 0.5, len = 1.4 + rb() * 1.1, y = 2.1 + rb() * 0.8;
      const local = m4().compose(p.set(0, y, 0), q.setFromEuler(e.set(0, a, tilt)), sc.set(1, len, 1));
      branches.push(tree.clone().multiply(local));
    }
    const rc = mulberry(t.seed * 97);
    const n = 4 + Math.floor(rc() * 3);
    for (let i = 0; i < n; i++) {
      const r = 1.1 + rc() * 0.9;
      const pos = [(rc() - 0.5) * 2.2, 2.9 + rc() * 1.6, (rc() - 0.5) * 2.2];
      const local = m4().compose(p.set(...pos), q.identity(), sc.setScalar(r));
      blobs[(i + t.seed) % 3].push(tree.clone().multiply(local));
    }
  }
  return { trunks, branches, blobs };
}

function InstancedMatrices({ matrices, geometry, material, castShadow = true, receiveShadow = false, meshRef }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const mesh = ref.current;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (meshRef) meshRef(mesh);
  }, [matrices, geometry]);
  return <instancedMesh ref={ref} args={[geometry, material, matrices.length]} castShadow={castShadow} receiveShadow={receiveShadow} />;
}

function Trees({ list }) {
  const data = useMemo(() => buildTreeInstances(list), [list]);
  const style = useStyle();
  const smooth = style === 'painterly' || style === 'afternoon';
  const blob = useMemo(() => unitBlob(smooth), [smooth]);
  const canopies = useRef([]);
  const afCanopy = useMemo(() => ['#4c8f78', '#5fa484', '#397668'].map((hex) => new THREE.Color(hex)), []);
  // 树冠颜色随季节和午后画风变化；落光叶子时不再投影、也不渲染
  useFrame(() => {
    const af = SY.a.value * (1 - SU.snow.value) * (SEASON.current === 'autumn' ? 0.25 : 1);
    LEAVES.forEach((c, i) => {
      CANOPY[c].color.copy(SU.canopy[i]);
      if (af > 0.001) CANOPY[c].color.lerp(afCanopy[i], af * 0.85);
    });
    const leafy = SU.leaf.value > 0.02, shadow = SU.leaf.value > 0.3;
    for (const m of canopies.current) if (m) { m.visible = leafy; m.castShadow = shadow; }
  });
  return (
    <group name="trees">
      <InstancedMatrices matrices={data.trunks} geometry={TRUNK_GEO} material={BARK} />
      <InstancedMatrices matrices={data.branches} geometry={BRANCH_GEO} material={BARK} />
      {data.blobs.map((mats, k) => (
        <InstancedMatrices key={k} matrices={mats} geometry={blob} material={CANOPY[LEAVES[k]]} receiveShadow meshRef={(m) => { canopies.current[k] = m; }} />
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

const TREE_LIST = [...LAYOUT.trees, LAYOUT.bigTree];

export function Props() {
  const { scarecrows, hut, poles } = LAYOUT;
  const lamp = useRef();
  useFrame(() => {
    // 入夜：窗户亮灯，屋前地面上洒一小片暖光
    WINDOW.color.copy(WINDOW_DAY).lerp(WINDOW_NIGHT, TOD.night);
    lamp.current.intensity = TOD.night * 7;
    lamp.current.visible = TOD.night > 0.02;
  });
  return (
    <group name="props">
      <Trees list={TREE_LIST} />
      {scarecrows.map((s, i) => <Scarecrow key={i} {...s} />)}
      <Hut {...hut} />
      {/* 小屋门前的灯光：门朝公路（-x 方向） */}
      <pointLight ref={lamp} position={[hut.x - 2.6, hut.y + 1.6, hut.z + 0.8]} color="#ffb565" intensity={0} distance={16} decay={1.6} />
      <PowerLine poles={poles} />
    </group>
  );
}
