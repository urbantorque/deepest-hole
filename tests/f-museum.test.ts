/**
 * Lane F: Museum logic (SPEC §10): Weird Finds first/duplicate + coins, fossil set completion
 * (once, with happytime), Buried Room chest loot, rooms, collection %, grantFind, lawn render.
 */
import { describe, expect, it } from 'vitest';
import { FINDS } from '../src/content/finds';
import { FOSSIL_SETS } from '../src/content/fossils';
import { ROOM_DEFS } from '../src/content/rooms';
import { BALANCE } from '../src/config/balance';
import type { CellInfo } from '../src/core/contracts';
import { layerOfRow } from '../src/core/field';
import { SPECIAL, type BreakCause, type LayerId, type RarityId } from '../src/core/ids';
import { createTestCtx, defaultFakeGen, FakeWorld, noopEconomy } from '../src/core/testing';
import { createMuseum } from '../src/museum/museum';
import { PROP_MODEL_BACK_Z, PROP_MODEL_FRONT_Z, ROOM_PREBUILD_ROWS, ROOM_PROP_BACK_Z, ROOM_PROP_FRONT_Z, createMuseumRender, roomPropZ } from '../src/museum/render';
import { buildRoomProp } from '../src/museum/models';
import { GeoBuilder } from '../src/characters/geo';
import { buildMinerBody } from '../src/characters/miner';
import { BACK_Z } from '../src/render/mesher';
import type { Mesh } from 'three';
import { DIG_MIN_X, SURFACE_LAYOUT } from '../src/core/field';
import { PLINTHS_PER_ROW, plinthX, plinthZ } from '../src/museum/render';

type Spec = Partial<CellInfo>;

function setup(cells: Record<string, Spec>) {
  const ctx = createTestCtx();
  const world = ctx.world as FakeWorld;
  world.gen = (x, y, out) => {
    defaultFakeGen(x, y, out);
    const s = cells[x + ',' + y];
    if (s) Object.assign(out, s);
  };
  const coins: { amount: number; source: string }[] = [];
  const ore: { rarity: number; layer: number }[] = [];
  ctx.economy = {
    ...noopEconomy(),
    addCoins: (amount, source) => {
      coins.push({ amount, source });
      ctx.state.coins += amount;
    },
    collectOre: (_x, _y, rarity, layer) => {
      ore.push({ rarity, layer });
      ctx.state.backpack.count++;
      return true;
    },
    backpackCapacity: () => 10,
  };
  const museum = createMuseum(ctx);
  const events: string[] = [];
  ctx.bus.on('find:found', (p) => events.push(`find:${p.id}:${p.duplicate}:${p.coins}`));
  ctx.bus.on('fossil:found', (p) => events.push(`fossil:${p.set}.${p.piece}:${p.duplicate}`));
  ctx.bus.on('fossil:setComplete', (p) => events.push(`setComplete:${p.set}`));
  ctx.bus.on('happytime', (p) => events.push(`happytime:${p.reason}`));
  ctx.bus.on('room:chest', (p) => events.push(`chest:${p.roomId}:${p.coins}:${p.ore}`));
  const brk = (x: number, y: number, cause: BreakCause = 'dig') => world.breakCell(x, y, cause);
  return { ctx, museum, coins, ore, events, brk };
}

/** Expected value of one ore of a layer with the noop economy (base x layer mult). */
function oreEq(layer: LayerId): number {
  const w = BALANCE.rarity.weightsByLayer[layer];
  let tot = 0;
  let sum = 0;
  for (let r = 0; r < w.length; r++) {
    tot += w[r];
    sum += w[r] * BALANCE.rarity.baseValue[r] * BALANCE.layers[layer].valueMult;
  }
  return sum / tot;
}

