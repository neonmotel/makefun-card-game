// Canvas 渲染器：1280×720 逻辑画布，全部美术用 Canvas 路径与渐变程序化绘制。
// 模块划分：桌面背景、圣所面板、卡牌正面/背面、双方 HUD、Oath 面板、手牌扇形、标题界面、
// How to Play 覆盖层、胜利/失败结算覆盖层，以及飞牌/粒子/飘字等动画绘制。
import {
  SUITS,
  LANE_NAMES,
  LANE_TITLES,
  LANE_COUNT,
  RESOLVE_START,
  HAND_LIMIT,
  RESONANCE_BONUS,
  ROUND_LIMIT,
  SCREEN_WIDTH as VIEW_W,
  SCREEN_HEIGHT as VIEW_H,
} from './config.js';
import {
  RECTS,
  SANCTUM,
  TITLE_RECTS,
  OVERLAY_RECTS,
  HELP_RECTS,
  HAND_CARD,
  BOARD_CARD,
  DUSK_HAND,
  panelRect,
  slotRect,
  handLayout,
  duskHandLayout,
  computeView,
} from './layout.js';
import { laneTotal, boardPower } from './rules.js';
import { sampleFlight, easeOutCubic, easeInOutCubic } from './animation.js';

const SERIF = "Georgia, 'Palatino Linotype', 'Book Antiqua', 'Times New Roman', serif";
const SANS = "'Segoe UI', 'Trebuchet MS', 'Helvetica Neue', Arial, sans-serif";

const GOLD = '#e8c87a';
const GOLD_BRIGHT = '#ffe6a8';
const GOLD_DIM = 'rgba(214,178,106,0.55)';
const INK = '#1f1710';
const DAWN = '#e9c877';
const DUSK = '#b79cff';
const IVORY = '#f6ecd6';

// ---------------------------------------------------------------- 基础工具

