import { useSyncExternalStore } from 'react';
import * as THREE from 'three';

// 画风：统一采用 Summer Afternoon 午后风格（无描边、柔和过渡色阶 + 3D LUT 粉彩调色）。

export const STYLE_LIST = [{ key: 'afternoon', label: '午后' }];

export const STYLE = { current: 'afternoon', k: 0, a: 1 };
export const SY = { k: { value: 0 }, a: { value: 1 } };

// ---------- 订阅（保留接口兼容组件）----------
const listeners = new Set();
export function setStyle() {}
export function useStyle() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => STYLE.current);
}

// ---------- 全局柔和明暗渐变 ----------
const N = 64;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function makeRampTex(fn) {
  const data = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const v = Math.round(255 * fn(i / (N - 1)));
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
export const TOON_RAMP = makeRampTex((t) => 0.46 + 0.54 * ss(0.22, 0.62, t));
export const CHAR_RAMP = makeRampTex((t) => 0.52 + 0.48 * ss(0.18, 0.58, t));

// 午后风格不使用反向外壳描边
export function onStyleOutline(fn) { fn(0); }

export function stepStyle() {}
