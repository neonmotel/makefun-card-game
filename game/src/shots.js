// 确定性截图场景：?scene=title|table|victory|defeat。
// 用真实规则数据结构构造饱满可信的局面；所有数字、徽章、面板都由正式渲染器绘制。
import {
  CATALOG_BY_ID,
  CARD_CATALOG,
  RESOLVE_START,
  maxFocusForRound,
  ROUND_LIMIT,
} from './config.js';
import { createRng } from './rules.js';
import { createUiState } from './state.js';

function handCard(cardId, owner, uid) {
  const def = CATALOG_BY_ID[cardId];
  if (!def) throw new Error(`unknown card: ${cardId}`);
  return {
    uid,
    cardId: def.id,
    suit: def.suit,
    name: def.name,
    cost: def.cost,
    basePower: def.basePower,
    owner,
  };
}

function boardCard(cardId, owner, uid, lane, power, bonus, round = 1) {
  const card = handCard(cardId, owner, uid);
  return {
    ...card,
    power,
    bonus: bonus !== undefined ? bonus : power - card.basePower,
    lane,
    playedRound: round,
  };
}

/** 用未登场的目录卡填充牌库（只用于牌库张数展示与飞牌起点）。 */
function fillerDeck(owner, usedIds, count, prefix) {
  const pool = CARD_CATALOG.filter((d) => !usedIds.has(d.id)).map((d, i) => handCard(d.id, owner, `${prefix}${i}`));
  return pool.slice(0, count);
}

function makeOathItems(duskHand, plan) {
  return plan.map(([handIndex, lane]) => {
    const card = duskHand[handIndex];
    return {
      handIndex,
      uid: card.uid,
      cardId: card.cardId,
      suit: card.suit,
      name: card.name,
      cost: card.cost,
      lane,
    };
  });
}

function baseUi(screen) {
  const ui = createUiState();
  ui.screen = screen;
  ui.helpOpen = false;
  ui.hoverHand = -1;
  ui.hoverLane = -1;
  ui.hoverButton = null;
  ui.selectedHand = -1;
  ui.targetLane = 1;
  ui.dragging = null;
  ui.toast = null;
  ui.muted = false;
  return ui;
}

function buildTitle() {
  return {
    screen: 'title',
    game: null,
    ui: baseUi('title'),
  };
}

function buildTable() {
  // ---- Dusk（AI）----
  const aiLanes = [
    [boardCard('sunlit-herald', 'ai', 's-a-w1', 0, 3, 0, 2)],
    [boardCard('grove-keeper', 'ai', 's-a-h1', 1, 4, 0, 3)],
    [
      boardCard('bramble-scout', 'ai', 's-a-e1', 2, 2, 0, 1),
      boardCard('thornweaver', 'ai', 's-a-e2', 2, 4, 1, 4),
    ],
  ];
  const aiHand = [
    handCard('wave-warden', 'ai', 's-a-c1'),
    handCard('cinder-squire', 'ai', 's-a-c2'),
    handCard('storm-herald', 'ai', 's-a-c3'),
    handCard('mist-acolyte', 'ai', 's-a-c4'),
  ];
  const aiUsed = new Set(['sunlit-herald', 'grove-keeper', 'bramble-scout', 'thornweaver', 'wave-warden', 'cinder-squire', 'storm-herald', 'mist-acolyte']);
  const aiDeck = fillerDeck('ai', aiUsed, 8, 's-a-d');

  // ---- Dawn（玩家）----
  const playerLanes = [
    [boardCard('pyre-captain', 'player', 's-p-w1', 0, 5, 0, 2)],
    [
      boardCard('mist-acolyte', 'player', 's-p-h1', 1, 1, 0, 1),
      boardCard('tidecaller', 'player', 's-p-h2', 1, 3, 0, 3),
    ],
    [boardCard('whisper-sprite', 'player', 's-p-e1', 2, 1, 0, 1)],
  ];
  const playerHand = [
    handCard('cinder-squire', 'player', 's-p-c1'),
    handCard('wave-warden', 'player', 's-p-c2'),
    handCard('thornweaver', 'player', 's-p-c3'),
    handCard('storm-herald', 'player', 's-p-c4'),
    handCard('crown-of-cinders', 'player', 's-p-c5'),
  ];
  const playerUsed = new Set([
    'pyre-captain',
    'mist-acolyte',
    'tidecaller',
    'whisper-sprite',
    'cinder-squire',
    'wave-warden',
    'thornweaver',
    'storm-herald',
    'crown-of-cinders',
  ]);
  const playerDeck = fillerDeck('player', playerUsed, 7, 's-p-d');

  const round = 5;
  const maxFocus = maxFocusForRound(round);
  const aiOathItems = makeOathItems(aiHand, [
    [0, 0], // Wave Warden → West
    [1, 1], // Cinder Squire → Heart（趁 Heart 里有两张 Dawn 牌获得 Ember 加成）
  ]);

  const game = {
    seed: 7,
    rng: createRng(0x7a11ce),
    round,
    phase: 'playerTurn',
    players: {
      player: {
        owner: 'player',
        resolve: 14,
        focus: 2,
        maxFocus,
        hand: playerHand,
        deck: playerDeck,
        lanes: playerLanes,
      },
      ai: {
        owner: 'ai',
        resolve: 11,
        focus: maxFocus,
        maxFocus,
        hand: aiHand,
        deck: aiDeck,
        lanes: aiLanes,
      },
    },
    oath: { items: aiOathItems, score: 214.6, cursor: 0, round },
    winner: null,
    gameOver: false,
    endReason: null,
    lastRoundResult: null,
    stats: {
      cardsPlayed: { player: 4, ai: 4 },
      damageDealt: { player: 10, ai: 8 },
      heals: { player: 2, ai: 1 },
      draws: { player: 9, ai: 9 },
    },
  };
  return { screen: 'playing', game, ui: baseUi('playing') };
}

