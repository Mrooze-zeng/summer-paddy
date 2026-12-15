import { useEffect, useMemo, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Scene } from './components/Scene.jsx';
import { Ambience } from './lib/Ambience.js';
import { store } from './store.js';
import { TOD } from './lib/palette.js';
import { WEATHER } from './lib/weather.js';
import { TimePanel, WeatherPanel } from './components/Panel.jsx';
import { SEASON, SEASON_LIST, SU, setSeason as applySeason } from './lib/seasons.js';
import { preloadModelPacks } from './lib/models.js';

const SUBTITLES = {
  spring: '新秧初插，花瓣随风',
  summer: '风吹过稻浪的午后',
  autumn: '稻穗金黄，落叶纷飞',
  winter: '田野覆雪，冰封小河',
};

// 场景渲染出前几帧且全部 .bin 模型包（含人物）加载完成后通知界面
function ReadySignal({ onReady }) {
  const state = useMemo(() => ({ frames: 0, modelsDone: false, done: false }), []);
  useEffect(() => {
    let alive = true;
    preloadModelPacks()
      .catch(() => {})
      .finally(() => { if (alive) state.modelsDone = true; });
    return () => { alive = false; };
  }, [state]);
  useFrame(() => {
    if (!state.done && state.modelsDone && ++state.frames > 3) {
      state.done = true;
      onReady();
    }
  });
  return null;
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [season, setSeasonState] = useState(SEASON.current);
  const changeSeason = (key) => { applySeason(key); setSeasonState(key); ambience.setSeason(key); };
  const [riceCount, setRiceCount] = useState(0);
  // 画质：高 = 后期处理 + 高分辨率阴影 + 更多植被；低 = 适合手机 / 集显
  const [dpr, setDpr] = useState(1);   // 渲染分辨率倍数：由 <AdaptiveResolution> 按帧率自动调整
  const [quality, setQuality] = useState(() => (matchMedia('(pointer: coarse)').matches ? 'low' : 'high'));
  const ambience = useMemo(() => { const a = new Ambience(); a.season = SEASON.current; return a; }, []);
  // 环境音跟随时刻、天气变化；打雷时播放雷声
  useEffect(() => {
    WEATHER.onThunder = (delay, volume) => ambience.thunder(delay, volume);
    store.footstep = (kind, k) => ambience.footstep(kind, k);
    const id = setInterval(
      () =>
        ambience.updateEnv({
          hour: TOD.hour,
          rain: WEATHER.p.rain,
          wind: WEATHER.p.wind,
          overcast: WEATHER.p.overcast,
          riverNear: store.player.riverNear,
          frozen: store.player.frozen,
          snow: SU.snow.value,
        }),
      500,
    );
    return () => { clearInterval(id); WEATHER.onThunder = null; };
  }, [ambience]);

  const start = () => {
    store.started = true;
    setStarted(true);
    const on = ambience.toggle();
    setSoundOn(on);
    if (on) ambience.playClick();
  };

  const onToolbarClick = (e) => {
    if (e.target.closest('button')) ambience.playClick();
  };

  return (
    <>
      <Canvas
        id="scene"
        shadows
        dpr={dpr}
        gl={{ antialias: false, powerPreference: 'high-performance', toneMapping: THREE.NoToneMapping }}
        camera={{ fov: 48, near: 0.25, far: 2000, position: [store.player.pos.x + 42, store.player.pos.y + 26.8, store.player.pos.z + 31] }}
      >
        <Scene season={season} onRiceCount={setRiceCount} quality={quality} dpr={dpr} onDpr={setDpr} />
        <ReadySignal onReady={() => setReady(true)} />
      </Canvas>

      <div id="intro" className={(started ? 'hide' : '') + (ready ? '' : ' loading')}>
        <h1>夏日稻田</h1>
        <p>{SUBTITLES[season]}</p>
        <button id="start" onClick={start} disabled={!ready}>{ready ? '走进田野' : '正在铺开稻田…'}</button>
      </div>

      <div id="hud" className={started ? 'show' : ''}>
        <div className="kb"><b>W A S D</b> / 方向键 移动 &nbsp; <b>Shift</b> 奔跑 &nbsp; <b>空格</b> 跳跃</div>
        <div className="kb">拖动鼠标 转动视角 &nbsp; 滚轮 缩放</div>
        <div className="tc">左半屏 摇杆移动 · 右半屏 拖动视角</div>
        <div id="stats">{riceCount.toLocaleString()} 丛稻子</div>
      </div>

      <div id="toolbar" className={started ? 'show' : ''} onClick={onToolbarClick}>
        <div className="row">
          {SEASON_LIST.map((s) => (
            <button key={s.key} className={season === s.key ? 'active' : ''} onClick={() => changeSeason(s.key)}>{s.label}</button>
          ))}
          <button onClick={() => { setQuality(quality === 'high' ? 'low' : 'high'); setDpr(1); }}>画质 {quality === 'high' ? '高' : '低'}</button>
          <button onClick={() => setSoundOn(ambience.toggle())}>{soundOn ? '🔊' : '🔈'} 环境音</button>
        </div>
        <WeatherPanel season={season} />
        <TimePanel />
      </div>

      {/* 触屏控件（由 Input 通过 id 驱动） */}
      <div id="stick"><div id="knob" /></div>
      <button id="jump" className={started ? 'show' : ''}>跳</button>
    </>
  );
}
