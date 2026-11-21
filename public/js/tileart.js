// Tile faces, drawn procedurally so there are no image assets to ship.
// Design space is 100 x 134 units per face.
import { NUM_ZH, WIND_ZH, FLOWER_ZH, SEASON_ZH } from '/shared/tiles.js';

export const FACE_W = 300, FACE_H = 402;
const SERIF = '"MJ Serif","Noto Serif CJK TC","Songti TC","STSong","SimSun","PMingLiU",serif';
const C = { ivory: '#f5eeda', ink: '#1b2238', red: '#b4221c', green: '#11693d', blue: '#1c4c9a', gold: '#b98a2e' };

// Older Safari / Firefox lack CanvasRenderingContext2D.roundRect
if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r); this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath();
  };
}
function base(ctx) {
  const g = ctx.createLinearGradient(0, 0, 100, 134);
  g.addColorStop(0, '#f9f3e3'); g.addColorStop(0.5, C.ivory); g.addColorStop(1, '#ebe2c9');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 100, 134);
}
// paint that sits in a shallow engraving: a dark lip on the upper-left, a light lip on the lower-right
function engrave(ctx, draw) {
  ctx.save(); ctx.translate(0.7, 0.9); ctx.globalAlpha = 0.55; draw('#fffdf4'); ctx.restore();
  ctx.save(); ctx.translate(-0.5, -0.6); ctx.globalAlpha = 0.35; draw('#3a2f1c'); ctx.restore();
  draw(null);
}
function text(ctx, ch, x, y, size, color, weight = 900) {
  ctx.font = `${weight} ${size}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  engrave(ctx, (c) => { ctx.fillStyle = c || color; ctx.fillText(ch, x, y); });
}

function dot(ctx, x, y, r, color) {
  engrave(ctx, (c) => {
    ctx.fillStyle = c || color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    if (c) return;
    ctx.strokeStyle = C.ivory; ctx.lineWidth = r * 0.16;
    ctx.beginPath(); ctx.arc(x, y, r * 0.68, 0, 7); ctx.stroke();
    ctx.fillStyle = C.ivory; ctx.beginPath(); ctx.arc(x, y, r * 0.34, 0, 7); ctx.fill();
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r * 0.17, 0, 7); ctx.fill();
  });
}
function bigDot(ctx) {
  const x = 50, y = 67;
  engrave(ctx, (c) => {
    ctx.fillStyle = c || C.green; ctx.beginPath(); ctx.arc(x, y, 34, 0, 7); ctx.fill();
    if (c) return;
    ctx.fillStyle = C.ivory; ctx.beginPath(); ctx.arc(x, y, 28, 0, 7); ctx.fill();
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(x + Math.cos(a) * 23, y + Math.sin(a) * 23, 2.6, 0, 7); ctx.fill(); }
    ctx.fillStyle = C.blue; ctx.beginPath(); ctx.arc(x, y, 18, 0, 7); ctx.fill();
    ctx.fillStyle = C.ivory; ctx.beginPath(); ctx.arc(x, y, 13.5, 0, 7); ctx.fill();
    ctx.fillStyle = C.red; ctx.beginPath(); ctx.arc(x, y, 10, 0, 7); ctx.fill();
    ctx.fillStyle = C.ivory;
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * 5.2, y + Math.sin(a) * 5.2, 2.6, 1.3, a, 0, 7); ctx.fill(); }
    ctx.beginPath(); ctx.arc(x, y, 1.8, 0, 7); ctx.fill();
  });
}
const G = C.green, B = C.blue, R = C.red;
const DOTS = [
  null,
  [[50, 37, 19, G], [50, 97, 19, B]],
  [[27, 27, 15, B], [50, 67, 15, R], [73, 107, 15, G]],
  [[29, 38, 16.5, B], [71, 38, 16.5, G], [29, 96, 16.5, G], [71, 96, 16.5, B]],
  [[26, 30, 14, B], [74, 30, 14, G], [50, 67, 14, R], [26, 104, 14, G], [74, 104, 14, B]],
  [[30, 26, 14, G], [70, 26, 14, G], [30, 68, 14, R], [70, 68, 14, R], [30, 108, 14, R], [70, 108, 14, R]],
  [[23, 19, 10.5, G], [50, 31, 10.5, G], [77, 43, 10.5, G], [30, 78, 13, R], [70, 78, 13, R], [30, 110, 13, R], [70, 110, 13, R]],
  [[30, 20, 12.2, B], [70, 20, 12.2, B], [30, 51, 12.2, B], [70, 51, 12.2, B], [30, 83, 12.2, B], [70, 83, 12.2, B], [30, 114, 12.2, B], [70, 114, 12.2, B]],
  [[21, 27, 12.2, G], [50, 27, 12.2, G], [79, 27, 12.2, G], [21, 67, 12.2, R], [50, 67, 12.2, R], [79, 67, 12.2, R], [21, 107, 12.2, B], [50, 107, 12.2, B], [79, 107, 12.2, B]],
];

function stick(ctx, x, y, h, color, rot = 0, w = 9) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  engrave(ctx, (c) => {
    ctx.fillStyle = c || color;
    const seg = h / 3;
    for (let i = 0; i < 3; i++) {
      const yy = -h / 2 + i * seg;
      ctx.beginPath(); ctx.roundRect(-w / 2, yy + 0.7, w, seg - 1.4, w * 0.42); ctx.fill();
    }
    if (c) return;
    ctx.fillStyle = C.ivory; ctx.fillRect(-0.7, -h / 2 + 2.6, 1.4, h - 5.2);
    ctx.fillStyle = color;
    for (let i = 1; i < 3; i++) ctx.fillRect(-w / 2 - 1.2, -h / 2 + i * seg - 1.1, w + 2.4, 2.2);
  });
  ctx.restore();
}
const BAMS = [
  null,
  [[50, 37, 44, G], [50, 97, 44, B]],
  [[50, 36, 44, B], [30, 98, 44, G], [70, 98, 44, G]],
  [[31, 37, 44, G], [69, 37, 44, B], [31, 97, 44, B], [69, 97, 44, G]],
  [[24, 36, 42, G], [76, 36, 42, B], [50, 67, 42, R], [24, 98, 42, B], [76, 98, 42, G]],
  [[25, 37, 44, G], [50, 37, 44, G], [75, 37, 44, G], [25, 97, 44, B], [50, 97, 44, B], [75, 97, 44, B]],
  [[50, 25, 32, R], [25, 65, 32, G], [50, 65, 32, G], [75, 65, 32, G], [25, 105, 32, B], [50, 105, 32, B], [75, 105, 32, B]],
  [[19, 37, 42, G], [40, 37, 42, G, 0.42], [60, 37, 42, G, -0.42], [81, 37, 42, G], [19, 97, 42, B], [40, 97, 42, B, -0.42], [60, 97, 42, B, 0.42], [81, 97, 42, B]],
  [[25, 25, 32, G], [50, 25, 32, R], [75, 25, 32, B], [25, 67, 32, G], [50, 67, 32, R], [75, 67, 32, B], [25, 109, 32, G], [50, 109, 32, R], [75, 109, 32, B]],
];

function bird(ctx) {
  engrave(ctx, (c) => {
    const col = (x) => c || x;
    // tail feathers
    const tails = [[18, 118, C.blue], [34, 124, C.red], [52, 122, C.green]];
    ctx.lineCap = 'round';
    for (const [tx, ty, tc] of tails) {
      ctx.strokeStyle = col(tc); ctx.lineWidth = 5.5;
      ctx.beginPath(); ctx.moveTo(50, 72); ctx.quadraticCurveTo((50 + tx) / 2 - 8, (72 + ty) / 2 + 6, tx, ty); ctx.stroke();
      ctx.fillStyle = col(tc); ctx.beginPath(); ctx.arc(tx, ty, 5.2, 0, 7); ctx.fill();
      if (!c) { ctx.fillStyle = C.ivory; ctx.beginPath(); ctx.arc(tx, ty, 2.2, 0, 7); ctx.fill(); }
    }
    // body
    ctx.fillStyle = col(C.green);
    ctx.beginPath(); ctx.ellipse(56, 62, 17, 25, 0.55, 0, 7); ctx.fill();
    // wing
    ctx.fillStyle = col(C.blue);
    ctx.beginPath(); ctx.ellipse(50, 68, 9, 18, 0.75, 0, 7); ctx.fill();
    if (!c) { ctx.strokeStyle = C.ivory; ctx.lineWidth = 1.3; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(44 + i * 5, 72 - i * 6, 5, 0.4, 2.2); ctx.stroke(); } }
    // neck + head
    ctx.strokeStyle = col(C.green); ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(66, 46); ctx.quadraticCurveTo(74, 34, 68, 24); ctx.stroke();
    ctx.fillStyle = col(C.red); ctx.beginPath(); ctx.arc(66, 22, 8.5, 0, 7); ctx.fill();
    // crest
    ctx.strokeStyle = col(C.red); ctx.lineWidth = 2;
    for (const [dx, dy] of [[-4, -13], [2, -15], [8, -12]]) { ctx.beginPath(); ctx.moveTo(66, 16); ctx.lineTo(66 + dx, 22 + dy); ctx.stroke(); ctx.beginPath(); ctx.arc(66 + dx, 22 + dy, 1.8, 0, 7); ctx.fill(); }
    // beak
    ctx.fillStyle = col(C.gold); ctx.beginPath(); ctx.moveTo(58, 20); ctx.lineTo(47, 24); ctx.lineTo(58, 26); ctx.closePath(); ctx.fill();
    if (!c) { ctx.fillStyle = C.ivory; ctx.beginPath(); ctx.arc(64, 21, 2.5, 0, 7); ctx.fill(); ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(64, 21, 1.2, 0, 7); ctx.fill(); }
    // legs
    ctx.strokeStyle = col(C.red); ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(62, 84); ctx.lineTo(66, 98); ctx.moveTo(70, 80); ctx.lineTo(76, 94); ctx.stroke();
  });
}

function whiteDragon(ctx) {
  engrave(ctx, (c) => {
    ctx.strokeStyle = c || C.blue; ctx.lineWidth = 5.5;
    ctx.beginPath(); ctx.roundRect(17, 20, 66, 94, 5); ctx.stroke();
    ctx.lineWidth = 1.8; ctx.beginPath(); ctx.roundRect(25.5, 28.5, 49, 77, 2); ctx.stroke();
    ctx.fillStyle = c || C.blue;
    for (const [x, y] of [[25.5, 28.5], [74.5, 28.5], [25.5, 105.5], [74.5, 105.5]]) ctx.fillRect(x - 3.2, y - 3.2, 6.4, 6.4);
  });
}

function bonus(ctx, ch, n, charColor, numColor) {
  engrave(ctx, (c) => {
    ctx.strokeStyle = c || charColor; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.roundRect(9, 9, 82, 116, 6); ctx.stroke();
  });
  // little blossom sprig in the corner
  engrave(ctx, (c) => {
    ctx.strokeStyle = c || C.green; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(84, 118); ctx.quadraticCurveTo(70, 112, 66, 98); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(75, 111); ctx.quadraticCurveTo(80, 104, 80, 98); ctx.stroke();
    for (const [x, y] of [[66, 96], [80, 96], [72, 106]]) for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2; ctx.fillStyle = c || numColor; ctx.beginPath(); ctx.arc(x + Math.cos(a) * 3, y + Math.sin(a) * 3, 2.1, 0, 7); ctx.fill();
    }
  });
  text(ctx, String(n), 22, 26, 25, numColor, 700);
  text(ctx, ch, 47, 68, 58, charColor);
}

export function drawFace(canvas, kind, hint = false) {
  canvas.width = FACE_W; canvas.height = FACE_H;
  const ctx = canvas.getContext('2d');
  ctx.scale(FACE_W / 100, FACE_H / 134);
  base(ctx);
  if (kind < 9) { if (kind === 0) bigDot(ctx); else for (const [x, y, r, c] of DOTS[kind]) dot(ctx, x, y, r, c); }
  else if (kind < 18) { const r = kind - 9; if (r === 0) bird(ctx); else for (const [x, y, h, c, rot] of BAMS[r]) stick(ctx, x, y, h, c, rot || 0, r >= 6 ? 9.5 : 11.5); }
  else if (kind < 27) { const r = kind - 18; text(ctx, r === 4 ? '伍' : NUM_ZH[r], 50, 37, 52, C.ink); text(ctx, '萬', 50, 97, 54, C.red); }
  else if (kind < 31) text(ctx, WIND_ZH[kind - 27], 50, 69, 86, C.ink);
  else if (kind === 31) text(ctx, '中', 50, 69, 90, C.red);
  else if (kind === 32) text(ctx, '發', 50, 69, 84, C.green);
  else if (kind === 33) whiteDragon(ctx);
  else if (kind < 38) bonus(ctx, FLOWER_ZH[kind - 34], kind - 33, C.red, C.blue);
  else bonus(ctx, SEASON_ZH[kind - 38], kind - 37, C.blue, C.red);
  if (hint && kind < 34) {
    // optional corner index for players still learning the tiles
    const label = kind < 27 ? String((kind % 9) + 1) : 'ESWNCFP'[kind - 27];
    ctx.font = '700 15px "Barlow Condensed",sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(40,30,20,.72)'; ctx.fillText(label, 6, 5);
  }
  return canvas;
}

const urlCache = new Map();
export function faceURL(kind) {
  if (!urlCache.has(kind)) urlCache.set(kind, drawFace(document.createElement('canvas'), kind).toDataURL('image/png'));
  return urlCache.get(kind);
}
export async function fontsReady() {
  // never let a slow or blocked font hold up the table: fall back to system faces after a moment
  const wait = new Promise((r) => setTimeout(r, 3000));
  try { await Promise.race([wait, Promise.all([document.fonts.load('900 60px "MJ Serif"', '東萬發中'), document.fonts.load('600 20px "Barlow Condensed"', 'Pong')])]); } catch {}
}
