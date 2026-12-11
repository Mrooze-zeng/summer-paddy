// 用 Web Audio 实时合成的环境音（无需音频文件），随季节、时刻、天气变化：
//   鸟鸣：清晨最多（春天尤其热闹）　蝉鸣：夏天白天　蟋蟀：夏秋的夜里　蛙鸣：春夏的夜里
//   风声：随季节和天气变大　雨声：随降水强度　雷声：闪电之后延迟传来
//
// 听感：风和雨用柔和的棕噪声 / 粉噪声（不用刺耳的白噪声），风有随机阵风起伏；
//       所有声音最后经过一个低通 + 压缩器，避免高频嘶嘶声和雷声爆音。
// 手机兼容：
//   - 只在用户点击里创建 / 恢复 AudioContext，并播放一段静音解锁（iOS 要求）
//   - iOS 17+ 设置 audioSession 为 playback，旧版 iOS 用静音 <audio> 循环兜底，
//     这样手机侧边静音开关打开时也有声音
//   - 切到后台时暂停，回到前台 / 触摸屏幕时自动恢复（iOS 会把音频“打断”）
//   - 不用 a.connect(b).connect(c) 链式写法（旧版 Safari 的 connect 不返回节点）
//   - 后台或暂停时不再排程鸟鸣等短音，避免回来后一下子全部涌出

const SEASON_MIX = {
  spring: {
    wind: 0.8,
    windFreq: 380,
    cicada: 0,
    birds: 1,
    crickets: 0.2,
    frogs: 0.6,
  },
  summer: {
    wind: 0.8,
    windFreq: 380,
    cicada: 1,
    birds: 0.35,
    crickets: 0.7,
    frogs: 1,
  },
  autumn: {
    wind: 1,
    windFreq: 440,
    cicada: 0,
    birds: 0.25,
    crickets: 1,
    frogs: 0.1,
  },
  winter: {
    wind: 1.4,
    windFreq: 520,
    cicada: 0,
    birds: 0.1,
    crickets: 0,
    frogs: 0,
  },
};

const MASTER = 0.75; // 总音量

const ss = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// 时刻曲线
const dayCurve = (h) => ss(7, 9.5, h) * (1 - ss(17.5, 19.5, h)); // 白天
const nightCurve = (h) => Math.max(ss(19, 21, h), 1 - ss(4.5, 6, h)); // 夜里
const morningCurve = (h) =>
  ss(4.8, 6.2, h) * (1 - ss(8.5, 11, h)) + 0.25 * dayCurve(h); // 清晨鸟鸣最热闹

// 旧浏览器的 resume / play 可能不返回 Promise
const safe = (p) => {
  if (p && p.catch) p.catch(() => {});
};
// 依次连接节点（不依赖 connect 的返回值，兼容旧版 Safari）
const chain = (...nodes) => {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return nodes[nodes.length - 1];
};

// 生成可无缝循环的噪声缓冲：多生成一小段，用它和开头交叉淡化，循环处就不会“咔”一声
function loopBuffer(ctx, seconds, gen) {
  const n = Math.floor(ctx.sampleRate * seconds),
    f = Math.floor(ctx.sampleRate * 0.05);
  const a = new Float32Array(n + f);
  gen(a);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate),
    d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = a[i];
  for (let i = 0; i < f; i++) {
    const k = i / f;
    d[i] = a[i] * k + a[n + i] * (1 - k);
  }
  return buf;
}
// 粉噪声（Paul Kellet 近似）：比白噪声柔和，像雨
const pinkBuffer = (ctx, seconds) =>
  loopBuffer(ctx, seconds, (d) => {
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  });
// 棕噪声（积分的白噪声）：低沉，像风、像远处的雷
const brownBuffer = (ctx, seconds) =>
  loopBuffer(ctx, seconds, (d) => {
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
  });

// 一段极短的静音 WAV，用于旧版 iOS 让网页进入“播放”音频类别（不受静音开关影响）
function silentWavUrl() {
  const n = 800,
    b = new ArrayBuffer(44 + n),
    v = new DataView(b);
  const s = (o, str) => {
    for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i));
  };
  s(0, "RIFF");
  v.setUint32(4, 36 + n, true);
  s(8, "WAVE");
  s(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  s(36, "data");
  v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
}

export class Ambience {
  constructor() {
    this.ctx = null;
    this.on = false;
    this.season = "summer";
    this.env = { hour: 16, rain: 0, wind: 1 };
    this.timers = [];
  }

