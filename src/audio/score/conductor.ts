/**
 * Roadmap Phase 6 (the Deep Score). The conductor: pure musical decisions, no WebAudio. It walks
 * the current theme's form one 16th at a time and writes what to play into a caller-owned event
 * buffer: notes (instrument, MIDI, start, length, velocity, pan, brightness) and stem gain changes.
 * score.ts turns those into sound; the same events render offline for the previews.
 *
 * Rules (see themes.ts for the stems):
 *  - Levels change on bar lines: stem k sounds while the level is at least k. The motif's stem also
 *    sounds below the Peak where a theme allows it (motifFrom, motifEvery).
 *  - A new place starts on the next downbeat (or the next beat when the bar line is more than 1.2 s
 *    away); the old place fades out on its own deck while the new one fades in on the other.
 *  - The rumble cue cuts everything but the pads at once and plays a heartbeat; an escape resolves
 *    on a bright chord and the band comes back on the next bar.
 *  - After about three minutes in one place a Groove-or-lower arrangement thins to the pads for four
 *    bars (it "breathes"), so it never wears you down.
 *  - Seeded variation: each section picks its patterns, so a pass never repeats exactly.
 *  - Gerald's waltz locks its downbeat to his snore (lock()).
 * Allocation: fill() writes into the pooled EventBuf; per-theme tables are built once per theme.
 */
import { Rng } from '../../core/rng';
import { MOTIF_34, MOTIF_44, motifBeats, mod12, pentMidi, voiceChord, type Chord } from './theory';
import { THEMES, stepSeconds, stepsPerBar, type ArpPart, type BassPart, type DrumLine, type DrumPart, type InstId, type MotifPart, type PadPart, type Part, type PlaceId, type Theme } from './themes';

export const EV_NOTE = 0;
export const EV_GAIN = 1;
/** Stem index of the cue line (riser, heartbeat, resolve, shimmer): one node, not per deck. */
export const STEM_CUE = 4;
/** Roadmap Phase 7: the Dig Fever fill's toms, high to low (drum pitch follows the midi note). */
const FEVER_TOMS: readonly number[] = [67, 65, 62, 60, 57, 55];

export interface ScoreEvent {
  kind: number;
  t: number;
  dur: number;
  inst: InstId;
  midi: number;
  vel: number;
  pan: number;
  bright: number;
  deck: number;
  stem: number;
  /** EV_GAIN: target level and time constant. */
  level: number;
  tau: number;
}

/** Fixed pool of events; push() never allocates once the pool is warm. */
export class EventBuf {
  readonly ev: ScoreEvent[] = [];
  n = 0;
  dropped = 0;
  constructor(readonly cap = 768) {}
  clear(): void {
    this.n = 0;
  }
  push(): ScoreEvent {
    if (this.n >= this.cap) {
      this.dropped++;
      return SCRATCH;
    }
    let e = this.ev[this.n];
    if (!e) {
      e = { kind: EV_NOTE, t: 0, dur: 0, inst: 'kick', midi: 60, vel: 0, pan: 0, bright: 0, deck: 0, stem: 0, level: 0, tau: 0 };
      this.ev[this.n] = e;
    }
    this.n++;
    return e;
  }
}
const SCRATCH: ScoreEvent = { kind: EV_NOTE, t: 0, dur: 0, inst: 'kick', midi: 60, vel: 0, pan: 0, bright: 0, deck: 0, stem: 0, level: 0, tau: 0 };

export const CONDUCTOR = {
  /**
   * Stem gains at full level: Breath, Pulse, Groove, Peak. Measured with tools/music.mjs: the pads
   * and held bass of the Breath sit ~8 dB under the Pulse alone, the Groove ~4 dB over it, the
   * motif on top, so each level is audibly fuller than the one below.
   */
  stemLevel: [0.42, 1, 1.6, 1.3] as readonly number[],
  /** A new place waits for the bar line unless it is further away than this; then the next beat. */
  maxWaitS: 1.2,
  /** Breathing: after this long in one place, four bars of pads only (Groove level or lower). */
  breathAfterS: 180,
  breathBars: 4,
  /** Notes start at most this far behind "now"; further behind, the clock jumps (a hidden tab). */
  lateS: 0.12,
  /** Timing and velocity humanising (seeded). */
  jitterS: 0.006,
  velJitter: 0.07,
  /** Gerald's waltz: the snore's lock may move a downbeat by at most this much. */
  lockMaxS: 0.15,
  /** Length of the rebirth motif cue (BALANCE.rebirth.cinematicS). */
  cinematicS: 6,
} as const;

