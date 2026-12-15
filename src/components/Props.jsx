import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mulberry, PALETTE, sunDir, TOD } from '../lib/palette.js';
import { LAYOUT } from '../lib/layout.js';
import { swaying, TOON_GRADIENT } from '../lib/materials.js';
import { SU } from '../lib/seasons.js';
import { withSnow } from '../lib/seasonShader.js';
import { SY } from '../lib/style.js';
import { useModelPack } from '../lib/models.js';

// ---------- 树 ----------
// 三种树冠颜色各一个材质，颜色和大小每帧从季节参数同步（春天其中一种变成粉色花树）
const LEAVES = ['#5f9a34', '#78ad42', '#4f8a2e'];
const CANOPY = Object.fromEntries(LEAVES.map((c) => [c, swaying(new THREE.MeshToonMaterial({ color: c, gradientMap: TOON_GRADIENT }), 0.14, SU.leaf)]));
const BARK = withSnow(new THREE.MeshToonMaterial({ color: '#6b4a2f', gradientMap: TOON_GRADIENT }), 0.45);

// 每棵树拆成：Blender 雕塑感树干、5～6 根自树干内部自然伸出的主枝、以及严密包裹枝梢的叶团簇（不穿模、不悬空）。
function buildTreeInstances(list) {
  const m4 = () => new THREE.Matrix4();
  const trunks = [], branches = [], blobs = [[], [], []];
  const e = new THREE.Euler(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  const tip = new THREE.Vector3();
  for (const t of list) {
    const tree = m4().compose(p.set(t.x, t.y, t.z), q.setFromEuler(e.set(0, t.rot, 0)), sc.setScalar(t.scale));
    trunks.push(tree);
    const rb = mulberry(t.seed * 131);
    const rc = mulberry(t.seed * 97);
    const branchCount = 5;
    for (let i = 0; i < branchCount; i++) {
      // 树枝根部严格处于 2.85m 树干上段内部 (1.85..2.45m)，角度均匀分布互不交叉穿模
      const a = (i / branchCount) * Math.PI * 2 + (rb() - 0.5) * 0.35;
      const tilt = 0.44 + rb() * 0.24;
      const len = 1.05 + rb() * 0.42;
      const y = 1.85 + (i / branchCount) * 0.50 + rb() * 0.12;
      e.set(0, a, tilt);
      const local = m4().compose(p.set(0, y, 0), q.setFromEuler(e), sc.set(1, len, 1));
      branches.push(tree.clone().multiply(local));

      // 叶团围绕每根枝梢自然生长，枝梢完整包覆于叶团内部
      tip.set(0, len * 0.92, 0).applyEuler(e);
      tip.y += y + 0.18 + (rc() - 0.5) * 0.16;
      const r = 1.12 + rc() * 0.42;
      const blobLocal = m4().compose(tip, q.identity(), sc.setScalar(r));
      blobs[(i + t.seed) % 3].push(tree.clone().multiply(blobLocal));
    }
    // 顶部主冠覆盖树干顶梢
    const apexR = 1.42 + rc() * 0.35;
    const apexLocal = m4().compose(p.set((rc() - 0.5) * 0.25, 3.32 + rc() * 0.25, (rc() - 0.5) * 0.25), q.identity(), sc.setScalar(apexR));
    blobs[(t.seed + 2) % 3].push(tree.clone().multiply(apexLocal));
  }
  return { trunks, branches, blobs };
}

function InstancedMatrices({ matrices, geometry, material, castShadow = true, receiveShadow = false, meshRef }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh || !geometry) return;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (meshRef) meshRef(mesh);
  }, [matrices, geometry]);
  if (!geometry) return null;
  return <instancedMesh ref={ref} args={[geometry, material, matrices.length]} castShadow={castShadow} receiveShadow={receiveShadow} />;
}

function Trees({ list, foliagePack }) {
  const data = useMemo(() => buildTreeInstances(list), [list]);
  const canopies = useRef([]);
  const afCanopy = useMemo(() => ['#4ba27e', '#64b68e', '#347d6c'].map((hex) => new THREE.Color(hex)), []);
  useFrame(() => {
    const af = SY.a.value * SU.greenShift.value;
    LEAVES.forEach((c, i) => {
      CANOPY[c].color.copy(SU.canopy[i]);
      if (af > 0.001) CANOPY[c].color.lerp(afCanopy[i], af * 0.9);
    });
    const leafy = SU.leaf.value > 0.02, shadow = SU.leaf.value > 0.3;
    for (const m of canopies.current) if (m) { m.visible = leafy; m.castShadow = shadow; }
  });
  if (!foliagePack) return null;
  return (
    <group name="trees">
      <InstancedMatrices matrices={data.trunks} geometry={foliagePack.tree_trunk} material={BARK} />
      <InstancedMatrices matrices={data.branches} geometry={foliagePack.tree_branch} material={BARK} />
      {data.blobs.map((mats, k) => (
        <InstancedMatrices key={k} matrices={mats} geometry={foliagePack.tree_blob} material={CANOPY[LEAVES[k]]} receiveShadow meshRef={(m) => { canopies.current[k] = m; }} />
      ))}
    </group>
  );
}

// ---------- 稻草人（Blender 建模，冬天戴雪）----------
const SCARECROW_MAT = withSnow(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: TOON_GRADIENT }), 0.75);
function Scarecrow({ x, y, z, rot, geometry }) {
  if (!geometry) return null;
  return <mesh position={[x, y, z]} rotation-y={rot} geometry={geometry} material={SCARECROW_MAT} castShadow receiveShadow />;
}

