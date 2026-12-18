// 启动与总控：固定逻辑帧循环、屏幕状态机（title / playing / gameover + help 覆盖层）、
// timeline 驱动 Dusk 回合与逐圣所结算，并接线 input / state / render / animation / audio。
// ?scene=title|table|victory|defeat&seed=N 进入确定性截图模式。
import {
  SUITS,
  LANE_COUNT,
  RESOLVE_START,
  DAMAGE_PER_LANE,
} from './config.js';
import {
  createGame,
  createUiState,
  startRound,
  playCard,
  finishPlayerTurn,
  executeDuskOathNext,
  beginResolution,
  applyLaneResult,
  concludeRound,
  summarizeState,
} from './state.js';
import { createRng } from './rules.js';
import { createRenderer } from './render.js';
import { createInput, raisedFlags } from './input.js';
import { createAudio } from './audio.js';
import { createAnimator } from './animation.js';
import { buildSceneState, stageScene } from './shots.js';
import {
  layout,
  handLayout,
  slotRect,
  duskHandLayout,
  deckRect,
  panelRect,
  RECTS,
} from './layout.js';

const VERSION = '1.0.0';

const params = new URLSearchParams(window.location.search);
const sceneParam = params.get('scene');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const hasSeedParam = Number.isInteger(seedParam);
const baseSeed = hasSeedParam ? seedParam >>> 0 : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const renderer = createRenderer(canvas);

// 场景模式：不接输入、不跑实时循环，固定步长推进后画两帧并置 __shotReady
if (sceneParam) {
  const sceneSeed = hasSeedParam ? baseSeed : 7;
  const scene = buildSceneState(sceneParam, sceneSeed);
  const animator = createAnimator({ rng: createRng((sceneSeed ^ 0x9e3779b9) >>> 0) });
  stageScene(scene, animator, sceneSeed);
  const ui = scene.ui;
  const game = scene.game;
  window.__EMBERCROWN__ = {
    getState: () => ({
      screen: ui.screen,
      helpOpen: ui.helpOpen,
      muted: ui.muted,
      selectedHand: ui.selectedHand,
      targetLane: ui.targetLane,
      hoverLane: ui.hoverLane,
      hoverHand: ui.hoverHand,
      dragging: Boolean(ui.dragging),
      toast: ui.toast ? ui.toast.text : null,
      timelinePending: animator.pendingTimeline(),
      ...(game ? summarizeState(game) : { round: 0, phase: 'title', gameOver: false, winner: null }),
    }),
    layout,
    version: VERSION,
  };
  let painted = 0;
  const paint = () => {
    renderer.render({ ui, game, anim: animator });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  };
  requestAnimationFrame(paint);
} else {
  bootInteractive();
}