/** One bar of a theme's form. */
interface BarInfo {
  readonly section: number;
  readonly label: 'A' | 'B';
  /** For an A section: how many A sections came before it in the form. */
  readonly aIndex: number;
  readonly barInSection: number;
  readonly sectionBars: number;
  readonly chord: Chord;
  readonly chordStart: boolean;
}

interface ThemeTable {
  readonly bars: readonly BarInfo[];
  /** Parts in stem order, with their stem. */
  readonly parts: readonly Part[];
  readonly partStem: readonly number[];
}

const TABLES = new Map<PlaceId, ThemeTable>();

function tableOf(t: Theme): ThemeTable {
  const hit = TABLES.get(t.id);
  if (hit) return hit;
  const bars: BarInfo[] = [];
  let aSeen = 0;
  for (let s = 0; s < t.form.length; s++) {
    const label = t.form[s] === 'B' ? 'B' : 'A';
    const sec = label === 'B' ? t.B : t.A;
    let n = 0;
    for (let c = 0; c < sec.length; c++) n += sec[c].bars;
    let b = 0;
    for (let c = 0; c < sec.length; c++) {
      for (let k = 0; k < sec[c].bars; k++) {
        bars.push({ section: s, label, aIndex: aSeen, barInSection: b, sectionBars: n, chord: sec[c], chordStart: k === 0 });
        b++;
      }
    }
    if (label === 'A') aSeen++;
  }
  const parts: Part[] = [];
  const partStem: number[] = [];
  for (let s = 0; s < 4; s++) {
    for (const p of t.stems[s]) {
      parts.push(p);
      partStem.push(s);
    }
  }
  const tab: ThemeTable = { bars, parts, partStem };
  TABLES.set(t.id, tab);
  return tab;
}

/** Counter-melody instrument swaps on alternate fields (rebirth variation). */
const ALT_COUNTER: Partial<Record<InstId, InstId>> = { glock: 'celesta', felt: 'kalimba', celesta: 'glock', kalimba: 'felt', epiano: 'felt' };

const MAX_PARTS = 12;
const HISTORY = 6;

export class Conductor {
  theme: Theme | null = null;
  /** Which of the two decks the current place plays on. */
  deck = 0;
  /** Level (0..3) in effect this bar, and the one asked for. */
  level = 0;
  target = 0;
  /** Flags the director sets every frame. */
  riser: 'up' | 'down' | null = null;
  riserP = 0;
  wendy = false;
  shimmer = false;
  swingBoost = 0;
  tempoMult = 1;
  /** 0..1 through the current layer (opens the filters as you near the next one). */
  progress = 0;
  /** Rebirth variation (fieldNumber - 1). */
  variant = 0;
  tension = false;
  /** Bars left at level 0 after a cave-in. */
  private hush = 0;

  private tab: ThemeTable | null = null;
  private barStart = 0;
  private stepS = 0.15;
  private step = 0;
  private barIdx = 0;
  private formPass = 0;
  private barsInPlace = 0;
  private breathLeft = 0;
  private pending: PlaceId | null = null;
  /**
   * The first place starts this long after the fill that finds it. Live play (score.ts update) sets
   * SCORE.startS so the opening chord queues and is built over several frames.
   */
  startS = 0.06;
  private stemOn = [false, false, false, false];
  private stemGain = [-1, -1, -1, -1];
  private readonly patIdx = new Int8Array(MAX_PARTS);
  private readonly voicings: number[][] = [];
  private readonly arpVoicing: number[][] = [];
  private readonly chordTones: number[] = [];
  private motifHalf = -1;
  private motifPtr = 0;
  private motifEnd = 0;
  private lockT = Number.NaN;
  private locked = false;
  private resolveAt = Number.NaN;
  private readonly rng: Rng;
  private readonly hist: { t: number; root: number; chord: Chord | null; stepS: number }[] = [];
  private histN = 0;

  constructor(readonly seed = 0x5c0e) {
    this.rng = new Rng(seed);
    for (let i = 0; i < MAX_PARTS; i++) {
      this.voicings.push([]);
      this.arpVoicing.push([]);
    }
    for (let i = 0; i < HISTORY; i++) this.hist.push({ t: -1e9, root: 60, chord: null, stepS: 0.15 });
  }

  get placeId(): PlaceId | null {
    return this.theme ? this.theme.id : null;
  }

