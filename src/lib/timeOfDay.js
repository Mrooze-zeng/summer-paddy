import * as THREE from 'three';
import { PALETTE, TOD, sunDir } from './palette.js';
import { SEASON, stepSeason } from './seasons.js';

// 两个时间段的完整参数。颜色可以写成 [颜色, 亮度倍数]，亮度 > 1 的部分会被辉光放大。
const PRESETS = {
  afternoon: {
    sunDir: [-0.58, 0.3, -0.76],
    zenith: '#3f8de0', skyMid: '#a8d0f0', horizon: '#ffcf9c', sun: '#fff0cc',
    skyGlow: ['#ffb366', 0.18], belt: ['#000000', 0],
    fog: '#f1c99a',
    sunLight: '#ffcf8f', hemiSky: '#c6dcf2', hemiGround: '#6f7a3a',
    cloudLit: '#fffaf0', cloudShade: '#b9bdd8', cloudWarm: '#f2c3a2', cloudRim: '#ffe2b0',
    streakNear: '#fff4e4', streakFar: '#fff4e4',
    foliageTint: '#ffffff', foliageSun: '#ffd79a', foliageGlow: ['#ffc96b', 1.15], waterMud: '#3b4a22',
    particle: ['#ffdb99', 1],
    sunIntensity: 2.9, hemiIntensity: 1.05,
    streakCover: 0.0, streakAlpha: 0.0,
    cloudShadow: 0.34, bloom: 0.75, fogNear: 45, fogFar: 560,
  },
  dusk: {
    // 太阳贴近远山，光线几乎水平
    sunDir: [-0.6, 0.075, -0.8],
    zenith: '#2b2f6e', skyMid: '#c2619a', horizon: '#ff7a35', sun: ['#ffb060', 2.2],
    skyGlow: ['#ff5a1f', 0.85], belt: ['#e889b0', 0.55],
    fog: '#c97a6a',
    sunLight: '#ff8a3d', hemiSky: '#7b67b0', hemiGround: '#4a3324',
    // 火烧云：朝阳面橙金、底部被低空阳光照成通红，背光面偏紫
    cloudLit: ['#ffab5c', 1.25], cloudShade: '#7a4f86', cloudWarm: ['#ff4f2e', 1.6], cloudRim: ['#ffd08a', 1.6],
    streakNear: ['#ff9a3c', 2.0], streakFar: ['#d85a9a', 1.1],
    foliageTint: '#7f7892', foliageSun: '#b8562e', foliageGlow: ['#ff5a1a', 1.0], waterMud: '#2a2232',
    particle: ['#d9ff6a', 2.4],  // 萤火虫
    sunIntensity: 2.2, hemiIntensity: 0.75,
    streakCover: 1.0, streakAlpha: 0.9,
    cloudShadow: 0.08, bloom: 1.1, fogNear: 30, fogFar: 520,
  },
};

const tmpA = new THREE.Color(), tmpB = new THREE.Color();
const toColor = (target, v) => (Array.isArray(v) ? target.set(v[0]).multiplyScalar(v[1]) : target.set(v));
const lerp = (a, b, t) => a + (b - a) * t;
const vA = new THREE.Vector3(), vB = new THREE.Vector3();

// 把两个预设按 t（0 = 午后，1 = 黄昏）混合后写进共享的 PALETTE / TOD / sunDir
export function applyTimeOfDay(t) {
  const a = PRESETS.afternoon, b = PRESETS.dusk;
  for (const key of Object.keys(PALETTE)) {
    toColor(tmpA, a[key]); toColor(tmpB, b[key]);
    PALETTE[key].copy(tmpA).lerp(tmpB, t);
  }
  // 太阳方向沿弧线下落，而不是直线插值
  vA.fromArray(a.sunDir).normalize(); vB.fromArray(b.sunDir).normalize();
  sunDir.copy(vA).lerp(vB, t).normalize();
  TOD.sunIntensity = lerp(a.sunIntensity, b.sunIntensity, t);
  TOD.hemiIntensity = lerp(a.hemiIntensity, b.hemiIntensity, t);
  TOD.streakCover = lerp(a.streakCover, b.streakCover, t);
  TOD.streakAlpha = lerp(a.streakAlpha, b.streakAlpha, t);
  TOD.cloudShadow.value = lerp(a.cloudShadow, b.cloudShadow, t);
  TOD.glowMix.value = t;
  TOD.bloom = lerp(a.bloom, b.bloom, t);
  TOD.fogNear = lerp(a.fogNear, b.fogNear, t);
  TOD.fogFar = lerp(a.fogFar, b.fogFar, t);
  TOD.value = t;
  // 季节色调叠加在时间段之上（例如冬天的光更冷、天更淡）
  const st = SEASON.tint;
  PALETTE.zenith.multiply(st.zenith);
  PALETTE.skyMid.multiply(st.zenith);
  PALETTE.horizon.multiply(st.horizon);
  PALETTE.fog.multiply(st.fog);
  PALETTE.sunLight.multiply(st.sunLight);
  PALETTE.hemiSky.multiply(st.hemiSky);
  TOD.sunIntensity *= st.sunMul;
}

// 每帧推进时间段（约 5 秒）和季节（约 3 秒）的过渡
export function stepTimeOfDay(dt) {
  stepSeason(dt);
  const d = TOD.target - TOD.value;
  const step = Math.sign(d) * Math.min(Math.abs(d), dt / 5);
  // 每帧都重新计算（季节过渡也会改变配色），开销只是几十次颜色插值
  applyTimeOfDay(THREE.MathUtils.clamp(TOD.value + step, 0, 1));
  return Math.abs(d) > 1e-4;
}

// 初始状态：支持网址 ?time=dusk
TOD.target = new URLSearchParams(location.search).get('time') === 'dusk' ? 1 : 0;
applyTimeOfDay(TOD.target);
