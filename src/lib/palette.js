import * as THREE from 'three';
import { SUN_DIR } from './world.js';

// 天空、雾、水面反射共用同一套配色，保证画面色调统一
export const PALETTE = {
  zenith: new THREE.Color('#3f8de0'),
  skyMid: new THREE.Color('#a8d0f0'),
  horizon: new THREE.Color('#ffcf9c'),
  sun: new THREE.Color('#fff0cc'),
  fog: new THREE.Color('#f1c99a'),
  sunLight: new THREE.Color('#ffcf8f'),
};

export const sunDir = new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z).normalize();

// 可复现的伪随机数（同一个种子 → 同样的场景布局）
export function mulberry(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