  get running() {
    return this.on && this.ctx && this.ctx.state === "running";
  }

  // 必须在点击 / 触摸事件里调用
  start() {
    this.on = true;
    this.apply(); // 先算好各层音量，鸟鸣等排程一开始就按正确频率
    if (!this.ctx) this.build();
    this.unlock();
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(MASTER, this.ctx.currentTime, 0.6);
    this.apply();
  }

  // 解锁 / 恢复：resume + 播放一个静音采样 + 静音 <audio>（iOS）
  unlock() {
    const ctx = this.ctx;
    try {
      if (navigator.audioSession) navigator.audioSession.type = "playback";
    } catch (e) {
      /* 不支持就算了 */
    }
    if (ctx.state !== "running") safe(ctx.resume());
    try {
      const s = ctx.createBufferSource();
      s.buffer = ctx.createBuffer(1, 1, 22050);
      s.connect(ctx.destination);
      s.start(0);
    } catch (e) {
      /* ignore */
    }
    if (
      !navigator.audioSession &&
      /iP(hone|ad|od)|Macintosh/.test(navigator.userAgent) &&
      "ontouchend" in document
    ) {
      if (!this.silentEl) {
        const a = (this.silentEl = document.createElement("audio"));
        a.src = silentWavUrl();
        a.loop = true;
        a.setAttribute("playsinline", "");
        a.setAttribute("x-webkit-airplay", "deny");
      }
      safe(this.silentEl.play());
    }
  }

