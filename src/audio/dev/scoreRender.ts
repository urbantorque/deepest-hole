/**
 * Roadmap Phase 6 (the Deep Score). Offline renders of the score for listening and measurement.
 * Dev only: the game never imports this module (`__dh.scoreRender`, `__dh.scoreScenes`, and
 * tools/music.mjs, which writes WAV previews to audio-previews/).
 *
 * A scene is a timeline of what the director would do (place, level, cues), rendered through the
 * game's own graph: AudioEngine.bindMeasure builds the master chain on an OfflineAudioContext and a
 * ScoreRuntime plays on it with its normal voice budget. The context suspends every TICK_S so the
 * runtime is ticked the way the game loop ticks it (the audio clock moves, voices are reclaimed and
 * stolen as in play). Scenes can add the Singing Hole playing along (ore notes snapped to the chord
 * and the beat, cadences resolved), so the previews are what a player digging would hear.
 *
 * measure() reports, after the limiter (dBFS):
 *  - peakDb     sample peak;
 *  - medDb / maxDb / minDb  momentary loudness: the mid signal K-weighted (the BS.1770 pre-filter
 *               LUFS uses: a high shelf and a low cut, so the bass does not swamp it), RMS over
 *               400 ms with a 100 ms hop: median, loudest and quietest window after the first
 *               second (about LUFS momentary, + 0.7);
 *  - lowDb      the share below ~120 Hz (RMS of a 2-pole lowpass of the mid over the whole RMS);
 *  - quietS     the longest stretch under QUIET_DB (the score should never drop out);
 *  - speed      seconds of audio rendered per wall second. Information only: in headless Chromium
 *               it is mostly the suspend round trips and varies 2x between identical runs.
 */
import { AudioEngine } from '../engine';
import * as sfx from '../sfx';
import { SingingHole, newCadenceOut, newNoteOut } from '../singing';
import { ScoreRuntime } from '../score/score';
import { syncCadence, syncOreNote } from '../score/sync';
import { PLACES, type PlaceId } from '../score/themes';

export const TICK_S = 0.05;
/** Level measurements: ticks this long (under SCORE.lookaheadS), so speed means something. */
export const MEASURE_TICK_S = 0.25;
/** A window this quiet counts as a drop-out (dBFS momentary). */
export const QUIET_DB = -55;

/** The Singing Hole's layer for a place (Gerald's hall and the Void share the Void's key). */
export const PLACE_LAYER: Readonly<Record<PlaceId, number>> = {
  lawn: 0,
  topsoil: 0,
  clay: 1,
  stone: 2,
  basalt: 3,
  crystal: 4,
  magma: 5,
  gerald: 6,
  void: 6,
};

export interface SceneStep {
  at: number;
  place?: PlaceId;
  level?: number;
  /** 'on' starts the rumble; 'escape' resolves it; 'cavein' plays the tuba. */
  tension?: 'on' | 'escape' | 'cavein';
  riser?: 'up' | 'down' | null;
  wendy?: boolean;
  shimmer?: boolean;
  gold?: boolean;
  lode?: boolean;
  progress?: number;
  variant?: number;
  /** Ore notes from here on, about this often (0 = stop). */
  oreEvery?: number;
  /** Gerald's snores from here on (every 4.5 s), locking his waltz. */
  snores?: boolean;
  duck?: number;
  flourish?: boolean;
  motif?: boolean;
  /** Stop or start the score (the ore-only reference plays the Singing Hole alone). */
  music?: boolean;
}

export interface Scene {
  readonly name: string;
  readonly seconds: number;
  readonly steps: readonly SceneStep[];
  /**
   * The context suspends every tickS, so the clock moves as in play (voices reclaimed and stolen,
   * cues timed). Previews tick every TICK_S like the game loop; the level measurements tick every
   * MEASURE_TICK_S (the score alone), so the suspend round trips cost little and the render speed
   * is mostly the graph's own cost.
   */
  readonly tickS: number;
}

export interface SceneRow {
  name: string;
  seconds: number;
  peakDb: number;
  medDb: number;
  maxDb: number;
  minDb: number;
  lowDb: number;
  quietS: number;
  speed: number;
  notes: number;
  stolen: number;
  oreNotes: number;
}

const db = (x: number): number => (x > 1e-9 ? 20 * Math.log10(x) : -180);

