// Embercrown 全局配置：花色、卡牌目录、规则常量、逻辑分辨率。
// 本文件不接触 DOM，可在浏览器与 Node 中直接导入。

export const SCREEN_WIDTH = 1280;
export const SCREEN_HEIGHT = 720;

export const RESOLVE_START = 20;
export const DAMAGE_PER_LANE = 2;
export const LANE_COUNT = 3;
export const LANE_NAMES = ['West', 'Heart', 'East'];
export const LANE_TITLES = ['WEST SANCTUM', 'HEART SANCTUM', 'EAST SANCTUM'];
export const LANE_CAP = 2;
export const HAND_LIMIT = 7;
export const INITIAL_HAND = 5;
export const RESONANCE_BONUS = 2;
export const ROUND_LIMIT = 12;

/** 第 1–3 轮 3 点、4–6 轮 4 点、7–9 轮 5 点、10–12 轮 6 点。 */
export function maxFocusForRound(round) {
  return 3 + Math.min(3, Math.floor((round - 1) / 3));
}

// 四花色的视觉与文案元数据。color 用于深色界面，deep 用于羊皮纸卡面，保证对比度。
export const SUITS = {
  ember: {
    id: 'ember',
    name: 'Ember',
    color: '#ff8a4c',
    deep: '#b8440f',
    glow: '#ffb27a',
    shape: 'flame',
    shortAbility: '+1 power per rival card in this Sanctum',
    ruleText: 'Ember — On play: +1 power for each rival card already in this Sanctum.',
    cardText: 'Ember · +1 per rival here',
    hint: '+1 power for each rival here',
  },
  tide: {
    id: 'tide',
    name: 'Tide',
    color: '#4ec9f5',
    deep: '#0b6d8c',
    glow: '#9fe4ff',
    shape: 'drop',
    shortAbility: 'Heal 1 Resolve when played',
    ruleText: 'Tide — On play: heal 1 Resolve (never above 20).',
    cardText: 'Tide · heal 1 Resolve',
    hint: 'heal 1 Resolve',
  },
  thorn: {
    id: 'thorn',
    name: 'Thorn',
    color: '#86d98f',
    deep: '#2c7a3b',
    glow: '#b8f0bd',
    shape: 'leaf',
    shortAbility: '+1 power per other Thorn you hold',
    ruleText: 'Thorn — On play: +1 power for each other Thorn you control on the board.',
    cardText: 'Thorn · +1 per other Thorn',
    hint: '+1 power for each other Thorn on your board',
  },
  gale: {
    id: 'gale',
    name: 'Gale',
    color: '#c3a1ff',
    deep: '#6038b8',
    glow: '#e0ceff',
    shape: 'spiral',
    shortAbility: 'Draw 1 card when played',
    ruleText: 'Gale — On play: draw 1 card (if your hand is under 7 and the deck is not empty).',
    cardText: 'Gale · draw 1 card',
    hint: 'draw 1 card',
  },
};

export const SUIT_ORDER = ['ember', 'tide', 'thorn', 'gale'];

// 16 张卡牌目录：4 花色 × 4 张
export const CARD_CATALOG = [
  { id: 'cinder-squire', suit: 'ember', name: 'Cinder Squire', cost: 1, basePower: 2 },
  { id: 'sunlit-herald', suit: 'ember', name: 'Sunlit Herald', cost: 2, basePower: 3 },
  { id: 'pyre-captain', suit: 'ember', name: 'Pyre Captain', cost: 3, basePower: 5 },
  { id: 'crown-of-cinders', suit: 'ember', name: 'Crown of Cinders', cost: 4, basePower: 7 },
  { id: 'mist-acolyte', suit: 'tide', name: 'Mist Acolyte', cost: 1, basePower: 1 },
  { id: 'tidecaller', suit: 'tide', name: 'Tidecaller', cost: 2, basePower: 3 },
  { id: 'wave-warden', suit: 'tide', name: 'Wave Warden', cost: 3, basePower: 5 },
  { id: 'abyssal-choir', suit: 'tide', name: 'Abyssal Choir', cost: 4, basePower: 6 },
  { id: 'bramble-scout', suit: 'thorn', name: 'Bramble Scout', cost: 1, basePower: 2 },
  { id: 'thornweaver', suit: 'thorn', name: 'Thornweaver', cost: 2, basePower: 3 },
  { id: 'grove-keeper', suit: 'thorn', name: 'Grove Keeper', cost: 3, basePower: 4 },
  { id: 'elder-oakheart', suit: 'thorn', name: 'Elder Oakheart', cost: 4, basePower: 6 },
  { id: 'whisper-sprite', suit: 'gale', name: 'Whisper Sprite', cost: 1, basePower: 1 },
  { id: 'gale-dancer', suit: 'gale', name: 'Gale Dancer', cost: 2, basePower: 2 },
  { id: 'storm-herald', suit: 'gale', name: 'Storm Herald', cost: 3, basePower: 4 },
  { id: 'eye-of-the-tempest', suit: 'gale', name: 'Eye of the Tempest', cost: 4, basePower: 6 },
];

export const CATALOG_BY_ID = Object.fromEntries(CARD_CATALOG.map((c) => [c.id, c]));

export const OWNER_NAMES = {
  player: 'Dawn Court',
  ai: 'Dusk Court',
};

/** 玩家与 AI 的中文调试名（仅日志/测试用，界面一律英文）。 */
export function otherOwner(owner) {
  return owner === 'player' ? 'ai' : 'player';
}
