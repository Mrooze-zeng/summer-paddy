import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SY } from '../lib/style.js';
import { TOON_GRADIENT } from '../lib/materials.js';
import { withSnow } from '../lib/seasonShader.js';
import { SU } from '../lib/seasons.js';
import { getForest } from '../lib/forest.js';
import { useModelPack } from '../lib/models.js';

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
        diffuseColor.rgb = mix(diffuseColor.rgb, uFar, smoothstep(115.0, 300.0, length(vWPos.xz)) * 0.62);`);
    if (canopy) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uLeaf;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed = (transformed - vec3(0.0, 2.45, 0.0)) * uLeaf + vec3(0.0, 2.45, 0.0);`);
    }
  };
  m.customProgramCacheKey = () => 'forest' + (canopy ? 'C' : '');
  return m;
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
  useLayoutEffect(() => {
    if (meshRef) meshRef(ref.current);
    return () => { if (meshRef) meshRef(null); };
  }, [meshRef]);
  useLayoutEffect(() => { if (ref.current && items.length && geometry) fill(ref.current, items, { colorize }); }, [items, colorize, geometry]);
  if (!items.length || !geometry) return null;
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} receiveShadow />;
}

// 按 240 米见方分块：镜头背后的整块树林直接跳过（视锥剔除）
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
  const pack = useModelPack('models/foliage_props.bin');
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

  const mats = useMemo(() => {
    const conifer = forestMaterial('#275852');
    conifer.vertexColors = true;
    return {
      bark: forestMaterial('#5e4632'),
      canopy: [0, 1, 2].map(() => forestMaterial('#ffffff', { canopy: true })),
      conifer,
      shrub: forestMaterial('#3b7e68'),
    };
  }, []);

  useEffect(() => () => {
    mats.bark.dispose();
    mats.conifer.dispose();
    mats.shrub.dispose();
    mats.canopy.forEach((m) => m.dispose());
  }, [mats]);

  // 每帧同步季节颜色（贴近 Summer Afternoon 翠青绿林色调）
  const tmp = useMemo(() => new THREE.Color(), []);
  const afCanopy = useMemo(() => ['#4ba27e', '#64b68e', '#347d6c'].map((hex) => new THREE.Color(hex)), []);
  const afShrub = useMemo(() => new THREE.Color('#285e54'), []);
  // 远处的灌木和树干小到看不清：离镜头 260 米以外的地块直接不画
  const details = useRef({});
  const lastCam = useRef({ x: 1e9, z: 1e9 });
  const canopies = useRef([]);
  useLayoutEffect(() => {
    canopies.current.length = 0;
    details.current = {};
    lastCam.current.x = 1e9;
    lastCam.current.z = 1e9;
  }, [tiles]);

  useFrame(({ camera }) => {
    const af = SY.a.value * SU.greenShift.value;
    for (let i = 0; i < 3; i++) {
      const m = mats.canopy[i];
      m.color.copy(SU.canopy[i]).multiplyScalar(0.88);
      if (af > 0.001) m.color.lerp(afCanopy[i], af * 0.9);
    }
    mats.shrub.color.copy(SU.meadow.uMid.value).lerp(tmp.copy(SU.canopy[0]), 0.35).multiplyScalar(0.72);
    if (af > 0.001) mats.shrub.color.lerp(afShrub, af * 0.85);
    const leafy = SU.leaf.value > 0.02;
    for (const m of canopies.current) if (m) m.visible = leafy;
    if (Math.hypot(camera.position.x - lastCam.current.x, camera.position.z - lastCam.current.z) < 3) return;
    lastCam.current.x = camera.position.x;
    lastCam.current.z = camera.position.z;
    for (const t of tiles) {
      const near = Math.hypot(t.center.x - camera.position.x, t.center.z - camera.position.z) < 180 + TILE * 0.45;
      for (const m of details.current[t.key] || []) if (m) m.visible = near;
    }
  });
  const detailRef = (key, i) => (m) => { (details.current[key] ||= [])[i] = m; };

  if (!pack) return null;
  // 山林不投影：阴影只覆盖角色周围几十米，远山上几千棵树画进阴影贴图是纯浪费
  // 树干始终随树冠一起保留，避免远处山坡出现悬浮无干的绿球
  return (
    <group name="forest">
      {tiles.map((t, ti) => (
        <group key={t.key}>
          <Instances geometry={pack.forest_broad_trunk} material={mats.bark} items={t.broad} colorize={false} />
          {t.byColor.map((items, k) => (
            <Instances key={k} geometry={pack.forest_broad_canopy} material={mats.canopy[k]} items={items} meshRef={(m) => { canopies.current[ti * 3 + k] = m; }} />
          ))}
          <Instances geometry={pack.forest_conifer} material={mats.conifer} items={t.conifer} />
          <Instances geometry={pack.forest_shrub} material={mats.shrub} items={t.shrub} meshRef={detailRef(t.key, 0)} />
        </group>
      ))}
    </group>
  );
}
