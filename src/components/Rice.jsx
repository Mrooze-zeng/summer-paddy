import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { FIELD, dikeFactor, dikeDistance, heightAt, outsideField } from '../lib/world.js';
import { mulberry } from '../lib/palette.js';
import { LAYOUT } from '../lib/layout.js';
import { corridorClearance } from '../lib/corridor.js';
import { createFoliageMaterial, buildBladeCluster, setInstances } from '../lib/foliage.js';
import { store } from '../store.js';

function useFoliage(geometry, { base, mid, tip, stiff }) {
  const material = useMemo(() => createFoliageMaterial({ stiff }), [stiff]);
  material.uniforms.uBase.value.set(base);
  material.uniforms.uMid.value.set(mid);
  material.uniforms.uTip.value.set(tip);
  useFrame(({ clock }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
    material.uniforms.uPlayer.value.copy(store.player.pos);
  });
  useEffect(() => () => { geometry.dispose(); }, [geometry]);
  return material;
}

// ---------- 稻田 ----------
function buildRice(step) {
  const geo = buildBladeCluster({ blades: 7, segs: 3, height: 1, width: 0.05, lean: 0.22 });
  const rand = mulberry(20260707);
  const offsets = [], params = [];
  for (let x = -FIELD.half + 0.5; x < FIELD.half - 0.5; x += step) {
    for (let z = -FIELD.half + 0.5; z < FIELD.half - 0.5; z += step) {
      if (dikeDistance(x, z) < FIELD.dike + 0.15 || dikeFactor(x, z) > 0.01) continue;
      offsets.push(x + (rand() - 0.5) * 0.12, FIELD.floor + 0.02, z + (rand() - 0.5) * 0.12);
      params.push(rand() * Math.PI * 2, 0.95 + rand() * 0.4, rand());
    }
  }
  return setInstances(geo, offsets, params);
}

export function Rice({ step = 0.5, base = '#2f5a1e', mid = '#6fa232', tip = '#d6dc6a', onCount }) {
  const geometry = useMemo(() => buildRice(step), [step]);
  const material = useFoliage(geometry, { base, mid, tip, stiff: 1 });
  useEffect(() => { onCount?.(geometry.instanceCount); }, [geometry]);
  return <mesh geometry={geometry} material={material} frustumCulled={false} />;
}

// ---------- 稻田四周的草地：近密远疏 ----------
function buildMeadow(count) {
  const geo = buildBladeCluster({ blades: 4, segs: 2, height: 0.42, width: 0.045, lean: 0.3 });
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
  return setInstances(geo, offsets, params);
}

export function Meadow({ count = 60000 }) {
  const geometry = useMemo(() => buildMeadow(count), [count]);
  const material = useFoliage(geometry, { base: '#4d7a26', mid: '#86ad40', tip: '#d9d57a', stiff: 0.7 });
  return <mesh geometry={geometry} material={material} frustumCulled={false} />;
}
