// 动画与粒子：飞牌、翻面、飘字、屏幕震动、圣所脉冲、环境余烬、胜利彩带与失败灰烬，
// 以及按毫秒调度的 timeline（供 controller 驱动 Dusk 出牌与逐圣所结算）。
// 本模块只维护数据与曲线，不直接绘制；render.js 读取这些列表并画到 Canvas 上。
// 所有随机都使用注入的 seeded rng，保证 ?scene= 截图逐帧确定。

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

export function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

export function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** 采样一张飞行中的卡牌，返回绘制参数；尚未起飞返回 null。 */
export function sampleFlight(flight, time) {
  const raw = (time - flight.start) / flight.duration;
  if (raw < 0) return null;
  const u = clamp01(raw);
  const e = easeInOutCubic(u);
  const from = flight.from;
  const to = flight.to;
  const fromCx = from.x + from.w / 2;
  const fromCy = from.y + from.h / 2;
  const toCx = to.x + to.w / 2;
  const toCy = to.y + to.h / 2;
  const w = lerp(from.w, to.w, e);
  const h = lerp(from.h, to.h, e);
  const cx = lerp(fromCx, toCx, e);
  const cy = lerp(fromCy, toCy, e) - Math.sin(Math.PI * u) * flight.arc;
  const rot = lerp(from.rot ?? 0, to.rot ?? 0, e) + Math.sin(Math.PI * u) * flight.swirl;
  const scale = 0.88 + 0.12 * easeOutBack(u);
  let showFront = flight.kind === 'front';
  let scaleX = 1;
  if (flight.kind === 'flip') {
    const theta = u * Math.PI;
    showFront = theta >= Math.PI / 2;
    scaleX = Math.max(0.06, Math.abs(Math.cos(theta)));
  } else if (flight.kind === 'back') {
    showFront = false;
  }
  const sw = w * scale;
  const sh = h * scale;
  return {
    x: cx - sw / 2,
    y: cy - sh / 2,
    w: sw,
    h: sh,
    rot,
    showFront,
    scaleX,
    u,
  };
}

/**
 * 创建动画器。
 * @param {{ rng: () => number }} options
 */
