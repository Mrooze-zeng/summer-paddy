import { useEffect, useState } from 'react';
import { TOD } from '../lib/palette.js';
import { setHour } from '../lib/timeOfDay.js';
import { WEATHER, WEATHER_LIST, setWeather, setAutoWeather } from '../lib/weather.js';

// 时刻 → 文字描述
function period(h) {
  if (h < 5) return '深夜';
  if (h < 6.5) return '黎明';
  if (h < 9) return '清晨';
  if (h < 11.5) return '上午';
  if (h < 13.5) return '中午';
  if (h < 17.5) return '下午';
  if (h < 19.5) return '傍晚';
  if (h < 22.5) return '夜晚';
  return '深夜';
}
const fmt = (h) => {
  const m = Math.floor((h % 1) * 60);
  return `${String(Math.floor(h)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const SPEEDS = [1, 10, 60];   // 每真实秒走多少游戏分钟：1×（一天 24 分钟）、10×、60×（一秒一小时）

// ---------- 时间：时钟、拖动条、播放 / 暂停、速度 ----------
export function TimePanel() {
  const [hour, setHourState] = useState(TOD.hour);
  const [speed, setSpeed] = useState(TOD.speed || SPEEDS[0]);
  const [playing, setPlaying] = useState(TOD.speed > 0);
  useEffect(() => {
    if (!playing) return undefined;
    const id = setInterval(() => {
      const curMin = Math.floor(TOD.hour * 60);
      setHourState((prev) => (Math.floor(prev * 60) === curMin ? prev : TOD.hour));
    }, 200);
    return () => clearInterval(id);
  }, [playing]);
  const toggle = () => { TOD.speed = playing ? 0 : speed; setPlaying(!playing); };
  const cycle = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (playing) TOD.speed = next;
  };
  return (
    <div className="row time">
      <button className="icon" onClick={toggle} aria-label={playing ? '暂停' : '播放'}>{playing ? '⏸' : '▶'}</button>
      <span className="clock"><b>{fmt(hour)}</b><small>{period(hour)}</small></span>
      <input
        type="range" min="0" max="24" step="0.05" value={hour} aria-label="时刻"
        onChange={(e) => { const h = parseFloat(e.target.value); setHour(h); setHourState(h); }}
      />
      <button className="speed" onClick={cycle} aria-label="时间流速">{speed}×</button>
    </div>
  );
}

// ---------- 天气：五种天气 + 自动 ----------
export function WeatherPanel({ season }) {
  const [current, setCurrent] = useState(WEATHER.current);
  const [auto, setAuto] = useState(WEATHER.auto);
  useEffect(() => {
    if (!auto) return undefined;
    const id = setInterval(() => setCurrent(WEATHER.current), 500);   // 自动天气会在后台换
    return () => clearInterval(id);
  }, [auto]);
  const winter = season === 'winter';
  return (
    <div className="row">
      {WEATHER_LIST.map((w) => (
        <button
          key={w.key}
          className={current === w.key ? 'active' : ''}
          onClick={() => { setWeather(w.key); setCurrent(w.key); setAutoWeather(false); setAuto(false); }}
        >
          {winter && w.winterIcon ? w.winterIcon : w.icon} {winter && w.winterLabel ? w.winterLabel : w.label}
        </button>
      ))}
      <button className={auto ? 'active' : ''} onClick={() => { setAutoWeather(!auto); setAuto(!auto); }}>🎲 自动</button>
    </div>
  );
}