describe('Weird Finds (SPEC §10.1)', () => {
  it('first dig adds it to the Journal; a duplicate pays coins', () => {
    const { ctx, coins, events, brk } = setup({
      '25,6': { special: SPECIAL.Find, findId: 0 },
      '24,30': { special: SPECIAL.Find, findId: 0 },
    });
    brk(25, 6);
    expect(ctx.state.finds[0]).toBe(true);
    expect(ctx.state.trip.finds).toBe(1);
    expect(coins).toEqual([]);
    expect(events).toEqual(['find:0:false:0']);
    brk(24, 30);
    const want = Math.round(BALANCE.discoveries.duplicateFindCoinsOre * oreEq(layerOfRow(30)));
    expect(coins).toEqual([{ amount: want, source: 'duplicate' }]);
    expect(events[1]).toBe(`find:0:true:${want}`);
    expect(ctx.state.trip.finds).toBe(1);
  });

  it('debug and Wendy breaks award nothing', () => {
    const { ctx, events, brk } = setup({ '25,6': { special: SPECIAL.Find, findId: 2 }, '25,7': { special: SPECIAL.Find, findId: 3 } });
    brk(25, 6, 'debug');
    brk(25, 7, 'wendy');
    expect(ctx.state.finds[2]).toBe(false);
    expect(ctx.state.finds[3]).toBe(false);
    expect(events).toEqual([]);
  });

  it('grantFind (__dh.spawnFind) awards at the player cell', () => {
    const { ctx, museum, events } = setup({});
    museum.grantFind(5);
    expect(ctx.state.finds[5]).toBe(true);
    expect(events).toEqual(['find:5:false:0']);
  });
});

describe('Fossils (SPEC §10.2)', () => {
  it('completing a set emits setComplete + happytime exactly once', () => {
    const n = FOSSIL_SETS[0].pieces.length;
    const cells: Record<string, Spec> = {};
    for (let p = 0; p < n; p++) cells[`22,${80 + p * 3}`] = { special: SPECIAL.FossilPiece, fossilSet: 0, fossilPiece: p };
    cells['23,99'] = { special: SPECIAL.FossilPiece, fossilSet: 0, fossilPiece: 1 };
    const { ctx, coins, events, brk } = setup(cells);
    for (let p = 0; p < n - 1; p++) brk(22, 80 + p * 3);
    expect(events.filter((e) => e.startsWith('setComplete'))).toEqual([]);
    brk(22, 80 + (n - 1) * 3);
    expect(events.filter((e) => e.startsWith('setComplete'))).toEqual(['setComplete:0']);
    expect(events.filter((e) => e.startsWith('happytime'))).toEqual(['happytime:fossilSet']);
    expect(ctx.state.fossils[0].every(Boolean)).toBe(true);
    // A duplicate piece pays coins and never re-completes the set.
    brk(23, 99);
    expect(events.filter((e) => e.startsWith('setComplete')).length).toBe(1);
    expect(events[events.length - 1]).toBe('fossil:0.1:true');
    expect(coins.length).toBe(1);
    expect(coins[0].source).toBe('duplicate');
  });
});

describe('Buried Rooms (SPEC §10.3)', () => {
  it("Miner's Camp chest pays coins; rowboat chest gives Epic ore (coins when the pack is full)", () => {
    const camp = ROOM_DEFS[0];
    const boat = ROOM_DEFS[2];
    const campY = camp.depth + 3;
    const boatY = boat.depth + 3;
    const { ctx, coins, ore, events, brk } = setup({
      [`27,${campY}`]: { special: SPECIAL.Chest, roomId: 0 },
      [`22,${boatY}`]: { special: SPECIAL.Chest, roomId: 2 },
      [`22,${boatY + 1}`]: { special: SPECIAL.Chest, roomId: 2 },
    });
    brk(27, campY);
    const campCoins = camp.loot.coinsOre > 0 ? Math.max(1, Math.round(camp.loot.coinsOre * oreEq(layerOfRow(campY)))) : 0;
    if (campCoins > 0) expect(coins[0]).toEqual({ amount: campCoins, source: 'chest' });
    expect(events[0]).toBe(`chest:0:${campCoins}:0`);
    // Rowboat: Epic ore into the backpack.
    ctx.state.backpack.count = 0;
    brk(22, boatY);
    expect(ore.length).toBe(boat.loot.epicOre);
    for (const o of ore) expect(o.rarity).toBe(3);
    // Backpack full: the Epic ore is paid as coins instead of being lost.
    ctx.state.backpack.count = 10;
    const before = coins.length;
    brk(22, boatY + 1);
    expect(ore.length).toBe(boat.loot.epicOre);
    const layer = layerOfRow(boatY + 1);
    const epic = BALANCE.rarity.baseValue[3 as RarityId] * BALANCE.layers[layer].valueMult;
    const extra = boat.loot.coinsOre > 0 ? Math.max(1, Math.round(boat.loot.coinsOre * oreEq(layer))) : 0;
    expect(coins.length).toBe(before + 1);
    expect(coins[coins.length - 1].amount).toBe(extra + boat.loot.epicOre * epic);
  });

  it('room:discovered marks the room (this field and for the Museum)', () => {
    const { ctx, museum } = setup({});
    const p0 = museum.collectionPercent();
    ctx.bus.emit('room:discovered', { roomId: 1, x: 23, y: 121 });
    expect(ctx.state.rooms[1]).toBe(true);
    expect(ctx.state.roomsEver[1]).toBe(true);
    const p1 = museum.collectionPercent();
    expect(p1).toBeGreaterThan(p0);
    // Rebirth resets this field's rooms; the Museum keeps the discovery.
    ctx.state.rooms[1] = false;
    expect(museum.collectionPercent()).toBe(p1);
  });
});

