import * as THREE from 'three';
import { SEASON } from './seasons.js';
import { TOD } from './palette.js';
import { PARAMS } from './params.js';

// 天气系统：晴 / 多云 / 雨 / 雷雨 / 雾。切换时约 4 秒平滑过渡；地面湿度跟着雨慢慢变化（雨停后慢慢变干）。
// 天气参数会叠加在 24 小时 × 季节的配色之上（见 lib/timeOfDay.js）。

export const WEATHER_LIST = [
  { key: 'clear', icon: '☀️', label: '晴' },
  { key: 'cloudy', icon: '⛅', label: '多云' },
  { key: 'rain', icon: '🌧️', label: '雨', winterLabel: '雪', winterIcon: '🌨️' },
  { key: 'storm', icon: '⛈️', label: '雷雨', winterLabel: '暴雪', winterIcon: '❄️' },
  { key: 'fog', icon: '🌫️', label: '雾' },
];

// overcast：天空和云变灰的程度；cloudDark：云层变暗；sun / hemi：直射光、天光的倍数；
// fogMix：雾色混向灰白；fogScale：雾的距离倍数（越小越浓）；rain：降水强度；wind：风力倍数；
// lightning：是否打雷；streak：云层覆盖；cs：云影倍数；stars：星星可见度
// 云：cloudCount 积云数量（0..1，按随机顺序逐朵显现）；cloudScale 积云大小；cloudFlat 竖向压扁（雨天云层更扁平）；
// cloudLower 积云下降的高度（米）；tower 远处积雨云塔（雷雨）；deck 整片云层覆盖度；deckH 云层高度
const PRESETS = {
  clear:  { overcast: 0,    cloudDark: 0,    sun: 1,    hemi: 1,    fogMix: 0,    fogScale: 1,    rain: 0,    wind: 1,    lightning: 0, streak: 0,   cs: 1,   stars: 1,
            cloudCount: 0.58, cloudScale: 1.02, cloudFlat: 0.92, cloudLower: -26, tower: 0, deck: 0,    deckH: 150 },
  cloudy: { overcast: 0.45, cloudDark: 0.25, sun: 0.55, hemi: 1.05, fogMix: 0.2,  fogScale: 0.85, rain: 0,    wind: 1.35, lightning: 0, streak: 0.7, cs: 1.6, stars: 0.3,
            cloudCount: 1,    cloudScale: 1.3,  cloudFlat: 0.9,  cloudLower: -22, tower: 0, deck: 0.55, deckH: 135 },
  rain:   { overcast: 0.85, cloudDark: 0.55, sun: 0.25, hemi: 0.95, fogMix: 0.55, fogScale: 0.45, rain: 0.75, wind: 1.7,  lightning: 0, streak: 1,   cs: 0.3, stars: 0,
            cloudCount: 1,    cloudScale: 1.5,  cloudFlat: 0.55, cloudLower: -45, tower: 0, deck: 0.85, deckH: 105 },
  storm:  { overcast: 1,    cloudDark: 0.8,  sun: 0.12, hemi: 0.8,  fogMix: 0.6,  fogScale: 0.38, rain: 1,    wind: 2.6,  lightning: 1, streak: 1,   cs: 0.2, stars: 0,
            cloudCount: 1,    cloudScale: 1.6,  cloudFlat: 0.75, cloudLower: -40, tower: 1, deck: 1,    deckH: 95 },
  fog:    { overcast: 0.5,  cloudDark: 0.1,  sun: 0.45, hemi: 1.1,  fogMix: 0.9,  fogScale: 0.13, rain: 0,    wind: 0.4,  lightning: 0, streak: 0.4, cs: 0.2, stars: 0,
            cloudCount: 0.3,  cloudScale: 1.1,  cloudFlat: 0.6,  cloudLower: -60, tower: 0, deck: 0.6,  deckH: 70 },
};

const PRESET_KEYS = Object.keys(PRESETS.clear);

export const WEATHER = {
  current: 'clear',
  auto: false,
  p: { ...PRESETS.clear },     // 当前插值结果
  from: PRESETS.clear, to: PRESETS.clear, k: 1,
  wet: 0,                      // 地面湿度（跟随降水，变化更慢）
  flash: 0,                    // 闪电亮度（0..1，快速衰减）
  secondFlash: 0,              // 连闪倒计时（秒，<=0 表示无）
  bolt: { seed: 0, az: 0, visible: 0 },   // 闪电形状和方位
  onThunder: null,             // 打雷回调（环境音用）
  nextStrike: 4,
  autoTimer: 0,
};

// 共享 uniform：风力、降水、湿度（植被、水面、地形着色器直接引用）
export const WU = {
  wind: { value: 1 },
  rain: { value: 0 },
  wet: { value: 0 },
};

export function setAutoWeather(on) {
  WEATHER.auto = on;
  WEATHER.autoTimer = on ? 1.5 + Math.random() * 2 : 0;
}

