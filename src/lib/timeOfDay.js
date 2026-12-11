import * as THREE from 'three';
import { PALETTE, TOD, sunDir, realSunDir, moonDir } from './palette.js';
import { SEASON, stepSeason } from './seasons.js';
import { WEATHER, stepWeather, greyOut } from './weather.js';
import { PARAMS } from './params.js';
import { SY } from './style.js';

// 24 小时系统：一天中的若干关键帧，按当前时刻在相邻两帧之间插值。
// 颜色可以写成 [颜色, 亮度倍数]，亮度 > 1 的部分会被辉光放大。
// 最后再叠加季节色调和天气（阴天变灰、雨天变暗、闪电照亮）。

const NIGHT = {
  zenith: '#0b1030', skyMid: '#1c2858', horizon: '#2c3a6a', sun: ['#b8c8ff', 0.5],
  skyGlow: ['#000000', 0], belt: ['#000000', 0],
  fog: '#1c2850',
  sunLight: '#9ab4ec', hemiSky: '#3a4e8e', hemiGround: '#18202e',     // sunLight 此时是月光
  cloudLit: '#46527c', cloudShade: '#1c2240', cloudWarm: '#262c4c', cloudRim: ['#a8bcf0', 0.9],
  streakNear: '#36426c', streakFar: '#283256',
  foliageTint: '#5a6eb0', foliageSun: '#22345c', foliageGlow: ['#000000', 0], waterMud: '#0e1630',
  sunIntensity: 1.15, hemiIntensity: 0.85,
  streakCover: 0.1, streakAlpha: 0.25,
  cloudShadow: 0, bloom: 1.15, fogNear: 25, fogFar: 380,
  glowMix: 0, night: 1, firefly: 1,
};

const BLUE_HOUR = {
  zenith: '#1e2a66', skyMid: '#5a5896', horizon: '#c28aa0', sun: ['#ffc8a0', 0.8],
  skyGlow: ['#ff9a7a', 0.25], belt: ['#000000', 0],
  fog: '#55557e',
  sunLight: '#a8a2d4', hemiSky: '#6a70b0', hemiGround: '#2a2630',
  cloudLit: '#9a88b8', cloudShade: '#3e3e6a', cloudWarm: ['#e08a8a', 0.9], cloudRim: ['#ffc0b0', 0.8],
  streakNear: ['#e0a0b0', 1.1], streakFar: '#6a6aa0',
  foliageTint: '#76789e', foliageSun: '#5a4a6a', foliageGlow: ['#000000', 0], waterMud: '#1c1c30',
  sunIntensity: 0.55, hemiIntensity: 0.8,
  streakCover: 0.5, streakAlpha: 0.6,
  cloudShadow: 0, bloom: 1.05, fogNear: 28, fogFar: 420,
  glowMix: 0.4, night: 0.55, firefly: 0.7,
};

const SUNRISE = {
  zenith: '#4a6ab8', skyMid: '#e0a0b8', horizon: '#ffa866', sun: ['#ffd090', 2.0],
  skyGlow: ['#ff8a4a', 0.6], belt: ['#b8a0d8', 0.4],
  fog: '#d8a8a0',
  sunLight: '#ffb070', hemiSky: '#9aa0d0', hemiGround: '#4a4030',
  cloudLit: ['#ffc89a', 1.2], cloudShade: '#8a7aa8', cloudWarm: ['#ff8a6a', 1.3], cloudRim: ['#ffe0b0', 1.4],
  streakNear: ['#ffb07a', 1.6], streakFar: '#c890c0',
  foliageTint: '#d6bca8', foliageSun: '#e08a5a', foliageGlow: ['#ff8a3a', 0.9], waterMud: '#2a2a3a',
  sunIntensity: 2.0, hemiIntensity: 0.8,
  streakCover: 0.6, streakAlpha: 0.7,
  cloudShadow: 0.1, bloom: 1.0, fogNear: 35, fogFar: 480,
  glowMix: 1, night: 0, firefly: 0,
};

const MORNING = {
  zenith: '#2f92db', skyMid: '#82cdf6', horizon: '#d6f2fe', sun: '#fff6e4',
  skyGlow: ['#ffe5c4', 0.14], belt: ['#000000', 0],
  fog: '#c9e8f6',
  sunLight: '#ffefd0', hemiSky: '#98d6f8', hemiGround: '#435e54',
  cloudLit: '#fffdf8', cloudShade: '#9ec4e4', cloudWarm: '#ffe5c4', cloudRim: '#fff4de',
  streakNear: '#fff8ee', streakFar: '#f4f6ff',
  foliageTint: '#ffffff', foliageSun: '#ffe8b8', foliageGlow: ['#ffe0a4', 0.75], waterMud: '#325d7d',
  sunIntensity: 2.9, hemiIntensity: 0.82,
  streakCover: 0, streakAlpha: 0,
  cloudShadow: 0.34, bloom: 0.0, fogNear: 55, fogFar: 580,
  glowMix: 0, night: 0, firefly: 0,
};

