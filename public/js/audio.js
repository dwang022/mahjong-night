// Sound: synthesized tile clacks, spoken calls via the browser's speech voices, and quiet music (see music.js). No audio files.
import { Music } from './music.js';

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch {} };

export class Sound {
  constructor() {
    this.on = get('mj_sound') !== '0'; this.voice = get('mj_voice') !== '0'; this.music = get('mj_music') !== '0';
    this.ctx = null; this.band = null; this.voices = [];
    // Browsers only let a page make sound after the visitor has touched it.
    const unlock = () => { const c = this._ctx(); if (!c) return; if (c.state === 'suspended') c.resume().then(() => this._tune(), () => {}); else this._tune(); };
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', () => this._tune());
    if ('speechSynthesis' in window) { const load = () => { this.voices = speechSynthesis.getVoices(); }; load(); speechSynthesis.addEventListener?.('voiceschanged', load); }
  }
  set(on) { this.on = on; put('mj_sound', on); }
  setVoice(on) { this.voice = on; put('mj_voice', on); }
  duck(on) { this.quiet = on; if (this.band) this.band.level(on ? 0.4 : 1); }      // keep under the conversation
  setMusic(on) { this.music = on; put('mj_music', on); this._ctx(); this._tune(); }
  _ctx() {
    if (!this.ctx) {
      try {
        const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        const n = c.sampleRate * 0.3, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
        this.noise = b; this.band = new Music(c, c.destination);
      } catch { this.ctx = null; }
    }
    return this.ctx;
  }
  // the music plays while the table is in view, and steps out when you look away
  _tune() {
    const c = this.ctx; if (!c || !this.band) return;
    if (this.music && !document.hidden && c.state === 'running') this.band.start(); else this.band.stop();
  }
  _clack(t, vol = 0.5, freq = 2600, dur = 0.05) {
    const c = this.ctx, src = c.createBufferSource(); src.buffer = this.noise;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq * (0.9 + Math.random() * 0.25); bp.Q.value = 1.4;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(bp).connect(g).connect(c.destination); src.start(t, Math.random() * 0.2, dur + 0.02);
    const o = c.createOscillator(), og = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(240, t); o.frequency.exponentialRampToValueAtTime(110, t + 0.05);
    og.gain.setValueAtTime(vol * 0.5, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.07); o.connect(og).connect(c.destination); o.start(t); o.stop(t + 0.08);
  }
  _chime(t, freq, vol, dur) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  play(name) {
    if (!this.on) return; const c = this._ctx(); if (!c || c.state !== 'running') return;
    const t = c.currentTime;
    if (name === 'clack') this._clack(t, 0.55);
    else if (name === 'pick') this._clack(t, 0.12, 3800, 0.025);
    else if (name === 'draw') this._clack(t, 0.2, 3200, 0.03);
    else if (name === 'deal') { this._clack(t, 0.3, 2400, 0.04); this._clack(t + 0.045, 0.22, 2900, 0.035); }
    else if (name === 'dice') for (let i = 0; i < 9; i++) this._clack(t + i * 0.09 + Math.random() * 0.04, 0.2 * (1 - i / 11), 4200, 0.02);
    else if (name === 'shuffle') for (let i = 0; i < 70; i++) this._clack(t + Math.random() * 3.3, 0.06 + Math.random() * 0.16, 1800 + Math.random() * 2200, 0.04);
    else if (name === 'win') this.band.flourish(t + 0.02);
    else if (name === 'turn') { this._chime(t, 1174.7, 0.06, 0.6); this._chime(t + 0.09, 1760, 0.035, 0.5); }
  }
  // Calls are spoken in Cantonese when the device has a voice for it, otherwise Mandarin, otherwise English.
  say(zh, en, seat = 0) {
    if (!this.on || !this.voice || !('speechSynthesis' in window)) return;
    const find = (re) => this.voices.find((v) => re.test(v.lang));
    const v = find(/^(zh[-_]HK|yue)/i) || find(/^zh[-_]TW/i) || find(/^zh/i);
    const u = new SpeechSynthesisUtterance(v ? zh : en);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
    u.rate = 1.15; u.pitch = [1, 0.8, 1.25, 0.95][seat % 4]; u.volume = 0.9;
    try { speechSynthesis.cancel(); speechSynthesis.speak(u); } catch {}
  }
}
