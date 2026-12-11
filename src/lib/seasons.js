import * as THREE from 'three';
import { PARAMS } from './params.js';

// 四季系统：每个季节一套参数。切换时在约 3 秒内平滑插值，
// 结果写进下面的共享 uniform 对象（SU），着色器直接引用它们，所以不用重建任何材质。

export const SEASON_LIST = [
  { key: 'spring', label: '春' },
  { key: 'summer', label: '夏' },
  { key: 'autumn', label: '秋' },
  { key: 'winter', label: '冬' },
];

const PRESETS = {
  spring: {
    // 植被：base / mid / tip 颜色，grow 高度比例，density 显示比例，droop 稻穗下垂
    rice: { base: '#4a7f2a', mid: '#86bd4a', tip: '#bfe070', grow: 0.4, density: 0.62, droop: 0 },     // 刚插的秧苗
    meadow: { base: '#4f8a2a', mid: '#94c650', tip: '#d4ec8a', grow: 0.8, density: 1, droop: 0 },
    reeds: { base: '#4a6a2a', mid: '#86ae4e', tip: '#a8cc6a', grow: 0.55, density: 0.85, droop: 0 },  // 新芦苇，还没抽穗
    canopy: ['#a6d66a', '#f6bfd0', '#c4e68a'],   // 嫩绿 + 粉色花树
    poplar: '#a9d46e', leaf: 1, poplarLeaf: 0.8,
    grassTint: '#f2ffe2', tufts: '#8ec452', tuftGrow: 0.72, tuftDensity: 0.85, duckweed: '#88c24a', greenShift: 1,
    snow: 0, snowLine: 48, ice: 0,
    particle: { a: '#ffc2d4', b: '#fff1f5', size: 1.5, fall: 0.35, shape: 1, density: 0.55 },  // 飘落的花瓣
    firefly: 0, flowers: 1, butterflies: 1, dragonflies: 0.3, egrets: 1,
    tint: { zenith: '#ecf4ff', horizon: '#fff2f2', fog: '#f6f4f6', sunLight: '#fffaf4', hemiSky: '#ffffff', sunMul: 0.97 },
  },
  summer: {
    rice: { base: '#2f5a1e', mid: '#6fa232', tip: '#d6dc6a', grow: 1, density: 1, droop: 0 },
    meadow: { base: '#4d7a26', mid: '#86ad40', tip: '#d9d57a', grow: 1, density: 1, droop: 0 },
    reeds: { base: '#43572a', mid: '#7e9a4a', tip: '#e2d3b2', grow: 1, density: 1, droop: 0 },
    canopy: ['#5f9a34', '#78ad42', '#4f8a2e'],
    poplar: '#7fa846', leaf: 1, poplarLeaf: 1,
    grassTint: '#ffffff', tufts: '#74a246', tuftGrow: 1.0, tuftDensity: 1.0, duckweed: '#6f9e6a', greenShift: 1,
    snow: 0, snowLine: 400, ice: 0,
    particle: { a: '#ffdb99', b: '#fff0cc', size: 1, fall: 0, shape: 0, density: 1 },          // 花粉 / 飞絮
    firefly: 1, flowers: 0.7, butterflies: 1, dragonflies: 1, egrets: 1,
    tint: { zenith: '#ffffff', horizon: '#ffffff', fog: '#ffffff', sunLight: '#ffffff', hemiSky: '#ffffff', sunMul: 1 },
  },
  autumn: {
    rice: { base: '#6a5a1e', mid: '#c4a23a', tip: '#f2d060', grow: 1.05, density: 1, droop: 0.55 },  // 金黄的稻穗压弯了腰
    meadow: { base: '#7a6a2a', mid: '#b8a24a', tip: '#e6cf86', grow: 0.9, density: 1, droop: 0.2 },
    reeds: { base: '#7a6a3a', mid: '#bda46a', tip: '#f6eee0', grow: 1.05, density: 1, droop: 0.15 },  // 芦花最白最蓬
    canopy: ['#e0862a', '#c8452a', '#e9c24a'],   // 橙、红、黄
    poplar: '#f0c437', leaf: 0.92, poplarLeaf: 0.9,
    grassTint: '#f6cf86', tufts: '#b89648', tuftGrow: 0.92, tuftDensity: 0.9, duckweed: '#b59e48', greenShift: 0.08,
    snow: 0, snowLine: 78, ice: 0,
    particle: { a: '#e8862e', b: '#c8452a', size: 1.7, fall: 0.55, shape: 1, density: 0.5 },  // 落叶
    firefly: 0, flowers: 0.22, butterflies: 0.35, dragonflies: 1, egrets: 1,
    tint: { zenith: '#f6f0ea', horizon: '#ffe6c8', fog: '#ffeedd', sunLight: '#fff2dc', hemiSky: '#fff6ea', sunMul: 1 },
  },
  winter: {
    rice: { base: '#5e5034', mid: '#a08b5e', tip: '#cdb98a', grow: 0.3, density: 0.85, droop: 0 },  // 收割后的稻茬
    meadow: { base: '#6a5c3e', mid: '#9c8a62', tip: '#c9bb98', grow: 0.5, density: 0.7, droop: 0.1 },
    reeds: { base: '#8a7552', mid: '#b9a07a', tip: '#e8dfcf', grow: 0.9, density: 0.8, droop: 0.25 }, // 枯黄的芦苇
    canopy: ['#8a7a5a', '#8a7a5a', '#8a7a5a'],
    poplar: '#9a8a66', leaf: 0, poplarLeaf: 0,    // 落光叶子
    grassTint: '#d6c29c', tufts: '#d4b476', tuftGrow: 0.28, tuftDensity: 0.45, duckweed: '#9c9258', greenShift: 0,
    snow: 0.92, snowLine: -40, ice: 1,
    particle: { a: '#ffffff', b: '#eef4ff', size: 1.8, fall: 0.95, shape: 0, density: 1 },     // 雪花
    firefly: 0, flowers: 0, butterflies: 0, dragonflies: 0, egrets: 0,
    tint: { zenith: '#dde8f6', horizon: '#ecebf8', fog: '#e6edf8', sunLight: '#e8efff', hemiSky: '#eef3ff', sunMul: 0.85 },
  },
};

