/**
 * Roadmap Phase 3 (lane G). Sound recipes for the Gerald finale (src/characters/finale.ts):
 * WebAudio synthesis like src/audio/sfx.ts, one voice per sound, levels scaled by its MIX_LEVEL
 * families so they sit inside the measured mix (a munch is a soft break, the roar is a sting-level
 * swell like Gerald's snore). Played from the [P3-G audio] hooks in audio.ts; the ore rain itself
 * reuses sfx.coinShower / sfx.coinsGained and the reward card sfx.reward.
 */
import { BUS, PRIO, swell, type AudioEngine, type Voice } from './engine';
import { MIX_LEVEL } from './sfx';

function out(v: Voice): GainNode {
  return v.out as GainNode;
}

/** Gerald munches a snack ('finale:beat' feed): three soft, crunchy chomps. */
export function finaleMunch(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  const B = MIX_LEVEL.brk;
  for (let k = 0; k < 3; k++) {
    const tk = t + k * 0.17;
    e.burst(v, tk, 'bandpass', 950 - k * 130, 1.3, 0.004, 0.1 * B, 0.07);
    e.tone(v, 'sine', 150, tk, 0.004, 0.1 * B, 0.09, undefined, 92, 0.08);
  }
  return v;
}

/** A tickled snout ('finale:beat' tickle, step 1..3): a short wet snort, a little higher each time. */
export function finaleSnort(e: AudioEngine, step: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  const k = step > 0 ? Math.min(3, step) : 1;
  const B = MIX_LEVEL.brk;
  e.burst(v, t, 'bandpass', 420 + k * 80, 1.1, 0.01, 0.11 * B, 0.22, undefined, 1300 + k * 200);
  e.tone(v, 'triangle', 90 + k * 12, t, 0.01, 0.08 * B, 0.18, undefined, 70, 0.15);
  return v;
}

/** He rolls over, belly up ('finale:beat' roll): a soft, happy whump and a contented hum. */
export function finaleRoll(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  const B = MIX_LEVEL.brk;
  e.burst(v, t, 'lowpass', 260, 0.8, 0.01, 0.16 * B, 0.35, undefined, 90, true);
  e.tone(v, 'sine', 110, t + 0.15, 0.08, 0.07 * B, 0.7, undefined, 165, 0.5);
  e.tone(v, 'sine', 165, t + 0.35, 0.08, 0.05 * B, 0.6, undefined, 220, 0.4);
  return v;
}

/** THE ROAR ('finale:beat' roar): a long low growl swelling up and rattling, a rumble under it. */
export function finaleRoar(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  const g = e.gain(out(v), 0);
  const end = swell(g.gain, t, 0.22, 0.4, 0.75, 0.6);
  const lp = e.filter('lowpass', 480, 1.6, g);
  lp.frequency.setValueAtTime(480, t);
  lp.frequency.linearRampToValueAtTime(950, t + 0.35);
  lp.frequency.exponentialRampToValueAtTime(380, end);
  const a = e.osc(v, 'sawtooth', 60, t, end, lp);
  a.frequency.linearRampToValueAtTime(74, t + 0.4);
  a.frequency.exponentialRampToValueAtTime(50, end);
  const b = e.osc(v, 'sawtooth', 63.5, t, end, e.gain(lp, 0.6));
  b.frequency.linearRampToValueAtTime(77, t + 0.4);
  b.frequency.exponentialRampToValueAtTime(52, end);
  // The cavern answers: a brown-noise rumble under the growl.
  e.noise(v, t, end, e.filter('lowpass', 240, 0.7, e.gain(g, 0.55)), true);
  return v;
}
