// 用 Web Audio 实时合成的环境音（无需音频文件），随季节、时刻、天气变化：
//   鸟鸣：清晨最多（春天尤其热闹）　蝉鸣：夏天白天　蟋蟀：夏秋的夜里　蛙鸣：春夏的夜里
//   风声：随季节和天气变大　雨声：随降水强度　雷声：闪电之后延迟传来

const SEASON_MIX = {
  spring: { wind: 0.22, windFreq: 420, cicada: 0, birds: 1, crickets: 0.2, frogs: 0.6 },
  summer: { wind: 0.25, windFreq: 420, cicada: 1, birds: 0.35, crickets: 0.7, frogs: 1 },
  autumn: { wind: 0.3, windFreq: 520, cicada: 0, birds: 0.25, crickets: 1, frogs: 0.1 },
  winter: { wind: 0.5, windFreq: 680, cicada: 0, birds: 0.1, crickets: 0, frogs: 0 },
};

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// 时刻曲线
const dayCurve = (h) => ss(7, 9.5, h) * (1 - ss(17.5, 19.5, h));                       // 白天
const nightCurve = (h) => Math.max(ss(19, 21, h), 1 - ss(4.5, 6, h));                   // 夜里
const morningCurve = (h) => ss(4.8, 6.2, h) * (1 - ss(8.5, 11, h)) + 0.25 * dayCurve(h); // 清晨鸟鸣最热闹

export class Ambience {
  constructor() {
    this.ctx = null; this.on = false; this.season = 'summer';
    this.env = { hour: 16, rain: 0, wind: 1 };
  }

