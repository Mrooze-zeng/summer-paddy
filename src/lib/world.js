// 世界的共享参数与地形高度函数（地形网格、稻子摆放、角色行走都依赖它）
import { carve, riverWaterAt, riverQuery, RIVER } from './corridor.js';
import { SU } from './seasons.js';

export const FIELD = {
  half: 70,        // 稻田区域半宽（米）
  cell: 13,        // 每块水田的边长
  dike: 0.9,       // 田埂半宽
  floor: -0.32,    // 水田底部高度
  water: -0.12,    // 水面高度
  dikeTop: 0.22,   // 田埂顶部高度
};

export const SUN_DIR = { x: -0.58, y: 0.3, z: -0.76 }; // 午后偏晚的低角度阳光（未归一化）

// ---------- 噪声 ----------
function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function smooth(t) { return t * t * (3 - 2 * t); }
export function noise2(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const a = hash(ix, iz), b = hash(ix + 1, iz);
  const c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  const u = smooth(fx), v = smooth(fz);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, z, oct = 4) {
  let sum = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { sum += amp * noise2(x * f, z * f); f *= 2.03; amp *= 0.5; }
  return sum;
}
export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// 0 = 在稻田内，1 = 稻田外
export function outsideField(x, z) {
  const d = Math.max(Math.abs(x), Math.abs(z)) - FIELD.half;
  return smoothstep(-1.5, 3.5, d);
}

// ---------- 田埂 ----------
// 田埂不是笔直等宽的：每条整体有一点偏移，沿线缓慢弯曲，宽窄、高低也随位置变化；
// 十字路口和丁字路口用平滑的 min 圆角过渡。
function dikeOffset(k, along, axis) {
  const seed = k * 13.7 + axis * 71.3;
  return (hash(seed, 1.7) - 0.5) * 1.1 + (noise2(seed, along * 0.045) - 0.5) * 1.3 + (noise2(seed + 5.1, along * 0.19) - 0.5) * 0.22;
}
function dikeHalfWidth(k, along, axis) {
  return FIELD.dike * (0.78 + 0.5 * noise2(k * 5.3 + axis * 19.1, along * 0.11));
}
// 到某一组平行田埂的归一化距离（0 = 中心线，1 = 田埂边缘）
function axisT(v, along, axis) {
  const c = FIELD.cell, k0 = Math.round(v / c);
  let best = Infinity;
  for (let k = k0 - 1; k <= k0 + 1; k++) {
    const t = Math.abs(v - (k * c + dikeOffset(k, along, axis))) / dikeHalfWidth(k, along, axis);
    if (t < best) best = t;
  }
  return best;
}
const sminT = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

// 归一化的田埂距离 t：0 = 田埂中线，1 = 田埂边缘，> 1 在水田里
export function dikeT(x, z) {
  return Math.max(0, sminT(axisT(x, z, 0), axisT(z, x, 1), 0.5));
}

// 距最近田埂中心线的距离（按标准宽度 FIELD.dike 换算，方便和 FIELD.dike 比较）
export function dikeDistance(x, z) {
  return dikeT(x, z) * FIELD.dike;
}

// 1 = 田埂上，0 = 水田里
export function dikeFactor(x, z) {
  return 1 - smoothstep(0.55, 1, dikeT(x, z));
}

// 田埂截面高度：圆润的埂顶（中间被踩得略低）、柔和的坡、坡脚一圈泥
function dikeHeight(x, z) {
  const t = dikeT(x, z);
  const body = 1 - smoothstep(0.42, 1.1, t);                           // 0..1 的埂身
  if (body <= 0) return FIELD.floor + 0.025 * (1 - smoothstep(1.1, 1.5, t));   // 坡脚的泥边
  const top = FIELD.dikeTop + (noise2(x * 0.13 + 3, z * 0.13 - 7) - 0.5) * 0.12;  // 有高有低
  const worn = -0.035 * (1 - smoothstep(0.0, 0.35, t));                 // 中间踩出来的小路
  const bumps = (fbm(x * 1.7, z * 1.7, 2) - 0.5) * 0.06 * body;          // 土块和草根的起伏
  return FIELD.floor + (top - FIELD.floor) * body + worn * body + bumps;
}

