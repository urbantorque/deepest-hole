import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/events';
import { RowMask } from '../src/core/dug';
import { DIG_COLS, DIG_MAX_X, DIG_MIN_X, FIELD_COLS, PLAYER_X0, SPAWN_X, isDiggable, isWallX, laneOfX, layerOfRow } from '../src/core/field';
import { Rng, hash01 } from '../src/core/rng';
import { createTestCtx } from '../src/core/testing';

describe('core field geometry', () => {
  it('has 58 columns, player lane 4 (index 3) at x 23..27, 9 diggable columns', () => {
    expect(FIELD_COLS).toBe(58);
    expect(PLAYER_X0).toBe(23);
    expect(SPAWN_X).toBe(25);
    expect(DIG_MIN_X).toBe(21);
    expect(DIG_MAX_X).toBe(29);
    expect(DIG_COLS).toBe(9);
    expect(laneOfX(25)).toBe(3);
    expect(isWallX(21) && isWallX(22) && isWallX(28) && isWallX(29)).toBe(true);
    expect(isDiggable(20, 5)).toBe(false);
    expect(isDiggable(30, 5)).toBe(false);
  });
  it('maps rows to layers by start depth', () => {
    expect(layerOfRow(0)).toBe(0);
    expect(layerOfRow(24)).toBe(0);
    expect(layerOfRow(25)).toBe(1);
    expect(layerOfRow(75)).toBe(2);
    expect(layerOfRow(1000)).toBe(6);
  });
});

describe('core utilities', () => {
  it('RowMask set/get/grow/roundtrip', () => {
    const m = new RowMask(4);
    m.set(21, 0);
    m.set(29, 1000);
    expect(m.get(21, 0)).toBe(true);
    expect(m.get(29, 1000)).toBe(true);
    expect(m.get(22, 0)).toBe(false);
    expect(RowMask.fromArray(m.toArray()).count()).toBe(2);
  });
  it('hash is deterministic and Rng is seeded', () => {
    expect(hash01(1, 2, 3, 4)).toBe(hash01(1, 2, 3, 4));
    const a = new Rng(7), b = new Rng(7);
    expect(a.next()).toBe(b.next());
  });
  it('bus delivers typed payloads', () => {
    const bus = new EventBus();
    let got = 0;
    bus.on('sell', (p) => (got = p.amount));
    bus.emit('sell', { amount: 42, count: 3 });
    expect(got).toBe(42);
  });
  it('test ctx fake world clamps breaks to the diggable area', () => {
    const ctx = createTestCtx();
    expect(ctx.world.breakCell(20, 5, 'blast')).toBe(false);
    expect(ctx.world.breakCell(21, 5, 'blast')).toBe(true);
    expect(ctx.world.isSolid(21, 5)).toBe(false);
  });
});
