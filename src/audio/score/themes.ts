/**
 * Roadmap Phase 6 (the Deep Score). The nine places and their music, as data. Each theme is in its
 * layer's key and mode (src/audio/singing.ts LAYER_MUSIC), so the Singing Hole's ore notes always
 * fit; the lawn shares Topsoil's key and Gerald's hall the Void's tonic.
 *
 * A theme is a form of sections (A and B, four chord slots each) and four stems that fade in on bar
 * lines as the game gets busier (conductor.ts):
 *   0 Breath  pads and a bass note       always, in that place
 *   1 Pulse   bassline and ostinato      while you dig (the lawn's resting level is 2)
 *   2 Groove  percussion, counter-melody a digging streak, chains, blasts, combos, a close rival
 *   3 Peak    the motif                   events, races, x5 combos (and on the lawn every other pass)
 *
 * Pattern strings have one character per 16th note (16 per 4/4 bar, 12 per 3/4 bar):
 *   arp / counter  '0'..'9' chord tone (index into the voiced chord, wrapping up an octave), '_' hold
 *                  the previous note one more 16th, '.' rest.
 *   bass           'R' root (or the slash bass), '5' fifth, '8' octave, '3' third, '7' seventh,
 *                  'L' the fifth below, '_' hold, '.' rest.
 *   drums          'x' full, 'o' medium, '-' ghost, '.' none.
 * A part with several patterns picks one per section (seeded), so passes never repeat exactly.
 */
import type { ScaleMode } from '../singing';
import type { Chord } from './theory';

export type PlaceId = 'lawn' | 'topsoil' | 'clay' | 'stone' | 'basalt' | 'crystal' | 'magma' | 'gerald' | 'void';
export const PLACES: readonly PlaceId[] = ['lawn', 'topsoil', 'clay', 'stone', 'basalt', 'crystal', 'magma', 'gerald', 'void'];
/** The place of each layer (Topsoil..Void). */
export const LAYER_PLACE: readonly PlaceId[] = ['topsoil', 'clay', 'stone', 'basalt', 'crystal', 'magma', 'void'];

/** Every score instrument (src/audio/score/players.ts). */
export type InstId =
  // pads
  | 'padWarm'
  | 'padSoft'
  | 'padAir'
  | 'padDark'
  | 'padChoir'
  | 'padGlass'
  | 'padBrass'
  | 'padString'
  // basses
  | 'bassPluck'
  | 'bassSub'
  | 'tuba'
  // keys, plucks and mallets
  | 'nylon'
  | 'kalimba'
  | 'felt'
  | 'epiano'
  | 'musicBox'
  | 'celesta'
  | 'glock'
  | 'pluckSynth'
  | 'harp'
  // leads
  | 'whistle'
  | 'ocarina'
  | 'flute'
  | 'horn'
  // drums
  | 'kick'
  | 'shaker'
  | 'hat'
  | 'brush'
  | 'rim'
  | 'wood'
  | 'hand'
  | 'tom'
  | 'taiko';

export interface PadPart {
  readonly kind: 'pad';
  readonly inst: InstId;
  /** MIDI note the voicing centres on. */
  readonly center: number;
  readonly voices: number;
  readonly vel: number;
}
export interface BassPart {
  readonly kind: 'bass';
  readonly inst: InstId;
  /** MIDI register of the bass root (the chord root is placed in [base, base + 11]). */
  readonly base: number;
  readonly pats: readonly string[];
  readonly vel: number;
}
export interface ArpPart {
  readonly kind: 'arp' | 'counter';
  readonly inst: InstId;
  readonly center: number;
  readonly voices: number;
  readonly pats: readonly string[];
  readonly vel: number;
  readonly pan?: number;
}
export interface DrumLine {
  readonly inst: InstId;
  readonly pat: string;
  readonly vel: number;
  readonly pan?: number;
}
export interface DrumPart {
  readonly kind: 'drums';
  readonly lines: readonly DrumLine[];
  /** Played instead of `lines` on the last bar of a section from the Groove level up. */
  readonly fill?: readonly DrumLine[];
}
export interface MotifPart {
  readonly kind: 'motif';
  readonly inst: InstId;
  /** Octaves above the theme root for pentatonic step 0. */
  readonly oct: number;
  readonly vel: number;
  /** Time stretch (2 = half speed, the Void). */
  readonly stretch?: number;
}
export type Part = PadPart | BassPart | ArpPart | DrumPart | MotifPart;