function buildVictory() {
  // 第 8 轮终局：Dawn 9 / Dusk 0，三处圣所都摆满卡牌
  const playerLanes = [
    [
      boardCard('cinder-squire', 'player', 'v-p-w1', 0, 3, 1, 3),
      boardCard('crown-of-cinders', 'player', 'v-p-w2', 0, 9, 2, 6),
    ],
    [
      boardCard('mist-acolyte', 'player', 'v-p-h1', 1, 1, 0, 2),
      boardCard('tidecaller', 'player', 'v-p-h2', 1, 3, 0, 5),
    ],
    [
      boardCard('storm-herald', 'player', 'v-p-e1', 2, 4, 0, 4),
      boardCard('gale-dancer', 'player', 'v-p-e2', 2, 2, 0, 7),
    ],
  ];
  const aiLanes = [
    [
      boardCard('sunlit-herald', 'ai', 'v-a-w1', 0, 3, 0, 2),
      boardCard('cinder-squire', 'ai', 'v-a-w2', 0, 3, 1, 4),
    ],
    [boardCard('grove-keeper', 'ai', 'v-a-h1', 1, 4, 0, 3)],
    [
      boardCard('bramble-scout', 'ai', 'v-a-e1', 2, 2, 0, 1),
      boardCard('thornweaver', 'ai', 'v-a-e2', 2, 4, 1, 5),
    ],
  ];
  const playerUsed = new Set([
    'cinder-squire',
    'crown-of-cinders',
    'mist-acolyte',
    'tidecaller',
    'storm-herald',
    'gale-dancer',
    'sunlit-herald',
    'pyre-captain',
    'wave-warden',
    'abyssal-choir',
    'thornweaver',
    'elder-oakheart',
  ]);
  const playerHand = [
    handCard('sunlit-herald', 'player', 'v-p-c1'),
    handCard('pyre-captain', 'player', 'v-p-c2'),
    handCard('wave-warden', 'player', 'v-p-c3'),
    handCard('abyssal-choir', 'player', 'v-p-c4'),
    handCard('thornweaver', 'player', 'v-p-c5'),
    handCard('elder-oakheart', 'player', 'v-p-c6'),
  ];
  const playerDeck = fillerDeck('player', playerUsed, 4, 'v-p-d');

  const aiUsed = new Set([
    'sunlit-herald',
    'cinder-squire',
    'grove-keeper',
    'bramble-scout',
    'thornweaver',
    'pyre-captain',
    'wave-warden',
    'abyssal-choir',
    'elder-oakheart',
    'storm-herald',
    'eye-of-the-tempest',
    'mist-acolyte',
  ]);
  const aiHand = [
    handCard('pyre-captain', 'ai', 'v-a-c1'),
    handCard('wave-warden', 'ai', 'v-a-c2'),
    handCard('abyssal-choir', 'ai', 'v-a-c3'),
    handCard('elder-oakheart', 'ai', 'v-a-c4'),
    handCard('storm-herald', 'ai', 'v-a-c5'),
    handCard('eye-of-the-tempest', 'ai', 'v-a-c6'),
    handCard('mist-acolyte', 'ai', 'v-a-c7'),
  ];
  const aiDeck = fillerDeck('ai', aiUsed, 4, 'v-a-d');

  const round = 8;
  const maxFocus = maxFocusForRound(round);
  const oathItems = makeOathItems(aiHand, [[6, 1]]); // Mist Acolyte → Heart

  const game = {
    seed: 7,
    rng: createRng(0x7a11ce),
    round,
    phase: 'gameOver',
    players: {
      player: {
        owner: 'player',
        resolve: 9,
        focus: 2,
        maxFocus,
        hand: playerHand,
        deck: playerDeck,
        lanes: playerLanes,
      },
      ai: {
        owner: 'ai',
        resolve: 0,
        focus: 3,
        maxFocus,
        hand: aiHand,
        deck: aiDeck,
        lanes: aiLanes,
      },
    },
    oath: { items: oathItems, score: 0, cursor: 0, round },
    winner: 'player',
    gameOver: true,
    endReason: 'resolve',
    lastRoundResult: null,
    stats: {
      cardsPlayed: { player: 6, ai: 5 },
      damageDealt: { player: 16, ai: 11 },
      heals: { player: 3, ai: 2 },
      draws: { player: 12, ai: 12 },
    },
  };
  return { screen: 'gameover', game, ui: baseUi('gameover') };
}

