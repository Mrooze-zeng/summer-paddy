// 键盘 / 鼠标 / 触屏输入。dispose() 会移除所有监听（React 卸载时调用）。
export class Input {
  constructor(dom) {
    this.keys = new Set();
    this.yaw = 0.95;     // 相机水平角（开场朝向太阳，逆光看稻田）
    this.pitch = 0.22;   // 相机俯仰角：略低视角呈现开阔晴空与地平线云朵
    this.dist = 5.6;     // 相机距离：贴近主角的 Summer Afternoon 构图
    this.jumpQueued = false;
    this.stick = { x: 0, y: 0 };
    this.ac = new AbortController();
    const signal = this.ac.signal;
    const on = (target, type, fn, opts = {}) => target.addEventListener(type, fn, { ...opts, signal });

    on(window, 'keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'Space') { this.jumpQueued = true; e.preventDefault(); }
    });
    on(window, 'keyup', (e) => this.keys.delete(e.code));
    on(window, 'blur', () => this.keys.clear());

    // 鼠标拖动旋转视角，右键跳跃，滚轮缩放
    let drag = null;
    on(dom, 'pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      if (e.button === 2) { this.jumpQueued = true; return; }
      drag = { x: e.clientX, y: e.clientY };
    });
    on(window, 'pointermove', (e) => {
      if (!drag) return;
      this.rotate(e.clientX - drag.x, e.clientY - drag.y);
      drag = { x: e.clientX, y: e.clientY };
    });
    on(window, 'pointerup', () => (drag = null));
    on(dom, 'contextmenu', (e) => e.preventDefault());
    on(dom, 'wheel', (e) => {
      this.dist = Math.min(16, Math.max(3.5, this.dist * (1 + Math.sign(e.deltaY) * 0.08)));
      e.preventDefault();
    }, { passive: false });

    this.setupTouch(dom, on);
  }

  rotate(dx, dy) {
    this.yaw -= dx * 0.005;
    this.pitch = Math.min(1.2, Math.max(0.05, this.pitch + dy * 0.004));
  }

  // 左半屏：浮动虚拟摇杆；右半屏：拖动视角
  setupTouch(dom, on) {
    const stickEl = document.getElementById('stick');
    const knob = document.getElementById('knob');
    const jumpBtn = document.getElementById('jump');
    let stickId = null, camId = null, origin = null, last = null;
    const R = 50;

    on(dom, 'touchstart', (e) => {
      document.body.classList.add('touch');
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth / 2 && stickId === null) {
          stickId = t.identifier;
          origin = { x: t.clientX, y: t.clientY };
          stickEl.style.left = `${origin.x - 60}px`;
          stickEl.style.top = `${origin.y - 60}px`;
          stickEl.classList.add('on');
        } else if (camId === null) {
          camId = t.identifier;
          last = { x: t.clientX, y: t.clientY };
        }
      }
      e.preventDefault();
    }, { passive: false });

    on(dom, 'touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) {
          let dx = t.clientX - origin.x, dy = t.clientY - origin.y;
          const l = Math.hypot(dx, dy);
          if (l > R) { dx *= R / l; dy *= R / l; }
          knob.style.transform = `translate(${dx}px, ${dy}px)`;
          this.stick.x = dx / R; this.stick.y = -dy / R;
        } else if (t.identifier === camId) {
          this.rotate((t.clientX - last.x) * 1.4, (t.clientY - last.y) * 1.4);
          last = { x: t.clientX, y: t.clientY };
        }
      }
      e.preventDefault();
    }, { passive: false });

    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) {
          stickId = null; this.stick.x = this.stick.y = 0;
          knob.style.transform = '';
          stickEl.classList.remove('on');
        } else if (t.identifier === camId) camId = null;
      }
    };
    on(dom, 'touchend', end);
    on(dom, 'touchcancel', end);
    on(jumpBtn, 'touchstart', (e) => { this.jumpQueued = true; e.preventDefault(); }, { passive: false });
  }

  // 返回 [右, 前] 方向输入，长度 ≤ 1
  axis() {
    const k = this.keys;
    let x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    x += this.stick.x; y += this.stick.y;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return [x, y];
  }
  get running() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'); }
  consumeJump() { const j = this.jumpQueued; this.jumpQueued = false; return j; }
  dispose() { this.ac.abort(); }
}
