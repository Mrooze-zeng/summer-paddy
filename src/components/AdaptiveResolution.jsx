import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';

// 自适应分辨率：每秒统计一次帧率，掉到 48 帧以下就降低渲染分辨率，
// 稳定在 58 帧以上再慢慢升回去（每次调整后冷却 4 秒，避免来回抖动）。
// 直接通过 R3F 的 setDpr 命令式更新，避免触发 App / Scene 整树重渲染。
export function AdaptiveResolution({ min = 0.7, max = 1.0, resetKey }) {
  const setDpr = useThree((s) => s.setDpr);
  const st = useRef({ t: 0, frames: 0, cool: 3, dpr: 1 });

  useEffect(() => {
    st.current.dpr = 1;
    st.current.cool = 3;
    st.current.t = 0;
    st.current.frames = 0;
    setDpr(1);
  }, [resetKey, setDpr]);

  useFrame((_, rawDt) => {
    if (document.hidden) return;
    const dt = Math.min(rawDt, 0.1);
    const s = st.current;
    s.t += dt; s.frames++; s.cool -= dt;
    if (s.t < 1) return;
    const fps = s.frames / s.t;
    s.t = 0; s.frames = 0;
    if (s.cool > 0) return;
    let next = s.dpr;
    if (fps < 48) next = Math.max(min, s.dpr * 0.85);
    else if (fps > 58) next = Math.min(max, s.dpr * 1.08);
    const rounded = Math.round(next * 100) / 100;
    if (Math.abs(rounded - s.dpr) > 0.01) {
      s.dpr = rounded;
      setDpr(rounded);
      s.cool = 4;
    }
  });
  return null;
}