function buildDefeat() {
  // 第 9 轮终局：Dawn 0 / Dusk 6
  const playerLanes = [
    [boardCard('pyre-captain', 'player', 'l-p-w1', 0, 5, 0, 3)],
    [
      boardCard('bramble-scout', 'player', 'l-p-h1', 1, 2, 0, 2),
      boardCard('thornweaver', 'player', 'l-p-h2', 1, 4, 1, 5),
    ],
    [
      boardCard('cinder-squire', 'player', 'l-p-e1', 2, 2, 0, 4),
      boardCard('storm-herald', 'player', 'l-p-e2', 2, 4, 0, 7),
    ],
  ];
  const aiLanes = [
    [
      boardCard('cinder-squire', 'ai', 'l-a-w1', 0, 2, 0, 1),
      boardCard('sunlit-herald', 'ai', 'l-a-w2', 0, 4, 1, 5),
    ],
    [
      boardCard('grove-keeper', 'ai', 'l-a-h1', 1, 4, 0, 3),
      boardCard('tidecaller', 'ai', 'l-a-h2', 1, 3, 0, 6),
    ],
    [
      boardCard('gale-dancer', 'ai', 'l-a-e1', 2, 2, 0, 2),
      boardCard('storm-herald', 'ai', 'l-a-e2', 2, 4, 0, 8),
    ],
  ];
  const playerUsed = new Set([
    'pyre-captain',
    'bramble-scout',
    'thornweaver',
    'cinder-squire',
    'storm-herald',
    'sunlit-herald',
    'crown-of-cinders',
    'mist-acolyte',
    'wave-warden',
    'elder-oakheart',
    'eye-of-the-tempest',
  ]);
  const playerHand = [
    handCard('sunlit-herald', 'player', 'l-p-c1'),
    handCard('crown-of-cinders', 'player', 'l-p-c2'),
    handCard('mist-acolyte', 'player', 'l-p-c3'),
    handCard('wave-warden', 'player', 'l-p-c4'),
    handCard('elder-oakheart', 'player', 'l-p-c5'),
    handCard('eye-of-the-tempest', 'player', 'l-p-c6'),
  ];
  const playerDeck = fillerDeck('player', playerUsed, 5, 'l-p-d');

  const aiUsed = new Set([
    'cinder-squire',
    'sunlit-herald',
    'grove-keeper',
    'tidecaller',
    'gale-dancer',
    'storm-herald',
    'wave-warden',
    'bramble-scout',
    'thornweaver',
    'abyssal-choir',
  ]);
  const aiHand = [
    handCard('wave-warden', 'ai', 'l-a-c1'),
    handCard('bramble-scout', 'ai', 'l-a-c2'),
    handCard('thornweaver', 'ai', 'l-a-c3'),
    handCard('abyssal-choir', 'ai', 'l-a-c4'),
  ];
  const aiDeck = fillerDeck('ai', aiUsed, 6, 'l-a-d');

  const round = 9;
  const maxFocus = maxFocusForRound(round);
  const game = {
    seed: 7,
    rng: createRng(0x7a11ce),
    round,
    phase: 'gameOver',
    players: {
      player: {
        owner: 'player',
        resolve: 0,
        focus: 3,
        maxFocus,
        hand: playerHand,
        deck: playerDeck,
        lanes: playerLanes,
      },
      ai: {
        owner: 'ai',
        resolve: 6,
        focus: 2,
        maxFocus,
        hand: aiHand,
        deck: aiDeck,
        lanes: aiLanes,
      },
    },
    // 三个圣所都已满员，Dusk 本轮无法再落子
    oath: { items: [], score: 0, cursor: 0, round },
    winner: 'ai',
    gameOver: true,
    endReason: 'resolve',
    lastRoundResult: null,
    stats: {
      cardsPlayed: { player: 5, ai: 6 },
      damageDealt: { player: 12, ai: 18 },
      heals: { player: 3, ai: 4 },
      draws: { player: 12, ai: 12 },
    },
  };
  return { screen: 'gameover', game, ui: baseUi('gameover') };
}

