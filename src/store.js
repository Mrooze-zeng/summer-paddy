import * as THREE from 'three';
import { heightAt } from './lib/world.js';

// 调试：网址加 ?spawn=x,z 可以直接出生在指定位置（例如 ?spawn=-80,10 在公路边）
const spawn = (new URLSearchParams(location.search).get('spawn') || '0,0').split(',').map(Number);
const [sx, sz] = spawn.length === 2 && spawn.every(Number.isFinite) ? spawn : [0, 0];

// 每帧都会变的状态放在可变对象里，由各组件的 useFrame 读写，避免触发 React 重渲染。
export const store = {
  started: false,
  input: null, // Input 实例，在 <Scene> 挂载时创建
  player: {
    pos: new THREE.Vector3(sx, heightAt(sx, sz), sz),
    vel: new THREE.Vector3(),
    grounded: true,
    facing: 0,
    speed: 0,
    wading: false,
  },
  spawnRipple: () => {}, // 由 <Ripples> 注册
  footstep: () => {}, // (地面种类, 力度) => 播放脚步声，由 App 接到环境音上
};
