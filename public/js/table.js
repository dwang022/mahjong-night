// The 3D table: tiles, walls, hands, discards, and the hand interactions (arrange, draw, throw, grab).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { drawFace } from './tileart.js';

export const W = 2.6, H = 3.5, D = 1.8;
const PITCH = W + 0.06;
const HAND_Z = 40, WALL_Z = 25.5, WALL_SHIFT = 1.0, LANE_Z = 33, LANE_X = 30, DISC_Z0 = 9.95, DISC_PZ = H + 0.14, DISC_PX = W + 0.12, TABLE = 46;
const V3 = THREE.Vector3, QT = THREE.Quaternion;
const X = new V3(1, 0, 0), Y = new V3(0, 1, 0);
const rx = (deg) => new QT().setFromAxisAngle(X, (deg * Math.PI) / 180);
const Q = { stand: new QT(), mine: rx(-14), up: rx(-90), down: rx(90) };
const QSEAT = [0, 1, 2, 3].map((r) => new QT().setFromAxisAngle(Y, (r * Math.PI) / 2));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const hash = (n) => { let x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

function pose(rel, x, y, z, q, yaw = 0) {
  const p = new V3(x, y, z).applyQuaternion(QSEAT[rel]);
  const qq = QSEAT[rel].clone().multiply(q);
  if (yaw) qq.premultiply(new QT().setFromAxisAngle(Y, yaw));
  return { p, q: qq };
}

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}