describe('Museum collection % and lawn', () => {
  it('counts finds, fossil pieces, rooms and certificates', () => {
    const { ctx, museum } = setup({});
    expect(museum.collectionPercent()).toBe(0);
    const pieces = FOSSIL_SETS.reduce((n, s) => n + s.pieces.length, 0);
    const rooms = ROOM_DEFS.filter((r) => r.enabled).length;
    const total = FINDS.length + pieces + rooms + BALANCE.inspector.certificateDepths.length;
    ctx.state.finds[0] = true;
    ctx.state.certificates.push(100);
    expect(museum.collectionPercent()).toBeCloseTo((200 / total), 6);
    for (let i = 0; i < ctx.state.finds.length; i++) ctx.state.finds[i] = true;
    for (const s of ctx.state.fossils) s.fill(true);
    ctx.state.rooms.fill(true);
    ctx.state.certificates = [...BALANCE.inspector.certificateDepths];
    expect(museum.collectionPercent()).toBeCloseTo(100, 6);
  });

  it('builds the Museum, plinths for found items and skeletons for complete sets', () => {
    const { ctx, museum } = setup({});
    museum.init();
    const r = museum.render;
    expect(r).not.toBeNull();
    const base = r!.triangles();
    expect(base).toBeGreaterThan(0);
    ctx.state.finds[0] = true;
    ctx.state.finds[39] = true;
    r!.refreshFinds();
    // Deferred (QA R1-11): marking costs nothing; the work runs a unit at a time.
    expect(r!.triangles()).toBe(base);
    expect(r!.pendingWork()).toBe(1);
    r!.flush();
    expect(r!.pendingWork()).toBe(0);
    const withFinds = r!.triangles();
    expect(withFinds).toBeGreaterThan(base);
    ctx.state.fossils[2].fill(true);
    museum.update(1);
    expect(r!.triangles()).toBeGreaterThan(withFinds);
    // Every find icon builds (all 40 on plinths) within a sane budget.
    ctx.state.finds.fill(true);
    for (const s of ctx.state.fossils) s.fill(true);
    r!.refreshAll();
    r!.flush();
    expect(r!.triangles()).toBeGreaterThan(withFinds);
    expect(r!.triangles()).toBeLessThan(40000);
  });
});

