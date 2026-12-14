// 混合真实采样的 MP3 实景音频（public/audio/*.mp3）与物理滤波环境层：
//   - forest.mp3：真实林间鸟鸣与微风树叶声（清晨/白天为主，冬日转为低通寒风）
//   - beach.mp3：真实流水 / 水波底噪（近河/涉水时淡入溪流声；雨天升调叠作真实雨声质感）
//   - footsteps.mp3：真实录制的脚步瞬态切片，按脚下地面材质（草地/土路/柏油/卵石/涉水/雪地/冰面）实时塑形
//   - song.mp3：Summer Afternoon 田园原声背景音乐（日间晴朗柔声伴奏，暴风雨/深夜自然退居幕后）
//   - click1.mp3：清脆的界面按钮交互反馈音
//   - 辅助物理声场：带通噪声蝉鸣、窄带谐振蟋蟀、共振峰蛙鸣、低频滚雷（避免生硬电子正弦波）

const SEASON_MIX = {
  spring: { wind: 0.75, windFreq: 360, cicada: 0, birds: 1.0, crickets: 0.25, frogs: 0.65, song: 1.0 },
  summer: { wind: 0.70, windFreq: 350, cicada: 0.9, birds: 0.75, crickets: 0.75, frogs: 1.0, song: 1.0 },
  autumn: { wind: 0.95, windFreq: 420, cicada: 0, birds: 0.55, crickets: 1.0, frogs: 0.15, song: 0.9 },
  winter: { wind: 1.30, windFreq: 500, cicada: 0, birds: 0.18, crickets: 0, frogs: 0, song: 0.8 },
};