  /** Seconds per 16th now. */
  get stepSeconds(): number {
    return this.stepS;
  }

  /** Forget everything (music stopped). */
  reset(): void {
    this.theme = null;
    this.tab = null;
    this.pending = null;
    this.tension = false;
    this.hush = 0;
    this.histN = 0;
    for (let i = 0; i < HISTORY; i++) {
      this.hist[i].t = -1e9;
      this.hist[i].chord = null;
    }
    for (let k = 0; k < 4; k++) {
      this.stemOn[k] = false;
      this.stemGain[k] = -1;
    }
    this.resolveAt = Number.NaN;
    this.lockT = Number.NaN;
  }

  /** Ask for a place; it starts on the next downbeat. */
  request(id: PlaceId): void {
    if (this.theme && this.theme.id === id) {
      this.pending = null;
      return;
    }
    this.pending = id;
  }

  /** The rumble cue: on = everything but the pads stops at once; off = escape (resolve) or cave-in. */
  setTension(on: boolean, now: number, out: EventBuf, resolve = false): void {
    if (on === this.tension) return;
    this.tension = on;
    if (!this.theme) return;
    if (on) {
      for (let k = 1; k < 4; k++) this.gain(out, this.deck, k, 0, now, 0.06);
      this.gain(out, this.deck, 0, CONDUCTOR.stemLevel[0] * 0.6, now, 0.2);
      for (let k = 0; k < 4; k++) this.stemOn[k] = k === 0;
      return;
    }
    this.gain(out, this.deck, 0, CONDUCTOR.stemLevel[0], now, 0.3);
    if (resolve) this.resolveAt = now + 0.05;
    else {
      this.hush = 2;
      this.playSadTuba(now + 0.15, out);
    }
  }

  /** A harp run up the playing chord (certificates, the finale's reward): about 0.6 s. */
  flourish(now: number, out: EventBuf): void {
    if (!this.theme) return;
    const h = this.chordAt(now);
    const chord = h ? h.chord : RESOLVE_MAJOR;
    const tones = this.chordTones;
    voiceChord(chord, h ? h.root : this.keyRoot(), 72, 4, tones, tones);
    for (let k = 0; k < 8; k++) {
      const midi = tones[k % tones.length] + 12 * (Math.floor(k / tones.length) - 1);
      this.note(out, 'harp', STEM_CUE, midi, now + 0.02 + k * 0.07, 0.4, 0.26 + 0.03 * k, k % 2 === 0 ? -0.25 : 0.25, false);
    }
  }

  /**
   * Roadmap Phase 7: Dig Fever's drum fill. Six toms tumbling down, then a taiko and a kick, on
   * the playing grid from the next 16th (0.11 s steps when nothing plays): about a bar's worth
   * of 16ths at a brisk pace, while the stems climb to Peak on the next bar line.
   */
  feverFill(now: number, out: EventBuf): void {
    const g = this.gridAt(now);
    const stepS = g && g.stepS > 0 ? g.stepS : 0.11;
    let t0 = now + 0.02;
    if (g && g.stepS > 0) t0 = g.origin + Math.ceil((t0 - g.origin) / stepS) * stepS;
    for (let i = 0; i < FEVER_TOMS.length; i++) this.note(out, 'tom', STEM_CUE, FEVER_TOMS[i], t0 + i * stepS, 0.2, 0.42 + 0.06 * i, i % 2 === 0 ? -0.2 : 0.2, false);
    const hit = t0 + FEVER_TOMS.length * stepS;
    this.note(out, 'taiko', STEM_CUE, 60, hit, 0.4, 0.8, 0, false);
    this.note(out, 'kick', STEM_CUE, 40, hit, 0.2, 0.6, 0, false);
  }

  /**
   * The rebirth cinematic: the band stops and the motif's answer plays on a music box over four
   * glass chords, home in the lawn's key, ending on the tonic (about CONDUCTOR.cinematicS).
   */
  playMotifCue(now: number, out: EventBuf): void {
    this.stop(now, out);
    const root = THEMES.lawn.root + ((this.variant & 2) !== 0 ? 2 : 0);
    const beatS = CONDUCTOR.cinematicS / 16;
    const t0 = now + 0.1;
    for (let i = 0; i < MOTIF_44.length; i++) {
      const n = MOTIF_44[i];
      if (n[0] < 16) continue;
      const midi = pentMidi(root + 12, 'major', n[1]);
      this.note(out, 'musicBox', STEM_CUE, midi, t0 + (n[0] - 16) * beatS, n[2] * beatS, 0.5, 0.1, false);
    }
    const tones = this.chordTones;
    for (let c = 0; c < CINEMATIC_CHORDS.length; c++) {
      voiceChord(CINEMATIC_CHORDS[c], root, 64, 4, tones, tones);
      for (let k = 0; k < tones.length; k++) this.note(out, 'padGlass', STEM_CUE, tones[k], t0 + c * 4 * beatS, 4 * beatS + 0.2, 0.26, (k - 1.5) * 0.25, false);
    }
  }

