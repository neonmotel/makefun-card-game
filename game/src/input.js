// 鼠标 / 键盘 / 拖拽输入层：负责命中检测与手势识别，把语义动作回调给 controller。
// 不绘制任何视觉元素；只更新 ui 中的悬停/拖拽字段供渲染器使用。
import {
  buttonAt,
  clientToLogical,
  computeView,
  laneAt,
  handHit,
  handHoverHit,
  hitRect,
  TITLE_RECTS,
  OVERLAY_RECTS,
  HELP_RECTS,
  RECTS,
} from './layout.js';

const DRAG_THRESHOLD = 7;

/** 哪些手牌处于抬起状态（选中、悬停或正在拖拽）。 */
export function raisedFlags(ui, handCount) {
  const flags = new Array(handCount).fill(false);
  if (ui.selectedHand >= 0 && ui.selectedHand < handCount) flags[ui.selectedHand] = true;
  if (ui.hoverHand >= 0 && ui.hoverHand < handCount) flags[ui.hoverHand] = true;
  if (ui.dragging && ui.dragging.handIndex >= 0 && ui.dragging.handIndex < handCount) {
    flags[ui.dragging.handIndex] = true;
  }
  return flags;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{
 *   getUi: () => object,
 *   getGame: () => object | null,
 *   onAction: (type: string, payload?: object) => void,
 *   onGesture?: () => void,
 * }} api
 */
