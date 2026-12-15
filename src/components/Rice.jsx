import { useEffect, useMemo } from 'react';
import { FIELD, dikeT, heightAt, outsideField } from '../lib/world.js';
import { mulberry } from '../lib/palette.js';
import { LAYOUT } from '../lib/layout.js';
import { corridorClearance } from '../lib/corridor.js';
import { buildBladeCluster } from '../lib/foliage.js';
import { buildTiles } from '../lib/chunks.js';
import { FoliageField } from './FoliageField.jsx';

// 远处抽稀：35 米内全画，往外逐渐减到 36%（叶片在远处会加宽，覆盖面积不变）
const keepByDistance = (d) => Math.min(1, Math.max(0.36, 1.18 - d / 135));

// ---------- 稻田 ----------
// 三个细节层级：近处 6 片 × 2 节，中距离 4 片 × 2 节，远处 3 片 × 1 节
const RICE_LODS = () => [
  { geometry: buildBladeCluster({ blades: 5, segs: 2, height: 1, width: 0.068, lean: 0.22 }), dist: 14 },
  { geometry: buildBladeCluster({ blades: 3, segs: 1, height: 1, width: 0.095, lean: 0.24 }), dist: 34 },
  { geometry: buildBladeCluster({ blades: 2, segs: 1, height: 1, width: 0.115, lean: 0.2 }), dist: Infinity },
];

function buildRice(step) {
  const rand = mulberry(20260707);
  const offsets = [], params = [];
  const minDikeT = 1 + 0.15 / FIELD.dike;
  for (let x = -FIELD.half + 0.5; x < FIELD.half - 0.5; x += step) {
    for (let z = -FIELD.half + 0.5; z < FIELD.half - 0.5; z += step) {
      if (dikeT(x, z) < minDikeT) continue;
      offsets.push(x + (rand() - 0.5) * 0.12, FIELD.floor + 0.02, z + (rand() - 0.5) * 0.12);
      params.push(rand() * Math.PI * 2, 0.95 + rand() * 0.4, rand());
    }
  }
  return buildTiles(offsets, params, { tile: 40, lods: RICE_LODS(), height: 1.8, seed: 3 });
}

export function Rice({ step = 0.64, onCount }) {
  const data = useMemo(() => buildRice(step), [step]);
  useEffect(() => { onCount?.(data.total); }, [data, onCount]);
  return <FoliageField name="rice" data={data} kind="rice" stiff={1} keep={keepByDistance} />;
}

// ---------- 稻田四周的草地：近密远疏 ----------
const MEADOW_LODS = () => [
  { geometry: buildBladeCluster({ blades: 3, segs: 2, height: 0.42, width: 0.065, lean: 0.3 }), dist: 16 },
  { geometry: buildBladeCluster({ blades: 2, segs: 1, height: 0.42, width: 0.095, lean: 0.3 }), dist: Infinity },
];

function buildMeadow(count) {
  const rand = mulberry(77);
  const offsets = [], params = [];
  const inner = FIELD.half + 0.5, outer = FIELD.half + 38;
  const colliders = LAYOUT.colliders.map((c) => {
    const r = c.r + 0.6;
    return { x: c.x, z: c.z, r, r2: r * r };
  });
  for (let n = 0, tries = 0; n < count && tries < count * 4; tries++) {
    // 偏向稻田边缘的分布
    const r = inner + Math.pow(rand(), 1.8) * (outer - inner);
    const t = rand() * 4 - 2;
    const side = Math.floor(rand() * 4);
    let x, z;
    if (side === 0) { x = r; z = t * r * 0.5; }
    else if (side === 1) { x = -r; z = t * r * 0.5; }
    else if (side === 2) { z = r; x = t * r * 0.5; }
    else { z = -r; x = t * r * 0.5; }
    if (outsideField(x, z) < 0.6) continue;
    if (corridorClearance(x, z) < 1.8) continue;            // 公路、河、卵石滩上不长草
    let hit = false;
    for (let k = 0; k < colliders.length; k++) {
      const c = colliders[k];
      const dx = x - c.x, dz = z - c.z;
      if (dx > -c.r && dx < c.r && dz > -c.r && dz < c.r && dx * dx + dz * dz < c.r2) { hit = true; break; }
    }
    if (hit) continue;
    offsets.push(x, heightAt(x, z) - 0.03, z);
    params.push(rand() * Math.PI * 2, 0.7 + rand() * 0.9, rand());
    n++;
  }
  return buildTiles(offsets, params, { tile: 52, lods: MEADOW_LODS(), height: 1, seed: 5 });
}

export function Meadow({ count = 20000 }) {
  const data = useMemo(() => buildMeadow(count), [count]);
  return <FoliageField name="meadow" data={data} kind="meadow" stiff={0.7} keep={keepByDistance} />;
}