function hexToRgba(hex, alpha) {
  let h = String(hex).replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = Number.parseInt(h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function diamondPath(ctx, cx, cy, rx, ry = rx) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
}

function star4Path(ctx, cx, cy, r, inner = 0.36) {
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? r : r * inner;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function trackedWidth(ctx, text, spacing) {
  let total = 0;
  for (const ch of text) total += ctx.measureText(ch).width + spacing;
  return Math.max(0, total - spacing);
}

/** 逐字绘制带字距的文本；假定 font/fillStyle 已设置，返回总宽度。 */
function drawTracked(ctx, text, x, y, spacing, align = 'left') {
  const total = trackedWidth(ctx, text, spacing);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
  return total;
}

/** 逐字描边（配合 drawTracked 做外轮廓）。 */
function strokeTracked(ctx, text, x, y, spacing, align = 'left') {
  const total = trackedWidth(ctx, text, spacing);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (const ch of text) {
    ctx.strokeText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
}

/** 按像素宽度把文本折行（按空格贪心）。 */
function wrapText(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth || !current) {
      current = next;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** 普通字体文本（居中/左/右）。 */
function text(ctx, str, x, y, fontStr, fill, align = 'left', baseline = 'alphabetic') {
  ctx.font = fontStr;
  ctx.fillStyle = fill;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(str, x, y);
}

/** 四角小饰纹：L 形金线 + 菱形。 */
function drawCornerFlourish(ctx, x, y, w, h, size, color, lineWidth = 1.2) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  const corners = [
    [x, y, 1, 1],
    [x + w, y, -1, 1],
    [x, y + h, 1, -1],
    [x + w, y + h, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * size, cy);
    ctx.lineTo(cx + sx * 5, cy);
    ctx.quadraticCurveTo(cx, cy, cx, cy + sy * 5);
    ctx.lineTo(cx, cy + sy * size);
    ctx.stroke();
    diamondPath(ctx, cx + sx * 7.5, cy + sy * 7.5, 2.1);
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- 花色徽记 / 王冠 / 月相

/**
 * 原创四花色徽记（形状与颜色双重区分）：
 * ember 火焰三角、tide 水滴、thorn 叶片、gale 螺旋。
 */
function drawSuitEmblem(ctx, suitId, cx, cy, size, opts = {}) {
  const suit = SUITS[suitId] || SUITS.ember;
  const fill = opts.fill ?? suit.color;
  const accent = opts.accent ?? 'rgba(255,246,228,0.62)';
  const s = size;
  ctx.save();
  ctx.translate(cx, cy);
  if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;

  if (suitId === 'ember') {
    // 外焰：上尖下宽
    ctx.beginPath();
    ctx.moveTo(0, -1.02 * s);
    ctx.bezierCurveTo(0.58 * s, -0.36 * s, 0.86 * s, 0.1 * s, 0.66 * s, 0.54 * s);
    ctx.bezierCurveTo(0.5 * s, 0.86 * s, 0.16 * s, 1.0 * s, 0, 1.0 * s);
    ctx.bezierCurveTo(-0.36 * s, 1.0 * s, -0.8 * s, 0.76 * s, -0.74 * s, 0.3 * s);
    ctx.bezierCurveTo(-0.7 * s, -0.06 * s, -0.34 * s, -0.32 * s, 0, -1.02 * s);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    // 内焰
    ctx.beginPath();
    ctx.moveTo(0.04 * s, -0.1 * s);
    ctx.bezierCurveTo(0.32 * s, 0.2 * s, 0.36 * s, 0.44 * s, 0.18 * s, 0.64 * s);
    ctx.bezierCurveTo(0.0 * s, 0.8 * s, -0.26 * s, 0.7 * s, -0.26 * s, 0.46 * s);
    ctx.bezierCurveTo(-0.26 * s, 0.24 * s, -0.08 * s, 0.1 * s, 0.04 * s, -0.1 * s);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();
  } else if (suitId === 'tide') {
    // 水滴
    ctx.beginPath();
    ctx.moveTo(0, -1.06 * s);
    ctx.bezierCurveTo(0.34 * s, -0.52 * s, 0.78 * s, -0.14 * s, 0.78 * s, 0.28 * s);
    ctx.arc(0, 0.28 * s, 0.78 * s, 0, Math.PI, false);
    ctx.bezierCurveTo(-0.78 * s, -0.14 * s, -0.34 * s, -0.52 * s, 0, -1.06 * s);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    // 高光弧
    ctx.beginPath();
    ctx.arc(-0.16 * s, 0.36 * s, 0.4 * s, Math.PI * 0.62, Math.PI * 1.12);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 0.18 * s;
    ctx.lineCap = 'round';
    ctx.stroke();
  } else if (suitId === 'thorn') {
    // 叶形：上下两端尖
    ctx.beginPath();
    ctx.moveTo(0, -1.04 * s);
    ctx.bezierCurveTo(0.8 * s, -0.48 * s, 0.8 * s, 0.46 * s, 0, 1.04 * s);
    ctx.bezierCurveTo(-0.8 * s, 0.46 * s, -0.8 * s, -0.48 * s, 0, -1.04 * s);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    // 叶脉
    ctx.strokeStyle = accent;
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.13 * s;
    ctx.beginPath();
    ctx.moveTo(0, -0.76 * s);
    ctx.lineTo(0, 0.84 * s);
    ctx.moveTo(0, -0.2 * s);
    ctx.lineTo(0.36 * s, -0.44 * s);
    ctx.moveTo(0, 0.16 * s);
    ctx.lineTo(-0.36 * s, -0.08 * s);
    ctx.moveTo(0, 0.48 * s);
    ctx.lineTo(0.34 * s, 0.24 * s);
    ctx.stroke();
  } else {
    // gale：螺旋疾风
    const turns = 1.55;
    const steps = 44;
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const ang = -Math.PI * 0.5 + t * turns * Math.PI * 2;
      const rad = s * (0.14 + 0.84 * t);
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = fill;
    ctx.lineWidth = 0.28 * s;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 0.17 * s, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.restore();
}

/** 王冠（Dawn 标志、卡背与标题装饰）：halfW 为半宽。 */
function drawCrown(ctx, cx, cy, halfW, opts = {}) {
  const w = halfW;
  ctx.save();
  ctx.translate(cx, cy);
  const grad = ctx.createLinearGradient(0, -0.7 * w, 0, 0.9 * w);
  grad.addColorStop(0, opts.light ?? '#fff0c0');
  grad.addColorStop(0.45, opts.mid ?? '#ecc672');
  grad.addColorStop(1, opts.dark ?? '#b07f32');
  ctx.beginPath();
  ctx.moveTo(-1.0 * w, 0.55 * w);
  ctx.lineTo(-1.12 * w, -0.42 * w);
  ctx.lineTo(-0.56 * w, 0.02 * w);
  ctx.lineTo(0, -0.78 * w);
  ctx.lineTo(0.56 * w, 0.02 * w);
  ctx.lineTo(1.12 * w, -0.42 * w);
  ctx.lineTo(1.0 * w, 0.55 * w);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = opts.outline ?? 'rgba(70,44,12,0.55)';
  ctx.lineWidth = Math.max(0.8, 0.08 * w);
  ctx.stroke();
  // 底环
  rr(ctx, -1.02 * w, 0.56 * w, 2.04 * w, 0.3 * w, 0.1 * w);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.stroke();
  // 宝石
  const gems = [
    [-1.12, -0.42, 0.14],
    [0, -0.78, 0.16],
    [1.12, -0.42, 0.14],
    [-0.52, 0.71, 0.08],
    [0, 0.71, 0.1],
    [0.52, 0.71, 0.08],
  ];
  for (const [gx, gy, gr] of gems) {
    ctx.beginPath();
    ctx.arc(gx * w, gy * w, gr * w, 0, Math.PI * 2);
    ctx.fillStyle = opts.gem ?? '#7d4be0';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,200,0.55)';
    ctx.lineWidth = Math.max(0.6, 0.05 * w);
    ctx.stroke();
  }
  ctx.restore();
}

/** 新月：外圆与右移内圆做 evenodd 填充，得到清晰的月牙。 */
function drawCrescent(ctx, cx, cy, r, fill) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.46, cy - r * 0.04, r * 0.84, 0, Math.PI * 2, true);
  ctx.fillStyle = fill;
  ctx.fill('evenodd');
  ctx.restore();
}

/** Dawn 徽记：金环 + 王冠。 */
function drawDawnSigil(ctx, cx, cy, r) {
  ctx.save();
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
  g.addColorStop(0, 'rgba(255,230,160,0.92)');
  g.addColorStop(1, 'rgba(180,128,52,0.85)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,26,8,0.7)';
  ctx.lineWidth = Math.max(1, r * 0.1);
  ctx.stroke();
  drawCrown(ctx, cx, cy + r * 0.1, r * 0.58, { outline: 'rgba(60,36,8,0.6)', gem: '#7d4be0' });
  ctx.restore();
}

/** Dusk 徽记：紫银新月 + 小星。 */
function drawDuskSigil(ctx, cx, cy, r) {
  ctx.save();
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
  g.addColorStop(0, 'rgba(92,70,160,0.95)');
  g.addColorStop(1, 'rgba(34,24,74,0.95)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(214,196,255,0.65)';
  ctx.lineWidth = Math.max(1, r * 0.1);
  ctx.stroke();
  drawCrescent(ctx, cx - r * 0.06, cy, r * 0.58, '#e9dcff');
  star4Path(ctx, cx + r * 0.34, cy - r * 0.24, r * 0.24);
  ctx.fillStyle = '#fff3d0';
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- 卡牌绘制

/** 单张卡牌正面（以 (0,0) 为左上角绘制 w×h）。 */
function drawCardFace(ctx, card, w, h, opts = {}) {
  const suit = SUITS[card.suit] || SUITS.ember;
  const u = w / 138;
  const v = h / 190;
  const s = Math.min(u, v);
  const r = 12 * Math.min(u, v * 1.02);
  const power = card.power !== undefined ? card.power : card.basePower;
  const bonus = card.bonus ?? 0;

  // 阴影 + 羊皮纸底
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 13 * s;
  ctx.shadowOffsetY = 5 * s;
  const base = ctx.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#f9f2e4');
  base.addColorStop(0.52, '#f0e4cc');
  base.addColorStop(1, '#e0d0af');
  ctx.fillStyle = base;
  rr(ctx, 0, 0, w, h, r);
  ctx.fill();
  ctx.restore();

  // 内部纹理（裁剪）
  ctx.save();
  rr(ctx, 0, 0, w, h, r);
  ctx.clip();
  const hl = ctx.createRadialGradient(w * 0.26, h * 0.16, 0, w * 0.26, h * 0.16, w * 0.98);
  hl.addColorStop(0, 'rgba(255,251,238,0.6)');
  hl.addColorStop(1, 'rgba(255,251,238,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(0, 0, w, h);
  const band = ctx.createLinearGradient(0, 0, 0, h * 0.26);
  band.addColorStop(0, hexToRgba(suit.color, 0.36));
  band.addColorStop(1, hexToRgba(suit.color, 0));
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, w, h * 0.26);
  const low = ctx.createRadialGradient(w * 0.85, h * 0.95, 0, w * 0.85, h * 0.95, w * 0.6);
  low.addColorStop(0, hexToRgba(suit.color, 0.2));
  low.addColorStop(1, hexToRgba(suit.color, 0));
  ctx.fillStyle = low;
  ctx.fillRect(0, 0, w, h);

  // 水印徽记与装饰环
  const wmX = w * 0.5;
  const wmY = h * 0.4;
  ctx.save();
  ctx.globalAlpha = 0.15;
  drawSuitEmblem(ctx, card.suit, wmX, wmY, 33 * u, { fill: suit.deep });
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = hexToRgba(suit.deep, 0.16);
  ctx.lineWidth = 1.2 * u;
  ctx.beginPath();
  ctx.arc(wmX, wmY, 35 * u, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([2 * u, 5 * u]);
  ctx.beginPath();
  ctx.arc(wmX, wmY, 40.5 * u, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 金色细线内框
  ctx.strokeStyle = 'rgba(182,142,72,0.72)';
  ctx.lineWidth = Math.max(0.8, 1 * s);
  rr(ctx, 5.5 * s, 5.5 * s, w - 11 * s, h - 11 * s, r * 0.7);
  ctx.stroke();
  ctx.restore(); // 结束裁剪

  // 花色色外边框 + 暗边
  ctx.save();
  const borderGrad = ctx.createLinearGradient(0, 0, w, h);
  borderGrad.addColorStop(0, suit.color);
  borderGrad.addColorStop(1, suit.deep);
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = 3.2 * s;
  rr(ctx, 1.6 * s, 1.6 * s, w - 3.2 * s, h - 3.2 * s, r - 1.2 * s);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(28,20,12,0.36)';
  ctx.lineWidth = Math.max(0.7, 0.9 * s);
  rr(ctx, 0.5, 0.5, w - 1, h - 1, r);
  ctx.stroke();
  ctx.restore();

  // 左上费用宝石
  const gx = 20 * u;
  const gy = 23 * v;
  const gr = 14.8 * s;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 6 * s;
  ctx.shadowOffsetY = 2 * s;
  const gemGrad = ctx.createRadialGradient(gx - gr * 0.35, gy - gr * 0.4, gr * 0.12, gx, gy, gr * 1.05);
  gemGrad.addColorStop(0, suit.glow);
  gemGrad.addColorStop(0.55, suit.color);
  gemGrad.addColorStop(1, suit.deep);
  ctx.fillStyle = gemGrad;
  ctx.beginPath();
  ctx.arc(gx, gy, gr, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(26,18,10,0.9)';
  ctx.lineWidth = 2.1 * s;
  ctx.beginPath();
  ctx.arc(gx, gy, gr, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,242,206,0.75)';
  ctx.lineWidth = 1.1 * s;
  ctx.beginPath();
  ctx.arc(gx, gy, gr - 2.4 * s, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#1a120b';
  ctx.font = `800 ${18.5 * s}px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(card.cost), gx, gy + 1 * s);

  // 右上花色徽记
  drawSuitEmblem(ctx, card.suit, w - 24 * u, 23 * v, 11 * Math.min(u, v * 1.02), {
    fill: suit.deep,
    accent: '#faf2e2',
  });

  // 左缘小花色点（手牌叠压时仍可见）
  const pipX = 19 * u;
  const pipY = 48 * v;
  const pipR = 9.2 * s;
  ctx.beginPath();
  ctx.arc(pipX, pipY, pipR, 0, Math.PI * 2);
  ctx.fillStyle = hexToRgba(suit.color, 0.34);
  ctx.fill();
  ctx.strokeStyle = hexToRgba(suit.deep, 0.6);
  ctx.lineWidth = 1.1 * s;
  ctx.stroke();
  drawSuitEmblem(ctx, card.suit, pipX, pipY, 6.4 * s, { fill: suit.deep, accent: '#faf2e2' });

  // 卡名（衬线粗体，最多两行）
  const nameFont = Math.max(11.6, 15.6 * u);
  ctx.font = `700 ${nameFont}px ${SERIF}`;
  let nameLines = wrapText(ctx, card.name, w - 20 * u);
  if (nameLines.length > 2) {
    ctx.font = `700 ${nameFont * 0.9}px ${SERIF}`;
    nameLines = wrapText(ctx, card.name, w - 14 * u).slice(0, 2);
  }
  ctx.fillStyle = '#241a11';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  if (nameLines.length <= 1) {
    ctx.fillText(nameLines[0] || card.name, w / 2, 113 * v);
  } else {
    ctx.fillText(nameLines[0], w / 2, 102 * v);
    ctx.fillText(nameLines[1], w / 2, 119 * v);
  }

  // 分隔线 + 中心菱形
  ctx.strokeStyle = 'rgba(150,112,58,0.55)';
  ctx.lineWidth = Math.max(0.8, 1 * s);
  ctx.beginPath();
  ctx.moveTo(15 * u, 127.5 * v);
  ctx.lineTo(w / 2 - 6 * u, 127.5 * v);
  ctx.moveTo(w / 2 + 6 * u, 127.5 * v);
  ctx.lineTo(w - 15 * u, 127.5 * v);
  ctx.stroke();
  diamondPath(ctx, w / 2, 127.5 * v, 3.2 * s, 3.2 * s * 1.25);
  ctx.fillStyle = 'rgba(166,122,58,0.85)';
  ctx.fill();

  // 能力小字（1–2 行，随宽度自动缩字号）
  const abMaxW = w - 50 * u;
  let abFont = Math.max(7.8, 9.2 * u);
  let abLines = [];
  for (let i = 0; i < 4; i += 1) {
    ctx.font = `600 ${abFont}px ${SANS}`;
    abLines = wrapText(ctx, suit.cardText, abMaxW);
    if (abLines.length <= 2) break;
    abFont *= 0.92;
  }
  if (abLines.length > 2) abLines = abLines.slice(0, 2);
  ctx.font = `600 ${abFont}px ${SANS}`;
  ctx.fillStyle = '#4c3e2c';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  abLines.forEach((line, i) => {
    ctx.fillText(line, 13 * u, (140 + i * 10.8) * v);
  });

  // 右下力量数字与 POWER 标签
  ctx.fillStyle = 'rgba(122,92,50,0.95)';
  ctx.font = `700 ${Math.max(5.2, 6.0 * Math.max(0.9, u))}px ${SANS}`;
  drawTracked(ctx, 'POWER', w - 9 * u, 150 * v, 0.65 * u, 'right');
  const numFont = Math.max(26, 36 * u);
  ctx.font = `800 ${numFont}px ${SANS}`;
  ctx.fillStyle = '#221810';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(String(power), w - 9 * u, 183 * v);

  // 加成徽章（+N）
  if (bonus > 0) {
    const bx = w - 22 * u;
    const by = 131 * v;
    const bw = 28 * u;
    const bh = 15 * v;
    rr(ctx, bx - bw / 2, by - bh / 2, bw, bh, bh / 2);
    ctx.fillStyle = '#fff4d6';
    ctx.fill();
    ctx.strokeStyle = suit.deep;
    ctx.lineWidth = 1.3 * s;
    ctx.stroke();
    ctx.fillStyle = suit.deep;
    ctx.font = `800 ${10.5 * s}px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`+${bonus}`, bx, by + 0.8 * s);
  }

  // 置灰（无法打出）与选中描边
  if (opts.dim) {
    ctx.save();
    rr(ctx, 0, 0, w, h, r);
    ctx.fillStyle = 'rgba(12,14,26,0.3)';
    ctx.fill();
    ctx.restore();
  }
  if (opts.selected) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,230,160,0.95)';
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(255,210,120,0.85)';
    ctx.shadowBlur = 8;
    rr(ctx, 2, 2, w - 4, h - 4, r - 1.5);
    ctx.stroke();
    ctx.restore();
  }
}

/** 卡牌背面：深海军蓝 + 金线对称纹章，四花色徽记环绕王冠。 */
function drawCardBack(ctx, w, h, opts = {}) {
  const unit = Math.min(w, h) / 64;
  const cx = w / 2;
  const cy = h / 2;
  const r = 7 * unit;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 12 * unit;
  ctx.shadowOffsetY = 4 * unit;
  const base = ctx.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#17264f');
  base.addColorStop(0.5, '#0d1836');
  base.addColorStop(1, '#091026');
  ctx.fillStyle = base;
  rr(ctx, 0, 0, w, h, r);
  ctx.fill();
  ctx.restore();

  ctx.save();
  rr(ctx, 0, 0, w, h, r);
  ctx.clip();
  // 斜向细格纹
  ctx.strokeStyle = 'rgba(214,178,106,0.07)';
  ctx.lineWidth = 0.7 * unit;
  for (let d = -h; d < w + h; d += 8 * unit) {
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + h, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(d, h);
    ctx.lineTo(d + h, 0);
    ctx.stroke();
  }
  // 中心柔光
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 34 * unit);
  glow.addColorStop(0, 'rgba(96,116,196,0.35)');
  glow.addColorStop(1, 'rgba(10,16,38,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // 金线双框
  ctx.strokeStyle = '#d8b56a';
  ctx.lineWidth = 1.3 * unit;
  rr(ctx, 2.4 * unit, 2.4 * unit, w - 4.8 * unit, h - 4.8 * unit, r - 1.4 * unit);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(216,181,106,0.5)';
  ctx.lineWidth = 0.7 * unit;
  rr(ctx, 5.2 * unit, 5.2 * unit, w - 10.4 * unit, h - 10.4 * unit, Math.max(1, r - 3 * unit));
  ctx.stroke();

  // 四角菱形
  ctx.fillStyle = 'rgba(232,200,122,0.9)';
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    diamondPath(ctx, cx + sx * 24 * unit, cy + sy * 36 * unit, 1.8 * unit);
    ctx.fill();
  }

  // 中央徽章环
  ctx.strokeStyle = 'rgba(224,192,120,0.62)';
  ctx.lineWidth = 0.9 * unit;
  ctx.beginPath();
  ctx.arc(cx, cy, 21.5 * unit, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(224,192,120,0.28)';
  ctx.lineWidth = 0.7 * unit;
  ctx.beginPath();
  ctx.arc(cx, cy, 17.5 * unit, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(232,200,122,0.85)';
  for (let i = 0; i < 8; i += 1) {
    const ang = (i * Math.PI) / 4 + Math.PI / 8;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(ang) * 21.5 * unit, cy + Math.sin(ang) * 21.5 * unit, 0.95 * unit, 0, Math.PI * 2);
    ctx.fill();
  }

  // 王冠居中，四花色徽记环绕
  drawCrown(ctx, cx, cy - 1.2 * unit, 8.4 * unit, { gem: '#7d4be0' });
  const emblemR = 12.6 * unit;
  const emblemPos = [
    ['ember', -1, -1],
    ['tide', 1, -1],
    ['thorn', -1, 1],
    ['gale', 1, 1],
  ];
  for (const [suitId, sx, sy] of emblemPos) {
    const ex = cx + sx * emblemR * 0.92;
    const ey = cy + sy * emblemR * 0.92;
    ctx.beginPath();
    ctx.arc(ex, ey, 5.6 * unit, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(7,12,28,0.92)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(SUITS[suitId].color, 0.8);
    ctx.lineWidth = 0.75 * unit;
    ctx.stroke();
    drawSuitEmblem(ctx, suitId, ex, ey, 3.5 * unit, { fill: SUITS[suitId].color, accent: 'rgba(8,12,28,0.8)' });
  }

  // 底部对称饰纹
  ctx.strokeStyle = 'rgba(224,192,120,0.5)';
  ctx.lineWidth = 0.8 * unit;
  ctx.beginPath();
  ctx.moveTo(cx - 11 * unit, cy + 29 * unit);
  ctx.lineTo(cx - 3 * unit, cy + 29 * unit);
  ctx.moveTo(cx + 3 * unit, cy + 29 * unit);
  ctx.lineTo(cx + 11 * unit, cy + 29 * unit);
  ctx.stroke();
  ctx.fillStyle = 'rgba(232,200,122,0.9)';
  diamondPath(ctx, cx, cy + 29 * unit, 2.3 * unit);
  ctx.fill();
  ctx.restore();

  if (opts.highlight) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,220,150,0.85)';
    ctx.lineWidth = 2;
    rr(ctx, 1.5, 1.5, w - 3, h - 3, r);
    ctx.stroke();
    ctx.restore();
  }
}

// ---------------------------------------------------------------- 背景缓存

function paintBackdrop(ctx) {
  // 底色：深靛蓝到墨绿绒面
  const base = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  base.addColorStop(0, '#0a1124');
  base.addColorStop(0.42, '#0d1c2c');
  base.addColorStop(0.78, '#0a1722');
  base.addColorStop(1, '#060b15');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  // 中央柔光
  const centerGlow = ctx.createRadialGradient(640, 330, 40, 640, 330, 620);
  centerGlow.addColorStop(0, 'rgba(46,98,108,0.5)');
  centerGlow.addColorStop(0.55, 'rgba(26,58,82,0.26)');
  centerGlow.addColorStop(1, 'rgba(10,16,30,0)');
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  // 顶部暖色聚光
  const topGlow = ctx.createRadialGradient(640, -40, 30, 640, -40, 520);
  topGlow.addColorStop(0, 'rgba(158,114,50,0.34)');
  topGlow.addColorStop(1, 'rgba(150,108,48,0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, VIEW_W, 520);

  // 绒面织纹与细颗粒（确定性伪随机）
  let seed = 0x51a7c0de;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.save();
  ctx.lineWidth = 1;
  for (let i = 0; i < 900; i += 1) {
    const x = rand() * VIEW_W;
    const y = rand() * VIEW_H;
    const len = 12 + rand() * 26;
    ctx.strokeStyle = rand() < 0.5 ? 'rgba(180,205,210,0.04)' : 'rgba(0,0,0,0.06)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + len * 0.18);
    ctx.stroke();
  }
  for (let i = 0; i < 700; i += 1) {
    const x = rand() * VIEW_W;
    const y = rand() * VIEW_H;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(210,225,225,0.05)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, 1.4, 1.4);
  }
  ctx.restore();

  // 中央星盘 / 王冠纹样（极淡）
  const cx = 640;
  const cy = 328;
  ctx.save();
  const motif = 'rgba(214,178,106,0.088)';
  ctx.strokeStyle = motif;
  ctx.lineWidth = 1.4;
  for (const rad of [312, 268, 226, 150]) {
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(214,178,106,0.06)';
  for (let i = 0; i < 24; i += 1) {
    const ang = (i * Math.PI * 2) / 24;
    const r0 = i % 3 === 0 ? 150 : 226;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
    ctx.lineTo(cx + Math.cos(ang) * 312, cy + Math.sin(ang) * 312);
    ctx.stroke();
  }
  // 八芒星
  ctx.strokeStyle = 'rgba(214,178,106,0.075)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 8; i += 1) {
    const a1 = (i * Math.PI) / 4;
    const a2 = ((i + 3) * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a1) * 268, cy + Math.sin(a1) * 268);
    ctx.lineTo(cx + Math.cos(a2) * 268, cy + Math.sin(a2) * 268);
    ctx.stroke();
  }
  // 圆环上的菱形刻度
  ctx.fillStyle = 'rgba(214,178,106,0.12)';
  for (let i = 0; i < 16; i += 1) {
    const ang = (i * Math.PI * 2) / 16 + Math.PI / 16;
    diamondPath(ctx, cx + Math.cos(ang) * 268, cy + Math.sin(ang) * 268, 4.6, 4.6);
    ctx.fill();
  }
  // 中央王冠与四花色暗纹
  ctx.save();
  ctx.globalAlpha = 0.085;
  drawCrown(ctx, cx, cy + 6, 46, { gem: '#2a2140' });
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = 0.09;
  drawSuitEmblem(ctx, 'ember', cx - 312, cy, 26, { fill: '#ff8a4c' });
  drawSuitEmblem(ctx, 'tide', cx + 312, cy, 26, { fill: '#4ec9f5' });
  drawSuitEmblem(ctx, 'thorn', cx, cy - 292, 24, { fill: '#86d98f' });
  drawSuitEmblem(ctx, 'gale', cx, cy + 292, 24, { fill: '#c3a1ff' });
  ctx.restore();
  ctx.restore();

  // 装饰边框（双线 + 四角）
  ctx.save();
  ctx.strokeStyle = 'rgba(214,178,106,0.48)';
  ctx.lineWidth = 1.4;
  rr(ctx, 10, 10, VIEW_W - 20, VIEW_H - 20, 14);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(214,178,106,0.2)';
  ctx.lineWidth = 1;
  rr(ctx, 16, 16, VIEW_W - 32, VIEW_H - 32, 11);
  ctx.stroke();
  drawCornerFlourish(ctx, 22, 22, VIEW_W - 44, VIEW_H - 44, 26, 'rgba(214,178,106,0.58)', 1.4);
  ctx.restore();

  // 暗角
  const vignette = ctx.createRadialGradient(640, 340, 300, 640, 340, 780);
  vignette.addColorStop(0, 'rgba(2,4,10,0)');
  vignette.addColorStop(0.72, 'rgba(2,4,10,0.34)');
  vignette.addColorStop(1, 'rgba(2,4,10,0.72)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  // 顶部 / 底部压暗
  const top = ctx.createLinearGradient(0, 0, 0, 130);
  top.addColorStop(0, 'rgba(3,5,12,0.6)');
  top.addColorStop(1, 'rgba(3,5,12,0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, VIEW_W, 130);
  const bottom = ctx.createLinearGradient(0, 560, 0, VIEW_H);
  bottom.addColorStop(0, 'rgba(3,5,12,0)');
  bottom.addColorStop(1, 'rgba(3,5,12,0.62)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, 560, VIEW_W, 160);
}

// ---------------------------------------------------------------- 圣所

function drawSanctum(ctx, lane, frame) {
  const { ui, game, anim, time } = frame;
  const rect = panelRect(lane);
  const cx = rect.x + rect.w / 2;
  const canAct = ui.screen === 'playing' && !game.gameOver && game.phase === 'playerTurn';
  const hasSelection = canAct && ui.selectedHand >= 0;
  const dragging = Boolean(ui.dragging) && canAct;
  const targeted = (hasSelection || dragging) && (ui.targetLane === lane || ui.hoverLane === lane);
  const hovered = ui.hoverLane === lane && canAct;

  // 结算脉冲
  let pulse = null;
  for (const p of anim.lanePulses) {
    if (p.lane === lane) {
      const prog = clamp((time - p.start) / p.duration, 0, 1);
      pulse = { ...p, prog };
    }
  }

  // 面板底
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  const bg = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.h);
  bg.addColorStop(0, 'rgba(13,21,40,0.78)');
  bg.addColorStop(0.5, 'rgba(9,15,29,0.74)');
  bg.addColorStop(1, 'rgba(7,11,22,0.84)');
  ctx.fillStyle = bg;
  rr(ctx, rect.x, rect.y, rect.w, rect.h, 16);
  ctx.fill();
  ctx.restore();

  // 顶部内高光
  const sheen = ctx.createLinearGradient(0, rect.y, 0, rect.y + 90);
  sheen.addColorStop(0, 'rgba(255,236,190,0.075)');
  sheen.addColorStop(1, 'rgba(255,236,190,0)');
  ctx.fillStyle = sheen;
  rr(ctx, rect.x + 1.5, rect.y + 1.5, rect.w - 3, 88, 14);
  ctx.fill();

  // 脉冲光晕
  if (pulse) {
    const k = Math.sin(Math.PI * pulse.prog);
    const col = pulse.outcome === 'player' ? '255,214,120' : pulse.outcome === 'ai' ? '176,146,255' : '236,228,210';
    const pg = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.h);
    pg.addColorStop(0, `rgba(${col},${0.24 * k})`);
    pg.addColorStop(0.5, `rgba(${col},${0.08 * k})`);
    pg.addColorStop(1, `rgba(${col},${0.18 * k})`);
    ctx.fillStyle = pg;
    rr(ctx, rect.x, rect.y, rect.w, rect.h, 16);
    ctx.fill();
    ctx.save();
    ctx.strokeStyle = `rgba(${col},${0.35 + 0.6 * k})`;
    ctx.lineWidth = 2 + 1.5 * k;
    ctx.shadowColor = `rgba(${col},${0.8 * k})`;
    ctx.shadowBlur = 22 * k;
    rr(ctx, rect.x, rect.y, rect.w, rect.h, 16);
    ctx.stroke();
    ctx.restore();
  }

  // 边框
  ctx.save();
  if (targeted) {
    ctx.strokeStyle = '#ffe09c';
    ctx.lineWidth = 2.4;
    ctx.shadowColor = 'rgba(255,214,130,0.75)';
    ctx.shadowBlur = 16;
  } else if (hovered) {
    ctx.strokeStyle = 'rgba(240,212,148,0.9)';
    ctx.lineWidth = 1.8;
  } else {
    ctx.strokeStyle = 'rgba(214,178,106,0.5)';
    ctx.lineWidth = 1.4;
  }
  rr(ctx, rect.x, rect.y, rect.w, rect.h, 16);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,232,190,0.12)';
  ctx.lineWidth = 1;
  rr(ctx, rect.x + 4, rect.y + 4, rect.w - 8, rect.h - 8, 13);
  ctx.stroke();
  drawCornerFlourish(ctx, rect.x + 7, rect.y + 7, rect.w - 14, rect.h - 14, 14, 'rgba(214,178,106,0.55)', 1.1);

  // 标题
  ctx.font = `700 10.5px ${SANS}`;
  ctx.fillStyle = 'rgba(230,204,152,0.92)';
  const titleW = drawTracked(ctx, LANE_TITLES[lane], cx, rect.y + 20, 2.2, 'center');
  ctx.strokeStyle = 'rgba(214,178,106,0.4)';
  ctx.lineWidth = 1;
  const lineY = rect.y + 16.5;
  ctx.beginPath();
  ctx.moveTo(cx - titleW / 2 - 30, lineY);
  ctx.lineTo(cx - titleW / 2 - 10, lineY);
  ctx.moveTo(cx + titleW / 2 + 10, lineY);
  ctx.lineTo(cx + titleW / 2 + 30, lineY);
  ctx.stroke();
  ctx.fillStyle = 'rgba(214,178,106,0.55)';
  diamondPath(ctx, cx - titleW / 2 - 36, lineY, 2.2);
  ctx.fill();
  diamondPath(ctx, cx + titleW / 2 + 36, lineY, 2.2);
  ctx.fill();

  // 双方总力徽章
  const pInfo = laneTotal(game.players.player.lanes[lane]);
  const aInfo = laneTotal(game.players.ai.lanes[lane]);
  const badgeW = 104;
  const badgeH = 20;
  const badgeY = rect.y + 29;
  const badges = [
    { x: rect.x + 10, text: `DAWN ${pInfo.total}`, owner: 'player', info: pInfo },
    { x: rect.x + rect.w - 10 - badgeW, text: `DUSK ${aInfo.total}`, owner: 'ai', info: aInfo },
  ];
  for (const b of badges) {
    const isDawn = b.owner === 'player';
    const k = pulse && pulse.outcome === b.owner ? Math.sin(Math.PI * pulse.prog) : 0;
    rr(ctx, b.x, badgeY, badgeW, badgeH, badgeH / 2);
    ctx.fillStyle = isDawn
      ? `rgba(232,200,122,${0.14 + 0.2 * k})`
      : `rgba(170,140,255,${0.14 + 0.2 * k})`;
    ctx.fill();
    ctx.strokeStyle = isDawn
      ? `rgba(240,212,140,${0.55 + 0.4 * k})`
      : `rgba(190,166,255,${0.55 + 0.4 * k})`;
    ctx.lineWidth = 1 + 0.8 * k;
    ctx.stroke();
    ctx.font = `700 11.5px ${SANS}`;
    ctx.fillStyle = isDawn ? '#f6df9f' : '#dccdff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(b.text, b.x + badgeW / 2, badgeY + badgeH / 2 + 0.5);
  }

  // 空卡槽虚线框
  for (const side of ['ai', 'player']) {
    const cards = game.players[side].lanes[lane];
    for (let slot = 0; slot < 2; slot += 1) {
      if (cards[slot]) continue;
      const sr = slotRect(lane, side, slot);
      const hot = hasSelection && side === 'player' && (ui.targetLane === lane || ui.hoverLane === lane);
      ctx.save();
      rr(ctx, sr.x, sr.y, sr.w, sr.h, 10);
      ctx.fillStyle = hot ? 'rgba(255,220,150,0.06)' : side === 'player' ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.08)';
      ctx.fill();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = hot ? 'rgba(255,220,150,0.66)' : 'rgba(216,192,138,0.2)';
      ctx.lineWidth = hot ? 1.8 : 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
      // 中央加号
      const mx = sr.x + sr.w / 2;
      const my = sr.y + sr.h / 2;
      ctx.strokeStyle = hot ? 'rgba(255,226,168,0.55)' : 'rgba(216,192,138,0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mx - 9, my);
      ctx.lineTo(mx + 9, my);
      ctx.moveTo(mx, my - 9);
      ctx.lineTo(mx, my + 9);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Dusk Oath 幽灵落点
  if (ui.screen === 'playing' && !game.gameOver && game.oath.items.length > 0) {
    const startIndex = game.phase === 'duskTurn' ? game.oath.cursor : 0;
    const laneGhosts = [];
    for (let i = startIndex; i < game.oath.items.length; i += 1) {
      if (game.oath.items[i].lane === lane) laneGhosts.push(game.oath.items[i]);
    }
    const baseCount = game.players.ai.lanes[lane].length;
    laneGhosts.forEach((item, k) => {
      const slot = baseCount + k;
      if (slot >= 2) return;
      const sr = slotRect(lane, 'ai', slot);
      const pulseA = 0.5 + 0.5 * Math.sin(time * 0.004 + lane * 1.3 + k);
      ctx.save();
      rr(ctx, sr.x, sr.y, sr.w, sr.h, 10);
      ctx.fillStyle = `rgba(150,115,255,${0.1 + 0.05 * pulseA})`;
      ctx.fill();
      ctx.setLineDash([7, 5]);
      ctx.strokeStyle = `rgba(200,172,255,${0.7 + 0.25 * pulseA})`;
      ctx.lineWidth = 1.7;
      ctx.stroke();
      ctx.setLineDash([]);
      const suit = SUITS[item.suit] || SUITS.ember;
      drawSuitEmblem(ctx, item.suit, sr.x + sr.w / 2, sr.y + 58, 15, { fill: suit.color, accent: 'rgba(16,12,40,0.85)' });
      ctx.font = `700 8.5px ${SANS}`;
      ctx.fillStyle = 'rgba(222,206,255,0.9)';
      drawTracked(ctx, 'OATH', sr.x + sr.w / 2, sr.y + 94, 1.8, 'center');
      // 小费用角标
      ctx.beginPath();
      ctx.arc(sr.x + 18, sr.y + 18, 10.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10,10,26,0.9)';
      ctx.fill();
      ctx.strokeStyle = suit.color;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.font = `800 10.5px ${SANS}`;
      ctx.fillStyle = suit.glow;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(item.cost), sr.x + 18, sr.y + 18.5);
      ctx.restore();
    });
  }

  // 场上卡牌
  const hidden = ui.hiddenCards;
  for (const side of ['ai', 'player']) {
    const cards = game.players[side].lanes[lane];
    for (let slot = 0; slot < cards.length; slot += 1) {
      const card = cards[slot];
      if (hidden && hidden.has(card.uid)) continue;
      const sr = slotRect(lane, side, slot);
      let dy = 0;
      if (pulse && pulse.outcome === side) {
        dy = -Math.abs(Math.sin(pulse.prog * Math.PI * 3)) * 10 * (1 - pulse.prog);
      }
      ctx.save();
      ctx.translate(sr.x, sr.y + dy);
      drawCardFace(ctx, card, BOARD_CARD.w, BOARD_CARD.h, {});
      ctx.restore();
    }
  }

  // 共鸣缎带
  for (const side of ['ai', 'player']) {
    const info = laneTotal(game.players[side].lanes[lane]);
    if (!info.resonance) continue;
    const rowY = SANCTUM.slotY[side];
    const rw = 114;
    const rh = 16;
    const rx = cx - rw / 2;
    const ry = rowY - 8;
    ctx.save();
    ctx.shadowColor = 'rgba(255,210,120,0.45)';
    ctx.shadowBlur = 8;
    rr(ctx, rx, ry, rw, rh, rh / 2);
    const rg = ctx.createLinearGradient(0, ry, 0, ry + rh);
    rg.addColorStop(0, '#3a2e18');
    rg.addColorStop(1, '#1d160b');
    ctx.fillStyle = rg;
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(240,208,132,0.9)';
    ctx.lineWidth = 1.2;
    rr(ctx, rx, ry, rw, rh, rh / 2);
    ctx.stroke();
    // 四角星 + 文本
    star4Path(ctx, rx + 12.5, ry + rh / 2, 4.6);
    ctx.fillStyle = '#ffe7a8';
    ctx.fill();
    ctx.font = `800 8px ${SANS}`;
    ctx.fillStyle = '#f8e2a4';
    drawTracked(ctx, `RESONANCE +${RESONANCE_BONUS}`, rx + 20, ry + rh / 2 + 2.9, 0.7, 'left');
  }
}

// ---------------------------------------------------------------- HUD

function drawResolveBar(ctx, x, y, w, h, ratio, owner, flash) {
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,200,122,0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const fillW = Math.max(0, Math.min(w - 3, (w - 3) * clamp(ratio, 0, 1)));
  if (fillW > 1) {
    ctx.save();
    rr(ctx, x + 1.5, y + 1.5, fillW, h - 3, (h - 3) / 2);
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    if (flash > 0.01) {
      g.addColorStop(0, '#ffb0a4');
      g.addColorStop(1, '#ff5f5f');
    } else if (owner === 'player') {
      g.addColorStop(0, '#fbe7a8');
      g.addColorStop(0.6, '#dfb45f');
      g.addColorStop(1, '#b5853a');
    } else {
      g.addColorStop(0, '#e0ceff');
      g.addColorStop(0.6, '#a486ff');
      g.addColorStop(1, '#6f50d8');
    }
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  }
  if (flash > 0.01) {
    rr(ctx, x, y, w, h, h / 2);
    ctx.strokeStyle = `rgba(255,120,110,${0.8 * flash})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

/** 顶部左：Dusk Court 面板 */
function drawDuskResolvePanel(ctx, frame) {
  const { game, anim, time } = frame;
  const r = RECTS.duskPanel;
  const p = game.players.ai;
  const flash = clamp(1 - (time - anim.resolveHit.ai) / 380, 0, 1);

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  const bg = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  bg.addColorStop(0, 'rgba(24,20,52,0.88)');
  bg.addColorStop(1, 'rgba(10,12,28,0.88)');
  ctx.fillStyle = bg;
  rr(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = flash > 0.01 ? `rgba(255,130,120,${0.6 + 0.35 * flash})` : 'rgba(176,150,255,0.6)';
  ctx.lineWidth = 1.5;
  rr(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(240,214,150,0.2)';
  ctx.lineWidth = 1;
  rr(ctx, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 11);
  ctx.stroke();

  drawDuskSigil(ctx, r.x + 21, r.y + 21, 11.5);
  ctx.font = `700 9.5px ${SANS}`;
  ctx.fillStyle = '#cdbcf2';
  drawTracked(ctx, 'DUSK · RESOLVE', r.x + 38, r.y + 19, 1.4, 'left');

  const numStr = String(p.resolve);
  ctx.font = `800 36px ${SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = flash > 0.01 ? '#ff9f96' : '#f2e8ff';
  ctx.fillText(numStr, r.x + 16, r.y + 64);
  const numW = ctx.measureText(numStr).width;
  text(ctx, `/${RESOLVE_START}`, r.x + 20 + numW, r.y + 63, `600 12.5px ${SANS}`, 'rgba(222,208,244,0.65)', 'left');

  drawResolveBar(ctx, r.x + 110, r.y + 30, 104, 11, p.resolve / RESOLVE_START, 'ai', flash);
  ctx.font = `700 8px ${SANS}`;
  ctx.fillStyle = 'rgba(206,190,238,0.62)';
  drawTracked(ctx, 'DUSK COURT', r.x + 110, r.y + 62, 1.4, 'left');
  if (flash > 0.01) {
    rr(ctx, r.x, r.y, r.w, r.h, 14);
    ctx.strokeStyle = `rgba(255,120,110,${0.75 * flash})`;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
}

/** 底部左：Dawn Court 面板（Resolve + 条 + Focus 点 + 牌库） */
function drawDawnResolvePanel(ctx, frame) {
  const { game, anim, time } = frame;
  const r = RECTS.dawnPanel;
  const p = game.players.player;
  const flash = clamp(1 - (time - anim.resolveHit.player) / 380, 0, 1);
  const low = p.resolve <= 6;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  const bg = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  bg.addColorStop(0, 'rgba(28,22,14,0.88)');
  bg.addColorStop(1, 'rgba(12,12,20,0.9)');
  ctx.fillStyle = bg;
  rr(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.fill();
  ctx.restore();
  const warn = low ? 0.5 + 0.5 * Math.sin(time * 0.006) : 0;
  ctx.strokeStyle = flash > 0.01 ? `rgba(255,130,120,${0.6 + 0.35 * flash})` : low ? `rgba(255,170,120,${0.55 + 0.35 * warn})` : 'rgba(226,196,122,0.68)';
  ctx.lineWidth = 1.5;
  rr(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(240,214,150,0.18)';
  ctx.lineWidth = 1;
  rr(ctx, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 11);
  ctx.stroke();

  drawDawnSigil(ctx, r.x + 21, r.y + 21, 11.5);
  ctx.font = `700 9px ${SANS}`;
  ctx.fillStyle = '#e2cb96';
  drawTracked(ctx, 'DAWN · RESOLVE', r.x + 38, r.y + 19, 1.2, 'left');

  const numStr = String(p.resolve);
  ctx.font = `800 38px ${SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = flash > 0.01 || low ? '#ffa79b' : '#fbe7ad';
  ctx.fillText(numStr, r.x + 13, r.y + 64);
  const numW = ctx.measureText(numStr).width;
  text(ctx, `/${RESOLVE_START}`, r.x + 17 + numW, r.y + 63, `600 13px ${SANS}`, 'rgba(232,214,178,0.68)', 'left');

  drawResolveBar(ctx, r.x + 100, r.y + 30, 103, 11, p.resolve / RESOLVE_START, 'player', flash);

  // Focus
  ctx.font = `700 9.5px ${SANS}`;
  ctx.fillStyle = '#f0dca8';
  drawTracked(ctx, `FOCUS ${p.focus}/${p.maxFocus}`, r.x + 100, r.y + 62, 0.9, 'left');
  const maxF = Math.max(p.maxFocus, 0);
  for (let i = 0; i < maxF; i += 1) {
    const px = r.x + 105 + i * 13;
    const py = r.y + 77;
    if (i < p.focus) {
      ctx.save();
      ctx.shadowColor = 'rgba(255,214,130,0.8)';
      ctx.shadowBlur = 6;
      const pg = ctx.createRadialGradient(px - 1.5, py - 1.5, 0.5, px, py, 4.6);
      pg.addColorStop(0, '#fff2c4');
      pg.addColorStop(1, '#d09a3f');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(px, py, 4.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(70,44,12,0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, 4.3, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(px, py, 4.1, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(232,200,122,0.38)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }
  if (flash > 0.01) {
    rr(ctx, r.x, r.y, r.w, r.h, 14);
    ctx.strokeStyle = `rgba(255,120,110,${0.75 * flash})`;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
}

/** 回合胶囊徽章 */
function drawRoundBadge(ctx, game) {
  const r = RECTS.roundBadge;
  rr(ctx, r.x, r.y, r.w, r.h, r.h / 2);
  ctx.fillStyle = 'rgba(10,14,28,0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(226,196,122,0.7)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.font = `700 7.5px ${SANS}`;
  ctx.fillStyle = 'rgba(226,196,122,0.85)';
  drawTracked(ctx, 'ROUND', r.x + 13, r.y + 15.5, 1.3, 'left');
  ctx.font = `800 11px ${SANS}`;
  ctx.fillStyle = '#f6ecd6';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`${game.round} / ${ROUND_LIMIT}`, r.x + r.w - 12, r.y + 16.5);
}

/** Dusk 手牌背面扇形 + 旁注（发牌/抽牌飞行途中的牌先隐藏，落位后再显示） */
function drawDuskHand(ctx, game, hiddenSet) {
  const hand = game.players.ai.hand;
  const n = hand.length;
  const cards = duskHandLayout(n);
  cards.forEach((t, i) => {
    const card = hand[i];
    if (hiddenSet && card && hiddenSet.has(card.uid)) return;
    ctx.save();
    ctx.translate(t.pivotX, t.pivotY);
    ctx.rotate(t.rot);
    ctx.translate(-t.w / 2, -t.h);
    drawCardBack(ctx, t.w, t.h);
    ctx.restore();
  });
  if (n === 0) {
    ctx.save();
    rr(ctx, 640 - 60, 44, 120, 54, 10);
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(200,172,255,0.3)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
    text(ctx, 'NO CARDS', 640, 75, `700 8.5px ${SANS}`, 'rgba(210,190,250,0.55)', 'center', 'middle');
  }
  ctx.font = `700 8px ${SANS}`;
  ctx.fillStyle = 'rgba(220,204,178,0.66)';
  drawTracked(ctx, `DUSK HAND · ${n}`, 640, 129.5, 1.6, 'center');
}

/** 牌库堆（双方） */
function drawDeckPile(ctx, owner, count, rect, align) {
  // 堆叠的三层卡背
  for (let k = 2; k >= 0; k -= 1) {
    const ox = k * 1.8;
    const oy = k * 1.6;
    ctx.save();
    ctx.translate(rect.x + ox, rect.y + oy);
    drawCardBack(ctx, rect.w, rect.h);
    ctx.restore();
  }
  // 张数角标
  const bx = rect.x + rect.w - 2;
  const by = rect.y + rect.h - 2;
  ctx.beginPath();
  ctx.arc(bx, by, 9.5, 0, Math.PI * 2);
  ctx.fillStyle = owner === 'player' ? '#2a2114' : '#171233';
  ctx.fill();
  ctx.strokeStyle = owner === 'player' ? 'rgba(240,212,140,0.85)' : 'rgba(196,172,255,0.85)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.font = `800 9.5px ${SANS}`;
  ctx.fillStyle = '#f6ecd6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(count), bx, by + 0.5);
  if (align === 'below') {
    ctx.font = `700 7.5px ${SANS}`;
    ctx.fillStyle = 'rgba(216,196,168,0.62)';
    drawTracked(ctx, 'DECK', rect.x + rect.w / 2, rect.y + rect.h + 11, 1.4, 'center');
  } else {
    ctx.font = `700 7.5px ${SANS}`;
    ctx.fillStyle = 'rgba(226,204,160,0.68)';
    drawTracked(ctx, 'DECK', rect.x + rect.w + 8, rect.y + 18, 1.4, 'left');
    ctx.font = `800 15px ${SANS}`;
    ctx.fillStyle = '#f2e2b8';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(String(count), rect.x + rect.w + 8, rect.y + 36);
  }
}

/** 右上 Dusk's Oath 面板 */
function drawOathPanel(ctx, frame) {
  const { game, ui } = frame;
  const r = RECTS.oathPanel;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 4;
  const bg = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  bg.addColorStop(0, 'rgba(28,19,56,0.9)');
  bg.addColorStop(0.55, 'rgba(14,14,36,0.9)');
  bg.addColorStop(1, 'rgba(10,12,28,0.9)');
  ctx.fillStyle = bg;
  rr(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.fill();
  ctx.restore();
  const border = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  border.addColorStop(0, 'rgba(190,160,255,0.75)');
  border.addColorStop(0.5, 'rgba(226,196,122,0.5)');
  border.addColorStop(1, 'rgba(176,146,255,0.7)');
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.5;
  rr(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(236,212,150,0.2)';
  ctx.lineWidth = 1;
  rr(ctx, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 11);
  ctx.stroke();
  drawCornerFlourish(ctx, r.x + 6, r.y + 6, r.w - 12, r.h - 12, 11, 'rgba(206,184,255,0.55)', 1);

  drawCrescent(ctx, r.x + 22, r.y + 21, 7.5, '#d9c8ff');
  ctx.font = `800 11.5px ${SANS}`;
  ctx.fillStyle = '#f2e9ff';
  const tw = drawTracked(ctx, "DUSK'S OATH", r.x + 36, r.y + 25, 1.6, 'left');
  ctx.font = `700 8px ${SANS}`;
  ctx.fillStyle = 'rgba(232,204,140,0.85)';
  drawTracked(ctx, '· THIS ROUND', r.x + 44 + tw, r.y + 24.5, 1.3, 'left');

  const items = game.oath.items || [];
  if (items.length === 0) {
    text(ctx, 'Dusk holds back.', r.x + 24, r.y + 64, `italic 600 14px ${SERIF}`, 'rgba(232,222,248,0.78)', 'left');
    return;
  }
  const rowStartY = r.y + 53;
  const rowH = 20;
  items.forEach((item, i) => {
    const ry = rowStartY + i * rowH;
    const active = game.phase === 'duskTurn' && game.oath.cursor === i;
    const done = game.phase === 'duskTurn' && game.oath.cursor > i;
    const suit = SUITS[item.suit] || SUITS.ember;
    ctx.save();
    if (active) {
      rr(ctx, r.x + 10, ry - 14, r.w - 20, 19, 8);
      ctx.fillStyle = 'rgba(232,200,122,0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(240,214,150,0.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (done) ctx.globalAlpha = 0.42;
    // 花色圆徽
    const ex = r.x + 25;
    const ey = ry - 5;
    const eg = ctx.createRadialGradient(ex - 3, ey - 3, 1, ex, ey, 9.5);
    eg.addColorStop(0, suit.glow);
    eg.addColorStop(1, suit.color);
    ctx.fillStyle = eg;
    ctx.beginPath();
    ctx.arc(ex, ey, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(16,12,26,0.75)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    drawSuitEmblem(ctx, item.suit, ex, ey, 5.2, { fill: '#15101f', accent: 'rgba(255,255,255,0.5)' });
    // 卡名 → 圣所
    ctx.font = `700 13px ${SANS}`;
    ctx.fillStyle = '#f4ecff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(item.name, r.x + 41, ry);
    const nameW = ctx.measureText(item.name).width;
    ctx.font = `600 12px ${SANS}`;
    ctx.fillStyle = 'rgba(232,200,122,0.92)';
    ctx.fillText('→', r.x + 47 + nameW, ry);
    ctx.font = `700 12.5px ${SANS}`;
    ctx.fillStyle = '#f6df9f';
    ctx.fillText(LANE_NAMES[item.lane], r.x + 62 + nameW, ry);
    ctx.restore();
  });
}

/** 底部右侧 END TURN 按钮 + 顶部小按钮 */
function drawEndTurnButton(ctx, frame) {
  const { ui, game } = frame;
  const r = RECTS.endTurn;
  const enabled = ui.screen === 'playing' && !game.gameOver && game.phase === 'playerTurn' && !ui.helpOpen;
  const hovered = ui.hoverButton === 'endTurn' && enabled;
  ctx.save();
  if (enabled) {
    ctx.shadowColor = hovered ? 'rgba(255,214,130,0.85)' : 'rgba(255,196,100,0.45)';
    ctx.shadowBlur = hovered ? 24 : 14;
    ctx.shadowOffsetY = 3;
    const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
    if (hovered) {
      g.addColorStop(0, '#fff0bd');
      g.addColorStop(0.5, '#f0cc7c');
      g.addColorStop(1, '#c0903c');
    } else {
      g.addColorStop(0, '#f7e0a0');
      g.addColorStop(0.5, '#d9ae5a');
      g.addColorStop(1, '#a6782f');
    }
    ctx.fillStyle = g;
    rr(ctx, r.x, r.y, r.w, r.h, 13);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,244,210,0.85)';
    ctx.lineWidth = 1.5;
    rr(ctx, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 12);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(74,50,16,0.55)';
    ctx.lineWidth = 1;
    rr(ctx, r.x + 5, r.y + 5, r.w - 10, r.h - 10, 9);
    ctx.stroke();
    ctx.font = `800 17px ${SANS}`;
    ctx.fillStyle = '#261a09';
    drawTracked(ctx, 'END TURN', r.x + r.w / 2, r.y + 30, 2.4, 'center');
    ctx.font = `700 8px ${SANS}`;
    ctx.fillStyle = 'rgba(66,46,16,0.78)';
    drawTracked(ctx, 'SPACE', r.x + r.w / 2, r.y + 48, 2, 'center');
    // 两侧小菱形
    ctx.fillStyle = 'rgba(80,54,18,0.65)';
    diamondPath(ctx, r.x + 22, r.y + 24, 3.6);
    ctx.fill();
    diamondPath(ctx, r.x + r.w - 22, r.y + 24, 3.6);
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(28,30,44,0.72)';
    rr(ctx, r.x, r.y, r.w, r.h, 13);
    ctx.fill();
    ctx.strokeStyle = 'rgba(206,192,164,0.22)';
    ctx.lineWidth = 1.3;
    rr(ctx, r.x, r.y, r.w, r.h, 13);
    ctx.stroke();
    ctx.font = `800 17px ${SANS}`;
    ctx.fillStyle = 'rgba(224,212,188,0.4)';
    drawTracked(ctx, 'END TURN', r.x + r.w / 2, r.y + 30, 2.4, 'center');
    ctx.font = `700 8px ${SANS}`;
    ctx.fillStyle = 'rgba(224,212,188,0.28)';
    drawTracked(ctx, 'SPACE', r.x + r.w / 2, r.y + 48, 2, 'center');
    ctx.restore();
  }
}

/** 播放中的小胶囊按钮（规则 / 静音） */
function drawGlassPill(ctx, r, label, hovered, opts = {}) {
  ctx.save();
  rr(ctx, r.x, r.y, r.w, r.h, r.h / 2);
  ctx.fillStyle = hovered ? 'rgba(34,40,64,0.9)' : 'rgba(10,14,28,0.72)';
  ctx.fill();
  ctx.strokeStyle = hovered ? 'rgba(255,224,156,0.85)' : 'rgba(232,200,122,0.36)';
  ctx.lineWidth = hovered ? 1.5 : 1.1;
  ctx.stroke();
  ctx.font = `700 ${opts.fontSize ?? 8.5}px ${SANS}`;
  ctx.fillStyle = hovered ? '#ffeec4' : '#e6d3a4';
  const tw = trackedWidth(ctx, label, opts.spacing ?? 1.1);
  const startX = opts.icon ? r.x + (r.w - tw) / 2 + 7 : r.x + (r.w - tw) / 2;
  drawTracked(ctx, label, startX, r.y + r.h / 2 + 3, opts.spacing ?? 1.1, 'left');
  if (opts.icon === 'mute') {
    drawSpeakerIcon(ctx, r.x + (r.w - tw) / 2 - 10, r.y + r.h / 2, opts.muted);
  } else if (opts.icon === 'help') {
    text(ctx, '?', r.x + (r.w - tw) / 2 - 8, r.y + r.h / 2 + 3.5, `800 11px ${SANS}`, '#e6d3a4', 'center');
  }
  ctx.restore();
}

function drawSpeakerIcon(ctx, cx, cy, muted) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = muted ? 'rgba(220,190,180,0.65)' : '#e6d3a4';
  ctx.beginPath();
  ctx.moveTo(-7, -2.5);
  ctx.lineTo(-3.5, -2.5);
  ctx.lineTo(1, -6);
  ctx.lineTo(1, 6);
  ctx.lineTo(-3.5, 2.5);
  ctx.lineTo(-7, 2.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = muted ? 'rgba(220,190,180,0.65)' : '#e6d3a4';
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'round';
  if (muted) {
    ctx.beginPath();
    ctx.moveTo(3.5, -3.5);
    ctx.lineTo(8.5, 3.5);
    ctx.moveTo(8.5, -3.5);
    ctx.lineTo(3.5, 3.5);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(1.5, 0, 4.5, -0.9, 0.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(1.5, 0, 8, -0.85, 0.85);
    ctx.stroke();
  }
  ctx.restore();
}

// 按 owner 分派到上/下方的 Resolve 面板
function drawResolvePanel(ctx, frame, owner) {
  if (owner === 'ai') drawDuskResolvePanel(ctx, frame);
  else drawDawnResolvePanel(ctx, frame);
}

// ---------------------------------------------------------------- 手牌与提示

function raisedFlagsForRender(ui, count) {
  const flags = new Array(count).fill(false);
  if (ui.selectedHand >= 0 && ui.selectedHand < count) flags[ui.selectedHand] = true;
  if (ui.hoverHand >= 0 && ui.hoverHand < count) flags[ui.hoverHand] = true;
  if (ui.dragging && ui.dragging.handIndex >= 0 && ui.dragging.handIndex < count) {
    flags[ui.dragging.handIndex] = true;
  }
  return flags;
}

function drawHand(ctx, frame) {
  const { ui, game } = frame;
  const hand = game.players.player.hand;
  const n = hand.length;
  if (n === 0) return;
  const flags = raisedFlagsForRender(ui, n);
  const cards = handLayout(n, flags);
  const canAct = ui.screen === 'playing' && !game.gameOver && game.phase === 'playerTurn';
  const focus = game.players.player.focus;
  const anySpace = game.players.player.lanes.some((l) => l.length < 2);
  const hidden = ui.hiddenCards;

  const order = cards.map((_, i) => i).sort((a, b) => (flags[a] ? 1 : 0) - (flags[b] ? 1 : 0) || a - b);
  for (const i of order) {
    const t = cards[i];
    const card = hand[i];
    if (ui.dragging && ui.dragging.handIndex === i) continue;
    if (hidden && hidden.has(card.uid)) continue;
    const playable = canAct && card.cost <= focus && anySpace;
    ctx.save();
    ctx.translate(t.pivotX, t.pivotY);
    ctx.rotate(t.rot);
    if (flags[i]) {
      ctx.save();
      ctx.shadowColor = 'rgba(255,216,132,0.9)';
      ctx.shadowBlur = 26;
      ctx.fillStyle = 'rgba(255,222,150,0.4)';
      rr(ctx, -t.w / 2, -t.h, t.w, t.h, 12);
      ctx.fill();
      ctx.restore();
    }
    ctx.translate(-t.w / 2, -t.h);
    drawCardFace(ctx, card, t.w, t.h, {
      dim: canAct && !playable,
      selected: flags[i],
    });
    ctx.restore();
  }
}

function drawDraggedCard(ctx, frame) {
  const { ui, game } = frame;
  if (!ui.dragging) return;
  const card = game.players.player.hand[ui.dragging.handIndex];
  if (!card) return;
  const x = ui.dragging.x;
  const y = ui.dragging.y;
  const w = HAND_CARD.w;
  const h = HAND_CARD.h;
  const overLane = ui.hoverLane >= 0;
  ctx.save();
  ctx.translate(x, y - 60);
  ctx.rotate(-0.035);
  ctx.globalAlpha = 0.96;
  ctx.save();
  ctx.shadowColor = 'rgba(255,214,130,0.85)';
  ctx.shadowBlur = 30;
  ctx.fillStyle = 'rgba(255,222,150,0.5)';
  rr(ctx, -w / 2, -h / 2, w, h, 12);
  ctx.fill();
  ctx.restore();
  ctx.translate(-w / 2, -h / 2);
  drawCardFace(ctx, card, w, h, { selected: overLane });
  ctx.restore();
}

function drawHintBar(ctx, frame) {
  const { ui, game } = frame;
  if (ui.screen !== 'playing' || game.gameOver) return;
  const raised = ui.hoverHand >= 0 || ui.selectedHand >= 0 || ui.dragging;
  if (raised) return;
  let message = '';
  if (game.phase === 'playerTurn') message = 'Your turn — click a card, then a Sanctum · Space ends turn';
  else if (game.phase === 'duskTurn') message = 'Dusk is answering the oath…';
  else if (game.phase === 'resolve') message = 'Resolving the sanctums…';
  if (!message) return;
  ctx.font = `600 12px ${SANS}`;
  const tw = ctx.measureText(message).width;
  rr(ctx, 640 - tw / 2 - 16, 506, tw + 32, 22, 11);
  ctx.fillStyle = 'rgba(6,10,20,0.74)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,200,122,0.24)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(238,220,178,0.92)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(message, 640, 517.5);
}

function drawToast(ctx, frame) {
  const { ui, anim } = frame;
  if (!ui.toast) return;
  const remain = ui.toast.until - anim.time;
  if (remain <= 0) return;
  const alpha = clamp(remain / 220, 0, 1);
  const jitter = remain > 180 ? Math.sin(anim.time * 0.09) * 3 * ((remain - 180) / 200) : 0;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `800 13.5px ${SANS}`;
  const tw = ctx.measureText(ui.toast.text).width;
  const w = tw + 40;
  rr(ctx, 640 - w / 2 + jitter, 466, w, 30, 15);
  ctx.fillStyle = 'rgba(46,12,16,0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,150,130,0.85)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = '#ffd9cf';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ui.toast.text, 640 + jitter, 481.5);
  ctx.restore();
}

// ---------------------------------------------------------------- 标题界面

function drawTrackedTitle(ctx, str, cx, baseline, spacing, size, stops, yTop, yBottom, glow) {
  ctx.save();
  ctx.font = `700 ${size}px ${SERIF}`;
  const grad = ctx.createLinearGradient(0, yTop, 0, yBottom);
  for (const [stop, color] of stops) grad.addColorStop(stop, color);
  // 柔光
  ctx.save();
  ctx.shadowColor = glow;
  ctx.shadowBlur = 36;
  ctx.fillStyle = 'rgba(255,214,130,0.5)';
  drawTracked(ctx, str, cx, baseline, spacing, 'center');
  ctx.restore();
  // 暗色描边保证对比
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, size * 0.035);
  ctx.strokeStyle = 'rgba(32,18,6,0.62)';
  strokeTracked(ctx, str, cx, baseline, spacing, 'center');
  // 渐变填充
  ctx.fillStyle = grad;
  drawTracked(ctx, str, cx, baseline, spacing, 'center');
  ctx.restore();
}

function drawTitleScreen(ctx, frame) {
  const { ui, anim, time } = frame;

  // 左上小标语
  ctx.font = `700 9px ${SANS}`;
  ctx.fillStyle = 'rgba(222,196,140,0.5)';
  drawTracked(ctx, 'AN ORIGINAL CARD DUEL', 30, 38, 2.2, 'left');

  // 顶部按钮
  drawGlassPill(ctx, TITLE_RECTS.help, 'HOW TO PLAY [H]', ui.hoverButton === 'help', { icon: 'help', fontSize: 8.6, spacing: 1.1 });
  drawGlassPill(ctx, TITLE_RECTS.mute, ui.muted ? 'MUTED [M]' : 'SOUND [M]', ui.hoverButton === 'mute', { icon: 'mute', muted: ui.muted, fontSize: 8.2, spacing: 0.9 });

  // 顶部饰纹
  ctx.save();
  ctx.strokeStyle = 'rgba(226,196,122,0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(430, 52);
  ctx.lineTo(592, 52);
  ctx.moveTo(688, 52);
  ctx.lineTo(850, 52);
  ctx.stroke();
  ctx.fillStyle = 'rgba(238,208,138,0.85)';
  diamondPath(ctx, 418, 52, 4.5);
  ctx.fill();
  diamondPath(ctx, 862, 52, 4.5);
  ctx.fill();
  diamondPath(ctx, 404, 52, 2.6);
  ctx.fill();
  diamondPath(ctx, 876, 52, 2.6);
  ctx.fill();
  drawCrown(ctx, 640, 49, 15, {});
  ctx.restore();

  // 巨幅标题
  drawTrackedTitle(
    ctx,
    'EMBERCROWN',
    640,
    164,
    10,
    88,
    [
      [0, '#fff6cf'],
      [0.35, '#f6d988'],
      [0.68, '#d29c3f'],
      [1, '#93682a'],
    ],
    92,
    172,
    'rgba(255,190,90,0.55)',
  );

  // 副标题
  ctx.font = `700 16px ${SANS}`;
  ctx.fillStyle = 'rgba(236,214,166,0.92)';
  const subW = drawTracked(ctx, 'DUEL OF THE FOUR COURTS', 640, 202, 6, 'center');
  ctx.strokeStyle = 'rgba(226,196,122,0.42)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(640 - subW / 2 - 110, 196);
  ctx.lineTo(640 - subW / 2 - 18, 196);
  ctx.moveTo(640 + subW / 2 + 18, 196);
  ctx.lineTo(640 + subW / 2 + 110, 196);
  ctx.stroke();
  ctx.fillStyle = 'rgba(238,208,138,0.8)';
  diamondPath(ctx, 640 - subW / 2 - 116, 196, 3.6);
  ctx.fill();
  diamondPath(ctx, 640 + subW / 2 + 116, 196, 3.6);
  ctx.fill();

  // 扇形卡牌展示：两张卡背在后，四张不同花色正面卡在前
  const fanGlow = ctx.createRadialGradient(640, 382, 30, 640, 382, 330);
  fanGlow.addColorStop(0, 'rgba(255,206,120,0.17)');
  fanGlow.addColorStop(0.6, 'rgba(120,90,180,0.08)');
  fanGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fanGlow;
  ctx.fillRect(290, 230, 700, 320);

  const backs = [
    { cx: 344, cy: 396, rot: -0.36, w: 118, h: 164 },
    { cx: 936, cy: 396, rot: 0.36, w: 118, h: 164 },
  ];
  backs.forEach((b, i) => {
    const bob = Math.sin(time * 0.0011 + i * 1.7) * 3;
    ctx.save();
    ctx.translate(b.cx, b.cy + bob);
    ctx.rotate(b.rot);
    ctx.globalAlpha = 0.94;
    ctx.translate(-b.w / 2, -b.h / 2);
    drawCardBack(ctx, b.w, b.h);
    ctx.restore();
  });

  const showcase = [
    { cardId: 'crown-of-cinders', cx: 446, cy: 382, rot: -0.2, order: 0 },
    { cardId: 'eye-of-the-tempest', cx: 834, cy: 382, rot: 0.2, order: 1 },
    { cardId: 'wave-warden', cx: 568, cy: 358, rot: -0.055, order: 2 },
    { cardId: 'elder-oakheart', cx: 712, cy: 358, rot: 0.055, order: 3 },
  ];
  showcase.sort((a, b) => a.order - b.order);
  const CW = 148;
  const CH = 202;
  showcase.forEach((s, i) => {
    const def = {
      'crown-of-cinders': { suit: 'ember', name: 'Crown of Cinders', cost: 4, basePower: 7 },
      'wave-warden': { suit: 'tide', name: 'Wave Warden', cost: 3, basePower: 5 },
      'elder-oakheart': { suit: 'thorn', name: 'Elder Oakheart', cost: 4, basePower: 6 },
      'eye-of-the-tempest': { suit: 'gale', name: 'Eye of the Tempest', cost: 4, basePower: 6 },
    }[s.cardId];
    const bob = Math.sin(time * 0.0012 + i * 0.9) * 4.5;
    const wob = Math.sin(time * 0.0009 + i * 1.3) * 0.014;
    ctx.save();
    ctx.translate(s.cx, s.cy + bob);
    ctx.rotate(s.rot + wob);
    ctx.translate(-CW / 2, -CH / 2);
    drawCardFace(ctx, def, CW, CH, {});
    ctx.restore();
  });

  // 主按钮
  const er = TITLE_RECTS.enter;
  const hovered = ui.hoverButton === 'start';
  const pulse = 0.5 + 0.5 * Math.sin(time * 0.004);
  ctx.save();
  ctx.shadowColor = `rgba(255,200,100,${0.45 + 0.3 * pulse})`;
  ctx.shadowBlur = 20 + 10 * pulse + (hovered ? 8 : 0);
  ctx.shadowOffsetY = 4;
  const eg = ctx.createLinearGradient(0, er.y, 0, er.y + er.h);
  if (hovered) {
    eg.addColorStop(0, '#fff3c6');
    eg.addColorStop(0.5, '#f4d488');
    eg.addColorStop(1, '#c8983e');
  } else {
    eg.addColorStop(0, '#fae6ab');
    eg.addColorStop(0.5, '#dfb55f');
    eg.addColorStop(1, '#ad7e32');
  }
  ctx.fillStyle = eg;
  rr(ctx, er.x, er.y, er.w, er.h, 14);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,246,214,0.9)';
  ctx.lineWidth = 1.6;
  rr(ctx, er.x + 1, er.y + 1, er.w - 2, er.h - 2, 13);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(76,50,14,0.55)';
  ctx.lineWidth = 1;
  rr(ctx, er.x + 5, er.y + 5, er.w - 10, er.h - 10, 10);
  ctx.stroke();
  ctx.font = `800 19px ${SANS}`;
  ctx.fillStyle = '#261a08';
  drawTracked(ctx, 'ENTER THE DUEL', er.x + er.w / 2, er.y + 36, 3, 'center');
  ctx.fillStyle = 'rgba(78,54,18,0.75)';
  diamondPath(ctx, er.x + 26, er.y + 29, 4);
  ctx.fill();
  diamondPath(ctx, er.x + er.w - 26, er.y + 29, 4);
  ctx.fill();

  text(ctx, 'Click or press Enter', 640, 634, `italic 600 12.5px ${SERIF}`, 'rgba(234,216,180,0.82)', 'center');

  // 分隔饰线
  ctx.strokeStyle = 'rgba(226,196,122,0.3)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(120, 646);
  ctx.lineTo(610, 646);
  ctx.moveTo(670, 646);
  ctx.lineTo(1160, 646);
  ctx.stroke();
  ctx.fillStyle = 'rgba(238,208,138,0.7)';
  diamondPath(ctx, 640, 646, 4);
  ctx.fill();

  // 底部四花色图例
  const legend = [
    { suit: 'ember', ability: '+1 power per rival here' },
    { suit: 'tide', ability: 'heal 1 Resolve on play' },
    { suit: 'thorn', ability: '+1 power per other Thorn' },
    { suit: 'gale', ability: 'draw 1 card on play' },
  ];
  legend.forEach((item, i) => {
    const x = 126 + i * 258;
    const y = 660;
    const w = 246;
    const h = 44;
    rr(ctx, x, y, w, h, 10);
    ctx.fillStyle = 'rgba(8,12,26,0.55)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(214,178,106,0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();
    const suit = SUITS[item.suit];
    const ex = x + 24;
    const ey = y + h / 2;
    const eg = ctx.createRadialGradient(ex - 4, ey - 4, 1, ex, ey, 15);
    eg.addColorStop(0, suit.glow);
    eg.addColorStop(1, suit.color);
    ctx.fillStyle = eg;
    ctx.beginPath();
    ctx.arc(ex, ey, 14.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(12,10,20,0.7)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    drawSuitEmblem(ctx, item.suit, ex, ey, 8.6, { fill: '#14101c', accent: 'rgba(255,255,255,0.45)' });
    text(ctx, suit.name, x + 46, y + 19, `700 14px ${SERIF}`, '#f6e8c6', 'left');
    text(ctx, item.ability, x + 46, y + 34, `500 9.4px ${SANS}`, 'rgba(226,214,188,0.72)', 'left');
  });

  // 底部操作说明
  ctx.font = `600 9.5px ${SANS}`;
  ctx.fillStyle = 'rgba(214,200,172,0.62)';
  drawTracked(
    ctx,
    'Mouse + Keyboard · 1–7 pick · ←→ or A/D sanctum · Q/W/E or Enter play · Space end turn · H rules · M mute',
    640,
    716,
    0.4,
    'center',
  );
}

// ---------------------------------------------------------------- 覆盖层

function drawDim(ctx, stops) {
  const g = ctx.createRadialGradient(640, 330, 60, 640, 330, 760);
  for (const [stop, color] of stops) g.addColorStop(stop, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

function drawButton(ctx, r, label, opts = {}) {
  const hovered = opts.hovered;
  const palette = opts.palette ?? 'gold';
  ctx.save();
  ctx.shadowColor = opts.glow ?? 'rgba(255,200,100,0.4)';
  ctx.shadowBlur = hovered ? 22 : 12;
  ctx.shadowOffsetY = 3;
  const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  if (palette === 'gold') {
    g.addColorStop(0, hovered ? '#fff3c6' : '#f7e0a0');
    g.addColorStop(0.5, hovered ? '#f4d488' : '#d9ae5a');
    g.addColorStop(1, hovered ? '#c8983e' : '#a6782f');
  } else if (palette === 'rose') {
    g.addColorStop(0, hovered ? '#f6e4e5' : '#e3cdd0');
    g.addColorStop(0.5, hovered ? '#cf9299' : '#b37881');
    g.addColorStop(1, hovered ? '#9c5b65' : '#7c4852');
  } else {
    g.addColorStop(0, hovered ? 'rgba(48,54,84,0.95)' : 'rgba(22,26,46,0.92)');
    g.addColorStop(1, hovered ? 'rgba(28,32,58,0.95)' : 'rgba(12,15,30,0.92)');
  }
  ctx.fillStyle = g;
  rr(ctx, r.x, r.y, r.w, r.h, opts.radius ?? 12);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = palette === 'dark' ? (hovered ? 'rgba(255,228,164,0.9)' : 'rgba(232,200,122,0.55)') : 'rgba(255,246,214,0.85)';
  ctx.lineWidth = 1.4;
  rr(ctx, r.x + 0.7, r.y + 0.7, r.w - 1.4, r.h - 1.4, (opts.radius ?? 12) - 0.7);
  ctx.stroke();
  ctx.font = opts.font ?? `800 14px ${SANS}`;
  ctx.fillStyle = palette === 'dark' ? '#f2e3ba' : '#261a0c';
  drawTracked(ctx, label, r.x + r.w / 2, r.y + r.h / 2 + (opts.fontSize ?? 14) * 0.36, opts.spacing ?? 1.8, 'center');
}

function drawStatBoxes(ctx, game, boxes, tone) {
  const labels = ['FINAL RESOLVE', 'ROUNDS', 'CARDS PLAYED'];
  const values = [
    `${game.players.player.resolve} — ${game.players.ai.resolve}`,
    String(game.round),
    String(game.stats.cardsPlayed.player),
  ];
  boxes.forEach((b, i) => {
    rr(ctx, b.x, b.y, b.w, b.h, 12);
    ctx.fillStyle = tone === 'victory' ? 'rgba(18,20,34,0.82)' : 'rgba(14,15,26,0.84)';
    ctx.fill();
    ctx.strokeStyle = tone === 'victory' ? 'rgba(232,200,122,0.6)' : 'rgba(196,150,160,0.55)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.strokeStyle = tone === 'victory' ? 'rgba(232,200,122,0.18)' : 'rgba(196,150,160,0.16)';
    ctx.lineWidth = 1;
    rr(ctx, b.x + 4, b.y + 4, b.w - 8, b.h - 8, 9);
    ctx.stroke();
    ctx.font = `700 8.5px ${SANS}`;
    ctx.fillStyle = tone === 'victory' ? '#d9bd84' : '#c9a9ac';
    drawTracked(ctx, labels[i], b.x + b.w / 2, b.y + 26, 1.6, 'center');
    ctx.font = `800 27px ${SANS}`;
    ctx.fillStyle = tone === 'victory' ? '#fbeccb' : '#f2e6e6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(values[i], b.x + b.w / 2, b.y + 64);
  });
}

function drawLaurel(ctx, cx, cy, radius, side, color) {
  // 侧边月桂枝：主弧 + 交替叶片
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(side, 1);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(-radius * 0.15, 0, radius, Math.PI * 0.62, Math.PI * 1.06);
  ctx.stroke();
  for (let i = 0; i < 7; i += 1) {
    const t = i / 6;
    const ang = Math.PI * (0.66 + 0.38 * t);
    const px = -radius * 0.15 + Math.cos(ang) * radius;
    const py = Math.sin(ang) * radius;
    const leafAng = ang + Math.PI / 2 + (i % 2 === 0 ? 0.55 : -0.55);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(leafAng);
    ctx.beginPath();
    ctx.ellipse(0, 0, 8.5, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawVictoryOverlay(ctx, frame) {
  const { ui, game, time } = frame;
  drawDim(ctx, [
    [0, 'rgba(22,16,8,0.6)'],
    [0.55, 'rgba(8,8,14,0.8)'],
    [1, 'rgba(3,4,9,0.92)'],
  ]);

  // 中央金辉与旋转光束
  ctx.save();
  const glow = ctx.createRadialGradient(640, 250, 20, 640, 250, 460);
  glow.addColorStop(0, 'rgba(255,214,130,0.22)');
  glow.addColorStop(0.5, 'rgba(255,190,90,0.08)');
  glow.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.translate(640, 250);
  ctx.rotate(time * 0.00004);
  for (let i = 0; i < 14; i += 1) {
    ctx.rotate((Math.PI * 2) / 14);
    const rg = ctx.createLinearGradient(0, 0, 560, 0);
    rg.addColorStop(0, 'rgba(255,222,150,0.11)');
    rg.addColorStop(1, 'rgba(255,222,150,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(560, -30);
    ctx.lineTo(560, 30);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 顶部王冠与月桂
  drawLaurel(ctx, 590, 96, 46, -1, 'rgba(232,200,122,0.65)');
  drawLaurel(ctx, 690, 96, 46, 1, 'rgba(232,200,122,0.65)');
  ctx.save();
  ctx.shadowColor = 'rgba(255,206,120,0.7)';
  ctx.shadowBlur = 22;
  drawCrown(ctx, 640, 92, 22, { gem: '#7d4be0' });
  ctx.restore();

  drawTrackedTitle(
    ctx,
    'VICTORY',
    640,
    218,
    11,
    86,
    [
      [0, '#fff7d6'],
      [0.35, '#f8da88'],
      [0.68, '#d49f42'],
      [1, '#9a6a28'],
    ],
    150,
    226,
    'rgba(255,196,96,0.65)',
  );

  text(ctx, 'Dawn Court claims the Embercrown', 640, 254, `italic 600 20px ${SERIF}`, '#f3e2b8', 'center');

  drawStatBoxes(ctx, game, OVERLAY_RECTS.statBoxes, 'victory');
  drawButton(ctx, OVERLAY_RECTS.playAgain, 'PLAY AGAIN [R]', {
    hovered: ui.hoverButton === 'playAgain',
    palette: 'gold',
    spacing: 2,
  });
  drawButton(ctx, OVERLAY_RECTS.title, 'TITLE [T]', {
    hovered: ui.hoverButton === 'title',
    palette: 'dark',
    spacing: 1.6,
  });
  ctx.font = `600 10px ${SANS}`;
  ctx.fillStyle = 'rgba(236,220,184,0.62)';
  drawTracked(ctx, 'Press R to duel again · T for the title screen', 640, 474, 0.8, 'center');
}

function drawDefeatOverlay(ctx, frame) {
  const { ui, game, time } = frame;
  drawDim(ctx, [
    [0, 'rgba(10,10,16,0.62)'],
    [0.6, 'rgba(6,6,12,0.84)'],
    [1, 'rgba(2,3,7,0.94)'],
  ]);

  // 冷雾
  const mist = ctx.createLinearGradient(0, 60, 0, 420);
  mist.addColorStop(0, 'rgba(120,130,160,0.08)');
  mist.addColorStop(0.6, 'rgba(90,100,140,0.03)');
  mist.addColorStop(1, 'rgba(90,100,140,0)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, 0, VIEW_W, 460);

  // 顶部 Dusk 徽记与冷银饰线
  ctx.save();
  ctx.strokeStyle = 'rgba(196,170,190,0.4)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(438, 94);
  ctx.lineTo(594, 94);
  ctx.moveTo(686, 94);
  ctx.lineTo(842, 94);
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.shadowColor = 'rgba(160,130,220,0.55)';
  ctx.shadowBlur = 20;
  ctx.beginPath();
  ctx.arc(640, 94, 24, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(22,16,46,0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(206,186,250,0.75)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
  drawCrescent(ctx, 641, 94, 13, '#ddd0ff');
  star4Path(ctx, 650, 85, 4.5);
  ctx.fillStyle = '#fff3d0';
  ctx.fill();

  drawTrackedTitle(
    ctx,
    'DEFEAT',
    640,
    218,
    12,
    86,
    [
      [0, '#f6e7e7'],
      [0.35, '#dca2a4'],
      [0.68, '#ab4d55'],
      [1, '#6e2a33'],
    ],
    150,
    226,
    'rgba(190,90,100,0.5)',
  );

  text(ctx, 'The Dusk Court takes the crown', 640, 254, `italic 600 20px ${SERIF}`, '#e8d2d3', 'center');

  drawStatBoxes(ctx, game, OVERLAY_RECTS.statBoxes, 'defeat');
  drawButton(ctx, OVERLAY_RECTS.playAgain, 'DUEL AGAIN [R]', {
    hovered: ui.hoverButton === 'playAgain',
    palette: 'rose',
    spacing: 1.8,
    glow: 'rgba(190,120,130,0.45)',
  });
  drawButton(ctx, OVERLAY_RECTS.title, 'TITLE [T]', {
    hovered: ui.hoverButton === 'title',
    palette: 'dark',
    spacing: 1.6,
  });
  ctx.font = `600 10px ${SANS}`;
  ctx.fillStyle = 'rgba(214,204,210,0.58)';
  drawTracked(ctx, 'Press R to duel again · T for the title screen', 640, 474, 0.8, 'center');

  // 底部隐约的冷光
  const cold = ctx.createRadialGradient(640, 720, 20, 640, 720, 420);
  cold.addColorStop(0, 'rgba(120,130,180,0.1)');
  cold.addColorStop(1, 'rgba(120,130,180,0)');
  ctx.fillStyle = cold;
  ctx.fillRect(0, 420, VIEW_W, 300);
}

function drawHelpSection(ctx, x, y, width, heading, body) {
  ctx.font = `800 10.5px ${SANS}`;
  ctx.fillStyle = '#f0d796';
  drawTracked(ctx, heading, x, y, 2, 'left');
  // 小菱形
  ctx.fillStyle = 'rgba(240,215,150,0.8)';
  diamondPath(ctx, x - 10, y - 4, 3);
  ctx.fill();
  ctx.font = `500 11.6px ${SANS}`;
  ctx.fillStyle = '#ded4c0';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const lines = wrapText(ctx, body, width);
  let ly = y + 18;
  for (const line of lines) {
    ctx.fillText(line, x, ly);
    ly += 15.4;
  }
  return ly + 8;
}

function drawKeyCap(ctx, x, y, key, color = '#f0d796') {
  ctx.font = `800 9.5px ${SANS}`;
  const w = Math.max(22, ctx.measureText(key).width + 14);
  rr(ctx, x, y - 12, w, 18, 5);
  ctx.fillStyle = 'rgba(40,44,70,0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,200,122,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(key, x + w / 2, y - 2.4);
  ctx.textBaseline = 'alphabetic';
  return w;
}

function drawHelpOverlay(ctx, frame) {
  const { ui } = frame;
  ctx.save();
  ctx.fillStyle = 'rgba(4,6,14,0.8)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  const p = HELP_RECTS.panel;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 10;
  const bg = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
  bg.addColorStop(0, '#17203a');
  bg.addColorStop(0.45, '#101830');
  bg.addColorStop(1, '#0b1122');
  ctx.fillStyle = bg;
  rr(ctx, p.x, p.y, p.w, p.h, 18);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(226,196,122,0.82)';
  ctx.lineWidth = 1.8;
  rr(ctx, p.x, p.y, p.w, p.h, 18);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(232,200,122,0.24)';
  ctx.lineWidth = 1;
  rr(ctx, p.x + 6, p.y + 6, p.w - 12, p.h - 12, 13);
  ctx.stroke();
  drawCornerFlourish(ctx, p.x + 10, p.y + 10, p.w - 20, p.h - 20, 18, 'rgba(232,200,122,0.6)', 1.2);

  // 标题
  drawCrown(ctx, 640, 66, 12, {});
  text(ctx, 'HOW TO PLAY', 640, 100, `700 27px ${SERIF}`, '#f6e2ac', 'center');
  ctx.font = `700 9px ${SANS}`;
  ctx.fillStyle = 'rgba(226,200,150,0.72)';
  drawTracked(ctx, 'EMBERCROWN · DUEL OF THE FOUR COURTS', 640, 116, 2.4, 'center');
  ctx.strokeStyle = 'rgba(226,196,122,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(280, 128);
  ctx.lineTo(620, 128);
  ctx.moveTo(660, 128);
  ctx.lineTo(1000, 128);
  ctx.stroke();
  ctx.fillStyle = 'rgba(240,210,140,0.8)';
  diamondPath(ctx, 640, 128, 4);
  ctx.fill();

  // 左列：规则
  const lx = 290;
  const lw = 334;
  let ly = 152;
  ly = drawHelpSection(
    ctx,
    lx,
    ly,
    lw,
    'THE DUEL',
    'You lead the Dawn Court against the Dusk Court. Both begin with 20 Resolve — drop your rival to 0 before you fall.',
  );
  ly = drawHelpSection(
    ctx,
    lx,
    ly,
    lw,
    'FOCUS & SANCTUMS',
    'Focus refills every round: 3 in rounds 1–3, then 4, 5 and 6 from round 10. Spend it to place cards into West, Heart or East — at most 2 of yours in each Sanctum.',
  );
  ly = drawHelpSection(
    ctx,
    lx,
    ly,
    lw,
    'RESOLVING THE ROUND',
    'End your turn; Dusk plays the Oath it revealed. In each Sanctum the higher total power deals 2 damage to the rival. Ties do nothing. Two cards of the same suit in one Sanctum add Resonance +2.',
  );
  ly = drawHelpSection(
    ctx,
    lx,
    ly,
    lw,
    'READING THE OATH',
    'Each round Dusk reveals up to 3 plays at the top right. Purple ghost slots show where they will land — outpower them, block them or ignore them.',
  );
  drawHelpSection(
    ctx,
    lx,
    ly,
    lw,
    'WINNING THE DUEL',
    'Reaching 0 Resolve loses at once. If both fall together, or round 12 ends level, the higher board power wins; a perfect tie goes to Dawn.',
  );

  // 右列：四花色能力
  const rx = 672;
  const rw = 320;
  ctx.font = `800 10.5px ${SANS}`;
  ctx.fillStyle = '#f0d796';
  drawTracked(ctx, 'THE FOUR COURTS', rx, 152, 2, 'left');
  ctx.fillStyle = 'rgba(240,215,150,0.8)';
  diamondPath(ctx, rx - 10, 148, 3);
  ctx.fill();

  const rules = [
    ['ember', 'Ember — +1 power for each rival card already in this Sanctum.'],
    ['tide', 'Tide — heal 1 Resolve on play, never above 20.'],
    ['thorn', 'Thorn — +1 power for each other Thorn you control on the board.'],
    ['gale', 'Gale — draw 1 card on play (hand under 7, deck not empty).'],
  ];
  let ry = 184;
  for (const [suitId, rule] of rules) {
    const suit = SUITS[suitId];
    const cx = rx + 16;
    const cy = ry - 4;
    const g = ctx.createRadialGradient(cx - 4, cy - 4, 1, cx, cy, 15);
    g.addColorStop(0, suit.glow);
    g.addColorStop(1, suit.color);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 14.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(12,10,20,0.7)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    drawSuitEmblem(ctx, suitId, cx, cy, 8.6, { fill: '#14101c', accent: 'rgba(255,255,255,0.45)' });
    text(ctx, suit.name, rx + 40, ry + 1, `700 15px ${SERIF}`, '#f6e8c6', 'left');
    ctx.font = `500 11px ${SANS}`;
    ctx.fillStyle = '#d6ccb8';
    const lines = wrapText(ctx, rule, rw - 40);
    let ty = ry + 16.5;
    for (const line of lines) {
      ctx.fillText(line, rx + 40, ty);
      ty += 14.2;
    }
    ry = Math.max(ty + 7, ry + 46);
  }

  // 操作键位
  const cy0 = 432;
  ctx.font = `800 10.5px ${SANS}`;
  ctx.fillStyle = '#f0d796';
  drawTracked(ctx, 'CONTROLS', rx, cy0, 2, 'left');
  ctx.fillStyle = 'rgba(240,215,150,0.8)';
  diamondPath(ctx, rx - 10, cy0 - 4, 3);
  ctx.fill();
  const keys = [
    ['1–7', 'Select a card in hand'],
    ['← → / A D', 'Choose a Sanctum (Q W E jump)'],
    ['Enter', 'Play selected card into target'],
    ['Mouse', 'Click card then Sanctum, or drag'],
    ['Space', 'End your turn'],
    ['Esc', 'Deselect / close'],
    ['H · M', 'This guide · mute sound'],
    ['R · T', 'New duel · title screen'],
  ];
  let ky = cy0 + 25;
  for (const [key, desc] of keys) {
    drawKeyCap(ctx, rx, ky, key);
    ctx.font = `500 11.5px ${SANS}`;
    ctx.fillStyle = '#d8cfbd';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(desc, rx + 104, ky);
    ky += 19;
  }

  // 关闭按钮
  drawButton(ctx, HELP_RECTS.close, 'CLOSE [H]', {
    hovered: ui.hoverButton === 'closeHelp',
    palette: 'gold',
    spacing: 2,
    font: `800 12px ${SANS}`,
    radius: 10,
  });
  ctx.restore();
}

// ---------------------------------------------------------------- 动画绘制

function drawEmbers(ctx, anim, alphaScale = 1) {
  if (!anim || anim.embers.length === 0) return;
  ctx.save();
  for (const e of anim.embers) {
    const ratio = clamp(e.life / e.maxLife, 0, 1);
    const alpha = Math.pow(Math.sin(Math.PI * ratio), 0.8) * 0.75 * alphaScale;
    if (alpha <= 0.01) continue;
    const col = e.hue === 'ember' ? '255,150,80' : '255,214,140';
    ctx.fillStyle = `rgba(${col},${alpha * 0.22})`;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.size * 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(${col},${alpha})`;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawFlying(ctx, anim) {
  if (!anim) return;
  for (const f of anim.flying) {
    const s = sampleFlight(f, anim.time);
    if (!s) continue;
    ctx.save();
    ctx.translate(s.x + s.w / 2, s.y + s.h / 2);
    ctx.rotate(s.rot);
    ctx.scale(s.scaleX, 1);
    ctx.translate(-s.w / 2, -s.h / 2);
    if (s.showFront && f.card) drawCardFace(ctx, f.card, s.w, s.h, {});
    else drawCardBack(ctx, s.w, s.h);
    ctx.restore();
  }
}

function drawBursts(ctx, anim) {
  if (!anim) return;
  for (const p of anim.bursts) {
    const ratio = clamp(p.life / p.maxLife, 0, 1);
    const alpha = Math.min(1, ratio * 1.4);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (p.shape === 'diamond') {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      star4Path(ctx, 0, 0, p.size * 2.2);
      ctx.fillStyle = p.color;
      ctx.fill();
    } else {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha * 0.28;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawFloatTexts(ctx, anim) {
  if (!anim) return;
  for (const t of anim.floatTexts) {
    const raw = (anim.time - t.start) / t.duration;
    if (raw < 0) continue;
    const p = clamp(raw, 0, 1);
    const alpha = raw < 0.68 ? 1 : clamp(1 - (raw - 0.68) / 0.32, 0, 1);
    const rise = easeOutCubic(p) * t.rise;
    const pop = p < 0.18 ? easeOutCubic(p / 0.18) * 1.12 : 1.12 - 0.12 * clamp((p - 0.18) / 0.25, 0, 1);
    const size = t.size * pop;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `${t.weight} ${size}px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, size * 0.18);
    ctx.strokeStyle = t.outline;
    ctx.strokeText(t.text, t.x, t.y - rise);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x, t.y - rise);
    ctx.restore();
  }
}

function drawConfetti(ctx, anim, time) {
  if (!anim) return;
  for (const c of anim.confetti) {
    const p = c.life / c.maxLife;
    if (p <= 0 || p >= 1) continue;
    const alpha = clamp(p / 0.06, 0, 1) * clamp((1 - p) / 0.16, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rot);
    ctx.fillStyle = c.color;
    if (c.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, c.w * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const squash = 0.42 + 0.58 * Math.abs(Math.sin(time * 0.004 + c.phase));
      ctx.scale(squash, 1);
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
    }
    ctx.restore();
  }
}

function drawAsh(ctx, anim) {
  if (!anim) return;
  for (const a of anim.ash) {
    const ratio = clamp(a.life / a.maxLife, 0, 1);
    const alpha = Math.pow(Math.sin(Math.PI * ratio), 0.7) * 0.72;
    if (alpha <= 0.01) continue;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(a.x, a.y);
    ctx.rotate(a.rot);
    ctx.fillStyle = `rgba(206,204,214,${0.85 * a.shade})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, a.size * 1.5, a.size * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255,190,150,${0.35 * a.shade})`;
    ctx.beginPath();
    ctx.arc(0, 0, a.size * 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ---------------------------------------------------------------- 桌面总装

function drawTable(ctx, frame) {
  const { ui, game, anim, time } = frame;
  drawEmbers(ctx, anim, 0.55);

  for (let lane = 0; lane < LANE_COUNT; lane += 1) {
    drawSanctum(ctx, lane, frame);
  }

  drawResolvePanel(ctx, frame, 'ai');
  drawRoundBadge(ctx, game);
  drawDuskHand(ctx, game, ui.hiddenCards);
  drawDeckPile(ctx, 'ai', game.players.ai.deck.length, RECTS.duskDeck, 'below');
  drawOathPanel(ctx, frame);
  drawResolvePanel(ctx, frame, 'player');
  drawDeckPile(ctx, 'player', game.players.player.deck.length, RECTS.dawnDeck, 'right');
  drawEndTurnButton(ctx, frame);
  drawGlassPill(ctx, RECTS.helpBtn, 'HOW TO PLAY [H]', ui.hoverButton === 'help', { icon: 'help', fontSize: 7.9, spacing: 0.9 });
  drawGlassPill(ctx, RECTS.muteBtn, ui.muted ? 'MUTED [M]' : 'SOUND [M]', ui.hoverButton === 'mute', {
    icon: 'mute',
    muted: ui.muted,
    fontSize: 7.6,
    spacing: 0.8,
  });

  drawHand(ctx, frame);
  drawDraggedCard(ctx, frame);
  drawHintBar(ctx, frame);
}

// ---------------------------------------------------------------- 渲染器入口

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let view = computeView(VIEW_W, VIEW_H);
  let dpr = 1;
  let cssW = VIEW_W;
  let cssH = VIEW_H;
  let backdrop = null;

  function buildBackdrop() {
    backdrop = document.createElement('canvas');
    backdrop.width = VIEW_W * 2;
    backdrop.height = VIEW_H * 2;
    const bctx = backdrop.getContext('2d');
    bctx.scale(2, 2);
    paintBackdrop(bctx);
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cssW = Math.max(1, canvas.clientWidth || window.innerWidth || VIEW_W);
    cssH = Math.max(1, canvas.clientHeight || window.innerHeight || VIEW_H);
    const bw = Math.round(cssW * dpr);
    const bh = Math.round(cssH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    view = computeView(cssW, cssH);
  }

  resize();
  buildBackdrop();

  function render(frame) {
    resize();
    const anim = frame.anim;
    const ui = frame.ui;
    const game = frame.game;
    const time = anim ? anim.time : 0;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#05070d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const s = view.scale * dpr;
    const ox = view.offsetX * dpr;
    const oy = view.offsetY * dpr;
    ctx.setTransform(s, 0, 0, s, ox, oy);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, VIEW_W, VIEW_H);
    ctx.clip();

    const shake = anim ? anim.shakeOffset() : { x: 0, y: 0 };
    ctx.translate(shake.x, shake.y);

    if (backdrop) ctx.drawImage(backdrop, 0, 0, VIEW_W, VIEW_H);

    // 把统一的时间戳放进 frame，所有子绘制函数都读 frame.time（场景模式/实时模式一致）
    const timed = { ...frame, time };

    if (ui.screen === 'title') {
      drawEmbers(ctx, anim, 1);
      drawTitleScreen(ctx, timed);
      drawBursts(ctx, anim);
      if (ui.helpOpen) drawHelpOverlay(ctx, timed);
      ctx.restore();
      return;
    }

    drawTable(ctx, timed);
    drawFlying(ctx, anim);

    const showOverlay = ui.screen === 'gameover' && game && game.gameOver;
    if (showOverlay) {
      if (game.winner === 'player') drawVictoryOverlay(ctx, timed);
      else drawDefeatOverlay(ctx, timed);
    }

    drawBursts(ctx, anim);
    drawFloatTexts(ctx, anim);
    if (showOverlay) {
      drawConfetti(ctx, anim, time);
      drawAsh(ctx, anim);
    }
    drawToast(ctx, timed);
    if (ui.helpOpen) drawHelpOverlay(ctx, timed);

    ctx.restore();
  }

  return {
    render,
    resize,
    getView: () => ({ ...view, dpr, cssW, cssH }),
    canvas,
  };
}

export { drawCardFace, drawCardBack, drawSuitEmblem, drawCrown };