  /** The cave-in's sad, comic tuba: four falling notes, the last one long and wobbly. */
  private playSadTuba(t: number, out: EventBuf): void {
    const root = this.keyRoot() - 24;
    const steps = [3, 2, 1, 0];
    for (let i = 0; i < 4; i++) {
      const last = i === 3;
      this.note(out, 'tuba', STEM_CUE, root + steps[i], t + i * 0.42, last ? 1.1 : 0.34, 0.55, 0, false);
    }
  }

  /** Gerald's snore: its loudest moment should land on a downbeat (two-bar cycle). */
  lock(t: number): void {
    this.lockT = t;
  }

  /** The chord sounding at audio time t (null when nothing plays). */
  chordAt(t: number): { root: number; chord: Chord } | null {
    let best: { t: number; root: number; chord: Chord | null } | null = null;
    for (let i = 0; i < HISTORY; i++) {
      const h = this.hist[i];
      if (h.chord && h.t <= t + 1e-3 && (!best || h.t > best.t)) best = h;
    }
    return best && best.chord ? (best as { root: number; chord: Chord }) : null;
  }

  /** A downbeat at or before t (the grid origin) and the 16th length then; null when silent. */
  gridAt(t: number): { origin: number; stepS: number } | null {
    let best: { t: number; stepS: number } | null = null;
    for (let i = 0; i < HISTORY; i++) {
      const h = this.hist[i];
      if (h.chord && h.t <= t + 1e-3 && (!best || h.t > best.t)) best = h;
    }
    return best ? { origin: best.t, stepS: best.stepS } : null;
  }

  /** Stop: every stem fades out. */
  stop(now: number, out: EventBuf): void {
    if (!this.theme) {
      this.reset();
      return;
    }
    for (let d = 0; d < 2; d++) for (let k = 0; k < 4; k++) this.gain(out, d, k, 0, now, 0.25);
    this.reset();
  }

  /** Write everything that starts before `until` (audio seconds) into `out`. */
  fill(now: number, until: number, out: EventBuf): void {
    if (!this.theme) {
      if (!this.pending) return;
      this.start(this.pending, now + this.startS, out);
    }
    // A hidden tab or a long stall: jump the clock instead of flooding late notes.
    if (this.cursor() < now - CONDUCTOR.lateS) {
      this.barStart = now + 0.05;
      this.step = 0;
    }
    if (this.resolveAt === this.resolveAt && this.resolveAt < until) {
      this.playResolve(this.resolveAt, out);
      this.resolveAt = Number.NaN;
    }
    let guard = 0;
    while (this.cursor() < until && guard++ < 256) {
      const theme = this.theme as Theme;
      const spb = stepsPerBar(theme);
      const t = this.cursor();
      // A new place: on the bar line, or on a beat when the bar line is too far.
      if (this.pending && this.step % 4 === 0) {
        const toBar = (spb - this.step) * this.stepS;
        if (this.step === 0 || toBar > CONDUCTOR.maxWaitS) {
          const id = this.pending;
          for (let k = 0; k < 4; k++) this.gain(out, this.deck, k, 0, t, 0.35);
          this.deck = 1 - this.deck;
          this.start(id, t, out);
          continue;
        }
      }
      if (this.step === 0) this.barBegin(t, out);
      this.playStep(this.step, this.cursor(), out);
      this.step++;
      if (this.step >= stepsPerBar(this.theme as Theme)) {
        this.barStart += spb * this.stepS;
        this.step = 0;
        this.barIdx++;
        if (this.tab && this.barIdx >= this.tab.bars.length) {
          this.barIdx = 0;
          this.formPass++;
        }
      }
    }
  }

  // ---- internals ----------------------------------------------------------------------------

  private cursor(): number {
    return this.barStart + this.step * this.stepS;
  }