// ---------- 田边小屋（Blender 建模：墙壁木梁、斜顶烟囱积雪、入夜亮窗）----------
const HUT_UNIFORMS = {
  uHutSunDir: { value: sunDir },
  uHutSunCol: { value: PALETTE.sunLight },
  uHutSnow: SU.snow,
  uHutNight: { value: 0 },
  uHutDirect: { value: 1 },
};

function withHutCel(snowStrength = 1) {
  const mat = withSnow(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: TOON_GRADIENT }), snowStrength);
  mat.shadowSide = THREE.FrontSide;
  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile && prevCompile !== mat.onBeforeCompile) prevCompile.call(mat, shader, renderer);
    Object.assign(shader.uniforms, HUT_UNIFORMS);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uHutSunDir;
        uniform vec3 uHutSunCol;
        uniform float uHutSnow;
        uniform float uHutNight;
        uniform float uHutDirect;`)
      .replace('#include <opaque_fragment>', `
        float _albL = max(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)), 0.01);
        float _litL = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
        float _cast = smoothstep(0.30, 0.62, _litL / _albL);
        float _ndl = dot(normalize(vWN), normalize(uHutSunDir));
        float _cel = smoothstep(-0.04, 0.10, _ndl) * _cast;
        vec3 _shTint = mix(vec3(0.52, 0.50, 0.62), vec3(0.54, 0.58, 0.72), uHutSnow);
        vec3 _shCol = diffuseColor.rgb * _shTint;
        vec3 _litCol = diffuseColor.rgb * mix(vec3(1.0), uHutSunCol * 1.18, 0.65) * 1.08;
        vec3 _dayCol = mix(_shCol * 1.06, mix(_shCol, _litCol, _cel), uHutDirect);
        outgoingLight = mix(_dayCol, max(outgoingLight, _shCol * 0.42), clamp(uHutNight * 1.2, 0.0, 1.0));
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey.call(mat) + '_' : '') + 'hutCelV1';
  return mat;
}

const HUT_BODY_MAT = withHutCel(0.35);
const ROOF = withHutCel(1.0);
const WINDOW = new THREE.MeshBasicMaterial({ color: '#3a4048' });
const WINDOW_DAY = new THREE.Color('#3a4048'), WINDOW_NIGHT = new THREE.Color('#ffc878').multiplyScalar(2.2);
function Hut({ x, y, z, rot, propsPack }) {
  if (!propsPack) return null;
  return (
    <group position={[x, y, z]} rotation-y={rot}>
      <mesh geometry={propsPack.hut_body} material={HUT_BODY_MAT} castShadow receiveShadow />
      <mesh geometry={propsPack.hut_roof} material={ROOF} castShadow receiveShadow />
      <mesh geometry={propsPack.hut_windows} material={WINDOW} />
    </group>
  );
}

// ---------- 电线杆（Blender 建模实例化）与下垂电线 ----------
const POLE_MAT = withSnow(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: TOON_GRADIENT }), 0.55);
const WIRE_MAT = new THREE.LineBasicMaterial({ color: '#2d2a26' });
function PowerLine({ poles, geometry }) {
  const poleRef = useRef();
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
    return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), WIRE_MAT);
  }), [poles]);
  useEffect(() => () => wires.forEach((w) => w.geometry.dispose()), [wires]);

  useLayoutEffect(() => {
    const mesh = poleRef.current;
    if (!mesh || !geometry) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    poles.forEach((pt, i) => {
      m.compose(p.set(pt.x, pt.y, pt.z), q, s);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [poles, geometry]);

  return (
    <group>
      {geometry && <instancedMesh ref={poleRef} args={[geometry, POLE_MAT, poles.length]} castShadow receiveShadow />}
      {wires.map((w, i) => <primitive key={i} object={w} />)}
    </group>
  );
}

const TREE_LIST = [...LAYOUT.trees, LAYOUT.bigTree];

export function Props() {
  const { scarecrows, hut, poles } = LAYOUT;
  const propsPack = useModelPack('models/props.bin');
  const foliagePack = useModelPack('models/foliage_props.bin');
  const lamp = useRef();
  useFrame(() => {
    // 同步小屋日照/阴天柔和对比与入夜窗灯
    HUT_UNIFORMS.uHutNight.value = TOD.night;
    HUT_UNIFORMS.uHutDirect.value = THREE.MathUtils.clamp((TOD.sunIntensity - 0.5) / 2.2, 0.15, 1.0);
    WINDOW.color.copy(WINDOW_DAY).lerp(WINDOW_NIGHT, TOD.night);
    lamp.current.intensity = TOD.night * 7;
    lamp.current.visible = TOD.night > 0.02;
  });
  return (
    <group name="props">
      <Trees list={TREE_LIST} foliagePack={foliagePack} />
      {scarecrows.map((s, i) => <Scarecrow key={i} {...s} geometry={propsPack?.scarecrow} />)}
      <Hut {...hut} propsPack={propsPack} />
      {/* 小屋门前的灯光：门朝公路（-x 方向） */}
      <pointLight ref={lamp} position={[hut.x - 2.6, hut.y + 1.6, hut.z + 0.8]} color="#ffb565" intensity={0} distance={16} decay={1.6} />
      <PowerLine poles={poles} geometry={propsPack?.power_pole} />
    </group>
  );
}
