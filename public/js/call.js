// The video call: camera and microphone go straight from browser to browser (WebRTC), one link to each other player.
// The game server only tells us who is in the call and carries the browsers' connection notes between them.
export class Call {
  // send(msg) goes to the game server; changed() is called whenever something a tile on screen shows has changed
  constructor(send, changed) {
    this.send = send; this.changed = changed;
    this.on = false; this.cam = false; this.mic = false;
    this.local = null;                 // our MediaStream
    this.peers = new Map();            // their id -> { pc, stream, offerer }
    this.ice = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }]; this.iceAt = 0;
    // ?relay=1 sends every picture through the relay, to check that the relay works before a game night depends on it
    this.policy = /[?&]relay=1\b/.test(location.search) ? 'relay' : 'all';
    this.me = null;
  }
  // fresh relay servers from the table: links made from now on use them, and links that are up are told too
  setIce(list) {
    if (!Array.isArray(list) || !list.length) return;
    this.ice = list; this.iceAt = Date.now();
    // (links already up keep the servers they started with; any link made from now on uses these)
  }
  static get supported() { return typeof RTCPeerConnection === 'function' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }
  _tell() { this.send({ t: 'call', on: this.on, cam: this.cam, mic: this.mic }); this.changed(); }
  announce() { if (this.on) this.send({ t: 'call', on: true, cam: this.cam, mic: this.mic }); }      // after a reconnect

  async join() {
    if (this.on || this.joining) return;
    this.joining = true; this.abort = false;
    const video = { width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 20 } }, audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    // camera and microphone if we may; otherwise whichever we are given; otherwise just watch and listen
    for (const want of [{ video, audio }, { audio }, { video }]) {
      try { this.local = await navigator.mediaDevices.getUserMedia(want); break; } catch { this.local = null; }
    }
    this.joining = false;
    if (this.local) for (const t of this.local.getTracks()) this._watchTrack(t);
    if (this.abort) { this.abort = false; if (this.local) for (const t of this.local.getTracks()) t.stop(); this.local = null; this.changed(); return; }      // they changed their mind while the browser was asking
    this.on = true; this.cam = !!this._track('video'); this.mic = !!this._track('audio');
    this.watch = setInterval(() => { this._mend(); if (Date.now() - this.iceAt > 3 * 3600e3) { this.iceAt = Date.now(); this.send({ t: 'ice' }); } }, 3000);
    this._tell();
  }
  // The table's connection dropped: the server has told everyone we left the call, so every link starts afresh
  // when we are back (our camera and microphone stay as they are).
  reset() { for (const id of [...this.peers.keys()]) this._drop(id); this.changed(); }
  // A link that has failed, or has been struggling for a while, is torn down and made again by whichever side makes the calls.
  _mend() {
    const now = Date.now();
    for (const [id, p] of this.peers) {
      const st = p.pc.connectionState;
      if (st === 'connected') { p.badSince = 0; continue; }
      if (!p.badSince) p.badSince = now;
      const tooLong = st === 'failed' || st === 'closed' ? 0 : st === 'disconnected' ? 6000 : 12000;
      if (now - p.badSince > 12000) this.changed();
      if (now - p.badSince < tooLong) continue;
      this._drop(id);
      if (p.offerer) this._link(id, true);          // the other side replaces its end when the new offer arrives
      this.changed();
    }
  }
  leave() {
    if (this.joining) { this.abort = true; return; }
    if (!this.on) return;
    clearInterval(this.watch);
    this.on = this.cam = this.mic = false;           // first, so nothing redrawn meanwhile links us up again
    for (const id of [...this.peers.keys()]) this._drop(id);
    if (this.local) for (const t of this.local.getTracks()) t.stop();
    this.local = null;
    this._tell();
  }
  _watchTrack(t) {
    if (!t) return;
    t.onended = () => { if (!this.on) return; if (t.kind === 'video') this.cam = !!this._track('video'); else this.mic = !!this._track('audio'); this._tell(); };
  }
  _track(kind) { return this.local ? this.local.getTracks().find((t) => t.kind === kind && t.readyState === 'live') || null : null; }
  toggleMic() { const t = this._track('audio'); if (!t) return; t.enabled = !t.enabled; this.mic = t.enabled; this._tell(); }
  // Turning the camera off really lets go of it (the light goes out); turning it on asks for it again.
  async toggleCam() {
    if (!this.on || this.switching) return;
    this.switching = true;
    try { await this._toggleCam(); } finally { this.switching = false; }
  }
  async _toggleCam() {
    let t = this._track('video');
    if (t) { t.stop(); this.local.removeTrack(t); t = null; }
    else {
      try { const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 20 } } }); t = s.getVideoTracks()[0]; if (!this.on) { t.stop(); return; } if (!this.local) this.local = new MediaStream(); this.local.addTrack(t); this._watchTrack(t); } catch { t = null; }
    }
    for (const p of this.peers.values()) { const tr = p.pc.getTransceivers().find((x) => x.receiver.track.kind === 'video'); if (tr) tr.sender.replaceTrack(t).catch(() => {}); }
    this.cam = !!t; this._tell();
  }

  // who should we be linked to? `others` = ids of the other players now in the call
  sync(me, others) {
    this.me = me;
    if (!this.on) return;
    for (const id of [...this.peers.keys()]) if (!others.includes(id)) this._drop(id);
    for (const id of others) if (!this.peers.has(id) && me < id) this._link(id, true);      // of any two, the lower id makes the call
  }
  // Every link has a name of its own (sid), chosen by the side that calls. Notes carry it, so a note meant for a link
  // that has since been replaced is ignored, and an offer under a new name replaces whatever we still held.
  _link(id, offerer, sid = Math.random().toString(36).slice(2, 10)) {
    this._drop(id);                                   // never two links to one player
    const pc = new RTCPeerConnection({ iceServers: this.ice, iceTransportPolicy: this.policy, bundlePolicy: 'max-bundle' }), p = { pc, stream: new MediaStream(), offerer, sid, badSince: 0 };
    this.peers.set(id, p);
    pc.onicecandidate = (e) => { if (e.candidate && this.peers.get(id) === p) this.send({ t: 'rtc', to: id, d: { sid, ice: e.candidate } }); };
    pc.ontrack = (e) => { if (!p.stream.getTracks().includes(e.track)) p.stream.addTrack(e.track); this.changed(); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && offerer && this.peers.get(id) === p) this._offer(id, true);      // try another route first
      if (pc.connectionState === 'connected') this._tune(pc);
      this.changed();
    };
    if (offerer) {
      for (const kind of ['audio', 'video']) { const tr = pc.addTransceiver(kind, { direction: 'sendrecv' }), t = this._track(kind); if (t) tr.sender.replaceTrack(t).catch(() => {}); }
      this._tune(pc);
      this._offer(id, false);
    }
    return p;
  }
  // Small pictures need little: cap the video so a weak phone signal (or a relay) carries it easily, and when the
  // connection is poor let the picture drop frames before the voice suffers.
  _tune(pc) {
    for (const tr of pc.getTransceivers()) {
      const s = tr.sender, kind = tr.receiver.track.kind;
      try {
        const prm = s.getParameters(); if (!prm.encodings || !prm.encodings.length) continue;
        if (kind === 'video') { prm.encodings[0].maxBitrate = 450000; prm.encodings[0].maxFramerate = 20; prm.encodings[0].networkPriority = 'low'; prm.degradationPreference = 'maintain-resolution'; }
        else { prm.encodings[0].networkPriority = 'high'; prm.encodings[0].priority = 'high'; }
        s.setParameters(prm).catch(() => {});
      } catch {}
    }
  }
  async _offer(id, restart) {
    const p = this.peers.get(id); if (!p) return;
    if (p.pc.signalingState !== 'stable') return;      // an offer is already out; the watchdog will mend the link if it never lands
    try { await p.pc.setLocalDescription(await p.pc.createOffer({ iceRestart: restart })); this.send({ t: 'rtc', to: id, d: { sid: p.sid, sdp: p.pc.localDescription } }); } catch {}
  }
  // (does not announce the change itself: the caller does, once it has finished, or a redraw in the middle would re-link the peer)
  _drop(id) { const p = this.peers.get(id); if (!p) return; this.peers.delete(id); try { p.pc.close(); } catch {} }

  // a note from another player's browser; they are dealt with strictly one after another
  signal(from, d) { this.queue = (this.queue || Promise.resolve()).then(() => this._signal(from, d)); }
  async _signal(from, d) {
    if (!this.on || !d) return;
    let p = this.peers.get(from);
    try {
      if (d.sdp && d.sdp.type === 'offer') {
        if (p && p.sid !== d.sid) { this._drop(from); p = null; }      // they have started over: so do we
        if (!p) p = this._link(from, false, d.sid);
        await p.pc.setRemoteDescription(d.sdp);
        for (const tr of p.pc.getTransceivers()) { const t = this._track(tr.receiver.track.kind); tr.direction = 'sendrecv'; if (t) await tr.sender.replaceTrack(t); }
        this._tune(p.pc);
        await p.pc.setLocalDescription(await p.pc.createAnswer());
        this.send({ t: 'rtc', to: from, d: { sid: p.sid, sdp: p.pc.localDescription } });
      } else if (!p || p.sid !== d.sid) return;
      else if (d.sdp) await p.pc.setRemoteDescription(d.sdp);
      else if (d.ice) await p.pc.addIceCandidate(d.ice);
    } catch {}
  }
  streamOf(id) { const p = this.peers.get(id); return p ? p.stream : null; }
  linked(id) { const p = this.peers.get(id); return !!p && p.pc.connectionState === 'connected'; }
  // trouble reaching this player for a while (the watchdog keeps trying)
  stuck(id) { const p = this.peers.get(id); return !p || (p.badSince && Date.now() - p.badSince > 12000) || p.pc.connectionState === 'failed'; }
}
