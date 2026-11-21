# Mahjong Night 麻雀夜

A first-person online mahjong table for four friends. Hong Kong Old Style rules, a real 144-tile wall,
tiles you arrange, draw, throw and grab by hand. Open it next to your video call and play.

- One small Node server (no database, no build step). Two dependencies: `ws` and `three`.
- The server is the referee: it shuffles, deals and validates every move. Browsers only ever
  receive the faces of tiles their player is allowed to see.
- Empty seats can be filled with computer players. A friend who drops out can rejoin with the same
  link and gets their seat and tiles back.

## Run it on your own computer

```
npm install
npm start
```

Open http://localhost:3000, enter a name, choose **Open a table**, and send the invite link to the others.
Friends outside your home network can't reach `localhost` — for that, put it online (below).
On your own? Open a table and press **Start**: the empty seats are filled by computer players.

## Put it online so everyone can join

The app needs a host that runs a long-lived Node process and allows WebSockets. Any of these work;
all of them give you an `https://…` address to share.

**Render (simplest, free tier available)**
1. Put this folder in a GitHub repository.
2. In Render: **New → Blueprint**, pick the repository. `render.yaml` sets everything up.
3. Open the URL Render gives you.

Free Render services sleep after a while with no visitors; the first person to open the link waits
about a minute for it to wake. Tables are kept in memory, so a sleep or redeploy clears them.

**Fly.io**
```
fly launch --copy-config --now
fly scale count 1
```
Keep it at one machine — tables live in that machine's memory.

**Railway / Heroku-style hosts / your own server**
- Start command: `node server/index.js` (a `Procfile` and a `Dockerfile` are included).
- It listens on `$PORT` (default 3000). Health check: `GET /healthz`.
- Behind nginx or Caddy, make sure WebSocket upgrades are passed through on `/ws`.

**Optional settings** (environment variables)

| Variable | What it does |
| --- | --- |
| `PUBLIC_URL` | The address people will use, e.g. `https://mahjong.example.com`. Gives invite links a picture when pasted into a chat. |
| `CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_API_TOKEN` | Video call relay from Cloudflare (recommended; see below). |
| `TURN_URLS`, `TURN_SECRET` | Or your own coturn relay with `use-auth-secret`: comma-separated `turn:`/`turns:` addresses and the shared secret. |
| `ICE_SERVERS` | Or a fixed JSON list of STUN/TURN servers. Anyone who opens the page can read these, so prefer one of the two above. |
| `MAX_ROOMS` | Most tables open at once (default 500). |
| `MAX_SOCKETS` | Most connections at once (default 2500). |

The server sends a strict Content-Security-Policy, serves only `GET`/`HEAD`, caps message size and rate per connection,
and clears away empty tables (about a minute for an empty lobby, two hours for a game someone may return to).

**Quick one-evening option, nothing to sign up for**
Run it on your computer and expose it with a tunnel, e.g. `npx localtunnel --port 3000` or
`cloudflared tunnel --url http://localhost:3000`, then share the address the tool prints.

## Video call relay

Most home networks connect players' browsers directly. Phones on mobile data and strict office, school or hotel
networks usually can't, and need a TURN relay that passes the video through. Without one those players see
"can't connect" on the others' pictures (the game itself is unaffected).

**Cloudflare (recommended).** In the Cloudflare dashboard: Realtime → TURN Server → Create. Copy the **Turn Token ID**
and **API Token** into `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_API_TOKEN`. The server asks Cloudflare for relay
passwords that last twelve hours and hands them only to players at a table; the API token never leaves the server.
Long calls fetch fresh ones. Check the usage allowance and prices on Cloudflare's page; the video is capped at
450 kbps per picture to keep relay use small.

**Your own coturn.** Run coturn with `use-auth-secret` and `static-auth-secret=…`, and set `TURN_URLS` (e.g.
`turn:turn.example.com:3478,turns:turn.example.com:5349`) and `TURN_SECRET` to the same secret.

**Check it works.** `/healthz` reports `"relay"` as `cloudflare`, `coturn`, `fixed` or `none`. Open a table with
`?relay=1` added to the address (e.g. `https://…/?room=ABCD&relay=1`) on two devices and start the video call: every
picture is then forced through the relay, so if you see each other, the relay is working.

