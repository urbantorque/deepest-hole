import { describe, expect, it } from 'vitest';
import { LAYER, LAYER_COUNT, MUTATION, RARITY } from '../src/core/ids';
import {
  LAYER_MUSIC,
  PHRASE,
  SCALES,
  SingingHole,
  midiHz,
  musicOf,
  newCadenceOut,
  newComboOut,
  newNoteOut,
  sparkleCount,
  staggerSlot,
  stepMidi,
} from '../src/audio/singing';

const pc = (m: number) => ((m % 12) + 12) % 12;
const inScale = (layer: number, midi: number) => {
  const m = LAYER_MUSIC[layer];
  return SCALES[m.mode].some((s) => pc(m.root + s) === pc(midi));
};

describe('Lane D audio: Singing Hole phrases (SPEC §14)', () => {
  it('ore breaks within 2 s climb the scale', () => {
    const h = new SingingHole();
    const out = newNoteOut();
    const midis: number[] = [];
    const steps: number[] = [];
    for (let i = 0; i < 6; i++) {
      h.ore(RARITY.Common, LAYER.Topsoil, MUTATION.None, false, 10 + i * 1.5, i, out);
      expect(out.melodic).toBe(true);
      expect(out.first).toBe(i === 0);
      midis.push(out.midi);
      steps.push(out.step);
    }
    expect(steps).toEqual([0, 1, 2, 3, 4, 5]);
    for (let i = 1; i < midis.length; i++) expect(midis[i]).toBeGreaterThan(midis[i - 1]);
    expect(pc(midis[0])).toBe(pc(LAYER_MUSIC[LAYER.Topsoil].root));
  });

  it('steady digging (hits/breaks between ores) keeps the phrase climbing', () => {
    const h = new SingingHole();
    const out = newNoteOut();
    h.ore(RARITY.Common, LAYER.Clay, 0, false, 0, 0, out);
    expect(out.step).toBe(0);
    // 3.6 s until the next ore, but the player keeps digging every 0.9 s.
    for (let t = 0.9; t < 3.6; t += 0.9) h.activity(t);
    h.ore(RARITY.Common, LAYER.Clay, 0, false, 3.6, 1, out);
    expect(out.first).toBe(false);
    expect(out.step).toBe(1);
  });

  it('resolves with a dominant -> tonic cadence once the chain breaks for 2 s', () => {
    const h = new SingingHole();
    const out = newNoteOut();
    const cad = newCadenceOut();
    h.ore(RARITY.Common, LAYER.Stone, 0, false, 0, 0, out);
    h.ore(RARITY.Common, LAYER.Stone, 0, false, 0.8, 1, out);
    h.ore(RARITY.Common, LAYER.Stone, 0, false, 1.6, 2, out);
    expect(h.poll(1.6 + 1.9, cad)).toBe(false);
    expect(h.poll(1.6 + 2.1, cad)).toBe(true);
    const root = LAYER_MUSIC[LAYER.Stone].root;
    expect(pc(cad.tonic)).toBe(pc(root));
    expect(cad.tonic - cad.dominant).toBe(5); // the fifth below the tonic
    expect(cad.timbre).toBe('bell');
    expect(cad.notes).toBe(3);
    expect(h.poll(1.6 + 2.2, cad)).toBe(false); // only once
    // The next ore starts a fresh phrase from the bottom.
    h.ore(RARITY.Common, LAYER.Stone, 0, false, 6, 3, out);
    expect(out.first).toBe(true);
    expect(out.step).toBe(0);
  });

  it('a lone note needs no cadence, and a stale gap (no frames) resolves silently', () => {
    const h = new SingingHole();
    const out = newNoteOut();
    const cad = newCadenceOut();
    h.ore(RARITY.Common, LAYER.Topsoil, 0, false, 0, 0, out);
    expect(h.poll(2.5, cad)).toBe(false);
    expect(h.step).toBe(-1);
    h.ore(RARITY.Common, LAYER.Topsoil, 0, false, 10, 1, out);
    h.ore(RARITY.Common, LAYER.Topsoil, 0, false, 11, 2, out);
    expect(h.poll(11 + PHRASE.windowS + PHRASE.staleS + 0.5, cad)).toBe(false);
    expect(h.step).toBe(-1);
  });

  it('an ore after a gap without any poll starts a new phrase', () => {
    const h = new SingingHole();
    const out = newNoteOut();
    h.ore(RARITY.Common, LAYER.Topsoil, 0, false, 0, 0, out);
    h.ore(RARITY.Common, LAYER.Topsoil, 0, false, 1, 1, out);
    h.ore(RARITY.Common, LAYER.Topsoil, 0, false, 3.5, 2, out);
    expect(out.first).toBe(true);
    expect(out.step).toBe(0);
  });

  it('long chains stay inside the two-octave range and keep going', () => {
    const h = new SingingHole();
    const out = newNoteOut();
    let wrapped = false;
    let prev = -1;
    for (let i = 0; i < 40; i++) {
      h.ore(RARITY.Common, LAYER.Topsoil, 0, false, i * 0.5, i, out);
      expect(out.step).toBeGreaterThanOrEqual(0);
      expect(out.step).toBeLessThanOrEqual(PHRASE.topStep);
      if (i > 0) expect(out.first).toBe(false);
      if (out.step < prev) wrapped = true;
      prev = out.step;
    }
    expect(wrapped).toBe(true);
  });
});

