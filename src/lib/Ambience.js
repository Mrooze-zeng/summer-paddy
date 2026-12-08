// 用 Web Audio 实时合成的环境音（无需音频文件），随季节变化：
// 春：鸟鸣　夏：蝉鸣　秋：蟋蟀　冬：更大更冷的风声
const MIX = {
  spring: { wind: 0.22, windFreq: 420, cicada: 0, birds: 1, crickets: 0 },
  summer: { wind: 0.25, windFreq: 420, cicada: 1, birds: 0.15, crickets: 0 },
  autumn: { wind: 0.3, windFreq: 520, cicada: 0, birds: 0.1, crickets: 1 },
  winter: { wind: 0.55, windFreq: 700, cicada: 0, birds: 0, crickets: 0 },
};

export class Ambience {
  constructor() { this.ctx = null; this.on = false; this.season = 'summer'; }

  start() {
    if (this.ctx) {
      this.ctx.resume();
      this.master.gain.setTargetAtTime(0.5, this.ctx.currentTime, 0.4);
      this.on = true;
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
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };

    // ---------- 风：低通噪声 + 缓慢起伏 ----------
    this.windLP = ctx.createBiquadFilter(); this.windLP.type = 'lowpass'; this.windLP.frequency.value = 420;
    this.windGain = gain(0.25);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.12;
    const lfoG = gain(0.15);
    lfo.connect(lfoG).connect(this.windGain.gain); lfo.start();
    noise().connect(this.windLP).connect(this.windGain).connect(master);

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
    this.birdGain = gain(0);
    this.birdGain.connect(master);
    const birds = () => {
      const level = MIX[this.season].birds;
      if (level > 0.01 && this.on) {
        const t0 = ctx.currentTime + 0.05;
        const base = 2600 + Math.random() * 1600;
        const notes = 2 + Math.floor(Math.random() * 5);
        for (let i = 0; i < notes; i++) {
          const t = t0 + i * (0.09 + Math.random() * 0.05);
          const o = ctx.createOscillator(), g = gain(0);
          o.type = 'sine';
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
    this.cricketGain = gain(0);
    this.cricketGain.connect(master);
    const crickets = () => {
      if (MIX[this.season].crickets > 0.01 && this.on) {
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

    this.on = true;
    this.setSeason(this.season);
  }

  setSeason(season) {
    this.season = MIX[season] ? season : 'summer';
    if (!this.ctx) return;
    const m = MIX[this.season], t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(m.wind, t, 1.5);
    this.windLP.frequency.setTargetAtTime(m.windFreq, t, 1.5);
    this.cicadaGain.gain.setTargetAtTime(m.cicada, t, 1.5);
    this.birdGain.gain.setTargetAtTime(m.birds, t, 1.5);
    this.cricketGain.gain.setTargetAtTime(m.crickets, t, 1.5);
  }

  stop() {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    this.on = false;
  }

  toggle() { this.on ? this.stop() : this.start(); return this.on; }
}
