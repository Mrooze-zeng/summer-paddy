import { useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { PARAMS } from './params.js';

// 画风：经典（清晰的三阶卡通明暗）/ 插画（柔和、温暖、像手绘插画）。
// 切换时约 1.5 秒平滑过渡：所有相关着色器都读同一个 uniform SY.k（0 = 经典，1 = 插画），
// 需要换几何或增减物件的组件用 useStyle() 订阅当前画风。

export const STYLE_LIST = [
  { key: 'classic', label: '经典' },
  { key: 'painterly', label: '插画' },
];

const initial = PARAMS.style;
export const STYLE = { current: initial === 'painterly' ? 'painterly' : 'classic', k: 0 };
STYLE.k = STYLE.current === 'painterly' ? 1 : 0;
export const SY = { k: { value: STYLE.k } };

// ---------- 订阅（给 React 组件用）----------
const listeners = new Set();
export function setStyle(key) {
  if (key === STYLE.current || !STYLE_LIST.some((s) => s.key === key)) return;
  STYLE.current = key;
  listeners.forEach((l) => l());
}
export function useStyle() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => STYLE.current);
}

// ---------- 全局卡通明暗渐变 ----------
// 经典：三阶色块；插画：柔和的线性过渡，暗部更亮（像水彩的薄涂）
const N = 64;
function ramp(fn) {
  const a = new Float32Array(N);
  for (let i = 0; i < N; i++) a[i] = fn(i / (N - 1));
  return a;
}
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const TOON_CLASSIC = ramp((t) => (t < 1 / 3 ? 90 : t < 2 / 3 ? 175 : 255) / 255);
const TOON_SOFT = ramp((t) => 0.6 + 0.4 * ss(0.12, 0.85, t));
// 角色：经典 = 原来的柔和明暗；插画 = 再柔一点、暗部再亮一点
const CHAR_CLASSIC = ramp((t) => 0.68 + 0.32 * ss(0.35, 0.65, t));
const CHAR_SOFT = ramp((t) => 0.76 + 0.24 * ss(0.15, 0.8, t));

function makeTex(values) {
  const data = new Uint8Array(N * 4);
  const tex = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.userData.write = (k) => {
    for (let i = 0; i < N; i++) {
      const v = Math.round(255 * (values[0][i] + (values[1][i] - values[0][i]) * k));
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
    }
    tex.needsUpdate = true;
  };
  tex.userData.write(STYLE.k);
  return tex;
}
export const TOON_RAMP = makeTex([TOON_CLASSIC, TOON_SOFT]);
export const CHAR_RAMP = makeTex([CHAR_CLASSIC, CHAR_SOFT]);

// 描边粗细的倍数（插画风格下描边变细变淡）
const outlineHooks = new Set();
export function onStyleOutline(fn) { outlineHooks.add(fn); fn(1 - 0.65 * STYLE.k); }

// 每帧调用：推进过渡
export function stepStyle(dt) {
  const target = STYLE.current === 'painterly' ? 1 : 0;
  if (STYLE.k === target) return;
  STYLE.k = target > STYLE.k ? Math.min(target, STYLE.k + dt / 1.5) : Math.max(target, STYLE.k - dt / 1.5);
  const k = STYLE.k * STYLE.k * (3 - 2 * STYLE.k);
  SY.k.value = k;
  TOON_RAMP.userData.write(k);
  CHAR_RAMP.userData.write(k);
  outlineHooks.forEach((fn) => fn(1 - 0.65 * k));
}
