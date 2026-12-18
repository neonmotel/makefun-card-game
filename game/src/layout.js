// 1280×720 逻辑坐标布局：渲染与输入共用同一份几何数据，避免命中区与画面错位。
// 本文件纯数学，不接触 DOM（clientToLogical 只接收调用方传入的矩形）。

export const VIEW_W = 1280;
export const VIEW_H = 720;

export const HAND_CARD = { w: 138, h: 190 };
export const BOARD_CARD = { w: 112, h: 152 };
export const HAND_TOP = 528;
export const HAND_RAISE = 24;
export const HAND_AREA = { x0: 245, x1: 1055, center: 640 };
export const HAND_HIT_PAD = 6;

export const SANCTUM = {
  y: 132,
  w: 300,
  h: 388,
  xs: [166, 490, 814],
  slotY: { ai: 190, player: 350 },
  slotInset: 22,
  slotGapX: 166, // 第二槽相对面板左缘的偏移（112 宽 + 32 间距）
};

export const RECTS = {
  duskPanel: { x: 22, y: 16, w: 228, h: 86 },
  dawnPanel: { x: 18, y: 606, w: 214, h: 98 },
  oathPanel: { x: 872, y: 14, w: 386, h: 108 },
  roundBadge: { x: 584, y: 4, w: 112, h: 24 },
  endTurn: { x: 1078, y: 636, w: 180, h: 64 },
  helpBtn: { x: 262, y: 22, w: 128, h: 28 },
  muteBtn: { x: 398, y: 22, w: 84, h: 28 },
  dawnDeck: { x: 34, y: 536, w: 44, h: 56 },
  duskDeck: { x: 784, y: 52, w: 42, h: 58 },
};

export const DUSK_HAND = {
  cx: 640,
  bottom: 118,
  w: 64,
  h: 88,
  spacing: 24,
  rotStep: 4.5, // 度
};

export const TITLE_RECTS = {
  enter: { x: 500, y: 556, w: 280, h: 56 },
  help: { x: 1016, y: 22, w: 148, h: 32 },
  mute: { x: 1172, y: 22, w: 86, h: 32 },
};

export const OVERLAY_RECTS = {
  playAgain: { x: 439, y: 392, w: 236, h: 52 },
  title: { x: 691, y: 392, w: 150, h: 52 },
  statBoxes: [
    { x: 364, y: 268, w: 172, h: 86 },
    { x: 554, y: 268, w: 172, h: 86 },
    { x: 744, y: 268, w: 172, h: 86 },
  ],
};

export const HELP_RECTS = {
  panel: { x: 240, y: 36, w: 800, h: 648 },
  close: { x: 560, y: 622, w: 160, h: 38 },
};

/** 逻辑画布在 CSS 像素视口中的等比缩放与居中偏移（letterbox）。 */
export function computeView(cssW, cssH) {
  const scale = Math.min(cssW / VIEW_W, cssH / VIEW_H);
  return {
    scale: scale > 0 ? scale : 1,
    offsetX: (cssW - VIEW_W * scale) / 2,
    offsetY: (cssH - VIEW_H * scale) / 2,
  };
}

/** 把浏览器 clientX/clientY 换算成 1280×720 逻辑坐标。 */
export function clientToLogical(clientX, clientY, rect, view) {
  const v = view ?? computeView(rect.width, rect.height);
  return {
    x: (clientX - rect.left - v.offsetX) / v.scale,
    y: (clientY - rect.top - v.offsetY) / v.scale,
  };
}

