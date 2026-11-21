// Computer players. They pick a plan (one-suit hand, all pungs, or a plain hand with enough
// faan from honours / concealment) and discard toward whichever is closest.
import { isSuited, suitOf, isHonor, isTerminal, isDragon, WIND0 } from '../shared/tiles.js';
import { countsOf, shantenStandard, shantenPungs, shantenOrphans } from '../shared/rules.js';

function planCosts(c, hand, seat, extraMeld = null) {
  const melds = extraMeld ? [...hand.melds[seat], extraMeld] : hand.melds[seat];
  const need = hand.sets - melds.length;
  const min = hand.tw ? 0 : hand.opts.minFaan;
  const exposed = melds.filter((m) => !m.concealed);
  const seatK = WIND0 + hand.seatWind(seat), roundK = WIND0 + hand.roundWind;
  const valueKind = (k) => isDragon(k) || k === seatK || k === roundK;
  const costs = [];
  // plain hand
  let est = 0;
  for (const m of melds) if (m.type !== 'chow' && valueKind(m.kind)) est += m.kind === seatK && seatK === roundK ? 2 : 1;
  for (let k = 27; k < 34; k++) if (valueKind(k)) { if (c[k] >= 3) est += 1; else if (c[k] === 2) est += 0.5; }
  if (hand.flowers[seat].length === 0) est += 1;
  else est += hand.flowers[seat].filter((u) => (hand.kinds[u] - 34) % 4 === hand.seatWind(seat)).length;
  if (exposed.length === 0) est += 1.5;
  if (melds.every((m) => m.type === 'chow') && need >= 2) est += 0.3;
  costs.push({ plan: 'plain', cost: shantenStandard(c, need) + Math.max(0, min - est) * 1.3 });
  // one suit (+ honours)
  for (let s = 0; s < 3; s++) {
    if (melds.some((m) => isSuited(m.kind) && suitOf(m.kind) !== s)) continue;
    const cc = c.map((n, k) => (k < 27 && suitOf(k) !== s ? 0 : n));
    costs.push({ plan: 'suit' + s, suit: s, cost: shantenStandard(cc, need) + 0.4 + Math.max(0, min - 3 - est * 0.5) });
  }
  // all pungs
  if (melds.every((m) => m.type !== 'chow')) costs.push({ plan: 'pungs', cost: shantenPungs(c, need) + 0.6 + Math.max(0, min - 3 - est * 0.5) });
  // thirteen orphans, when it is genuinely close
  if (melds.length === 0 && hand.sets === 4) { const so = shantenOrphans(c); if (so <= 3) costs.push({ plan: 'orphans', cost: so + 0.2 }); }
  return costs;
}
const bestCost = (costs) => costs.reduce((a, b) => (b.cost < a.cost ? b : a));

function visibleCounts(hand, seat) {
  const v = new Array(34).fill(0);
  for (let s = 0; s < 4; s++) {
    for (const u of hand.discards[s]) v[hand.kinds[u]]++;
    for (const m of hand.melds[s]) if (!m.concealed || s === seat) for (const u of m.uids) v[hand.kinds[u]]++;
  }
  for (const u of hand.hands[seat]) if (hand.kinds[u] < 34) v[hand.kinds[u]]++;
  return v;
}

export function chooseDiscard(hand, seat) {
  const uids = hand.hands[seat];
  const c = countsOf(uids.map((u) => hand.kinds[u]));
  const vis = visibleCounts(hand, seat);
  let best = null;
  const tried = new Set();
  for (const u of uids) {
    const k = hand.kinds[u];
    if (tried.has(k)) continue; tried.add(k);
    c[k]--;
    const pc = bestCost(planCosts(c, hand, seat));
    c[k]++;
    // tie-breakers: shed lonely honours and terminals first, keep connected middle tiles
    let keep = 0;
    if (isHonor(k)) keep = c[k] >= 2 ? 2 + (4 - vis[k]) * 0.3 : 0.2 - vis[k] * 0.1;
    else {
      const r = k % 9;
      keep = 0.5 + (isTerminal(k) ? 0 : 0.2) + (c[k] >= 2 ? 1 : 0);
      for (const d of [-2, -1, 1, 2]) { const rr = r + d; if (rr >= 0 && rr <= 8 && c[k + d] > 0) keep += Math.abs(d) === 1 ? 0.6 : 0.3; }
    }
    const score = pc.cost + keep * 0.05;
    if (!best || score < best.score) best = { uid: u, score };
  }
  return best.uid;
}

export function chooseSelfAction(hand, seat, o) {
  if (o.win) return { type: 'win' };
  if (o.kongs) {
    const c = countsOf(hand.hands[seat].map((u) => hand.kinds[u]));
    const before = bestCost(planCosts(c, hand, seat)).cost;
    for (const kg of o.kongs) {
      if (kg.type === 'added') return { type: 'kong', kind: kg.kind };
      const cc = c.slice(); cc[kg.kind] = 0;
      const after = bestCost(planCosts(cc, hand, seat, { type: 'kong', kind: kg.kind, concealed: true })).cost;
      if (after <= before + 0.01) return { type: 'kong', kind: kg.kind };
    }
  }
  return { type: 'discard', uid: chooseDiscard(hand, seat) };
}

export function chooseClaim(hand, seat, o) {
  if (o.win) return { type: 'claim', claim: 'win' };
  const kind = hand.claim.kind;
  const c = countsOf(hand.hands[seat].map((u) => hand.kinds[u]));
  const before = bestCost(planCosts(c, hand, seat)).cost;
  // Evaluate "claim then discard the worst tile" by the plan cost of the remaining tiles.
  const evalAfter = (remove, meld) => {
    const cc = c.slice();
    for (const k of remove) cc[k]--;
    let bestAfter = Infinity;
    for (let k = 0; k < 34; k++) if (cc[k] > 0) { cc[k]--; bestAfter = Math.min(bestAfter, bestCost(planCosts(cc, hand, seat, meld)).cost); cc[k]++; }
    return bestAfter;
  };
  let pick = null, pickCost = before - 0.35; // must be a real improvement to give up concealment
  if (o.pung) {
    const a = evalAfter([kind, kind], { type: 'pung', kind, concealed: false });
    if (a < pickCost) { pickCost = a; pick = { type: 'claim', claim: 'pung' }; }
  }
  if (o.chows) for (const ch of o.chows) {
    const a = evalAfter(ch, { type: 'chow', kind: Math.min(ch[0], ch[1], kind), concealed: false });
    if (a < pickCost) { pickCost = a; pick = { type: 'claim', claim: 'chow', kinds: ch }; }
  }
  if (o.kong && pick && pick.claim === 'pung') {
    const cc = c.slice(); cc[kind] = 0;
    const a = bestCost(planCosts(cc, hand, seat, { type: 'kong', kind, concealed: false })).cost;
    if (a <= pickCost + 0.01) pick = { type: 'claim', claim: 'kong' };
  }
  return pick || { type: 'pass' };
}

export function botAct(hand, seat) {
  const o = hand.options(seat);
  if (o.claim) return chooseClaim(hand, seat, o.claim);
  if (o.draw) return { type: 'draw' };
  if (o.discard) return chooseSelfAction(hand, seat, o);
  return null;
}