## How a game works

1. One person opens a table and shares the link (or the four-letter code).
2. Everyone picks a seat. Play runs counter-clockwise, so the friend on your right plays after you.
3. The host sets the house rules and starts. Tiles are washed, walls built, dice thrown, and hands dealt.

At the table:

| You want to… | Do this |
| --- | --- |
| Arrange your hand | Drag tiles left and right |
| Draw | Tap the glowing tile on the wall (or press Space) |
| Discard | Drag a tile out onto the table, flick it upward, or tap it twice |
| Pong / Chi / Kong / Win | Press the red button — or drag the thrown tile into your hand |
| Decline | Press 過 Pass — or, if you're next, just take your tile from the wall |
| Lean in for a closer look | Scroll / pinch; hover a tile to see it large |

Flowers and seasons are set aside and replaced from the back of the wall automatically.

## Two styles

The host picks the **Style** in the lobby: **Hong Kong** (thirteen tiles, four sets and a pair, scored in faan) or
**Taiwan** (sixteen tiles, five sets and a pair, scored in tai). The Rules sheet in the app always describes the style
the table is playing.

**Taiwanese sixteen tiles 台灣十六張**

- Sixteen tiles each, seventeen for the dealer; a hand is five sets and a pair. Any complete hand may go out.
- The last sixteen tiles of the wall are never drawn; reaching them is a drawn hand.
- Tai: 門清 1, 自摸 1, 門清自摸 3, 全求人 2, 半求人 1, 獨聽 1, 平胡 2, dragon / seat-wind / round-wind pongs 1 each, 正花 1 each,
  花槓 2, 三暗刻 2, 四暗刻 5, 五暗刻 8, 碰碰胡 4, 混一色 4, 清一色 8, 小三元 4, 大三元 8, 小四喜 8, 大四喜 16, 字一色 16,
  搶槓 1, 槓上開花 1, 海底撈月 1, 河底撈魚 1, 八仙過海 8, 七搶一 8, 天胡 16, 人胡 8.
- Payment: a base of 3 points (底) plus 1 per tai. Off a discard only the discarder pays; self-drawn, all three pay.
  The dealer's seat adds 1 tai, plus 2 for each hand the deal has been held (連莊拉莊), whenever the dealer wins or pays.
- Not included: declared ready hands (聽牌, 天聽, 地聽), 地胡 on a first self-draw, and 嚦咕嚦咕.

## Rules implemented (Hong Kong Old Style 香港舊章)

- 144 tiles: three suits, winds, dragons, four flowers, four seasons.
- Three dice choose where the wall is broken; tiles are dealt four at a time clockwise from the
  break, the dealer takes the extra "jump" tile. Replacement tiles come from the far end.
- Claims: win beats pong/kong, which beat chi. Chi only from the player on your left.
  If two players can win on one discard, the nearer one in turn order takes it (or both, as a house rule).
- Kongs: from a discard, concealed, or added to a pong. An added kong can be robbed (搶槓);
  a concealed kong only by thirteen orphans. No kong straight after claiming.
- After the wall's last tile, the final discard can only be claimed for a win. Otherwise the hand is drawn (流局).
- The dealer keeps the deal on a dealer win or a drawn hand; otherwise it passes to the right.
  The round wind advances when the deal has gone all the way round.
- Minimum faan to go out (default 3), limit (default 10), and the full faan table: 平糊, 對對糊, 混一色, 清一色,
  小三元, 大三元, 小四喜, 大四喜, 字一色, 清么九, 混么九, 坎坎糊, 十三么, 九子連環, 十八羅漢, dragon and wind pungs,
  門前清, 自摸, 無花, 正花, 一台花, 搶槓, 槓上開花, 槓上槓, 花上自摸, 海底撈月, 河底撈魚, 天糊, 地糊, 花糊 (seven or eight flowers).
- Payment: 1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128… points for 0–10 faan. Self-drawn: all three pay double.
  Discard: the discarder pays for everyone (全銃, default) or pays double while the others pay single (半銃).
- 包自摸: feed the third dragon pong or fourth wind pong and you pay the whole table if that
  player goes out self-drawn with great dragons / great winds.