describe('Lane D audio: rarity jumps and sparkle', () => {
  it('higher rarity jumps further up the scale', () => {
    const climb = (r: number) => {
      const h = new SingingHole();
      const out = newNoteOut();
      h.ore(RARITY.Common, LAYER.Crystal, 0, false, 0, 0, out);
      const before = out.step;
      h.ore(r, LAYER.Crystal, 0, false, 1, 1, out);
      return { steps: out.step - before, midi: out.midi };
    };
    const c = climb(RARITY.Common);
    const u = climb(RARITY.Uncommon);
    const r = climb(RARITY.Rare);
    const e = climb(RARITY.Epic);
    const l = climb(RARITY.Legendary);
    expect(c.steps).toBe(1);
    expect(u.steps).toBeGreaterThan(c.steps);
    expect(r.steps).toBeGreaterThan(u.steps);
    expect(e.steps).toBeGreaterThan(r.steps);
    expect(l.steps).toBeGreaterThan(e.steps);
    expect(l.midi).toBeGreaterThan(r.midi);
    expect(r.midi).toBeGreaterThan(c.midi);
  });

  it('a rare first note starts higher than a common one', () => {
    const a = new SingingHole();
    const b = new SingingHole();
    const o1 = newNoteOut();
    const o2 = newNoteOut();
    a.ore(RARITY.Common, LAYER.Topsoil, 0, false, 0, 0, o1);
    b.ore(RARITY.Epic, LAYER.Topsoil, 0, false, 0, 0, o2);
    expect(o2.midi).toBeGreaterThan(o1.midi);
  });

  it('a rare jump near the top lands on the top note instead of wrapping down', () => {
    const h = new SingingHole();
    const out = newNoteOut();
    for (let i = 0; i <= PHRASE.topStep; i++) h.ore(RARITY.Common, LAYER.Basalt, 0, false, i * 0.3, i, out);
    expect(out.step).toBe(PHRASE.topStep);
    h.ore(RARITY.Mythic, LAYER.Basalt, 0, false, 4, 99, out);
    expect(out.step).toBe(PHRASE.topStep);
  });

  it('sparkle layer only for Rare and up, growing with rarity; mutations and Gold Rush add glints', () => {
    expect(sparkleCount(RARITY.Common, 0, false)).toBe(0);
    expect(sparkleCount(RARITY.Uncommon, 0, false)).toBe(0);
    let prev = 0;
    for (let r = RARITY.Rare; r <= RARITY.Secret; r++) {
      const n = sparkleCount(r, 0, false);
      expect(n).toBeGreaterThan(prev);
      prev = n;
    }
    expect(sparkleCount(RARITY.Common, MUTATION.Golden, false)).toBe(1);
    expect(sparkleCount(RARITY.Common, MUTATION.Rainbow, false)).toBeGreaterThan(1);
    expect(sparkleCount(RARITY.Common, 0, true)).toBe(1);
    expect(sparkleCount(RARITY.Secret, MUTATION.Rainbow, true)).toBeLessThanOrEqual(PHRASE.maxSparkle);
    const h = new SingingHole();
    const out = newNoteOut();
    h.ore(RARITY.Legendary, LAYER.Magma, 0, false, 0, 0, out);
    expect(out.sparkle).toBe(sparkleCount(RARITY.Legendary, 0, false));
  });
});

describe('Lane D audio: one key and one timbre per layer', () => {
  it('maps every layer to the SPEC timbre and a key of its own', () => {
    expect(LAYER_MUSIC.length).toBe(LAYER_COUNT);
    expect(LAYER_MUSIC.map((m) => m.timbre)).toEqual(['marimba', 'pluck', 'bell', 'mallet', 'glass', 'brass', 'pad']);
    expect(new Set(LAYER_MUSIC.map((m) => pc(m.root))).size).toBe(LAYER_COUNT);
    expect(new Set(LAYER_MUSIC.map((m) => m.timbre)).size).toBe(LAYER_COUNT);
  });

  it('ore notes use their layer timbre and stay on that layer pentatonic scale', () => {
    for (let L = 0; L < LAYER_COUNT; L++) {
      const h = new SingingHole();
      const out = newNoteOut();
      for (let i = 0; i < 12; i++) {
        h.ore(i % 7, L, 0, false, i * 0.4, i, out);
        expect(out.timbre).toBe(LAYER_MUSIC[L].timbre);
        expect(out.layer).toBe(L);
        expect(inScale(L, out.midi)).toBe(true);
        const hz = midiHz(out.midi);
        expect(hz).toBeGreaterThan(150);
        expect(hz).toBeLessThan(2000);
      }
    }
  });

  it('the same phrase position sounds a different note in each layer', () => {
    const notes = new Set<number>();
    for (let L = 0; L < LAYER_COUNT; L++) notes.add(stepMidi(musicOf(L), 0));
    expect(notes.size).toBe(LAYER_COUNT);
    expect(stepMidi(LAYER_MUSIC[0], 5)).toBe(LAYER_MUSIC[0].root + 12);
    expect(stepMidi(LAYER_MUSIC[0], -2)).toBe(LAYER_MUSIC[0].root - 5);
    expect(midiHz(69)).toBeCloseTo(440, 6);
  });
});

