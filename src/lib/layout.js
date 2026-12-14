import { FIELD, heightAt, terrainMeshHeightAt, outsideField } from './world.js';
import { mulberry } from './palette.js';
import { corridorClearance, getRoadPath, riverQuery, ROAD } from './corridor.js';

// 场景中物件的摆放位置。纯数据：<Props> 用它渲染，<Player> 用其中的 colliders 做碰撞。
function buildLayout() {
  const rand = mulberry(4242);
  const trees = [];
  const colliders = [];

  for (let i = 0; i < 70; i++) {
    const ang = rand() * Math.PI * 2;
    const r = FIELD.half + 12 + rand() * 70;
    const x = Math.cos(ang) * r * 1.1, z = Math.sin(ang) * r;
    if (outsideField(x, z) < 1) continue;
    if (Math.abs(z - (FIELD.half + 6)) < 4) continue;
    if (corridorClearance(x, z) < 5) continue;          // 不长在公路和河上
    const scale = 0.8 + rand() * 0.8;
    trees.push({ x, y: Math.min(heightAt(x, z), terrainMeshHeightAt(x, z)) - 0.18, z, scale, rot: rand() * 6, seed: i + 1 });
    colliders.push({ x, z, r: 0.5 * scale });
  }

  const bx = FIELD.cell * 2, bz = -FIELD.cell * 2;
  const bigTree = { x: bx, y: heightAt(bx, bz) - 0.1, z: bz, scale: 2.1, rot: 0.4, seed: 999 };
  colliders.push({ x: bx, z: bz, r: 0.7 });

  const scarecrows = [
    [-FIELD.cell * 1.5, FIELD.cell * 0.5],
    [FIELD.cell * 3.5, FIELD.cell * 2.5],
    [-FIELD.cell * 3.5, -FIELD.cell * 2.5],
  ].map(([x, z]) => {
    colliders.push({ x, z, r: 0.3 });
    return { x, y: heightAt(x, z) - 0.25, z, rot: rand() * 6 };
  });

  // 小屋搬到田和公路之间，门朝公路
  const hx = -78, hz = -20;
  const hut = { x: hx, y: heightAt(hx, hz) - 0.1, z: hz, rot: -Math.PI / 2 };
  colliders.push({ x: hx, z: hz, r: 2.4 });

  const poles = [];
  for (let x = -110; x <= 110; x += 22) {
    const z = FIELD.half + 6;
    if (corridorClearance(x, z) < 2) continue;          // 跳过落在公路 / 河上的电线杆
    poles.push({ x, y: heightAt(x, z), z });
  }

  // ---------- 沿公路的白杨树和路边里程桩 ----------
  const road = getRoadPath();
  const poplars = [], posts = [];
  const pointAt = (i, off) => {
    const j = Math.min(i, road.xs.length - 2);
    const tx = road.xs[j + 1] - road.xs[j], tz = road.zs[j + 1] - road.zs[j];
    const l = Math.hypot(tx, tz) || 1;
    const nx = tz / l, nz = -tx / l; // 法线
    return { x: road.xs[i] + nx * off, z: road.zs[i] + nz * off, heading: Math.atan2(tx, tz) };
  };
  // 判断哪一侧靠河
  const mid = Math.floor(road.xs.length * 0.3);
  const a = pointAt(mid, 8), b = pointAt(mid, -8);
  const riverSide = riverQuery(a.x, a.z).d < riverQuery(b.x, b.z).d ? 1 : -1;
  const inWorld = (p) => Math.abs(p.x) < 360 && Math.abs(p.z) < 360;

  let nextTree = 0, nextPost = 0;
  for (let i = 0; i < road.xs.length; i++) {
    const s = road.s[i];
    if (s >= nextTree) {
      nextTree = s + 10 + rand() * 4;
      for (const side of [riverSide, -riverSide]) {
        if (side !== riverSide && rand() > 0.4) continue;    // 靠田一侧稀疏一些
        const p = pointAt(i, side * (ROAD.half + 2.6 + rand() * 1.2));
        if (!inWorld(p) || Math.hypot(p.x, p.z) > 330) continue;
        if (outsideField(p.x, p.z) < 1 || corridorClearance(p.x, p.z) < 1.5) continue;
        if (Math.hypot(p.x - hx, p.z - hz) < 7) continue;
        const height = 11 + rand() * 5;
        poplars.push({ x: p.x, y: Math.min(heightAt(p.x, p.z), terrainMeshHeightAt(p.x, p.z)) - 0.22, z: p.z, height, rot: rand() * 6, seed: i });
        colliders.push({ x: p.x, z: p.z, r: 0.35 });
      }
    }
    if (s >= nextPost) {
      nextPost = s + 30;
      for (const side of [1, -1]) {
        const p = pointAt(i, side * (ROAD.half + 0.75));
        if (!inWorld(p)) continue;
        posts.push({ x: p.x, y: heightAt(p.x, p.z), z: p.z, rot: p.heading });
      }
    }
  }

  return { trees, bigTree, scarecrows, hut, poles, poplars, posts, colliders };
}

export const LAYOUT = buildLayout();