export function createAnimator({ rng }) {
  const anim = {
    rng,
    time: 0,
    ambientMode: null, // 'title' | 'playing' | null

    timeline: [],
    timelineSeq: 1,
    flying: [],
    floatTexts: [],
    bursts: [],
    embers: [],
    confetti: [],
    ash: [],
    lanePulses: [],
    resolveHit: { player: -99999, ai: -99999 },
    shake: { amp: 0, start: -99999, duration: 1 },
    emberTimer: 0,
  };

  function rand() {
    return anim.rng ? anim.rng() : 0.5;
  }

  function randRange(lo, hi) {
    return lo + (hi - lo) * rand();
  }

  /** 在当前时间之后 delayMs 毫秒执行 fn。 */
  anim.schedule = function schedule(delayMs, fn) {
    anim.timeline.push({ at: anim.time + Math.max(0, delayMs), fn, seq: anim.timelineSeq++ });
  };

  anim.clearTimeline = function clearTimeline() {
    anim.timeline.length = 0;
  };

  anim.pendingTimeline = function pendingTimeline() {
    return anim.timeline.length > 0;
  };

  anim.reset = function reset() {
    anim.timeline.length = 0;
    anim.flying.length = 0;
    anim.floatTexts.length = 0;
    anim.bursts.length = 0;
    anim.embers.length = 0;
    anim.confetti.length = 0;
    anim.ash.length = 0;
    anim.lanePulses.length = 0;
    anim.resolveHit.player = -99999;
    anim.resolveHit.ai = -99999;
    anim.shake.amp = 0;
    anim.shake.start = -99999;
    anim.time = 0;
    anim.emberTimer = 0;
  };

  // ---------- 飞牌 ----------

  /**
   * 启动一张飞牌。
   * @param {object} opts { card, kind:'front'|'back'|'flip', from:{x,y,w,h,rot?}, to:{x,y,w,h,rot?}, delay, duration, arc, swirl, onDone, owner }
   */
  anim.flyCard = function flyCard(opts) {
    const flight = {
      card: opts.card ?? null,
      kind: opts.kind ?? 'front',
      owner: opts.owner ?? 'player',
      from: { ...opts.from },
      to: { ...opts.to },
      start: anim.time + (opts.delay ?? 0),
      duration: Math.max(60, opts.duration ?? 420),
      arc: opts.arc ?? 48,
      swirl: opts.swirl ?? 0,
      onDone: opts.onDone ?? null,
      finished: false,
    };
    anim.flying.push(flight);
    return flight;
  };

  // ---------- 飘字 ----------

  anim.floatText = function floatText(opts) {
    anim.floatTexts.push({
      x: opts.x,
      y: opts.y,
      text: opts.text,
      color: opts.color ?? '#f3d98b',
      size: opts.size ?? 28,
      start: anim.time + (opts.delay ?? 0),
      duration: opts.duration ?? 950,
      rise: opts.rise ?? 42,
      weight: opts.weight ?? 800,
      outline: opts.outline ?? 'rgba(6,8,16,0.85)',
    });
  };

  // ---------- 粒子 ----------

  anim.burst = function burst(opts) {
    const count = opts.count ?? 18;
    const colors = opts.colors ?? ['#f3d98b'];
    const speed = opts.speed ?? 180;
    const gravity = opts.gravity ?? 260;
    const life = opts.life ?? 700;
    const originX = opts.x;
    const originY = opts.y;
    for (let i = 0; i < count; i += 1) {
      const angle = opts.angle !== undefined ? opts.angle + randRange(-(opts.spread ?? 0.6), opts.spread ?? 0.6) : randRange(0, Math.PI * 2);
      const sp = speed * randRange(0.35, 1);
      const maxLife = life * randRange(0.65, 1.05);
      anim.bursts.push({
        x: originX + randRange(-4, 4),
        y: originY + randRange(-4, 4),
        vx: Math.cos(angle) * sp,
        vy: Math.sin(angle) * sp,
        gravity,
        drag: opts.drag ?? 0.985,
        size: (opts.size ?? 3.4) * randRange(0.6, 1.3),
        color: colors[Math.floor(rand() * colors.length) % colors.length],
        life: maxLife,
        maxLife,
        shape: opts.shape ?? 'spark',
        rot: randRange(0, Math.PI * 2),
        vr: randRange(-5, 5),
      });
    }
    if (anim.bursts.length > 900) anim.bursts.splice(0, anim.bursts.length - 900);
  };

  anim.triggerShake = function triggerShake(amp = 7, duration = 320) {
    anim.shake = { amp, start: anim.time, duration };
  };

  anim.shakeOffset = function shakeOffset() {
    const elapsed = anim.time - anim.shake.start;
    if (elapsed < 0 || elapsed > anim.shake.duration) return { x: 0, y: 0 };
    const k = 1 - elapsed / anim.shake.duration;
    return {
      x: Math.sin(elapsed * 0.085) * anim.shake.amp * k,
      y: Math.cos(elapsed * 0.14) * anim.shake.amp * 0.7 * k,
    };
  };

  anim.lanePulse = function lanePulse(lane, outcome, duration = 760) {
    anim.lanePulses.push({ lane, outcome, start: anim.time, duration });
  };

  anim.hitResolve = function hitResolve(owner) {
    anim.resolveHit[owner] = anim.time;
  };

  anim.spawnEmbers = function spawnEmbers(count) {
    for (let i = 0; i < count; i += 1) {
      const maxLife = randRange(5200, 11000);
      anim.embers.push({
        x: randRange(0, 1280),
        y: randRange(0, 720),
        vx: randRange(-9, 9),
        vy: randRange(-26, -8),
        size: randRange(1.1, 2.9),
        life: rand() * maxLife,
        maxLife,
        phase: randRange(0, Math.PI * 2),
        hue: rand() < 0.72 ? 'ember' : 'gold',
      });
    }
  };

  anim.spawnAmbientEmber = function spawnAmbientEmber() {
    const maxLife = randRange(5600, 11500);
    anim.embers.push({
      x: randRange(10, 1270),
      y: randRange(640, 730),
      vx: randRange(-10, 10),
      vy: randRange(-28, -10),
      size: randRange(1.2, 3),
      life: 0,
      maxLife,
      phase: randRange(0, Math.PI * 2),
      hue: rand() < 0.72 ? 'ember' : 'gold',
    });
  };

  const CONFETTI_COLORS = ['#f3d98b', '#ffe9b0', '#e8b84f', '#ff8a4c', '#4ec9f5', '#86d98f', '#c3a1ff', '#f7efe0'];

  anim.celebrateVictory = function celebrateVictory() {
    // 顶部及上方的彩带
    for (let i = 0; i < 150; i += 1) {
      const maxLife = randRange(3000, 5600);
      anim.confetti.push({
        x: randRange(-20, 1300),
        y: randRange(-110, 170),
        vx: randRange(-26, 26),
        vy: randRange(95, 170),
        rot: randRange(0, Math.PI * 2),
        vr: randRange(-4.5, 4.5),
        w: randRange(7, 13),
        h: randRange(11, 22),
        color: CONFETTI_COLORS[Math.floor(rand() * CONFETTI_COLORS.length) % CONFETTI_COLORS.length],
        sway: randRange(18, 46),
        phase: randRange(0, Math.PI * 2),
        life: 0,
        maxLife,
        shape: rand() < 0.3 ? 'circle' : 'rect',
      });
    }
    // 中央金色光爆
    anim.burst({
      x: 640,
      y: 250,
      count: 90,
      colors: ['#ffe9b0', '#f3d98b', '#e8b84f', '#fff6dc'],
      speed: 340,
      gravity: 120,
      life: 1500,
      size: 3.2,
      shape: 'spark',
    });
    anim.burst({
      x: 640,
      y: 250,
      count: 26,
      colors: ['#f3d98b', '#ffd77a'],
      speed: 150,
      gravity: -30,
      life: 2200,
      size: 2.6,
      shape: 'diamond',
    });
  };

  anim.mournDefeat = function mournDefeat() {
    for (let i = 0; i < 120; i += 1) {
      const maxLife = randRange(3600, 6800);
      anim.ash.push({
        x: randRange(-10, 1290),
        y: randRange(-80, 520),
        vx: randRange(-14, 8),
        vy: randRange(26, 62),
        size: randRange(1.6, 4.2),
        rot: randRange(0, Math.PI * 2),
        vr: randRange(-1.6, 1.6),
        phase: randRange(0, Math.PI * 2),
        sway: randRange(9, 26),
        life: 0,
        maxLife,
        shade: randRange(0.45, 0.9),
      });
    }
  };

  // ---------- 每帧推进 ----------

  anim.update = function update(dtMs) {
    const dt = Math.max(0, Math.min(dtMs, 60));
    anim.time += dt;
    const time = anim.time;

    // timeline：按计划时间与加入顺序依次执行
    if (anim.timeline.length > 0) {
      const due = anim.timeline.filter((e) => e.at <= time).sort((a, b) => a.at - b.at || a.seq - b.seq);
      if (due.length > 0) {
        anim.timeline = anim.timeline.filter((e) => e.at > time);
        for (const entry of due) entry.fn();
      }
    }

    // 环境余烬
    if (anim.ambientMode) {
      anim.emberTimer -= dt;
      while (anim.emberTimer <= 0) {
        anim.emberTimer += 130;
        anim.spawnAmbientEmber();
      }
    }
    for (const e of anim.embers) {
      e.life += dt;
      e.x += (e.vx + Math.sin(time * 0.0011 + e.phase) * 7) * (dt / 1000);
      e.y += e.vy * (dt / 1000);
      e.vy *= Math.pow(0.999, dt / 16.67);
    }
    anim.embers = anim.embers.filter((e) => e.life < e.maxLife && e.y > -30);

    // 飞牌完成回调
    for (const f of anim.flying) {
      if (!f.finished && time >= f.start + f.duration) {
        f.finished = true;
        if (f.onDone) f.onDone();
      }
    }
    anim.flying = anim.flying.filter((f) => time < f.start + f.duration + 50);

    // 飘字
    anim.floatTexts = anim.floatTexts.filter((t) => time < t.start + t.duration);

    // 迸发粒子
    const sec = dt / 1000;
    for (const p of anim.bursts) {
      p.life -= dt;
      p.vy += p.gravity * sec;
      const drag = Math.pow(p.drag, dt / 16.67);
      p.vx *= drag;
      p.vy *= p.gravity === 0 ? drag : 1;
      p.x += p.vx * sec;
      p.y += p.vy * sec;
      p.rot += p.vr * sec;
    }
    anim.bursts = anim.bursts.filter((p) => p.life > 0);

    // 彩带
    for (const c of anim.confetti) {
      c.life += dt;
      c.y += c.vy * sec;
      c.x += (c.vx + Math.sin(time * 0.0032 + c.phase) * c.sway) * sec;
      c.rot += c.vr * sec;
    }
    anim.confetti = anim.confetti.filter((c) => c.life < c.maxLife && c.y < 780);

    // 灰烬
    for (const a of anim.ash) {
      a.life += dt;
      a.y += a.vy * sec;
      a.x += (a.vx + Math.sin(time * 0.0015 + a.phase) * a.sway) * sec;
      a.rot += a.vr * sec;
    }
    anim.ash = anim.ash.filter((a) => a.life < a.maxLife && a.y < 760);

    // 圣所脉冲
    anim.lanePulses = anim.lanePulses.filter((p) => time < p.start + p.duration);
  };

  return anim;
}
