// WebAudio 合成音效：全部即时合成，无任何音频文件。
// AudioContext 在首次用户手势后惰性创建；任何失败都静默吞掉，绝不抛错或打印日志。

export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;
  let failed = false;

  function ensureContext() {
    if (ctx || failed) return ctx;
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) {
        failed = true;
        return null;
      }
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    } catch {
      failed = true;
      ctx = null;
    }
    return ctx;
  }

  function ready() {
    return !muted && ctx !== null && ctx.state === 'running';
  }

  /** 单个振荡器音符，带起音/衰减包络，可选频率滑音。 */
  function tone({ freq, endFreq, type = 'sine', dur = 0.18, gain = 0.08, delay = 0, attack = 0.008 }) {
    const c = ctx;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  /** 一段经过带通/低通滤波的短噪声（风声、翻牌、撞击）。 */
  function noise({ dur = 0.12, gain = 0.06, delay = 0, type = 'bandpass', freq = 1200, endFreq = freq, q = 0.8 }) {
    const c = ctx;
    const t0 = c.currentTime + delay;
    const frames = Math.max(1, Math.floor(c.sampleRate * dur));
    const buffer = c.createBuffer(1, frames, c.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x1f3a5c7d;
    for (let i = 0; i < frames; i += 1) {
      // 简单线性同余噪声，够用且确定
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 2147483648 - 1) * (1 - i / frames);
    }
    const src = c.createBufferSource();
    src.buffer = buffer;
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(Math.max(40, freq), t0);
    if (endFreq !== freq) filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + dur);
    filter.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, gain), t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  const SOUNDS = {
    click() {
      tone({ freq: 700, endFreq: 900, type: 'sine', dur: 0.06, gain: 0.05 });
    },
    select() {
      tone({ freq: 660, endFreq: 880, type: 'triangle', dur: 0.09, gain: 0.07 });
      tone({ freq: 1320, type: 'sine', dur: 0.05, gain: 0.025, delay: 0.02 });
    },
    deselect() {
      tone({ freq: 560, endFreq: 400, type: 'sine', dur: 0.08, gain: 0.05 });
    },
    deal() {
      noise({ dur: 0.08, gain: 0.045, type: 'highpass', freq: 1900, endFreq: 3200 });
      tone({ freq: 980, endFreq: 1180, type: 'sine', dur: 0.05, gain: 0.03, delay: 0.01 });
    },
    draw() {
      noise({ dur: 0.11, gain: 0.05, type: 'bandpass', freq: 1400, endFreq: 2400, q: 1.2 });
      tone({ freq: 760, endFreq: 1040, type: 'sine', dur: 0.08, gain: 0.035, delay: 0.03 });
    },
    play() {
      noise({ dur: 0.16, gain: 0.06, type: 'lowpass', freq: 1100, endFreq: 420 });
      tone({ freq: 210, endFreq: 96, type: 'triangle', dur: 0.17, gain: 0.11 });
      tone({ freq: 880, endFreq: 1175, type: 'sine', dur: 0.09, gain: 0.045, delay: 0.06 });
    },
    duskPlay() {
      noise({ dur: 0.18, gain: 0.055, type: 'bandpass', freq: 760, endFreq: 300, q: 0.9 });
      tone({ freq: 152, endFreq: 70, type: 'sawtooth', dur: 0.2, gain: 0.06 });
      tone({ freq: 392, endFreq: 294, type: 'sine', dur: 0.14, gain: 0.035, delay: 0.05 });
    },
    heal() {
      tone({ freq: 523.25, type: 'sine', dur: 0.22, gain: 0.06 });
      tone({ freq: 659.25, type: 'sine', dur: 0.22, gain: 0.055, delay: 0.07 });
      tone({ freq: 783.99, type: 'sine', dur: 0.3, gain: 0.05, delay: 0.14 });
    },
    resonance() {
      tone({ freq: 659.25, type: 'triangle', dur: 0.16, gain: 0.05 });
      tone({ freq: 987.77, type: 'sine', dur: 0.18, gain: 0.05, delay: 0.06 });
      tone({ freq: 1318.5, type: 'sine', dur: 0.22, gain: 0.04, delay: 0.12 });
    },
    damage() {
      noise({ dur: 0.24, gain: 0.11, type: 'lowpass', freq: 620, endFreq: 160 });
      tone({ freq: 150, endFreq: 46, type: 'sawtooth', dur: 0.28, gain: 0.13 });
      tone({ freq: 82, endFreq: 40, type: 'square', dur: 0.2, gain: 0.06, delay: 0.05 });
    },
    error() {
      tone({ freq: 170, endFreq: 120, type: 'square', dur: 0.13, gain: 0.055 });
    },
    turn() {
      tone({ freq: 659.25, type: 'sine', dur: 0.2, gain: 0.055 });
      tone({ freq: 987.77, type: 'sine', dur: 0.26, gain: 0.05, delay: 0.1 });
    },
    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568.0];
      notes.forEach((f, i) => {
        tone({ freq: f, type: 'triangle', dur: 0.42, gain: 0.09, delay: i * 0.11 });
        tone({ freq: f / 2, type: 'sine', dur: 0.5, gain: 0.045, delay: i * 0.11 });
      });
      tone({ freq: 1046.5, type: 'sine', dur: 1.1, gain: 0.06, delay: 0.72 });
      tone({ freq: 1318.5, type: 'sine', dur: 1.1, gain: 0.05, delay: 0.72 });
      tone({ freq: 1568.0, type: 'sine', dur: 1.2, gain: 0.045, delay: 0.72 });
      noise({ dur: 0.6, gain: 0.035, type: 'highpass', freq: 3600, delay: 0.55 });
    },
    lose() {
      const notes = [440, 349.23, 293.66, 220, 174.61];
      notes.forEach((f, i) => {
        tone({ freq: f, type: 'sawtooth', dur: 0.55, gain: 0.04, delay: i * 0.2 });
        tone({ freq: f, type: 'sine', dur: 0.6, gain: 0.075, delay: i * 0.2 });
      });
      tone({ freq: 110, type: 'sine', dur: 1.4, gain: 0.07, delay: 0.95 });
      tone({ freq: 82.41, type: 'sine', dur: 1.5, gain: 0.06, delay: 0.95 });
    },
  };

  return {
    /** 首次用户手势时调用：创建并恢复 AudioContext。 */
    unlock() {
      const c = ensureContext();
      if (c && c.state === 'suspended') {
        try {
          const p = c.resume();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          // 忽略：浏览器拒绝恢复时保持静音
        }
      }
    },
    /** 播放命名音效；未解锁、被静音或失败时什么都不做。 */
    play(name) {
      if (!ready()) return;
      const fn = SOUNDS[name];
      if (!fn) return;
      try {
        fn();
      } catch {
        // 音效失败不影响游戏
      }
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    setMuted(value) {
      muted = Boolean(value);
    },
    isMuted() {
      return muted;
    },
  };
}
