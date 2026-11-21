// Hong Kong Old Style (香港舊章) win detection and faan scoring.
import { isSuited, suitOf, isWind, isDragon, isHonor, isTerminal, WIND0, DRAGON0, FLOWER0, SEASON0 } from './tiles.js';

export const DEFAULT_OPTS = {
  variant: 'hk',     // 'hk' Hong Kong old style (13 tiles, faan) or 'tw' Taiwanese (16 tiles, tai: see taiwan.js)
  scoring: false,    // play with payment. Off (the default) = no faan, no points: any complete hand wins and you count hands won
  minFaan: 3,        // 三番起糊
  faanCap: 10,       // limit ("爆棚")
  fullPay: true,     // 全銃: discarder pays for everyone. false = 半銃
  sevenPairs: false, // house rule 七對子
  multiWin: false,   // false = nearest player in turn order takes the win (截糊)
  rounds: 0,         // 0 = no set length: one hand after another until the host calls it a night. 1 = East only, 2 = East+South, 4 = full game
  claimSeconds: 20,
  turnSeconds: 0,    // 0 = no clock on your own turn
  sortHelp: false,   // allow the one-tap sort button
};

// base points per faan (classic 半辣上 table)
const BASE = [1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384];
export const basePoints = (faan) => BASE[Math.max(0, Math.min(13, faan))];

export function countsOf(kinds) {
  const c = new Array(34).fill(0);
  for (const k of kinds) if (k < 34) c[k]++;
  return c;
}

// All ways to split counts into `need` sets (pung/chow) plus one pair.
export function decompose(counts, need) {
  const c = counts.slice();
  const out = [];
  const sets = [];
  let pair = -1;
  (function rec(i) {
    while (i < 34 && c[i] === 0) i++;
    if (i >= 34) {
      if (sets.length === need && pair >= 0) out.push({ sets: sets.map((s) => ({ ...s })), pair });
      return;
    }
    if (c[i] >= 2 && pair < 0) { c[i] -= 2; pair = i; rec(i); pair = -1; c[i] += 2; }
    if (sets.length < need) {
      if (c[i] >= 3) { c[i] -= 3; sets.push({ t: 'pung', k: i }); rec(i); sets.pop(); c[i] += 3; }
      if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
        c[i]--; c[i + 1]--; c[i + 2]--; sets.push({ t: 'chow', k: i });
        rec(i); sets.pop(); c[i]++; c[i + 1]++; c[i + 2]++;
      }
    }
  })(0);
  return out;
}

const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
export function isThirteenOrphans(counts) {
  let pair = 0, total = 0;
  for (let i = 0; i < 34; i++) total += counts[i];
  if (total !== 14) return false;
  for (const k of ORPHANS) { if (counts[k] === 0) return false; if (counts[k] === 2) pair++; }
  return pair === 1;
}
export function isSevenPairs(counts) {
  let pairs = 0;
  for (let i = 0; i < 34; i++) { if (counts[i] === 2) pairs++; else if (counts[i] === 4) pairs += 2; else if (counts[i] !== 0) return false; }
  return pairs === 7;
}

// Shape-only check (ignores minimum faan).
export const setsFor = (opts) => (opts && opts.variant === 'tw' ? 5 : 4);
export function isWinningShape(concealedKinds, meldCount, opts = DEFAULT_OPTS) {
  const c = countsOf(concealedKinds), sets = setsFor(opts);
  if (concealedKinds.length !== 3 * (sets - meldCount) + 2) return false;
  if (decompose(c, sets - meldCount).length) return true;
  if (meldCount === 0 && sets === 4) {
    if (isThirteenOrphans(c)) return true;
    if (opts.sevenPairs && isSevenPairs(c)) return true;
  }
  return false;
}

const F = (id, zh, en, faan) => ({ id, zh, en, faan });