  private gain(out: EventBuf, deck: number, stem: number, level: number, t: number, tau: number): void {
    const e = out.push();
    e.kind = EV_GAIN;
    e.deck = deck;
    e.stem = stem;
    e.level = level;
    e.t = t;
    e.tau = tau;
    e.dur = 0;
    if (deck === this.deck && stem < 4) this.stemGain[stem] = level;
  }

  private start(id: PlaceId, t: number, out: EventBuf): void {
    const theme = THEMES[id];
    this.theme = theme;
    this.tab = tableOf(theme);
    this.pending = null;
    this.barStart = t;
    this.step = 0;
    this.barIdx = 0;
    this.formPass = 0;
    this.barsInPlace = 0;
    this.breathLeft = 0;
    this.motifHalf = -1;
    this.locked = false;
    this.stepS = stepSeconds(theme, this.tempoMult);
    for (let k = 0; k < 4; k++) {
      this.stemOn[k] = false;
      this.stemGain[k] = -1;
    }
    for (let i = 0; i < MAX_PARTS; i++) {
      this.voicings[i].length = 0;
      this.arpVoicing[i].length = 0;
    }
    // The new deck starts silent; barBegin() fades the stems in.
    for (let k = 0; k < 4; k++) this.gain(out, this.deck, k, 0, t - 0.01 > 0 ? t - 0.01 : 0, 0.01);
  }

  /** The level each stem should have this bar. */
  private stemWanted(k: number): boolean {
    const theme = this.theme as Theme;
    if (this.tension) return k === 0;
    const lvl = this.level;
    if (k < 3) return k <= lvl;
    if (lvl >= 3) return true;
    const from = theme.motifFrom ?? 3;
    const every = theme.motifEvery ?? 1;
    return lvl >= from && this.formPass % every === 0;
  }

  private barBegin(t: number, out: EventBuf): void {
    const theme = this.theme as Theme;
    const tab = this.tab as ThemeTable;
    const bar = tab.bars[this.barIdx];
    // Tempo changes (the Mother Lode race) land on bar lines.
    this.stepS = stepSeconds(theme, this.tempoMult);
    // Gerald: pull a downbeat onto his snore. A snore is two bars, so any downbeat will do. The
    // first lock waits (a sleepy pause of up to a bar before the downbeat); later ones only nudge.
    if (theme.id === 'gerald' && this.lockT === this.lockT) {
      const period = stepsPerBar(theme) * this.stepS;
      let err = (this.lockT - this.barStart) % period;
      if (err < 0) err += period;
      let shift: number;
      if (!this.locked) shift = err;
      else {
        if (err > period / 2) err -= period;
        shift = err > CONDUCTOR.lockMaxS ? CONDUCTOR.lockMaxS : err < -CONDUCTOR.lockMaxS ? -CONDUCTOR.lockMaxS : err;
      }
      if (Math.abs(shift) > 0.01 && Math.abs(period - shift) > 0.01) {
        this.barStart += shift;
        t = this.barStart;
      }
      this.locked = true;
    }
    // Level for this bar: the target, a cave-in's hush, the breath.
    let lvl = this.target < 0 ? 0 : this.target > 3 ? 3 : this.target;
    if (this.hush > 0) {
      lvl = 0;
      this.hush--;
    }
    this.barsInPlace++;
    const barS = stepsPerBar(theme) * this.stepS;
    if (this.breathLeft > 0) {
      this.breathLeft--;
      lvl = 0;
    } else if (lvl <= 2 && this.barsInPlace * barS >= CONDUCTOR.breathAfterS && bar.barInSection === 0) {
      this.breathLeft = CONDUCTOR.breathBars - 1;
      this.barsInPlace = 0;
      lvl = 0;
    }
    this.level = lvl;
    for (let k = 0; k < 4; k++) {
      const want = this.stemWanted(k);
      this.stemOn[k] = want;
      const g = want ? CONDUCTOR.stemLevel[k] * (k === 0 && this.tension ? 0.6 : 1) : 0;
      if (g !== this.stemGain[k]) this.gain(out, this.deck, k, g, t, want ? 0.2 : 0.3);
    }
    // Patterns: picked at each section start (counters each bar).
    if (bar.barInSection === 0) {
      for (let i = 0; i < tab.parts.length && i < MAX_PARTS; i++) {
        const p = tab.parts[i];
        const n = p.kind === 'bass' || p.kind === 'arp' || p.kind === 'counter' ? p.pats.length : 1;
        this.patIdx[i] = n > 1 ? this.rng.int(0, n - 1) : 0;
      }
      if (bar.label === 'A') {
        this.motifHalf = bar.aIndex === 0 ? 0 : 1;
        this.motifPtr = -1;
      } else this.motifHalf = -1;
    }
    for (let i = 0; i < tab.parts.length && i < MAX_PARTS; i++) {
      const p = tab.parts[i];
      if (p.kind === 'counter' && p.pats.length > 1) this.patIdx[i] = this.rng.int(0, p.pats.length - 1);
    }
    // Chord, voicings and the long notes (pads) on chord starts.
    const chord = bar.chord;
    const root = this.keyRoot();
    const h = this.hist[this.histN % HISTORY];
    h.t = t;
    h.root = root;
    h.chord = chord;
    h.stepS = this.stepS;
    this.histN++;
    for (let i = 0; i < tab.parts.length && i < MAX_PARTS; i++) {
      const p = tab.parts[i];
      if (p.kind === 'arp' || p.kind === 'counter') voiceChord(chord, root, p.center, p.voices, this.arpVoicing[i], this.arpVoicing[i]);
      if (p.kind !== 'pad' || !bar.chordStart) continue;
      if (!this.stemOn[tab.partStem[i]]) continue;
      const v = voiceChord(chord, root, p.center, p.voices, this.voicings[i], this.voicings[i]);
      const dur = chord.bars * barS + 0.15;
      for (let k = 0; k < v.length; k++) this.note(out, p.inst, tab.partStem[i], v[k], t, dur, p.vel, (k - (v.length - 1) / 2) * 0.22, false);
    }
  }

