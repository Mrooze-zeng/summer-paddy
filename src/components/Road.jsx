import { useLayoutEffect, useMemo, useRef } from 'react';
import { useStyle } from '../lib/style.js';
import { useFrame } from '@react-three/fiber';
import { SU } from '../lib/seasons.js';
import { WEATHER } from '../lib/weather.js';
import * as THREE from 'three';
import { getRoadPath, buildRibbon, ROAD } from '../lib/corridor.js';
import { LAYOUT } from '../lib/layout.js';
import { mulberry } from '../lib/palette.js';
import { withCloudShadow } from '../lib/cloudShadow.js';
import { toon, swayingInstanced, TOON_GRADIENT } from '../lib/materials.js';

// ---------- 柏油路面贴图：一张代表 7 米宽 × 8 米长，沿路重复 ----------
function asphaltTexture() {
  const W = 256, H = 512, PX_PER_M = H / 8;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const rand = mulberry(31337);
  ctx.fillStyle = '#4b4a4e';
  ctx.fillRect(0, 0, W, H);
  // 细碎的沥青颗粒
  for (let i = 0; i < 9000; i++) {
    const v = 60 + Math.floor(rand() * 50);
    ctx.fillStyle = `rgba(${v},${v},${v + 3},${0.25 + rand() * 0.35})`;
    ctx.fillRect(rand() * W, rand() * H, 1 + rand() * 1.5, 1 + rand() * 1.5);
  }
  // 车轮压出的浅色磨痕（每条车道两道）
  for (const u of [0.17, 0.36, 0.64, 0.83]) {
    const g = ctx.createLinearGradient((u - 0.06) * W, 0, (u + 0.06) * W, 0);
    g.addColorStop(0, 'rgba(120,118,112,0)');
    g.addColorStop(0.5, 'rgba(120,118,112,0.18)');
    g.addColorStop(1, 'rgba(120,118,112,0)');
    ctx.fillStyle = g;
    ctx.fillRect((u - 0.06) * W, 0, 0.12 * W, H);
  }
  // 补丁和裂缝
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = `rgba(40,40,44,${0.25 + rand() * 0.2})`;
    ctx.fillRect(rand() * W * 0.8, rand() * H, 20 + rand() * 40, 14 + rand() * 30);
  }
  ctx.strokeStyle = 'rgba(30,30,32,0.5)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    let x = rand() * W, y = rand() * H;
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (rand() - 0.5) * 30; y += rand() * 20; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  // 白色边线（实线）和中心线（虚线：3 米画线、5 米间隔）
  const lineW = Math.max(3, 0.13 * (W / (ROAD.half * 2)));
  ctx.fillStyle = 'rgba(238,236,226,0.92)';
  ctx.fillRect(0.035 * W, 0, lineW, H);
  ctx.fillRect(0.965 * W - lineW, 0, lineW, H);
  ctx.fillRect(W / 2 - lineW / 2, 0, lineW, 3 * PX_PER_M);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1 / 8);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function Road() {
  const { geometry, material } = useMemo(() => {
    const half = ROAD.half;
    const geometry = buildRibbon(getRoadPath(), [-half, -half / 2, 0, half / 2, half], { yOffset: 0.04 });
    const material = withCloudShadow(new THREE.MeshLambertMaterial({ map: asphaltTexture() }));
    return { geometry, material };
  }, []);
  // 下雨时路面变深，像是湿透了
  useFrame(() => material.color.setScalar(1 - 0.38 * WEATHER.wet));
  return (
    <>
      <mesh geometry={geometry} material={material} receiveShadow />
      <RoadPosts />
    </>
  );
}

// 路边的白色里程桩，顶上一截红色反光片
function RoadPosts() {
  const posts = LAYOUT.posts;
  const body = useRef(), cap = useRef();
  const geos = useMemo(() => {
    const b = new THREE.BoxGeometry(0.12, 0.8, 0.12); b.translate(0, 0.4, 0);
    const c = new THREE.BoxGeometry(0.125, 0.12, 0.125); c.translate(0, 0.68, 0);
    return { b, c };
  }, []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    posts.forEach((pt, i) => {
      m.compose(p.set(pt.x, pt.y - 0.05, pt.z), q.setFromEuler(e.set(0, pt.rot, 0)), s);
      body.current.setMatrixAt(i, m);
      cap.current.setMatrixAt(i, m);
    });
    body.current.instanceMatrix.needsUpdate = cap.current.instanceMatrix.needsUpdate = true;
  }, [posts]);
  // 插画风格下画面更干净：收起这些细碎的小物件
  const clean = useStyle() === 'painterly';
  return (
    <group visible={!clean}>
      <instancedMesh ref={body} args={[geos.b, toon('#f1eee6'), posts.length]} castShadow />
      <instancedMesh ref={cap} args={[geos.c, toon('#c8352b'), posts.length]} />
    </group>
  );
}

