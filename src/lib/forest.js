import { FIELD, heightAt, terrainMeshHeightAt, outsideField, fbm, smoothstep } from './world.js';
import { mulberry } from './palette.js';
import { corridorClearance } from './corridor.js';

// 山上的树林和灌丛：纯数据（位置、大小、颜色），<Forest> 用 InstancedMesh 渲染。
//   - 用低频噪声划出一片片树林和林间空地，离稻田越远越密
//   - 海拔越高针叶树越多，最高的山头稀疏
//   - 灌木长在林缘和空地上
//   - 避开公路、小河、电线杆和太陡的坡

export const FOREST_PARAMS = {
  spacing: 5.8,        // 树的候选点间距（米），平衡森林密度与三角形开销
  shrubSpacing: 6.8,   // 灌木的候选点间距
  inner: 98,           // 从离中心多远开始长树
  full: 175,           // 到这里达到正常密度
  edge: 350,           // 地形边缘
};

const P = FOREST_PARAMS;

// 树林密度 0..1（也给地形用：树林下面的地面压暗一点）
export function forestDensity(x, z, h = heightAt(x, z)) {
  const r = Math.hypot(x, z);
  const region = smoothstep(P.inner, P.full, r);
  const patches = smoothstep(0.34, 0.55, fbm(x * 0.016 + 3.1, z * 0.016 - 5.7, 4));
  const high = 1 - 0.65 * smoothstep(58, 88, h);        // 高海拔山顶稀疏，呈自然林线
  return region * patches * high;
}

function slopeAt(x, z) {
  return Math.hypot(heightAt(x + 1, z) - heightAt(x - 1, z), heightAt(x, z + 1) - heightAt(x, z - 1)) * 0.5;
}

function blocked(x, z) {
  if (Math.abs(x) > P.edge || Math.abs(z) > P.edge) return true;
  if (outsideField(x, z) < 1) return true;
  if (Math.max(Math.abs(x), Math.abs(z)) < FIELD.half + 10) return true;
  if (Math.abs(z - (FIELD.half + 6)) < 5 && Math.abs(x) < 116) return true;   // 电线杆一线
  if (Math.hypot(x + 78, z + 20) < 12) return true;                           // 小屋
  return corridorClearance(x, z) < 7;                                          // 公路、小河两侧留空
}

function build(scale = 1) {
  const rand = mulberry(7311);
  const broad = [], conifer = [], shrub = [], colliders = [];
  const spacing = P.spacing / Math.sqrt(scale);

  for (let gx = -P.edge; gx <= P.edge; gx += spacing) {
    for (let gz = -P.edge; gz <= P.edge; gz += spacing) {
      const x = gx + (rand() - 0.5) * spacing * 0.9, z = gz + (rand() - 0.5) * spacing * 0.9;
      const roll = rand();
      if (Math.hypot(x, z) < P.inner || blocked(x, z)) continue;
      const h = heightAt(x, z);
      const dens = forestDensity(x, z, h);
      if (roll > dens * 0.92) continue;
      const slope = slopeAt(x, z);
      if (slope > 1.45) continue;
      const meshH = terrainMeshHeightAt(x, z);
      const groundH = Math.min(h, meshH);
      const altScale = 1 - 0.28 * smoothstep(32, 85, groundH);        // 越高海拔的山地树木越小巧贴合山体
      const isConifer = rand() < 0.14 + 0.74 * smoothstep(18, 52, groundH);
      const s = (0.76 + rand() * 0.48) * altScale;
      const tone = 0.84 + rand() * 0.28;
      // 严密对齐渲染三角面实际高度并随坡度沉根，杜绝远山树木悬空
      const item = { x, y: groundH - 0.28 - slope * 0.24, z, s, sy: s * (0.88 + rand() * 0.26), rot: rand() * Math.PI * 2, tone };
      if (isConifer) conifer.push(item);
      else { item.c = rand() < 0.45 ? 0 : rand() < 0.4 ? 1 : 2; broad.push(item); }
      if (Math.abs(x) < 176 && Math.abs(z) < 176) colliders.push({ x, z, r: 0.35 * s });
    }
  }

  // 灌木：林缘（密度中等的地方）最多，空地上零星几丛
  const sSpacing = P.shrubSpacing / Math.sqrt(scale);
  for (let gx = -P.edge; gx <= P.edge; gx += sSpacing) {
    for (let gz = -P.edge; gz <= P.edge; gz += sSpacing) {
      const x = gx + (rand() - 0.5) * sSpacing, z = gz + (rand() - 0.5) * sSpacing;
      const roll = rand();
      const r = Math.hypot(x, z);
      if (r < P.inner - 12 || blocked(x, z)) continue;
      const h = heightAt(x, z);
      const d = forestDensity(x, z, h);
      const edgeK = Math.sin(Math.min(1, d) * Math.PI);                // 林缘
      const p = (0.08 + 0.55 * edgeK + 0.12 * d) * smoothstep(P.inner - 12, P.inner + 40, r) * (1 - 0.65 * smoothstep(62, 88, h));
      if (roll > p) continue;
      const slope = slopeAt(x, z);
      if (slope > 1.65) continue;
      const groundH = Math.min(h, terrainMeshHeightAt(x, z));
      const s = (0.65 + rand() * 0.60) * (1 - 0.22 * smoothstep(35, 85, groundH));
      shrub.push({ x, y: groundH - 0.16 - slope * 0.18, z, s, sy: s * (0.72 + rand() * 0.42), rot: rand() * Math.PI * 2, tone: 0.8 + rand() * 0.35 });
    }
  }
  return { broad, conifer, shrub, colliders };
}

let cache = null;
export function getForest() { return cache || (cache = build(1)); }
