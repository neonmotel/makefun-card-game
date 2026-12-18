// 纯规则层：随机数、洗牌、卡牌实例、落位力量、圣所总计、共鸣、结算与胜负判定。
// 不触碰 DOM，Node 可直接导入做烟雾测试。
import {
  CARD_CATALOG,
  RESOLVE_START,
  DAMAGE_PER_LANE,
  LANE_COUNT,
  LANE_CAP,
  RESONANCE_BONUS,
  ROUND_LIMIT,
  otherOwner,
} from './config.js';

/** mulberry32：32 位种子、周期 2^32 的确定性 RNG，返回 [0,1) 浮点数函数。 */
export function createRng(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates 洗牌，不改原数组，随机源为注入的 seeded rng。 */
export function shuffle(items, rng) {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 用目录条目生成一张手牌/牌库卡实例（尚未落位，没有最终力量）。 */
export function makeCardInstance(def, owner, uid) {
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

/** 每位玩家一副 16 张牌（每张目录卡各一张），洗牌后作为牌库（末尾为牌顶）。 */
export function createDeck(owner, rng) {
  const cards = CARD_CATALOG.map((def, i) => makeCardInstance(def, owner, `${owner === 'player' ? 'd' : 'k'}${i}`));
  return shuffle(cards, rng);
}

/** 统计某一方棋盘上全部 Thorn 卡数量。 */
export function countThorns(lanes) {
  let total = 0;
  for (const lane of lanes) {
    for (const card of lane) if (card.suit === 'thorn') total += 1;
  }
  return total;
}

/**
 * 计算一张牌在指定圣所落位时的最终力量与加成。
 * 必须在卡牌进入棋盘之前调用。
 */
export function computePlayedPower(state, owner, card, lane) {
  let bonus = 0;
  if (card.suit === 'ember') {
    bonus = state.players[otherOwner(owner)].lanes[lane].length;
  } else if (card.suit === 'thorn') {
    bonus = countThorns(state.players[owner].lanes);
  }
  return { power: card.basePower + bonus, bonus };
}

/**
 * 单个圣所中某一方的总力量：卡牌 power 之和 + 共鸣（恰好 2 张同花色 +2）。
 * 纯函数，接收该方在该圣所的卡牌数组。
 */
export function laneTotal(cards) {
  let cardPower = 0;
  for (const card of cards) cardPower += card.power;
  const resonance = cards.length === LANE_CAP && cards[0].suit === cards[1].suit;
  return {
    total: cardPower + (resonance ? RESONANCE_BONUS : 0),
    cardPower,
    resonance,
    resonanceBonus: resonance ? RESONANCE_BONUS : 0,
  };
}

/** 整副棋盘的总力量（三个圣所总计含共鸣），用于平局判定。 */
export function boardPower(state, owner) {
  let total = 0;
  for (let lane = 0; lane < LANE_COUNT; lane += 1) {
    total += laneTotal(state.players[owner].lanes[lane]).total;
  }
  return total;
}

/** 三个圣所的当前对比结果，不修改状态。 */
export function getLaneOutcomes(state) {
  const outcomes = [];
  for (let lane = 0; lane < LANE_COUNT; lane += 1) {
    const playerInfo = laneTotal(state.players.player.lanes[lane]);
    const aiInfo = laneTotal(state.players.ai.lanes[lane]);
    const outcome = playerInfo.total > aiInfo.total ? 'player' : playerInfo.total < aiInfo.total ? 'ai' : 'tie';
    outcomes.push({
      lane,
      playerTotal: playerInfo.total,
      aiTotal: aiInfo.total,
      playerCardPower: playerInfo.cardPower,
      aiCardPower: aiInfo.cardPower,
      playerResonance: playerInfo.resonance,
      aiResonance: aiInfo.resonance,
      outcome,
      damageTo: outcome === 'player' ? 'ai' : outcome === 'ai' ? 'player' : null,
    });
  }
  return outcomes;
}

/** 把某个圣所的对比结果落实为 2 点伤害并记入统计。平局无效果。 */
export function applyLaneOutcome(state, outcome) {
  if (outcome.outcome === 'tie') return 0;
  const victim = outcome.outcome === 'player' ? 'ai' : 'player';
  const attacker = otherOwner(victim);
  const target = state.players[victim];
  const before = target.resolve;
  target.resolve = Math.max(0, before - DAMAGE_PER_LANE);
  state.stats.damageDealt[attacker] += before - target.resolve;
  return before - target.resolve;
}

/**
 * 胜负判定（不重复扣血）：
 * 1. 任一方 Resolve ≤ 0：单独归零则对方胜；同时归零比棋盘总力量，仍平则 Dawn 胜。
 * 2. 双方都存活且已打完第 12 轮：比 Resolve，平则比棋盘总力量，仍平则 Dawn 胜。
 * 返回 { gameOver, winner, endReason }，并写入 state。
 */
export function judgeMatch(state) {
  const playerResolve = state.players.player.resolve;
  const aiResolve = state.players.ai.resolve;
  let winner = null;
  let endReason = null;

  if (playerResolve <= 0 || aiResolve <= 0) {
    if (playerResolve <= 0 && aiResolve <= 0) {
      const p = boardPower(state, 'player');
      const a = boardPower(state, 'ai');
      winner = p >= a ? 'player' : 'ai';
      endReason = p === a ? 'double-ko-tie' : 'double-ko-power';
    } else if (aiResolve <= 0) {
      winner = 'player';
      endReason = 'resolve';
    } else {
      winner = 'ai';
      endReason = 'resolve';
    }
  } else if (state.round >= ROUND_LIMIT) {
    if (playerResolve !== aiResolve) {
      winner = playerResolve > aiResolve ? 'player' : 'ai';
      endReason = 'round-limit-resolve';
    } else {
      const p = boardPower(state, 'player');
      const a = boardPower(state, 'ai');
      winner = p >= a ? 'player' : 'ai';
      endReason = p === a ? 'round-limit-tie' : 'round-limit-power';
    }
  }

  const gameOver = winner !== null;
  if (gameOver) {
    state.winner = winner;
    state.gameOver = true;
    state.endReason = endReason;
  }
  return { gameOver, winner, endReason };
}

/** 一次结算三个圣所并判定胜负，供无动画的逻辑流程（测试/快速结算）使用。 */
export function resolveSanctums(state) {
  const lanes = getLaneOutcomes(state);
  for (const outcome of lanes) applyLaneOutcome(state, outcome);
  const judged = judgeMatch(state);
  return {
    round: state.round,
    lanes,
    ...judged,
    resolve: { player: state.players.player.resolve, ai: state.players.ai.resolve },
  };
}

/** 手牌能否打入指定圣所：返回 { ok, error }，不修改状态。 */
export function checkPlay(state, owner, handIndex, lane) {
  const player = state.players[owner];
  const wantedPhase = owner === 'player' ? 'playerTurn' : 'duskTurn';
  if (state.gameOver) return { ok: false, error: 'The duel is over' };
  if (state.phase !== wantedPhase) return { ok: false, error: 'Not your turn' };
  if (!Number.isInteger(lane) || lane < 0 || lane >= LANE_COUNT) return { ok: false, error: 'Invalid sanctum' };
  if (!Number.isInteger(handIndex) || handIndex < 0 || handIndex >= player.hand.length) {
    return { ok: false, error: 'No such card' };
  }
  const card = player.hand[handIndex];
  if (player.focus < card.cost) return { ok: false, error: 'Not enough Focus' };
  if (player.lanes[lane].length >= LANE_CAP) return { ok: false, error: 'Sanctum is full' };
  return { ok: true, error: null, card };
}


/** 一张手牌当前可落入哪些圣所（供界面置灰/高亮）。 */
export function playableLanes(state, owner, handIndex) {
  const lanes = [];
  for (let lane = 0; lane < LANE_COUNT; lane += 1) {
    lanes.push(checkPlay(state, owner, handIndex, lane).ok);
  }
  return lanes;
}