describe('Phase 4 perf: museum builds never run inside a discovery event (QA R1-11)', () => {
  it('a find marks the plinths; the model is built a unit at a time in later updates', () => {
    const { ctx, museum, brk } = setup({ '25,6': { special: SPECIAL.Find, findId: 0 } });
    museum.init();
    const r = museum.render!;
    const base = r.triangles();
    brk(25, 6);
    expect(ctx.state.finds[0]).toBe(true);
    // Nothing built in the event itself.
    expect(r.triangles()).toBe(base);
    expect(r.pendingWork()).toBe(1);
    museum.update(1 / 60); // builds the find's model (one unit)
    expect(r.triangles()).toBe(base);
    museum.update(1 / 60); // merges it onto its plinth
    expect(r.pendingWork()).toBe(0);
    expect(r.triangles()).toBeGreaterThan(base);
  });

  it('a second find reuses the first one\'s cached model (only the new one is built)', () => {
    const { ctx, museum } = setup({});
    museum.init();
    const r = museum.render!;
    ctx.state.finds[3] = true;
    r.refreshFinds();
    r.flush();
    const one = r.triangles();
    ctx.state.finds[7] = true;
    r.refreshFinds();
    museum.update(1 / 60); // model of find 7
    museum.update(1 / 60); // merge
    expect(r.pendingWork()).toBe(0);
    expect(r.triangles()).toBeGreaterThan(one);
  });

  it('room props are built one room per unit, and dropped on a new field', () => {
    const { ctx, museum } = setup({});
    const world = ctx.world as FakeWorld;
    // Far below the camera (QA R3-13 prebuilds rooms within ROOM_PREBUILD_ROWS of it): only
    // discovery asks for these.
    (world as unknown as { rooms: () => { roomId: number; x0: number; y0: number; w: number; h: number }[] }).rooms = () => [
      { roomId: 0, x0: 22, y0: 400, w: 7, h: 5 },
      { roomId: 1, x0: 22, y0: 480, w: 7, h: 5 },
    ];
    museum.init();
    const r = museum.render!;
    const base = r.triangles();
    ctx.state.rooms[0] = true;
    ctx.state.rooms[1] = true;
    ctx.bus.emit('room:discovered', { roomId: 0, x: 25, y: 400 });
    expect(r.triangles()).toBe(base);
    museum.update(1 / 60);
    const oneRoom = r.triangles();
    expect(oneRoom).toBeGreaterThan(base);
    museum.update(1 / 60);
    expect(r.triangles()).toBeGreaterThan(oneRoom);
    museum.update(1 / 60);
    expect(r.pendingWork()).toBe(0);
    // Rebirth: a new field has no discovered rooms.
    ctx.state.rooms.fill(false);
    ctx.state.fieldNumber += 1;
    ctx.bus.emit('world:reset', { fieldNumber: ctx.state.fieldNumber });
    r.flush();
    expect(r.triangles()).toBeLessThan(oneRoom);
  });

  // QA R3-13: props used to build one unit per idle period after the room opened (up to ~1.5 s of
  // an empty room on screen). Now they exist, hidden, once the camera comes within range.
  it('room props exist before discovery once the room is in range, and show in the discovery frame with no build', () => {
    const { ctx, museum } = setup({});
    const world = ctx.world as FakeWorld;
    (world as unknown as { rooms: () => { roomId: number; x0: number; y0: number; w: number; h: number }[] }).rooms = () => [
      { roomId: 0, x0: 22, y0: 400, w: 7, h: 5 },
    ];
    museum.init();
    const r = museum.render!;
    const props = () => {
      let m: Mesh | null = null;
      ctx.render.scene.traverse((o) => {
        if (o.name === 'room-props-0') m = o as Mesh;
      });
      return m as Mesh | null;
    };
    const cam = ctx.render.camera.position;
    cam.set(25, -2, 20); // on the lawn: the room is far away
    museum.update(0.6);
    expect(props()).toBeNull();
    // Digging down: the camera comes within range of the room (fixed depth for this field).
    cam.set(25, -(402.5 - ROOM_PREBUILD_ROWS + 5), 20);
    museum.update(0.6);
    museum.update(1 / 60);
    expect(props()).not.toBeNull();
    expect(props()!.visible).toBe(false); // hidden until it is discovered
    expect(r.pendingWork()).toBe(0);
    // At the room, not yet discovered: still hidden.
    cam.set(25, -398, 20);
    museum.update(1 / 60);
    expect(props()!.visible).toBe(false);
    // Discovery: shown in that very update, and nothing is built for it.
    const tris = r.triangles();
    ctx.bus.emit('room:discovered', { roomId: 0, x: 25, y: 400 });
    museum.update(1 / 60);
    expect(props()!.visible).toBe(true);
    expect(r.triangles()).toBe(tris);
    museum.update(0.6);
    expect(r.pendingWork()).toBe(0);
    expect(r.triangles()).toBe(tris);
  });

  it('with an idle scheduler the work waits for idle time', () => {
    const ctx = createTestCtx();
    const idle: ((d: { didTimeout: boolean; timeRemaining(): number }) => void)[] = [];
    const r = createMuseumRender(ctx, { idle: (fn) => idle.push(fn) });
    const base = r.triangles();
    ctx.state.finds[2] = true;
    r.refreshFinds();
    r.update(1 / 60);
    r.update(1 / 60);
    expect(idle.length).toBe(1);
    expect(r.triangles()).toBe(base);
    idle.shift()?.({ didTimeout: false, timeRemaining: () => 10 });
    r.update(1 / 60);
    idle.shift()?.({ didTimeout: false, timeRemaining: () => 10 });
    expect(r.pendingWork()).toBe(0);
    expect(r.triangles()).toBeGreaterThan(base);
  });
});

