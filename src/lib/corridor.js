import * as THREE from 'three';
import { baseHeightAt } from './world.js';

// 柏油路和小河：用折线描述中心线，地形高度在它们附近被“挖填”成路基和河床。
// 两条线都在稻田西侧：从身后（+z）进来，沿田边经过，再蜿蜒爬向远山（太阳落下的方向）。

export const ROAD = { half: 3.5, shoulder: 3.2 };            // 路面半宽、路肩过渡宽度
export const RIVER = { half: 3.0, bank: 3.6, depth: 0.85 };   // 河面半宽、河岸过渡宽度、河心深度
// 河谷：河岸外的山坡被削成逐渐变陡的谷坡，河流穿过山区时不再是两侧的悬崖
//   floor：谷底平缓滩地宽度　slope：谷坡起始坡度　curve：坡度随距离增加的速度　reach：河谷最远影响范围
//   maxGrade：河道最大纵坡（避免在山里变成滑梯一样的陡坡）
export const VALLEY = { floor: 2.5, slope: 0.3, curve: 0.004, reach: 130, maxGrade: 0.025 };

const ROAD_POINTS = [
  [-86, 380], [-86, 220], [-86, 80], [-87, -50], [-93, -130], [-112, -200],
  [-140, -255], [-168, -305], [-188, -350], [-200, -385],
];
// 小河从山里流出来（上游在前），和公路并行，中段略微弯曲
const RIVER_POINTS = [
  [-232, -385], [-214, -330], [-188, -282], [-160, -238], [-136, -190], [-118, -140],
  [-108, -90], [-103, -40], [-106, 10], [-101, 60], [-104, 120], [-100, 190], [-103, 260], [-101, 385],
];

const STEP = 2;      // 采样间距（米）
const CELL = 16;     // 空间网格大小

function buildPath(points, { smoothWindow, offset, monotonic, sample = baseHeightAt, maxGrade = 0 }) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  const n = Math.ceil(curve.getLength() / STEP);
  const pts = curve.getSpacedPoints(n);
  const xs = new Float32Array(pts.length), zs = new Float32Array(pts.length), s = new Float32Array(pts.length);
  let raw = new Float32Array(pts.length);
  pts.forEach((p, i) => {
    xs[i] = p.x; zs[i] = p.z;
    s[i] = i === 0 ? 0 : s[i - 1] + Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    raw[i] = sample(p.x, p.z);
  });
  // 高度曲线：多次滑动平均，让路基 / 水面平缓起伏
  for (let pass = 0; pass < 3; pass++) {
    const out = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      let sum = 0, cnt = 0;
      for (let k = -smoothWindow; k <= smoothWindow; k++) {
        const j = Math.min(raw.length - 1, Math.max(0, i + k));
        sum += raw[j]; cnt++;
      }
      out[i] = sum / cnt;
    }
    raw = out;
  }
  const h = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    h[i] = raw[i] + offset;
    if (monotonic && i > 0) h[i] = Math.min(h[i], h[i - 1] - 0.0005); // 河水只往下游流
  }
  // 限制纵坡：从下游往上游推，每米最多抬高 maxGrade
  if (maxGrade > 0) {
    for (let i = h.length - 2; i >= 0; i--) h[i] = Math.min(h[i], h[i + 1] + maxGrade * (s[i + 1] - s[i]));
  }
  return { xs, zs, s, h, length: s[s.length - 1], grid: null, reach: 0 };
}

function buildGrid(path, reach) {
  const grid = new Map();
  for (let i = 0; i < path.xs.length - 1; i++) {
    const minX = Math.min(path.xs[i], path.xs[i + 1]) - reach, maxX = Math.max(path.xs[i], path.xs[i + 1]) + reach;
    const minZ = Math.min(path.zs[i], path.zs[i + 1]) - reach, maxZ = Math.max(path.zs[i], path.zs[i + 1]) + reach;
    for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++) {
      for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
        const key = cx * 100003 + cz;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(i);
      }
    }
  }
  path.grid = grid;
  path.reach = reach;
}

let road = null, river = null, riverCoarse = null;
function init() {
  if (road) return;
  // 先有河和河谷，再让公路贴着削过的谷坡走（否则公路会架在悬空的路基上）
  river = buildPath(RIVER_POINTS, { smoothWindow: 10, offset: -0.95, monotonic: true, maxGrade: VALLEY.maxGrade });
  buildGrid(river, RIVER.half + RIVER.bank + 10);
  // 河谷影响范围很大，用每 10 米一段的粗略折线单独建网格，查询更快
  const every = 5, pick = (a) => Float32Array.from({ length: Math.ceil(a.length / every) + 1 }, (_, k) => a[Math.min(k * every, a.length - 1)]);
  riverCoarse = { xs: pick(river.xs), zs: pick(river.zs), s: pick(river.s), h: pick(river.h), grid: null, reach: 0 };
  buildGrid(riverCoarse, VALLEY.reach);
  road = buildPath(ROAD_POINTS, { smoothWindow: 14, offset: 0.12, monotonic: false, sample: (x, z) => carveRiver(x, z, baseHeightAt(x, z)) });
  buildGrid(road, ROAD.half + ROAD.shoulder + 6);
}