/** 点是否在矩形内。 */
export function hitRect(rect, px, py) {
  return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

/** 圣所面板矩形。 */
export function panelRect(lane) {
  return { x: SANCTUM.xs[lane], y: SANCTUM.y, w: SANCTUM.w, h: SANCTUM.h };
}

/** 圣所内某个卡槽矩形（side: 'ai' 上方对手 / 'player' 下方玩家）。 */
export function slotRect(lane, side, slot) {
  return {
    x: SANCTUM.xs[lane] + SANCTUM.slotInset + slot * SANCTUM.slotGapX,
    y: SANCTUM.slotY[side],
    w: BOARD_CARD.w,
    h: BOARD_CARD.h,
  };
}

/** 鼠标所在圣所索引，不在任何圣所内返回 -1。 */
export function laneAt(px, py) {
  for (let lane = 0; lane < SANCTUM.xs.length; lane += 1) {
    if (hitRect(panelRect(lane), px, py)) return lane;
  }
  return -1;
}

/** 牌库堆锚点矩形（抽牌动画起点）。 */
export function deckRect(owner) {
  return owner === 'player' ? RECTS.dawnDeck : RECTS.duskDeck;
}

/** Dusk 手牌背面扇形，每张卡背的变换（以底边中点为轴）。 */
export function duskHandLayout(count) {
  const mid = (count - 1) / 2;
  const cards = [];
  for (let i = 0; i < count; i += 1) {
    const off = count > 1 ? i - mid : 0;
    cards.push({
      index: i,
      x: DUSK_HAND.cx + off * DUSK_HAND.spacing - DUSK_HAND.w / 2,
      y: DUSK_HAND.bottom - DUSK_HAND.h,
      w: DUSK_HAND.w,
      h: DUSK_HAND.h,
      rot: (off * DUSK_HAND.rotStep * Math.PI) / 180,
      pivotX: DUSK_HAND.cx + off * DUSK_HAND.spacing,
      pivotY: DUSK_HAND.bottom,
    });
  }
  return cards;
}

/**
 * 玩家手牌扇形布局（底边中点为旋转轴）。
 * 1–5 张舒展居中；6–7 张自动叠压并限制在 x≈245..1055。
 * raised 数组里为 true 的卡抬起 24px 并回正。
 */
export function handLayout(count, raised = []) {
  if (count <= 0) return [];
  const span = HAND_AREA.x1 - HAND_AREA.x0 - HAND_CARD.w;
  let spacing = 0;
  if (count > 1) {
    spacing = count <= 5 ? Math.min(150, span / (count - 1)) : span / (count - 1);
  }
  const totalW = (count - 1) * spacing + HAND_CARD.w;
  const startX = HAND_AREA.center - totalW / 2;
  const mid = (count - 1) / 2;
  const cards = [];
  for (let i = 0; i < count; i += 1) {
    const norm = count > 1 ? (i - mid) / mid : 0;
    const isRaised = Boolean(raised[i]);
    const arc = norm * norm * 12;
    const y = HAND_TOP - arc - (isRaised ? HAND_RAISE : 0);
    const rot = isRaised ? 0 : (norm * 2.3 * Math.PI) / 180;
    const x = startX + i * spacing;
    cards.push({
      index: i,
      x,
      y,
      w: HAND_CARD.w,
      h: HAND_CARD.h,
      rot,
      raised: isRaised,
      pivotX: x + HAND_CARD.w / 2,
      pivotY: y + HAND_CARD.h,
    });
  }
  return cards;
}

function pointInHandTransform(t, px, py, pad = 0) {
  const dx = px - t.pivotX;
  const dy = py - t.pivotY;
  const cos = Math.cos(-t.rot);
  const sin = Math.sin(-t.rot);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return Math.abs(lx) <= t.w / 2 + pad && ly >= -t.h - pad && ly <= pad;
}

/** 命中玩家手牌索引：抬起的卡优先，其次从右到左（上层优先）。 */
export function handHit(count, raised = [], px, py) {
  const transforms = handLayout(count, raised);
  const order = transforms.slice().sort((a, b) => {
    if (a.raised !== b.raised) return a.raised ? -1 : 1;
    return b.index - a.index;
  });
  for (const t of order) {
    if (pointInHandTransform(t, px, py, HAND_HIT_PAD)) return t.index;
  }
  return -1;
}

/**
 * 悬停命中：在抬起过程中保持稳定——若指针仍在上一张悬停卡的抬起前/后矩形内，继续视为悬停它，
 * 避免卡片抬起后指针落到原底边导致反复升降抖动。
 */
export function handHoverHit(count, selected, dragIndex, prevHover, px, py) {
  const flags = new Array(count).fill(false);
  const setFlag = (i) => {
    if (i >= 0 && i < count) flags[i] = true;
  };
  setFlag(selected);
  setFlag(dragIndex);
  setFlag(prevHover);
  const transforms = handLayout(count, flags);
  if (prevHover >= 0 && prevHover < count) {
    const t = transforms[prevHover];
    // 抬起后的位置与未抬起时的原位置（pivot 下移 HAND_RAISE）都算悬停
    if (pointInHandTransform(t, px, py, 4)) return prevHover;
    const base = { ...t, y: t.y + HAND_RAISE, pivotY: t.pivotY + HAND_RAISE };
    if (pointInHandTransform(base, px, py, 4)) return prevHover;
  }
  return handHit(count, flags, px, py);
}

/** 依据当前界面上下文返回鼠标下的按钮名，无则 null。 */
export function buttonAt(screen, helpOpen, gameOver, px, py) {
  if (helpOpen) {
    return hitRect(HELP_RECTS.close, px, py) ? 'closeHelp' : 'helpBackdrop';
  }
  if (screen === 'title') {
    if (hitRect(TITLE_RECTS.enter, px, py)) return 'start';
    if (hitRect(TITLE_RECTS.help, px, py)) return 'help';
    if (hitRect(TITLE_RECTS.mute, px, py)) return 'mute';
    return null;
  }
  if (screen === 'gameover') {
    if (hitRect(OVERLAY_RECTS.playAgain, px, py)) return 'playAgain';
    if (hitRect(OVERLAY_RECTS.title, px, py)) return 'title';
    return null;
  }
  if (hitRect(RECTS.endTurn, px, py)) return 'endTurn';
  if (hitRect(RECTS.helpBtn, px, py)) return 'help';
  if (hitRect(RECTS.muteBtn, px, py)) return 'mute';
  return null;
}

export const layout = {
  VIEW_W,
  VIEW_H,
  HAND_CARD,
  BOARD_CARD,
  HAND_TOP,
  HAND_RAISE,
  HAND_AREA,
  SANCTUM,
  RECTS,
  DUSK_HAND,
  TITLE_RECTS,
  OVERLAY_RECTS,
  HELP_RECTS,
  computeView,
  clientToLogical,
  hitRect,
  panelRect,
  slotRect,
  laneAt,
  deckRect,
  duskHandLayout,
  handLayout,
  handHit,
  handHoverHit,
  buttonAt,
};