  build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    let ctx;
    try {
      ctx = new AC({ latencyHint: "playback" });
    } catch (e) {
      ctx = new AC();
    }
    this.ctx = ctx;
    const gain = (v = 0) => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };
    const filter = (type, freq, q) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      if (q != null) f.Q.value = q;
      return f;
    };
    this.gainNode = gain;
    this.filter = filter;

    // 总线：音量 → 柔化高频的低通 → 压缩器（防止雷声爆音）→ 输出
    this.master = gain(0);
    const tame = filter("lowpass", 8000, 0.5);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 12;
    comp.ratio.value = 8;
    comp.attack.value = 0.01;
    comp.release.value = 0.4;
    chain(this.master, tame, comp, ctx.destination);

    this.pink = pinkBuffer(ctx, 5);
    this.brown = brownBuffer(ctx, 6);
    const loop = (buf) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.start(0, Math.random() * buf.duration);
      return s;
    };

    // ---------- 风：棕噪声 + 两级低通 + 随机阵风 ----------
    this.windLP = filter("lowpass", 380, 0.4);
    const windLP2 = filter("lowpass", 900, 0.3);
    this.gust = gain(0.5);
    this.windGain = gain(0);
    chain(
      loop(this.brown),
      this.windLP,
      windLP2,
      this.gust,
      this.windGain,
      this.master,
    );
    const gusts = () => {
      if (this.running) {
        const t = ctx.currentTime,
          w = this.env.wind;
        this.gust.gain.setTargetAtTime(
          0.3 + Math.random() * (0.5 + 0.4 * w),
          t,
          0.8 + Math.random() * 1.5,
        );
        this.windLP.frequency.setTargetAtTime(
          (this.levels?.windFreq ?? 380) * (0.75 + Math.random() * 0.6),
          t,
          1.2,
        );
      }
      this.later(gusts, 1500 + Math.random() * 2500);
    };
    gusts();

    // ---------- 雨：粉噪声，削掉低频轰鸣和高频嘶嘶，只留中间的“沙沙” ----------
    this.rainGain = gain(0);
    chain(
      loop(this.pink),
      filter("highpass", 500, 0.5),
      filter("lowpass", 5000, 0.5),
      this.rainGain,
      this.master,
    );
    // 近处的雨滴：偶尔几下很轻的“嗒”
    this.dropGain = gain(0);
    this.dropGain.connect(this.master);
    const drops = () => {
      const r = this.levels?.rain ?? 0;
      if (this.running && r > 0.1) {
        const n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) {
          const t = ctx.currentTime + 0.03 + Math.random() * 0.25;
          const o = ctx.createOscillator(),
            g = gain(0);
          o.frequency.setValueAtTime(1800 + Math.random() * 1600, t);
          o.frequency.exponentialRampToValueAtTime(600, t + 0.03);
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.025, t + 0.002);
          g.gain.exponentialRampToValueAtTime(0.0003, t + 0.035);
          chain(o, g, this.dropGain);
          o.start(t);
          o.stop(t + 0.05);
        }
      }
      this.later(drops, 120 + (Math.random() * 400) / Math.max(r, 0.2));
    };
    drops();

    // ---------- 蝉鸣：两个略微失谐的高音正弦 × 快速振幅调制，周期性起落 ----------
    // （振幅调制有直流偏置，所以是“嘶嘶嘶”的颤音而不是刺耳的环形调制）
    const am = gain(0.5);
    const trem = ctx.createOscillator();
    trem.frequency.value = 42;
    const tremDepth = gain(0.5);
    chain(trem, tremDepth, am.gain);
    trem.start();
    const swell = gain(0);
    this.cicadaGain = gain(0);
    const cicLP = filter("lowpass", 6500, 0.4);
    [4100, 4180, 5300].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const g = gain(i === 2 ? 0.25 : 0.5);
      chain(o, g, am);
      o.start();
    });
    chain(am, cicLP, swell, this.cicadaGain, this.master);
    const cycle = () => {
      if (this.running) {
        const t = ctx.currentTime;
        swell.gain.cancelScheduledValues(t);
        swell.gain.setTargetAtTime(0.7 + Math.random() * 0.3, t, 1.5);
        swell.gain.setTargetAtTime(0.08, t + 5 + Math.random() * 4, 1.8);
      }
      this.later(cycle, (11 + Math.random() * 6) * 1000);
    };
    cycle();

    // ---------- 鸟鸣：几声上扬的短促啾啾 ----------
    this.birdGain = gain(0);
    this.birdGain.connect(this.master);
    const birds = () => {
      const level = this.levels?.birds ?? 0;
      if (level > 0.02 && this.running) {
        const t0 = ctx.currentTime + 0.05;
        const base = 2400 + Math.random() * 1400;
        const notes = 2 + Math.floor(Math.random() * 5);
        for (let i = 0; i < notes; i++) {
          const t = t0 + i * (0.09 + Math.random() * 0.05);
          const o = ctx.createOscillator(),
            g = gain(0);
          o.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.2), t);
          o.frequency.exponentialRampToValueAtTime(
            base * (1.25 + Math.random() * 0.35),
            t + 0.06,
          );
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.035, t + 0.012);
          g.gain.exponentialRampToValueAtTime(0.0005, t + 0.08);
          chain(o, g, this.birdGain);
          o.start(t);
          o.stop(t + 0.1);
        }
      }
      this.later(
        birds,
        ((1.2 + Math.random() * 3.5) * 1000) / Math.max(level, 0.3),
      );
    };
    birds();

    // ---------- 蟋蟀：固定音高的“唧唧唧”三连 ----------
    this.cricketGain = gain(0);
    this.cricketGain.connect(this.master);
    const crickets = () => {
      if ((this.levels?.crickets ?? 0) > 0.02 && this.running) {
        const t0 = ctx.currentTime + 0.05;
        const f = 4300 + Math.random() * 600;
        for (let i = 0; i < 3; i++) {
          const t = t0 + i * 0.045;
          const o = ctx.createOscillator(),
            g = gain(0);
          o.frequency.value = f;
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.02, t + 0.006);
          g.gain.linearRampToValueAtTime(0, t + 0.028);
          chain(o, g, this.cricketGain);
          o.start(t);
          o.stop(t + 0.04);
        }
      }
      this.later(crickets, 350 + Math.random() * 450);
    };
    crickets();

    // ---------- 蛙鸣：低沉的“呱呱”，锯齿波 + 快速振幅调制 + 带通 ----------
    this.frogGain = gain(0);
    this.frogGain.connect(this.master);
    const frogs = () => {
      if ((this.levels?.frogs ?? 0) > 0.02 && this.running) {
        const t0 = ctx.currentTime + 0.05;
        const f = 170 + Math.random() * 120;
        const croaks = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < croaks; i++) {
          const t = t0 + i * (0.22 + Math.random() * 0.08);
          const o = ctx.createOscillator();
          o.type = "sawtooth";
          o.frequency.value = f;
          const flt = filter("bandpass", f * 3, 3);
          const amp = gain(0.5);
          const mod = ctx.createOscillator();
          mod.frequency.value = 28 + Math.random() * 10;
          const modG = gain(0.5);
          chain(mod, modG, amp.gain);
          const env = gain(0);
          env.gain.setValueAtTime(0, t);
          env.gain.linearRampToValueAtTime(0.06, t + 0.02);
          env.gain.exponentialRampToValueAtTime(0.0005, t + 0.16);
          chain(o, flt, amp, env, this.frogGain);
          o.start(t);
          o.stop(t + 0.18);
          mod.start(t);
          mod.stop(t + 0.18);
        }
      }
      this.later(frogs, 500 + Math.random() * 1400);
    };
    frogs();

    // ---------- 手机：后台暂停，回来 / 触摸时恢复 ----------
    const wake = () => {
      if (this.on && ctx.state !== "running") this.unlock();
    };
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (ctx.state === "running") safe(ctx.suspend());
        this.silentEl?.pause();
      } else wake();
    });
    window.addEventListener("pageshow", wake);
    ["touchend", "pointerup", "keydown"].forEach((e) =>
      window.addEventListener(e, wake, { passive: true }),
    );
    ctx.onstatechange = () => {
      if (ctx.state === "interrupted" && this.on && !document.hidden)
        setTimeout(wake, 500);
    };
  }

  later(fn, ms) {
    setTimeout(fn, ms);
  }

  setSeason(season) {
    this.season = SEASON_MIX[season] ? season : "summer";
    this.apply();
  }
  updateEnv(env) {
    this.env = { ...this.env, ...env };
    this.apply();
  }

  // 按季节 × 时刻 × 天气计算各层音量
  apply() {
    const m = SEASON_MIX[this.season],
      { hour: h, rain, wind } = this.env;
    const wet = Math.min(1, rain * 1.4);
    const snowing = this.season === "winter";
    this.levels = {
      cicada: 0.022 * m.cicada * dayCurve(h) * (1 - wet),
      birds: m.birds * morningCurve(h) * (1 - wet * 0.9),
      crickets: m.crickets * nightCurve(h) * (1 - wet * 0.7),
      frogs: m.frogs * nightCurve(h) * (1 - wet * 0.3),
      wind: 0.13 * m.wind * (0.55 + 0.5 * wind) * (snowing ? 1 : 1 - 0.3 * wet),
      windFreq: m.windFreq + (wind - 1) * 160,
      rain: snowing ? 0 : 0.35 * rain,
    };
    if (!this.ctx) return;
    const L = this.levels,
      t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(L.wind, t, 1.5);
    this.rainGain.gain.setTargetAtTime(L.rain, t, 1.2);
    this.dropGain.gain.setTargetAtTime(Math.min(1, L.rain * 2.5), t, 1.2);
    this.cicadaGain.gain.setTargetAtTime(L.cicada, t, 1.5);
    this.birdGain.gain.setTargetAtTime(L.birds, t, 1.5);
    this.cricketGain.gain.setTargetAtTime(L.crickets, t, 1.5);
    this.frogGain.gain.setTargetAtTime(L.frogs, t, 1.5);
  }

  // ---------- 脚步声 ----------
  // kind：grass 草地 / dirt 田埂土路 / asphalt 柏油路 / pebble 卵石滩 / water 蹚水 / snow 雪地 / ice 冰面
  // k：力度（跑步更重，落地最重）。每一步的音色、音高、音量都随机一点，听起来不会机械重复。
  footstep(kind = "grass", k = 1) {
    if (!this.running || !this.pink) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.005;
    const r = () => Math.random();
    const vol = 0.24 * k * (0.85 + r() * 0.3);
    // 一段带滤波的噪声：src 噪声缓冲，type/freq/q 滤波，a 起音，d 衰减
    const burst = (buf, type, freq, q, a, d, v, at = t) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const f = this.filter(type, freq, q);
      const g = this.gainNode(0);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(v, at + a);
      g.gain.exponentialRampToValueAtTime(0.0005, at + a + d);
      chain(src, f, g, this.master);
      src.start(at, r() * (buf.duration - 1));
      src.stop(at + a + d + 0.05);
      return f;
    };
    // 低沉的“咚”：脚掌着地的重量感
    const thump = (freq, d, v) => {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(freq * (0.9 + r() * 0.2), t);
      o.frequency.exponentialRampToValueAtTime(freq * 0.55, t + d);
      const g = this.gainNode(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(v, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0005, t + d);
      chain(o, g, this.master);
      o.start(t);
      o.stop(t + d + 0.02);
    };
    // 一串细碎的颗粒声（卵石、雪）
    const grains = (n, span, fLo, fHi, d, v) => {
      for (let i = 0; i < n; i++) {
        const at = t + r() * span;
        burst(this.pink, "bandpass", fLo + r() * (fHi - fLo), 4, 0.002, d * (0.6 + r() * 0.8), v * (0.5 + r() * 0.6), at);
      }
    };

    switch (kind) {
      case "water": {
        // 哗：水被踢开，滤波频率往上扫；再加一点低频的水声和几滴溅起的水珠
        const f = burst(this.pink, "bandpass", 700, 1.2, 0.02, 0.26, vol * 1.8);
        f.frequency.setValueAtTime(600 + r() * 200, t);
        f.frequency.exponentialRampToValueAtTime(2200 + r() * 800, t + 0.18);
        burst(this.brown, "lowpass", 380, 0.7, 0.03, 0.22, vol * 0.55);
        grains(3 + Math.floor(r() * 3), 0.25, 2200, 4200, 0.03, vol * 0.59);
        break;
      }
      case "asphalt":
        // 嗒：鞋底拍在硬路面上，短而清脆
        burst(this.pink, "highpass", 1400 + r() * 600, 0.7, 0.002, 0.045, vol * 1.53);
        burst(this.pink, "bandpass", 700, 1.5, 0.002, 0.03, vol * 0.85);
        thump(210, 0.06, vol * 0.24);
        if (k > 1.1) burst(this.pink, "bandpass", 3000, 1, 0.01, 0.07, vol * 0.42); // 跑步时的鞋底摩擦
        break;
      case "pebble":
        // 咔啦：卵石互相挤碰
        grains(5 + Math.floor(r() * 4), 0.08, 1800, 4800, 0.025, vol * 1.19);
        burst(this.pink, "bandpass", 900, 1, 0.004, 0.06, vol * 0.68);
        thump(154, 0.07, vol * 0.21);
        break;
      case "snow":
        // 咯吱：雪被压实，一串密集的细碎颗粒
        grains(9 + Math.floor(r() * 5), 0.13, 1200, 3200, 0.02, vol * 0.94);
        burst(this.pink, "lowpass", 900, 0.6, 0.03, 0.12, vol * 0.77);
        thump(125, 0.07, vol * 0.14);
        break;
      case "ice":
        // 冰面：硬而亮的一声，带一点点余音
        burst(this.pink, "highpass", 2500, 0.8, 0.001, 0.03, vol * 1.19);
        thump(251, 0.05, vol * 0.21);
        {
          const o = ctx.createOscillator();
          o.frequency.value = 1500 + r() * 900;
          const g = this.gainNode(0);
          g.gain.setValueAtTime(vol * 0.06, t);
          g.gain.exponentialRampToValueAtTime(0.0003, t + 0.18);
          chain(o, g, this.master);
          o.start(t);
          o.stop(t + 0.2);
        }
        break;
      case "dirt":
        // 田埂：踩实的泥土，闷一些，带一点草叶的沙沙
        burst(this.brown, "lowpass", 500, 0.7, 0.005, 0.07, vol * 0.55);
        burst(this.pink, "bandpass", 1800 + r() * 800, 1.2, 0.01, 0.06, vol * 0.59);
        thump(140, 0.07, vol * 0.28);
        break;
      default:
        // 草地：软软的一脚，草叶沙沙
        burst(this.pink, "bandpass", 1400 + r() * 1200, 0.9, 0.015, 0.09, vol * 1.02);
        burst(this.brown, "lowpass", 400, 0.7, 0.008, 0.06, vol * 0.3);
        thump(125, 0.06, vol * 0.17);
    }
  }

  // 雷声：先是一声闷响，再是长长的隆隆滚动（棕噪声 + 低通扫频 + 缓慢衰减）
  thunder(delay = 1, volume = 1) {
    if (!this.running) return;
    const ctx = this.ctx,
      t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.brown;
    src.loop = true;
    const lp = this.filter("lowpass", 700, 0.5);
    lp.frequency.setValueAtTime(700, t);
    lp.frequency.exponentialRampToValueAtTime(110, t + 3.5);
    const g = this.gainNode(0);
    const v = Math.max(0.25, volume) * 0.55;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.08);
    g.gain.exponentialRampToValueAtTime(v * 0.35, t + 0.6);
    g.gain.linearRampToValueAtTime(v * 0.5, t + 1.1); // 第二次滚动
    g.gain.exponentialRampToValueAtTime(0.001, t + 4.5);
    chain(src, lp, g, this.master);
    src.start(t, Math.random() * 3);
    src.stop(t + 4.6);
  }

  stop() {
    this.on = false;
    if (!this.ctx) return;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    this.silentEl?.pause();
  }

  toggle() {
    this.on ? this.stop() : this.start();
    return this.on;
  }
}