/**
 * 构造截图场景状态。
 * @param {string} name title | table | victory | defeat
 * @param {number} seed
 * @returns {{ screen: string, game: object|null, ui: object }}
 */
export function buildSceneState(name, seed = 7) {
  const normalized = String(name || '').toLowerCase();
  let state;
  if (normalized === 'table') state = buildTable();
  else if (normalized === 'victory') state = buildVictory();
  else if (normalized === 'defeat') state = buildDefeat();
  else state = buildTitle();
  if (state.game) state.game.seed = seed >>> 0;
  return state;
}

/**
 * 让场景在固定步长下推进到漂亮而确定的一帧（不依赖实时时钟）。
 * 所有粒子来自 seeded RNG，因此同一 (scene, seed) 画面逐像素一致。
 */
export function stageScene(state, animator, seed = 7) {
  animator.reset();
  const rng = createRng((seed >>> 0) ^ 0x9e3779b9);
  // 把场景 RNG 注入动画器，保证场景模式完全确定
  animator.rng = rng;
  animator.ambientMode = state.screen === 'title' || state.screen === 'playing' ? state.screen : null;
  const emberCount = state.screen === 'title' ? 54 : state.screen === 'playing' ? 38 : 22;
  animator.spawnEmbers(emberCount);

  const step = (frames, dt = 1000 / 60) => {
    for (let i = 0; i < frames; i += 1) animator.update(dt);
  };

  if (state.screen === 'gameover' && state.game && state.game.winner === 'player') {
    animator.celebrateVictory();
    step(58);
    // 在定格前再补一次近景金辉，让光爆停在明亮的瞬间
    animator.burst({
      x: 640,
      y: 236,
      count: 46,
      colors: ['#ffe9b0', '#f3d98b', '#fff6dc'],
      speed: 250,
      gravity: 40,
      life: 900,
      size: 3,
      shape: 'spark',
    });
    step(6);
  } else if (state.screen === 'gameover') {
    animator.mournDefeat();
    step(62);
  } else {
    step(42);
  }
  animator.ambientMode = null;
}

export const SCENES = ['title', 'table', 'victory', 'defeat'];
export { RESOLVE_START, ROUND_LIMIT };
