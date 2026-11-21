// A guzheng playing quietly in the next room, now and then joined by a xiao. Nothing is recorded:
// the strings are plucked by Karplus-Strong synthesis and the tune is improvised as it goes,
// phrase by phrase, in the D pentatonic the instrument is tuned to.
const DEG = [0, 2, 4, 7, 9];                        // D E F# A B
const NSTR = 21, LO = 10, HI = 19;                  // 21 strings, D2 … D6; the melody keeps to D4 … B5
const midi = (i) => 38 + 12 * Math.floor(i / 5) + DEG[i % 5];
export const stringHz = (i) => 440 * 2 ** ((midi(i) - 69) / 12);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];
const chance = (p) => Math.random() < p;

// home tone and the tone a phrase may pause on, as scale degrees
const MODES = [
  { home: 0, half: 3 },   // 宮 on D: settled
  { home: 4, half: 2 },   // 羽 on B: wistful
  { home: 3, half: 1 },   // 徵 on A: open
];
// two bars of four; negative = rest
const RHYTHMS = [
  [1, 1, 2, 1, 1, 2], [1.5, 0.5, 2, 1.5, 0.5, 2], [1, 0.5, 0.5, 2, 1, 1, 2], [0.5, 0.5, 1, 2, 1, 1, 2], [2, 1, 1, 4],
  [1, 1, 1, 1, 4], [3, 1, 4], [1, 1, 2, 3, -1], [0.5, 0.5, 0.5, 0.5, 2, 1.5, 0.5, 2], [2, 2, 1, 1, 2],
];
const FORMS = ['AABA', 'AABA', 'ABAB', 'AAB', 'ABA'];
const LEVEL = 0.2;                                  // faint: well under the tiles

