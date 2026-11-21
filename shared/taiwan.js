// Taiwanese sixteen-tile mahjong (台灣十六張): five sets and a pair, scored in tai (台).
// Payment is a base (底) plus so much per tai, and the dealer's seat adds tai between the dealer and everyone else.
import { isSuited, suitOf, isWind, isDragon, isHonor, WIND0, DRAGON0, FLOWER0, SEASON0 } from './tiles.js';
import { countsOf, decompose } from './rules.js';

export const TW_SETS = 5;
export const TW_BASE = 3, TW_PER_TAI = 1;          // 底 and 台, in points (the common 3 : 1 proportion)
export const TW_DEAD_WALL = 16;                    // the last eight stacks are never drawn

const F = (id, zh, en, faan) => ({ id, zh, en, faan });
const total = (items) => items.reduce((a, b) => a + b.faan, 0);

// which of the 34 kinds would complete these tiles
function waits(kinds, need) {
  const c = countsOf(kinds), out = [];
  for (let k = 0; k < 34; k++) { if (c[k] >= 4) continue; c[k]++; if (decompose(c, need).length) out.push(k); c[k]--; }
  return out;
}

function common(ctx) {
  const items = [], fl = ctx.flowers || [];
  if (ctx.heavenly) items.push(F('heavenly', '天胡', 'Heavenly hand', 16));
  if (ctx.earthly) items.push(F('earthly', '人胡', 'Win on the dealer\'s first discard', 8));
  if (ctx.robKong) items.push(F('robKong', '搶槓', 'Robbing the kong', 1));
  if (ctx.kongRepl || (ctx.flowerRepl && ctx.selfDrawn)) items.push(F('kongRepl', '槓上開花', 'Win on a replacement tile', 1));
  if (ctx.lastTile && ctx.selfDrawn) items.push(F('lastDraw', '海底撈月', 'Win on the last tile of the wall', 1));
  if (ctx.lastTile && !ctx.selfDrawn && !ctx.robKong) items.push(F('lastDiscard', '河底撈魚', 'Win on the last discard', 1));
  const own = fl.filter((k) => (k - FLOWER0) % 4 === ctx.seatWind).length;
  if (own) items.push(F('seatFlower', '正花', own > 1 ? `Seat flower ×${own}` : 'Seat flower', own));
  if (fl.filter((k) => k >= FLOWER0 && k < SEASON0).length === 4) items.push(F('allFlowers', '花槓', 'All four flowers', 2));
  if (fl.filter((k) => k >= SEASON0).length === 4) items.push(F('allSeasons', '花槓', 'All four seasons', 2));
  return items;
}