export function setWeather(key) {
  if (!PRESETS[key] || key === WEATHER.current) return;
  WEATHER.from = { ...WEATHER.p };
  WEATHER.to = PRESETS[key];
  WEATHER.current = key;
  WEATHER.k = 0;
}

// 自动天气：按季节的概率每隔几个游戏小时换一次
const AUTO_ODDS = {
  spring: { clear: 3, cloudy: 3, rain: 3, storm: 0.5, fog: 1.5 },
  summer: { clear: 5, cloudy: 2, rain: 1.5, storm: 1.5, fog: 0.3 },
  autumn: { clear: 4, cloudy: 3, rain: 1.5, storm: 0.3, fog: 2 },
  winter: { clear: 3, cloudy: 3, rain: 2.5, storm: 0.7, fog: 1.5 },
};
export function pickAutoWeather(season) {
  const odds = AUTO_ODDS[season] || AUTO_ODDS.summer;
  const total = Object.values(odds).reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (const [k, w] of Object.entries(odds)) { if ((r -= w) <= 0) return k; }
  return 'clear';
}

// 每帧推进：天气过渡、湿度、闪电
export function stepWeather(dt) {
  // 自动天气：每过 1.5～4.5 个游戏小时，按季节概率换一次（时间暂停时也会慢慢变）
  if (WEATHER.auto) {
    WEATHER.autoTimer -= (dt * Math.max(TOD.speed, 1)) / 60;
    if (WEATHER.autoTimer <= 0) {
      WEATHER.autoTimer = 1.5 + Math.random() * 3;
      setWeather(pickAutoWeather(SEASON.current));
    }
  }
  if (WEATHER.k < 1) {
    WEATHER.k = Math.min(1, WEATHER.k + dt / 4);
    const t = WEATHER.k * WEATHER.k * (3 - 2 * WEATHER.k);
    for (let i = 0; i < PRESET_KEYS.length; i++) {
      const key = PRESET_KEYS[i];
      WEATHER.p[key] = WEATHER.from[key] + (WEATHER.to[key] - WEATHER.from[key]) * t;
    }
  }
  const p = WEATHER.p;
  // 下雨时 20 秒左右湿透，雨停后 60 秒左右变干
  const wetTarget = Math.min(1, p.rain * 1.3);
  WEATHER.wet += (wetTarget - WEATHER.wet) * (1 - Math.exp(-dt / (wetTarget > WEATHER.wet ? 20 : 60)));
  WU.wind.value = p.wind;
  WU.rain.value = p.rain;
  WU.wet.value = WEATHER.wet;

  // 闪电：随机间隔，常常是连闪两下；雷声按距离延迟（冬天暴雪无闪电与雷声）
  WEATHER.flash = Math.max(0, WEATHER.flash - dt * 5);
  WEATHER.bolt.visible = Math.max(0, WEATHER.bolt.visible - dt * 4);
  if (WEATHER.secondFlash > 0) {
    WEATHER.secondFlash -= dt;
    if (WEATHER.secondFlash <= 0) {
      WEATHER.secondFlash = 0;
      if (p.lightning > 0.5 && SEASON.current !== 'winter') {
        WEATHER.flash = 0.8;
        WEATHER.bolt.visible = 0.9;
      }
    }
  }
  if (p.lightning > 0.5 && SEASON.current !== 'winter') {
    WEATHER.nextStrike -= dt;
    if (WEATHER.nextStrike <= 0) {
      WEATHER.nextStrike = 5 + Math.random() * 12;
      WEATHER.flash = 1;
      WEATHER.bolt.seed = Math.random() * 1000;
      WEATHER.bolt.az = Math.random() * Math.PI * 2;
      WEATHER.bolt.visible = 1;
      WEATHER.secondFlash = Math.random() < 0.6 ? 0.12 + Math.random() * 0.12 : 0;
      const delay = 0.6 + Math.random() * 2.8;
      WEATHER.onThunder?.(delay, 1.4 - delay * 0.25);
    }
  } else {
    WEATHER.secondFlash = 0;
  }
}

// 初始天气：支持网址 ?weather=rain
const initial = PARAMS.weather;
if (initial === 'auto') setAutoWeather(true);
else if (PRESETS[initial]) {
  WEATHER.current = initial;
  WEATHER.p = { ...PRESETS[initial] };
  WEATHER.from = WEATHER.to = PRESETS[initial];
  WEATHER.wet = Math.min(1, PRESETS[initial].rain * 1.3);
}

// 一个工具：把颜色变成同亮度、略偏冷的灰色（阴天、雨天用）
const tmp = new THREE.Color();
export function greyOut(color, amount, darken = 0) {
  if (amount <= 0 && darken <= 0) return color;
  const l = color.r * 0.3 + color.g * 0.55 + color.b * 0.15;
  tmp.setRGB(l * 0.95, l * 0.98, l * 1.06);
  color.lerp(tmp, amount);
  color.multiplyScalar(1 - darken);
  return color;
}
