// Tile kinds for a 144-tile Chinese set.
//  0-8   dots 1-9 (筒)      9-17  bamboo 1-9 (索)     18-26 characters 1-9 (萬)
//  27-30 winds E S W N      31-33 dragons red green white
//  34-37 flowers 梅蘭菊竹    38-41 seasons 春夏秋冬
export const NUM_KINDS = 42;
export const WIND0 = 27, DRAGON0 = 31, FLOWER0 = 34, SEASON0 = 38;

export const isSuited = (k) => k < 27;
export const suitOf = (k) => (k < 27 ? (k / 9) | 0 : -1);
export const rankOf = (k) => (k < 27 ? (k % 9) + 1 : 0);
export const isWind = (k) => k >= 27 && k < 31;
export const isDragon = (k) => k >= 31 && k < 34;
export const isHonor = (k) => k >= 27 && k < 34;
export const isBonus = (k) => k >= 34;
export const isTerminal = (k) => k < 27 && (k % 9 === 0 || k % 9 === 8);

export const WIND_EN = ['East', 'South', 'West', 'North'];
export const WIND_ZH = ['東', '南', '西', '北'];
export const DRAGON_EN = ['Red Dragon', 'Green Dragon', 'White Dragon'];
export const DRAGON_ZH = ['中', '發', '白'];
export const FLOWER_ZH = ['梅', '蘭', '菊', '竹'];
export const FLOWER_EN = ['Plum', 'Orchid', 'Chrysanthemum', 'Bamboo'];
export const SEASON_ZH = ['春', '夏', '秋', '冬'];
export const SEASON_EN = ['Spring', 'Summer', 'Autumn', 'Winter'];
export const NUM_ZH = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
export const SUIT_EN = ['Dots', 'Bamboo', 'Characters'];
export const SUIT_ZH = ['筒', '索', '萬'];

export function tileName(k) {
  if (k < 27) return `${rankOf(k)} ${SUIT_EN[suitOf(k)]}`;
  if (k < 31) return `${WIND_EN[k - 27]} Wind`;
  if (k < 34) return DRAGON_EN[k - 31];
  if (k < 38) return `${FLOWER_EN[k - 34]} (flower ${k - 33})`;
  return `${SEASON_EN[k - 38]} (season ${k - 37})`;
}
export function tileZh(k) {
  if (k < 27) return NUM_ZH[k % 9] + SUIT_ZH[suitOf(k)];
  if (k < 31) return WIND_ZH[k - 27];
  if (k < 34) return DRAGON_ZH[k - 31];
  if (k < 38) return FLOWER_ZH[k - 34];
  return SEASON_ZH[k - 38];
}
// Short ASCII code used in tests and logs: 1d..9d, 1b..9b, 1c..9c, E S W N, R G Wh, F1-4, S1-4
export function tileCode(k) {
  if (k < 27) return `${rankOf(k)}${'dbc'[suitOf(k)]}`;
  if (k < 31) return 'ESWN'[k - 27];
  if (k < 34) return ['R', 'G', 'Wh'][k - 31];
  if (k < 38) return `F${k - 33}`;
  return `X${k - 37}`;
}
export function parseTiles(str) {
  return str.trim().split(/\s+/).filter(Boolean).map((t) => {
    const m = /^([1-9])([dbc])$/.exec(t);
    if (m) return 'dbc'.indexOf(m[2]) * 9 + (+m[1] - 1);
    const i = ['E', 'S', 'W', 'N', 'R', 'G', 'Wh'].indexOf(t);
    if (i >= 0) return 27 + i;
    const f = /^([FX])([1-4])$/.exec(t);
    if (f) return (f[1] === 'F' ? 34 : 38) + (+f[2] - 1);
    throw new Error('bad tile ' + t);
  });
}

export function buildDeck() {
  const deck = [];
  for (let k = 0; k < 34; k++) for (let i = 0; i < 4; i++) deck.push(k);
  for (let k = 34; k < 42; k++) deck.push(k);
  return deck; // 144
}
