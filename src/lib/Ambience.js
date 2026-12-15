// 混合真实采样的 MP3 实景音频（public/audio/*.mp3）与物理滤波环境层：
//   - forest.mp3：真实林间鸟鸣与微风树叶声（清晨/白天为主，冬日转为低通寒风）
//   - beach.mp3：真实流水 / 水波底噪（近河/涉水时淡入溪流声；雨天升调叠作真实雨声质感）
//   - footsteps.mp3：真实录制的脚步瞬态切片，按脚下地面材质（草地/土路/柏油/卵石/涉水/雪地/冰面）实时塑形
//   - song.mp3：Summer Afternoon 田园原声背景音乐（日间晴朗柔声伴奏，暴风雨/深夜自然退居幕后）
//   - click1.mp3：清脆的界面按钮交互反馈音
//   - 辅助物理声场：带通噪声蝉鸣、窄带谐振蟋蟀、共振峰蛙鸣、低频滚雷（避免生硬电子正弦波）

const SEASON_MIX = {
  spring: { wind: 0.75, windFreq: 360, cicada: 0, birds: 1.0, crickets: 0.25, frogs: 0.55, song: 1.0 },
  summer: { wind: 0.70, windFreq: 350, cicada: 0.9, birds: 0.80, crickets: 0.80, frogs: 0.90, song: 1.0 },
  autumn: { wind: 0.95, windFreq: 420, cicada: 0, birds: 0.55, crickets: 1.0, frogs: 0.12, song: 0.92 },
  winter: { wind: 1.15, windFreq: 380, cicada: 0, birds: 0, crickets: 0, frogs: 0, song: 0.85 },
};

const MASTER = 0.82;
const AUDIO_NAMES = ['forest', 'footsteps', 'song', 'click1'];

const ss = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const dayCurve = (h) => ss(6.5, 9.0, h) * (1 - ss(17.5, 19.8, h));
const nightCurve = (h) => Math.max(ss(18.8, 20.8, h), 1 - ss(4.6, 6.2, h));
const morningCurve = (h) => ss(4.8, 6.4, h) * (1 - ss(8.8, 11.2, h)) + 0.45 * dayCurve(h);

const safe = (p) => {
  if (p && p.catch) p.catch(() => {});
};
const chain = (...nodes) => {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return nodes[nodes.length - 1];
};

function baseAudioUrl() {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  return `${base}audio/`;
}

// 预下载原始 MP3 ArrayBuffer（不触发 AudioContext，满足浏览器自动播放策略）
const rawAudioCache = new Map();
function preloadRawAudio() {
  if (typeof fetch === 'undefined') return;
  const dir = baseAudioUrl();
  for (const name of AUDIO_NAMES) {
    if (!rawAudioCache.has(name)) {
      rawAudioCache.set(
        name,
        fetch(`${dir}${name}.mp3`)
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .catch(() => null),
      );
    }
  }
}
if (typeof window !== 'undefined') preloadRawAudio();

// 扫描 footsteps.mp3 能量峰值，切分出真实每一步的瞬态起点时间点
function detectStepOffsets(buffer) {
  const ch = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const win = Math.max(1, Math.floor(sr * 0.035));
  const stepGap = Math.floor(sr * 0.28);
  const energies = [];
  let maxE = 0;
  for (let i = 0; i < ch.length - win; i += win) {
    let e = 0;
    for (let k = 0; k < win; k++) e += Math.abs(ch[i + k]);
    e /= win;
    energies.push({ idx: i, e });
    if (e > maxE) maxE = e;
  }
  const thresh = maxE * 0.36;
  const offsets = [];
  let lastIdx = -stepGap;
  for (let j = 1; j < energies.length - 1; j++) {
    const cur = energies[j];
    if (
      cur.e >= thresh &&
      cur.e >= energies[j - 1].e &&
      cur.e >= energies[j + 1].e &&
      cur.idx - lastIdx >= stepGap
    ) {
      offsets.push(Math.max(0, cur.idx / sr - 0.008));
      lastIdx = cur.idx;
    }
  }
  if (!offsets.length) {
    const dur = Math.max(0.25, buffer.duration - 0.25);
    const n = Math.max(2, Math.floor(dur / 0.35));
    for (let i = 0; i < n; i++) offsets.push((i / n) * dur);
  }
  return offsets;
}