// ---------- 共享 uniform ----------
const col = () => ({ value: new THREE.Color() });
const num = (v = 0) => ({ value: v });
const foliage = () => ({ uBase: col(), uMid: col(), uTip: col(), uGrow: num(1), uDensity: num(1), uDroop: num(0) });

export const SU = {
  rice: foliage(), meadow: foliage(), reeds: foliage(),
  canopy: [new THREE.Color(), new THREE.Color(), new THREE.Color()],
  poplar: new THREE.Color(),
  leaf: num(1), poplarLeaf: num(1),          // 树冠大小（0 = 落光）
  grassTint: col(), tufts: new THREE.Color(),
  tuftGrow: num(1), tuftDensity: num(1), duckweed: new THREE.Color('#6f9e6a'), greenShift: num(1),
  snow: num(0), snowLine: num(400), ice: num(0),
  particleA: col(), particleB: col(),
  particleSize: num(1), particleFall: num(0), particleFallBoost: num(1), particleFallOffset: num(0), particleShape: num(0), particleDensity: num(1),
};

// 其他数值（给 JS 逻辑用，例如蝴蝶数量、萤火虫权重、天空色调）
export const SEASON = {
  current: 'summer',
  firefly: 1, flowers: 0.7, butterflies: 1, dragonflies: 1, egrets: 1,
  tint: { zenith: new THREE.Color(1, 1, 1), horizon: new THREE.Color(1, 1, 1), fog: new THREE.Color(1, 1, 1), sunLight: new THREE.Color(1, 1, 1), hemiSky: new THREE.Color(1, 1, 1), sunMul: 1 },
  from: null, to: null, k: 1,
};

const ca = new THREE.Color(), cb = new THREE.Color();
const lc = (out, a, b, t) => out.copy(ca.set(a)).lerp(cb.set(b), t);
const ln = (a, b, t) => a + (b - a) * t;

