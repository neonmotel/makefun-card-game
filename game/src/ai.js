// Dusk 的 Oath 规划：只看自己手牌/Focus/棋盘与玩家当前棋盘，暴力枚举合法落位方案取最优，同分用 seeded RNG 稳定挑选。
import { LANE_COUNT, LANE_CAP, HAND_LIMIT, RESOLVE_START, otherOwner } from './config.js';
import { laneTotal } from './rules.js';

export const AI_WEIGHTS = {
	win: 100,
	loss: -100,
	margin: 0.8,
	marginClamp: 6,
	tide: 15,
	gale: 8,
	cardCost: 0.5,
	maxPlays: 3,
};

const EPS = 1e-9;

function clamp(value, lo, hi) {
	return Math.max(lo, Math.min(hi, value));
}

function laneValue(ownerTotal, rivalTotal) {
	const diff = ownerTotal - rivalTotal;
	const outcome = diff > 0 ? AI_WEIGHTS.win : diff < 0 ? AI_WEIGHTS.loss : 0;
	return outcome + clamp(diff, -AI_WEIGHTS.marginClamp, AI_WEIGHTS.marginClamp) * AI_WEIGHTS.margin;
}

function enrichItem(hand, step) {
	const card = hand[step.handIndex];
	return { handIndex: step.handIndex, uid: card.uid, cardId: card.cardId, suit: card.suit, name: card.name, cost: card.cost, lane: step.lane };
}

export function planOath(state, options = {}) {
	const owner = options.owner ?? 'ai';
	const rng = options.rng ?? state.rng ?? (() => 0.5);
	const me = state.players[owner];
	const rival = state.players[otherOwner(owner)];
	const hand = me.hand;
	const focus = me.focus;
	if (hand.length === 0 || focus <= 0) return { items: [], score: 0, considered: 0 };

	const freeSlots = [];
	for (let lane = 0; lane < LANE_COUNT; lane += 1) freeSlots.push(Math.max(0, LANE_CAP - me.lanes[lane].length));
	if (freeSlots.every((n) => n <= 0)) return { items: [], score: 0, considered: 0 };

	let baseline = 0;
	for (let lane = 0; lane < LANE_COUNT; lane += 1) {
		baseline += laneValue(laneTotal(me.lanes[lane]).total, laneTotal(rival.lanes[lane]).total);
	}

	let bestScore = 0;
	let bestPlans = [];
	let considered = 0;
	const plan = [];
	const laneCounts = new Array(LANE_COUNT).fill(0);

	function scorePlan() {
		const myLanes = me.lanes.map((cards) => cards.map((c) => ({ suit: c.suit, power: c.power })));
		const rivalLanes = rival.lanes.map((cards) => cards.map((c) => ({ suit: c.suit, power: c.power })));
		let thorns = 0;
		for (const cards of myLanes) for (const c of cards) if (c.suit === 'thorn') thorns += 1;
		let resolve = me.resolve;
		let healed = 0;
		let galeDraws = 0;
		let handSize = hand.length;
		let deckLeft = me.deck.length;
		for (let i = 0; i < plan.length; i += 1) {
			const step = plan[i];
			const card = hand[step.handIndex];
			handSize -= 1;
			let bonus = 0;
			if (card.suit === 'ember') bonus = rivalLanes[step.lane].length;
			else if (card.suit === 'thorn') {
				bonus = thorns;
				thorns += 1;
			}
			myLanes[step.lane].push({ suit: card.suit, power: card.basePower + bonus });
			if (card.suit === 'tide') {
				if (resolve < RESOLVE_START) {
					resolve += 1;
					healed += 1;
				}
			} else if (card.suit === 'gale') {
				if (handSize < HAND_LIMIT && deckLeft > 0) {
					galeDraws += 1;
					handSize += 1;
					deckLeft -= 1;
				}
			}
		}
		let after = 0;
		for (let lane = 0; lane < LANE_COUNT; lane += 1) after += laneValue(laneTotal(myLanes[lane]).total, laneTotal(rivalLanes[lane]).total);
		return after - baseline + healed * AI_WEIGHTS.tide + galeDraws * AI_WEIGHTS.gale - plan.length * AI_WEIGHTS.cardCost;
	}

	function considerPlan() {
		considered += 1;
		if (plan.length === 0) return;
		const score = scorePlan();
		if (score > bestScore + EPS) {
			bestScore = score;
			bestPlans = [plan.map((s) => ({ handIndex: s.handIndex, lane: s.lane }))];
		} else if (Math.abs(score - bestScore) <= EPS) {
			bestPlans.push(plan.map((s) => ({ handIndex: s.handIndex, lane: s.lane })));
		}
	}

	function search(index, spent) {
		if (index === hand.length) {
			considerPlan();
			return;
		}
		search(index + 1, spent);
		if (plan.length >= AI_WEIGHTS.maxPlays) return;
		const card = hand[index];
		if (spent + card.cost > focus) return;
		for (let lane = 0; lane < LANE_COUNT; lane += 1) {
			if (laneCounts[lane] >= freeSlots[lane]) continue;
			laneCounts[lane] += 1;
			plan.push({ handIndex: index, lane });
			search(index + 1, spent + card.cost);
			plan.pop();
			laneCounts[lane] -= 1;
		}
	}

	search(0, 0);
	if (bestPlans.length === 0 || bestScore <= EPS) return { items: [], score: 0, considered };
	const pickIndex = Math.min(bestPlans.length - 1, Math.floor(rng() * bestPlans.length));
	return { items: bestPlans[pickIndex].map((step) => enrichItem(hand, step)), score: Math.round(bestScore * 100) / 100, considered };
}