function flowerItems(ctx) {
  const items = [];
  const fl = ctx.flowers || [];
  if (fl.length === 0) { items.push(F('noFlowers', '無花', 'No flowers', 1)); return items; }
  const own = fl.filter((k) => (k - FLOWER0) % 4 === ctx.seatWind).length;
  if (own) items.push(F('seatFlower', '正花', own > 1 ? `Seat flower ×${own}` : 'Seat flower', own));
  if (fl.filter((k) => k >= FLOWER0 && k < SEASON0).length === 4) items.push(F('allFlowers', '一台花', 'All four flowers', 2));
  if (fl.filter((k) => k >= SEASON0).length === 4) items.push(F('allSeasons', '一台花', 'All four seasons', 2));
  return items;
}

function situationItems(ctx) {
  const items = [];
  if (ctx.heavenly) items.push(F('heavenly', '天糊', 'Heavenly hand', 13));
  if (ctx.earthly) items.push(F('earthly', '地糊', 'Earthly hand', 13));
  if (ctx.selfDrawn) items.push(F('selfDrawn', '自摸', 'Self-drawn', 1));
  if (ctx.robKong) items.push(F('robKong', '搶槓', 'Robbing the kong', 1));
  if (ctx.doubleKong) items.push(F('doubleKong', '槓上槓', 'Win on a second kong replacement', 8));
  else if (ctx.kongRepl) items.push(F('kongRepl', '槓上開花', 'Win on kong replacement', 1));
  else if (ctx.flowerRepl && ctx.selfDrawn) items.push(F('flowerRepl', '花上自摸', 'Win on flower replacement', 1));
  if (ctx.lastTile && ctx.selfDrawn) items.push(F('lastDraw', '海底撈月', 'Win on the last tile of the wall', 1));
  if (ctx.lastTile && !ctx.selfDrawn && !ctx.robKong) items.push(F('lastDiscard', '河底撈魚', 'Win on the last discard', 1));
  return items;
}

function scoreStandard(dec, ctx) {
  const items = [];
  const exposedMelds = ctx.melds.filter((m) => !m.concealed).length;
  const sets = [
    ...ctx.melds.map((m) => ({ t: m.type === 'chow' ? 'chow' : 'pung', k: m.kind, kong: m.type === 'kong', concealed: !!m.concealed })),
    ...dec.sets.map((s) => ({ t: s.t, k: s.k, kong: false, concealed: true })),
  ];
  // A pung completed by someone else's discard is not a concealed pung,
  // unless the winning tile can be read as finishing the pair or a chow instead.
  if (!ctx.selfDrawn) {
    const w = ctx.winKind;
    const inPair = dec.pair === w;
    const inChow = dec.sets.some((s) => s.t === 'chow' && w >= s.k && w <= s.k + 2);
    if (!inPair && !inChow) {
      const p = sets.find((s) => s.t === 'pung' && s.k === w && s.concealed && !s.kong);
      if (p) p.concealed = false;
    }
  }
  const pungs = sets.filter((s) => s.t === 'pung');
  const chows = sets.filter((s) => s.t === 'chow');
  const allKinds = [];
  for (const s of sets) { if (s.t === 'chow') allKinds.push(s.k, s.k + 1, s.k + 2); else allKinds.push(s.k, s.k, s.k); }
  allKinds.push(dec.pair, dec.pair);
  const suits = new Set(allKinds.filter(isSuited).map(suitOf));
  const hasHonor = allKinds.some(isHonor);
  const allPungs = pungs.length === 4;

  const dragonPungs = pungs.filter((s) => isDragon(s.k));
  const windPungs = pungs.filter((s) => isWind(s.k));
  const concealedPungs = pungs.filter((s) => s.concealed).length;
  const kongs = sets.filter((s) => s.kong).length;

  let bigHonorHand = false;
  if (suits.size === 0) { items.push(F('allHonors', '字一色', 'All honors', 10)); bigHonorHand = true; }
  if (windPungs.length === 4) items.push(F('bigFourWinds', '大四喜', 'Great four winds', 13));
  else if (windPungs.length === 3 && isWind(dec.pair)) items.push(F('smallFourWinds', '小四喜', 'Small four winds', 6));
  else {
    if (windPungs.some((s) => s.k === WIND0 + ctx.seatWind)) items.push(F('seatWind', '門風', 'Seat wind pong', 1));
    if (windPungs.some((s) => s.k === WIND0 + ctx.roundWind)) items.push(F('roundWind', '圈風', 'Round wind pong', 1));
  }
  if (dragonPungs.length === 3) items.push(F('bigThreeDragons', '大三元', 'Great three dragons', 8));
  else if (dragonPungs.length === 2 && isDragon(dec.pair)) items.push(F('smallThreeDragons', '小三元', 'Small three dragons', 5));
  else for (const s of dragonPungs) items.push(F('dragon' + (s.k - DRAGON0), ['紅中', '發財', '白板'][s.k - DRAGON0], ['Red dragon pong', 'Green dragon pong', 'White dragon pong'][s.k - DRAGON0], 1));

  const allTermHonor = allKinds.every((k) => isTerminal(k) || isHonor(k));
  if (kongs === 4) items.push(F('allKongs', '十八羅漢', 'All kongs', 13));
  if (concealedPungs === 4) items.push(F('fourConcealed', '坎坎糊', 'Four concealed pongs', 8));      // takes the place of 對對糊, nothing else
  if (allPungs && allTermHonor && !hasHonor) items.push(F('allTerminals', '清么九', 'All terminals', 10));
  else if (allPungs && !bigHonorHand) {
    if (concealedPungs !== 4) items.push(F('allPungs', '對對糊', 'All pongs', 3));
    if (allTermHonor) items.push(F('mixedTerminals', '混么九', 'Mixed terminals and honors', 1));
  }
  if (chows.length === 4) items.push(F('allChows', '平糊', 'All chi', 1));

  if (suits.size === 1) {
    let nineGates = false;
    if (!hasHonor && ctx.melds.length === 0) {
      const base = [...suits][0] * 9;
      const c = countsOf(ctx.concealed);
      const want = [3, 1, 1, 1, 1, 1, 1, 1, 3];
      nineGates = want.every((n, i) => c[base + i] >= n);
    }
    if (nineGates) items.push(F('nineGates', '九子連環', 'Nine gates', 10));
    else if (!hasHonor) items.push(F('fullFlush', '清一色', 'Full flush', 7));
    else items.push(F('halfFlush', '混一色', 'Mixed one suit', 3));
  }
  if (exposedMelds === 0) items.push(F('concealed', '門前清', 'Concealed hand', 1));
  return items;
}

