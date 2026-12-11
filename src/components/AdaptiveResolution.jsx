import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';

// 自适应分辨率：每秒统计一次帧率，掉到 48 帧以下就降低渲染分辨率，
// 稳定在 58 帧以上再慢慢升回去（每次调整后冷却 2 秒，避免来回抖动）。
// 分辨率由 <App> 的 state 持有并传给 <Canvas dpr>，这里只负责通过 onChange 报告新值。
export function AdaptiveResolution({ dpr, min = 0.7, max = 1.5, onChange }) {
  const st = useRef({ t: 0, frames: 0, cool: 3 });
  useFrame((_, dt) => {
    const s = st.current;
    s.t += dt; s.frames++; s.cool -= dt;
    if (s.t < 1) return;
    const fps = s.frames / s.t;
    s.t = 0; s.frames = 0;
    if (s.cool > 0 || document.hidden) return;
    let next = dpr;
    if (fps < 48) next = Math.max(min, dpr * 0.85);
    else if (fps > 58) next = Math.min(max, dpr * 1.08);
    if (Math.abs(next - dpr) > 0.01) {
      onChange(Math.round(next * 100) / 100);
      s.cool = 4;
    }
  });
  return null;
}
