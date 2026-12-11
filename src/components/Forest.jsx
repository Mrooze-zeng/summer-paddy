import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SY, useStyle } from '../lib/style.js';
import { SEASON } from '../lib/seasons.js';
import { TOON_GRADIENT } from '../lib/materials.js';
import { withSnow } from '../lib/seasonShader.js';
import { SU } from '../lib/seasons.js';
import { getForest } from '../lib/forest.js';

// 山上的阔叶树、针叶树和灌丛（全部 InstancedMesh，几千棵只要十来次绘制）
//   - 阔叶树冠的三种颜色跟季节走（春天有粉色花树，秋天橙红黄，冬天落叶后剩灰褐的枝梢）
//   - 针叶树四季常绿
//   - 灌木颜色取草地和树冠之间
//   - 和地形一样随距离渐渐偏向远山的蓝灰色（空气透视），冬天积雪

const FAR_COLOR = new THREE.Color('#86a3a6'); // 与 Terrain.jsx 的远山色一致
const leafU = SU.leaf;

// 空气透视 + （阔叶）冬天树冠缩小
function forestMaterial(color, { canopy = false } = {}) {
  const m = withSnow(new THREE.MeshToonMaterial({ color, gradientMap: TOON_GRADIENT }), 0.9);
  const snow = m.onBeforeCompile;
  m.onBeforeCompile = (shader) => {
    snow(shader);
    shader.uniforms.uFar = { value: FAR_COLOR };
    shader.uniforms.uLeaf = leafU;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uFar;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, uFar, smoothstep(140.0, 330.0, length(vWPos.xz)) * 0.68);`);
    if (canopy) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uLeaf;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed = (transformed - vec3(0.0, 3.1, 0.0)) * mix(0.6, 1.0, uLeaf) + vec3(0.0, 3.1, 0.0);`);
    }
  };
  m.customProgramCacheKey = () => 'forest' + (canopy ? 'C' : '');
  return m;
}