  start() {
    if (this.ctx) {
      this.ctx.resume();
      this.master.gain.setTargetAtTime(0.5, this.ctx.currentTime, 0.4);
      this.on = true;
      this.apply();
      return;
    }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const master = (this.master = ctx.createGain());
    master.gain.value = 0;
    master.gain.setTargetAtTime(0.5, ctx.currentTime, 0.8);
    master.connect(ctx.destination);

    // 白噪声源
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    this.gain = gain;

    // ---------- 风：低通噪声 + 缓慢起伏 ----------
    this.windLP = ctx.createBiquadFilter(); this.windLP.type = 'lowpass'; this.windLP.frequency.value = 420;
    this.windGain = gain(0.25);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.12;
    const lfoG = gain(0.15);
    lfo.connect(lfoG).connect(this.windGain.gain); lfo.start();
    noise().connect(this.windLP).connect(this.windGain).connect(master);

    // ---------- 雨：高通噪声（沙沙声）+ 低频的雨幕 ----------
    const rhp = ctx.createBiquadFilter(); rhp.type = 'highpass'; rhp.frequency.value = 1800;
    const rlp = ctx.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 900;
    this.rainGain = gain(0);
    const hiss = gain(0.6), body = gain(0.5);
    noise().connect(rhp).connect(hiss).connect(this.rainGain);
    noise().connect(rlp).connect(body).connect(this.rainGain);
    this.rainGain.connect(master);

    // ---------- 蝉鸣：高频带通噪声，快速振幅调制，周期性起落 ----------
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 5200; bp.Q.value = 6;
    const am = gain(0);
    const trem = ctx.createOscillator(); trem.frequency.value = 38;
    const tremG = gain(0.05);
    trem.connect(tremG).connect(am.gain); trem.start();
    const swell = gain(0);
    this.cicadaGain = gain(0);
    noise().connect(bp).connect(am).connect(swell).connect(this.cicadaGain).connect(master);
    const cycle = () => {
      const t = ctx.currentTime;
      swell.gain.cancelScheduledValues(t);
      swell.gain.setTargetAtTime(0.9 + Math.random() * 0.6, t, 1.5);
      swell.gain.setTargetAtTime(0.15, t + 5 + Math.random() * 4, 1.8);
      setTimeout(cycle, (11 + Math.random() * 6) * 1000);
    };
    cycle();

    // ---------- 鸟鸣：几声上扬的短促啾啾 ----------
    this.birdGain = gain(0); this.birdGain.connect(master);
    const birds = () => {
      const level = this.levels?.birds ?? 0;
      if (level > 0.02 && this.on) {
        const t0 = ctx.currentTime + 0.05;
        const base = 2600 + Math.random() * 1600;
        const notes = 2 + Math.floor(Math.random() * 5);
        for (let i = 0; i < notes; i++) {
          const t = t0 + i * (0.09 + Math.random() * 0.05);
          const o = ctx.createOscillator(), g = gain(0);
          o.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.2), t);
          o.frequency.exponentialRampToValueAtTime(base * (1.3 + Math.random() * 0.4), t + 0.06);
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.05, t + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0005, t + 0.08);
          o.connect(g).connect(this.birdGain);
          o.start(t); o.stop(t + 0.1);
        }
      }
      setTimeout(birds, (1.2 + Math.random() * 3.5) * 1000 / Math.max(level, 0.3));
    };
    birds();

    // ---------- 蟋蟀：固定音高的“唧唧唧”三连 ----------
    this.cricketGain = gain(0); this.cricketGain.connect(master);
    const crickets = () => {
      if ((this.levels?.crickets ?? 0) > 0.02 && this.on) {
        const t0 = ctx.currentTime + 0.05;
        const f = 4300 + Math.random() * 600;
        for (let i = 0; i < 3; i++) {
          const t = t0 + i * 0.045;
          const o = ctx.createOscillator(), g = gain(0);
          o.frequency.value = f;
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.03, t + 0.006);
          g.gain.linearRampToValueAtTime(0, t + 0.028);
          o.connect(g).connect(this.cricketGain);
          o.start(t); o.stop(t + 0.04);
        }
      }
      setTimeout(crickets, 350 + Math.random() * 450);
    };
    crickets();

    // ---------- 蛙鸣：低沉的“呱呱”，锯齿波 + 快速振幅调制 + 带通 ----------
    this.frogGain = gain(0); this.frogGain.connect(master);
    const frogs = () => {
      if ((this.levels?.frogs ?? 0) > 0.02 && this.on) {
        const t0 = ctx.currentTime + 0.05;
        const f = 170 + Math.random() * 120;
        const croaks = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < croaks; i++) {
          const t = t0 + i * (0.22 + Math.random() * 0.08);
          const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
          const flt = ctx.createBiquadFilter(); flt.type = 'bandpass'; flt.frequency.value = f * 3; flt.Q.value = 3;
          const amp = gain(0);
          const mod = ctx.createOscillator(); mod.frequency.value = 28 + Math.random() * 10;
          const modG = gain(0.5);
          mod.connect(modG).connect(amp.gain);
          const env = gain(0);
          env.gain.setValueAtTime(0, t);
          env.gain.linearRampToValueAtTime(0.06, t + 0.02);
          env.gain.exponentialRampToValueAtTime(0.0005, t + 0.16);
          o.connect(flt).connect(amp).connect(env).connect(this.frogGain);
          o.start(t); o.stop(t + 0.18); mod.start(t); mod.stop(t + 0.18);
        }
      }
      setTimeout(frogs, 500 + Math.random() * 1400);
    };
    frogs();

    this.on = true;
    this.apply();
  }

  setSeason(season) { this.season = SEASON_MIX[season] ? season : 'summer'; this.apply(); }
  updateEnv(env) { this.env = { ...this.env, ...env }; this.apply(); }

  // 按季节 × 时刻 × 天气计算各层音量
  apply() {
    const m = SEASON_MIX[this.season], { hour: h, rain, wind } = this.env;
    const wet = Math.min(1, rain * 1.4);
    const snowing = this.season === 'winter';
    this.levels = {
      cicada: m.cicada * dayCurve(h) * (1 - wet),
      birds: m.birds * morningCurve(h) * (1 - wet * 0.9),
      crickets: m.crickets * nightCurve(h) * (1 - wet * 0.7),
      frogs: m.frogs * nightCurve(h) * (1 - wet * 0.3),
      wind: m.wind * (0.7 + 0.45 * wind),
      windFreq: m.windFreq + (wind - 1) * 180,
      rain: snowing ? 0 : rain * 0.9,
    };
    if (!this.ctx) return;
    const L = this.levels, t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(L.wind, t, 1.5);
    this.windLP.frequency.setTargetAtTime(L.windFreq, t, 1.5);
    this.rainGain.gain.setTargetAtTime(L.rain, t, 1.2);
    this.cicadaGain.gain.setTargetAtTime(L.cicada, t, 1.5);
    this.birdGain.gain.setTargetAtTime(L.birds, t, 1.5);
    this.cricketGain.gain.setTargetAtTime(L.crickets, t, 1.5);
    this.frogGain.gain.setTargetAtTime(L.frogs, t, 1.5);
  }

  // 雷声：先是一声闷响，再是长长的隆隆滚动（低通噪声 + 缓慢衰减）
  thunder(delay = 1, volume = 1) {
    if (!this.ctx || !this.on) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 3.5);
    const g = this.gain(0);
    const v = Math.max(0.2, volume) * 0.9;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.06);
    g.gain.exponentialRampToValueAtTime(v * 0.35, t + 0.6);
    g.gain.linearRampToValueAtTime(v * 0.5, t + 1.1);          // 第二次滚动
    g.gain.exponentialRampToValueAtTime(0.001, t + 4.5);
    src.connect(lp).connect(g).connect(this.master);
    src.start(t, Math.random()); src.stop(t + 4.6);
  }

  stop() {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    this.on = false;
  }

  toggle() { this.on ? this.stop() : this.start(); return this.on; }
}