export interface Theme {
  readonly id: PlaceId;
  /** Key tonic (MIDI). Equals the layer's LAYER_MUSIC root for the seven layers. */
  readonly root: number;
  /** Pentatonic family for the motif (the Singing Hole's mode). */
  readonly mode: ScaleMode;
  readonly bpm: number;
  readonly meter: 3 | 4;
  /** Off-beat 16ths are delayed by this fraction of a 16th (0 = straight). */
  readonly swing: number;
  /** Base pad and pluck brightness 0..1 (filter cutoffs). */
  readonly bright: number;
  readonly A: readonly Chord[];
  readonly B: readonly Chord[];
  readonly form: string;
  readonly stems: readonly [readonly Part[], readonly Part[], readonly Part[], readonly Part[]];
  /** Lowest level the motif plays at (default 3, the Peak). */
  readonly motifFrom?: number;
  /** When below the Peak, the motif plays on every Nth form pass only (default 1). */
  readonly motifEvery?: number;
  /** Resting level in this place when nothing is happening (default 0). */
  readonly rest?: number;
}

const ARP8 = ['0.2.1.2.3.2.1.2.', '0.2.3.2.1.2.3.2.'];

export const THEMES: Readonly<Record<PlaceId, Theme>> = {
  // Home: sunny, a whistled tune over fingerpicked nylon.
  lawn: {
    id: 'lawn',
    root: 60,
    mode: 'major',
    bpm: 100,
    meter: 4,
    swing: 0.08,
    bright: 0.62,
    A: [
      { root: 0, q: 'add9', bars: 1 },
      { root: 9, q: 'min7', bars: 1 },
      { root: 5, q: 'maj7', bars: 1 },
      { root: 7, q: 'six', bars: 1 },
    ],
    B: [
      { root: 5, q: 'maj7', bars: 1 },
      { root: 4, q: 'min7', bars: 1 },
      { root: 2, q: 'min7', bars: 1 },
      { root: 7, q: 'sus47', bars: 1 },
    ],
    form: 'AABA',
    stems: [
      [
        { kind: 'pad', inst: 'padWarm', center: 62, voices: 4, vel: 0.46 },
        { kind: 'bass', inst: 'bassPluck', base: 36, pats: ['R.......5.......', 'R.......5...R...'], vel: 0.6 },
      ],
      [{ kind: 'arp', inst: 'nylon', center: 57, voices: 4, pats: ARP8, vel: 0.42, pan: -0.15 }],
      [
        { kind: 'drums', lines: [{ inst: 'shaker', pat: '-.--o.---.--o.--', vel: 0.3, pan: 0.3 }, { inst: 'kick', pat: 'x.......x.......', vel: 0.32 }] },
        { kind: 'counter', inst: 'glock', center: 79, voices: 3, pats: ['........2.......', '....1.......2...', '..........0.2...'], vel: 0.26, pan: 0.25 },
      ],
      [{ kind: 'motif', inst: 'whistle', oct: 1, vel: 0.5 }],
    ],
    motifFrom: 2,
    motifEvery: 2,
    rest: 2,
  },
  // Topsoil: bouncy and curious; kalimba ostinato, woodblock backbeat.
  topsoil: {
    id: 'topsoil',
    root: 60,
    mode: 'major',
    bpm: 100,
    meter: 4,
    swing: 0.14,
    bright: 0.58,
    A: [
      { root: 0, q: 'maj', bars: 1 },
      { root: 5, q: 'maj', bass: 0, bars: 1 },
      { root: 0, q: 'add9', bars: 1 },
      { root: 7, q: 'maj', bars: 1 },
    ],
    B: [
      { root: 9, q: 'min7', bars: 1 },
      { root: 5, q: 'maj7', bars: 1 },
      { root: 0, q: 'maj', bars: 1 },
      { root: 7, q: 'sus47', bars: 1 },
    ],
    form: 'AABA',
    stems: [
      [
        { kind: 'pad', inst: 'padSoft', center: 62, voices: 3, vel: 0.42 },
        { kind: 'bass', inst: 'bassPluck', base: 36, pats: ['R..5R..5R..5R.8.', 'R...5...R...5.R.'], vel: 0.32 },
      ],
      [{ kind: 'arp', inst: 'kalimba', center: 62, voices: 4, pats: ['0.1.2.1.0.1.2.1.', '0..2.1..0..2.1.3'], vel: 0.38, pan: 0.15 }],
      [
        {
          kind: 'drums',
          lines: [
            { inst: 'kick', pat: 'x.......x.......', vel: 0.42 },
            { inst: 'wood', pat: '....x.......x..o', vel: 0.34, pan: -0.2 },
            { inst: 'shaker', pat: '..-...-...-...-.', vel: 0.26, pan: 0.3 },
          ],
          fill: [
            { inst: 'kick', pat: 'x.......x.......', vel: 0.42 },
            { inst: 'wood', pat: '....x...x.o.o-oo', vel: 0.36, pan: -0.2 },
          ],
        },
        { kind: 'counter', inst: 'felt', center: 74, voices: 3, pats: ['......2.......1.', '..0.......2.....', '........1.2.0...'], vel: 0.28, pan: -0.2 },
      ],
      [{ kind: 'motif', inst: 'ocarina', oct: 1, vel: 0.48 }],
    ],
  },
  // Clay: warm and folky; kalimba, hand drum, a soft wooden flute.
  clay: {
    id: 'clay',
    root: 65,
    mode: 'major',
    bpm: 94,
    meter: 4,
    swing: 0.1,
    bright: 0.5,
    A: [
      { root: 0, q: 'maj', bars: 1 },
      { root: 7, q: 'maj', bass: 4, bars: 1 },
      { root: 9, q: 'min7', bars: 1 },
      { root: 5, q: 'maj7', bars: 1 },
    ],
    B: [
      { root: 2, q: 'min7', bars: 1 },
      { root: 5, q: 'maj', bars: 1 },
      { root: 0, q: 'maj', bass: 4, bars: 1 },
      { root: 7, q: 'sus4', bars: 1 },
    ],
    form: 'AABA',
    stems: [
      [
        { kind: 'pad', inst: 'padWarm', center: 62, voices: 4, vel: 0.44 },
        { kind: 'bass', inst: 'bassPluck', base: 36, pats: ['R.....5.R.......', 'R.....5.R...3...'], vel: 0.55 },
      ],
      [{ kind: 'arp', inst: 'kalimba', center: 67, voices: 4, pats: ['0.1.2.0.1.2.3.2.', '0..1..2.3..2..1.'], vel: 0.36, pan: 0.2 }],
      [
        {
          kind: 'drums',
          lines: [
            { inst: 'hand', pat: 'o..x..o...x.o..-', vel: 0.42, pan: -0.15 },
            { inst: 'shaker', pat: '-.-.-.-.-.-.-.-.', vel: 0.2, pan: 0.3 },
          ],
          fill: [{ inst: 'hand', pat: 'o..x..o.x.o.xoxo', vel: 0.44, pan: -0.15 }],
        },
        { kind: 'counter', inst: 'felt', center: 74, voices: 3, pats: ['....2.......1...', '..........0.2...', '2.......1.......'], vel: 0.27 },
      ],
      [{ kind: 'motif', inst: 'flute', oct: 1, vel: 0.46 }],
    ],
  },
  // Stone: spacious and echoing; slow felt piano, brushes, a glowing electric piano tune.
  stone: {
    id: 'stone',
    root: 62,
    mode: 'major',
    bpm: 88,
    meter: 4,
    swing: 0,
    bright: 0.55,
    A: [
      { root: 0, q: 'add9', bars: 1 },
      { root: 9, q: 'min7', bars: 1 },
      { root: 5, q: 'maj7', bars: 1 },
      { root: 7, q: 'sus4', bars: 1 },
    ],
    B: [
      { root: 2, q: 'min7', bars: 1 },
      { root: 5, q: 'maj7', bars: 1 },
      { root: 0, q: 'maj', bass: 4, bars: 1 },
      { root: 7, q: 'sus47', bars: 1 },
    ],
    form: 'AABA',
    stems: [
      [
        { kind: 'pad', inst: 'padAir', center: 64, voices: 4, vel: 0.46 },
        { kind: 'bass', inst: 'bassSub', base: 38, pats: ['R_______________', 'R_______5_______'], vel: 0.55 },
      ],
      [{ kind: 'arp', inst: 'felt', center: 62, voices: 4, pats: ['0...1...2...3...', '0..2..1..3..2...'], vel: 0.36 }],
      [
        {
          kind: 'drums',
          lines: [
            { inst: 'brush', pat: '..-...o...-...o.', vel: 0.3, pan: 0.2 },
            { inst: 'kick', pat: 'x.........x.....', vel: 0.36 },
          ],
        },
        { kind: 'counter', inst: 'celesta', center: 79, voices: 3, pats: ['........2.......', '....0.......1...', '..2.............'], vel: 0.24, pan: 0.3 },
      ],
      [{ kind: 'motif', inst: 'epiano', oct: 1, vel: 0.46 }],
    ],
  },
  // Basalt: mysterious, a little tense; a low pulsing pluck, ticking hats, a dark pad.
  basalt: {
    id: 'basalt',
    root: 57,
    mode: 'minor',
    bpm: 84,
    meter: 4,
    swing: 0,
    bright: 0.4,
    A: [
      { root: 0, q: 'min', bars: 1 },
      { root: 8, q: 'maj7', bars: 1 },
      { root: 3, q: 'maj', bars: 1 },
      { root: 10, q: 'maj', bars: 1 },
    ],
    B: [
      { root: 5, q: 'min7', bars: 1 },
      { root: 0, q: 'min', bars: 1 },
      { root: 8, q: 'maj7', bars: 1 },
      { root: 7, q: 'min7', bars: 1 },
    ],
    form: 'AABA',
    stems: [
      [
        { kind: 'pad', inst: 'padDark', center: 57, voices: 4, vel: 0.48 },
        { kind: 'bass', inst: 'bassSub', base: 33, pats: ['R_______R_______'], vel: 0.24 },
      ],
      [{ kind: 'arp', inst: 'pluckSynth', center: 50, voices: 3, pats: ['0.0.1.0.0.0.1.2.', '0.1.0.1.0.2.0.1.'], vel: 0.34 }],
      [
        {
          kind: 'drums',
          lines: [
            { inst: 'hat', pat: '-.o.-.o.-.o.-.oo', vel: 0.22, pan: -0.25 },
            { inst: 'kick', pat: 'x.....x...x.....', vel: 0.48 },
            { inst: 'rim', pat: '....x.......x...', vel: 0.28, pan: 0.15 },
          ],
          fill: [
            { inst: 'kick', pat: 'x.....x...x.....', vel: 0.48 },
            { inst: 'tom', pat: '........o.o.x.xx', vel: 0.36 },
          ],
        },
        { kind: 'counter', inst: 'felt', center: 69, voices: 3, pats: ['......1.......0.', '..2.......1.....', '........2...1...'], vel: 0.26 },
      ],
      [{ kind: 'motif', inst: 'epiano', oct: 1, vel: 0.46 }],
    ],
  },
  // Crystal Caverns: sparkling wonder; a choir pad, celesta arpeggios, a music-box tune.
  crystal: {
    id: 'crystal',
    root: 64,
    mode: 'major',
    bpm: 92,
    meter: 4,
    swing: 0,
    bright: 0.75,
    A: [
      { root: 0, q: 'maj', bars: 1 },
      { root: 2, q: 'maj', bass: 0, bars: 1 },
      { root: 0, q: 'add9', bars: 1 },
      { root: 2, q: 'maj', bass: 0, bars: 1 },
    ],
    B: [
      { root: 9, q: 'min7', bars: 1 },
      { root: 5, q: 'maj7', bars: 1 },
      { root: 7, q: 'sus4', bars: 1 },
      { root: 7, q: 'maj', bars: 1 },
    ],
    form: 'AABA',
    stems: [
      [
        { kind: 'pad', inst: 'padChoir', center: 64, voices: 4, vel: 0.4 },
        { kind: 'pad', inst: 'padGlass', center: 76, voices: 3, vel: 0.2 },
        { kind: 'bass', inst: 'bassSub', base: 40, pats: ['R_______________'], vel: 0.5 },
      ],
      [{ kind: 'arp', inst: 'celesta', center: 76, voices: 4, pats: ['0.1.2.3.4.3.2.1.', '0.2.1.3.2.4.3.1.'], vel: 0.28, pan: 0.2 }],
      [
        {
          kind: 'drums',
          lines: [
            { inst: 'kick', pat: 'x.......x..x....', vel: 0.4 },
            { inst: 'shaker', pat: '-o-o-o-o-o-o-o-o', vel: 0.18, pan: 0.3 },
          ],
        },
        { kind: 'counter', inst: 'kalimba', center: 71, voices: 3, pats: ['..2.....1.......', '......0.....2...', '1.......2.0.....'], vel: 0.28, pan: -0.2 },
      ],
      [{ kind: 'motif', inst: 'musicBox', oct: 1, vel: 0.44 }],
    ],
  },
  // Magma: heavy, warm, heroic; brass swells, big low drums, a horn tune.
  magma: {
    id: 'magma',
    root: 58,
    mode: 'minor',
    bpm: 78,
    meter: 4,
    swing: 0,
    bright: 0.45,
    A: [
      { root: 0, q: 'min', bars: 1 },
      { root: 8, q: 'maj', bars: 1 },
      { root: 3, q: 'maj', bars: 1 },
      { root: 10, q: 'maj', bars: 1 },
    ],
    B: [
      { root: 5, q: 'min', bars: 1 },
      { root: 8, q: 'maj', bars: 1 },
      { root: 7, q: 'sus4', bars: 1 },
      { root: 7, q: 'maj', bars: 1 },
    ],
    form: 'AABA',
    stems: [
      [
        { kind: 'pad', inst: 'padBrass', center: 58, voices: 4, vel: 0.46 },
        { kind: 'bass', inst: 'bassSub', base: 34, pats: ['R_______R_______'], vel: 0.26 },
      ],
      [{ kind: 'arp', inst: 'pluckSynth', center: 48, voices: 3, pats: ['0.0.0.1.0.0.2.1.', '0..0..1.0..0..2.'], vel: 0.36 }],
      [
        {
          kind: 'drums',
          lines: [
            { inst: 'taiko', pat: 'x.......o.....x.', vel: 0.45 },
            { inst: 'tom', pat: '......o.......o.', vel: 0.32 },
            { inst: 'hat', pat: '..-...-...-...-.', vel: 0.18, pan: -0.25 },
          ],
          fill: [
            { inst: 'taiko', pat: 'x.......o.......', vel: 0.45 },
            { inst: 'tom', pat: '........x.o.x.xx', vel: 0.4 },
          ],
        },
        { kind: 'counter', inst: 'epiano', center: 70, voices: 3, pats: ['....1.......0...', '..........2.1...', '2.......1.......'], vel: 0.26 },
      ],
      [{ kind: 'motif', inst: 'horn', oct: 1, vel: 0.5 }],
    ],
  },
  // Gerald's hall: a sleepy waltz. Two bars (4.5 s at 80 bpm) are one snore; the conductor locks
  // the downbeat to his breath.
  gerald: {
    id: 'gerald',
    root: 63,
    mode: 'major',
    bpm: 80,
    meter: 3,
    swing: 0,
    bright: 0.4,
    A: [
      { root: 0, q: 'maj', bars: 2 },
      { root: 5, q: 'maj', bass: 0, bars: 2 },
      { root: 0, q: 'add9', bars: 2 },
      { root: 7, q: 'dom7', bars: 2 },
    ],
    B: [
      { root: 9, q: 'min', bars: 2 },
      { root: 5, q: 'maj', bars: 2 },
      { root: 0, q: 'maj', bass: 4, bars: 2 },
      { root: 7, q: 'maj', bars: 2 },
    ],
    form: 'AABA',
    stems: [
      [
        { kind: 'pad', inst: 'padString', center: 63, voices: 4, vel: 0.4 },
        { kind: 'bass', inst: 'bassSub', base: 39, pats: ['R___________'], vel: 0.26 },
      ],
      [{ kind: 'arp', inst: 'felt', center: 67, voices: 3, pats: ['....0...1...', '....1...2...', '....2...1...'], vel: 0.28 }],
      [
        { kind: 'drums', lines: [{ inst: 'brush', pat: '....-...-...', vel: 0.16, pan: 0.2 }] },
        { kind: 'counter', inst: 'celesta', center: 79, voices: 3, pats: ['........2...', '....1.......', '..........0.'], vel: 0.2, pan: 0.25 },
      ],
      [{ kind: 'motif', inst: 'musicBox', oct: 1, vel: 0.42 }],
    ],
    motifFrom: 1,
    rest: 1,
  },
  // The Void: floating and vast; free-time pads, distant celesta, the motif at half speed.
  void: {
    id: 'void',
    root: 63,
    mode: 'suspended',
    bpm: 60,
    meter: 4,
    swing: 0,
    bright: 0.5,
    A: [
      { root: 0, q: 'sus2', bars: 2 },
      { root: 10, q: 'maj', bass: 0, bars: 2 },
      { root: 5, q: 'sus2', bars: 2 },
      { root: 7, q: 'min7', bars: 2 },
    ],
    B: [
      { root: 5, q: 'sus2', bars: 2 },
      { root: 3, q: 'maj7', bars: 2 },
      { root: 10, q: 'add9', bars: 2 },
      { root: 0, q: 'sus4', bars: 2 },
    ],
    form: 'AABA',
    stems: [
      [
        { kind: 'pad', inst: 'padAir', center: 63, voices: 4, vel: 0.44 },
        { kind: 'pad', inst: 'padChoir', center: 70, voices: 3, vel: 0.22 },
        { kind: 'bass', inst: 'bassSub', base: 39, pats: ['R_______________'], vel: 0.4 },
      ],
      [{ kind: 'arp', inst: 'celesta', center: 75, voices: 4, pats: ['0...........2...', '....1.......3...', '..........0.....'], vel: 0.24, pan: 0.3 }],
      [{ kind: 'counter', inst: 'celesta', center: 87, voices: 3, pats: ['......2.........', '..............1.', '..0.............'], vel: 0.16, pan: -0.3 }],
      [{ kind: 'motif', inst: 'celesta', oct: 1, vel: 0.36, stretch: 2 }],
    ],
    rest: 1,
  },
};

/** Steps (16ths) per bar of a theme. */
export function stepsPerBar(t: Theme): number {
  return t.meter * 4;
}

/** Seconds per 16th of a theme at `tempoMult`. */
export function stepSeconds(t: Theme, tempoMult = 1): number {
  return 60 / (t.bpm * (tempoMult > 0 ? tempoMult : 1)) / 4;
}

/** Bars in one pass of the form. */
export function formBars(t: Theme): number {
  let n = 0;
  for (let i = 0; i < t.form.length; i++) {
    const sec = t.form[i] === 'B' ? t.B : t.A;
    for (let k = 0; k < sec.length; k++) n += sec[k].bars;
  }
  return n;
}