const NOON = {
  zenith: '#248fd5', skyMid: '#7bcbf8', horizon: '#d2f2fe', sun: '#ffffff',
  skyGlow: ['#fff4e4', 0.08], belt: ['#000000', 0],
  fog: '#c4e6f5',
  sunLight: '#fff8ec', hemiSky: '#a6dcfa', hemiGround: '#456158',
  cloudLit: '#ffffff', cloudShade: '#a4c8e6', cloudWarm: '#f6ead8', cloudRim: '#ffffff',
  streakNear: '#ffffff', streakFar: '#ffffff',
  foliageTint: '#ffffff', foliageSun: '#fff2cc', foliageGlow: ['#fff0b8', 0.55], waterMud: '#305c7e',
  sunIntensity: 3.2, hemiIntensity: 0.85,
  streakCover: 0, streakAlpha: 0,
  cloudShadow: 0.36, bloom: 0.0, fogNear: 65, fogFar: 640,
  glowMix: 0, night: 0, firefly: 0,
};

const AFTERNOON = {
  zenith: '#248fd5', skyMid: '#6fc5f4', horizon: '#caf0fe', sun: '#fff5dd',
  skyGlow: ['#ffe5c4', 0.16], belt: ['#000000', 0],
  fog: '#c4e4f2',
  sunLight: '#ffecd0', hemiSky: '#92d2f6', hemiGround: '#3e5750',
  cloudLit: '#fffdf7', cloudShade: '#9cc0df', cloudWarm: '#ffe5c4', cloudRim: '#fff0d0',
  streakNear: '#fff6e8', streakFar: '#fff6e8',
  foliageTint: '#ffffff', foliageSun: '#ffe4ad', foliageGlow: ['#ffd88a', 0.85], waterMud: '#315d7f',
  sunIntensity: 3.15, hemiIntensity: 0.80,
  streakCover: 0.0, streakAlpha: 0.0,
  cloudShadow: 0.34, bloom: 0.0, fogNear: 50, fogFar: 540,
  glowMix: 0, night: 0, firefly: 0,
};

const DUSK = {
  zenith: '#2b2f6e', skyMid: '#c2619a', horizon: '#ff7a35', sun: ['#ffb060', 2.2],
  skyGlow: ['#ff5a1f', 0.85], belt: ['#e889b0', 0.55],
  fog: '#c97a6a',
  sunLight: '#ff8a3d', hemiSky: '#7b67b0', hemiGround: '#4a3324',
  // 火烧云：朝阳面橙金、底部被低空阳光照成通红，背光面偏紫
  cloudLit: ['#ffab5c', 1.25], cloudShade: '#7a4f86', cloudWarm: ['#ff4f2e', 1.6], cloudRim: ['#ffd08a', 1.6],
  streakNear: ['#ff9a3c', 2.0], streakFar: ['#d85a9a', 1.1],
  foliageTint: '#7f7892', foliageSun: '#b8562e', foliageGlow: ['#ff5a1a', 1.0], waterMud: '#2a2232',
  sunIntensity: 2.2, hemiIntensity: 0.75,
  streakCover: 1.0, streakAlpha: 0.9,
  cloudShadow: 0.08, bloom: 1.1, fogNear: 30, fogFar: 520,
  glowMix: 1, night: 0, firefly: 0.6,
};

// 关键帧（时刻 → 预设），首尾都是深夜，保证 24 点和 0 点无缝衔接
const KEYS = [
  [0, NIGHT], [4.6, NIGHT], [5.4, BLUE_HOUR], [6.3, SUNRISE], [8.5, MORNING],
  [12.5, NOON], [16, AFTERNOON], [18.4, DUSK], [19.3, BLUE_HOUR], [20.4, NIGHT], [24, NIGHT],
];