/** Render a scene: the stereo buffer and how long it took. */
export async function renderScene(scene: Scene, sampleRate = 44100, seed = 0x5c0e): Promise<{ buf: AudioBuffer; wallS: number; notes: number; stolen: number; oreNotes: number }> {
  const len = Math.ceil(scene.seconds * sampleRate);
  const off = new OfflineAudioContext(2, len, sampleRate);
  const engine = new AudioEngine(() => null);
  engine.bindMeasure(off);
  const score = new ScoreRuntime(engine, null, false, seed);
  const tickS = scene.tickS;
  if (!score.ensure()) throw new Error('score graph failed');
  const c = score.conductor;
  const singing = new SingingHole();
  const note = newNoteOut();
  const cad = newCadenceOut();
  const steps = scene.steps.slice().sort((a, b) => a.at - b.at);
  let si = 0;
  let oreEvery = 0;
  let oreNext = 0;
  let oreNotes = 0;
  let snores = false;
  let snoreNext = 0;
  let k = 0;
  let rng = seed >>> 0;
  const rand = (): number => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 4294967296;
  };
  const apply = (s: SceneStep, now: number): void => {
    if (s.place) {
      c.request(s.place);
      orePlace = s.place;
    }
    if (s.level !== undefined) c.target = s.level;
    if (s.riser !== undefined) c.riser = s.riser;
    if (s.wendy !== undefined) c.wendy = s.wendy;
    if (s.shimmer !== undefined) c.shimmer = s.shimmer;
    if (s.gold !== undefined) c.swingBoost = s.gold ? 0.1 : 0;
    if (s.lode !== undefined) c.tempoMult = s.lode ? 1.08 : 1;
    if (s.progress !== undefined) c.progress = s.progress;
    if (s.variant !== undefined) c.variant = s.variant;
    if (s.oreEvery !== undefined) {
      oreEvery = s.oreEvery;
      oreNext = now + 0.3;
    }
    if (s.snores !== undefined) {
      snores = s.snores;
      snoreNext = now + 0.5;
    }
    if (s.tension === 'on') score.tension(true, false);
    else if (s.tension === 'escape') score.tension(false, true);
    else if (s.tension === 'cavein') score.tension(false, false);
    if (s.duck !== undefined) score.duck(s.duck, 2);
    if (s.flourish) score.flourish();
    if (s.motif) score.motifCue();
    if (s.music !== undefined) score.setMusic(s.music);
  };
  let orePlace: PlaceId = 'lawn';
  const place = (): PlaceId => c.placeId ?? orePlace;
  const tick = (now: number): void => {
    while (si < steps.length && steps[si].at <= now + 1e-9) apply(steps[si++], now);
    if (c.riser) c.riserP = (c.riserP + tickS / 4) % 1;
    score.tick(now);
    if (snores && now >= snoreNext) {
      snoreNext += 4.5;
      c.lock(now + 1.05);
    }
    if (oreEvery > 0 && now >= oreNext) {
      oreNext = now + oreEvery * (0.6 + 0.8 * rand());
      const r = rand();
      const rarity = r < 0.8 ? 0 : r < 0.95 ? 1 : 2;
      singing.activity(now);
      singing.ore(rarity, PLACE_LAYER[place()], 0, false, now, now, note);
      const t = syncOreNote(c, note, now + 0.01);
      if (sfx.oreNote(engine, note, t)) oreNotes++;
    }
    if (singing.poll(now, cad)) {
      const t = now + 0.01;
      syncCadence(c, cad, t);
      sfx.cadence(engine, cad, t);
    }
  };
  // Suspend every tick: the audio clock reads the tick's time while it is scheduled.
  for (k = 1; k * tickS < scene.seconds; k++) {
    const at = k * tickS;
    off.suspend(at).then(
      () => {
        tick(off.currentTime);
        void off.resume();
      },
      () => undefined,
    );
  }
  tick(0);
  const w0 = performance.now();
  const buf = await off.startRendering();
  const wallS = (performance.now() - w0) / 1000;
  engine.unbindOffline();
  return { buf, wallS, notes: score.notes, stolen: score.stolen, oreNotes };
}

