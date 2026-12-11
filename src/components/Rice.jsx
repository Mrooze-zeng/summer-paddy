import { useEffect, useMemo } from 'react';
import { FIELD, dikeFactor, dikeDistance, heightAt, outsideField } from '../lib/world.js';
import { mulberry } from '../lib/palette.js';
import { LAYOUT } from '../lib/layout.js';
import { corridorClearance } from '../lib/corridor.js';
import { buildBladeCluster } from '../lib/foliage.js';
import { buildTiles } from '../lib/chunks.js';
import { FoliageField } from './FoliageField.jsx';
import { SY } from '../lib/style.js';

// 远处抽稀：40 米内全画，往外逐渐减到 45%（叶片在远处会加宽，覆盖面积不变）
const keepByDistance = (d) => Math.min(1, Math.max(0.45, 1.25 - d / 160));

// ---------- 稻田 ----------
// 三个细节层级：近处 7 片 × 3 节，中距离 4 片 × 2 节，远处 3 片 × 1 节
const RICE_LODS = () => [
  { geometry: buildBladeCluster({ blades: 7, segs: 3, height: 1, width: 0.05, lean: 0.22 }), dist: 24 },
  { geometry: buildBladeCluster({ blades: 4, segs: 2, height: 1, width: 0.07, lean: 0.24 }), dist: 60 },
  { geometry: buildBladeCluster({ blades: 3, segs: 1, height: 1, width: 0.09, lean: 0.2 }), dist: Infinity },
];

function buildRice(step) {
  const rand = mulberry(20260707);
  const offsets = [], params = [];
  for (let x = -FIELD.half + 0.5; x < FIELD.half - 0.5; x += step) {
    for (let z = -FIELD.half + 0.5; z < FIELD.half - 0.5; z += step) {
      if (dikeDistance(x, z) < FIELD.dike + 0.15 || dikeFactor(x, z) > 0.01) continue;
      offsets.push(x + (rand() - 0.5) * 0.12, FIELD.floor + 0.02, z + (rand() - 0.5) * 0.12);
      params.push(rand() * Math.PI * 2, 0.95 + rand() * 0.4, rand());
    }
  }
  return buildTiles(offsets, params, { tile: 24, lods: RICE_LODS(), height: 1.8, seed: 3 });
}

export function Rice({ step = 0.5, onCount }) {
  const data = useMemo(() => buildRice(step), [step]);
  useEffect(() => { onCount?.(data.total); }, [data]);
  return <FoliageField name="rice" data={data} kind="rice" stiff={1} keep={keepByDistance} />;
}

// ---------- 稻田四周的草地：近密远疏 ----------
const MEADOW_LODS = () => [
  { geometry: buildBladeCluster({ blades: 4, segs: 2, height: 0.42, width: 0.045, lean: 0.3 }), dist: 26 },
  { geometry: buildBladeCluster({ blades: 3, segs: 1, height: 0.42, width: 0.07, lean: 0.3 }), dist: Infinity },
];

function buildMeadow(count) {
  const rand = mulberry(77);
  const offsets = [], params = [];
  const inner = FIELD.half + 0.5, outer = FIELD.half + 38;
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
    if (LAYOUT.colliders.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 0.6)) continue;
    offsets.push(x, heightAt(x, z) - 0.03, z);
    params.push(rand() * Math.PI * 2, 0.7 + rand() * 0.9, rand());
    n++;
  }
  return buildTiles(offsets, params, { tile: 32, lods: MEADOW_LODS(), height: 1, seed: 5 });
}

// 草地按插画风格的数量（多 40%）一次建好，经典风格只画其中 1/1.4，切换画风时不用重建
const MEADOW_STYLE_BOOST = 1.4;
const meadowKeep = (d) => keepByDistance(d) * (1 + (MEADOW_STYLE_BOOST - 1) * Math.max(SY.k.value, SY.a.value)) / MEADOW_STYLE_BOOST;

export function Meadow({ count = 60000 }) {
  const data = useMemo(() => buildMeadow(Math.round(count * MEADOW_STYLE_BOOST)), [count]);
  return <FoliageField name="meadow" data={data} kind="meadow" stiff={0.7} keep={meadowKeep} />;
}