// 太阳：6:00 升起，18:45 左右落下，在稻田后方升起、向远山方向落下
const SUNRISE_H = 6.0, SUNSET_H = 18.75, MAX_ELEV = 0.78;
const SET_AZ = Math.atan2(-0.6, -0.8);
function sunAt(h, out) {
  const t = (h - SUNRISE_H) / (SUNSET_H - SUNRISE_H);
  const elev = Math.sin(Math.PI * t) * MAX_ELEV;          // 夜里为负（在地平线以下）
  const az = SET_AZ + (1 - t) * Math.PI * 0.85;
  return out.set(Math.sin(az) * Math.cos(elev), Math.sin(elev), Math.cos(az) * Math.cos(elev));
}
// 月亮：大致在太阳对面，夜里一直挂在天上
function moonAt(sun, out) {
  return out.set(-sun.x * 0.8 + 0.2, Math.max(0.2, -sun.y * 0.5 + 0.1), -sun.z * 0.8 - 0.15).normalize();
}

const tmpA = new THREE.Color(), tmpB = new THREE.Color(), flashColor = new THREE.Color('#c8d4ff');
const toColor = (target, v) => (Array.isArray(v) ? target.set(v[0]).multiplyScalar(v[1]) : target.set(v));
const lerp = (a, b, t) => a + (b - a) * t;
const NUM_KEYS = ['sunIntensity', 'hemiIntensity', 'streakCover', 'streakAlpha', 'bloom', 'fogNear', 'fogFar', 'night', 'firefly'];