export class Table {
  constructor(canvas, cb) {
    this.canvas = canvas; this.cb = cb;
    this.me = 0; this.view = null; this.myOrder = []; this.selected = null; this.drag = null; this.pending = null;
    this.zone = new Map(); this.introUntil = 0; this.timeouts = []; this.remote = new Map(); this.holdAt = 0;
    this.hintFaces = false;
    this.gfx = (location.search.match(/gfx=(\w+)/) || [])[1] || 'high';   // high | low | min
    this.low = this.gfx !== 'high';
    this.adaptive = !/gfx=/.test(location.search);
    this.zoom = 1; this.zoomTo = 1; this.handScale = 1; this.handZ = HAND_Z; this.laneX = this.laneLeft = LANE_X; this.handSize = 14;

    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(this.gfx === 'min' ? 0.5 : this.low ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = !this.low; r.shadowMap.type = THREE.PCFShadowMap;
    this.maxAniso = r.capabilities.getMaxAnisotropy();
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color('#0d0a09');
    scene.fog = new THREE.Fog('#0d0a09', 170, 420);
    const pm = new THREE.PMREMGenerator(r);
    if (this.gfx !== 'min') { scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.12; }
    this.camera = new THREE.PerspectiveCamera(44, 1, 1, 800);

    this._lights(); this._furniture(); this._tiles(); this._extras();
    this.ray = new THREE.Raycaster();
    this._bindPointer();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.clock = performance.now();
    const loop = (t) => { this._frame(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  // ---------- scene ----------
  _mat(p) {
    if (this.gfx === 'min') return new THREE.MeshLambertMaterial({ map: p.map || null, color: p.color || '#ffffff' });
    if (this.gfx === 'low' || p.clearcoat === undefined) { const { clearcoat, clearcoatRoughness, ...q } = p; return new THREE.MeshStandardMaterial(q); }
    return new THREE.MeshPhysicalMaterial(p);
  }
  _lights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight('#fff1d6', '#2a1a12', 0.08));
    // one shaded lamp hung low over the table: a pool of warm light that falls away toward the rim
    const lamp = this.lamp = new THREE.SpotLight('#ffdfa8', 10500, 420, 0.5, 0.75, 1.6);
    lamp.position.set(-30, 112, 40); lamp.target.position.set(0, 0, 4);   // a little off centre, so tiles throw a shadow
    lamp.castShadow = true; lamp.shadow.mapSize.set(2048, 2048); lamp.shadow.bias = -0.0004; lamp.shadow.normalBias = 0.05;
    lamp.shadow.camera.near = 50; lamp.shadow.camera.far = 240; lamp.shadow.radius = 4; lamp.shadow.blurSamples = 12;
    s.add(lamp, lamp.target);
    const fill = new THREE.DirectionalLight('#ffd9b8', 0.3); fill.position.set(10, 55, 120); s.add(fill);
    const rim = new THREE.DirectionalLight('#9fb4ff', 0.22); rim.position.set(-40, 60, -120); s.add(rim);
  }
  _furniture() {
    const s = this.scene;
    const felt = canvasTex(512, 512, (c, w, h) => {
      c.fillStyle = '#1e5d45'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 26000; i++) {
        const x = Math.random() * w, y = Math.random() * h, l = 1 + Math.random() * 2.5, a = Math.random() * Math.PI;
        c.strokeStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)'; c.lineWidth = 0.7;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
      }
    }, 5);
    felt.anisotropy = this.maxAniso;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(TABLE * 2, TABLE * 2), this._mat({ map: felt, roughness: 0.96, metalness: 0 }));
    top.rotation.x = -Math.PI / 2; top.receiveShadow = true; s.add(top);
    const wood = canvasTex(512, 128, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#5a2a1c'); g.addColorStop(0.5, '#6d3524'); g.addColorStop(1, '#43190f');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 260; i++) { c.strokeStyle = `rgba(${20 + Math.random() * 30},${6 + Math.random() * 10},4,${0.12 + Math.random() * 0.2})`; c.lineWidth = 0.5 + Math.random() * 1.6; const y = Math.random() * h; c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(w * 0.3, y + Math.random() * 8 - 4, w * 0.7, y + Math.random() * 8 - 4, w, y + Math.random() * 6 - 3); c.stroke(); }
    });
    const woodMat = this._mat({ map: wood, roughness: 0.38, metalness: 0.05 });
    const rimW = 6, rimH = 2.2;
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new RoundedBoxGeometry(TABLE * 2 + rimW * 2, rimH + 3, rimW, 3, 0.9), woodMat);
      m.position.copy(new V3(0, rimH / 2 - 1.5, TABLE + rimW / 2).applyQuaternion(QSEAT[i])); m.quaternion.copy(QSEAT[i]);
      m.castShadow = true; m.receiveShadow = true; s.add(m);
    }
    const apron = new THREE.Mesh(new THREE.BoxGeometry(TABLE * 2 + 8, 9, TABLE * 2 + 8), new THREE.MeshStandardMaterial({ color: '#2a100a', roughness: 0.6 }));
    apron.position.y = -6; s.add(apron);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(520, 48), new THREE.MeshStandardMaterial({ color: '#1a120e', roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -72; floor.receiveShadow = false; s.add(floor);
    // warm pool of light on the floor and a few out-of-focus lamps far away, so the room has depth
    const glow = canvasTex(256, 256, (c) => { const g = c.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, 'rgba(255,196,120,0.55)'); g.addColorStop(0.4, 'rgba(255,160,80,0.16)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 256, 256); });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), new THREE.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, opacity: 0.5 }));
    pool.rotation.x = -Math.PI / 2; pool.position.y = -71.5; s.add(pool);
    const bokehMat = (col) => new THREE.SpriteMaterial({ map: glow, color: col, transparent: true, depthWrite: false, opacity: 0.55, blending: THREE.AdditiveBlending, fog: false });
    for (const [x, y, z, sc, col] of [[-150, 60, -260, 70, '#ffb070'], [120, 85, -300, 90, '#ff9a5a'], [20, 110, -330, 60, '#ffd9a0'], [-260, 40, -120, 80, '#c0503a'], [270, 50, -150, 85, '#ffb070'], [-60, 30, -340, 46, '#e04a36'], [200, 20, -330, 40, '#f0c070']]) {
      const sp = new THREE.Sprite(bokehMat(col)); sp.position.set(x, y, z); sp.scale.setScalar(sc); s.add(sp);
    }
    this.glowTex = glow;
    // a cup of tea at each corner, as there always is
    const prof = [[0, 0], [1.9, 0], [2.05, 0.25], [2.5, 1.6], [3.05, 3.5], [3.15, 4.3], [2.95, 4.3], [2.4, 1.9], [1.9, 0.6], [0, 0.55]].map(([x, y]) => new THREE.Vector2(x, y));
    const cupGeo = new THREE.LatheGeometry(prof, this.gfx === 'min' ? 12 : 40);
    const cupMat = this._mat({ color: '#f4f1ea', roughness: 0.18, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.1 });
    cupMat.side = THREE.DoubleSide;
    const teaMat = this._mat({ color: '#7a3d12', roughness: 0.08, metalness: 0 });
    const bandMat = new THREE.MeshBasicMaterial({ color: '#1c4c9a' });
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const cup = new THREE.Mesh(cupGeo, cupMat); cup.castShadow = true; cup.receiveShadow = true; g.add(cup);
      const tea = new THREE.Mesh(new THREE.CircleGeometry(2.78, 32), teaMat); tea.rotation.x = -Math.PI / 2; tea.position.y = 3.3; g.add(tea);
      const band = new THREE.Mesh(new THREE.TorusGeometry(3.1, 0.07, 6, 48), bandMat); band.rotation.x = Math.PI / 2; band.position.y = 3.95; g.add(band);
      g.position.copy(new V3(40.5, 0, 41).applyQuaternion(QSEAT[i])); g.scale.setScalar(0.92);
      s.add(g);
    }
  }
  _tiles() {
    const geo = new RoundedBoxGeometry(W, H, D, 4, 0.3);
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    for (const g of geo.groups) {
      for (let i = g.start; i < g.start + g.count; i++) {
        if (g.materialIndex === 4) uv.setXY(i, pos.getX(i) / W + 0.5, pos.getY(i) / H + 0.5);
        else uv.setXY(i, 0.5, pos.getZ(i) / D + 0.5);
      }
    }
    uv.needsUpdate = true;
    // Regroup into two draw calls per tile (body, face) instead of six: put the face triangles last.
    {
      const face = geo.groups.find((g) => g.materialIndex === 4), order = [];
      for (const g of geo.groups) if (g !== face) for (let i = g.start; i < g.start + g.count; i++) order.push(i);
      const bodyCount = order.length;
      for (let i = face.start; i < face.start + face.count; i++) order.push(i);
      for (const name of Object.keys(geo.attributes)) {
        const at = geo.attributes[name], n = at.itemSize, src = at.array, dst = new src.constructor(src.length);
        order.forEach((from, to) => { for (let k = 0; k < n; k++) dst[to * n + k] = src[from * n + k]; });
        geo.setAttribute(name, new THREE.BufferAttribute(dst, n));
      }
      geo.clearGroups(); geo.addGroup(0, bodyCount, 0); geo.addGroup(bodyCount, order.length - bodyCount, 1);
    }
    this.tileGeo = geo;
    const bodyTex = canvasTex(8, 256, (c, w, h) => {
      // canvas y=0 is the tile's face side (v=1), y=h the back
      const split = h * 0.56;
      const gi = c.createLinearGradient(0, 0, 0, split); gi.addColorStop(0, '#f5eeda'); gi.addColorStop(1, '#ebe1c6');
      c.fillStyle = gi; c.fillRect(0, 0, w, split);
      const gg = c.createLinearGradient(0, split, 0, h); gg.addColorStop(0, '#16805f'); gg.addColorStop(1, '#0f6a4d');
      c.fillStyle = gg; c.fillRect(0, split, w, h - split);
      c.fillStyle = 'rgba(0,40,25,0.55)'; c.fillRect(0, split - 1, w, 2);
    });
    bodyTex.minFilter = THREE.LinearFilter; bodyTex.generateMipmaps = false;
    const phys = { roughness: 0.2, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.2 };
    this.bodyMat = this._mat({ map: bodyTex, ...phys });
    this.faceMats = [];
    this.blankMat = this._mat({ color: '#f5eeda', ...phys });
    this._buildFaces();
    this.tiles = [null];
    for (let uid = 1; uid <= 144; uid++) {
      const mesh = new THREE.Mesh(geo, [this.bodyMat, this.blankMat]);
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.uid = uid; mesh.visible = false;
      this.scene.add(mesh);
      this.tiles.push({ uid, mesh, kind: -1, tp: new V3(), tq: new QT(), ts: 1, anim: null, queue: [], follow: null });
    }
  }
  _buildFaces() {
    const phys = { roughness: 0.24, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.22 };
    for (let k = 0; k < 42; k++) {
      const tex = new THREE.CanvasTexture(drawFace(document.createElement('canvas'), k, this.hintFaces));
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.maxAniso;
      if (this.faceMats[k]) { this.faceMats[k].map.dispose(); this.faceMats[k].map = tex; this.faceMats[k].needsUpdate = true; }
      else this.faceMats[k] = this._mat({ map: tex, ...phys });
    }
  }
  setHintFaces(on) { if (on !== this.hintFaces) { this.hintFaces = on; this._buildFaces(); } }
  _extras() {
    // halos: a soft outline that marks the tile you may take / the tile just thrown
    const halo = () => { const m = new THREE.Mesh(new RoundedBoxGeometry(W + 0.5, H + 0.5, D + 0.5, 3, 0.5), new THREE.MeshBasicMaterial({ color: '#ffd76a', transparent: true, opacity: 0.6, side: THREE.BackSide, depthWrite: false })); m.visible = false; this.scene.add(m); return m; };
    this.haloTake = halo(); this.haloLast = halo(); this.haloLast.material.color.set('#ff7a55'); this.haloWall = halo(); this.haloCoach = halo();
    // turn glow on the felt in front of the player to move
    const g = this.turnGlow = new THREE.Mesh(new THREE.PlaneGeometry(64, 26), new THREE.MeshBasicMaterial({ map: this.glowTex, color: '#ffe9b0', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    g.rotation.x = -Math.PI / 2; g.position.y = 0.06; this.scene.add(g); this.turnRel = -1;
    // dice
    const pips = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
    const dieMat = (v) => new THREE.MeshPhysicalMaterial({ roughness: 0.25, clearcoat: 0.6, map: canvasTex(128, 128, (c) => { c.fillStyle = '#f7f1e3'; c.fillRect(0, 0, 128, 128); for (const [x, y] of pips[v]) { c.fillStyle = v === 1 || v === 4 ? '#b4221c' : '#1b2238'; c.beginPath(); c.arc(64 + x * 32, 64 + y * 32, v === 1 ? 22 : 12, 0, 7); c.fill(); } }) });
    const mats = [2, 5, 1, 6, 3, 4].map(dieMat); // +x -x +y -y +z -z
    this.dice = [0, 1, 2].map(() => { const m = new THREE.Mesh(new RoundedBoxGeometry(1.5, 1.5, 1.5, 3, 0.22), mats); m.castShadow = true; m.visible = false; this.scene.add(m); return { mesh: m, anim: null }; });
  }
  static dieQuat(v) {
    const e = { 1: [0, 0, 0], 6: [Math.PI, 0, 0], 2: [0, 0, Math.PI / 2], 5: [0, 0, -Math.PI / 2], 3: [-Math.PI / 2, 0, 0], 4: [Math.PI / 2, 0, 0] }[v];
    return new QT().setFromEuler(new THREE.Euler(e[0], e[1], e[2]));
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight, a = w / h;
    this.renderer.setSize(w, h, false);
    // Sit the camera where a player's eyes would be. On tall, narrow screens rise up and look down more,
    // and tip your own tiles back to match, so the hand stays readable.
    const t = Math.max(0, Math.min(1, (1.25 - a) / 0.65));
    const cam = this.camera; cam.aspect = a; cam.fov = 46 + t * 18;
    const elev = ((40 + t * 16) * Math.PI) / 180;
    const target = new V3(0, 0, 16 - t * 9), dir = new V3(0, Math.sin(elev), Math.cos(elev));
    this.lean = rx(-(14 + t * 24));
    cam.updateProjectionMatrix();
    // pull back until what matters fits: both neighbours on wide screens, at least your whole hand on tall ones
    const half = this.handSize / 2;           // fourteen tiles across at most, or seventeen in the Taiwanese game
    const must = t > 0 ? [new V3((half + 1.1) * PITCH, 2, HAND_Z)] : [new V3(41.5, 2, 0), new V3((half + 0.9) * PITCH, 2, HAND_Z)];
    let dist = 60.7;
    for (let i = 0; i < 6; i++) {
      cam.position.copy(target).addScaledVector(dir, dist); cam.lookAt(target); cam.updateMatrixWorld();
      const worst = Math.max(...must.map((p) => Math.abs(p.clone().project(cam).x)));
      if (worst <= 0.965) break;
      dist *= worst / 0.955;
    }
    this.baseDist = dist; this.camTarget = target; this.camDir = dir;
    // On a narrow screen your own tiles are held closer to you, as large as the width allows, so they stay readable.
    const edge = Math.abs(new V3((half + 0.3) * PITCH, H / 2, HAND_Z).project(cam).x);
    this.handScale = t > 0 ? Math.max(1, Math.min(1.5, 0.95 / edge)) : 1; this.handZ = HAND_Z + (this.handScale - 1) * 4;
    // Sets and flowers start from each player's right-hand corner. Yours, and those of the player on your left
    // (whose corner is the one nearest you), are drawn in as far as it takes to stay on screen.
    this.laneX = LANE_X * Math.min(1, 0.97 / Math.abs(new V3(LANE_X, 1, LANE_Z).project(cam).x));
    let ll = LANE_X; const probe = new V3();
    while (ll > -8 && Math.abs(probe.set(-(LANE_Z + H / 2), 1, ll).project(cam).x) > 0.985) ll -= 1;
    this.laneLeft = ll;
    cam.position.copy(target).addScaledVector(dir, this.baseDist * this.zoom); cam.lookAt(target);
    this.camHome = cam.position.clone();
    if (this.view && performance.now() >= this.introUntil) this.layout();
    this.stillFrames = 0;
  }

  // ---------- state -> tile targets ----------
  setStill(on) { if (on !== this.still) { this.still = on; } this.stillFrames = 0; }
  setState(view, me, { fresh = false, snap = false } = {}) {
    const prevNo = this.view ? this.view.no : -1;
    this.view = view; this.me = me < 0 ? 0 : me; this.spectator = me < 0;
    if (!view) { for (const t of this.tiles) if (t) t.mesh.visible = false; this.haloTake.visible = this.haloLast.visible = this.haloWall.visible = this.haloCoach.visible = false; this.turnRel = -1; for (const d of this.dice) d.mesh.visible = false; return; }
    for (let uid = 1; uid <= 144; uid++) this._setKind(uid, view.faces[uid] ?? -1);
    const size = view.sets === 5 ? 17 : 14; if (size !== this.handSize) { this.handSize = size; this.resize(); }
    if (view.no !== prevNo) { this.selected = null; this.pending = null; this.drag = null; }
    this._syncOrder();
    if (fresh) return this._intro();
    if (snap || view.no !== prevNo) this._stopIntro();      // a different table: whatever deal was being animated is over
    if (performance.now() < this.introUntil) return;       // intro script is still moving tiles
    this.layout(snap || view.no !== prevNo ? { snap: true } : {});
    if (snap || view.no !== prevNo) this._placeDice(true);
  }
  _stopIntro() {
    for (const id of this.timeouts) clearTimeout(id);
    this.timeouts = []; this.introUntil = 0;
    for (const t of this.tiles) if (t) t.queue = [];
  }
  _setKind(uid, kind) {
    const t = this.tiles[uid]; if (t.kind === kind) return;
    t.kind = kind; t.mesh.material[1] = kind >= 0 ? this.faceMats[kind] : this.blankMat;
  }
  _syncOrder() {
    const hand = this.spectator ? [] : this.view.hands[this.me];
    const set = new Set(hand);
    this.myOrder = this.myOrder.filter((u) => set.has(u));
    const have = new Set(this.myOrder);
    for (const u of hand) if (!have.has(u)) this.myOrder.push(u);
    if (this.selected && !set.has(this.selected)) this.selected = null;
    if (this.pending && !set.has(this.pending.uid)) this.pending = null;
  }
  setOrder(order) { if (this.dealing()) return; this.myOrder = order.slice(); this._syncOrder(); this.layout(); }
  dealing() { return performance.now() < this.introUntil; }

  targets() {
    const v = this.view, me = this.me, T = new Map(), Z = new Map();
    const rel = (s) => (s - me + 4) % 4;
    const end = v.phase === 'end';
    const winUid = end && v.result && v.result.type === 'win' && v.result.from >= 0 && !v.claimRob ? v.result.uid : null;
    const winFromDiscard = winUid && v.discards[v.result.from].includes(winUid);
    for (let s = 0; s < 4; s++) {
      const r = rel(s), mine = s === me && !this.spectator;
      // hand
      let list = mine ? this.myOrder.slice() : v.hands[s].slice();
      let gapAt = -1;
      if (mine && this.drag && this.drag.kind === 'hand' && this.drag.moved) { list = list.filter((u) => u !== this.drag.uid); gapAt = this.drag.mode === 'hand' ? this.drag.insert : -1; }
      if (mine && this.pending) list = list.filter((u) => u !== this.pending.uid);
      const n = list.length + (gapAt >= 0 ? 1 : 0);
      const drawnApart = v.phase === 'discard' && v.turn === s && v.drawn && list[list.length - 1] === v.drawn && gapAt < 0;
      const won = end && v.result.winners.some((w) => w.seat === s);
      list.forEach((u, i) => {
        const slot = gapAt >= 0 && i >= gapAt ? i + 1 : i;
        let x = (slot - (n - 1) / 2) * PITCH - (drawnApart ? 0.45 : 0) - (won && winFromDiscard ? 1.9 : 0);
        if (drawnApart && i === list.length - 1) x += 0.9;
        const hs = mine && !end ? this.handScale : 1;
        if (end) T.set(u, pose(r, x, D / 2, HAND_Z - (won ? 1.2 : 0), Q.up));
        else if (mine) T.set(u, pose(r, x * hs, (H / 2 + (u === this.selected ? 1.0 : u === this.coachUid ? 0.75 : u === this.hover ? 0.3 : 0)) * hs + 0.12, this.handZ, this.lean));
        else T.set(u, pose(r, x, H / 2, HAND_Z, Q.stand));
        Z.set(u, { zone: 'hand', seat: s, scale: hs });
      });
      if (won && winFromDiscard && s === v.result.winners[0].seat) {
        T.set(winUid, pose(r, ((list.length + 1) / 2) * PITCH - 0.6, D / 2, HAND_Z - 1.2, Q.up)); Z.set(winUid, { zone: 'win', seat: s });
      }
      // flowers then melds, laid out from the player's right-hand corner
      let x = r === 0 ? this.laneX : r === 3 ? this.laneLeft : LANE_X;
      for (const u of v.flowers[s]) { T.set(u, pose(r, x - W / 2, D / 2, LANE_Z, Q.up)); Z.set(u, { zone: 'flower', seat: s }); x -= PITCH; }
      if (v.flowers[s].length) x -= 1.0;
      for (const m of v.melds[s]) {
        m.uids.forEach((u, i) => {
          const known = v.faces[u] !== undefined;
          const faceDown = m.concealed && !end && (!known || i === 0 || i === 3);
          T.set(u, pose(r, x - W / 2, D / 2, LANE_Z, faceDown ? Q.down : Q.up)); Z.set(u, { zone: 'meld', seat: s }); x -= PITCH;
        });
        x -= 0.8;
      }
      // discards: rows of six, growing toward the player
      v.discards[s].forEach((u, i) => {
        if (u === winUid && winFromDiscard) return;
        const row = Math.min(3, (i / 6) | 0), col = row < 3 ? i % 6 : i - 18;
        const j = hash(u + v.no * 13);
        T.set(u, pose(r, (col - 2.5) * DISC_PX + (j - 0.5) * 0.16, D / 2, DISC_Z0 + row * DISC_PZ + (hash(u * 3.3) - 0.5) * 0.16, Q.up, (hash(u * 7.7) - 0.5) * 0.09));
        Z.set(u, { zone: 'discard', seat: s });
      });
    }
    // wall
    this.drawUid = null;
    for (let i = 0; i < 144; i++) {
      const u = v.wallOrder[i]; if (T.has(u)) continue;
      T.set(u, this._wallPose(i)); Z.set(u, { zone: 'wall', slot: i });
      if (this.drawUid == null) this.drawUid = u;
    }
    return { T, Z };
  }
  _wallPose(i) {
    const v = this.view, g = (v.brk + (i >> 1)) % 72, seat = (4 - ((g / 18) | 0)) % 4, p = g % 18;
    const r = (seat - this.me + 4) % 4;
    return pose(r, 8.5 * PITCH - p * PITCH + WALL_SHIFT, i % 2 === 0 ? D * 1.5 + 0.02 : D * 0.5, WALL_Z, Q.down);
  }

  layout({ snap = false, delayFor = null, dur = null } = {}) {
    if (!this.view) return;
    const { T, Z } = this.targets();
    const now = performance.now();
    for (let uid = 1; uid <= 144; uid++) {
      const t = this.tiles[uid], tg = T.get(uid), z = Z.get(uid), prev = this.zone.get(uid);
      this.zone.set(uid, z);
      if (!tg) continue;
      t.mesh.visible = true;
      if (this.drag && this.drag.uid === uid && this.drag.moved) continue;
      t.ts = (z && z.scale) || 1; if (snap) t.mesh.scale.setScalar(t.ts);
      if (this.pending && this.pending.uid === uid) continue;
      if (this.remote.has(uid) && !snap) { if (z && (z.zone === 'hand' || z.zone === 'discard')) continue; this.remote.delete(uid); }
      if (snap) { t.anim = null; t.follow = null; t.tp.copy(tg.p); t.tq.copy(tg.q); t.mesh.position.copy(tg.p); t.mesh.quaternion.copy(tg.q); continue; }
      if (t.tp.distanceToSquared(tg.p) < 1e-5 && Math.abs(t.tq.dot(tg.q)) > 0.99999 && !t.follow) continue;
      t.tp.copy(tg.p); t.tq.copy(tg.q); t.follow = null;
      const dist = t.mesh.position.distanceTo(tg.p);
      const sameZone = prev && z && prev.zone === z.zone;
      const d = dur ?? (sameZone && dist < 12 ? 150 : Math.min(520, 230 + dist * 3.4));
      const lift = sameZone && dist < 12 ? 0 : Math.min(7, 1.2 + dist * 0.07);
      t.anim = { p0: t.mesh.position.clone(), q0: t.mesh.quaternion.clone(), p1: tg.p.clone(), q1: tg.q.clone(), t0: now + (delayFor ? delayFor(uid, z) : 0), dur: d, lift, land: z && z.zone === 'discard' && !sameZone };
    }
    this._marks();
  }
  _marks() {
    const v = this.view;
    const can = this.cb.options();
    const take = can.draw ? this.drawUid : can.claim && v.claim ? v.claim.uid : null;
    this.takeUid = take;
    this.wallUid = !can.draw && can.passDraw ? this.drawUid : null;
    this.lastUid = v.lastDiscard && v.phase !== 'end' && this.zone.get(v.lastDiscard.uid)?.zone === 'discard' ? v.lastDiscard.uid : null;
    this.turnRel = v.phase === 'end' || v.phase === 'dealing' ? -1 : (v.turn - this.me + 4) % 4;
  }

  // ---------- opening sequence: wash the tiles, build the walls, roll, deal ----------
  _intro() {
    const v = this.view, now = performance.now(), quick = !!(this.cb.quickDeal && this.cb.quickDeal());
    for (const id of this.timeouts) clearTimeout(id); this.timeouts = [];
    const T = quick ? { build: 60, stagger: 5, roll: 650, deal: 1500, batch: 125, single: 70, end: 3950 } : { build: 2150, stagger: 14, roll: 4000, deal: 5600, batch: 290, single: 160, end: 9850 };
    this.introUntil = now + T.end - 50;
    this.zone.clear(); this.turnRel = -1; this.takeUid = this.lastUid = null; this.remote.clear();
    const washPose = (uid, k) => {
      const a = hash(uid * 1.7 + k * 9.1) * Math.PI * 2, rad = 4 + hash(uid * 2.3 + k * 5.3) * 21;
      return { p: new V3(Math.cos(a) * rad, D / 2 + ((uid + k) % 3) * 0.02, Math.sin(a) * rad * 0.8), q: new QT().setFromAxisAngle(Y, hash(uid * 4.1 + k) * 6.28).multiply(Q.down) };
    };
    for (let i = 0; i < 144; i++) {
      const uid = v.wallOrder[i], t = this.tiles[uid], w0 = washPose(uid, 0);
      t.mesh.visible = true; t.follow = null; t.anim = null; t.ts = 1; t.mesh.scale.setScalar(1);
      t.mesh.position.copy(w0.p); t.mesh.quaternion.copy(w0.q); t.tp.copy(w0.p); t.tq.copy(w0.q);
      t.queue = [];
      if (!quick) for (let k = 1; k <= 3; k++) { const w = washPose(uid, k); t.queue.push({ at: now + 80 + (k - 1) * 620 + hash(uid + k) * 120, p: w.p, q: w.q, dur: 560, lift: 0 }); }
      const wp = this._wallPose(i);
      const stack = i >> 1;
      t.queue.push({ at: now + T.build + ((stack * 7) % 72) * T.stagger + (i % 2 === 0 ? (quick ? 160 : 420) : 0), p: wp.p, q: wp.q, dur: quick ? 380 : 520, lift: i % 2 === 0 ? 3.2 : 1.2 });
    }
    this.cb.sound('shuffle');
    this.timeouts.push(setTimeout(() => this._rollDice(quick), T.roll));
    // deal, in the order tiles really leave the wall
    this.timeouts.push(setTimeout(() => {
      const slotOf = new Map(); v.wallOrder.forEach((u, i) => slotOf.set(u, i));
      const dealt = v.sets === 5 ? 64 : 48, batch = T.batch * (v.sets === 5 ? 0.78 : 1);      // tiles that leave the wall four at a time
      this.layout({ delayFor: (uid, z) => { if (!z || z.zone !== 'hand') return 0; const i = slotOf.get(uid); return i < dealt ? ((i / 4) | 0) * batch + (i % 4) * 22 : (dealt / 4) * batch + (i - dealt) * T.single; } });
      for (let b = 0; b <= dealt / 4; b++) this.timeouts.push(setTimeout(() => this.cb.sound('deal'), b * batch + 120));
    }, T.deal));
    this.timeouts.push(setTimeout(() => { this.introUntil = 0; if (this.view) this.layout(); }, T.end));
  }
  _rollDice(quick) {
    const v = this.view; if (!v) return;
    const now = performance.now();
    const dealerRel = (v.dealer - this.me + 4) % 4;
    this.dice.forEach((d, i) => {
      const from = pose(dealerRel, (i - 1) * 3, 6, 18, new QT()).p;
      const mid = new V3((i - 1) * 3.2 + (hash(v.no * 3 + i) - 0.5) * 3, 0.75, (hash(v.no * 5 + i) - 0.5) * 5);
      d.mesh.visible = true; d.mesh.position.copy(from);
      d.anim = { p0: from, p1: mid, q1: Table.dieQuat(v.dice[i]).premultiply(new QT().setFromAxisAngle(Y, hash(v.no + i * 7) * 6.28)), t0: now, dur: quick ? 650 : 1000, spin: new V3(hash(i + 1) * 9 + 6, hash(i + 2) * 9 + 4, hash(i + 3) * 9 + 5) };
    });
    this.cb.sound('dice');
    this.timeouts.push(setTimeout(() => this._placeDice(false), quick ? 950 : 1500));
  }
  // After the roll the dice rest by the dealer's right hand — the traditional dealer marker.
  _placeDice(snap) {
    const v = this.view; if (!v) return;
    const r = (v.dealer - this.me + 4) % 4, now = performance.now();
    this.dice.forEach((d, i) => {
      const tg = pose(r, 23.4 + i * 1.85, 0.75, 36.7 + (i % 2) * 0.35, new QT());
      const q = Table.dieQuat(v.dice[i]).premultiply(new QT().setFromAxisAngle(Y, hash(v.no + i * 7) * 6.28));
      d.mesh.visible = true;
      if (snap) { d.anim = null; d.mesh.position.copy(tg.p); d.mesh.quaternion.copy(q); }
      else d.anim = { p0: d.mesh.position.clone(), p1: tg.p, q0: d.mesh.quaternion.clone(), q1: q, t0: now, dur: 620, lift: 4 };
    });
  }

  // ---------- frame ----------
  _frame(now) {
    const dt = Math.min(0.05, (now - this.clock) / 1000); this.clock = now;
    for (let uid = 1; uid <= 144; uid++) {
      const t = this.tiles[uid];
      if (t.queue.length && now >= t.queue[0].at) {
        const k = t.queue.shift();
        t.tp.copy(k.p); t.tq.copy(k.q);
        t.anim = { p0: t.mesh.position.clone(), q0: t.mesh.quaternion.clone(), p1: k.p, q1: k.q, t0: now, dur: k.dur, lift: k.lift };
      }
      if (t.mesh.scale.x !== t.ts) { const sc = t.mesh.scale.x + (t.ts - t.mesh.scale.x) * Math.min(1, dt * 14); t.mesh.scale.setScalar(Math.abs(sc - t.ts) < 0.004 ? t.ts : sc); }
      if (t.follow) {
        const a = 1 - Math.exp(-dt * 26);
        t.mesh.position.lerp(t.follow.p, a); t.mesh.quaternion.slerp(t.follow.q, a);
      } else if (t.anim) {
        const a = t.anim; if (now < a.t0) continue;
        const u = Math.min(1, (now - a.t0) / a.dur), e = ease(u);
        t.mesh.position.lerpVectors(a.p0, a.p1, e); t.mesh.position.y += Math.sin(Math.PI * e) * a.lift;
        t.mesh.quaternion.slerpQuaternions(a.q0, a.q1, e);
        if (u >= 1) { if (a.land) this.cb.sound('clack'); t.anim = null; }
      }
    }
    for (const d of this.dice) {
      const a = d.anim; if (!a || now < a.t0) continue;
      const u = Math.min(1, (now - a.t0) / a.dur);
      if (a.spin) {
        const e = 1 - Math.pow(1 - u, 2);
        d.mesh.position.lerpVectors(a.p0, a.p1, e); d.mesh.position.y += Math.abs(Math.sin(u * Math.PI * 2.5)) * (1 - u) * 5;
        const s = (1 - u) * 1.4;
        d.mesh.quaternion.copy(a.q1).multiply(new QT().setFromEuler(new THREE.Euler(a.spin.x * s, a.spin.y * s, a.spin.z * s)));
      } else {
        const e = ease(u);
        d.mesh.position.lerpVectors(a.p0, a.p1, e); d.mesh.position.y += Math.sin(Math.PI * e) * a.lift; d.mesh.quaternion.slerpQuaternions(a.q0, a.q1, e);
      }
      if (u >= 1) d.anim = null;
    }
    // If the machine is struggling, quietly trade shadows and resolution for a steady frame rate.
    if (this.adaptive && this.gfx === 'high' && !document.hidden) {
      this.perfT = (this.perfT || 0) + dt; this.perfN = (this.perfN || 0) + 1;
      if (this.perfN >= 90) {
        const avg = this.perfT / this.perfN; this.perfT = this.perfN = 0;
        this.slow = avg > 0.042 ? (this.slow || 0) + 1 : 0;
        if (this.slow >= 2) {
          this.slow = 0; this.degraded = (this.degraded || 0) + 1;
          if (this.degraded === 1) { this.renderer.shadowMap.enabled = false; this.lamp.castShadow = false; this.scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); }); }
          else if (this.degraded === 2) { this.renderer.setPixelRatio(1); this.renderer.setSize(window.innerWidth, window.innerHeight, false); }
          else if (this.degraded === 3) { this.renderer.setPixelRatio(0.7); this.renderer.setSize(window.innerWidth, window.innerHeight, false); this.gfx = 'low'; }
        }
      }
    }
    if (this.drag && this.drag.moved && this.lastHold && this.lastHold.uid === this.drag.uid && now - this.holdAt > 450) { this.holdAt = now; this.cb.hold(this.lastHold); }
    for (const [uid, r] of this.remote) if (now - r.at > 1800) { this.remote.delete(uid); const t = this.tiles[uid]; t.follow = null; t.tp.set(0, -99, 0); if (this.view) this.layout(); }
    const pulse = 0.5 + 0.5 * Math.sin(now / 260);
    const put = (halo, uid, base, amp) => {
      const t = uid ? this.tiles[uid] : null;
      if (!t || !t.mesh.visible || (this.drag && this.drag.uid === uid && this.drag.moved)) { halo.visible = false; return; }
      halo.visible = true; halo.position.copy(t.mesh.position); halo.quaternion.copy(t.mesh.quaternion); halo.scale.copy(t.mesh.scale); halo.material.opacity = base + amp * pulse;
    };
    put(this.haloTake, this.takeUid, 0.45, 0.5);
    put(this.haloWall, this.wallUid, 0.2, 0.3);
    put(this.haloCoach, this.coachUid, 0.55, 0.45);
    put(this.haloLast, this.lastUid && this.lastUid !== this.takeUid ? this.lastUid : null, 0.3, 0.25);
    const g = this.turnGlow, want = this.turnRel >= 0 ? 0.3 + 0.08 * pulse : 0;
    g.material.opacity += (want - g.material.opacity) * Math.min(1, dt * 6);
    if (this.turnRel >= 0) { const p = pose(this.turnRel, 0, 0.06, 36.5, new QT()); g.position.copy(p.p); g.rotation.z = (this.turnRel * Math.PI) / 2; }
    // lean in / sit back (wheel or pinch), plus a touch of parallax so the table reads as a real space
    if (Math.abs(this.zoomTo - this.zoom) > 0.0005) {
      this.zoom += (this.zoomTo - this.zoom) * Math.min(1, dt * 9);
      this.camHome.copy(this.camTarget).addScaledVector(this.camDir, this.baseDist * this.zoom);
      this.camera.position.z = this.camHome.z;
    }
    if (this.camHome) {
      const c = this.camera, px = this.px || 0, py = this.py || 0;
      const tx = this.camHome.x + px * 2.4, ty = this.camHome.y - py * 1.1;
      c.position.x += (tx - c.position.x) * Math.min(1, dt * 4); c.position.y += (ty - c.position.y) * Math.min(1, dt * 4);
      c.lookAt(this.camTarget);
    }
    // Behind the lobby the table is a still life: draw a few frames, then rest until something changes.
    if (this.still && ++this.stillFrames > 4) return;
    this.renderer.render(this.scene, this.camera);
    if (this.cb.frame) this.cb.frame();
  }

  // the tutorial points at one tile in your hand
  setCoach(uid) { uid = uid || null; if (uid !== this.coachUid) { this.coachUid = uid; if (this.view && performance.now() >= this.introUntil) this.layout(); } }
  setZoom(z) { this.zoomTo = Math.max(0.55, Math.min(1.25, z)); }

  // screen position of a point in a seat's local frame (for name plates and call-outs)
  project(rel, x, y, z) {
    const p = new V3(x, y, z).applyQuaternion(QSEAT[rel]).project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight };
  }

  // ---------- pointer: arrange, draw, throw, grab ----------
  _ndc(e) { const r = this.canvas.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
  _pick(e) {
    this.ray.setFromCamera(this._ndc(e), this.camera);
    const hits = this.ray.intersectObjects(this.tiles.slice(1).map((t) => t.mesh).filter((m) => m.visible), false);
    if (!hits.length) return null;
    const uid = hits[0].object.userData.uid;
    return { uid, ...(this.zone.get(uid) || {}) };
  }
  _onPlane(e, normal, constant) {
    this.ray.setFromCamera(this._ndc(e), this.camera);
    const out = new V3();
    return this.ray.ray.intersectPlane(new THREE.Plane(normal, constant), out) ? out : null;
  }
  _bindPointer() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this._down(e));
    c.addEventListener('pointermove', (e) => this._move(e));
    c.addEventListener('pointerup', (e) => this._up(e, false));
    c.addEventListener('pointercancel', (e) => this._up(e, true));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerleave', () => this.cb.peek && this.cb.peek(-1));
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.setZoom(this.zoomTo * (e.deltaY > 0 ? 1.08 : 0.92)); }, { passive: false });
    c.addEventListener('dblclick', (e) => { if (!this._pick(e)) this.setZoom(1); });
    // two-finger pinch
    this.touches = new Map();
    const pinch = () => { const [a, b] = [...this.touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    c.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') return; this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (this.touches.size === 2) { this.pinch0 = pinch(); this.zoom0 = this.zoomTo; if (this.drag) this._up({ pointerId: this.drag.id }, true); } });
    c.addEventListener('pointermove', (e) => { if (!this.touches.has(e.pointerId)) return; this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (this.touches.size === 2 && this.pinch0) this.setZoom(this.zoom0 * (this.pinch0 / Math.max(20, pinch()))); });
    const lift = (e) => { this.touches.delete(e.pointerId); if (this.touches.size < 2) this.pinch0 = 0; };
    c.addEventListener('pointerup', lift); c.addEventListener('pointercancel', lift);
    window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { this.px = (e.clientX / window.innerWidth) * 2 - 1; this.py = (e.clientY / window.innerHeight) * 2 - 1; } });
  }
  _down(e) {
    if (this.cb.peek) this.cb.peek(-1);
    if (e.button || !this.view || this.still || this.spectator || performance.now() < this.introUntil || (this.touches && this.touches.size > 1)) return;
    const hit = this._pick(e); if (!hit) { if (this.selected) { this.selected = null; this.layout(); } return; }
    const can = this.cb.options();
    let kind = null, uid = hit.uid;
    if (hit.zone === 'hand' && hit.seat === this.me && this.view.phase !== 'end') kind = 'hand';
    else if (hit.zone === 'wall' && (can.draw || can.passDraw)) { kind = 'wall'; uid = this.drawUid; }
    else if (can.claim && this.view.claim && hit.uid === this.view.claim.uid) kind = 'claim';
    if (!kind) return;
    this.drag = { kind, uid, sx: e.clientX, sy: e.clientY, moved: false, mode: 'hand', insert: this.myOrder.indexOf(uid), t: performance.now(), ly: e.clientY, lt: performance.now(), vy: 0, id: e.pointerId };
    try { this.canvas.setPointerCapture(e.pointerId); } catch {}
    e.preventDefault();
  }
  _move(e) {
    const d = this.drag;
    if (!d) { if (e.pointerType === 'mouse' && this.view && !this.still) { const h = this._pick(e); const can = this.cb.options(); const hv = h && h.zone === 'hand' && h.seat === this.me && !this.spectator && this.view.phase !== 'end' ? h.uid : null; if (hv !== this.hover) { this.hover = hv; if (performance.now() >= this.introUntil) this.layout(); } const pk = h && (h.zone === 'discard' || h.zone === 'meld' || h.zone === 'flower' || h.zone === 'win' || (h.zone === 'hand' && this.view.phase === 'end')) && this.tiles[h.uid].kind >= 0 ? this.tiles[h.uid].kind : -1; this.cb.peek && this.cb.peek(pk, e.clientX, e.clientY); const grab = h && ((h.zone === 'hand' && h.seat === this.me && !this.spectator) || (h.zone === 'wall' && (can.draw || can.passDraw)) || (can.claim && this.view.claim && h.uid === this.view.claim.uid)); this.canvas.style.cursor = grab ? 'grab' : ''; } return; }
    if (e.pointerId !== d.id) return;
    const now = performance.now();
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 7) return;
    if (!d.moved) { d.moved = true; this.selected = null; this.canvas.style.cursor = 'grabbing'; this.cb.sound('pick'); }
    if (now > d.lt) { d.vy = 0.6 * d.vy + 0.4 * ((d.ly - e.clientY) / (now - d.lt)); d.ly = e.clientY; d.lt = now; }
    const t = this.tiles[d.uid];
    if (d.kind === 'hand') {
      const hs = this.handScale, pv = this._onPlane(e, new V3(0, 0, 1), -(this.handZ + 0.9)); if (!pv) return;
      if (d.mode === 'hand' && pv.y > H * hs + 4.2) d.mode = 'throw'; else if (d.mode === 'throw' && pv.y < H * hs + 2.2) d.mode = 'hand';
      if (d.mode === 'hand') {
        const n = this.myOrder.length, reach = (this.handSize / 2 + 2) * PITCH * hs, x = Math.max(-reach, Math.min(reach, pv.x));
        d.insert = Math.max(0, Math.min(n - 1, Math.round(x / (PITCH * hs) + (n - 1) / 2)));
        t.ts = hs; t.follow = { p: new V3(x, (H / 2) * hs + 1.5, this.handZ + 1.0), q: this.lean.clone() };
        this._tellHold(d.uid, new V3(x / hs, H / 2 + 1.5, HAND_Z + 1.0), false);      // the others see it at the table's own scale
      } else {
        const pt = this._onPlane(e, Y, -5.6) || pv;
        t.ts = 1; t.follow = { p: new V3(Math.max(-44, Math.min(44, pt.x)), 5.6, Math.max(-40, Math.min(HAND_Z - 3, pt.z))), q: rx(-76) };
        this._tellHold(d.uid, t.follow.p, true);
      }
      this.layout();
    } else {
      const pt = this._onPlane(e, Y, -5.6); if (!pt) return;
      t.follow = { p: new V3(Math.max(-44, Math.min(44, pt.x)), 5.6, Math.max(-40, Math.min(HAND_Z + 2, pt.z))), q: d.kind === 'wall' ? Q.down.clone() : rx(-80) };
      d.near = pt.z > 27;
      if (d.kind === 'claim') this._tellHold(d.uid, t.follow.p, true);
    }
  }
  _up(e, cancel) {
    const d = this.drag; if (!d || e.pointerId !== d.id) return;
    this.drag = null; this.canvas.style.cursor = '';
    if (d.kind === 'hand' && !this.myOrder.includes(d.uid)) cancel = true;      // it was played from under the finger
    if (d.moved && d.kind !== 'wall') { this.lastHold = null; this.cb.hold(null); }
    const t = this.tiles[d.uid];
    const can = this.cb.options();
    if (cancel) { t.follow = null; t.tp.set(0, -99, 0); this.layout(); return; }
    if (d.kind === 'hand') {
      if (!d.moved) {                                   // tap: lift the tile; tap it again to throw it
        if (this.selected === d.uid && can.discard && this.cb.tapDiscard()) return this._throw(d.uid, null);
        this.selected = this.selected === d.uid ? null : d.uid; this.cb.sound('pick'); this.layout(); return;
      }
      const flick = d.vy > 0.75 && d.sy - e.clientY > 28;
      if (d.mode === 'throw' || flick) {
        if (can.discard) return this._throw(d.uid, d.mode === 'throw' ? t.follow : null);
        this.cb.toast(this.view.turn === this.me ? 'Take a tile first' : 'Not your turn to discard');
      } else {
        const order = this.myOrder.filter((u) => u !== d.uid); order.splice(d.insert, 0, d.uid); this.myOrder = order; this.cb.reordered(order); this.cb.sound('pick');
      }
    } else if (d.kind === 'wall') {
      if (can.draw) this.cb.draw(); else if (can.passDraw) this.cb.passDraw();
    } else if (d.kind === 'claim') {
      if (!d.moved || d.near) this.cb.grab();
    }
    t.follow = null; t.tp.set(0, -99, 0);              // force a re-animation from wherever the tile was let go
    this.layout();
  }
  _throw(uid, follow) {
    const t = this.tiles[uid];
    if (this.cb.mayThrow && !this.cb.mayThrow(uid)) { t.follow = null; t.tp.set(0, -99, 0); this.layout(); return; }
    this.selected = null; t.ts = 1;
    if (!follow) {                                      // flicked or tapped: slide it out onto the felt
      const p = new V3(t.mesh.position.x * 0.35, D / 2 + 0.3, 17.5);
      t.follow = null; t.anim = { p0: t.mesh.position.clone(), q0: t.mesh.quaternion.clone(), p1: p, q1: Q.up.clone(), t0: performance.now(), dur: 230, lift: 6.5 };
    } else { t.follow = { p: follow.p.clone().setY(D / 2 + 0.2), q: Q.up.clone() }; }
    t.tp.set(0, -99, 0);
    this.pending = { uid, at: performance.now() };
    this.cb.discard(uid);
    setTimeout(() => { if (this.pending && this.pending.uid === uid) { this.pending = null; this.tiles[uid].follow = null; this.layout(); } }, 2500);
    this.layout();
  }
  _tellHold(uid, p, flat) {
    const now = performance.now(); if (now - this.holdAt < 70) { this.lastHold = { uid, p: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)], flat }; return; } this.holdAt = now;
    this.lastHold = { uid, p: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)], flat };
    this.cb.hold(this.lastHold);
  }
  // Another player is carrying a tile: show it moving, face hidden unless it is already public.
  remoteHold(seat, h) {
    const rel = (seat - this.me + 4) % 4;
    for (const [uid, r] of this.remote) if (r.seat === seat && (!h || h.uid !== uid)) { this.remote.delete(uid); const t = this.tiles[uid]; t.follow = null; t.tp.set(0, -99, 0); }
    if (h && this.tiles[h.uid] && rel !== 0 && performance.now() >= this.introUntil) {
      const t = this.tiles[h.uid], known = t.kind >= 0;
      const p = new V3(h.p[0], h.p[1], h.p[2]).applyQuaternion(QSEAT[rel]);
      t.anim = null; t.follow = { p, q: QSEAT[rel].clone().multiply(h.flat ? (known ? rx(-80) : rx(80)) : Q.stand) };
      this.remote.set(h.uid, { seat, at: performance.now() });
    }
    if (this.view && performance.now() >= this.introUntil) this.layout();
  }
  throwSelected() { const can = this.cb.options(); if (this.selected && can.discard) this._throw(this.selected, null); }
}