// 基础地形（不含公路和河）
export function baseHeightAt(x, z) {
  const out = outsideField(x, z);
  // 稻田内部：水田底 + 田埂
  const inside = out < 1 ? dikeHeight(x, z) + (fbm(x * 0.6, z * 0.6, 2) - 0.5) * 0.05 : 0;
  // 稻田外：缓坡草地 → 远处丘陵 → 更远的山
  const r = Math.hypot(x, z);
  const hills = 0.35 + fbm(x * 0.03, z * 0.03) * 3.0 * smoothstep(75, 120, r)
    + Math.pow(fbm(x * 0.012 + 7, z * 0.012 - 3, 5), 2.0) * 95 * smoothstep(150, 290, r);
  return inside * (1 - out) + hills * out;
}

// 最终地形高度：基础地形 + 公路路基 + 河床
export function heightAt(x, z) {
  return carve(x, z, baseHeightAt(x, z));
}

// 地形网格划分参数（与 Terrain.jsx 严格共享同一网格坐标）
export const TERRAIN_GRID = { size: 760, seg: 400, inner: 136, innerSize: 78 };

export function terrainSqueeze(v) {
  const { size, seg, inner, innerSize } = TERRAIN_GRID;
  const half = seg / 2, outerSegs = half - inner, outerSize = size / 2 - innerSize;
  const step0 = innerSize / inner, grow = (outerSize - step0 * outerSegs) / (outerSegs * outerSegs);
  const j = (Math.abs(v) / (size / 2)) * half;
  const out = j <= inner ? j * step0 : innerSize + step0 * (j - inner) + grow * (j - inner) ** 2;
  return Math.sign(v) * out;
}

let terrainAxisCache = null;
function getTerrainAxis() {
  if (terrainAxisCache) return terrainAxisCache;
  const { size, seg } = TERRAIN_GRID;
  const arr = new Float32Array(seg + 1);
  for (let i = 0; i <= seg; i++) {
    arr[i] = terrainSqueeze(-size / 2 + (i / seg) * size);
  }
  terrainAxisCache = arr;
  return arr;
}

function findCell(axis, v) {
  let lo = 0, hi = axis.length - 2;
  if (v <= axis[0]) return 0;
  if (v >= axis[hi + 1]) return hi;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (axis[mid] <= v) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// 计算 Terrain 渲染三角形在该点上的精确插值高度（避免远山大三角格网中心塌陷造成树悬空）
export function terrainMeshHeightAt(x, z) {
  const axis = getTerrainAxis();
  const ix = findCell(axis, x);
  const iz = findCell(axis, z);
  const x0 = axis[ix], x1 = axis[ix + 1];
  const z0 = axis[iz], z1 = axis[iz + 1];
  const u = Math.min(1, Math.max(0, (x - x0) / (x1 - x0 || 1)));
  const v = Math.min(1, Math.max(0, (z - z0) / (z1 - z0 || 1)));
  const h01 = heightAt(x0, z1);
  const h10 = heightAt(x1, z0);
  if (u + v <= 1) {
    const h00 = heightAt(x0, z0);
    return h00 + (h10 - h00) * u + (h01 - h00) * v;
  }
  const h11 = heightAt(x1, z1);
  return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}

// 某点的水面高度：水田、河里返回水位，其他地方返回 -Infinity
export function waterLevelAt(x, z) {
  if (outsideField(x, z) < 0.5) return FIELD.water;
  return riverWaterAt(x, z);
}

// 角色脚下的表面：冬天水田整片结冰、河面两岸结冰，可以直接走在冰上
export function surfaceAt(x, z) {
  const ground = heightAt(x, z);
  const water = waterLevelAt(x, z);
  let frozen = false;
  if (SU.ice.value > 0.5 && water > -Infinity) {
    frozen = outsideField(x, z) < 0.5 || riverQuery(x, z).d > RIVER.half * 0.42;
  }
  return { ground: frozen ? Math.max(ground, water) : ground, water: frozen ? -Infinity : water, frozen };
}
