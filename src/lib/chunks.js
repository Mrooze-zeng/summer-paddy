import * as THREE from 'three';
import { mulberry } from './palette.js';

// 大量实例（稻子、草、芦苇、树）按地块切分：
//   - 每块有自己的包围球，镜头看不到的地块整块跳过（视锥剔除）
//   - 每块可以有多个细节层级（LOD）：近处用叶片多的模型，远处换成叶片少的
//   - 远处只画一部分实例（块内实例先打乱顺序，取前 N 个就是随机抽样，看起来只是变稀了一点）
//
// 用法：buildTiles(offsets, params, { tile, lods, height })
//   offsets / params：每个实例 3 个数（位置 xyz / 旋转、缩放、随机值）
//   lods：[{ geometry, dist }]，按距离从近到远排列；geometry 是只含模型本身属性的 InstancedBufferGeometry
//   height：实例的大致高度，用来算包围球
export function buildTiles(offsets, params, { tile = 20, lods, height = 2, seed = 1 }) {
  const n = offsets.length / 3;
  const buckets = new Map();
  for (let i = 0; i < n; i++) {
    const key = Math.floor(offsets[i * 3] / tile) * 10007 + Math.floor(offsets[i * 3 + 2] / tile);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(i);
  }
  const rand = mulberry(seed);
  const tiles = [];
  for (const ids of buckets.values()) {
    // 打乱顺序：远处只取前一部分时就是均匀的随机抽样
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    const off = new Float32Array(ids.length * 3), par = new Float32Array(ids.length * 3);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    ids.forEach((id, k) => {
      for (let a = 0; a < 3; a++) { off[k * 3 + a] = offsets[id * 3 + a]; par[k * 3 + a] = params[id * 3 + a]; }
      box.expandByPoint(v.set(off[k * 3], off[k * 3 + 1], off[k * 3 + 2]));
    });
    box.max.y += height;
    box.expandByScalar(1.2);   // 风吹、角色推开时叶片会偏出一点
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const aOffset = new THREE.InstancedBufferAttribute(off, 3);
    const aParams = new THREE.InstancedBufferAttribute(par, 3);
    const geos = lods.map(({ geometry }) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setIndex(geometry.index);
      for (const name in geometry.attributes) g.setAttribute(name, geometry.attributes[name]);
      g.setAttribute('aOffset', aOffset);
      g.setAttribute('aParams', aParams);
      g.instanceCount = ids.length;
      g.boundingSphere = sphere;
      return g;
    });
    tiles.push({ geos, count: ids.length, center: sphere.center, radius: sphere.radius });
  }
  return { tiles, lods: lods.map((l) => l.dist), total: n };
}

// 每帧：按镜头距离给每块选细节层级和实例数量（镜头位移小于 0.4m 时跳过更新）
//   keep(d)：距离 d 处保留的实例比例（0..1）
export function updateTiles(data, meshes, camera, keep) {
  const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
  const prev = data._cam;
  if (prev && Math.abs(cx - prev[0]) < 0.4 && Math.abs(cy - prev[1]) < 0.4 && Math.abs(cz - prev[2]) < 0.4) return;
  if (!prev) data._cam = [cx, cy, cz];
  else { prev[0] = cx; prev[1] = cy; prev[2] = cz; }
  for (let i = 0; i < data.tiles.length; i++) {
    const t = data.tiles[i], mesh = meshes[i];
    if (!mesh) continue;
    const d = Math.max(0, Math.hypot(t.center.x - cx, t.center.y - cy, t.center.z - cz) - t.radius * 0.5);
    let lod = 0;
    while (lod < data.lods.length - 1 && d > data.lods[lod]) lod++;
    const g = t.geos[lod];
    if (mesh.geometry !== g) mesh.geometry = g;
    g.instanceCount = Math.max(1, Math.round(t.count * (keep ? keep(d) : 1)));
  }
}

export function disposeTiles(data) {
  for (const t of data.tiles) t.geos.forEach((g) => g.dispose());
}