const MASTER = 0.82;
const AUDIO_NAMES = ['forest', 'beach', 'footsteps', 'song', 'click1'];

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
  const win = Math.max(1, Math.floor(sr * 0.04));
  const stepGap = Math.floor(sr * 0.24);
  const energies = [];
  let maxE = 0;
  for (let i = 0; i < ch.length - win; i += win) {
    let e = 0;
    for (let k = 0; k < win; k++) e += Math.abs(ch[i + k]);
    e /= win;
    energies.push({ idx: i, e });
    if (e > maxE) maxE = e;
  }
  const thresh = maxE * 0.35;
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
      offsets.push(Math.max(0, cur.idx / sr - 0.015));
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
    this.env = { hour: 16, rain: 0, wind: 1, riverNear: 0, frozen: false, overcast: 0 };
    this.samples = {};
    this.stepOffsets = [];
    this.decoded = false;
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
        a.src = silentWavUrl();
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
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    comp.attack.value = 0.008;
    comp.release.value = 0.35;
    chain(this.master, tame, comp, ctx.destination);

    this.pink = pinkBuffer(ctx, 5);
    this.brown = brownBuffer(ctx, 6);
    const loop = (buf, rate = 1) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = rate;
      s.start(0, Math.random() * buf.duration);
      return s;
    };

    // ---------- 1. 真实录音轨：林间鸟鸣、流水、田园背景音乐、脚步与点击 ----------
    this.forestLP = filter('lowpass', 9000, 0.5);
    this.forestGain = gain(0);
    chain(this.forestLP, this.forestGain, this.master);

    this.streamLP = filter('lowpass', 1800, 0.5);
    this.streamGain = gain(0);
    chain(this.streamLP, this.streamGain, this.master);

    this.rainSampleHP = filter('highpass', 720, 0.6);
    this.rainSampleLP = filter('lowpass', 6200, 0.5);
    this.rainSampleGain = gain(0);
    chain(this.rainSampleHP, this.rainSampleLP, this.rainSampleGain, this.master);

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
      if (this.samples.beach) {
        const bs = loop(this.samples.beach, 0.96);
        bs.connect(this.streamLP);
        const rs = loop(this.samples.beach, 1.32);
        rs.connect(this.rainSampleHP);
      }
      if (this.samples.song) {
        const ssSrc = loop(this.samples.song, 1);
        ssSrc.connect(this.songGain);
      }
      if (this.samples.footsteps) {
        this.stepOffsets = detectStepOffsets(this.samples.footsteps);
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

    // ---------- 3. 雨：真实水流高频底噪 + 粉噪声雨幕 + 细碎水滴拍打叶面 ----------
    this.rainGain = gain(0);
    chain(loop(this.pink), filter('highpass', 580, 0.5), filter('lowpass', 4800, 0.5), this.rainGain, this.master);
    this.dropGain = gain(0);
    this.dropGain.connect(this.master);
    const drops = () => {
      const r = this.levels?.rain ?? 0;
      if (this.running && r > 0.1) {
        const n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) {
          const t = ctx.currentTime + 0.02 + Math.random() * 0.24;
          const src = ctx.createBufferSource();
          src.buffer = this.pink;
          const bp = filter('bandpass', 1800 + Math.random() * 2600, 3.2);
          const g = gain(0);
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.032, t + 0.002);
          g.gain.exponentialRampToValueAtTime(0.0004, t + 0.038);
          chain(src, bp, g, this.dropGain);
          src.start(t, Math.random() * 3.5);
          src.stop(t + 0.05);
        }
      }
      this.later(drops, 110 + (Math.random() * 320) / Math.max(r, 0.25));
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
          g.gain.linearRampToValueAtTime(0.085, t + 0.005);
          g.gain.exponentialRampToValueAtTime(0.0005, t + 0.032);
          chain(src, bp, g, this.cricketGain);
          src.start(t, Math.random() * 3.5);
          src.stop(t + 0.045);
        }
      }
      this.later(crickets, 420 + Math.random() * 750);
    };
    crickets();

    // ---------- 6. 蛙鸣：双共振峰声囊滤波（380Hz + 1080Hz） ----------
    this.frogGain = gain(0);
    this.frogGain.connect(this.master);
    const frogs = () => {
      if ((this.levels?.frogs ?? 0) > 0.02 && this.running) {
        const t0 = ctx.currentTime + 0.04;
        const f0 = 195 + Math.random() * 65;
        const croaks = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < croaks; i++) {
          const t = t0 + i * (0.24 + Math.random() * 0.1);
          const o = ctx.createOscillator();
          o.type = 'triangle';
          o.frequency.setValueAtTime(f0, t);
          o.frequency.exponentialRampToValueAtTime(f0 * 0.68, t + 0.14);
          const f1 = filter('bandpass', 380 + Math.random() * 60, 4.2);
          const f2 = filter('bandpass', 1080 + Math.random() * 140, 4.8);
          const breath = ctx.createBufferSource();
          breath.buffer = this.brown;
          const bf = filter('bandpass', 600, 2.5);
          const env = gain(0);
          env.gain.setValueAtTime(0, t);
          env.gain.linearRampToValueAtTime(0.065, t + 0.025);
          env.gain.exponentialRampToValueAtTime(0.0005, t + 0.16);
          o.connect(f1); o.connect(f2);
          f1.connect(env); f2.connect(env);
          chain(breath, bf, env);
          env.connect(this.frogGain);
          o.start(t); o.stop(t + 0.18);
          breath.start(t, Math.random() * 4); breath.stop(t + 0.18);
        }
      }
      this.later(frogs, 750 + Math.random() * 1700);
    };
    frogs();

    // ---------- 7. 后台切出暂停 / 返回恢复 ----------
    const wake = () => {
      if (this.on && ctx.state !== 'running') this.unlock();
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (ctx.state === 'running') safe(ctx.suspend());
        this.silentEl?.pause();
      } else wake();
    });
    window.addEventListener('pageshow', wake);
    ['touchend', 'pointerup', 'keydown'].forEach((e) => window.addEventListener(e, wake, { passive: true }));
    ctx.onstatechange = () => {
      if (ctx.state === 'interrupted' && this.on && !document.hidden) setTimeout(wake, 500);
    };
  }

  later(fn, ms) {
    setTimeout(fn, ms);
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
    if (!this.running || !this.samples.click1) return;
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.samples.click1;
    const g = this.gainNode(0.24);
    chain(s, g, this.master);
    s.start(ctx.currentTime);
  }

  apply() {
    const m = SEASON_MIX[this.season];
    const { hour: h, rain, wind, riverNear = 0, frozen = false, overcast = 0 } = this.env;
    const wet = Math.min(1, rain * 1.4);
    const snowing = this.season === 'winter';
    const day = dayCurve(h);
    const morn = morningCurve(h);

    this.levels = {
      forest: (0.28 + 0.24 * m.birds * morn) * (1 - wet * 0.65) * (1 - 0.55 * nightCurve(h)),
      forestFreq: snowing ? 1800 : (9500 - wet * 5000),
      stream: frozen ? 0 : (0.04 + 0.16 * riverNear) * (1 - 0.35 * wet),
      rainSample: snowing ? 0 : 0.24 * rain,
      song: m.song * (0.14 * day + 0.05) * (1 - wet * 0.45) * (1 - overcast * 0.25),
      cicada: 0.08 * m.cicada * day * (1 - wet),
      crickets: 0.26 * m.crickets * nightCurve(h) * (1 - wet * 0.7),
      frogs: 0.65 * m.frogs * nightCurve(h) * (1 - wet * 0.3),
      wind: 0.10 * m.wind * (0.48 + 0.52 * wind) * (snowing ? 1 : 1 - 0.3 * wet),
      windFreq: m.windFreq + (wind - 1) * 160,
      rain: snowing ? 0 : 0.26 * rain,
    };

    if (!this.ctx) return;
    const L = this.levels;
    const t = this.ctx.currentTime;
    this.forestGain.gain.setTargetAtTime(L.forest, t, 1.5);
    this.forestLP.frequency.setTargetAtTime(L.forestFreq, t, 1.5);
    this.streamGain.gain.setTargetAtTime(L.stream, t, 1.2);
    this.rainSampleGain.gain.setTargetAtTime(L.rainSample, t, 1.2);
    this.songGain.gain.setTargetAtTime(L.song, t, 1.8);
    this.windGain.gain.setTargetAtTime(L.wind, t, 1.5);
    this.rainGain.gain.setTargetAtTime(L.rain, t, 1.2);
    this.dropGain.gain.setTargetAtTime(Math.min(1, L.rain * 2.5), t, 1.2);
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
    const vol = 0.28 * k * (0.85 + r() * 0.3);

    // 从真实 footsteps.mp3 中抽取一个脚步瞬态，并按地面质感做 EQ 塑形
    const realStep = (gainMul, type = 'allpass', freq = 1000, q = 0.7, rate = 1.0, dur = 0.22) => {
      const buf = this.samples.footsteps;
      if (!buf || !this.stepOffsets.length) return false;
      const off = this.stepOffsets[Math.floor(r() * this.stepOffsets.length)];
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate * (0.93 + r() * 0.14);
      const flt = this.filter(type, freq, q);
      const g = this.gainNode(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol * gainMul, t + 0.008);
      g.gain.setValueAtTime(vol * gainMul, t + dur * 0.55);
      g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
      chain(src, flt, g, this.master);
      src.start(t, off, dur + 0.04);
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
        realStep(0.55, 'lowpass', 650, 0.7, 0.9, 0.16);
        if (this.samples.beach) {
          const splash = ctx.createBufferSource();
          splash.buffer = this.samples.beach;
          splash.playbackRate.value = 1.4 + r() * 0.3;
          const bp = this.filter('bandpass', 950, 1.1);
          bp.frequency.exponentialRampToValueAtTime(2400 + r() * 700, t + 0.18);
          const sg = this.gainNode(0);
          sg.gain.setValueAtTime(0, t);
          sg.gain.linearRampToValueAtTime(vol * 1.45, t + 0.02);
          sg.gain.exponentialRampToValueAtTime(0.0005, t + 0.28);
          chain(splash, bp, sg, this.master);
          splash.start(t, r() * Math.max(0.5, this.samples.beach.duration - 1), 0.32);
        }
        grains(3 + Math.floor(r() * 3), 0.22, 2200, 4200, 0.03, vol * 0.55);
        break;
      }
      case 'asphalt':
        realStep(1.25, 'highshelf', 1600, 0.7, 1.08, 0.16);
        if (k > 1.1) burst(this.pink, 'bandpass', 2800, 1.2, 0.008, 0.055, vol * 0.32);
        break;
      case 'pebble':
        realStep(0.95, 'highpass', 320, 0.7, 1.04, 0.18);
        grains(5 + Math.floor(r() * 4), 0.08, 1800, 4600, 0.024, vol * 1.05);
        break;
      case 'snow':
        realStep(0.70, 'lowpass', 820, 0.7, 0.88, 0.20);
        grains(8 + Math.floor(r() * 5), 0.13, 1200, 3200, 0.02, vol * 0.88);
        break;
      case 'ice':
        realStep(1.15, 'highpass', 1100, 0.8, 1.16, 0.14);
        burst(this.pink, 'bandpass', 2600 + r() * 800, 3.5, 0.001, 0.045, vol * 0.45);
        break;
      case 'dirt':
        realStep(1.15, 'lowpass', 1550, 0.7, 0.94, 0.20);
        break;
      default:
        // 草地：直接采用真实 footsteps.mp3 录音声
        if (!realStep(1.25, 'lowpass', 3800, 0.6, 1.0, 0.22)) {
          burst(this.pink, 'bandpass', 1400 + r() * 1000, 0.9, 0.015, 0.09, vol);
        }
    }
  }

  // 雷声：近处炸响 + 多重低频滚雷回响
  thunder(delay = 1, volume = 1) {
    if (!this.running) return;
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
}
