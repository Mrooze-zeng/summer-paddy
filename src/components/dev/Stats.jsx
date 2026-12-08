import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';

// 性能面板：网址加 ?stats 显示帧率、每帧耗时、绘制次数、三角形数和当前分辨率倍数
export function Stats() {
  const gl = useThree((s) => s.gl);
  const dpr = useThree((s) => s.viewport.dpr);
  const scene = useThree((s) => s.scene);
  const el = useRef(null);
  const acc = useRef({ frames: 0, time: 0, worst: 0 });
  useEffect(() => {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99;padding:6px 8px;border-radius:8px;background:rgba(0,0,0,.55);color:#fff;font:12px/1.5 ui-monospace,monospace;pointer-events:none;white-space:pre';
    document.body.appendChild(d);
    // 调试：在控制台调用 __breakdown() 列出三角形最多的物体（含投影次数）
    window.__scene = scene;
    window.__breakdown = () => {
      const rows = [];
      scene.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        const g = o.geometry;
        const per = (g.index ? g.index.count : g.attributes.position.count) / 3;
        const inst = o.isInstancedMesh ? o.count : g.isInstancedBufferGeometry ? g.instanceCount : 1;
        let name = o.name || g.type;
        for (let p = o.parent; p && !o.name && p.parent; p = p.parent) if (p.name) { name = p.name + '/' + name; break; }
        rows.push({ name, tris: per * inst, shadow: o.castShadow, frustum: o.frustumCulled });
      });
      const agg = {};
      for (const r of rows) { const k = r.name + (r.shadow ? ' [投影]' : ''); agg[k] = (agg[k] || 0) + r.tris; }
      return Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 25);
    };
    el.current = d;
    gl.info.autoReset = false;   // 一帧里有多个渲染通道（阴影、后期），手动清零才能统计整帧
    return () => { d.remove(); gl.info.autoReset = true; };
  }, [gl]);
  useFrame((_, dt) => {
    const a = acc.current;
    a.frames++; a.time += dt; a.worst = Math.max(a.worst, dt);
    if (a.time >= 1 && el.current) {
      const r = gl.info.render;
      el.current.textContent =
        `FPS   ${(a.frames / a.time).toFixed(0)}  (最慢 ${(a.worst * 1000).toFixed(0)} ms)\n` +
        `绘制  ${Math.round(r.calls / a.frames)} 次/帧\n` +
        `三角  ${(r.triangles / a.frames / 1e6).toFixed(2)} M/帧\n` +
        `DPR   ${dpr.toFixed(2)}`;
      window.__stats = { fps: a.frames / a.time, calls: r.calls / a.frames, tris: r.triangles / a.frames, dpr };
      a.frames = 0; a.time = 0; a.worst = 0;
      gl.info.reset();
    }
  });
  return null;
}