describe('Lane D audio: crystal resonance combos', () => {
  it('steps up the scale on every hit and lands on a chord at x5', () => {
    const h = new SingingHole();
    const c = newComboOut();
    const tops: number[] = [];
    for (let step = 1; step <= 4; step++) {
      h.combo(step, step * 0.5, step, c);
      expect(c.chord).toBe(false);
      expect(c.notes.length).toBe(1);
      expect(c.timbre).toBe('glass');
      tops.push(c.notes[0]);
    }
    for (let i = 1; i < tops.length; i++) expect(tops[i]).toBeGreaterThan(tops[i - 1]);
    h.combo(5, 3, 5, c);
    expect(c.chord).toBe(true);
    expect(c.notes.length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...c.notes)).toBeGreaterThan(tops[3]);
    const root = pc(LAYER_MUSIC[LAYER.Crystal].root);
    expect(c.notes.some((m) => pc(m) === root)).toBe(true);
    expect(c.notes.every((m) => inScale(LAYER.Crystal, m))).toBe(true);
    // The combo stays at x5: every further hit rings the chord again.
    h.combo(6, 3.4, 6, c);
    expect(c.chord).toBe(true);
  });

  it('a new combo (step 1) starts low again', () => {
    const h = new SingingHole();
    const c = newComboOut();
    h.combo(1, 0, 0, c);
    const first = c.notes[0];
    h.combo(2, 0.5, 1, c);
    h.combo(3, 1, 2, c);
    h.combo(1, 1.5, 3, c);
    expect(c.notes[0]).toBe(first);
  });

  it("folds the crystal's own ore note into the combo hit (same step), keeping its sparkle", () => {
    const h = new SingingHole();
    const c = newComboOut();
    const out = newNoteOut();
    h.combo(1, 0, 7, c);
    h.ore(RARITY.Epic, LAYER.Crystal, 0, false, 0, 7, out);
    expect(out.melodic).toBe(false);
    expect(out.sparkle).toBe(sparkleCount(RARITY.Epic, 0, false));
    // Another ore in the same step (a blast also cleared a plain ore cell) still sings.
    h.ore(RARITY.Common, LAYER.Crystal, 0, false, 0, 7, out);
    expect(out.melodic).toBe(true);
    // A later step is never paired.
    h.combo(2, 0.5, 8, c);
    h.ore(RARITY.Common, LAYER.Crystal, 0, false, 0.6, 9, out);
    expect(out.melodic).toBe(true);
  });

  it('an ore lost to a full backpack uses up the pairing', () => {
    const h = new SingingHole();
    const c = newComboOut();
    const out = newNoteOut();
    h.combo(1, 0, 3, c);
    h.oreLost(0, 3);
    h.ore(RARITY.Common, LAYER.Crystal, 0, false, 0, 3, out);
    expect(out.melodic).toBe(true);
  });

  it('ore notes after a combo continue upward from it', () => {
    const h = new SingingHole();
    const c = newComboOut();
    const out = newNoteOut();
    h.combo(1, 0, 0, c);
    h.combo(2, 0.5, 1, c);
    h.ore(RARITY.Common, LAYER.Crystal, 0, false, 1, 2, out);
    expect(out.midi).toBeGreaterThan(c.notes[0]);
  });
});

describe('Lane D audio: note stagger', () => {
  it('spreads simultaneous notes into an arpeggio and caps the backlog', () => {
    let last = 0;
    const now = 10;
    const slots: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t = staggerSlot(now, last, 0.065, 0.6);
      if (t < 0) break;
      slots.push(t);
      last = t;
    }
    expect(slots[0]).toBe(now);
    for (let i = 1; i < slots.length; i++) expect(slots[i] - slots[i - 1]).toBeCloseTo(0.065, 6);
    expect(slots.length).toBeLessThan(20);
    expect(slots[slots.length - 1] - now).toBeLessThanOrEqual(0.6);
    expect(staggerSlot(20, 10, 0.065, 0.6)).toBe(20);
  });
});