/** Loudness, peak, low end and drop-outs of a rendered buffer (see the file comment). */
export function measure(name: string, buf: AudioBuffer, wallS: number, extra: { notes: number; stolen: number; oreNotes: number }): SceneRow {
  const L = buf.getChannelData(0);
  const R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  const sr = buf.sampleRate;
  const n = L.length;
  let peak = 0;
  // 2-pole lowpass at ~120 Hz (RBJ) on the mid signal.
  const w = (2 * Math.PI * 120) / sr;
  const alpha = Math.sin(w) / (2 * 0.7071);
  const cw = Math.cos(w);
  const a0 = 1 + alpha;
  const b0 = (1 - cw) / 2 / a0;
  const b1 = (1 - cw) / a0;
  const b2 = b0;
  const a1 = (-2 * cw) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let sumAll = 0;
  let sumLow = 0;
  const mid = new Float32Array(n);
  const kw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const l = L[i];
    const r = R[i];
    const al = l < 0 ? -l : l;
    const ar = r < 0 ? -r : r;
    if (al > peak) peak = al;
    if (ar > peak) peak = ar;
    const m = (l + r) * 0.5;
    mid[i] = m;
    const y = b0 * m + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = m;
    y2 = y1;
    y1 = y;
    sumAll += m * m;
    sumLow += y * y;
  }
  kWeight(mid, kw, sr);
  const win = Math.floor(sr * 0.4);
  const hop = Math.floor(sr * 0.1);
  const vals: number[] = [];
  let quiet = 0;
  let quietMax = 0;
  for (let s = Math.floor(sr); s + win <= n; s += hop) {
    let e = 0;
    for (let i = s; i < s + win; i++) e += kw[i] * kw[i];
    const v = db(Math.sqrt(e / win));
    vals.push(v);
    if (v < QUIET_DB) {
      quiet += 0.1;
      if (quiet > quietMax) quietMax = quiet;
    } else quiet = 0;
  }
  vals.sort((a, b) => a - b);
  const med = vals.length ? vals[Math.floor(vals.length / 2)] : -180;
  return {
    name,
    seconds: n / sr,
    peakDb: round1(db(peak)),
    medDb: round1(med),
    maxDb: round1(vals.length ? vals[vals.length - 1] : -180),
    minDb: round1(vals.length ? vals[0] : -180),
    lowDb: round1(sumAll > 0 ? db(Math.sqrt(sumLow / sumAll)) : -180),
    quietS: round1(quietMax),
    speed: wallS > 0 ? round1(n / sr / wallS) : -1,
    notes: extra.notes,
    stolen: extra.stolen,
    oreNotes: extra.oreNotes,
  };
}

/** RBJ biquad coefficients [b0, b1, b2, a1, a2] (a0 = 1). */
function biquad(type: 'highshelf' | 'highpass', f0: number, q: number, gainDb: number, sr: number): number[] {
  const w = (2 * Math.PI * f0) / sr;
  const cw = Math.cos(w);
  const sw = Math.sin(w);
  const alpha = sw / (2 * q);
  if (type === 'highpass') {
    const a0 = 1 + alpha;
    return [(1 + cw) / 2 / a0, -(1 + cw) / a0, (1 + cw) / 2 / a0, (-2 * cw) / a0, (1 - alpha) / a0];
  }
  const A = Math.pow(10, gainDb / 40);
  const sq = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 - (A - 1) * cw + sq;
  return [
    (A * (A + 1 + (A - 1) * cw + sq)) / a0,
    (-2 * A * (A - 1 + (A + 1) * cw)) / a0,
    (A * (A + 1 + (A - 1) * cw - sq)) / a0,
    (2 * (A - 1 - (A + 1) * cw)) / a0,
    (A + 1 - (A - 1) * cw - sq) / a0,
  ];
}

function runBiquad(c: number[], x: Float32Array, y: Float32Array): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = c[0] * x[i] + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
}

/** The BS.1770 K-weighting pre-filter (shelf +4 dB above ~1.7 kHz, low cut at ~38 Hz). */
function kWeight(x: Float32Array, out: Float32Array, sr: number): void {
  runBiquad(biquad('highshelf', 1681.97, 0.7072, 4, sr), x, out);
  runBiquad(biquad('highpass', 38.13, 0.5003, 0, sr), out, out);
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

/** 16-bit PCM WAV of a buffer, base64 (to hand to Node from the page). */
export function wavBase64(buf: AudioBuffer): string {
  const ch = buf.numberOfChannels;
  const n = buf.length;
  const bytes = new Uint8Array(44 + n * ch * 2);
  const v = new DataView(bytes.buffer);
  const str = (o: number, s: string): void => {
    for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i);
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * ch * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, buf.sampleRate, true);
  v.setUint32(28, buf.sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * ch * 2, true);
  const data: Float32Array[] = [];
  for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const x = data[c][i];
      const s = x < -1 ? -1 : x > 1 ? 1 : x;
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  let bin = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CH)));
  return btoa(bin);
}

