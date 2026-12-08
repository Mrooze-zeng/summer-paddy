import { useMemo, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Scene } from './components/Scene.jsx';
import { Ambience } from './lib/Ambience.js';
import { heightAt } from './lib/world.js';
import { store } from './store.js';
import { TOD } from './lib/palette.js';

// 稻子配色方案：夏天的青稻 / 秋天的金稻
const SEASONS = {
  summer: { label: '夏', base: '#2f5a1e', mid: '#6fa232', tip: '#d6dc6a' },
  autumn: { label: '秋', base: '#5a5a1e', mid: '#b8a23a', tip: '#f0cf5e' },
};

// 场景渲染出前几帧后通知界面（首次编译着色器、生成植被需要几秒）
function ReadySignal({ onReady }) {
  const frames = useMemo(() => ({ n: 0, done: false }), []);
  useFrame(() => {
    if (!frames.done && ++frames.n > 3) { frames.done = true; onReady(); }
  });
  return null;
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [season, setSeason] = useState('summer');
  const [dusk, setDusk] = useState(TOD.target === 1);
  const toggleDusk = () => { TOD.target = dusk ? 0 : 1; setDusk(!dusk); };
  const [riceCount, setRiceCount] = useState(0);
  // 画质：高 = 后期处理 + 高分辨率阴影 + 更多植被；低 = 适合手机 / 集显
  const [quality, setQuality] = useState(() => (matchMedia('(pointer: coarse)').matches ? 'low' : 'high'));
  const ambience = useMemo(() => new Ambience(), []);

  const start = () => {
    store.started = true;
    setStarted(true);
    setSoundOn(ambience.toggle());
  };

  return (
    <>
      <Canvas
        id="scene"
        shadows
        dpr={quality === 'high' ? [1, 1.75] : 1}
        gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.12 }}
        camera={{ fov: 55, near: 0.1, far: 2000, position: [store.player.pos.x + 5, store.player.pos.y + 3, store.player.pos.z + 5] }}
      >
        <Scene riceColors={SEASONS[season]} onRiceCount={setRiceCount} quality={quality} />
        <ReadySignal onReady={() => setReady(true)} />
      </Canvas>

      {quality === 'low' && <div className="vignette" />}

      <div id="intro" className={(started ? 'hide' : '') + (ready ? '' : ' loading')}>
        <h1>夏日稻田</h1>
        <p>风吹过稻浪的午后</p>
        <button id="start" onClick={start} disabled={!ready}>{ready ? '走进田野' : '正在铺开稻田…'}</button>
      </div>

      <div id="hud" className={started ? 'show' : ''}>
        <div className="kb"><b>W A S D</b> / 方向键 移动 &nbsp; <b>Shift</b> 奔跑 &nbsp; <b>空格</b> 跳跃</div>
        <div className="kb">拖动鼠标 转动视角 &nbsp; 滚轮 缩放</div>
        <div className="tc">左半屏 摇杆移动 · 右半屏 拖动视角</div>
        <div id="stats">{riceCount.toLocaleString()} 丛稻子</div>
      </div>

      <div id="toolbar" className={started ? 'show' : ''}>
        {Object.entries(SEASONS).map(([key, s]) => (
          <button key={key} className={season === key ? 'active' : ''} onClick={() => setSeason(key)}>{s.label}</button>
        ))}
        <button className={dusk ? 'active' : ''} onClick={toggleDusk}>{dusk ? '🌇 黄昏' : '☀️ 午后'}</button>
        <button onClick={() => setQuality(quality === 'high' ? 'low' : 'high')}>画质 {quality === 'high' ? '高' : '低'}</button>
        <button onClick={() => setSoundOn(ambience.toggle())}>{soundOn ? '🔊' : '🔈'} 环境音</button>
      </div>

      {/* 触屏控件（由 Input 通过 id 驱动） */}
      <div id="stick"><div id="knob" /></div>
      <button id="jump" className={started ? 'show' : ''}>跳</button>
    </>
  );
}
