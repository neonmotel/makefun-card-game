// 游戏状态机（纯逻辑，不直接操作 Canvas/DOM）：
// 创建对局、回合开始、抽牌、出牌、Dusk 按 Oath 执行、逐圣所结算与收尾。
import {
  RESOLVE_START,
  LANE_COUNT,
  LANE_CAP,
  HAND_LIMIT,
  INITIAL_HAND,
  ROUND_LIMIT,
  maxFocusForRound,
  otherOwner,
} from './config.js';
import {
  createRng,
  createDeck,
  computePlayedPower,
  getLaneOutcomes,
  applyLaneOutcome,
  judgeMatch,
  checkPlay,
  resolveSanctums,
} from './rules.js';
import { planOath } from './ai.js';

/** 初始的界面交互状态（与游戏逻辑分开存放）。 */
export function createUiState() {
  return {
    screen: 'title',
    helpOpen: false,
    hoverHand: -1,
    hoverLane: -1,
    hoverButton: null,
    selectedHand: -1,
    targetLane: 1,
    dragging: null,
    toast: null,
    hiddenCards: new Set(),
    notice: '',
    muted: false,
  };
}

function makePlayer(owner, rng) {
  return {
    owner,
    resolve: RESOLVE_START,
    focus: 0,
    maxFocus: 0,
    hand: [],
    deck: createDeck(owner, rng),
    lanes: Array.from({ length: LANE_COUNT }, () => []),
  };
}

/** 新建一局：双方各 16 张牌库、抽 5 张起手、Resolve 20。此时尚未进入第 1 轮。 */
export function createGame(seed) {
  const rng = createRng(seed);
  const state = {
    seed: seed >>> 0,
    rng,
    round: 0,
    phase: 'setup',
    players: {
      player: makePlayer('player', rng),
      ai: makePlayer('ai', rng),
    },
    oath: { items: [], score: 0, cursor: 0, round: 0 },
    winner: null,
    gameOver: false,
    endReason: null,
    lastRoundResult: null,
    stats: {
      cardsPlayed: { player: 0, ai: 0 },
      damageDealt: { player: 0, ai: 0 },
      heals: { player: 0, ai: 0 },
      draws: { player: 0, ai: 0 },
    },
  };
  for (const owner of ['player', 'ai']) {
    for (let i = 0; i < INITIAL_HAND; i += 1) drawCard(state, owner, 'opening');
  }
  return state;
}

/**
 * 抽 1 张牌：手牌已满跳过，牌库为空跳过。
 * 返回 { ok, card, handIndex, reason, event }，event 供表现层做飞牌动画。
 */
export function drawCard(state, owner, source = 'round') {
  const player = state.players[owner];
  if (player.hand.length >= HAND_LIMIT) {
    return {
      ok: false,
      card: null,
      reason: 'hand-full',
      event: { type: 'drawSkipped', owner, reason: 'hand-full', source },
    };
  }
  if (player.deck.length === 0) {
    return {
      ok: false,
      card: null,
      reason: 'deck-empty',
      event: { type: 'drawSkipped', owner, reason: 'deck-empty', source },
    };
  }
  const card = player.deck.pop();
  player.hand.push(card);
  state.stats.draws[owner] += 1;
  return {
    ok: true,
    card,
    handIndex: player.hand.length - 1,
    reason: null,
    event: { type: 'draw', owner, card, handIndex: player.hand.length - 1, source },
  };
}

/**
 * 回合开始：轮次 +1、Focus 回满、第 2 轮起双方各抽 1 张、Dusk 立即规划并公开 Oath。
 * 返回事件数组供动画使用。
 */
export function startRound(state) {
  if (state.gameOver) return [];
  state.round += 1;
  const maxFocus = maxFocusForRound(state.round);
  const events = [{ type: 'roundStart', round: state.round, maxFocus }];

  for (const owner of ['player', 'ai']) {
    const player = state.players[owner];
    player.maxFocus = maxFocus;
    player.focus = maxFocus;
  }

  if (state.round >= 2) {
    for (const owner of ['player', 'ai']) {
      events.push(drawCard(state, owner, 'round').event);
    }
  }

  const plan = planOath(state, { owner: 'ai', rng: state.rng });
  state.oath = {
    items: plan.items,
    score: plan.score,
    cursor: 0,
    round: state.round,
  };
  events.push({ type: 'oath', items: state.oath.items });

  state.lastRoundResult = null;
  state.phase = 'playerTurn';
  return events;
}

/**
 * 打出一张手牌到指定圣所。
 * 返回 { ok, error, events, card }；events 依次包含 play 与能力触发（heal / draw / drawSkipped）。
 */