// ---- the scenes ---------------------------------------------------------------------------

/** One place at one level, with the Singing Hole playing along from Pulse up. */
export function levelScene(place: PlaceId, level: number, seconds = 24): Scene {
  const steps: SceneStep[] = [{ at: 0, place, level, progress: 0.4, snores: place === 'gerald' }];
  return { name: `${place}.L${level}`, seconds, steps, tickS: MEASURE_TICK_S };
}

/** A place from Breath to Peak, 12 s each, ore notes from Pulse on. */
export function placeScene(place: PlaceId): Scene {
  const steps: SceneStep[] = [
    { at: 0, place, level: 0, progress: 0.2, snores: place === 'gerald' },
    { at: 12, level: 1, oreEvery: 1.1 },
    { at: 24, level: 2, progress: 0.5 },
    { at: 36, level: 3, progress: 0.8 },
  ];
  return { name: `place-${place}`, seconds: 50, steps, tickS: TICK_S };
}

/** The whole way down: every place at Pulse and Groove, a lift riser between them. */
export function descentScene(): Scene {
  const steps: SceneStep[] = [];
  const seq: PlaceId[] = ['lawn', 'topsoil', 'clay', 'stone', 'basalt', 'crystal', 'magma', 'gerald', 'void'];
  let t = 0;
  for (let i = 0; i < seq.length; i++) {
    const p = seq[i];
    const lawn = p === 'lawn';
    steps.push({ at: t, place: p, level: lawn ? 2 : 1, riser: null, progress: 0.3, oreEvery: lawn ? 0 : 1.2, snores: p === 'gerald' });
    steps.push({ at: t + 8, level: lawn ? 2 : 2, progress: 0.7 });
    if (i < seq.length - 1) steps.push({ at: t + 14, riser: 'down', oreEvery: 0 });
    t += 17;
  }
  return { name: 'descent', seconds: t + 4, steps, tickS: TICK_S };
}

/** Every cue in Stone (and the Crystal Rain in the Caverns), then the rebirth motif. */
export function cuesScene(): Scene {
  const steps: SceneStep[] = [
    { at: 0, place: 'stone', level: 2, oreEvery: 1.2 },
    { at: 8, tension: 'on', oreEvery: 0 },
    { at: 13, tension: 'escape' },
    { at: 14, oreEvery: 1.2 },
    { at: 21, tension: 'on', oreEvery: 0 },
    { at: 25, tension: 'cavein' },
    { at: 31, level: 1, wendy: true, oreEvery: 1.4 },
    { at: 42, wendy: false, level: 3, gold: true },
    { at: 54, gold: false, lode: true },
    { at: 64, lode: false, place: 'crystal', level: 2, shimmer: true },
    { at: 76, shimmer: false, riser: 'up', oreEvery: 0 },
    { at: 80, riser: null, place: 'lawn', level: 2, flourish: true },
    { at: 88, motif: true },
  ];
  return { name: 'cues', seconds: 96, steps, tickS: TICK_S };
}

/** Field 2 and 3 variations of the lawn (counter instrument, brighter key). */
export function rebirthScene(): Scene {
  return {
    name: 'lawn-fields',
    seconds: 48,
    tickS: TICK_S,
    steps: [
      { at: 0, place: 'lawn', level: 2, variant: 0 },
      { at: 16, place: 'topsoil', variant: 1 },
      { at: 17, place: 'lawn', level: 2 },
      { at: 32, place: 'topsoil', variant: 3 },
      { at: 33, place: 'lawn', level: 3 },
    ],
  };
}

export function allPreviewScenes(): Scene[] {
  const out: Scene[] = [descentScene(), cuesScene(), rebirthScene()];
  for (const p of PLACES) out.push(placeScene(p));
  return out;
}

/** The Singing Hole alone (no score) in a place: the reference the score must sit under. */
export function oreScene(place: PlaceId, seconds = 24): Scene {
  return { name: `ore.${place}`, seconds, steps: [{ at: 0, place, music: false, oreEvery: 1.1 }], tickS: TICK_S };
}

