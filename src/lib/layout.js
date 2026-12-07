import { FIELD, heightAt, outsideField } from './world.js';
import { mulberry } from './palette.js';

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
    const scale = 0.8 + rand() * 0.8;
    trees.push({ x, y: heightAt(x, z) - 0.1, z, scale, rot: rand() * 6, seed: i + 1 });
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

  const hx = -FIELD.half - 12, hz = -20;
  const hut = { x: hx, y: heightAt(hx, hz) - 0.1, z: hz, rot: Math.PI / 2 };
  colliders.push({ x: hx, z: hz, r: 2.4 });

  const poles = [];
  for (let x = -110; x <= 110; x += 22) {
    const z = FIELD.half + 6;
    poles.push({ x, y: heightAt(x, z), z });
  }

  return { trees, bigTree, scarecrows, hut, poles, colliders };
}

export const LAYOUT = buildLayout();