describe('Buried Room props sit behind the miner (QA R2-30)', () => {
  it('every room prop (and glow) is pressed into the back of its room, behind the miner and pets', () => {
    const { ctx, museum } = setup({});
    const world = ctx.world as FakeWorld;
    const placements = ROOM_DEFS.map((d, i) => ({ roomId: i, x0: 22, y0: 40 + i * 30, w: d.w, h: d.h }));
    (world as unknown as { rooms: () => typeof placements }).rooms = () => placements;
    museum.init();
    const r = museum.render!;
    ctx.state.rooms.fill(true);
    ctx.bus.emit('room:discovered', { roomId: 0, x: 25, y: 40 });
    r.refreshRooms();
    r.flush();
    const meshes: Mesh[] = [];
    r.group.traverse((o) => {
      if (/^room-(props|glow)-/.test(o.name)) meshes.push(o as Mesh);
    });
    expect(meshes.length).toBeGreaterThanOrEqual(ROOM_DEFS.length);
    let verts = 0;
    for (const m of meshes) {
      const a = m.geometry.getAttribute('position').array as Float32Array;
      for (let i = 2; i < a.length; i += 3) {
        expect(a[i], m.name).toBeGreaterThan(BACK_Z); // in front of the room's back wall
        expect(a[i], m.name).toBeLessThanOrEqual(ROOM_PROP_FRONT_Z + 1e-6);
        verts++;
      }
    }
    expect(verts).toBeGreaterThan(100);
    // The miner is in front of every prop: his body turned the most it turns (facing x 0.6 rad,
    // miner.ts) and squashed on a strike (x 1.06) stays in front; his pets walk at z 0.16.
    const a = buildMinerBody().getAttribute('position').array as Float32Array;
    let minZ = Infinity;
    for (const th of [-0.6, 0.6]) for (let i = 0; i < a.length; i += 3) minZ = Math.min(minZ, (-a[i] * Math.sin(th) + a[i + 2] * Math.cos(th)) * 1.06);
    expect(minZ).toBeLessThan(-0.15);
    expect(minZ).toBeGreaterThan(ROOM_PROP_FRONT_Z + 0.03);
  });

  it('pressing keeps the depth order of a prop (monotonic) and its size on screen', () => {
    let last = -Infinity;
    for (let z = -0.6; z <= 0.3; z += 0.01) {
      const v = roomPropZ(z);
      expect(v).toBeGreaterThanOrEqual(last);
      expect(v).toBeGreaterThanOrEqual(ROOM_PROP_BACK_Z);
      expect(v).toBeLessThanOrEqual(ROOM_PROP_FRONT_Z);
      last = v;
    }
    expect(roomPropZ(-0.47)).toBeLessThan(roomPropZ(-0.455)); // a note and its pin stay in order
  });

  it('(review) no prop part is clamped flat: every prop as built fits the pressed depth range', () => {
    // A clamped vertex lands on the front (or back) plane with every other clamped one, so the
    // nest's front twigs, the rowboat's oar and the coin pile used to z-fight there.
    const kinds = new Set<string>();
    for (const d of ROOM_DEFS) for (const p of d.props) kinds.add(p.kind);
    expect(kinds.size).toBeGreaterThanOrEqual(6);
    for (const kind of kinds) {
      const b = new GeoBuilder();
      const g = new GeoBuilder();
      buildRoomProp(b, g, kind, { x: 10.5, y: -10.5, floorY: -13, ceilY: -9 });
      for (const gb of [b, g]) {
        if (gb.vertexCount === 0) continue;
        const a = gb.build().getAttribute('position').array as Float32Array;
        for (let i = 2; i < a.length; i += 3) {
          expect(a[i], kind).toBeGreaterThanOrEqual(PROP_MODEL_BACK_Z);
          expect(a[i], kind).toBeLessThanOrEqual(PROP_MODEL_FRONT_Z);
        }
      }
    }
    // The press is affine inside that range: distinct depths stay distinct.
    expect(roomPropZ(0.3)).toBeLessThan(roomPropZ(0.31));
    expect(roomPropZ(-0.54)).toBeGreaterThan(roomPropZ(-0.55));
  });
});

