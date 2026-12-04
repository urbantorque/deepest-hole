/**
 * Lane C: save system (SPEC §17, §20.2 "save round-trip, migration, corrupt-save recovery and size
 * limit"). Uses FakePlatform's in-memory data store.
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { RowMask } from '../src/core/dug';
import { DIG_MAX_X, DIG_MIN_X } from '../src/core/field';
import { Rng } from '../src/core/rng';
import { createSave, decodeBits, decodeRows, deserializeState, encodeBits, encodeRows, migrate0to1, serializeState } from '../src/core/save';
import { FIND_COUNT, SAVE_VERSION, createInitialState, type GameState } from '../src/core/state';
import { FakePlatform, createTestCtx } from '../src/core/testing';
import { SPECIES } from '../src/pets/species';

const KEY = BALANCE.save.key;
const NOW = 1_700_000_000_000;

/** A late-game state: deep shaft with side digs, many pets, everything collected. */
function heavyState(rows: number, pets: number): GameState {
  const s = createInitialState(NOW - 86_400_000);
  const rng = new Rng(77);
  s.coins = 123_456_789_012;
  s.totalEarned = 9_876_543_210_987;
  s.tool = { tier: 6, level: 3 };
  s.upgrades = { backpack: 12, liftSpeed: 20, lamp: 7, luck: 15, supports: 15, cooling: 9, nightShift: 2, petSlots: 2 };
  s.backpack = { count: 37, value: 4_567_890, byRarity: [10, 9, 8, 5, 3, 1, 1], extra: 4 };
  s.player = { x: 26, y: rows - 2, returnX: 26, returnY: rows - 2 };
  s.recordDepth = rows;
  s.fieldMaxDepth = rows - 1;
  for (let y = 0; y < rows; y++) {
    s.dug.set(25, y);
    // Realistic side digs: random sideways runs, gas blasts, fault chains.
    if (rng.chance(0.7)) for (let x = 25 - rng.int(1, 4); x <= 25 + rng.int(0, 4); x++) s.dug.set(x, y);
    if (rng.chance(0.15)) s.oreTaken.set(DIG_MIN_X + rng.int(0, 8), y);
  }
  for (let i = 0; i < 12; i++) s.pickups.push({ x: 23 + (i % 5), y: 500 + i, rarity: 2 });
  for (let i = 0; i < pets; i++) s.pets.push({ id: 100 + i, species: i % SPECIES.length, rarity: (i % 5) as 0 | 1 | 2 | 3 | 4, stars: i % 3 });
  for (let i = 0; i < 9; i++) s.eggs.push({ id: 5000 + i, kind: i % 2 ? 'fossil' : 'crystal' });
  s.equipped = [100, 101, 102, 103, 104];
  s.nextId = 6000;
  s.cooldowns = { oreBoostUntil: NOW + 1000, oreBoostReadyAt: NOW + 2000, guardReadyAt: NOW + 3000, lastRumbleAt: NOW - 5000, adsHiddenUntil: 0 };
  s.rebirths = 3;
  s.fieldNumber = 4;
  s.rivals = { seed: 0xdeadbeef, depths: [512.25, 800.5, 1020, 333.3, 999.99, 77, 1100], skills: [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.15], nemesis: 2, crewIds: [0, 1, 2, 3, 4, 5, 6], lastUpdate: NOW - 1000 };
  s.finds = Array.from({ length: FIND_COUNT }, (_, i) => i % 3 !== 1);
  s.fossils = [[true, true, true, true, true], [true, false, true, false, true], [false, false, false, false, false], [true, true, true, true, false]];
  s.rooms = [true, true, true, false, false, false];
  s.certificates = [100, 250, 500, 1000];
  s.geraldSeen = true;
  s.layersSeen = [true, true, true, true, true, true, true];
  s.mechanicsSeen = { worm: true, pot: true, fault: true, gas: true, crystal: true, heat: true, void: true };
  s.hints = { holdToDig: true, backpackFull: true, eggPedestal: true, pickaxe: true };
  s.happy = { mythic: true, fossilSet: true, rebirth: true, motherLode: false };
  s.muted = true;
  s.lastSeen = NOW - 3600_000;
  s.trip = { startDepth: 500, maxDepth: 900, oreValue: 4_567_890, finds: 2, reviveOffered: true, rewardedWatched: false };
  s.stats = { trips: 812, blocksBroken: 40_123, oreMined: 9_999, caveIns: 4, rumblesEscaped: 51, ordersClaimed: 17, merges: 3, lodesWon: 2, finales: 1, fevers: 6, catches: 23, catchesPerfect: 7 };
  s.bestGradeScore = 0.734;
  s.sessionCount = 41;
  s.playTimeS = 61_234.5;
  s.firstSessionPlayS = 1234.5;
  return s;
}

