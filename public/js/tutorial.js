// "Learn to play": a coach walks a newcomer through one staged hand on the real table.
// The deal is fixed on the server (shared/tutorial.js); this file is the coaching and the guard rails.
import { faceURL } from './tileart.js';
import { parseTiles, tileName } from '/shared/tiles.js';

const K = (t) => parseTiles(t)[0];
const tiles = (str) => parseTiles(str).map((k) => `<img src="${faceURL(k)}" alt="${tileName(k)}" draggable="false">`).join('');
const row = (...groups) => `<div class="ct">${groups.map(([str, label]) => `<figure><span>${tiles(str)}</span>${label ? `<figcaption>${label}</figcaption>` : ''}</figure>`).join('')}</div>`;

export function createTutorial(api) {
  let i = 0, active = false, shown = '', reordered = false;
  const el = document.getElementById('coach');
  const S = () => api.state();
  const opts = () => { const s = S(); return s && s.hand && s.room.phase === 'playing' ? s.hand.options : {}; };
  const settled = () => { const s = S(); return !!(s && s.hand && s.room.phase === 'playing' && s.hand.phase !== 'dealing' && performance.now() >= api.table.introUntil); };
  const mine = (t) => { const s = S(); return s.hand.hands[s.you.seat].find((u) => s.hand.faces[u] === K(t)); };
  const thrown = (t) => { const s = S(); return settled() && !!opts().claim && s.hand.claim && s.hand.faces[s.hand.claim.uid] === K(t); };
  const isThrow = (t) => (a) => a.type === 'discard' && S().hand.faces[a.uid] === K(t);
  const WATCH = 'Watch the others: each takes a tile, then throws one.';

  // Each step: text (and optional tile pictures) shown once `ready` is true; `wait` is shown until then.
  // `expect` is the one move that is allowed; `btn` is for steps you simply read.
  // The lesson is the same hand in either game; `tw` is the Taiwanese one (sixteen tiles, five sets, tai).
  const build = (tw) => [
    { big: true, text: `<h3>Pull up a chair</h3><p>I'm Auntie Fong. One practice hand, three minutes, and you'll be ready to sit down with your friends.</p><p>Which game shall I teach you?</p>`,
      btn: 'Hong Kong · 13 tiles', onBtn: () => choose('hk'), alt: 'Taiwan · 16 tiles', onAlt: () => { choose('tw'); i++; shown = ''; render(); } },
    { big: true, text: `<h3>The tiles</h3><p>Three suits, numbered 1 to 9:</p>${row(['1d 5d 9d', 'Dots 筒'], ['1b 5b 9b', 'Bamboo 索'], ['1c 5c 9c', 'Characters 萬'])}<p>Four winds, three dragons, and a few bonus flowers:</p>${row(['E S W N', 'Winds'], ['R G Wh', 'Dragons'], ['F1 X1', 'Flowers'])}<p>The 1 of Bamboo is a bird. Don't ask.</p>`, btn: 'Got it' },
    { big: true, text: `<h3>The goal</h3><p><b>${tw ? 'Five' : 'Four'} sets and a pair.</b></p>${row(['3d 4d 5d', 'Chi: a run in one suit'], ['R R R', 'Pong: three the same'], ['9b 9b', 'The pair'])}<p>Each turn you take a tile and throw one away. You may also take a tile someone else throws, if it completes a set.</p>`, btn: 'Deal the tiles', onBtn: () => api.send({ t: 'start' }) },

    { wait: `<p>The tiles are washed and built into walls, and the dice say where to break them. ${tw ? 'Everyone takes sixteen. ' : ''}You're <b>East</b>, the dealer: you play first.</p>`,
      ready: () => settled() && !!opts().discard,
      text: () => `<p>You were dealt a <b>flower</b>: a bonus tile, set aside on your right and replaced.</p><p>Now <b>drag your tiles</b> left and right to put like with like.</p>`,
      btn: 'Tidy it for me', onBtn: () => api.sort(), done: () => reordered, btnAfter: 'Looks good' },
    { text: `<p>${tw ? 'Runs of 6-7-8 Dots and 4-5-6 Characters' : 'A run of 6-7-8 Dots'}, and pairs of 5 Dots, 9 Dots and Red Dragons.</p><p>The <b>North wind</b> is no use to you. <b>Drag it onto the table</b>, flick it up, or tap it twice.</p>`,
      ready: () => settled() && !!opts().discard, hint: () => mine('N'), expect: isThrow('N'), nudge: 'Throw the North wind 北' },

    { wait: `<p>${WATCH}</p>`, ready: () => thrown('9d'),
      text: `<p>Ah Fat threw a <b>9 Dots</b>, and you hold two. You could pong it, but those 9s make a fine pair. Press <b>過 Pass</b>.</p>`,
      expect: (a) => a.type === 'pass', stamp: '[data-do=pass]', nudge: 'Press 過 Pass' },
    { wait: `<p>${WATCH}</p>`, ready: () => thrown('R'),
      text: `<p>A <b>Red Dragon</b>, and you hold two. Three the same is a <b>pong</b>, and you may take it from anyone.</p><p>Press <b>碰 Pong</b>, or drag the tile into your hand.</p>`,
      expect: (a) => a.type === 'claim' && a.claim === 'pung', stamp: '[data-claim=pung]', nudge: 'Press 碰 Pong' },
    { ready: () => settled() && !!opts().discard,
      text: `<p>Your pong lies face up beside you. After taking a tile you don't draw: you throw. Out goes the <b>1 Bamboo</b>.</p>`,
      hint: () => mine('1b'), expect: isThrow('1b'), nudge: 'Throw the 1 Bamboo, the bird' },

    { wait: `<p>${WATCH}</p>`, ready: () => thrown('1d'),
      text: `<p>Keung, on your left, threw a <b>1 Dots</b>. With your 2 and 3 that is a run: a <b>chi</b>, which you may only take from the player on your left.</p><p>Press <b>上 Chi</b>.</p>`,
      expect: (a) => a.type === 'claim' && a.claim === 'chow', stamp: '[data-claim=chow]', nudge: 'Press 上 Chi' },
    { ready: () => settled() && !!opts().discard,
      text: `<p>Throw the <b>7 Characters</b> and you are one tile from winning.</p>`,
      hint: () => mine('7c'), expect: isThrow('7c'), nudge: 'Throw the 7 Characters 七萬' },

    { wait: `<p>You are waiting on a 5 or 9 Dots.</p>`, ready: () => settled() && !!opts().draw,
      text: `<p>Nobody called, so it is your turn. <b>Take a tile from the wall</b>: tap the glowing one.</p>`,
      expect: (a) => a.type === 'draw', nudge: 'Tap the glowing tile on the wall' },
    { ready: () => settled() && !!opts().discard,
      text: `<p>A 4 Bamboo. No help. Throw it straight back.</p>`,
      hint: () => mine('4b'), expect: isThrow('4b'), nudge: 'Throw the 4 Bamboo' },

    { wait: `<p>Still waiting on a 5 or 9 Dots…</p>`, ready: () => thrown('5d'),
      text: `<p><b>5 Dots!</b> That's your tile. Press <b>食糊</b>.</p>`,
      expect: (a) => a.type === 'claim' && a.claim === 'win', stamp: '[data-claim=win]', nudge: 'Press 食糊', party: true },

    { wait: `<p>You won!</p>`, ready: () => { const s = S(); return s && s.room.phase === 'handEnd' && !document.getElementById('result').hidden; },
      text: tw ? `<p>Hands are scored in <b>tai 台</b>. Yours has two: the dragon pong 1, your own flower 1. Being the dealer adds 1 more.</p><p>Mui threw the tile, so she alone pays: 3 points, plus 1 for each tai.</p>`
        : `<p>Hands are scored in <b>faan 番</b>. Yours has five: one suit with honours 3, the dragon pong 1, your own flower 1.</p><p>Most tables need 3 to go out. Mui threw the tile, so she pays.</p>`, btn: 'What else?', top: true },
    { big: true, text: `<h3>That's the game</h3><ul><li><b>Kong 槓</b>: four the same, and a bonus tile from the back of the wall.</li><li><b>自摸</b>: drawing your winning tile yourself. Everybody pays.</li><li><b>Winds</b>: a pong of your own seat's wind scores extra.</li>${tw ? '<li>Any complete hand may win. There is no minimum.</li>' : ''}</ul><p>The rules are always in the menu.</p>`,
      btn: 'Play the computer', onBtn: () => finish(true), alt: 'Back to the start', onAlt: () => finish(false) },
  ];
  let steps = build(false);
  // the lesson's table is set for whichever game was chosen
  function choose(variant) { steps = build(variant === 'tw'); api.join(variant); }

  function end() { active = false; el.hidden = true; el.className = ''; document.body.classList.remove('tutoring'); api.table.setCoach(null); }
  function finish(practice) { end(); api.leave(practice); }
  function start() { document.body.classList.add('tutoring'); i = 0; active = true; shown = ''; reordered = false; steps = build(false); el.hidden = false; render(); }

  function render() {
    if (!active) return;
    const st = steps[i], ready = !st.ready || st.ready();
    const done = ready && st.done && st.done();
    const key = i + ':' + ready + ':' + done;
    api.table.setCoach(ready && st.hint ? st.hint() : null);
    if (key !== shown) {
      shown = key;
      const body = ready ? (typeof st.text === 'function' ? st.text() : st.text) : st.wait || `<p>${WATCH}</p>`;
      const btn = ready && st.btn ? `<button class="key small" data-coach="go">${done ? st.btnAfter : st.btn}</button>` : '';
      const alt = ready && st.alt ? `<button class="key quiet small" data-coach="alt">${st.alt}</button>` : '';
      el.className = (st.big && ready ? 'big' : '') + (st.top ? ' top' : '') + (ready && (st.expect || st.btn) ? ' live' : '');
      el.innerHTML = `<div class="who"><span class="zh">芳</span><b>Auntie Fong</b><i>${Array.from(steps, (_, k) => `<s class="${k < i ? 'd' : k === i ? 'c' : ''}"></s>`).join('')}</i></div>
        <div class="say">${body}</div><div class="go">${btn}${alt}${i < steps.length - 1 ? `<button class="skip" data-coach="skip">Skip</button>` : ''}</div>`;
    }
    // point at the one button that matters, quieten the rest
    const bar = document.getElementById('actions');
    if (bar) for (const b of bar.querySelectorAll('.stamp')) { const want = ready && st.stamp && b.matches(st.stamp); b.classList.toggle('coach', !!want); b.classList.toggle('dim', !!(ready && st.stamp) && !want); }
  }

  function nudge(msg) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); api.toast(msg || 'Not that one', 2600); }
  // May this move go ahead? (asked before a tile is thrown, so a wrong tile never leaves the hand)
  function allows(a, commit) {
    if (!active) return true;
    const st = steps[i], ready = !st.ready || st.ready();
    if (!ready || !st.expect) { nudge(ready ? 'Read the card first' : 'One moment'); return false; }
    if (!st.expect(a)) { nudge(st.nudge); return false; }
    if (commit) { if (st.party) party(); i++; shown = ''; setTimeout(render, 0); }
    return true;
  }

  function party() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = document.createElement('div'); box.className = 'confetti';
    for (let k = 0; k < 70; k++) { const p = document.createElement('i'); p.style.cssText = `left:${Math.random() * 100}%;background:${['#b4221c', '#c8a04a', '#0f6a4d', '#f5eeda'][k % 4]};animation-delay:${Math.random() * 0.5}s;animation-duration:${1.8 + Math.random() * 1.4}s;transform:rotate(${Math.random() * 360}deg)`; box.appendChild(p); }
    document.body.appendChild(box); setTimeout(() => box.remove(), 3800);
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-coach]'); if (!b || !active) return;
    const st = steps[i];
    if (b.dataset.coach === 'skip') return finish(false);
    if (b.dataset.coach === 'alt') return st.onAlt && st.onAlt();
    if (st.done && !st.done()) { st.onBtn && st.onBtn(); shown = ''; return render(); }   // "do it for me", then confirm
    if (st.onBtn && !st.done) st.onBtn();
    if (i < steps.length - 1) { i++; shown = ''; render(); }
  });

  return { start, end, render, allows, get active() { return active; }, onReorder() { if (active) { reordered = true; render(); } } };
}