function scoreShape(dec, ctx, single) {
  const items = [];
  const exposed = ctx.melds.filter((m) => !m.concealed).length;
  const sets = [
    ...ctx.melds.map((m) => ({ t: m.type === 'chow' ? 'chow' : 'pung', k: m.kind, concealed: !!m.concealed })),
    ...dec.sets.map((s) => ({ t: s.t, k: s.k, concealed: true })),
  ];
  // a pong finished by someone else's discard is not a concealed pong, unless the tile can be read into the pair or a run
  if (!ctx.selfDrawn) {
    const w = ctx.winKind;
    if (dec.pair !== w && !dec.sets.some((s) => s.t === 'chow' && w >= s.k && w <= s.k + 2)) {
      const p = sets.find((s) => s.t === 'pung' && s.k === w && s.concealed && !ctx.melds.some((m) => m.kind === w && m.type !== 'chow'));
      if (p) p.concealed = false;
    }
  }
  const pungs = sets.filter((s) => s.t === 'pung'), chows = sets.filter((s) => s.t === 'chow');
  const kinds = [dec.pair, dec.pair];
  for (const s of sets) { if (s.t === 'chow') kinds.push(s.k, s.k + 1, s.k + 2); else kinds.push(s.k, s.k, s.k); }
  const suits = new Set(kinds.filter(isSuited).map(suitOf)), hasHonor = kinds.some(isHonor);
  const dragons = pungs.filter((s) => isDragon(s.k)), winds = pungs.filter((s) => isWind(s.k));
  const hidden = pungs.filter((s) => s.concealed).length;

  // how it was won
  if (exposed === 0 && ctx.selfDrawn) items.push(F('concealedSelf', '門清自摸', 'Concealed and self-drawn', 3));
  else if (exposed === 0) items.push(F('concealed', '門清', 'Concealed hand', 1));
  else if (exposed === TW_SETS) items.push(ctx.selfDrawn ? F('halfMelded', '半求人', 'All sets claimed, self-drawn', 1) : F('allMelded', '全求人', 'All sets claimed, won on a discard', 2));
  else if (ctx.selfDrawn) items.push(F('selfDrawn', '自摸', 'Self-drawn', 1));
  if (single && exposed !== TW_SETS) items.push(F('singleWait', '獨聽', 'Only one tile could win', 1));

  // honours
  if (winds.length === 4) items.push(F('bigFourWinds', '大四喜', 'Great four winds', 16));
  else if (winds.length === 3 && isWind(dec.pair)) items.push(F('smallFourWinds', '小四喜', 'Small four winds', 8));
  else {
    if (winds.some((s) => s.k === WIND0 + ctx.seatWind)) items.push(F('seatWind', '門風', 'Seat wind pong', 1));
    if (winds.some((s) => s.k === WIND0 + ctx.roundWind)) items.push(F('roundWind', '圈風', 'Round wind pong', 1));
  }
  if (dragons.length === 3) items.push(F('bigThreeDragons', '大三元', 'Great three dragons', 8));
  else if (dragons.length === 2 && isDragon(dec.pair)) items.push(F('smallThreeDragons', '小三元', 'Small three dragons', 4));
  else for (const s of dragons) items.push(F('dragon' + (s.k - DRAGON0), ['紅中', '發財', '白板'][s.k - DRAGON0], ['Red dragon pong', 'Green dragon pong', 'White dragon pong'][s.k - DRAGON0], 1));

  // shape
  const allHonors = suits.size === 0;
  if (allHonors) items.push(F('allHonors', '字一色', 'All honours', 16));
  else if (suits.size === 1) items.push(hasHonor ? F('halfFlush', '混一色', 'One suit with honours', 4) : F('fullFlush', '清一色', 'One suit only', 8));
  if (pungs.length === TW_SETS && !allHonors) items.push(F('allPungs', '碰碰胡', 'All pongs', 4));
  if (hidden === 5) items.push(F('fiveConcealed', '五暗刻', 'Five concealed pongs', 8));
  else if (hidden === 4) items.push(F('fourConcealed', '四暗刻', 'Four concealed pongs', 5));
  else if (hidden === 3) items.push(F('threeConcealed', '三暗刻', 'Three concealed pongs', 2));
  // 平胡: all runs, no honours, no flowers, off a discard, with more than one tile to wait on
  if (chows.length === TW_SETS && !hasHonor && !(ctx.flowers || []).length && !ctx.selfDrawn && !single) items.push(F('allChows', '平胡', 'All chi, no honours or flowers', 2));
  return items;
}

// ctx as for the Hong Kong scorer. Returns null when the tiles are not a complete hand, else the best reading:
// { faan: tai, raw, limit: false, items }. The dealer's tai is not in here: it depends on who is paying (see below).
export function scoreTaiwan(ctx) {
  const m = ctx.melds.length, need = TW_SETS - m;
  if (ctx.concealed.length !== 3 * need + 2) return null;
  const decs = decompose(countsOf(ctx.concealed), need);
  if (!decs.length) return null;
  const before = ctx.concealed.slice(); before.splice(before.indexOf(ctx.winKind), 1);
  const single = waits(before, need).length === 1;
  const shared = common(ctx);
  let best = null;
  for (const dec of decs) { const items = [...scoreShape(dec, ctx, single), ...shared], t = total(items); if (!best || t > best.raw) best = { raw: t, items }; }
  return { faan: best.raw, raw: best.raw, limit: false, items: best.items.sort((a, b) => b.faan - a.faan) };
}
export function scoreTaiwanFlowers(robbed) {
  return { faan: 8, raw: 8, limit: false, items: [robbed ? F('sevenRobOne', '七搶一', 'Seven flowers, and the eighth taken', 8) : F('eightFlowers', '八仙過海', 'All eight flowers', 8)] };
}

// The dealer's seat is worth a tai, and two more for every hand the deal has been held (連莊拉莊),
// but only between the dealer and the other three: when the dealer wins, or when the dealer pays.
export const dealerTai = (streak) => 1 + 2 * streak;
// Deltas per seat. Off a discard only the discarder pays; self-drawn, all three do.
export function paymentsTaiwan(winner, from, tai, dealer, streak) {
  const d = [0, 0, 0, 0];
  for (let s = 0; s < 4; s++) {
    if (s === winner || (from >= 0 && s !== from)) continue;
    const p = TW_BASE + TW_PER_TAI * (tai + (winner === dealer || s === dealer ? dealerTai(streak) : 0));
    d[s] -= p; d[winner] += p;
  }
  return d;
}