function total(items) { return items.reduce((a, b) => a + b.faan, 0); }

// ctx: { concealed:[kinds incl. winning tile], melds:[{type,kind,concealed}], flowers:[kinds],
//        seatWind, roundWind, winKind, selfDrawn, lastTile, kongRepl, doubleKong, flowerRepl, robKong, heavenly, earthly }
// Returns null when the tiles are not a complete hand; otherwise the best-scoring reading.
export function scoreHand(ctx, opts = DEFAULT_OPTS) {
  const m = ctx.melds.length;
  if (ctx.concealed.length !== 14 - m * 3) return null;
  const c = countsOf(ctx.concealed);
  const common = [...situationItems(ctx), ...flowerItems(ctx)];
  let best = null;
  const consider = (items) => {
    const all = [...items, ...common];
    const t = total(all);
    if (!best || t > best.raw) best = { raw: t, items: all };
  };
  for (const dec of decompose(c, 4 - m)) consider(scoreStandard(dec, ctx));
  if (m === 0) {
    if (isThirteenOrphans(c)) consider([F('thirteenOrphans', '十三么', 'Thirteen orphans', 13)]);
    if (opts.sevenPairs && isSevenPairs(c)) {
      const items = [F('sevenPairs', '七對子', 'Seven pairs', 4), F('concealed', '門前清', 'Concealed hand', 1)];
      const kinds = ctx.concealed;
      const suits = new Set(kinds.filter(isSuited).map(suitOf));
      const hasHonor = kinds.some(isHonor);
      if (suits.size === 0) items.push(F('allHonors', '字一色', 'All honors', 10));
      else if (suits.size === 1) items.push(hasHonor ? F('halfFlush', '混一色', 'Mixed one suit', 3) : F('fullFlush', '清一色', 'Full flush', 7));
      consider(items);
    }
  }
  if (!best) return null;
  const cap = opts.faanCap;
  const faan = Math.min(best.raw, cap);
  return { faan, raw: best.raw, limit: best.raw >= cap, items: best.items.sort((a, b) => b.faan - a.faan) };
}