describe('encoders', () => {
  it('RLE row masks round-trip exactly and compress runs', () => {
    const rng = new Rng(5);
    const m = new RowMask();
    for (let y = 0; y < 3000; y++) if (rng.chance(0.6)) m.setRowMask(y, rng.int(0, 511));
    for (let y = 3000; y < 3500; y++) m.setRowMask(y, 16); // long straight shaft
    const s = encodeRows(m);
    const back = decodeRows(s)!;
    expect(back.toArray()).toEqual(m.toArray());
    expect(encodeRows(back)).toBe(s);
    const shaft = new RowMask();
    for (let y = 0; y < 1000; y++) shaft.set(25, y);
    expect(encodeRows(shaft)).toBe('g*rs'); // 16 (bit of x=25) x 1000 rows
    expect(decodeRows('')!.count()).toBe(0);
  });

  it('rejects malformed RLE (corrupt save)', () => {
    expect(decodeRows('zz9*')).toBeNull();
    expect(decodeRows('1000')).toBeNull(); // > 9-bit mask
    expect(decodeRows('g*0')).toBeNull();
    expect(decodeRows(42)).toBeNull();
  });

  it('bitsets round-trip', () => {
    const bits = Array.from({ length: 40 }, (_, i) => i % 7 === 0 || i === 39);
    expect(decodeBits(encodeBits(bits), 40)).toEqual(bits);
    expect(decodeBits(undefined, 3)).toEqual([false, false, false]);
  });
});

describe('serialize / deserialize', () => {
  it('round-trips a big realistic late-game state', () => {
    const s = heavyState(1500, 120);
    const json = serializeState(s);
    const back = deserializeState(json, NOW)!;
    expect(back).not.toBeNull();
    expect(back.version).toBe(SAVE_VERSION);
    expect(back.dug.toArray()).toEqual(s.dug.toArray());
    expect(back.oreTaken.toArray()).toEqual(s.oreTaken.toArray());
    const strip = (g: GameState) => ({ ...g, dug: null, oreTaken: null, playTimeS: Math.round(g.playTimeS), firstSessionPlayS: Math.round(g.firstSessionPlayS) });
    expect(strip(back)).toEqual(strip(s));
    expect(serializeState(back)).toBe(json); // stable
  });

  it('a fresh state round-trips to an identical fresh state', () => {
    const s = createInitialState(NOW);
    const back = deserializeState(serializeState(s), NOW)!;
    expect({ ...back, dug: null, oreTaken: null }).toEqual({ ...s, dug: null, oreTaken: null });
  });

  it('heavy late-game save stays under 200 KB (target 50 KB)', () => {
    const json = serializeState(heavyState(3000, 400));
    expect(json.length).toBeLessThan(BALANCE.save.maxBytes);
    const typical = serializeState(heavyState(1200, 60));
    expect(typical.length).toBeLessThan(BALANCE.save.targetBytes);
  });

  it('migrates a v0 (Phase-0 prototype) save to v1', () => {
    const v0 = {
      coins: 420,
      tool: 2,
      depth: 133,
      dug: [16, 16, 48, 16, 0, 511],
      finds: [true, false, true],
      pets: [{ id: 7, species: 4, rarity: 2 }],
      equipped: [7, -1, -1],
      hints: { holdToDig: true, sold: false },
      muted: true,
      lastSeen: NOW - 60_000,
    };
    const st = deserializeState(JSON.stringify(v0), NOW)!;
    expect(st).not.toBeNull();
    expect(st.version).toBe(SAVE_VERSION);
    expect(st.coins).toBe(420);
    expect(st.tool).toEqual({ tier: 2, level: 0 });
    expect(st.recordDepth).toBe(133);
    expect(st.fieldMaxDepth).toBe(133);
    expect(st.dug.toArray()).toEqual([16, 16, 48, 16, 0, 511]);
    expect(st.finds.slice(0, 4)).toEqual([true, false, true, false]);
    expect(st.pets).toEqual([{ id: 7, species: 4, rarity: 2, stars: 0 }]);
    expect(st.equipped).toEqual([7, -1, -1]);
    expect(st.nextId).toBe(8);
    expect(st.hints).toEqual({ holdToDig: true });
    expect(st.muted).toBe(true);
    expect(st.lastSeen).toBe(NOW - 60_000);
    expect(migrate0to1({ coins: 1 }).version).toBe(1);
  });

  it('returns null for unreadable or structurally corrupt blobs, never throws', () => {
    for (const bad of ['', '{', 'null', '[]', '"x"', '42', '{"version":"1"}', '{"version":-1}', '{"version":1,"dug":"!!"}', 'x'.repeat(10)]) {
      expect(() => deserializeState(bad, NOW)).not.toThrow();
      expect(deserializeState(bad, NOW)).toBeNull();
    }
  });

  it('sanitises odd fields instead of failing (bad pets, duplicate equips, out-of-range values)', () => {
    const raw = JSON.parse(serializeState(heavyState(50, 3)));
    raw.pets.push(999, 99, 9, 0); // unknown species
    raw.equipped = [100, 100, 12345, 101, 102, 103];
    raw.coins = -50;
    raw.player = [5, 10, 5, 10]; // outside the diggable area
    raw.upgrades.petSlots = 99;
    const st = deserializeState(JSON.stringify(raw), NOW)!;
    expect(st.pets.length).toBe(3);
    expect(st.equipped).toEqual([100, -1, -1, 101, 102]);
    expect(st.coins).toBe(0);
    expect(st.player.x).toBeGreaterThanOrEqual(DIG_MIN_X);
    expect(st.player.x).toBeLessThanOrEqual(DIG_MAX_X);
    expect(st.upgrades.petSlots).toBe(BALANCE.upgrades.petSlots.max);
  });
});