// 最近点查询：返回到中心线的距离、该处中心线高度、沿线距离 s、切线方向和左右侧
const result = { d: Infinity, h: 0, s: 0, tx: 0, tz: 1, side: 0 };
function query(path, x, z, out = result) {
  out.d = Infinity;
  const list = path.grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
  if (!list) return out;
  for (const i of list) {
    const ax = path.xs[i], az = path.zs[i], bx = path.xs[i + 1], bz = path.zs[i + 1];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz || 1e-6;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
    const px = ax + dx * t, pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < out.d) {
      out.d = d;
      out.h = path.h[i] + (path.h[i + 1] - path.h[i]) * t;
      out.s = path.s[i] + (path.s[i + 1] - path.s[i]) * t;
      const l = Math.sqrt(len2);
      out.tx = dx / l; out.tz = dz / l;
      out.side = Math.sign(dx * (z - az) - dz * (x - ax)) || 1;
    }
  }
  return out;
}

const rq = { ...result }, vq = { ...result }, cq = { ...result };
export function roadQuery(x, z) { init(); return query(road, x, z, rq); }
export function riverQuery(x, z) { init(); return query(river, x, z, vq); }
export function getRoadPath() { init(); return road; }
export function getRiverPath() { init(); return river; }

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 平滑的 min：两个高度接近时圆滑过渡，不留折痕
const smin = (a, b, k) => { const t = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - t * t * k * 0.25; };

// 河谷 + 河岸 + 河床
function carveRiver(x, z, h) {
  let v = query(river, x, z, vq);
  if (v.d === Infinity) v = query(riverCoarse, x, z, cq);
  if (v.d < VALLEY.reach) {
    // 河谷剖面：卵石河岸 → 平缓滩地 → 越来越陡的谷坡；比它高的山体被削到剖面上
    const t = Math.max(0, v.d - RIVER.half - RIVER.bank - VALLEY.floor);
    const profile = v.h + 0.05 + 0.22 * Math.min(Math.max(v.d - RIVER.half, 0), RIVER.bank) + VALLEY.slope * t + VALLEY.curve * t * t;
    const k = ss(VALLEY.reach, VALLEY.reach - 20, v.d);
    h = h + (smin(h, profile, 1.5) - h) * k;
  }
  if (v.d < RIVER.half + RIVER.bank) {
    if (v.d < RIVER.half) {
      const k = v.d / RIVER.half;
      h = Math.min(h, v.h - 0.08 - RIVER.depth * (1 - k * k));       // 河床（抛物线截面）
    } else {
      const bank = v.h + 0.05 + (v.d - RIVER.half) * 0.22;          // 卵石河岸缓缓抬升
      h = h + (bank - h) * ss(RIVER.half + RIVER.bank, RIVER.half, v.d);
    }
  }
  return h;
}

// 在基础地形上挖出河谷、河床，填平路基
export function carve(x, z, h) {
  init();
  h = carveRiver(x, z, h);
  const r = query(road, x, z, rq);
  if (r.d < ROAD.half + ROAD.shoulder) {
    const target = r.h - 0.06;                                        // 路面网格盖在它上面
    h = h + (target - h) * ss(ROAD.half + ROAD.shoulder, ROAD.half + 0.3, r.d);
  }
  return h;
}

// 河水水位（不在河里返回 -Infinity）
export function riverWaterAt(x, z) {
  const v = riverQuery(x, z);
  return v.d < RIVER.half + 0.2 ? v.h : -Infinity;
}

// 物件摆放时用：离路 / 河多远
export function corridorClearance(x, z) {
  const r = roadQuery(x, z).d - ROAD.half;
  const v = riverQuery(x, z).d - RIVER.half;
  return Math.min(r, v);
}

// 沿中心线生成一条带状网格（公路路面、河面）
// offsets：横向各列相对中心线的偏移；uv.x = 横向 0..1，uv.y = 沿线距离（米）
export function buildRibbon(path, offsets, { yOffset = 0, limit = 378 } = {}) {
  const pos = [], uv = [], idx = [];
  const cols = offsets.length;
  let row = 0;
  for (let i = 0; i < path.xs.length; i++) {
    const x = path.xs[i], z = path.zs[i];
    if (Math.abs(x) > limit || Math.abs(z) > limit) { row = 0; continue; }
    const j = Math.min(i, path.xs.length - 2);
    const tx = path.xs[j + 1] - path.xs[j], tz = path.zs[j + 1] - path.zs[j];
    const l = Math.hypot(tx, tz) || 1;
    const nx = tz / l, nz = -tx / l;
    const base = pos.length / 3;
    offsets.forEach((o, k) => {
      pos.push(x + nx * o, path.h[i] + yOffset, z + nz * o);
      uv.push(k / (cols - 1), path.s[i]);
    });
    if (row > 0) {
      for (let k = 0; k < cols - 1; k++) {
        const a = base - cols + k, b = a + 1, c = base + k, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    row++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // 统一朝上的法线方向（三角形绕序可能因左右手而翻转）
  const n = g.attributes.normal;
  if (n.count && n.getY(0) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return g;
}