  private keyRoot(): number {
    const theme = this.theme as Theme;
    return theme.root + (theme.id === 'lawn' && (this.variant & 2) !== 0 ? 2 : 0);
  }

  private bright(): number {
    const theme = this.theme;
    if (!theme) return 0.6;
    const b = theme.bright + 0.3 * this.progress + 0.04 * this.level;
    return b < 0 ? 0 : b > 1 ? 1 : b;
  }

  private note(out: EventBuf, inst: InstId, stem: number, midi: number, t: number, dur: number, vel: number, pan: number, jitter: boolean): void {
    const e = out.push();
    e.kind = EV_NOTE;
    e.inst = inst;
    e.stem = stem;
    e.deck = this.deck;
    e.midi = midi;
    let tt = t;
    let v = vel;
    if (jitter) {
      tt += (this.rng.next() * 2 - 1) * CONDUCTOR.jitterS;
      v *= 1 + (this.rng.next() * 2 - 1) * CONDUCTOR.velJitter;
    }
    e.t = tt;
    e.dur = dur;
    e.vel = v < 0 ? 0 : v > 1 ? 1 : v;
    e.pan = pan < -1 ? -1 : pan > 1 ? 1 : pan;
    e.bright = this.bright();
    e.level = 0;
    e.tau = 0;
  }

  /** Length of a pattern note starting at index i: itself plus the holds ('_') after it. */
  private static holdLen(pat: string, i: number): number {
    let n = 1;
    for (let k = i + 1; k < pat.length && pat.charCodeAt(k) === 95; k++) n++;
    return n;
  }

  private playStep(step: number, t: number, out: EventBuf): void {
    const theme = this.theme as Theme;
    const tab = this.tab as ThemeTable;
    const bar = tab.bars[this.barIdx];
    const spb = stepsPerBar(theme);
    const swing = theme.meter === 4 && (step & 1) === 1 ? (theme.swing + this.swingBoost) * this.stepS : 0;
    const ts = t + swing;
    const chord = bar.chord;
    const root = this.keyRoot();
    for (let i = 0; i < tab.parts.length && i < MAX_PARTS; i++) {
      const p = tab.parts[i];
      const stem = tab.partStem[i];
      if (!this.stemOn[stem]) continue;
      switch (p.kind) {
        case 'bass':
          this.bassStep(p, i, step, ts, chord, root, out);
          break;
        case 'arp':
        case 'counter':
          this.arpStep(p, i, stem, step, ts, out);
          break;
        case 'drums':
          this.drumStep(p, stem, step, ts, bar.barInSection === bar.sectionBars - 1 && this.level >= 2, out);
          break;
        case 'motif':
          this.motifStep(p, stem, bar, step, t, out);
          break;
        default:
          break;
      }
    }
    // The motif pointer runs even while its stem is silent, so it can join mid-phrase.
    if (!this.stemOn[3]) this.motifSkip(bar, step);
    this.cueStep(step, t, chord, root, spb, out);
  }