export function allLevelScenes(seconds = 24): Scene[] {
  const out: Scene[] = [];
  for (const p of PLACES) {
    for (let l = 0; l <= 3; l++) out.push(levelScene(p, l, seconds));
    if (p !== 'lawn') out.push(oreScene(p, seconds));
  }
  return out;
}

/** Render and measure one scene by name (levels: 'stone.L2'; previews: 'descent', 'place-stone'). */
export async function sceneByName(name: string, seconds?: number): Promise<Scene> {
  const all = [...allPreviewScenes(), ...allLevelScenes(seconds)];
  const s = all.find((x) => x.name === name);
  if (!s) throw new Error(`no scene ${name}`);
  return s;
}

export async function renderAndMeasure(name: string, wav: boolean, seconds?: number): Promise<{ row: SceneRow; wav: string | null }> {
  const scene = await sceneByName(name, seconds);
  const r = await renderScene(scene);
  // A preview's wall time is mostly its suspend round trips, not the graph: no speed for it.
  return { row: measure(scene.name, r.buf, scene.tickS >= MEASURE_TICK_S ? r.wallS : 0, r), wav: wav ? wavBase64(r.buf) : null };
}

/** The scene names: previews first, then every place at every level. */
export function sceneNames(): { previews: string[]; levels: string[] } {
  return { previews: allPreviewScenes().map((s) => s.name), levels: allLevelScenes().map((s) => s.name) };
}

// ---- instrument calibration ---------------------------------------------------------------

/** A typical note for each family (MIDI) and how long it is held. */
function calNote(id: string): { midi: number; dur: number } {
  if (id.startsWith('pad')) return { midi: 62, dur: 2 };
  if (id === 'bassPluck' || id === 'bassSub' || id === 'tuba') return { midi: 40, dur: 0.5 };
  if (id === 'whistle' || id === 'ocarina' || id === 'flute' || id === 'horn') return { midi: 74, dur: 0.6 };
  if (id === 'harp' || id === 'nylon' || id === 'felt' || id === 'epiano' || id === 'pluckSynth') return { midi: 64, dur: 0.3 };
  if (id === 'kalimba' || id === 'musicBox' || id === 'celesta' || id === 'glock') return { midi: 76, dur: 0.3 };
  return { midi: 60, dur: 0.2 };
}

export interface InstLevel {
  inst: string;
  midi: number;
  /** Loudest 100 ms RMS of one note at velocity 1, raw (no bus, reverb or master chain), dBFS. */
  loudDb: number;
  peakDb: number;
}

/** Each instrument alone at velocity 1 and full brightness 0.5, raw: the basis of INST_TRIM. */
export async function instrumentLevels(sampleRate = 44100): Promise<InstLevel[]> {
  const { PLAYERS } = await import('../score/players');
  const { midiHz } = await import('../singing');
  const { BUS, PRIO } = await import('../engine');
  const out: InstLevel[] = [];
  for (const id of Object.keys(PLAYERS) as (keyof typeof PLAYERS)[]) {
    const { midi, dur } = calNote(id);
    const len = Math.ceil(3.5 * sampleRate);
    const off = new OfflineAudioContext(1, len, sampleRate);
    const e = new AudioEngine(() => null);
    e.bindOffline(off, null, null);
    const v = e.voice(BUS.music, PRIO.low, 0.05);
    if (!v) continue;
    PLAYERS[id](e, v, midiHz(midi), 0.05, dur, 1, 0.5, false);
    const buf = await off.startRendering();
    e.unbindOffline();
    const d = buf.getChannelData(0);
    const win = Math.floor(sampleRate * 0.1);
    const hop = Math.floor(sampleRate * 0.01);
    let best = 0;
    let peak = 0;
    for (let i = 0; i < d.length; i++) {
      const a = d[i] < 0 ? -d[i] : d[i];
      if (a > peak) peak = a;
    }
    for (let s = 0; s + win <= d.length; s += hop) {
      let sum = 0;
      for (let i = s; i < s + win; i++) sum += d[i] * d[i];
      if (sum > best) best = sum;
    }
    out.push({ inst: id, midi, loudDb: round1(db(Math.sqrt(best / win))), peakDb: round1(db(peak)) });
  }
  return out;
}
