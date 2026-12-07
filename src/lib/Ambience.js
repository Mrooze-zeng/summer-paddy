// 用 Web Audio 实时合成的环境音：风声 + 远处的蝉鸣（无需音频文件）
export class Ambience {
  constructor() { this.ctx = null; this.on = false; }

  start() {
    if (this.ctx) { this.ctx.resume(); this.master.gain.setTargetAtTime(0.5, this.ctx.currentTime, 0.4); this.on = true; return; }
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

    // 风：低通噪声 + 缓慢起伏
    const wind = noise();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const wg = ctx.createGain(); wg.gain.value = 0.25;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.12;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.15;
    lfo.connect(lfoG).connect(wg.gain); lfo.start();
    wind.connect(lp).connect(wg).connect(master);

    // 蝉鸣：高频带通噪声，快速振幅调制，周期性起落
    const cic = noise();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 5200; bp.Q.value = 6;
    const am = ctx.createGain(); am.gain.value = 0;
    const trem = ctx.createOscillator(); trem.frequency.value = 38;
    const tremG = ctx.createGain(); tremG.gain.value = 0.05;
    trem.connect(tremG).connect(am.gain); trem.start();
    const swell = ctx.createGain(); swell.gain.value = 0.0;
    cic.connect(bp).connect(am).connect(swell).connect(master);
    const cycle = () => {
      const t = ctx.currentTime;
      swell.gain.cancelScheduledValues(t);
      swell.gain.setTargetAtTime(0.9 + Math.random() * 0.6, t, 1.5);
      swell.gain.setTargetAtTime(0.15, t + 5 + Math.random() * 4, 1.8);
      setTimeout(cycle, (11 + Math.random() * 6) * 1000);
    };
    cycle();
    this.on = true;
  }

  stop() {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    this.on = false;
  }

  toggle() { this.on ? this.stop() : this.start(); return this.on; }
}