function loopBuffer(ctx, seconds, gen) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const f = Math.floor(ctx.sampleRate * 0.05);
  const a = new Float32Array(n + f);
  gen(a);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = a[i];
  for (let i = 0; i < f; i++) {
    const k = i / f;
    d[i] = a[i] * k + a[n + i] * (1 - k);
  }
  return buf;
}

const pinkBuffer = (ctx, seconds) =>
  loopBuffer(ctx, seconds, (d) => {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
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

const brownBuffer = (ctx, seconds) =>
  loopBuffer(ctx, seconds, (d) => {
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
  });

function silentWavUrl() {
  const n = 800, b = new ArrayBuffer(44 + n), v = new DataView(b);
  const s = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  s(0, 'RIFF');
  v.setUint32(4, 36 + n, true);
  s(8, 'WAVE');
  s(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  s(36, 'data');
  v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}

export class Ambience {
  constructor() {
    this.ctx = null;
    this.on = false;
    this.season = 'summer';
    this.env = { hour: 16, rain: 0, wind: 1, riverNear: 0, frozen: false, overcast: 0, snow: 0 };
    this.samples = {};
    this.stepOffsets = [];
    this.decoded = false;
    this.pendingClick = false;
    this.timers = new Set();
    this.listenerAc = null;
    this.silentUrl = null;
    this.disposed = false;
  }

  get running() {
    return this.on && this.ctx && this.ctx.state === 'running';
  }

  start() {
    this.on = true;
    this.apply();
    if (!this.ctx) this.build();
    this.unlock();
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(MASTER, this.ctx.currentTime, 0.55);
    this.apply();
  }

  unlock() {
    const ctx = this.ctx;
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch {}
    if (ctx.state !== 'running') safe(ctx.resume());
    try {
      const s = ctx.createBufferSource();
      s.buffer = ctx.createBuffer(1, 1, 22050);
      s.connect(ctx.destination);
      s.start(0);
    } catch {}
    if (!navigator.audioSession && /iP(hone|ad|od)|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document) {
      if (!this.silentEl) {
        const a = (this.silentEl = document.createElement('audio'));
        this.silentUrl = silentWavUrl();
        a.src = this.silentUrl;
        a.loop = true;
        a.setAttribute('playsinline', '');
        a.setAttribute('x-webkit-airplay', 'deny');
      }
      safe(this.silentEl.play());
    }
  }

  build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    let ctx;
    try {
      ctx = new AC({ latencyHint: 'playback' });
    } catch {
      ctx = new AC();
    }
    this.ctx = ctx;
    const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const filter = (type, freq, q) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      if (q != null) f.Q.value = q;
      return f;
    };
    this.gainNode = gain;
    this.filter = filter;

    this.master = gain(0);
    const tame = filter('lowpass', 11000, 0.55);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -8;
    comp.knee.value = 10;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.35;
    chain(this.master, tame, comp, ctx.destination);

    this.pink = pinkBuffer(ctx, 5);
    this.brown = brownBuffer(ctx, 6);
    const loop = (buf, rate = 1, offset = null) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = rate;
      s.start(0, offset ?? Math.random() * buf.duration);
      return s;
    };

    // ---------- 1. 真实录音轨：林间鸟鸣、田园背景音乐、脚步与点击；以及轻柔溪水（仅近河未结冰时响） ----------
    this.forestLP = filter('lowpass', 9000, 0.5);
    this.forestGain = gain(0);
    chain(this.forestLP, this.forestGain, this.master);

    this.streamGain = gain(0);
    const brookLfo = ctx.createOscillator();
    brookLfo.frequency.value = 0.27;
    const brookLfoG = gain(0.18);
    const brookMod = gain(0.82);
    chain(brookLfo, brookLfoG, brookMod.gain);
    brookLfo.start();
    chain(loop(this.brown, 1.0), filter('lowpass', 480, 0.5), brookMod);
    chain(loop(this.pink, 1.0), filter('bandpass', 1080, 1.25), brookMod);
    chain(brookMod, this.streamGain, this.master);

    this.songGain = gain(0);
    this.songGain.connect(this.master);

    preloadRawAudio();
    Promise.all(
      AUDIO_NAMES.map(async (name) => {
        const raw = await rawAudioCache.get(name);
        if (!raw) return null;
        try {
          const decoded = await ctx.decodeAudioData(raw.slice(0));
          this.samples[name] = decoded;
          return decoded;
        } catch {
          return null;
        }
      }),
    ).then(() => {
      this.decoded = true;
      if (this.samples.forest) {
        const fs = loop(this.samples.forest, 1);
        fs.connect(this.forestLP);
      }
      if (this.samples.song) {
        // 背景音乐从开头轻柔淡入，避免从曲中突兀切入
        const ssSrc = loop(this.samples.song, 1, 0);
        ssSrc.connect(this.songGain);
      }
      if (this.samples.footsteps) {
        this.stepOffsets = detectStepOffsets(this.samples.footsteps);
      }
      if (this.pendingClick) {
        this.pendingClick = false;
        this.playClick();
      }
      this.apply();
    });

    // ---------- 2. 风：棕噪声 + 两级低通 + 随机阵风 ----------
    this.windLP = filter('lowpass', 360, 0.45);
    const windLP2 = filter('lowpass', 850, 0.35);
    this.gust = gain(0.5);
    this.windGain = gain(0);
    chain(loop(this.brown), this.windLP, windLP2, this.gust, this.windGain, this.master);
    const gusts = () => {
      if (this.running) {
        const t = ctx.currentTime, w = this.env.wind;
        this.gust.gain.setTargetAtTime(0.32 + Math.random() * (0.45 + 0.42 * w), t, 0.9 + Math.random() * 1.4);
        this.windLP.frequency.setTargetAtTime((this.levels?.windFreq ?? 360) * (0.78 + Math.random() * 0.55), t, 1.2);
      }
      this.later(gusts, 1500 + Math.random() * 2400);
    };
    gusts();

    // ---------- 3. 雨：粉噪声雨幕 + 棕噪声低频雨底 + 轻柔雨滴拍打（冬季降雪时静音） ----------
    this.rainGain = gain(0);
    chain(loop(this.pink), filter('highpass', 520, 0.5), filter('lowpass', 3900, 0.5), this.rainGain, this.master);
    chain(loop(this.brown), filter('bandpass', 310, 0.8), gain(0.55), this.rainGain);
    this.dropGain = gain(0);
    this.dropGain.connect(this.master);
    const drops = () => {
      const r = this.levels?.rain ?? 0;
      if (this.running && r > 0.04) {
        const n = 1 + Math.floor(Math.random() * 2);
        for (let i = 0; i < n; i++) {
          const t = ctx.currentTime + 0.02 + Math.random() * 0.24;
          const src = ctx.createBufferSource();
          src.buffer = this.pink;
          const bp = filter('bandpass', 1400 + Math.random() * 1800, 2.8);
          const g = gain(0);
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.018, t + 0.002);
          g.gain.exponentialRampToValueAtTime(0.0004, t + 0.036);
          chain(src, bp, g, this.dropGain);
          src.start(t, Math.random() * 3.5);
          src.stop(t + 0.05);
        }
      }
      this.later(drops, 120 + (Math.random() * 300) / Math.max(r * 2.5, 0.25));
    };
    drops();

    // ---------- 4. 蝉鸣：双路窄带共振过滤噪声 + 自然双频振幅抖动（树梢真实蝉群声） ----------
    const cicAm = gain(0.5);
    const cicLfo1 = ctx.createOscillator();
    cicLfo1.frequency.value = 14.5;
    const cicLfo1G = gain(0.28);
    chain(cicLfo1, cicLfo1G, cicAm.gain);
    cicLfo1.start();
    const cicLfo2 = ctx.createOscillator();
    cicLfo2.frequency.value = 39;
    const cicLfo2G = gain(0.22);
    chain(cicLfo2, cicLfo2G, cicAm.gain);
    cicLfo2.start();

    const cicNoiseA = loop(this.pink, 1.0);
    const cicNoiseB = loop(this.pink, 1.15);
    chain(cicNoiseA, filter('bandpass', 4400, 4.2), cicAm);
    chain(cicNoiseB, filter('bandpass', 5850, 5.2), cicAm);

    const cicSwell = gain(0);
    this.cicadaGain = gain(0);
    chain(cicAm, filter('lowpass', 7200, 0.5), cicSwell, this.cicadaGain, this.master);
    const cicCycle = () => {
      if (this.running) {
        const t = ctx.currentTime;
        cicSwell.gain.cancelScheduledValues(t);
        cicSwell.gain.setTargetAtTime(0.75 + Math.random() * 0.25, t, 1.4);
        cicSwell.gain.setTargetAtTime(0.12, t + 5 + Math.random() * 4, 1.8);
      }
      this.later(cicCycle, (10 + Math.random() * 6) * 1000);
    };
    cicCycle();

    // ---------- 5. 蟋蟀：高 Q 值窄带噪声谐振微脉冲（避免生硬电子哔哔声） ----------
    this.cricketGain = gain(0);
    this.cricketGain.connect(this.master);
    const crickets = () => {
      if ((this.levels?.crickets ?? 0) > 0.02 && this.running) {
        const t0 = ctx.currentTime + 0.04;
        const baseF = 4150 + Math.random() * 550;
        const hits = 3 + Math.floor(Math.random() * 2);
        for (let i = 0; i < hits; i++) {
          const t = t0 + i * 0.044;
          const src = ctx.createBufferSource();
          src.buffer = this.pink;
          const bp = filter('bandpass', baseF, 16);
          const g = gain(0);
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.055, t + 0.005);
          g.gain.exponentialRampToValueAtTime(0.0005, t + 0.032);
          chain(src, bp, g, this.cricketGain);
          src.start(t, Math.random() * 3.5);
          src.stop(t + 0.045);
        }
      }
      this.later(crickets, 650 + Math.random() * 1100);
    };
    crickets();

    // ---------- 6. 蛙鸣：轻柔远处田塘双共振峰蛙声（避免生硬响亮的合成器锯齿音） ----------
    this.frogGain = gain(0);
    this.frogGain.connect(this.master);
    const frogs = () => {
      if ((this.levels?.frogs ?? 0) > 0.02 && this.running) {
        const t0 = ctx.currentTime + 0.04;
        const f0 = 140 + Math.random() * 45;
        const croaks = 1 + Math.floor(Math.random() * 2);
        for (let i = 0; i < croaks; i++) {
          const t = t0 + i * (0.32 + Math.random() * 0.14);
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.setValueAtTime(f0, t);
          o.frequency.exponentialRampToValueAtTime(f0 * 0.78, t + 0.16);
          const f1 = filter('bandpass', 300 + Math.random() * 45, 3.6);
          const f2 = filter('bandpass', 860 + Math.random() * 110, 4.2);
          const breath = ctx.createBufferSource();
          breath.buffer = this.brown;
          const bf = filter('bandpass', 520, 2.2);
          const env = gain(0);
          env.gain.setValueAtTime(0, t);
          env.gain.linearRampToValueAtTime(0.042, t + 0.035);
          env.gain.exponentialRampToValueAtTime(0.0004, t + 0.19);
          o.connect(f1); o.connect(f2);
          f1.connect(env); f2.connect(env);
          chain(breath, bf, env);
          env.connect(this.frogGain);
          o.start(t); o.stop(t + 0.21);
          breath.start(t, Math.random() * 4); breath.stop(t + 0.21);
        }
      }
      this.later(frogs, 1600 + Math.random() * 2400);
    };
    frogs();

    // ---------- 7. 后台切出暂停 / 返回恢复 ----------
    const wake = () => {
      if (this.on && !this.disposed && ctx.state !== 'running') this.unlock();
    };
    this.listenerAc = new AbortController();
    const sig = this.listenerAc.signal;
    document.addEventListener('visibilitychange', () => {
      if (this.disposed) return;
      if (document.hidden) {
        if (ctx.state === 'running') safe(ctx.suspend());
        this.silentEl?.pause();
      } else wake();
    }, { signal: sig });
    window.addEventListener('pageshow', wake, { signal: sig });
    ['touchend', 'pointerup', 'keydown'].forEach((e) => window.addEventListener(e, wake, { passive: true, signal: sig }));
    ctx.onstatechange = () => {
      if (!this.disposed && ctx.state === 'interrupted' && this.on && !document.hidden) this.later(wake, 500);
    };
  }

  later(fn, ms) {
    if (this.disposed) return;
    const id = setTimeout(() => {
      this.timers.delete(id);
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(id);
  }

  setSeason(season) {
    this.season = SEASON_MIX[season] ? season : 'summer';
    this.apply();
  }

  updateEnv(env) {
    this.env = { ...this.env, ...env };
    this.apply();
  }

  playClick() {
    if (!this.on) return;
    if (!this.samples.click1) {
      if (!this.decoded) this.pendingClick = true;
      return;
    }
    if (!this.running) return;
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.samples.click1;
    const g = this.gainNode(0.22);
    chain(s, g, this.master);
    s.start(ctx.currentTime);
  }

  apply() {
    const m = SEASON_MIX[this.season];
    const { hour: h, rain, wind, riverNear = 0, frozen = false, overcast = 0, snow } = this.env;
    const snowMix = Math.min(1, Math.max(0, snow ?? (this.season === 'winter' ? 1 : 0)));
    const activeFactor = 1 - snowMix;
    const wet = Math.min(1, rain * 1.4) * activeFactor;
    const day = dayCurve(h);
    const night = nightCurve(h);
    const morn = morningCurve(h);
    const clearDay = Math.max(0, 1 - night) * Math.max(0, 1 - wet * 1.15);

    this.levels = {
      forest: m.birds * (0.14 + 0.18 * morn) * clearDay * activeFactor,
      forestFreq: Math.max(1600, 9000 - wet * 4500 - snowMix * 3200),
      stream: frozen ? 0 : Math.pow(riverNear, 1.35) * 0.14 * (1 - 0.35 * wet),
      song: m.song * (0.11 * day + 0.08) * (1 - wet * 0.42) * (1 - overcast * 0.18),
      cicada: 0.048 * m.cicada * day * (1 - wet) * Math.max(0.15, 1 - overcast * 0.7) * activeFactor,
      crickets: 0.13 * m.crickets * night * (1 - wet * 0.75) * activeFactor,
      frogs: 0.16 * m.frogs * night * (1 - wet * 0.45) * activeFactor * (0.35 + 0.65 * riverNear),
      wind: 0.065 * m.wind * (0.45 + 0.55 * wind) * (snowMix > 0.5 ? 1.08 : 1 - 0.2 * wet),
      windFreq: m.windFreq + (wind - 1) * 140,
      rain: 0.20 * rain * activeFactor,
    };

    if (!this.ctx) return;
    const L = this.levels;
    const t = this.ctx.currentTime;
    this.forestGain.gain.setTargetAtTime(L.forest, t, 1.5);
    this.forestLP.frequency.setTargetAtTime(L.forestFreq, t, 1.5);
    this.streamGain.gain.setTargetAtTime(L.stream, t, 1.0);
    this.songGain.gain.setTargetAtTime(L.song, t, 1.8);
    this.windGain.gain.setTargetAtTime(L.wind, t, 1.5);
    this.rainGain.gain.setTargetAtTime(L.rain, t, 1.2);
    this.dropGain.gain.setTargetAtTime(Math.min(0.9, L.rain * 2.2), t, 1.2);
    this.cicadaGain.gain.setTargetAtTime(L.cicada, t, 1.5);
    this.cricketGain.gain.setTargetAtTime(L.crickets, t, 1.5);
    this.frogGain.gain.setTargetAtTime(L.frogs, t, 1.5);
  }

  // ---------- 真实录音声脚印塑形 ----------
  footstep(kind = 'grass', k = 1) {
    if (!this.running || !this.pink) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.004;
    const r = () => Math.random();
    const vol = 0.13 * Math.min(1.5, k) * (0.88 + r() * 0.24);

    // 从真实 footsteps.mp3 中截取单个干净脚步瞬态，按地面质感做柔和 EQ 与包络塑形
    const realStep = (gainMul, type = 'allpass', freq = 1000, q = 0.7, rate = 1.0, dur = 0.15) => {
      const buf = this.samples.footsteps;
      if (!buf || !this.stepOffsets.length) return false;
      const off = this.stepOffsets[Math.floor(r() * this.stepOffsets.length)];
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate * (0.94 + r() * 0.12);
      const flt = this.filter(type, freq, q);
      const g = this.gainNode(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol * gainMul, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
      chain(src, flt, g, this.master);
      src.start(t, off, dur + 0.02);
      return true;
    };

    const burst = (buf, type, freq, q, a, d, v, at = t) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const f = this.filter(type, freq, q);
      const g = this.gainNode(0);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(v, at + a);
      g.gain.exponentialRampToValueAtTime(0.0005, at + a + d);
      chain(src, f, g, this.master);
      src.start(at, r() * Math.max(0.1, buf.duration - 1));
      src.stop(at + a + d + 0.05);
      return f;
    };

    const grains = (n, span, fLo, fHi, d, v) => {
      for (let i = 0; i < n; i++) {
        const at = t + r() * span;
        burst(this.pink, 'bandpass', fLo + r() * (fHi - fLo), 4, 0.002, d * (0.6 + r() * 0.8), v * (0.5 + r() * 0.6), at);
      }
    };

    switch (kind) {
      case 'water': {
        realStep(0.55, 'lowpass', 620, 0.7, 0.92, 0.12);
        const splashF = burst(this.pink, 'bandpass', 580 + r() * 200, 1.4, 0.012, 0.18, vol * 0.95);
        splashF.frequency.exponentialRampToValueAtTime(1600 + r() * 400, t + 0.14);
        grains(2 + Math.floor(r() * 2), 0.14, 1500, 3000, 0.025, vol * 0.32);
        break;
      }
      case 'asphalt':
        realStep(1.05, 'highshelf', 1500, 0.7, 1.06, 0.13);
        break;
      case 'pebble':
        realStep(0.90, 'highpass', 340, 0.7, 1.03, 0.14);
        grains(2 + Math.floor(r() * 2), 0.06, 1800, 4200, 0.018, vol * 0.45);
        break;
      case 'snow':
        realStep(0.55, 'lowpass', 640, 0.7, 0.88, 0.14);
        burst(this.pink, 'bandpass', 1050 + r() * 350, 1.8, 0.010, 0.085, vol * 0.62);
        break;
      case 'ice':
        realStep(0.95, 'highpass', 980, 0.8, 1.14, 0.12);
        burst(this.pink, 'bandpass', 2200 + r() * 600, 3.0, 0.001, 0.035, vol * 0.25);
        break;
      case 'dirt':
        realStep(0.95, 'lowpass', 1400, 0.7, 0.94, 0.15);
        break;
      default:
        // 草地 / 田埂：柔和草叶脚步瞬态
        if (!realStep(0.95, 'lowpass', 2600, 0.6, 1.0, 0.15)) {
          burst(this.pink, 'bandpass', 1300 + r() * 700, 0.9, 0.012, 0.08, vol);
        }
    }
  }

  // 雷声：近处炸响 + 多重低频滚雷回响（冬季降雪时不触发）
  thunder(delay = 1, volume = 1) {
    if (!this.running || this.season === 'winter' || (this.env.snow ?? 0) > 0.5) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const v = Math.max(0.25, volume) * 0.65;

    // 初始闷响撕裂声
    const crack = ctx.createBufferSource();
    crack.buffer = this.pink;
    const cbp = this.filter('bandpass', 420, 0.8);
    cbp.frequency.exponentialRampToValueAtTime(110, t + 0.6);
    const cg = this.gainNode(0);
    cg.gain.setValueAtTime(0, t);
    cg.gain.linearRampToValueAtTime(v * 0.75, t + 0.03);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    chain(crack, cbp, cg, this.master);
    crack.start(t, Math.random() * 2);
    crack.stop(t + 1.0);

    // 持续深沉滚雷
    const src = ctx.createBufferSource();
    src.buffer = this.brown;
    src.loop = true;
    const lp = this.filter('lowpass', 580, 0.55);
    lp.frequency.setValueAtTime(580, t);
    lp.frequency.exponentialRampToValueAtTime(95, t + 3.8);
    const g = this.gainNode(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.12);
    g.gain.exponentialRampToValueAtTime(v * 0.35, t + 0.7);
    g.gain.linearRampToValueAtTime(v * 0.48, t + 1.35);
    g.gain.exponentialRampToValueAtTime(0.001, t + 4.8);
    chain(src, lp, g, this.master);
    src.start(t, Math.random() * 3);
    src.stop(t + 4.9);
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

  dispose() {
    this.disposed = true;
    this.on = false;
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    this.listenerAc?.abort();
    this.listenerAc = null;
    this.silentEl?.pause();
    if (this.silentUrl) {
      URL.revokeObjectURL(this.silentUrl);
      this.silentUrl = null;
    }
    if (this.ctx) {
      this.ctx.onstatechange = null;
      safe(this.ctx.close());
      this.ctx = null;
    }
  }
}
