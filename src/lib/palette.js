import * as THREE from 'three';
import { SUN_DIR } from './world.js';

// 全场景共享的配色。所有着色器都直接引用这里的 Color 对象，
// 所以只要修改它们的值（见 lib/timeOfDay.js），天空、云、水、稻田、雾就会一起变色。
const c = () => new THREE.Color();
export const PALETTE = {
  // 天空
  zenith: c(), skyMid: c(), horizon: c(), sun: c(),
  skyGlow: c(),       // 太阳周围的大片光晕
  belt: c(),          // 太阳对面地平线上的粉色带（黄昏时出现）
  fog: c(),
  // 灯光
  sunLight: c(), hemiSky: c(), hemiGround: c(),
  // 积云
  cloudLit: c(), cloudShade: c(), cloudWarm: c(), cloudRim: c(),
  // 霞光云（条状云层）：靠近太阳一侧 / 远离太阳一侧
  streakNear: c(), streakFar: c(),
  // 植被、水
  foliageTint: c(), foliageSun: c(), foliageGlow: c(), waterMud: c(),
  // 漂浮粒子（午后花粉 → 黄昏萤火虫）
  particle: c(),
};

// 随时间段变化的数值
export const TOD = {
  value: 0,          // 0 = 午后，1 = 黄昏（当前插值）
  target: 0,         // 切换目标
  sunIntensity: 2.9,
  hemiIntensity: 1.05,
  streakCover: 0,    // 霞光云覆盖度
  streakAlpha: 0,
  glowMix: { value: 0 },          // 0 = 叶尖光叠加在绿色上（午后），1 = 叶尖光替换绿色（黄昏，避免橙 + 绿混成黄）
  cloudShadow: { value: 0.34 },   // 云影浓度（uniform 对象，直接共享给着色器）
  bloom: 0.75,
  fogNear: 45,
  fogFar: 560,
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