function bootInteractive() {
  const audio = createAudio();
  const animator = createAnimator({ rng: createRng((baseSeed ^ 0xc0ffee) >>> 0) });
  let game = null;
  let ui = createUiState();
  let seedsUsed = 0;
  let inputLockUntil = 0;

  // ------------------------------------------------------------ 工具

  function showToast(message) {
    ui.toast = { text: message, until: animator.time + 1500 };
  }

  function updateStatus() {
    if (!statusEl) return;
    if (ui.screen === 'title') {
      statusEl.textContent = 'Embercrown, Duel of the Four Courts. Press Enter or click Enter the Duel to begin.';
      return;
    }
    if (!game) return;
    if (ui.screen === 'gameover') {
      statusEl.textContent = `${game.winner === 'player' ? 'Victory' : 'Defeat'}. Dawn ${game.players.player.resolve}, Dusk ${game.players.ai.resolve}, round ${game.round}. Press R to duel again or T for the title.`;
      return;
    }
    const phaseText =
      game.phase === 'playerTurn'
        ? 'Your turn.'
        : game.phase === 'duskTurn'
          ? 'Dusk is answering its Oath.'
          : 'Resolving the Sanctums.';
    statusEl.textContent = `Round ${game.round} of 12. Dawn Resolve ${game.players.player.resolve}, Dusk Resolve ${game.players.ai.resolve}. Focus ${game.players.player.focus} of ${game.players.player.maxFocus}. ${phaseText}`;
  }

  function canPlayerAct() {
    return (
      ui.screen === 'playing' &&
      Boolean(game) &&
      !game.gameOver &&
      game.phase === 'playerTurn' &&
      !ui.helpOpen &&
      animator.time >= inputLockUntil
    );
  }

  function resolveAnchor(owner) {
    return owner === 'player' ? { x: 125, y: 598 } : { x: 136, y: 116 };
  }

  // ------------------------------------------------------------ 出牌与事件表现

  function presentDraw(ev, delay = 0) {
    const owner = ev.owner;
    const card = ev.card;
    const deck = deckRect(owner);
    const from = { x: deck.x + deck.w / 2 - 30, y: deck.y + deck.h / 2 - 42, w: 60, h: 84, rot: 0 };
    if (owner === 'player') {
      const hand = game.players.player.hand;
      const slots = handLayout(hand.length, []);
      const slot = slots[Math.max(0, Math.min(hand.length - 1, ev.handIndex))];
      const to = slot ? { x: slot.x, y: slot.y, w: slot.w, h: slot.h, rot: slot.rot } : { x: 571, y: 528, w: 138, h: 190, rot: 0 };
      ui.hiddenCards.add(card.uid);
      animator.flyCard({
        card,
        kind: 'flip',
        owner,
        from,
        to,
        delay,
        duration: 460,
        arc: 58,
        swirl: -0.05,
        onDone: () => ui.hiddenCards.delete(card.uid),
      });
    } else {
      const fan = duskHandLayout(game.players.ai.hand.length);
      const t = fan[Math.max(0, Math.min(fan.length - 1, ev.handIndex))] ?? { x: 608, y: 30, w: 64, h: 88, rot: 0 };
      ui.hiddenCards.add(card.uid);
      animator.flyCard({
        card: null,
        kind: 'back',
        owner,
        from,
        to: { x: t.x, y: t.y, w: t.w, h: t.h, rot: t.rot },
        delay,
        duration: 420,
        arc: 40,
        swirl: 0.04,
        onDone: () => ui.hiddenCards.delete(card.uid),
      });
    }
    animator.schedule(delay + 40, () => audio.play('draw'));
  }

  function presentStartEvents(events, delayBase = 0) {
    let order = 0;
    for (const ev of events) {
      if (ev.type === 'draw') {
        presentDraw(ev, delayBase + order * 230);
        order += 1;
      } else if (ev.type === 'drawSkipped') {
        if (ev.owner === 'player') {
          showToast(ev.reason === 'hand-full' ? 'Hand is full — draw skipped' : 'Deck is empty — no draw');
        }
      }
    }
  }

  /** 把 play / heal / draw 事件翻译成飞牌、飘字、粒子与音效。 */
  function presentEvents(events, context = {}) {
    for (const ev of events) {
      if (ev.type === 'play') {
        const card = ev.card;
        const side = ev.owner === 'player' ? 'player' : 'ai';
        const target = slotRect(ev.lane, side, ev.slot);
        const to = { x: target.x, y: target.y, w: target.w, h: target.h, rot: 0 };
        const isPlayer = ev.owner === 'player';
        let from;
        if (isPlayer && context.from) {
          from = context.from;
        } else if (isPlayer) {
          from = { x: 571, y: 528, w: 138, h: 190, rot: 0 };
        } else {
          const fan = duskHandLayout(game.players.ai.hand.length + 1);
          const t = fan[Math.max(0, Math.min(fan.length - 1, ev.handIndex ?? 0))] ?? { x: 608, y: 30, w: 64, h: 88, rot: 0 };
          from = { x: t.x, y: t.y, w: t.w, h: t.h, rot: t.rot };
        }
        const duration = isPlayer ? 300 : 460;
        ui.hiddenCards.add(card.uid);
        animator.flyCard({
          card,
          kind: isPlayer ? 'front' : 'flip',
          owner: ev.owner,
          from,
          to,
          duration,
          arc: isPlayer ? 46 : 70,
          swirl: isPlayer ? 0.05 : -0.06,
          onDone: () => {
            ui.hiddenCards.delete(card.uid);
            animator.burst({
              x: target.x + target.w / 2,
              y: target.y + target.h / 2,
              count: 9,
              colors: [SUITS[card.suit].color, '#f6e8c6'],
              speed: 110,
              gravity: 150,
              life: 420,
              size: 2.2,
            });
          },
        });
        if (ev.bonus > 0) {
          animator.floatText({
            x: target.x + target.w / 2,
            y: target.y + 34,
            text: `+${ev.bonus}`,
            color: '#ffe7a8',
            size: 22,
            delay: duration + 60,
            duration: 820,
            rise: 24,
          });
        }
        animator.schedule(isPlayer ? 40 : 90, () => audio.play(isPlayer ? 'play' : 'duskPlay'));
      } else if (ev.type === 'heal') {
        if (ev.amount > 0) {
          const anchor = resolveAnchor(ev.owner);
          animator.floatText({
            x: anchor.x,
            y: anchor.y,
            text: `+${ev.amount}`,
            color: '#9df2ac',
            size: 30,
            delay: 140,
            duration: 950,
            rise: 44,
          });
          animator.burst({
            x: anchor.x,
            y: anchor.y,
            count: 14,
            colors: ['#9df2ac', '#d9ffe1', '#6fd98a'],
            speed: 120,
            gravity: -40,
            life: 800,
            size: 2.4,
          });
          audio.play('heal');
        }
      } else if (ev.type === 'draw') {
        presentDraw(ev, 170);
      } else if (ev.type === 'drawSkipped') {
        if (ev.owner === 'player') {
          showToast(ev.reason === 'hand-full' ? 'Hand is full — draw skipped' : 'Deck is empty — no draw');
        }
      }
    }
  }

  function attemptPlay(lane, handIndex) {
    if (!canPlayerAct()) return;
    const hand = game.players.player.hand;
    if (handIndex < 0 || handIndex >= hand.length) return;
    const slots = handLayout(hand.length, raisedFlags(ui, hand.length));
    const t = slots[handIndex];
    const from = { x: t.x, y: t.y, w: t.w, h: t.h, rot: t.rot };
    const result = playCard(game, 'player', handIndex, lane);
    if (!result.ok) {
      showToast(result.error || 'Cannot play that card');
      audio.play('error');
      return;
    }
    ui.selectedHand = -1;
    ui.hoverHand = -1;
    ui.dragging = null;
    presentEvents(result.events, { from });
    updateStatus();
  }

  // ------------------------------------------------------------ 回合流程

  function applyLaneVisuals(outcome) {
    const lane = outcome.lane;
    const rect = panelRect(lane);
    const cx = rect.x + rect.w / 2;
    animator.lanePulse(lane, outcome.outcome, 780);
    if (outcome.outcome === 'tie') {
      animator.floatText({ x: cx, y: rect.y + 210, text: 'TIE', color: '#ece4d2', size: 26, duration: 820, rise: 26 });
      audio.play('click');
      return;
    }
    const winner = outcome.outcome;
    const victim = winner === 'player' ? 'ai' : 'player';
    const colors = winner === 'player' ? ['#ffe9b0', '#f3d98b', '#ffb86b'] : ['#d9c8ff', '#a98cff', '#7a5be0'];
    animator.burst({
      x: cx,
      y: rect.y + 250,
      count: 28,
      colors,
      speed: 230,
      gravity: 180,
      life: 820,
      size: 3,
      shape: 'spark',
    });
    animator.hitResolve(victim);
    animator.triggerShake(7, 320);
    audio.play('damage');
    const anchor = resolveAnchor(victim);
    animator.floatText({
      x: anchor.x,
      y: anchor.y,
      text: `-${DAMAGE_PER_LANE}`,
      color: '#ff7d72',
      size: 44,
      duration: 1000,
      rise: 52,
      weight: 800,
    });
    // 该圣所若有共鸣，额外闪光提示
    if (outcome.playerResonance || outcome.aiResonance) {
      animator.schedule(140, () => audio.play('resonance'));
    }
  }

  function finishGame(judged) {
    animator.schedule(640, () => {
      ui.screen = 'gameover';
      ui.selectedHand = -1;
      ui.dragging = null;
      ui.hoverHand = -1;
      ui.hoverLane = -1;
      ui.hoverButton = null;
      if (game.winner === 'player') {
        animator.celebrateVictory();
        audio.play('win');
      } else {
        animator.mournDefeat();
        audio.play('lose');
      }
      updateStatus();
    });
  }

  function beginNextRound() {
    if (!game || game.gameOver) return;
    const events = startRound(game);
    ui.selectedHand = -1;
    ui.hoverHand = -1;
    ui.dragging = null;
    presentStartEvents(events, 60);
    inputLockUntil = animator.time + 520;
    audio.play('turn');
    updateStatus();
  }

  function runDuskSequence() {
    const items = game.oath.items.slice();
    const itemStep = 640;
    let t = 280;
    items.forEach(() => {
      animator.schedule(t, () => {
        const step = executeDuskOathNext(game);
        if (step.item) presentEvents(step.events, {});
        updateStatus();
      });
      t += itemStep;
    });
    t += 200;
    const laneStep = 840;
    animator.schedule(t, () => {
      const outcomes = beginResolution(game);
      updateStatus();
      audio.play('turn');
      outcomes.forEach((outcome, idx) => {
        animator.schedule(idx * laneStep, () => {
          applyLaneVisuals(outcome);
          applyLaneResult(game, outcome);
          updateStatus();
        });
      });
      animator.schedule(outcomes.length * laneStep + 280, () => {
        const judged = concludeRound(game);
        if (judged.gameOver) {
          finishGame(judged);
        } else {
          animator.schedule(380, () => beginNextRound());
        }
      });
    });
  }

  function attemptEndTurn() {
    if (!canPlayerAct()) return;
    if (animator.pendingTimeline()) return;
    const res = finishPlayerTurn(game);
    if (!res.ok) return;
    ui.selectedHand = -1;
    ui.hoverHand = -1;
    ui.hoverLane = -1;
    ui.dragging = null;
    audio.play('turn');
    updateStatus();
    runDuskSequence();
  }

  // ------------------------------------------------------------ 开局 / 重开 / 返回标题

  function playOpeningDeal() {
    const hand = game.players.player.hand;
    const slots = handLayout(hand.length, []);
    const deckP = deckRect('player');
    hand.forEach((card, i) => {
      const t = slots[i];
      ui.hiddenCards.add(card.uid);
      animator.flyCard({
        card,
        kind: 'flip',
        owner: 'player',
        from: { x: deckP.x, y: deckP.y, w: deckP.w, h: deckP.h, rot: 0 },
        to: { x: t.x, y: t.y, w: t.w, h: t.h, rot: t.rot },
        delay: 160 + i * 95,
        duration: 460,
        arc: 56,
        swirl: -0.05,
        onDone: () => ui.hiddenCards.delete(card.uid),
      });
    });
    const aiN = game.players.ai.hand.length;
    const fan = duskHandLayout(aiN);
    const deckA = deckRect('ai');
    game.players.ai.hand.forEach((card, i) => {
      const t = fan[i];
      if (!t) return;
      ui.hiddenCards.add(card.uid);
      animator.flyCard({
        card: null,
        kind: 'back',
        owner: 'ai',
        from: { x: deckA.x, y: deckA.y, w: deckA.w, h: deckA.h, rot: 0 },
        to: { x: t.x, y: t.y, w: t.w, h: t.h, rot: t.rot },
        delay: 420 + i * 85,
        duration: 380,
        arc: 44,
        onDone: () => ui.hiddenCards.delete(card.uid),
      });
    });
    for (let k = 0; k < 5; k += 1) animator.schedule(170 + k * 95, () => audio.play('deal'));
    animator.schedule(430, () => audio.play('turn'));
  }

  function startNewGame() {
    const seed = (baseSeed + seedsUsed * 104729) >>> 0;
    seedsUsed += 1;
    animator.reset();
    animator.rng = createRng((seed ^ 0xc0ffee) >>> 0);
    animator.ambientMode = 'playing';
    game = createGame(seed);
    ui = createUiState();
    ui.screen = 'playing';
    ui.muted = audio.isMuted();
    startRound(game);
    playOpeningDeal();
    inputLockUntil = animator.time + 1150;
    audio.play('click');
    updateStatus();
  }

  function goTitle() {
    animator.reset();
    animator.rng = createRng((baseSeed ^ 0x51de) >>> 0);
    animator.ambientMode = 'title';
    game = null;
    ui = createUiState();
    ui.screen = 'title';
    ui.muted = audio.isMuted();
    audio.play('click');
    updateStatus();
  }

  // ------------------------------------------------------------ 输入回调

  function selectCard(index) {
    if (!canPlayerAct()) return;
    const hand = game.players.player.hand;
    if (index < 0 || index >= hand.length) return;
    ui.selectedHand = index;
    audio.play('select');
  }

  function onAction(type, payload = {}) {
    switch (type) {
      case 'toggleMute': {
        audio.toggleMute();
        ui.muted = audio.isMuted();
        audio.play('click');
        break;
      }
      case 'toggleHelp': {
        ui.helpOpen = !ui.helpOpen;
        ui.hoverHand = -1;
        ui.hoverLane = -1;
        ui.hoverButton = null;
        if (ui.dragging) ui.dragging = null;
        audio.play('click');
        break;
      }
      case 'start': {
        if (ui.screen === 'title' && !ui.helpOpen) startNewGame();
        break;
      }
      case 'playAgain': {
        if ((ui.screen === 'gameover' || ui.screen === 'playing') && !ui.helpOpen) startNewGame();
        break;
      }
      case 'title': {
        if ((ui.screen === 'gameover' || ui.screen === 'playing') && !ui.helpOpen) goTitle();
        break;
      }
      case 'endTurn': {
        attemptEndTurn();
        break;
      }
      case 'selectCard': {
        selectCard(payload.index);
        break;
      }
      case 'deselect': {
        if (ui.selectedHand >= 0) {
          ui.selectedHand = -1;
          audio.play('deselect');
        }
        break;
      }
      case 'moveLane': {
        if (canPlayerAct()) {
          ui.targetLane = (ui.targetLane + (payload.dir ?? 1) + LANE_COUNT) % LANE_COUNT;
          audio.play('click');
        }
        break;
      }
      case 'hotLane': {
        if (canPlayerAct()) {
          ui.targetLane = payload.lane;
          if (ui.selectedHand >= 0) attemptPlay(payload.lane, ui.selectedHand);
          else audio.play('click');
        }
        break;
      }
      case 'playSelected': {
        if (canPlayerAct() && ui.selectedHand >= 0) attemptPlay(ui.targetLane, ui.selectedHand);
        break;
      }
      case 'playTo': {
        attemptPlay(payload.lane, payload.handIndex);
        break;
      }
      case 'dragStart': {
        audio.play('select');
        break;
      }
      case 'dragCancel': {
        break;
      }
      default:
        break;
    }
  }

  function onGesture() {
    audio.unlock();
  }

  // ------------------------------------------------------------ 每帧同步

  let lastHoverLane = -1;
  function syncUi() {
    ui.muted = audio.isMuted();
    if (ui.screen === 'playing' && game) {
      if (game.phase !== 'playerTurn') {
        if (ui.selectedHand !== -1) ui.selectedHand = -1;
        if (ui.dragging) ui.dragging = null;
      }
      // 只有鼠标刚移到新的圣所时才把目标圣所同步过去，避免键盘 ←→ 被静止的鼠标覆盖
      if (ui.hoverLane >= 0 && ui.hoverLane !== lastHoverLane && game.phase === 'playerTurn') {
        ui.targetLane = ui.hoverLane;
      }
      lastHoverLane = ui.hoverLane;
      if (ui.selectedHand >= game.players.player.hand.length) ui.selectedHand = -1;
    } else {
      lastHoverLane = -1;
    }
    if (ui.screen === 'gameover') {
      ui.hoverHand = -1;
      ui.hoverLane = -1;
    }
  }

  // ------------------------------------------------------------ 启动

  animator.ambientMode = 'title';
  updateStatus();

  const input = createInput(canvas, {
    getUi: () => ui,
    getGame: () => game,
    onAction,
    onGesture,
  });
  void input;

  window.__EMBERCROWN__ = {
    getState: () => ({
      screen: ui.screen,
      helpOpen: ui.helpOpen,
      muted: ui.muted,
      selectedHand: ui.selectedHand,
      targetLane: ui.targetLane,
      hoverLane: ui.hoverLane,
      hoverHand: ui.hoverHand,
      dragging: Boolean(ui.dragging),
      toast: ui.toast ? ui.toast.text : null,
      timelinePending: animator.pendingTimeline(),
      ...(game ? summarizeState(game) : { round: 0, phase: 'title', gameOver: false, winner: null }),
    }),
    layout,
    version: VERSION,
  };

  let lastTime = performance.now();
  function loop(now) {
    const raw = now - lastTime;
    lastTime = now;
    // 限制单帧步长，避免切后台回来时动画瞬移
    const dt = Math.max(0, Math.min(raw, 50));
    animator.update(dt);
    syncUi();
    renderer.render({ ui, game, anim: animator });
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}

export { RESOLVE_START };
