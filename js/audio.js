// All sound is made here: plucked strings, low notes, waves, wind, bells and birds.
import { clamp, rng } from './util.js';

const A4 = 440,
  hz = n => A4 * Math.pow(2, (n - 69) / 12);
// One tune per place. Chords are roots with their notes; the melody is written, not random.
const TUNES = {
  causeway: {
    bpm: 104,
    ch: [
      [50, [62, 66, 69]],
      [47, [59, 62, 66]],
      [43, [59, 62, 67]],
      [45, [57, 61, 64]],
      [50, [62, 66, 69]],
      [43, [59, 62, 67]],
      [45, [61, 64, 67]],
      [50, [62, 66, 69]],
    ],
    mel: [
      '74 - 78 76 74 - 69 -',
      '71 - 74 - 78 76 74 71',
      '67 - 71 74 76 - 74 -',
      '73 - 76 - 69 - - -',
      '74 - 78 81 78 - 76 74',
      '71 - 74 - 79 - 78 76',
      '76 - 73 - 69 73 76 -',
      '74 - - - - - - -',
    ],
  },
  harbour: {
    bpm: 116,
    ch: [
      [52, [64, 67, 71]],
      [50, [62, 66, 69]],
      [48, [60, 64, 67]],
      [47, [59, 63, 66]],
      [52, [64, 67, 71]],
      [55, [62, 67, 71]],
      [50, [62, 66, 69]],
      [52, [64, 67, 71]],
    ],
    mel: [
      '76 - 79 76 71 - 74 76',
      '78 - 74 - 69 - 74 -',
      '76 79 - 76 72 - 71 72',
      '75 - 71 - 66 - 71 -',
      '76 - 79 83 81 - 79 76',
      '74 - 79 - 74 71 74 -',
      '78 - 76 74 78 - 74 -',
      '76 - - - 71 - - -',
    ],
  },
  blowholes: {
    bpm: 92,
    ch: [
      [45, [57, 60, 64]],
      [41, [57, 60, 65]],
      [48, [55, 60, 64]],
      [43, [55, 59, 62]],
      [45, [57, 60, 64]],
      [50, [57, 62, 65]],
      [41, [57, 60, 65]],
      [40, [56, 59, 64]],
    ],
    mel: [
      '69 - - 72 76 - 74 72',
      '- - 72 - 69 - - -',
      '67 - 72 - 76 - 79 -',
      '74 - - - 71 - 67 -',
      '69 - 72 76 81 - 79 76',
      '77 - 74 - 69 - - -',
      '72 - 69 - 65 - 69 -',
      '71 - - - 68 - - -',
    ],
  },
  lagoon: {
    bpm: 80,
    ch: [
      [49, [61, 64, 68]],
      [45, [61, 64, 69]],
      [52, [59, 64, 68]],
      [47, [59, 63, 66]],
      [49, [61, 64, 68]],
      [54, [61, 66, 69]],
      [45, [57, 61, 64]],
      [44, [60, 63, 68]],
    ],
    mel: [
      '80 - - - 76 - 73 -',
      '- - 76 - 73 - - -',
      '75 - 76 - 80 - - -',
      '78 - - - 75 - 71 -',
      '73 - - 76 80 - 85 -',
      '81 - - - 78 - 73 -',
      '76 - 73 - 69 - - -',
      '72 - - - 68 - - -',
    ],
  },
  lighthouse: {
    bpm: 132,
    ch: [
      [43, [55, 58, 62]],
      [43, [55, 58, 62]],
      [39, [55, 58, 63]],
      [41, [53, 57, 60]],
      [43, [55, 58, 62]],
      [48, [55, 60, 63]],
      [39, [55, 58, 63]],
      [38, [54, 57, 62]],
    ],
    mel: [
      '67 - 70 74 - 70 67 -',
      '69 70 - 67 62 - - -',
      '67 - 70 75 - 74 70 -',
      '72 - 69 - 65 - 69 72',
      '74 - 79 - 77 74 70 -',
      '75 - 72 - 67 - 72 75',
      '74 - 70 - 67 - 70 -',
      '69 - - 66 62 - - -',
    ],
  },
  flight: {
    bpm: 88,
    ch: [
      [50, [62, 66, 69]],
      [55, [62, 67, 71]],
      [47, [62, 66, 71]],
      [45, [61, 64, 69]],
      [43, [62, 67, 71]],
      [50, [62, 66, 69]],
      [52, [59, 64, 67]],
      [45, [61, 64, 69]],
    ],
    mel: [
      '74 - - 78 81 - - -',
      '83 - 81 - 79 - 78 -',
      '78 - - 74 71 - 74 -',
      '76 - - - 73 - 69 -',
      '71 - 74 - 79 - 83 -',
      '81 - - 78 74 - - -',
      '76 - 79 - 78 - 76 -',
      '73 - 76 - 74 - - -',
    ],
  },
};

