/**
 * Lightweight offline sound effects synthesized with Web Audio API.
 * Safe no-op when sound is disabled in settings or AudioContext is unavailable.
 */
import { useSettings } from '../store/settings';

export type SoundKind = 'move' | 'capture' | 'check' | 'castle' | 'end';

let audioCtx: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (audioCtx) return audioCtx;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    audioCtx = new Ctor();
    return audioCtx;
  } catch {
    return null;
  }
}

function tone(
  ctx: AudioContext,
  opts: {
    type: OscillatorType;
    freqStart: number;
    freqEnd?: number;
    startOffset?: number;
    duration: number;
    gain: number;
  },
): void {
  const now = ctx.currentTime + (opts.startOffset ?? 0);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.freqStart, now);
  if (opts.freqEnd !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), now + opts.duration);
  }
  g.gain.setValueAtTime(opts.gain, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + opts.duration);
  osc.connect(g);
  g.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + opts.duration + 0.01);
}

function scheduleSound(ctx: AudioContext, kind: SoundKind): void {
  try {
    switch (kind) {
      case 'move':
        tone(ctx, { type: 'triangle', freqStart: 260, freqEnd: 130, duration: 0.06, gain: 0.14 });
        break;
      case 'capture':
        tone(ctx, { type: 'triangle', freqStart: 340, freqEnd: 110, duration: 0.09, gain: 0.2 });
        tone(ctx, { type: 'sine', freqStart: 150, freqEnd: 70, duration: 0.07, gain: 0.14 });
        break;
      case 'castle':
        tone(ctx, { type: 'triangle', freqStart: 250, freqEnd: 130, duration: 0.055, gain: 0.13 });
        tone(ctx, {
          type: 'triangle',
          freqStart: 300,
          freqEnd: 150,
          startOffset: 0.075,
          duration: 0.055,
          gain: 0.13,
        });
        break;
      case 'check':
        tone(ctx, { type: 'sine', freqStart: 660, duration: 0.08, gain: 0.14 });
        tone(ctx, { type: 'sine', freqStart: 880, startOffset: 0.075, duration: 0.11, gain: 0.16 });
        break;
      case 'end':
        tone(ctx, { type: 'sine', freqStart: 523.25, duration: 0.14, gain: 0.12 });
        tone(ctx, { type: 'sine', freqStart: 659.25, startOffset: 0.1, duration: 0.16, gain: 0.12 });
        tone(ctx, { type: 'sine', freqStart: 783.99, startOffset: 0.2, duration: 0.26, gain: 0.14 });
        break;
    }
  } catch {
    /* ignore audio errors */
  }
}

export function playSound(kind: SoundKind): void {
  if (!useSettings.getState().sound) return;
  const ctx = getContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (!useSettings.getState().sound) return;
          scheduleSound(ctx, kind);
        })
        .catch(() => {});
      return;
    }
    scheduleSound(ctx, kind);
  } catch {
    /* ignore audio errors */
  }
}