// Flower wins: all eight bonus tiles is a limit hand, seven is a small win.
export function scoreFlowerWin(flowerCount, opts = DEFAULT_OPTS) {
  if (flowerCount >= 8) return { faan: Math.min(8, opts.faanCap), raw: 8, limit: 8 >= opts.faanCap, items: [F('eightFlowers', '大花糊', 'All eight flowers', 8)] };
  if (flowerCount === 7) return { faan: 3, raw: 3, limit: false, items: [F('sevenFlowers', '花糊', 'Seven flowers', 3)] };
  return null;
}

// Payments, as deltas per seat. `from` = discarder seat (or -1 when self-drawn).
// `liable` = seat that must pay for everyone on a self-draw (包自摸), or -1.
// `alsoWon` = other seats winning on the same discard: they do not pay each other.
export function payments(winner, from, faan, opts = DEFAULT_OPTS, liable = -1, alsoWon = []) {
  const b = basePoints(faan);
  const d = [0, 0, 0, 0];
  if (from < 0) {
    if (liable >= 0 && liable !== winner) { d[liable] -= 6 * b; d[winner] += 6 * b; return d; }
    for (let s = 0; s < 4; s++) if (s !== winner) { d[s] -= 2 * b; d[winner] += 2 * b; }
  } else if (opts.fullPay) {
    d[from] -= 4 * b; d[winner] += 4 * b;
  } else {
    for (let s = 0; s < 4; s++) if (s !== winner && !alsoWon.includes(s)) { const p = s === from ? 2 * b : b; d[s] -= p; d[winner] += p; }
  }
  return d;
}

// ---------- shanten helpers (used by bots and by the "tiles you're waiting on" hint) ----------
export function shantenStandard(counts, need) {
  const c = counts.slice();
  let best = 2 * need;
  (function dfs(i, sets, partials, pair) {
    while (i < 34 && c[i] === 0) i++;
    const cur = 2 * need - 2 * sets - Math.min(partials, need - sets) - pair;
    if (i >= 34) { if (cur < best) best = cur; return; }
    if (best <= -1) return;
    if (sets < need) {
      if (c[i] >= 3) { c[i] -= 3; dfs(i, sets + 1, partials, pair); c[i] += 3; }
      if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
        c[i]--; c[i + 1]--; c[i + 2]--; dfs(i, sets + 1, partials, pair); c[i]++; c[i + 1]++; c[i + 2]++;
      }
    }
    if (c[i] >= 2) {
      if (!pair) { c[i] -= 2; dfs(i, sets, partials, 1); c[i] += 2; }
      if (sets + partials < need) { c[i] -= 2; dfs(i, sets, partials + 1, pair); c[i] += 2; }
    }
    if (i < 27 && sets + partials < need) {
      if (i % 9 <= 7 && c[i + 1] > 0) { c[i]--; c[i + 1]--; dfs(i, sets, partials + 1, pair); c[i]++; c[i + 1]++; }
      if (i % 9 <= 6 && c[i + 2] > 0) { c[i]--; c[i + 2]--; dfs(i, sets, partials + 1, pair); c[i]++; c[i + 2]++; }
    }
    const save = c[i]; c[i] = 0; dfs(i + 1, sets, partials, pair); c[i] = save;
  })(0, 0, 0, 0);
  return best;
}
export function shantenPungs(counts, need) {
  let t = 0, p = 0;
  for (let i = 0; i < 34; i++) { if (counts[i] >= 3) t++; else if (counts[i] === 2) p++; }
  t = Math.min(t, need);
  const r = need - t;
  return 2 * need - 2 * t - Math.min(p, r) - (p > r ? 1 : 0);
}
export function shantenOrphans(counts) {
  let have = 0, pair = 0;
  for (const k of ORPHANS) { if (counts[k] > 0) have++; if (counts[k] > 1) pair = 1; }
  return 13 - have - pair;
}
