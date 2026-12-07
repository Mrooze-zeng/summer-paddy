import * as THREE from 'three';
import { heightAt } from './lib/world.js';

// 每帧都会变的状态放在可变对象里，由各组件的 useFrame 读写，避免触发 React 重渲染。
export const store = {
  started: false,
  input: null, // Input 实例，在 <Scene> 挂载时创建
  player: {
    pos: new THREE.Vector3(0, heightAt(0, 0), 0),
    vel: new THREE.Vector3(),
    grounded: true,
    facing: 0,
    speed: 0,
    wading: false,
  },
  spawnRipple: () => {}, // 由 <Ripples> 注册
};