export function playCard(state, owner, handIndex, lane) {
  const check = checkPlay(state, owner, handIndex, lane);
  if (!check.ok) return { ok: false, error: check.error, events: [], card: null };

  const player = state.players[owner];
  const card = player.hand[handIndex];
  const { power, bonus } = computePlayedPower(state, owner, card, lane);

  player.hand.splice(handIndex, 1);
  player.focus -= card.cost;
  const placed = { ...card, power, bonus, lane, playedRound: state.round };
  player.lanes[lane].push(placed);
  state.stats.cardsPlayed[owner] += 1;

  const events = [
    {
      type: 'play',
      owner,
      lane,
      slot: player.lanes[lane].length - 1,
      handIndex,
      card: placed,
      ability: card.suit,
      bonus,
    },
  ];

  if (card.suit === 'tide') {
    const before = player.resolve;
    const after = Math.min(RESOLVE_START, before + 1);
    if (after > before) {
      player.resolve = after;
      state.stats.heals[owner] += 1;
    }
    events.push({
      type: 'heal',
      owner,
      amount: after - before,
      resolve: player.resolve,
      cardUid: placed.uid,
      lane,
    });
  } else if (card.suit === 'gale') {
    const draw = drawCard(state, owner, 'gale');
    events.push(draw.event);
  }

  return { ok: true, error: null, events, card: placed };
}

/** 玩家结束回合：进入 Dusk 阶段，Oath 游标归零。 */
export function finishPlayerTurn(state) {
  if (state.phase !== 'playerTurn') return { ok: false, error: 'Not player turn', events: [] };
  state.phase = 'duskTurn';
  state.oath.cursor = 0;
  return { ok: true, error: null, events: [{ type: 'phase', phase: 'duskTurn' }] };
}

/**
 * 按 Oath 顺序执行下一张牌，返回 { item, events }。
 * item 为 null 表示本轮 Oath 已全部执行完毕（包括空 Oath）。
 */
export function executeDuskOathNext(state) {
  if (state.phase !== 'duskTurn') return { item: null, events: [] };
  const oath = state.oath;
  const ai = state.players.ai;
  while (oath.cursor < oath.items.length) {
    const item = oath.items[oath.cursor];
    oath.cursor += 1;
    const handIndex = ai.hand.findIndex((c) => c.uid === item.uid);
    if (handIndex === -1) continue; // 手牌里没有声明的牌：安全跳过（正常不会发生）
    const result = playCard(state, 'ai', handIndex, item.lane);
    if (!result.ok) continue; // 费用/容量兜底校验
    return { item, events: result.events };
  }
  return { item: null, events: [] };
}

/** 一次性执行完整 Oath（逻辑测试用）。 */
export function executeDuskOath(state) {
  const all = [];
  for (let guard = 0; guard < 8; guard += 1) {
    const step = executeDuskOathNext(state);
    if (!step.item) break;
    all.push(...step.events);
  }
  return all;
}

/** 进入结算阶段并返回三个圣所的对比结果（此时尚未扣血）。 */
export function beginResolution(state) {
  if (state.gameOver) return [];
  state.phase = 'resolve';
  return getLaneOutcomes(state);
}

/** 落实单个圣所的伤害。 */
export function applyLaneResult(state, laneOutcome) {
  return applyLaneOutcome(state, laneOutcome);
}

/** 三个圣所全部结算后判定胜负；未结束则保持 resolve 阶段等待下一轮。 */
export function concludeRound(state) {
  const judged = judgeMatch(state);
  state.phase = judged.gameOver ? 'gameOver' : 'resolve';
  return judged;
}

/** 原子地完成整轮结算（无动画路径：逻辑测试与快速模拟）。 */
export function resolveRound(state) {
  const result = resolveSanctums(state);
  state.phase = result.gameOver ? 'gameOver' : 'resolve';
  state.lastRoundResult = result;
  return result;
}

/** 调试摘要：当前可读局面（不修改状态）。 */
export function summarizeState(state) {
  const player = state.players.player;
  const ai = state.players.ai;
  return {
    round: state.round,
    phase: state.phase,
    gameOver: state.gameOver,
    winner: state.winner,
    endReason: state.endReason,
    resolve: { player: player.resolve, ai: ai.resolve },
    focus: { player: player.focus, ai: ai.focus },
    maxFocus: { player: player.maxFocus, ai: ai.maxFocus },
    hand: {
      player: player.hand.map((c) => ({ uid: c.uid, cardId: c.cardId, name: c.name, suit: c.suit, cost: c.cost, basePower: c.basePower })),
      aiCount: ai.hand.length,
    },
    deckCount: { player: player.deck.length, ai: ai.deck.length },
    lanes: [0, 1, 2].map((lane) => ({
      lane,
      player: player.lanes[lane].map((c) => ({ uid: c.uid, name: c.name, suit: c.suit, power: c.power, bonus: c.bonus })),
      ai: ai.lanes[lane].map((c) => ({ uid: c.uid, name: c.name, suit: c.suit, power: c.power, bonus: c.bonus })),
    })),
    oath: state.oath.items.map((it) => ({ name: it.name, suit: it.suit, cost: it.cost, lane: it.lane, uid: it.uid })),
    stats: {
      cardsPlayed: { ...state.stats.cardsPlayed },
      damageDealt: { ...state.stats.damageDealt },
    },
  };
}

export { LANE_CAP, ROUND_LIMIT, otherOwner };