export function applyTimeOfDay(hour) {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1][0] <= h) i++;
  const [h0, a] = KEYS[i], [h1, b] = KEYS[i + 1];
  const raw = (h - h0) / (h1 - h0);
  const t = raw * raw * (3 - 2 * raw);   // 关键帧之间缓入缓出

  for (const key of Object.keys(PALETTE)) {
    toColor(tmpA, a[key]); toColor(tmpB, b[key]);
    PALETTE[key].copy(tmpA).lerp(tmpB, t);
  }
  for (const k of NUM_KEYS) TOD[k] = lerp(a[k], b[k], t);
  TOD.cloudShadow.value = lerp(a.cloudShadow, b.cloudShadow, t);
  TOD.glowMix.value = lerp(a.glowMix, b.glowMix, t);
  TOD.hour = h;

  // 太阳、月亮和主光方向：太阳落山后主光换成月光
  sunAt(h, realSunDir);
  moonAt(realSunDir, moonDir);
  TOD.day = THREE.MathUtils.smoothstep(realSunDir.y, -0.08, 0.06);
  sunDir.copy(moonDir).lerp(realSunDir.y > -0.08 ? realSunDir : moonDir, TOD.day).normalize();
  if (sunDir.y < 0.05) { sunDir.y = 0.05; sunDir.normalize(); }   // 主光永远不从地下照上来

  // ---------- 季节色调（例如冬天的光更冷、天更淡）----------
  const afDay = SY.a.value * (1 - TOD.night) * (1 - TOD.glowMix.value * 0.75);
  if (afDay > 0.001) {
    PALETTE.zenith.lerp(tmpA.set('#248fd5'), afDay);
    PALETTE.skyMid.lerp(tmpA.set('#84c8f0'), afDay);
    PALETTE.horizon.lerp(tmpA.set('#caf0fe'), afDay);
    PALETTE.skyGlow.lerp(tmpA.set('#ffe5c4').multiplyScalar(0.05), afDay);
    PALETTE.fog.lerp(tmpA.set('#cce8f8'), afDay);
    PALETTE.sunLight.lerp(tmpA.set('#fff5dc'), afDay);
    PALETTE.hemiSky.lerp(tmpA.set('#86c0eb'), afDay);
    PALETTE.hemiGround.lerp(tmpA.set('#446b64'), afDay);
    PALETTE.cloudLit.lerp(tmpA.set('#ffe3be'), afDay);
    PALETTE.cloudShade.lerp(tmpA.set('#b4c9e4'), afDay);
    PALETTE.cloudWarm.lerp(tmpA.set('#ffd6ac'), afDay);
    PALETTE.cloudRim.lerp(tmpA.set('#fff2dc').multiplyScalar(0.85), afDay);
    PALETTE.foliageTint.lerp(tmpA.set('#ebf8f2'), afDay);
    PALETTE.foliageSun.lerp(tmpA.set('#fff0c4'), afDay);
    PALETTE.foliageGlow.lerp(tmpA.set('#f4eead').multiplyScalar(0.45), afDay);
    PALETTE.waterMud.lerp(tmpA.set('#567da6'), afDay);
    TOD.cloudShadow.value = Math.max(TOD.cloudShadow.value, 0.42 * afDay);
  }

  const st = SEASON.tint;
  PALETTE.zenith.multiply(st.zenith);
  PALETTE.skyMid.multiply(st.zenith);
  PALETTE.horizon.multiply(st.horizon);
  PALETTE.fog.multiply(st.fog);
  PALETTE.sunLight.multiply(st.sunLight);
  PALETTE.hemiSky.multiply(st.hemiSky);
  TOD.sunIntensity *= st.sunMul;

  // ---------- 天气：阴天变灰、雨天变暗、雾天变近 ----------
  const w = WEATHER.p;
  const oc = w.overcast;
  for (const k of ['zenith', 'skyMid', 'horizon']) greyOut(PALETTE[k], oc * 0.85, oc * 0.15 + w.cloudDark * 0.38);
  greyOut(PALETTE.fog, w.fogMix * 0.8, w.cloudDark * 0.3);
  if (w.fogMix > 0.5) PALETTE.fog.lerp(tmpA.setRGB(0.82, 0.84, 0.86).multiplyScalar(0.3 + 0.7 * (1 - TOD.night)), (w.fogMix - 0.5) * 1.4);
  for (const k of ['cloudLit', 'cloudShade', 'cloudWarm']) greyOut(PALETTE[k], oc * 0.8, w.cloudDark * 0.55);
  greyOut(PALETTE.cloudRim, oc, w.cloudDark * 0.8);
  for (const k of ['streakNear', 'streakFar']) greyOut(PALETTE[k], oc, w.cloudDark * 0.5);
  PALETTE.sun.multiplyScalar(1 - oc * 0.95);
  PALETTE.skyGlow.multiplyScalar(1 - oc * 0.85);
  PALETTE.belt.multiplyScalar(1 - oc);
  PALETTE.foliageGlow.multiplyScalar(1 - oc);
  PALETTE.foliageSun.multiplyScalar(1 - oc * 0.7);
  greyOut(PALETTE.sunLight, oc * 0.7, 0);
  greyOut(PALETTE.hemiSky, oc * 0.6, 0);
  // 阴天 / 雨天：植被（不受灯光影响的自定义着色器）一起变暗、变灰；淋湿的叶子颜色更深
  greyOut(PALETTE.foliageTint, oc * 0.5, oc * 0.22 + w.cloudDark * 0.28);
  PALETTE.foliageTint.multiplyScalar(1 - WEATHER.wet * 0.15);
  PALETTE.waterMud.multiplyScalar(1 - WEATHER.wet * 0.2);
  TOD.sunIntensity *= w.sun;
  TOD.hemiIntensity *= w.hemi;
  TOD.fogNear *= w.fogScale;
  TOD.fogFar *= Math.max(w.fogScale, 0.12);
  TOD.cloudShadow.value = Math.min(0.6, TOD.cloudShadow.value * w.cs);
  TOD.streakCover = Math.max(TOD.streakCover, w.streak);
  TOD.streakAlpha = Math.max(TOD.streakAlpha, w.streak * 0.95);
  TOD.glowMix.value *= 1 - oc;

  // ---------- 闪电：一瞬间把天空、云、田野照成冷白色 ----------
  const f = WEATHER.flash;
  if (f > 0) {
    for (const k of ['zenith', 'skyMid', 'horizon', 'fog', 'cloudLit', 'cloudShade', 'cloudWarm', 'streakNear', 'streakFar']) {
      PALETTE[k].lerp(tmpA.copy(flashColor).multiplyScalar(k.startsWith('cloud') || k.startsWith('streak') ? 1.6 : 0.9), f * 0.7);
    }
    PALETTE.hemiSky.lerp(flashColor, f);
    TOD.hemiIntensity += f * 2.2;
  }
}

// 每帧推进：时间流动、季节过渡、天气过渡
export function stepTimeOfDay(dt) {
  stepSeason(dt);
  stepWeather(dt);
  if (TOD.speed > 0) TOD.hour = (TOD.hour + (dt * TOD.speed) / 60) % 24;   // speed = 每真实秒走多少游戏分钟
  applyTimeOfDay(TOD.hour);
}

export function setHour(h) { TOD.hour = ((h % 24) + 24) % 24; applyTimeOfDay(TOD.hour); }

// 初始时刻：支持网址 ?time=18.5，以及 dawn / morning / noon / afternoon / dusk / night 这些别名
const ALIASES = { dawn: 6.2, sunrise: 6.2, morning: 8.5, noon: 12.5, afternoon: 16, dusk: 18.4, sunset: 18.4, night: 22, midnight: 0 };
const qt = PARAMS.time;
TOD.hour = qt == null ? 16 : ALIASES[qt] ?? (Number.isFinite(parseFloat(qt)) ? parseFloat(qt) : 16);
if (PARAMS.speed != null) TOD.speed = PARAMS.speed;
applyTimeOfDay(TOD.hour);