export function createInput(canvas, api) {
  let pointer = null; // { mode:'press'|'drag', handIndex, startX, startY, pointerId }

  function toLogical(event) {
    const rect = canvas.getBoundingClientRect();
    const view = computeView(rect.width, rect.height);
    return clientToLogical(event.clientX, event.clientY, rect, view);
  }

  function isPlayerTurn(game, ui) {
    return Boolean(game) && ui.screen === 'playing' && !game.gameOver && game.phase === 'playerTurn';
  }

  function updateHover(px, py) {
    const ui = api.getUi();
    if (!ui) return;
    const game = api.getGame();

    ui.hoverButton = buttonAt(ui.screen, ui.helpOpen, Boolean(game && game.gameOver), px, py);
    if (ui.helpOpen) {
      ui.hoverHand = -1;
      ui.hoverLane = -1;
      canvas.style.cursor = ui.hoverButton === 'closeHelp' ? 'pointer' : 'default';
      return;
    }

    if (ui.screen === 'playing') {
      ui.hoverLane = laneAt(px, py);
      if (isPlayerTurn(game, ui) && !(pointer && pointer.mode === 'drag')) {
        const n = game.players.player.hand.length;
        const dragIndex = ui.dragging ? ui.dragging.handIndex : -1;
        ui.hoverHand = handHoverHit(n, ui.selectedHand, dragIndex, ui.hoverHand, px, py);
      } else {
        ui.hoverHand = -1;
      }
      const clickable =
        ui.hoverButton !== null ||
        ui.hoverHand >= 0 ||
        (ui.hoverLane >= 0 && ui.selectedHand >= 0);
      canvas.style.cursor = pointer && pointer.mode === 'drag' ? 'grabbing' : clickable ? 'pointer' : 'default';
      return;
    }

    ui.hoverHand = -1;
    ui.hoverLane = -1;
    canvas.style.cursor = ui.hoverButton !== null ? 'pointer' : 'default';
  }

  function clearHover() {
    const ui = api.getUi();
    if (!ui) return;
    if (!(pointer && pointer.mode === 'drag')) {
      ui.hoverHand = -1;
      ui.hoverLane = -1;
    }
    ui.hoverButton = null;
    canvas.style.cursor = 'default';
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (api.onGesture) api.onGesture();
    const p = toLogical(event);
    updateHover(p.x, p.y);
    const ui = api.getUi();
    if (!ui) return;

    if (ui.helpOpen) {
      if (ui.hoverButton === 'closeHelp' || ui.hoverButton === 'helpBackdrop') {
        if (ui.hoverButton === 'helpBackdrop' && hitRect(HELP_RECTS.panel, p.x, p.y)) return;
        api.onAction('toggleHelp');
      }
      return;
    }

    if (ui.screen === 'title') {
      if (ui.hoverButton === 'start') api.onAction('start');
      else if (ui.hoverButton === 'help') api.onAction('toggleHelp');
      else if (ui.hoverButton === 'mute') api.onAction('toggleMute');
      return;
    }

    if (ui.screen === 'gameover') {
      if (ui.hoverButton === 'playAgain') api.onAction('playAgain');
      else if (ui.hoverButton === 'title') api.onAction('title');
      return;
    }

    if (ui.hoverButton === 'endTurn') {
      api.onAction('endTurn');
      return;
    }
    if (ui.hoverButton === 'help') {
      api.onAction('toggleHelp');
      return;
    }
    if (ui.hoverButton === 'mute') {
      api.onAction('toggleMute');
      return;
    }

    const game = api.getGame();
    if (isPlayerTurn(game, ui)) {
      const n = game.players.player.hand.length;
      const raised = raisedFlags(ui, n);
      const hit = handHit(n, raised, p.x, p.y);
      if (hit >= 0) {
        ui.hoverHand = hit;
        pointer = { mode: 'press', handIndex: hit, startX: p.x, startY: p.y, pointerId: event.pointerId };
        api.onAction('selectCard', { index: hit });
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          // 某些环境不支持指针捕获：不影响点击
        }
        return;
      }
    }

    const lane = laneAt(p.x, p.y);
    if (lane >= 0) {
      if (isPlayerTurn(game, ui) && ui.selectedHand >= 0) {
        api.onAction('playTo', { lane, handIndex: ui.selectedHand });
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          // 忽略
        }
      } else {
        ui.targetLane = lane;
      }
      return;
    }

    if (isPlayerTurn(game, ui) && ui.selectedHand >= 0) api.onAction('deselect');
  }

  function onPointerMove(event) {
    const p = toLogical(event);
    const ui = api.getUi();
    if (!ui) return;
    if (pointer && pointer.pointerId === event.pointerId) {
      const dx = p.x - pointer.startX;
      const dy = p.y - pointer.startY;
      if (pointer.mode === 'press' && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        pointer.mode = 'drag';
        ui.dragging = { handIndex: pointer.handIndex, x: p.x, y: p.y };
        api.onAction('dragStart', { index: pointer.handIndex });
      }
      if (pointer.mode === 'drag' && ui.dragging) {
        ui.dragging.x = p.x;
        ui.dragging.y = p.y;
      }
    }
    updateHover(p.x, p.y);
  }

  function endPointer(event, cancelled) {
    if (!pointer || pointer.pointerId !== event.pointerId) return;
    const p = toLogical(event);
    const ui = api.getUi();
    const wasDrag = pointer.mode === 'drag';
    const handIndex = pointer.handIndex;
    pointer = null;
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // 忽略
    }
    if (wasDrag) {
      ui.dragging = null;
      updateHover(p.x, p.y);
      const lane = laneAt(p.x, p.y);
      if (!cancelled && lane >= 0) api.onAction('playTo', { lane, handIndex });
      else api.onAction('dragCancel');
    }
  }

  function onPointerUp(event) {
    endPointer(event, false);
  }

  function onPointerCancel(event) {
    endPointer(event, true);
  }

  function onPointerLeave() {
    if (pointer) return;
    clearHover();
  }

  function onKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (api.onGesture) api.onGesture();
    const ui = api.getUi();
    if (!ui) return;
    const key = event.key;
    const lower = key.length === 1 ? key.toLowerCase() : key;

    if (lower === 'm') {
      event.preventDefault();
      api.onAction('toggleMute');
      return;
    }
    if (lower === 'h') {
      event.preventDefault();
      api.onAction('toggleHelp');
      return;
    }
    if (ui.helpOpen) {
      if (key === 'Escape') {
        event.preventDefault();
        api.onAction('toggleHelp');
      }
      return;
    }

    if (ui.screen === 'title') {
      if (key === 'Enter' || key === ' ') {
        event.preventDefault();
        api.onAction('start');
      }
      return;
    }

    if (ui.screen === 'gameover') {
      if (lower === 'r' || key === 'Enter') {
        event.preventDefault();
        api.onAction('playAgain');
      } else if (lower === 't' || key === 'Escape') {
        event.preventDefault();
        api.onAction('title');
      }
      return;
    }

    const game = api.getGame();
    if (!game) return;

    if (lower === 'r') {
      event.preventDefault();
      api.onAction('playAgain');
      return;
    }
    if (lower === 't') {
      event.preventDefault();
      api.onAction('title');
      return;
    }
    if (key === 'Escape') {
      api.onAction('deselect');
      return;
    }
    if (key === ' ') {
      event.preventDefault();
      api.onAction('endTurn');
      return;
    }
    if (/^[1-7]$/.test(key)) {
      event.preventDefault();
      const count = game.players.player.hand.length;
      const index = Number(key) - 1;
      if (index < count) api.onAction('selectCard', { index });
      return;
    }
    if (lower === 'arrowleft' || lower === 'a') {
      event.preventDefault();
      api.onAction('moveLane', { dir: -1 });
      return;
    }
    if (lower === 'arrowright' || lower === 'd') {
      event.preventDefault();
      api.onAction('moveLane', { dir: 1 });
      return;
    }
    if (key === 'Enter') {
      event.preventDefault();
      api.onAction('playSelected');
      return;
    }
    if (lower === 'q' || lower === 'w' || lower === 'e') {
      event.preventDefault();
      api.onAction('hotLane', { lane: lower === 'q' ? 0 : lower === 'w' ? 1 : 2 });
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', onPointerLeave);
  window.addEventListener('keydown', onKeyDown);
  canvas.style.touchAction = 'none';

  return {
    destroy() {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('keydown', onKeyDown);
    },
    /** 供截图/脚本模拟点击使用（逻辑坐标）。 */
    debugHit(px, py) {
      return {
        button: buttonAt(api.getUi().screen, api.getUi().helpOpen, false, px, py),
        lane: laneAt(px, py),
        enter: hitRect(TITLE_RECTS.enter, px, py),
        overlay: hitRect(OVERLAY_RECTS.playAgain, px, py) || hitRect(OVERLAY_RECTS.title, px, py),
        endTurn: hitRect(RECTS.endTurn, px, py),
      };
    },
  };
}
