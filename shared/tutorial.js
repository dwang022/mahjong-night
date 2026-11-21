// The staged hand used by the "Learn to play" lesson. You are East (seat 0) and play first.
// Computer players simply throw whatever they draw, so the lesson always unfolds the same way:
//   you throw North → 9 Dots comes out (pass) → Red Dragon (pong) → 1 Dots from your left (chi)
//   → you draw 4 Bamboo → 5 Dots completes one suit + dragons + your own flower = 5 faan.
export const TUTORIAL = {
  hands: [
    '2d 3d R R 6d 7d 8d 9d 9d 5d 5d N 1b F1',
    '1c 2c 4c 6c 8c 9c 2b 3b 5b 7b 9b E S',
    '1c 3c 5c 6c 9c 1b 3b 6b 8b W W G Wh',
    '2c 4c 5c 8c 2b 4b 7b 9b E S N G Wh',
  ],
  live: '9d R W 8b 1d S 3c 6b 4b 2c 5d',
  back: '7c',
  names: ['阿發 Ah Fat', '梅姐 Mui', '強哥 Keung'],   // right, across, left
};

// The same lesson for the Taiwanese sixteen-tile game: one more finished set in the hand (4-5-6 Characters), and
// everything else unfolds as above. It ends on two tai: the dragon pong and your own flower, plus the dealer's one.
export const TUTORIAL_TW = {
  hands: [
    '2d 3d R R 6d 7d 8d 9d 9d 5d 5d N 1b 4c 5c 6c F1',
    '1c 2c 4c 6c 8c 9c 2b 3b 5b 7b 9b E S 1c 8c 3b',
    '1c 3c 5c 6c 9c 1b 3b 6b 8b W W G Wh 2b 7b 9b',
    '2c 4c 5c 8c 2b 4b 7b 9b E S N G Wh 3c 9c 5b',
  ],
  live: '9d R W 8b 1d S 3c 6b 4b 2c 5d',
  back: '7c',
  names: TUTORIAL.names,
};