// ---------- 几何 ----------
// smooth：插画风格下用顶点法线平滑的圆球（面数不变，只是明暗过渡变圆润）
const blob = (r, x, y, z, sy = 1, smooth = false) => {
  let g = new THREE.IcosahedronGeometry(r, 0);   // 两种画风面数一样，插画只是法线平滑
  if (smooth) { g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g); }
  g.scale(1, sy, 1); g.translate(x, y, z);
  if (smooth) { g.computeVertexNormals(); g = g.toNonIndexed(); }
  return g;
};
function broadTrunk() {
  const g = new THREE.CylinderGeometry(0.13, 0.24, 2.4, 4, 1, true);
  g.translate(0, 1.2, 0);
  return g;
}
function broadCanopy(smooth) {
  return mergeGeometries([blob(1.75, 0, 3.25, 0, 0.94, smooth), blob(1.35, 0.7, 2.85, 0.25, 1, smooth)]);
}
function coniferGeom() {
  const cone = (r, h, y) => { const g = new THREE.ConeGeometry(r, h, 5); g.translate(0, y, 0); return g; };
  const trunk = new THREE.CylinderGeometry(0.1, 0.16, 1.4, 4); trunk.translate(0, 0.7, 0);
  // 树干单独放一个组，颜色靠顶点色区分
  const parts = [trunk, cone(1.45, 3.2, 2.7), cone(0.95, 2.6, 4.3)];
  parts.forEach((g, i) => {
    const c = i === 0 ? new THREE.Color('#5a4030') : new THREE.Color(1, 1, 1);
    const n = g.attributes.position.count, arr = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { arr[k * 3] = c.r; arr[k * 3 + 1] = c.g; arr[k * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  });
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}
function shrubGeom(smooth) {
  return mergeGeometries([blob(1.05, 0, 0.45, 0, 0.65, smooth), blob(0.75, 0.65, 0.35, 0.15, 0.62, smooth)]);
}

// 把一组实例写进 InstancedMesh
function fill(mesh, items, { colorize = true } = {}) {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  items.forEach((t, i) => {
    q.setFromAxisAngle(up, t.rot);
    m.compose(p.set(t.x, t.y, t.z), q, s.set(t.s, t.sy, t.s));
    mesh.setMatrixAt(i, m);
    if (colorize) mesh.setColorAt(i, c.setRGB(t.tone, t.tone * (0.97 + (t.rot % 0.06)), t.tone * 0.95));
  });
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
}

function Instances({ geometry, material, items, colorize = true, meshRef }) {
  const ref = useRef();
  useLayoutEffect(() => { if (meshRef) meshRef(ref.current); });
  useLayoutEffect(() => { if (ref.current && items.length) fill(ref.current, items, { colorize }); }, [items, colorize, geometry]);
  if (!items.length) return null;
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} receiveShadow />;
}

// 按 190 米见方分块：镜头背后的整块树林直接跳过（视锥剔除）
const TILE = 240;
function splitTiles(items) {
  const m = new Map();
  for (const t of items) {
    const k = Math.floor(t.x / TILE) * 101 + Math.floor(t.z / TILE);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(t);
  }
  return m;
}

export function Forest({ quality = 'high' }) {
  const high = quality === 'high';
  const tiles = useMemo(() => {
    const f = getForest();
    const thin = (a) => (high ? a : a.filter((_, i) => i % 2 === 0));   // 低画质只画一半
    const parts = { broad: splitTiles(thin(f.broad)), conifer: splitTiles(thin(f.conifer)), shrub: splitTiles(thin(f.shrub)) };
    const keys = new Set([...parts.broad.keys(), ...parts.conifer.keys(), ...parts.shrub.keys()]);
    return [...keys].map((k) => {
      const broad = parts.broad.get(k) || [];
      const all = [...broad, ...(parts.conifer.get(k) || []), ...(parts.shrub.get(k) || [])];
      const center = new THREE.Vector3(all.reduce((a, t) => a + t.x, 0) / all.length, 0, all.reduce((a, t) => a + t.z, 0) / all.length);
      return {
        key: k,
        center,
        broad,
        byColor: [0, 1, 2].map((c) => broad.filter((t) => t.c === c)),
        conifer: parts.conifer.get(k) || [],
        shrub: parts.shrub.get(k) || [],
      };
    });
  }, [high]);

  const style = useStyle();
  const smooth = style === 'painterly' || style === 'afternoon';
  const geo = useMemo(() => ({ trunk: broadTrunk(), canopy: broadCanopy(smooth), conifer: coniferGeom(), shrub: shrubGeom(smooth) }), [smooth]);
  const mats = useMemo(() => {
    const conifer = forestMaterial('#3d6a3a');
    conifer.vertexColors = true;
    return {
      bark: forestMaterial('#5e4632'),
      canopy: [0, 1, 2].map(() => forestMaterial('#ffffff', { canopy: true })),
      conifer,
      shrub: forestMaterial('#6f8f3a'),
    };
  }, []);

  // 每帧同步季节颜色（树冠在阴影里成片显得更深，所以整体压暗一点）
  const tmp = useMemo(() => new THREE.Color(), []);
  const afCanopy = useMemo(() => ['#4c8f78', '#5fa484', '#397668'].map((hex) => new THREE.Color(hex)), []);
  const afShrub = useMemo(() => new THREE.Color('#285e58'), []);
  // 远处的灌木和树干小到看不清：离镜头 260 米以外的地块直接不画
  const details = useRef({});
  const lastCam = useRef({ x: 1e9, z: 1e9 });
  useFrame(({ camera }) => {
    const af = SY.a.value * (1 - SU.snow.value) * (SEASON.current === 'autumn' ? 0.25 : 1);
    mats.canopy.forEach((m, i) => {
      m.color.copy(SU.canopy[i]).multiplyScalar(0.82);
      if (af > 0.001) m.color.lerp(afCanopy[i], af * 0.85);
    });
    mats.shrub.color.copy(SU.meadow.uMid.value).lerp(tmp.copy(SU.canopy[0]), 0.35).multiplyScalar(0.72);
    if (af > 0.001) mats.shrub.color.lerp(afShrub, af * 0.85);
    if (Math.hypot(camera.position.x - lastCam.current.x, camera.position.z - lastCam.current.z) < 3) return;
    lastCam.current.x = camera.position.x;
    lastCam.current.z = camera.position.z;
    for (const t of tiles) {
      const near = Math.hypot(t.center.x - camera.position.x, t.center.z - camera.position.z) < 140 + TILE * 0.4;
      for (const m of details.current[t.key] || []) if (m) m.visible = near;
    }
  });
  const detailRef = (key, i) => (m) => { (details.current[key] ||= [])[i] = m; };

  // 山林不投影：阴影只覆盖角色周围几十米，远山上几千棵树画进阴影贴图是纯浪费
  return (
    <group name="forest">
      {tiles.map((t) => (
        <group key={t.key}>
          <Instances geometry={geo.trunk} material={mats.bark} items={t.broad} colorize={false} meshRef={detailRef(t.key, 0)} />
          {t.byColor.map((items, k) => (
            <Instances key={k} geometry={geo.canopy} material={mats.canopy[k]} items={items} />
          ))}
          <Instances geometry={geo.conifer} material={mats.conifer} items={t.conifer} />
          <Instances geometry={geo.shrub} material={mats.shrub} items={t.shrub} meshRef={detailRef(t.key, 1)} />
        </group>
      ))}
    </group>
  );
}