  private bassStep(p: BassPart, i: number, step: number, t: number, chord: Chord, root: number, out: EventBuf): void {
    const theme = this.theme as Theme;
    let pat = p.pats[this.patIdx[i] % p.pats.length];
    let inst = p.inst;
    let vel = p.vel;
    if (this.wendy) {
      // Wendy's pass: a wobbly tuba oom-pah instead of the bass.
      pat = theme.meter === 3 ? 'R...5...5...' : 'R...5...R...5...';
      inst = 'tuba';
      vel = 0.62;
    }
    const c = pat.charCodeAt(step % pat.length);
    if (c === 46 || c === 95 || Number.isNaN(c)) return;
    const bassPc = mod12(root + (chord.bass ?? chord.root));
    let b = p.base + mod12(bassPc - p.base);
    const third = chord.q === 'min' || chord.q === 'min7' || chord.q === 'min9' || chord.q === 'madd9' ? 3 : 4;
    const seventh = chord.q === 'maj7' || chord.q === 'maj9' ? 11 : 10;
    switch (c) {
      case 53: // '5'
        b += 7;
        break;
      case 56: // '8'
        b += 12;
        break;
      case 51: // '3'
        b += third;
        break;
      case 55: // '7'
        b += seventh;
        break;
      case 76: // 'L'
        b -= 5;
        break;
      default:
        break;
    }
    const len = Conductor.holdLen(pat, step % pat.length);
    this.note(out, inst, this.stemOf(i), b, t, len * this.stepS * 0.92, vel, 0, true);
  }

  private stemOf(i: number): number {
    return (this.tab as ThemeTable).partStem[i];
  }

  private arpStep(p: ArpPart, i: number, stem: number, step: number, t: number, out: EventBuf): void {
    const pat = p.pats[this.patIdx[i] % p.pats.length];
    const c = pat.charCodeAt(step % pat.length);
    if (c < 48 || c > 57) return;
    const v = this.arpVoicing[i];
    if (v.length === 0) return;
    const idx = c - 48;
    const midi = v[idx % v.length] + 12 * Math.floor(idx / v.length);
    const len = Conductor.holdLen(pat, step % pat.length);
    let inst = p.inst;
    if (p.kind === 'counter' && (this.variant & 1) !== 0) inst = ALT_COUNTER[inst] ?? inst;
    this.note(out, inst, stem, midi, t, len * this.stepS * 0.95, p.vel, p.pan ?? 0, true);
  }

  private drumStep(p: DrumPart, stem: number, step: number, t: number, fill: boolean, out: EventBuf): void {
    const lines: readonly DrumLine[] = fill && p.fill ? p.fill : p.lines;
    for (let k = 0; k < lines.length; k++) {
      const L = lines[k];
      const c = L.pat.charCodeAt(step % L.pat.length);
      const v = c === 120 ? 1 : c === 111 ? 0.65 : c === 45 ? 0.35 : 0;
      if (v === 0) continue;
      this.note(out, L.inst, stem, 60, t, 0.2, L.vel * v, L.pan ?? 0, true);
    }
  }

  private motifOf(): readonly (readonly [number, number, number])[] {
    return (this.theme as Theme).meter === 3 ? MOTIF_34 : MOTIF_44;
  }

  /** Beats since the section started, at this step. */
  private sectionBeat(bar: BarInfo, step: number): number {
    return (bar.barInSection * stepsPerBar(this.theme as Theme) + step) / 4;
  }

  private motifRange(): void {
    const m = this.motifOf();
    const hb = motifBeats(m) / 2;
    const lo = this.motifHalf * hb;
    let i = 0;
    while (i < m.length && m[i][0] < lo) i++;
    this.motifPtr = i;
    let j = i;
    while (j < m.length && m[j][0] < lo + hb) j++;
    this.motifEnd = j;
  }

  private motifSkip(bar: BarInfo, step: number): void {
    if (this.motifHalf < 0) return;
    if (this.motifPtr < 0) this.motifRange();
    const m = this.motifOf();
    const hb = motifBeats(m) / 2;
    const stretch = this.motifStretch();
    const beat = this.sectionBeat(bar, step) + 0.25;
    while (this.motifPtr < this.motifEnd && (m[this.motifPtr][0] - this.motifHalf * hb) * stretch < beat) this.motifPtr++;
  }