describe('plinth slots fill from the sell-stand side outward (QA R3-14)', () => {
  const stand = SURFACE_LAYOUT.sellStandCol + 0.5;
  const SLOTS = PLINTHS_PER_ROW * 2;

  it('the Rubber Duck (find 0) and the first finds stand nearest the sell stand, in the normal lawn view', () => {
    expect(FINDS[0].key).toBe('rubberDuck');
    expect(FINDS.length).toBeLessThanOrEqual(SLOTS);
    // Each row runs from the stand side outward (left), evenly spaced.
    for (let row = 0; row < 2; row++)
      for (let c = 1; c < PLINTHS_PER_ROW; c++) {
        const id = row * PLINTHS_PER_ROW + c;
        expect(plinthX(id), `slot ${id}`).toBeLessThan(plinthX(id - 1));
      }
    expect(plinthX(0)).toBeCloseTo(DIG_MIN_X - 0.5, 9);
    // QA R3-14 measured at 1280x720 with the miner at the stand: x 12 at screen x -123 and x 14 at
    // -23 (50 px per unit), so the view's left edge is at about x 14.5 and the old first slot (x 12)
    // was off screen. The duck now stands 8 units from the stand.
    const viewLeftX = 14 + 23 / 50;
    expect(stand - plinthX(0)).toBeLessThanOrEqual(8);
    // The Topsoil and Clay finds (the first half hour) all stand in that view, with a margin.
    for (let id = 0; id < FINDS.length && FINDS[id].maxDepth <= 75; id++) expect(plinthX(id), FINDS[id].key).toBeGreaterThan(viewLeftX + 1.5);
  });

  it('no plinth stands in the Museum building, on the egg pedestal, under the lift or at the sell stand', () => {
    const half = 0.17; // plinth base half width (src/museum/models.ts buildPlinth)
    const m = SURFACE_LAYOUT.museum;
    const spots = new Set<string>();
    for (let id = 0; id < SLOTS; id++) {
      const x = plinthX(id);
      const z = plinthZ(id);
      spots.add(`${x.toFixed(3)},${z}`);
      // Museum base 5.4 x 2.7 around its anchor (buildMuseumBuilding).
      expect(Math.abs(x - m.x) < 2.7 + half && Math.abs(z - m.z) < 1.35 + half, `slot ${id} in the Museum`).toBe(false);
      expect(x + half, `slot ${id}`).toBeLessThan(SURFACE_LAYOUT.eggPedestal.x - 0.58);
      expect(x + half, `slot ${id}`).toBeLessThan(SURFACE_LAYOUT.inspector.x - 0.5);
      expect(x + half, `slot ${id}`).toBeLessThan(DIG_MIN_X); // never over the diggable lawn (lift, stand, the miner's walk)
      expect(z).toBeLessThan(-1.5); // behind the walk line
    }
    expect(spots.size).toBe(SLOTS);
  });
});