function mix(a, b, t) {
  for (const kind of ['rice', 'meadow', 'reeds']) {
    const u = SU[kind], A = a[kind], B = b[kind];
    lc(u.uBase.value, A.base, B.base, t);
    lc(u.uMid.value, A.mid, B.mid, t);
    lc(u.uTip.value, A.tip, B.tip, t);
    u.uGrow.value = ln(A.grow, B.grow, t);
    u.uDensity.value = ln(A.density, B.density, t);
    u.uDroop.value = ln(A.droop, B.droop, t);
  }
  SU.canopy.forEach((c, i) => lc(c, a.canopy[i], b.canopy[i], t));
  lc(SU.poplar, a.poplar, b.poplar, t);
  SU.leaf.value = ln(a.leaf, b.leaf, t);
  SU.poplarLeaf.value = ln(a.poplarLeaf, b.poplarLeaf, t);
  lc(SU.grassTint.value, a.grassTint, b.grassTint, t);
  lc(SU.tufts, a.tufts, b.tufts, t);
  SU.tuftGrow.value = ln(a.tuftGrow, b.tuftGrow, t);
  SU.tuftDensity.value = ln(a.tuftDensity, b.tuftDensity, t);
  lc(SU.duckweed, a.duckweed, b.duckweed, t);
  SU.greenShift.value = ln(a.greenShift, b.greenShift, t);
  SU.snow.value = ln(a.snow, b.snow, t);
  SU.snowLine.value = ln(a.snowLine, b.snowLine, t);
  SU.ice.value = ln(a.ice, b.ice, t);
  // 粒子换种类时先淡出再淡入，避免花瓣“变成”雪花的怪异过程
  const pa = t < 0.5 ? a.particle : b.particle;
  const fade = Math.abs(t - 0.5) * 2;
  lc(SU.particleA.value, pa.a, pa.a, 0);
  lc(SU.particleB.value, pa.b, pa.b, 0);
  SU.particleSize.value = pa.size;
  SU.particleFall.value = pa.fall;
  SU.particleShape.value = pa.shape;
  SU.particleDensity.value = pa.density * (a === b ? 1 : fade);
  for (const k of ['firefly', 'flowers', 'butterflies', 'dragonflies', 'egrets']) SEASON[k] = ln(a[k], b[k], t);
  for (const k of ['zenith', 'horizon', 'fog', 'sunLight', 'hemiSky']) lc(SEASON.tint[k], a.tint[k], b.tint[k], t);
  SEASON.tint.sunMul = ln(a.tint.sunMul, b.tint.sunMul, t);
}

export function setSeason(key) {
  if (!PRESETS[key] || key === SEASON.current) return;
  // 从“当前插值结果”继续过渡：用一个快照作为起点
  SEASON.from = SEASON.to && SEASON.k < 1 ? snapshot() : PRESETS[SEASON.current];
  SEASON.to = PRESETS[key];
  SEASON.current = key;
  SEASON.k = 0;
}

// 过渡中途再次切换时，把当前状态记成一套临时预设
function snapshot() {
  const hex = (c) => '#' + c.getHexString();
  const f = (u) => ({ base: hex(u.uBase.value), mid: hex(u.uMid.value), tip: hex(u.uTip.value), grow: u.uGrow.value, density: u.uDensity.value, droop: u.uDroop.value });
  const src = SEASON.k < 0.5 ? SEASON.from : SEASON.to;
  return {
    ...src,
    rice: f(SU.rice), meadow: f(SU.meadow), reeds: f(SU.reeds),
    canopy: SU.canopy.map(hex), poplar: hex(SU.poplar), leaf: SU.leaf.value, poplarLeaf: SU.poplarLeaf.value,
    grassTint: hex(SU.grassTint.value), tufts: hex(SU.tufts),
    tuftGrow: SU.tuftGrow.value, tuftDensity: SU.tuftDensity.value, duckweed: hex(SU.duckweed), greenShift: SU.greenShift.value,
    snow: SU.snow.value, snowLine: SU.snowLine.value, ice: SU.ice.value,
    firefly: SEASON.firefly, flowers: SEASON.flowers, butterflies: SEASON.butterflies, dragonflies: SEASON.dragonflies, egrets: SEASON.egrets,
    tint: { ...Object.fromEntries(['zenith', 'horizon', 'fog', 'sunLight', 'hemiSky'].map((k) => [k, hex(SEASON.tint[k])])), sunMul: SEASON.tint.sunMul },
  };
}

// 每帧调用：推进过渡、累计粒子下落距离
export function stepSeason(dt) {
  SU.particleFallOffset.value += dt * SU.particleFall.value * SU.particleFallBoost.value;
  if (SEASON.k >= 1) return;
  SEASON.k = Math.min(1, SEASON.k + dt / 3);
  const t = SEASON.k * SEASON.k * (3 - 2 * SEASON.k); // 缓入缓出
  mix(SEASON.from, SEASON.to, t);
}

// 初始季节：支持网址 ?season=winter
const initial = PARAMS.season;
SEASON.current = PRESETS[initial] ? initial : 'summer';
mix(PRESETS[SEASON.current], PRESETS[SEASON.current], 1);