describe('SaveApi', () => {
  function saveCtx() {
    const ctx = createTestCtx();
    const platform = ctx.platform as FakePlatform;
    ctx.save = createSave(ctx);
    return { ctx, platform };
  }
  const tick = () => new Promise<void>((r) => queueMicrotask(r));

  it('writes one JSON blob under the save key, stamps lastSeen, and reloads it (+1 session)', () => {
    const { ctx, platform } = saveCtx();
    ctx.state.coins = 77;
    ctx.clock.advance(5);
    ctx.save.save('test', true);
    const raw = platform.store.get(KEY)!;
    expect(raw).toBeTruthy();
    expect(platform.store.size).toBe(1);
    expect(ctx.save.lastBytes).toBe(raw.length);
    expect(ctx.state.lastSeen).toBe(ctx.clock.now());
    const loaded = ctx.save.load()!;
    expect(loaded.coins).toBe(77);
    expect(loaded.lastSeen).toBe(ctx.clock.now());
    expect(loaded.sessionCount).toBe(ctx.state.sessionCount + 1);
  });

  it('no save -> null (fresh start) without touching the backup key', () => {
    const { ctx, platform } = saveCtx();
    expect(ctx.save.load()).toBeNull();
    expect(platform.store.has(BALANCE.save.backupKey)).toBe(false);
  });

  it('corrupt save: raw blob copied to the backup key, null returned, no throw', () => {
    const { ctx, platform } = saveCtx();
    platform.store.set(KEY, '{"version":1,"coins":12,"dug":"%%%"');
    expect(() => ctx.save.load()).not.toThrow();
    expect(ctx.save.load()).toBeNull();
    expect(platform.store.get(BALANCE.save.backupKey)).toBe('{"version":1,"coins":12,"dug":"%%%"');
  });

  it('a platform that throws on read/write never crashes the game', () => {
    const { ctx, platform } = saveCtx();
    platform.data.getItem = () => {
      throw new Error('quota');
    };
    platform.data.setItem = () => {
      throw new Error('quota');
    };
    expect(() => ctx.save.load()).not.toThrow();
    expect(() => ctx.save.save('x', true)).not.toThrow();
  });

  it('saves after sell, purchase, hatch, find, room and rebirth events (deferred to a microtask)', async () => {
    const { ctx, platform } = saveCtx();
    const events = [
      () => ctx.bus.emit('sell', { amount: 1, count: 1 }),
      () => ctx.bus.emit('purchase', { item: 'tool', level: 0, cost: 6 }),
      () => ctx.bus.emit('pet:hatched', { petId: 1, species: 0, rarity: 0 }),
      () => ctx.bus.emit('find:found', { id: 0, duplicate: false, coins: 0, x: 25, y: 6 }),
      () => ctx.bus.emit('room:discovered', { roomId: 0, x: 22, y: 40 }),
      () => ctx.bus.emit('rebirth:done', { rebirths: 1, fieldNumber: 2 }),
      () => ctx.bus.emit('save:request', { reason: 'test', immediate: true }),
    ];
    for (const fire of events) {
      platform.store.clear();
      ctx.clock.advance(1); // beyond the throttle window
      fire();
      // A listener that runs after ours (e.g. Lane F setting state.rooms) is still captured.
      ctx.state.coins += 1;
      const coins = ctx.state.coins;
      expect(platform.store.has(KEY)).toBe(false);
      await tick();
      expect(platform.store.has(KEY)).toBe(true);
      expect(deserializeState(platform.store.get(KEY)!, NOW)!.coins).toBe(coins);
    }
  });

  it('autosaves every 15 s of play and throttles bursts', async () => {
    const { ctx, platform } = saveCtx();
    for (let i = 0; i < 14 * 60; i++) ctx.save.update(1 / 60);
    expect(platform.store.has(KEY)).toBe(false);
    for (let i = 0; i < 61; i++) ctx.save.update(1 / 60);
    expect(platform.store.has(KEY)).toBe(true);
    // Burst: the second non-immediate save inside the throttle window is deferred, not dropped.
    ctx.clock.advance(1);
    ctx.state.coins = 5;
    ctx.save.save('a');
    ctx.state.coins = 6;
    ctx.save.save('b');
    expect(deserializeState(platform.store.get(KEY)!, NOW)!.coins).toBe(5);
    await new Promise((r) => setTimeout(r, BALANCE.save.throttleMs + 50));
    expect(deserializeState(platform.store.get(KEY)!, NOW)!.coins).toBe(6);
  });
});