// ---------- 白杨树：白色树干带深色“眼睛”疤痕，窄长的树冠 ----------
function barkTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const ctx = c.getContext('2d');
  const rand = mulberry(77);
  ctx.fillStyle = '#e4e0d4';
  ctx.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 60; i++) {                       // 灰色竖纹
    ctx.fillStyle = `rgba(150,146,135,${0.15 + rand() * 0.2})`;
    ctx.fillRect(rand() * 64, rand() * 256, 1, 6 + rand() * 20);
  }
  for (let i = 0; i < 40; i++) {                       // 横向皮孔
    ctx.fillStyle = 'rgba(90,85,78,0.5)';
    ctx.fillRect(rand() * 60, rand() * 256, 3 + rand() * 6, 1);
  }
  for (let i = 0; i < 9; i++) {                        // “眼睛”状的枝痕
    const x = rand() * 56 + 4, y = rand() * 240 + 8, w = 4 + rand() * 6, h = 2 + rand() * 3;
    ctx.fillStyle = 'rgba(48,42,38,0.85)';
    ctx.beginPath(); ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2); ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 实例颜色只是明暗变化，真正的颜色来自季节（材质颜色 × 实例颜色）
const POPLAR_LEAVES = ['#d6d6d6', '#ffffff', '#c4c4c4', '#ececec'];

export function Poplars() {
  const trees = LAYOUT.poplars;
  const trunks = useRef(), canopy = useRef(), branches = useRef();
  const { trunkGeo, trunkMat, blobGeo, blobMat, blobCount, branchGeo } = useMemo(() => {
    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.2, 1, 8, 1);
    trunkGeo.translate(0, 0.5, 0);
    const bark = barkTexture();
    bark.repeat.set(1, 3);
    const trunkMat = new THREE.MeshToonMaterial({ map: bark, gradientMap: TOON_GRADIENT });
    const blobGeo = new THREE.IcosahedronGeometry(1, 1);
    const blobMat = swayingInstanced(new THREE.MeshToonMaterial({ gradientMap: TOON_GRADIENT }), 0.09, SU.poplarLeaf);
    const branchGeo = new THREE.CylinderGeometry(0.025, 0.06, 1, 5);
    branchGeo.translate(0, 0.5, 0);
    return { trunkGeo, trunkMat, blobGeo, blobMat, blobCount: trees.length * 7, branchGeo };
  }, [trees]);

  // 树冠颜色随季节（秋天金黄）；冬天落光叶子，只剩向上收拢的枝条
  useFrame(() => {
    blobMat.color.copy(SU.poplar);
    canopy.current.visible = SU.poplarLeaf.value > 0.02;
    canopy.current.castShadow = SU.poplarLeaf.value > 0.3;
  });

  useLayoutEffect(() => {
    const rand = mulberry(9);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
    let b = 0;
    trees.forEach((t, i) => {
      m.compose(p.set(t.x, t.y, t.z), q.setFromEuler(e.set((rand() - 0.5) * 0.04, t.rot, (rand() - 0.5) * 0.04)), s.set(1, t.height * 0.82, 1));
      trunks.current.setMatrixAt(i, m);
      // 白杨的枝条贴着主干向上斜伸
      for (let k = 0; k < 8; k++) {
        const y0 = t.y + t.height * (0.3 + (k / 8) * 0.55);
        const len = t.height * (0.25 - (k / 8) * 0.12) * (0.8 + rand() * 0.4);
        m.compose(p.set(t.x, y0, t.z), q.setFromEuler(e.set(0.28 + rand() * 0.2, (k / 8) * Math.PI * 2 * 2.6 + rand(), 0, 'YXZ')), s.set(1, len, 1));
        branches.current.setMatrixAt(i * 8 + k, m);
      }
      // 树冠：从树干中段到顶端堆叠 5～7 个拉长的团块，越往上越窄
      const n = 5 + Math.floor(rand() * 3);
      for (let k = 0; k < n; k++) {
        const f = k / (n - 1);
        const r = (1.35 - f * 0.75) * (0.85 + rand() * 0.3);
        const y = t.y + t.height * (0.32 + f * 0.6);
        m.compose(
          p.set(t.x + (rand() - 0.5) * 0.5, y, t.z + (rand() - 0.5) * 0.5),
          q.setFromEuler(e.set(0, rand() * 6, 0)),
          s.set(r, r * (1.9 + rand() * 0.5), r),
        );
        canopy.current.setMatrixAt(b, m);
        canopy.current.setColorAt(b, col.set(POPLAR_LEAVES[Math.floor(rand() * POPLAR_LEAVES.length)]));
        b++;
      }
    });
    canopy.current.count = b;
    trunks.current.instanceMatrix.needsUpdate = canopy.current.instanceMatrix.needsUpdate = true;
    branches.current.instanceMatrix.needsUpdate = true;
    canopy.current.instanceColor.needsUpdate = true;
  }, [trees]);

  return (
    <>
      <instancedMesh ref={trunks} args={[trunkGeo, trunkMat, trees.length]} castShadow receiveShadow />
      <instancedMesh ref={canopy} args={[blobGeo, blobMat, blobCount]} castShadow receiveShadow />
      <instancedMesh ref={branches} args={[branchGeo, trunkMat, trees.length * 8]} castShadow />
    </>
  );
}