export class Music {
  constructor(ctx, out) {
    this.ctx = ctx; this.strings = []; this.live = new Set(); this.playing = false; this.gen = 0; this.t = 0; this.sec = null;
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 5200; tone.Q.value = 0.4;
    const hall = ctx.createConvolver(); hall.buffer = this._hall();
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    tone.connect(out); tone.connect(hall); hall.connect(wet); wet.connect(out);
    this.bus = ctx.createGain(); this.bus.gain.value = 0; this.bus.connect(tone);          // the music, faded in and out
    this.fx = ctx.createGain(); this.fx.gain.value = 0.3; this.fx.connect(tone);           // one-off flourishes
    const n = ctx.sampleRate, nb = ctx.createBuffer(1, n, n), d = nb.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.noise = nb;
    this.wave = ctx.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0.4, 0.13, 0.06, 0.02]));
  }

  // a room for it to ring in: decaying noise that darkens as it fades
  _hall() {
    const c = this.ctx, sr = c.sampleRate, n = (sr * 2.8) | 0, b = c.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch); let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        lp += (0.5 * Math.exp(-t * 1.6) + 0.06) * (Math.random() * 2 - 1 - lp);
        d[i] = lp * Math.exp(-t * 2.5) * Math.min(1, t / 0.012);
      }
    }
    return b;
  }

  // One string, plucked once and left to ring, kept as a buffer. The loop is a whole number of samples long,
  // so the buffer comes out a few cents off; `rate` is the playback speed that puts it in tune.
  _string(i) {
    if (this.strings[i]) return this.strings[i];
    const c = this.ctx, sr = c.sampleRate, f = stringHz(i);
    // The loop filter blends two neighbouring samples by S. Half and half damps the most; the top strings need
    // less than that or they die at once, the low ones need extra loss (rho) or they never stop.
    const ring = Math.max(2.6, 7 - 1.1 * Math.log2(f / 73.4));                             // seconds for the fundamental to die away
    const w = (2 * Math.PI * f) / sr, G = Math.exp(-6.91 / (ring * f)), q = (1 - G * G) / (1 - Math.cos(w));
    const S = q >= 0.5 ? 0.5 : (1 - Math.sqrt(1 - 2 * q)) / 2, rho = q >= 0.5 ? G / Math.cos(w / 2) : 1;
    const N = Math.max(4, Math.round(sr / f - S));
    const n = (sr * Math.min(5, ring * 0.9)) | 0, b = c.createBuffer(1, n, sr), d = b.getChannelData(0);
    // The pluck fills the string with every overtone at once: strong at the bottom, falling away above,
    // with the hollow a nail leaves when it strikes near the bridge. Only the phases are left to chance.
    const fc = 700 + f * 2, K = Math.min((N >> 1) - 1, 48);
    for (let h = 1; h <= K; h++) {
      const amp = Math.hypot(1 - 0.85 * Math.cos(2 * Math.PI * h * 0.13), 0.85 * Math.sin(2 * Math.PI * h * 0.13)) / (1 + ((h * f) / fc) ** 2);
      const ph = Math.random() * 2 * Math.PI, step = (2 * Math.PI * h) / N;
      for (let k = 0; k < N; k++) d[k] += amp * Math.cos(step * k + ph);
    }
    d[N] = rho * ((1 - S) * d[0] + S * d[N - 1]);
    for (let k = N + 1; k < n; k++) d[k] = rho * ((1 - S) * d[k - N] + S * d[k - N - 1]);
    // level every string by how loud it rings, not by the spike of the pluck, so the top strings are not left thin
    let peak = 0, body = 0; const w0 = (sr * 0.03) | 0, w1 = (sr * 0.25) | 0;
    for (let k = 0; k < w1; k++) { const v = Math.abs(d[k]); if (v > peak) peak = v; if (k >= w0) body += v * v; }
    const gain = Math.min(1 / peak, 0.22 / Math.sqrt(body / (w1 - w0))), up = (sr * 0.0015) | 0, down = (sr * 0.08) | 0;
    for (let k = 0; k < n; k++) d[k] *= gain * Math.min(1, k / up, (n - 1 - k) / down);
    b.rate = (f * (N + S)) / sr;
    return (this.strings[i] = b);
  }

  // o.slide: start flat and press up into the note (上滑音). o.sing: seconds of slow vibrato after the pluck (吟).
  pluck(i, t, vel, o = {}) {
    if (i < 0 || i >= NSTR) return;
    const c = this.ctx, b = this._string(i), s = c.createBufferSource(), g = c.createGain(), pr = s.playbackRate;
    const r = b.rate * (1 + rnd(-0.0012, 0.0012));
    s.buffer = b; t = Math.max(t, c.currentTime + 0.01);
    if (o.slide) { pr.setValueAtTime(r * o.slide, t); pr.setValueAtTime(r * o.slide, t + 0.05); pr.exponentialRampToValueAtTime(r, t + 0.2); }
    else pr.setValueAtTime(r, t);
    if (o.sing) { let tt = t + 0.3; const n = Math.min(24, (o.sing * 9) | 0); for (let k = 0; k < n; k++) pr.linearRampToValueAtTime(r * (1 + (k % 2 ? -1 : 1) * 0.0045 * Math.min(1, k / 5)), (tt += 0.1)); pr.linearRampToValueAtTime(r, tt + 0.1); }
    g.gain.value = vel;
    let tail = g;
    if (c.createStereoPanner) { tail = c.createStereoPanner(); tail.pan.value = (i / (NSTR - 1) - 0.5) * 0.7; g.connect(tail); }
    s.connect(g); tail.connect(o.fx ? this.fx : this.bus);
    s.onended = () => { this.live.delete(s); tail.disconnect(); };
    s.pass = o.fx ? -1 : this.gen; this.live.add(s); s.start(t);
  }

  // a note on the xiao: a soft reed-less tone with a little breath in it
  breath(m, t, dur, vel) {
    const c = this.ctx, f = 440 * 2 ** ((m - 69) / 12), end = t + dur + 1.4;
    const o = c.createOscillator(), lfo = c.createOscillator(), depth = c.createGain(), g = c.createGain();
    const air = c.createBufferSource(), band = c.createBiquadFilter(), ag = c.createGain();
    o.setPeriodicWave(this.wave); o.frequency.setValueAtTime(f * 0.985, t); o.frequency.linearRampToValueAtTime(f, t + 0.2);
    lfo.frequency.value = rnd(4.6, 5.3); depth.gain.value = 0; depth.gain.setValueAtTime(0, t + dur * 0.3); depth.gain.linearRampToValueAtTime(f * 0.005, t + dur * 0.8);
    lfo.connect(depth); depth.connect(o.frequency);
    air.buffer = this.noise; air.loop = true; band.type = 'bandpass'; band.frequency.value = f * 2; band.Q.value = 1.6; ag.gain.value = 0.5;
    air.connect(band); band.connect(ag); ag.connect(g);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.35); g.gain.setTargetAtTime(vel * 0.7, t + 0.35, 0.9); g.gain.setTargetAtTime(0, t + dur, 0.25);
    o.connect(g); g.connect(this.bus);
    for (const n of [o, lfo, air]) { n.pass = this.gen; n.start(t); n.stop(end); this.live.add(n); n.onended = () => { this.live.delete(n); if (n === o) g.disconnect(); }; }
  }

  // a winning hand: a sweep up the strings and a chord left to ring
  flourish(t) {
    for (let k = 0; k < 12; k++) this.pluck(6 + k, t + 0.042 * k, 0.2 + 0.025 * k, { fx: true });
    [10, 13, 15, 20].forEach((i, k) => this.pluck(i, t + 0.6 + k * 0.028, 0.6, { fx: true }));
  }

  level(k) { this.k = k; if (this.playing) this.bus.gain.setTargetAtTime(LEVEL * k, this.ctx.currentTime, 0.4); }
  start() {
    if (this.playing) return;
    const c = this.ctx, now = c.currentTime;
    this.playing = true; this.gen++; this.sec = null; this.t = now + 1.2;
    this.bus.gain.cancelScheduledValues(now); this.bus.gain.setTargetAtTime(LEVEL * (this.k ?? 1), now, 1.2);
    this.timer = setInterval(() => this._fill(), 350); this._fill();
  }
  stop() {
    if (!this.playing) return;
    const c = this.ctx, now = c.currentTime, gen = this.gen;
    this.playing = false; clearInterval(this.timer);
    this.bus.gain.cancelScheduledValues(now); this.bus.gain.setTargetAtTime(0, now, 0.3);
    // whatever this pass had still to play is cut once it has faded, even if the music has started again by then
    setTimeout(() => { for (const s of this.live) if (s.pass === gen) try { s.stop(); } catch {} }, 1500);
  }
  _fill(until = this.ctx.currentTime + 2.6) { while (this.t < until) this._phrase(); }

  _section() {
    const motif = () => pick(RHYTHMS).map((d) => ({ d, step: pick([-1, -1, -1, 1, 1, 1, -2, 2, 0]) }));
    return { mode: pick(MODES), beat: 60 / rnd(50, 60), form: pick(FORMS), k: 0, motifs: { A: motif(), B: motif() }, start: {},
      pos: (rnd(12, 17)) | 0, acc: pick(['bare', 'ground', 'ground', 'rolling']), xiao: chance(0.3) };
  }
  _phrase() {
    const now = this.ctx.currentTime;
    if (this.t < now + 0.9) this.t = now + 0.9;
    let s = this.sec;
    if (!s || s.k >= s.form.length) {
      if (s) {
        if (chance(0.35)) for (let k = 0; k < 11; k++) this.pluck(18 - k, this.t + 0.09 * k * (1 + k * 0.03), 0.2 - 0.011 * k);   // water running off
        this.t += rnd(3, 7);                                                                                                  // and a silence
      }
      s = this.sec = this._section();
    }
    const name = s.form[s.k], last = s.k === s.form.length - 1, beat = s.beat * rnd(0.97, 1.03), t0 = this.t;
    const cad = last || s.k % 2 ? s.mode.home : s.mode.half;
    const near = (i, deg) => { let best = -1; for (let j = LO - 1; j <= HI; j++) if (j % 5 === deg && (best < 0 || Math.abs(j - i) < Math.abs(best - i))) best = j; return best; };
    // walk the motif across the strings, then bring it home: end on the cadence tone, approached by step
    if (s.start[name] == null) s.start[name] = Math.max(LO + 1, Math.min(HI - 2, s.pos + (name === 'B' ? pick([2, 3, -2]) : 0)));
    let pos = s.start[name] + (s.k > 1 && chance(0.25) ? pick([-1, 1]) : 0), at = 0;
    const notes = [];
    for (const { d, step } of s.motifs[name]) {
      if (d < 0) { at -= d; continue; }
      pos += step; if (pos > HI) pos = 2 * HI - pos; if (pos < LO) pos = 2 * LO - pos;
      notes.push({ i: pos, at, d }); at += d;
    }
    const end = notes[notes.length - 1], pen = notes[notes.length - 2];
    end.i = near(end.i, cad);
    if (pen && Math.abs(pen.i - end.i) !== 1) pen.i = end.i + (pen.i > end.i ? 1 : -1);
    const human = () => rnd(-0.012, 0.012);
    notes.forEach((n, k) => {
      const t = t0 + n.at * beat + human(), final = n === end;
      const vel = 0.4 + 0.14 * Math.sin((Math.PI * n.at) / 8) + (n.at % 4 === 0 ? 0.05 : 0) + rnd(-0.04, 0.04);
      const o = n.d >= 2 ? { sing: n.d * beat } : !final && n.d >= 1 && n.i > LO && chance(0.1) ? { slide: stringHz(n.i - 1) / stringHz(n.i) } : {};
      if (k && n.d >= 1 && !o.slide && chance(0.12)) this.pluck(n.i + 1, t - 0.075, vel * 0.45);       // a grace note from the string above
      this.pluck(n.i, t, vel, o);
      if (final ? chance(0.6) : n.d >= 2 && chance(0.2)) this.pluck(n.i - 5, t + 0.012, vel * 0.5);      // with its octave below
    });
    // a sweep up the strings into the first note
    if (s.k === 0 ? chance(0.6) : chance(0.1)) { const n = (rnd(6, 11)) | 0; for (let k = 0; k < n; k++) this.pluck(notes[0].i - n + k, t0 - 0.05 - 0.62 * (1 - k / n) ** 1.25, 0.1 + (0.14 * k) / n); }
    // left hand: a low string under each bar, sometimes rolled upward
    if (s.acc !== 'bare') for (let bar = 0; bar < 2; bar++) {
      const deg = bar ? cad : s.mode.home, j = deg + (deg < 3 ? 5 : 0), t = t0 + bar * 4 * beat + human();
      this.pluck(j, t, 0.34);
      if (s.acc === 'rolling') { this.pluck(j + 3, t + 0.5 * beat, 0.2); this.pluck(j + 5, t + beat, 0.22); this.pluck(j + 3, t + 1.5 * beat, 0.15); }
    }
    if (s.xiao && s.k > 0) for (let bar = 0; bar < 2; bar++) if (chance(0.8)) this.breath(62 + DEG[bar ? cad : pick([s.mode.home, s.mode.half])], t0 + (bar * 4 + 0.5) * beat, 3 * beat, 0.05);
    this.t = t0 + (8 + rnd(0.2, 1.1)) * beat; s.k++;
  }
}
