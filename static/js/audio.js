// KALDR sound engine — a generative deep-house track + UI sound design, all synthesised live with Web Audio.

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

// Am9 – Fmaj7 – Cmaj7 – G6   (one bar each)
const PROGRESSION = [
  { root: 45, pad: [57, 60, 64, 67, 71], arp: [69, 72, 76, 79, 81, 76] },
  { root: 41, pad: [53, 57, 60, 64, 67], arp: [65, 69, 72, 76, 77, 72] },
  { root: 48, pad: [55, 59, 60, 64, 67], arp: [67, 71, 72, 76, 79, 74] },
  { root: 43, pad: [55, 59, 62, 64, 66], arp: [67, 71, 74, 76, 79, 74] },
];
const ARP_PATTERNS = [
  [0, 2, 1, 3, 2, 4, 3, 5, 4, 2, 3, 1, 2, 0, 1, 3],
  [0, 3, 2, 4, 1, 3, 5, 3, 0, 4, 2, 5, 1, 4, 3, 2],
];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.musicOn = false;
    this.bpm = 112;
    this.step = 0;
    this.nextTime = 0;
    this.timer = null;
    this.lastSfx = {};
    this.listeners = new Set();
  }

  get ready() { return !!this.ctx; }

  init() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 3.5;
    comp.attack.value = 0.004; comp.release.value = 0.2;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.78;
    this.freq = new Uint8Array(this.analyser.frequencyBinCount);
    this.master.connect(comp).connect(this.analyser).connect(ctx.destination);

    // Reverb (generated impulse)
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.8, 2.6);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.32;
    this.reverbSend.connect(this.reverb).connect(this.master);

    // Ping-pong delay
    const dl = ctx.createDelay(1), dr = ctx.createDelay(1);
    const beat = 60 / this.bpm;
    dl.delayTime.value = beat * 0.75; dr.delayTime.value = beat * 0.5;
    const fb = ctx.createGain(); fb.gain.value = 0.36;
    const dFilter = ctx.createBiquadFilter(); dFilter.type = 'lowpass'; dFilter.frequency.value = 3200;
    const merger = ctx.createChannelMerger(2);
    this.delaySend = ctx.createGain(); this.delaySend.gain.value = 0.28;
    this.delaySend.connect(dl);
    dl.connect(dFilter).connect(dr); dr.connect(fb).connect(dl);
    dl.connect(merger, 0, 0); dr.connect(merger, 0, 1);
    merger.connect(this.master);

    // Music bus with a "muffle" filter (used when drawers/modals open) and sidechain-style ducking bus
    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 18000;
    this.musicFilter.Q.value = 0.6;
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.0;
    this.musicBus.connect(this.musicFilter).connect(this.master);
    this.duckBus = ctx.createGain();
    this.duckBus.connect(this.musicBus);
    this.drumBus = ctx.createGain();
    this.drumBus.gain.value = 1;
    this.drumBus.connect(this.musicBus);

    // UI sfx bus
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);

    this.noise = this._noiseBuffer(2);
    return ctx;
  }

  _impulse(seconds, decay) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  _noiseBuffer(seconds) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit() { this.listeners.forEach((fn) => fn(this.enabled)); }

  async enable() {
    this.init();
    if (!this.ctx) return;
    if (this.ctx.state !== 'running') await this.ctx.resume();
    this.enabled = true;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(0.9, t, 0.15);
    this.startMusic();
    try { localStorage.setItem('kaldr-sound', '1'); } catch (_) { /* ignore */ }
    this._emit();
  }

  disable() {
    if (!this.ctx) { this.enabled = false; this._emit(); return; }
    this.enabled = false;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(0, t, 0.12);
    setTimeout(() => { if (!this.enabled) this.stopMusic(); }, 600);
    try { localStorage.setItem('kaldr-sound', '0'); } catch (_) { /* ignore */ }
    this._emit();
  }

  toggle() { return this.enabled ? this.disable() : this.enable(); }

  /* ----------------------------------------------------------- music */
  startMusic() {
    if (this.musicOn || !this.ctx) return;
    this.musicOn = true;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.12;
    const t = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setValueAtTime(0, t);
    this.musicBus.gain.linearRampToValueAtTime(0.85, t + 2.5);
    const tick = () => {
      if (!this.musicOn) return;
      while (this.nextTime < this.ctx.currentTime + 0.25) {
        this._scheduleStep(this.step, this.nextTime);
        this.nextTime += 60 / this.bpm / 4;
        this.step++;
      }
    };
    this.timer = setInterval(tick, 50);
    tick();
  }

  stopMusic() {
    this.musicOn = false;
    clearInterval(this.timer);
  }

  // 0 = muffled (modal open), 1 = full
  setMuffle(on) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicFilter.frequency.cancelScheduledValues(t);
    this.musicFilter.frequency.setTargetAtTime(on ? 700 : 18000, t, on ? 0.12 : 0.35);
  }

  // intensity 0..1 controls drums (breakdowns while scrolling dark sections)
  setIntensity(x) {
    if (!this.ctx) return;
    this.drumBus.gain.setTargetAtTime(Math.max(0, Math.min(1, x)), this.ctx.currentTime, 0.4);
  }

  _scheduleStep(step, t) {
    const s16 = step % 16;
    const bar = Math.floor(step / 16);
    const phrase = bar % 16; // 16-bar arrangement
    const chord = PROGRESSION[bar % 4];
    const beat = 60 / this.bpm;
    const drumsIn = bar >= 4;
    const clapIn = phrase >= 8 || bar >= 20;

    if (s16 === 0) this._pad(chord.pad, t, beat * 4);
    if (s16 % 4 === 0 && drumsIn) { this._kick(t); this._duck(t); }
    if (s16 % 4 === 2 && drumsIn) this._hat(t, 0.06, false);
    if (s16 % 2 === 1 && drumsIn && phrase % 2 === 1) this._hat(t, 0.02, false);
    if (s16 === 14 && drumsIn && phrase % 4 === 3) this._hat(t, 0.05, true);
    if ((s16 === 4 || s16 === 12) && clapIn) this._clap(t);
    // offbeat bass
    if (drumsIn && (s16 % 4 === 2 || s16 === 15)) this._bass(midi(chord.root + (s16 === 15 ? 12 : 0)), t, beat * 0.45);
    // arpeggio
    const pat = ARP_PATTERNS[Math.floor(bar / 8) % 2];
    const idx = pat[s16] % chord.arp.length;
    if (!(s16 % 8 === 7 && phrase % 2 === 0)) {
      this._pluck(midi(chord.arp[idx] + (phrase >= 12 ? 12 : 0)), t, s16 % 4 === 0 ? 0.075 : 0.05);
    }
    // shimmer bell at phrase start
    if (s16 === 0 && bar % 8 === 0) this._bell(midi(chord.arp[3] + 12), t, 0.05);
  }

  _duck(t) {
    const g = this.duckBus.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.35, t);
    g.linearRampToValueAtTime(1, t + 0.28);
  }

  _pad(notes, t, dur) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(700, t);
    f.frequency.linearRampToValueAtTime(1900, t + dur * 0.5);
    f.frequency.linearRampToValueAtTime(900, t + dur);
    f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.045, t + 0.35);
    g.gain.setValueAtTime(0.045, t + dur - 0.2);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.6);
    f.connect(g);
    g.connect(this.duckBus);
    g.connect(this.reverbSend);
    for (const n of notes) {
      for (const det of [-9, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = midi(n);
        o.detune.value = det;
        o.connect(f);
        o.start(t);
        o.stop(t + dur + 0.7);
      }
    }
  }

  _pluck(freq, t, vol) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(), o2 = ctx.createOscillator();
    o.type = 'triangle'; o2.type = 'sine';
    o.frequency.value = freq; o2.frequency.value = freq * 2;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(5200, t);
    f.frequency.exponentialRampToValueAtTime(700, t + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    o.connect(f); o2.connect(g2).connect(f);
    f.connect(g);
    g.connect(this.duckBus); g.connect(this.delaySend);
    o.start(t); o2.start(t); o.stop(t + 0.35); o2.stop(t + 0.35);
  }

  _bell(freq, t, vol) {
    const ctx = this.ctx;
    [1, 2.76, 5.4].forEach((m, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * m;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol / (i + 1), t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2 / (i + 1));
      o.connect(g); g.connect(this.reverbSend); g.connect(this.duckBus);
      o.start(t); o.stop(t + 2.4);
    });
  }

  _kick(t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(155, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.11);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.85, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    o.connect(g).connect(this.drumBus);
    o.start(t); o.stop(t + 0.45);
    // click
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const nf = ctx.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 2500;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.08, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);
    n.connect(nf).connect(ng).connect(this.drumBus);
    n.start(t, Math.random()); n.stop(t + 0.02);
  }

  _hat(t, vol, open) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
    const g = ctx.createGain();
    const d = open ? 0.22 : 0.045;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    n.connect(f).connect(g).connect(this.drumBus);
    n.start(t, Math.random()); n.stop(t + d + 0.02);
  }

  _clap(t) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1600; f.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    [0, 0.011, 0.022].forEach((dt) => {
      g.gain.setValueAtTime(0.16, t + dt);
      g.gain.exponentialRampToValueAtTime(0.02, t + dt + 0.009);
    });
    g.gain.setValueAtTime(0.13, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    n.connect(f).connect(g);
    g.connect(this.drumBus);
    const rs = ctx.createGain(); rs.gain.value = 0.5;
    g.connect(rs).connect(this.reverbSend);
    n.start(t, Math.random()); n.stop(t + 0.25);
  }

  _bass(freq, t, dur) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq;
    const s = ctx.createOscillator(); s.type = 'sine'; s.frequency.value = freq;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(220, t + dur);
    f.Q.value = 4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const sg = ctx.createGain(); sg.gain.value = 0.9;
    o.connect(f); s.connect(sg).connect(f);
    f.connect(g).connect(this.drumBus);
    o.start(t); s.start(t); o.stop(t + dur + 0.05); s.stop(t + dur + 0.05);
  }

  /* --------------------------------------------------------- sound fx */
  _ok(name, gap = 0.04) {
    if (!this.enabled || !this.ctx) return false;
    const now = this.ctx.currentTime;
    if (this.lastSfx[name] && now - this.lastSfx[name] < gap) return false;
    this.lastSfx[name] = now;
    return true;
  }

  _tone(freq, t, { type = 'sine', vol = 0.1, attack = 0.005, decay = 0.2, to = null, dest = this.sfxBus, rev = 0 } = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    o.connect(g).connect(dest);
    if (rev) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r).connect(this.reverbSend); }
    o.start(t); o.stop(t + attack + decay + 0.05);
  }

  _noise(t, { dur = 0.3, type = 'bandpass', from = 800, to = 2400, q = 1.2, vol = 0.1, attack = 0.05, rev = 0 } = {}) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(f).connect(g).connect(this.sfxBus);
    if (rev) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r).connect(this.reverbSend); }
    n.start(t, Math.random() * 1.5); n.stop(t + dur + 0.05);
  }

  hover() { if (!this._ok('hover', 0.06)) return; this._tone(2200 + Math.random() * 300, this.ctx.currentTime, { vol: 0.018, decay: 0.05 }); }
  tick() { if (!this._ok('tick', 0.03)) return; this._tone(3200, this.ctx.currentTime, { type: 'triangle', vol: 0.02, decay: 0.03 }); }

  click() {
    if (!this._ok('click')) return;
    const t = this.ctx.currentTime;
    this._tone(880, t, { type: 'triangle', vol: 0.07, decay: 0.09, to: 620 });
    this._noise(t, { dur: 0.03, type: 'highpass', from: 4000, to: 3000, vol: 0.04, attack: 0.002 });
  }

  // fabric brushing past — intensity 0..1
  swish(intensity = 0.5) {
    if (!this._ok('swish', 0.09)) return;
    const t = this.ctx.currentTime;
    const i = Math.max(0.15, Math.min(1, intensity));
    this._noise(t, { dur: 0.22 + i * 0.2, from: 500 + Math.random() * 300, to: 2400 + i * 2200, q: 0.9, vol: 0.05 + i * 0.09, attack: 0.04 });
  }

  // a single hanger click on the metal rail
  clink(pitch = 1) {
    if (!this._ok('clink', 0.05)) return;
    const t = this.ctx.currentTime;
    const f = 2400 * pitch;
    this._tone(f, t, { vol: 0.035, decay: 0.25 });
    this._tone(f * 2.71, t, { vol: 0.015, decay: 0.12 });
  }

  whoosh() {
    if (!this._ok('whoosh', 0.5)) return;
    const t = this.ctx.currentTime;
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8;
    f.frequency.setValueAtTime(220, t);
    f.frequency.exponentialRampToValueAtTime(2600, t + 0.35);
    f.frequency.exponentialRampToValueAtTime(300, t + 0.8);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
    n.connect(f).connect(g).connect(this.sfxBus);
    const r = ctx.createGain(); r.gain.value = 0.5; g.connect(r).connect(this.reverbSend);
    n.start(t, Math.random()); n.stop(t + 0.9);
  }

  // zipper: accelerating teeth clicks with rising pitch
  zip(up = true) {
    if (!this._ok('zip', 0.3)) return;
    const t0 = this.ctx.currentTime;
    const teeth = 26;
    let t = t0;
    for (let i = 0; i < teeth; i++) {
      const k = i / teeth;
      const gap = 0.02 * (1 - k * 0.65);
      const fq = up ? 1800 + k * 2600 : 4200 - k * 2400;
      this._noise(t, { dur: 0.012, type: 'bandpass', from: fq, to: fq * 1.1, q: 3, vol: 0.09, attack: 0.001 });
      t += gap;
    }
  }

  pop() {
    if (!this._ok('pop', 0.05)) return;
    const t = this.ctx.currentTime;
    this._tone(420, t, { vol: 0.12, decay: 0.12, to: 980 });
  }

  bloop(i = 0) {
    if (!this._ok('bloop', 0.06)) return;
    const t = this.ctx.currentTime;
    const scale = [72, 74, 76, 79, 81, 84];
    const f = midi(scale[i % scale.length]);
    this._tone(f, t, { vol: 0.08, decay: 0.25, rev: 0.4 });
    this._tone(f * 2, t + 0.03, { vol: 0.03, decay: 0.18 });
  }

  like() {
    if (!this._ok('like', 0.1)) return;
    const t = this.ctx.currentTime;
    this._tone(midi(84), t, { vol: 0.08, decay: 0.12, rev: 0.3 });
    this._tone(midi(88), t + 0.06, { vol: 0.08, decay: 0.12, rev: 0.3 });
    this._tone(midi(91), t + 0.12, { vol: 0.09, decay: 0.3, rev: 0.4 });
  }

  addToCart() {
    if (!this._ok('cart', 0.15)) return;
    const t = this.ctx.currentTime;
    this._tone(320, t, { vol: 0.14, decay: 0.12, to: 640 });
    this._tone(midi(83), t + 0.08, { vol: 0.08, decay: 0.3, rev: 0.4 });
    this._tone(midi(88), t + 0.16, { vol: 0.09, decay: 0.5, rev: 0.5 });
    this._noise(t, { dur: 0.25, from: 1200, to: 5000, vol: 0.03 });
  }

  remove() {
    if (!this._ok('remove', 0.1)) return;
    const t = this.ctx.currentTime;
    this._tone(520, t, { type: 'triangle', vol: 0.08, decay: 0.16, to: 180 });
  }

  success() {
    if (!this._ok('success', 0.5)) return;
    const t = this.ctx.currentTime;
    [72, 76, 79, 83, 84, 88, 91, 96].forEach((n, i) => {
      this._tone(midi(n), t + i * 0.07, { vol: 0.08, decay: 0.7, rev: 0.6 });
    });
    this._noise(t + 0.1, { dur: 1.4, type: 'highpass', from: 6000, to: 12000, vol: 0.035, attack: 0.3, rev: 0.6 });
  }

  error() {
    if (!this._ok('error', 0.2)) return;
    const t = this.ctx.currentTime;
    this._tone(220, t, { type: 'square', vol: 0.04, decay: 0.12 });
    this._tone(180, t + 0.12, { type: 'square', vol: 0.04, decay: 0.16 });
  }

  open() {
    if (!this._ok('open', 0.2)) return;
    const t = this.ctx.currentTime;
    this._noise(t, { dur: 0.45, type: 'lowpass', from: 300, to: 4000, q: 0.7, vol: 0.09, attack: 0.12 });
    this._tone(midi(64), t + 0.05, { vol: 0.04, decay: 0.4, rev: 0.5 });
  }

  close() {
    if (!this._ok('close', 0.2)) return;
    const t = this.ctx.currentTime;
    this._noise(t, { dur: 0.35, type: 'lowpass', from: 4000, to: 300, q: 0.7, vol: 0.08, attack: 0.03 });
  }

  // loader / intro riser
  riser() {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    this._noise(t, { dur: 1.4, type: 'bandpass', from: 200, to: 6000, q: 1.5, vol: 0.1, attack: 1.0, rev: 0.6 });
    this._tone(midi(45), t, { type: 'sine', vol: 0.18, attack: 0.02, decay: 1.6 });
    this._tone(midi(69), t + 1.0, { vol: 0.06, decay: 1.4, rev: 0.8 });
    this._tone(midi(76), t + 1.08, { vol: 0.05, decay: 1.4, rev: 0.8 });
  }

  levels(n = 5) {
    if (!this.ctx || !this.enabled) return null;
    this.analyser.getByteFrequencyData(this.freq);
    const out = [];
    const bins = [2, 5, 10, 18, 30, 44];
    for (let i = 0; i < n; i++) out.push(this.freq[bins[i % bins.length]] / 255);
    return out;
  }
}

export const audio = new AudioEngine();