  private motifStretch(): number {
    const tab = this.tab as ThemeTable;
    for (let i = 0; i < tab.parts.length; i++) {
      const p = tab.parts[i];
      if (p.kind === 'motif') return p.stretch ?? 1;
    }
    return 1;
  }

  private motifStep(p: MotifPart, stem: number, bar: BarInfo, step: number, t: number, out: EventBuf): void {
    if (this.motifHalf < 0) return;
    if (this.motifPtr < 0) this.motifRange();
    const theme = this.theme as Theme;
    const m = this.motifOf();
    const hb = motifBeats(m) / 2;
    const stretch = p.stretch ?? 1;
    const beatS = this.stepS * 4;
    const here = this.sectionBeat(bar, step);
    const root = this.keyRoot() + 12 * p.oct;
    while (this.motifPtr < this.motifEnd) {
      const n = m[this.motifPtr];
      const at = (n[0] - this.motifHalf * hb) * stretch;
      if (at >= here + 0.25 - 1e-9) break;
      this.motifPtr++;
      if (at < here - 1e-9) continue;
      const midi = pentMidi(root, theme.mode, n[1]);
      this.note(out, p.inst, stem, midi, t + (at - here) * beatS, n[2] * stretch * beatS * 0.94, p.vel, 0.05, true);
    }
  }

  /** Cue line: the ride riser, the rumble's heartbeat, Crystal Rain's shimmer. */
  private cueStep(step: number, t: number, chord: Chord, root: number, spb: number, out: EventBuf): void {
    if (this.tension) {
      // Lub-dub on every beat.
      if (step % 4 === 0) {
        this.note(out, 'kick', STEM_CUE, 40, t, 0.2, 0.55, 0, false);
        this.note(out, 'kick', STEM_CUE, 38, t + 0.17, 0.2, 0.38, 0, false);
      }
      return;
    }
    if (this.riser && step % 2 === 0) {
      const tones = this.chordTones;
      voiceChord(chord, root, 72, 4, tones, tones);
      const k = (this.barIdx * spb + step) >> 1;
      const span = tones.length * 2;
      let idx = k % span;
      if (this.riser === 'down') idx = span - 1 - idx;
      const midi = tones[idx % tones.length] + 12 * (Math.floor(idx / tones.length) - (this.riser === 'down' ? 0 : 1));
      const p = this.riserP < 0 ? 0 : this.riserP > 1 ? 1 : this.riserP;
      const vel = this.riser === 'up' ? 0.16 + 0.3 * p : 0.42 - 0.26 * p;
      this.note(out, 'harp', STEM_CUE, midi, t, this.stepS * 2, vel, idx % 2 === 0 ? -0.3 : 0.3, true);
    }
    if (this.shimmer && this.rng.next() < 0.3) {
      const tones = this.chordTones;
      voiceChord(chord, root, 86, 4, tones, tones);
      this.note(out, 'celesta', STEM_CUE, tones[this.rng.int(0, tones.length - 1)], t, 0.5, 0.16, this.rng.next() * 1.2 - 0.6, true);
    }
  }

  /** The escape's resolve: a bright tonic chord on the cue line. */
  private playResolve(t: number, out: EventBuf): void {
    const theme = this.theme as Theme;
    const root = this.keyRoot();
    const major: Chord = theme.mode === 'major' ? RESOLVE_MAJOR : RESOLVE_SUS;
    const tones = this.chordTones;
    voiceChord(major, root, 74, 4, tones, tones);
    for (let k = 0; k < tones.length; k++) {
      this.note(out, 'celesta', STEM_CUE, tones[k], t + k * 0.045, 1.2, 0.4, (k - 1.5) * 0.3, false);
      this.note(out, 'padGlass', STEM_CUE, tones[k] - 12, t, 1.6, 0.3, 0, false);
    }
  }
}

const RESOLVE_MAJOR: Chord = { root: 0, q: 'add9', bars: 1 };
const RESOLVE_SUS: Chord = { root: 0, q: 'sus2', bars: 1 };
/** Under the rebirth motif: I, IV, V, I (add9 on the last). */
const CINEMATIC_CHORDS: readonly Chord[] = [
  { root: 0, q: 'maj', bars: 1 },
  { root: 5, q: 'maj', bars: 1 },
  { root: 7, q: 'sus4', bars: 1 },
  { root: 0, q: 'add9', bars: 1 },
];

export type { PadPart };
