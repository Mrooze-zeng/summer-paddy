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

// 距最近田埂中心线的距离
export function dikeDistance(x, z) {
  const c = FIELD.cell;
  const dx = Math.abs(x - Math.round(x / c) * c);
  const dz = Math.abs(z - Math.round(z / c) * c);
  return Math.min(dx, dz);
}

// 1 = 田埂上，0 = 水田里
export function dikeFactor(x, z) {
  return 1 - smoothstep(FIELD.dike * 0.55, FIELD.dike, dikeDistance(x, z));
}

// 基础地形（不含公路和河）
export function baseHeightAt(x, z) {
  const out = outsideField(x, z);
  // 稻田内部：水田底 + 田埂
  const dk = dikeFactor(x, z);
  const inside = FIELD.floor + (FIELD.dikeTop - FIELD.floor) * dk + (fbm(x * 0.6, z * 0.6, 2) - 0.5) * 0.05;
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