**Play with payment** is a lobby switch, off by default: no faan and no points, any complete hand wins, and the
table just counts hands won. Switch it on and the faan options appear: minimum to go out, limit, and who pays.

**Game length** defaults to **One hand**: you play one hand at a time, and the host presses **Finish for tonight** on the
score slip when everyone has had enough, which shows the final tally. Set rounds (East only, East and South, or
the full four) are there if you want a fixed length.

Under **More** in the lobby: call timer, turn clock, double wins, seven pairs, the sort button, and how fast computer
players move. **Start** fills any empty seats with computer players; a friend who arrives late can sit in for one.

## Learn to play

The start screen has **Learn to play**. A coach (Auntie Fong) explains the tiles and the goal, then
walks the player through one staged hand on the real table: arranging tiles, throwing, passing, pong, chi, drawing
from the wall, and winning, with the score explained at the end. Only the move she asks for is allowed, so nobody
can get lost; a wrong move gets a nudge. It needs no table code and no other players, and ends with an offer to
practise against the computer. The staged deal lives in `shared/tutorial.js`.

## Things worth knowing

- **Live tiles.** When someone rearranges their hand, or carries a tile out over the table and hesitates,
  everyone else sees it move (face hidden) — the same tells you get in person.
- **Dropping out.** If a friend's connection drops, their seat waits. On their turn the table gives them
  25 seconds before a computer plays for them. They rejoin with the same link. From a *different* device they
  arrive as a spectator and can press **Sit in** to take their seat back. The host can also hand any seat to the
  computer from the menu. Someone who chooses **Leave** hands their seat to the computer at once.
- **Music.** A guzheng plays quietly while the table is in view, now and then with a xiao. Nothing is recorded: the
  strings are synthesized (Karplus-Strong) and the tune is improvised phrase by phrase in D pentatonic, so it never
  loops. The ♪ on the start screen, or **Music** in the menu, turns it off.
- **Video call.** **Video call** in the menu turns on your camera and microphone and shows a small picture beside each
  player's name; **Mic** and **Cam** on your own picture switch them off and on. Picture and sound travel directly
  between the players' browsers (WebRTC), not through this server, and only between people at the same table who have
  each chosen to join. It needs `https` (every host above provides it) or `localhost`. Links that drop are rebuilt
  automatically. Players on mobile data or strict networks need a relay: see **Video call relay** below.
- **Phones.** Sideways is best. Upright, your own tiles are held closer so they stay readable.
- **Latecomers** can sit in for a computer player mid-game.
- **Score sheet** (in the menu) shows every hand played.
- **Rusty?** The menu can put numbers on the tiles and show the tiles you are waiting on. Both are per
  player and off by default.
- **Slow computer?** Graphics step down automatically. Add `?gfx=low` to the address to force it.
- **Practice alone.** `dist/mahjong-solo.html` is a single file you can double-click: the same game against three
  computer players with no server. Rebuild it with `npx -y -p esbuild node solo/build.mjs`.

## Tests

```
npm test
```

Runs hand-checked scoring cases, scenario tests for the turn/claim engine, a few hundred complete
simulated hands and a fuzz run of random legal play (tile conservation and zero-sum payments checked at
every step), a full game over real WebSockets, and seat/reconnect/spectator scenarios.

Optional browser playtests (real mouse input, two browsers at one table) live in `test/browser/` and need
Playwright: `npm i -D playwright && npx playwright install chromium`, then e.g. `node test/browser/two-players.mjs`
(also `pointer.mjs`, `menus.mjs`, `reconnect.mjs`, `tutorial.mjs`, and `call.mjs` for the video call between three browsers).

## Layout

```
server/index.js   HTTP + WebSocket server
server/room.js    seats, house rules, game flow, timers
server/game.js    one hand: wall, deal, turns, claims, kongs, flowers
server/bot.js     computer players
shared/rules.js   win detection and faan scoring
shared/tiles.js   tile definitions
shared/taiwan.js  the Taiwanese sixteen-tile scoring
public/           the browser client (three.js table, lobby, HUD, sound and music, video call)
solo/             build script for the single-file practice version
```

Fonts: Barlow (SIL OFL) and a subset of Noto Serif CJK TC (SIL OFL).
