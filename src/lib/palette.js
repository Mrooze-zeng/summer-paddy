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
};

// 随时间变化的数值（由 lib/timeOfDay.js 每帧写入）
export const TOD = {
  hour: 16,          // 当前时刻（0～24）
  speed: 1,          // 时间流速：每真实秒走多少游戏分钟（0 = 暂停）
  sunIntensity: 2.9,
  hemiIntensity: 1.05,
  streakCover: 0,    // 霞光云 / 阴天云层覆盖度
  streakAlpha: 0,
  glowMix: { value: 0 },          // 0 = 叶尖光叠加在绿色上（白天），1 = 叶尖光替换绿色（日出日落，避免橙 + 绿混成黄）
  cloudShadow: { value: 0.34 },   // 云影浓度（uniform 对象，直接共享给着色器）
  bloom: 0.75,
  fogNear: 45,
  fogFar: 560,
  night: 0,          // 0 = 白天，1 = 深夜（星星、月亮、窗灯）
  firefly: 0,        // 萤火虫出现的程度（傍晚到夜里）
  day: 1,            // 太阳在地平线以上的程度
};

// sunDir：场景主光的方向（白天是太阳，夜里换成月亮），阴影、逆光、水面高光都用它
export const sunDir = new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z).normalize();
// 天空着色器单独需要真实的太阳和月亮位置
export const realSunDir = sunDir.clone();
export const moonDir = new THREE.Vector3(0.5, 0.6, 0.6).normalize();

// 可复现的伪随机数（同一个种子 → 同样的场景布局）
export function mulberry(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
