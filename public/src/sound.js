/**
 * Tiny Web Audio sound engine — all effects are synthesised, no asset files.
 * The context is created lazily on the first user gesture (mobile browsers
 * require that) and stays silent while `enabled` is false.
 */

const NOTE = { a3: 220, c4: 261.63, d4: 293.66, e4: 329.63, g4: 392, a4: 440, b4: 493.88, c5: 523.25, d5: 587.33, e5: 659.25, g5: 783.99, a5: 880, c6: 1046.5 };

export function createSound(initialEnabled = true) {
  let enabled = Boolean(initialEnabled);
  let ctx = null;
  let master = null;

  function ensureContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      if (!ctx) {
        ctx = new AudioCtor();
        master = ctx.createGain();
        master.gain.value = 0.85;
        master.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch {
      ctx = null;
    }
    return ctx;
  }

  function tone({ freq, to = freq, duration = 0.14, type = 'sine', gain = 0.15, delay = 0 }) {
    const audio = ensureContext();
    if (!audio || !enabled) return;
    const start = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const amp = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (to !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), start + duration);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(amp).connect(master);
    osc.start(start);
    osc.stop(start + duration + 0.04);
  }

  function noise({ duration = 0.2, gain = 0.08, delay = 0 }) {
    const audio = ensureContext();
    if (!audio || !enabled) return;
    const start = audio.currentTime + delay;
    const frames = Math.floor(audio.sampleRate * duration);
    const buffer = audio.createBuffer(1, frames, audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames) ** 2;
    }
    const src = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    const amp = audio.createGain();
    src.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    amp.gain.value = gain;
    src.connect(filter).connect(amp).connect(master);
    src.start(start);
  }

  const effects = {
    select() {
      tone({ freq: NOTE.e5, to: NOTE.g5, duration: 0.09, type: 'triangle', gain: 0.1 });
    },
    place() {
      tone({ freq: NOTE.e4, to: NOTE.a3, duration: 0.13, type: 'square', gain: 0.08 });
      tone({ freq: NOTE.a4, duration: 0.1, type: 'sine', gain: 0.06, delay: 0.02 });
    },
    invalid() {
      tone({ freq: 160, to: 110, duration: 0.16, type: 'sawtooth', gain: 0.07 });
    },
    clear(lines = 1) {
      const scale = [NOTE.c5, NOTE.d5, NOTE.e5, NOTE.g5, NOTE.a5, NOTE.c6];
      const notes = Math.min(scale.length, 3 + lines);
      for (let i = 0; i < notes; i += 1) {
        tone({ freq: scale[i], duration: 0.16, type: 'triangle', gain: 0.11, delay: i * 0.055 });
      }
      noise({ duration: 0.28, gain: 0.07 });
    },
    bonus(lines = 2) {
      const chord = lines >= 3 ? [NOTE.c5, NOTE.e5, NOTE.g5, NOTE.c6] : [NOTE.e5, NOTE.g5, NOTE.a5];
      chord.forEach((freq, i) => {
        tone({ freq, duration: 0.34, type: 'triangle', gain: 0.12, delay: i * 0.05 });
        tone({ freq: freq * 2, duration: 0.22, type: 'sine', gain: 0.06, delay: i * 0.05 });
      });
      noise({ duration: 0.34, gain: 0.09 });
    },
    refill() {
      tone({ freq: NOTE.g4, duration: 0.1, type: 'sine', gain: 0.07 });
      tone({ freq: NOTE.c5, duration: 0.12, type: 'sine', gain: 0.07, delay: 0.07 });
    },
    gameover() {
      [NOTE.g4, NOTE.e4, NOTE.d4, NOTE.a3].forEach((freq, i) => {
        tone({ freq, duration: 0.38, type: 'triangle', gain: 0.13, delay: i * 0.16 });
      });
      tone({ freq: 110, to: 55, duration: 0.8, type: 'sawtooth', gain: 0.06, delay: 0.55 });
    },
  };

  return {
    get enabled() {
      return enabled;
    },
    setEnabled(value) {
      enabled = Boolean(value);
      if (!enabled) ensureContext(); // keep context warm for later re-enable
    },
    unlock() {
      ensureContext();
    },
    play(name, arg) {
      if (!enabled) return;
      const effect = effects[name];
      if (effect) {
        try {
          effect(arg);
        } catch {
          /* audio is best-effort only */
        }
      }
    },
  };
}