export class Sound {
  constructor() {
    this.ctx = null;
    this.music = 0.8;
    this.fx = 1;
    this.tune = null;
    this.bar = 0;
    this.next = 0;
    this.step = 0;
    this.scale = 0;
    this.tScale = 0;
    this.muffle = 1;
  }
  start() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -12;
    lim.ratio.value = 5;
    lim.attack.value = 0.004;
    lim.release.value = 0.2;
    lim.connect(c.destination);
    this.out = c.createGain();
    this.out.gain.value = 1.9;
    this.out.connect(lim);
    this.mus = c.createGain();
    this.mus.gain.value = this.music * 0.55;
    this.sfx = c.createGain();
    this.sfx.gain.value = this.fx;
    this.amb = c.createGain();
    this.amb.gain.value = this.fx * 0.5;
    this.lp = c.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 18000;
    this.mus.connect(this.lp);
    this.lp.connect(this.out);
    this.sfx.connect(this.out);
    this.amb.connect(this.out);
    // room
    const len = (c.sampleRate * 2.4) | 0,
      ir = c.createBuffer(2, len, c.sampleRate),
      r = rng(4);
    for (let k = 0; k < 2; k++) {
      const d = ir.getChannelData(k);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        lp += (r() * 2 - 1 - lp) * (0.6 - 0.5 * t);
        d[i] = lp * Math.pow(1 - t, 2.6) * (i < 400 ? i / 400 : 1);
      }
    }
    this.rev = c.createConvolver();
    this.rev.buffer = ir;
    const rg = c.createGain();
    rg.gain.value = 0.9;
    this.rev.connect(rg);
    rg.connect(this.out);
    this.mSend = c.createGain();
    this.mSend.gain.value = 0.32;
    this.lp.connect(this.mSend);
    this.mSend.connect(this.rev);
    const n = (this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate)),
      d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    this.strings = new Map();
    this.sea();
    this.wind();
  }
  volumes(m, f) {
    this.music = m;
    this.fx = f;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.mus.gain.setTargetAtTime(m * 0.55, t, 0.05);
    this.sfx.gain.setTargetAtTime(f, t, 0.05);
    this.amb.gain.setTargetAtTime(f * 0.5, t, 0.05);
  }
  hush(on) {
    if (this.ctx) this.lp.frequency.setTargetAtTime(on ? 700 : 18000, this.ctx.currentTime, 0.15);
  }

  /* sea and air */
  loop(type, f, q, g) {
    const c = this.ctx,
      s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const b = c.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    const a = c.createGain();
    a.gain.value = g;
    s.connect(b);
    b.connect(a);
    a.connect(this.amb);
    s.start(0, Math.random() * 2);
    return { b, a };
  }
  sea() {
    const c = this.ctx;
    for (const [f, g, r] of [
      [420, 0.16, 0.09],
      [1500, 0.045, 0.13],
      [170, 0.22, 0.061],
    ]) {
      const l = this.loop('bandpass', f, 0.5, g),
        o = c.createOscillator(),
        k = c.createGain();
      o.frequency.value = r;
      k.gain.value = g * 0.75;
      o.connect(k);
      k.connect(l.a.gain);
      o.start();
    }
  }
  wind() {
    this.air = this.loop('bandpass', 700, 0.9, 0);
    this.pour = this.loop('bandpass', 900, 0.6, 0);
    this.hiss = this.loop('highpass', 2500, 0.3, 0);
  }
  // called each frame: speed through the air, sliding, tide motion, nearness of a spout
  bed({ air = 0, slide = 0, tide = 0, spout = 0 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.air.a.gain.setTargetAtTime(air * 0.4, t, 0.08);
    this.air.b.frequency.setTargetAtTime(500 + air * 900, t, 0.1);
    this.pour.a.gain.setTargetAtTime(Math.max(Math.abs(tide) * 0.34, spout * 0.5), t, 0.2);
    this.pour.b.frequency.setTargetAtTime(spout > 0.1 ? 1500 : 500, t, 0.2);
    this.hiss.a.gain.setTargetAtTime(slide * 0.12, t, 0.05);
  }

  /* instruments */
  string(n) {
    // plucked string, made once per note
    let b = this.strings.get(n);
    if (b) return b;
    const sr = this.ctx.sampleRate,
      f = hz(n),
      P = sr / f,
      N = Math.floor(P - 0.5),
      fr = P - 0.5 - N,
      len = (sr * 1.9) | 0;
    b = this.ctx.createBuffer(1, len, sr);
    const d = b.getChannelData(0),
      r = rng(n * 31),
      q = new Float32Array(N + 2);
    let lp = 0;
    for (let i = 0; i < N + 2; i++) {
      lp += (r() * 2 - 1 - lp) * 0.42;
      q[i] = lp;
    }
    let i = 0,
      ap = 0,
      px = 0,
      last = 0;
    const om = (Math.PI * f) / sr,
      a = Math.sin((1 - fr) * om) / Math.sin((1 + fr) * om),
      damp = Math.pow(0.001, 1 / (f * clamp(4.6 - (n - 45) * 0.06, 1.2, 4.6)));
    const size = N;
    for (let k = 0; k < len; k++) {
      const x = q[i],
        y = (x + last) * 0.5 * damp;
      last = x;
      const z = a * y + px - a * ap;
      px = y;
      ap = z;
      q[i] = z;
      i = (i + 1) % size;
      d[k] = x * 1.5 * Math.min(1, (len - k) / 3000);
    }
    this.strings.set(n, b);
    return b;
  }
  pluck(n, t, v, pan = 0, dest = this.mus) {
    const c = this.ctx,
      s = c.createBufferSource();
    s.buffer = this.string(n);
    const g = c.createGain();
    g.gain.value = v;
    const p = c.createStereoPanner ? c.createStereoPanner() : c.createGain();
    if (p.pan) p.pan.value = pan;
    s.connect(g);
    g.connect(p);
    p.connect(dest);
    s.start(t);
  }
  bass(n, t, dur, v) {
    const c = this.ctx,
      o = c.createOscillator(),
      g = c.createGain(),
      f = c.createBiquadFilter();
    o.type = 'triangle';
    o.frequency.value = hz(n - 12);
    f.type = 'lowpass';
    f.frequency.value = 420;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f);
    f.connect(g);
    g.connect(this.mus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  play(id) {
    if (this.tune === id) return;
    this.tune = id;
    this.step = 0;
    this.next = this.ctx ? this.ctx.currentTime + 0.25 : 0;
  }
  // A short plucked phrase over a few low notes, then the sea has the same time to itself
  tick() {
    const c = this.ctx,
      T = TUNES[this.tune];
    if (!c || !T || c.state !== 'running') return;
    if (this.next < c.currentTime - 0.3) this.next = c.currentTime + 0.05;
    const e = 60 / T.bpm / 2;
    while (this.next < c.currentTime + 0.18) {
      const bar = ((this.step / 8) | 0) % 8,
        k = this.step % 8,
        resting = ((this.step / 64) | 0) % 2 === 1,
        t = this.next,
        [root, chord] = T.ch[bar];
      this.chord = chord;
      if (!resting) {
        const m = T.mel[bar].split(' ')[k];
        if (k === 0) {
          this.bass(root, t, e * 6, 0.34);
          chord.forEach((n, i) => this.pluck(n, t + i * 0.035, 0.15, -0.15 + i * 0.1));
        }
        if (m !== '-') this.pluck(+m, t + 0.004, 0.36, 0.12);
      }
      this.step++;
      this.next += e;
    }
  }

  /* effects */
  tone(f0, f1, d, v, type = 'sine', at = 0, dest = this.sfx, rev = 0) {
    const c = this.ctx,
      t = c.currentTime + at,
      o = c.createOscillator(),
      g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + d);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, t + d);
    o.connect(g);
    g.connect(dest);
    if (rev) {
      const r = c.createGain();
      r.gain.value = rev;
      g.connect(r);
      r.connect(this.rev);
    }
    o.start(t);
    o.stop(t + d + 0.03);
  }
  hit(type, f, q, d, v, at = 0, f1 = f) {
    v *= 2.4;
    const c = this.ctx,
      t = c.currentTime + at,
      s = c.createBufferSource(),
      b = c.createBiquadFilter(),
      g = c.createGain();
    s.buffer = this.noise;
    b.type = type;
    b.frequency.setValueAtTime(f, t);
    b.frequency.exponentialRampToValueAtTime(f1, t + d);
    b.Q.value = q;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, t + d);
    s.connect(b);
    b.connect(g);
    g.connect(this.sfx);
    s.start(t, Math.random() * 2, d + 0.05);
  }
  bird(v, base = 300, at = 0) {
    v *= 0.6;
    const c = this.ctx,
      t = c.currentTime + at,
      o = c.createOscillator(),
      f = c.createBiquadFilter(),
      g = c.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * 1.5, t + 0.09);
    o.frequency.linearRampToValueAtTime(base * 0.85, t + 0.34);
    f.type = 'bandpass';
    f.Q.value = 4;
    f.frequency.setValueAtTime(700, t);
    f.frequency.linearRampToValueAtTime(1500, t + 0.1);
    f.frequency.linearRampToValueAtTime(600, t + 0.34);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.03);
    g.gain.linearRampToValueAtTime(0, t + 0.36);
    o.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    o.start(t);
    o.stop(t + 0.4);
  }
  bellHit(v, up) {
    const f = up ? 392 : 294;
    for (const [m, a, d] of [
      [0.5, 0.5, 3.4],
      [1, 0.8, 2.8],
      [1.19, 0.4, 2.2],
      [1.5, 0.3, 1.8],
      [2, 0.5, 1.5],
      [2.74, 0.22, 0.9],
      [4.1, 0.14, 0.45],
    ])
      this.tone(f * m, f * m * 0.999, d, v * a * 0.19, 'sine', 0, this.sfx, 0.5);
    this.hit('bandpass', 3000, 1, 0.05, 0.3 * v);
  }

  event(n, d) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const R = () => 0.94 + Math.random() * 0.12;
    if (n === 'jump') {
      this.tone(210 * R(), 430, 0.14, 0.3, 'triangle');
      this.hit('bandpass', 900, 1, 0.09, 0.1);
    } else if (n === 'flap')
      for (let i = 0; i < 2; i++) this.hit('bandpass', 620 * R(), 1.4, 0.11, 0.34, i * 0.085, 260);
    else if (n === 'scramble') this.hit('bandpass', 700, 1.2, 0.1, 0.2);
    else if (n === 'land') {
      const v = clamp(d / 22, 0.08, 0.6);
      this.tone(130, 55, 0.13, v * 0.7);
      this.hit('lowpass', 900, 0.7, 0.09, v * 0.6);
    } else if (n === 'foot') {
      const w = d === 2 || d === 5;
      this.hit('bandpass', (d === 3 ? 2600 : w ? 520 : 1300) * R(), w ? 3 : 1.6, 0.05, w ? 0.42 : 0.3);
      if (w) this.tone(190 * R(), 120, 0.05, 0.12);
    } else if (n === 'slide') this.hit('bandpass', 1500, 0.8, 0.24, 0.24, 0, 500);
    else if (n === 'dive') this.hit('bandpass', 500, 1.2, 0.26, 0.26, 0, 1500);
    else if (n === 'bonk') {
      this.tone(170, 70, 0.15, 0.35, 'triangle');
      this.hit('lowpass', 700, 1, 0.08, 0.3);
    } else if (n === 'splash') {
      this.hit('lowpass', 2600, 0.6, 0.65, 0.65, 0, 300);
      this.hit('bandpass', 700, 0.8, 0.9, 0.3, 0.09, 260);
      this.tone(240, 70, 0.3, 0.25);
    } else if (n === 'fish') {
      const t = c.currentTime,
        ch = this.chord ?? [62, 66, 69];
      this.scale = t - this.tScale < 0.9 ? this.scale + 1 : 0;
      this.tScale = t;
      this.pluck(ch[this.scale % 3] + 12, t, 0.34, 0, this.sfx);
    } else if (n === 'feather') {
      const ch = this.chord ?? [62, 66, 69];
      ch.forEach((k, i) => this.pluck(k + 12, c.currentTime + i * 0.11, 0.42, i * 0.12 - 0.1, this.sfx));
    } else if (n === 'crate') {
      for (let i = 0; i < 4; i++) this.hit('bandpass', (380 + i * 260) * R(), 3, 0.12, 0.42, i * 0.022);
      this.tone(150, 60, 0.12, 0.35);
    } else if (n === 'stomp') {
      this.tone(330, 110, 0.12, 0.3, 'square');
      this.hit('bandpass', 1900, 2, 0.07, 0.35);
    } else if (n === 'hurt') {
      this.bird(0.7, 420);
      this.hit('lowpass', 900, 1, 0.12, 0.4);
    } else if (n === 'boing') {
      this.tone(120, 420, 0.32, 0.4, 'triangle');
      this.tone(62, 130, 0.25, 0.4);
      this.hit('lowpass', 1500, 0.7, 0.3, 0.2, 0.02, 300);
    } else if (n === 'bell') this.bellHit(1, d.up);
    else if (n === 'skua') {
      this.bird(0.55, 760);
      this.bird(0.5, 820, 0.26);
    } else if (n === 'crack') {
      this.hit('bandpass', 1100, 4, 0.06, 0.4);
      this.hit('bandpass', 800, 4, 0.06, 0.35, 0.12);
      this.hit('bandpass', 1300, 4, 0.05, 0.35, 0.27);
    } else if (n === 'break') {
      this.hit('bandpass', 500, 2, 0.2, 0.5);
      this.tone(110, 50, 0.2, 0.3);
    } else if (n === 'lamp') {
      this.hit('bandpass', 2400, 0.8, 0.2, 0.16, 0, 900);
      const ch = this.chord ?? [62, 66, 69];
      this.pluck(ch[0] + 12, c.currentTime + 0.05, 0.34, -0.1, this.sfx);
      this.pluck(ch[2] + 12, c.currentTime + 0.16, 0.34, 0.1, this.sfx);
    } else if (n === 'spout') this.hit('lowpass', 1800, 0.5, 0.9, 0.3, 0, 500);
    else if (n === 'done') {
      const ch = this.chord ?? [62, 66, 69];
      [ch[0] - 12, ...ch, ch[0] + 12].forEach((k, i) =>
        this.pluck(k, c.currentTime + 0.1 + i * 0.05, 0.32, 0, this.sfx),
      );
      for (let i = 0; i < 4; i++) this.bird(0.2, 250 + Math.random() * 90, 0.6 + i * 0.24);
    } else if (n === 'ui') this.hit('bandpass', 1500, 3, 0.04, 0.2);
  }
}
