/**
 * Lane F. MuseumApi (SPEC §10): Weird Finds, fossil pieces, Buried Room chests, the Museum's
 * collection %, and (via ./render.ts) the Museum building, plinths, lawn skeletons and room props.
 *
 * Awards come from 'block:broken' (every cause except 'debug' and 'wendy'):
 *  - Find: first time -> state.finds[id], trip.finds++, 'find:found' {duplicate:false};
 *    again (a later field) -> coins = duplicateFindCoinsOre x one ore of the layer, 'find:found' {duplicate:true}.
 *  - FossilPiece: first time -> state.fossils[set][piece], trip.finds++, 'fossil:found'; completing a
 *    set -> 'fossil:setComplete' + 'happytime' {fossilSet} (Lane E calls the SDK once ever);
 *    duplicates -> coins.
 *  - Chest: loot per ROOM_DEFS[roomId].loot: coins (coinsOre x one ore of the layer, source 'chest')
 *    and Epic ore into the backpack (economy.collectOre, rarity 3); Epic ore that does not fit pays
 *    its value in coins instead. -> 'room:chest'.
 * 'room:discovered' -> state.rooms[roomId] = true (this field) and a lifetime flag for the Museum.
 * "One ore of the layer" = the expected value of one ore of that layer priced by economy.oreValue
 * (same convention as Lane B's pot coins), so permanent multipliers apply.
 */
import { FINDS } from '../content/finds';
import { FOSSIL_SETS } from '../content/fossils';
import { ROOM_DEFS } from '../content/rooms';
import type { Ctx } from '../core/context';
import type { MuseumApi } from '../core/contracts';
import type { BrokenCell, GameEvents } from '../core/events';
import { layerOfRow } from '../core/field';
import { RARITY, SPECIAL, type LayerId, type RarityId } from '../core/ids';
import { FOSSIL_PIECES } from '../core/state';
import { createMuseumRender, type MuseumRender } from './render';

/** Lifetime "room ever discovered" flag key in state.hints (state.rooms resets per field on rebirth). */
export function roomEverKey(roomId: number): string {
  return 'museum.room.' + roomId;
}

export type MuseumImpl = MuseumApi & {
  /** Coins one ore of `layer` is worth right now (duplicate/chest pricing). */
  oreEquivalent(layer: LayerId): number;
  readonly render: MuseumRender | null;
};

export function createMuseum(ctx: Ctx): MuseumImpl {
  const B = ctx.balance;
  const foundEv: GameEvents['find:found'] = { id: 0, duplicate: false, coins: 0, x: 0, y: 0 };
  const fossilEv: GameEvents['fossil:found'] = { set: 0, piece: 0, duplicate: false, coins: 0 };
  const setEv: GameEvents['fossil:setComplete'] = { set: 0 };
  const chestEv: GameEvents['room:chest'] = { roomId: 0, coins: 0, ore: 0 };
  let render: MuseumRender | null = null;

  function oreEquivalent(layer: LayerId): number {
    const w = B.rarity.weightsByLayer[layer] ?? B.rarity.weightsByLayer[0];
    let tot = 0;
    let sum = 0;
    for (let r = 0; r < w.length; r++) {
      if (w[r] <= 0) continue;
      tot += w[r];
      let v = B.rarity.baseValue[r] * B.layers[layer].valueMult;
      try {
        const e = ctx.economy.oreValue(r as RarityId, layer, 0, false);
        if (Number.isFinite(e) && e > 0) v = e;
      } catch {
        /* economy not ready: base value */
      }
      sum += w[r] * v;
    }
    return tot > 0 ? sum / tot : 1;
  }

  function coinsFor(oreCount: number, layer: LayerId): number {
    if (oreCount <= 0) return 0;
    return Math.max(1, Math.round(oreCount * oreEquivalent(layer)));
  }

  function awardFind(id: number, x: number, y: number, layer: LayerId): void {
    const st = ctx.state;
    if (id < 0 || id >= st.finds.length) return;
    foundEv.id = id;
    foundEv.x = x;
    foundEv.y = y;
    if (!st.finds[id]) {
      st.finds[id] = true;
      st.trip.finds += 1;
      foundEv.duplicate = false;
      foundEv.coins = 0;
      ctx.bus.emit('find:found', foundEv);
      render?.refreshFinds();
      return;
    }
    const coins = coinsFor(B.discoveries.duplicateFindCoinsOre, layer);
    ctx.economy.addCoins(coins, 'duplicate', x, y);
    foundEv.duplicate = true;
    foundEv.coins = coins;
    ctx.bus.emit('find:found', foundEv);
  }

  function setComplete(set: number): boolean {
    const s = ctx.state.fossils[set];
    if (!s || s.length === 0) return false;
    for (let i = 0; i < s.length; i++) if (!s[i]) return false;
    return true;
  }

  function awardFossil(set: number, piece: number, x: number, y: number, layer: LayerId): void {
    const st = ctx.state;
    const pieces = st.fossils[set];
    if (!pieces || piece < 0 || piece >= pieces.length) return;
    fossilEv.set = set;
    fossilEv.piece = piece;
    if (!pieces[piece]) {
      const wasComplete = setComplete(set);
      pieces[piece] = true;
      st.trip.finds += 1;
      fossilEv.duplicate = false;
      fossilEv.coins = 0;
      ctx.bus.emit('fossil:found', fossilEv);
      if (!wasComplete && setComplete(set)) {
        setEv.set = set;
        ctx.bus.emit('fossil:setComplete', setEv);
        ctx.bus.emit('happytime', { reason: 'fossilSet' });
        ctx.bus.emit('save:request', { reason: 'fossilSet', immediate: true });
        render?.refreshSkeletons();
      } else ctx.bus.emit('save:request', { reason: 'fossil' });
      return;
    }
    const coins = coinsFor(B.discoveries.duplicateFindCoinsOre, layer);
    ctx.economy.addCoins(coins, 'duplicate', x, y);
    fossilEv.duplicate = true;
    fossilEv.coins = coins;
    ctx.bus.emit('fossil:found', fossilEv);
  }

  function openChest(p: BrokenCell): void {
    const def = ROOM_DEFS[p.roomId];
    if (!def) return;
    const layer = p.layer;
    let coins = coinsFor(def.loot.coinsOre, layer);
    let ore = 0;
    const eco = ctx.economy;
    for (let i = 0; i < def.loot.epicOre; i++) {
      const bp = ctx.state.backpack;
      let fits = true;
      try {
        fits = bp.count < eco.backpackCapacity();
      } catch {
        fits = true;
      }
      if (fits && eco.collectOre(p.x, p.y, RARITY.Epic, layer)) ore++;
      else coins += Math.max(1, Math.round(eco.oreValue(RARITY.Epic, layer, 0, false)));
    }
    if (coins > 0) eco.addCoins(coins, 'chest', p.x, p.y);
    chestEv.roomId = p.roomId;
    chestEv.coins = coins;
    chestEv.ore = ore;
    ctx.bus.emit('room:chest', chestEv);
    ctx.bus.emit('save:request', { reason: 'chest' });
  }

  const bus = ctx.bus;
  bus.on('block:broken', (p) => {
    if (p.cause === 'debug' || p.cause === 'wendy') return;
    if (p.special === SPECIAL.Find) awardFind(p.findId, p.x, p.y, p.layer);
    else if (p.special === SPECIAL.FossilPiece) awardFossil(p.fossilSet, p.fossilPiece, p.x, p.y, p.layer);
    else if (p.special === SPECIAL.Chest) openChest(p);
  });
  bus.on('room:discovered', (p) => {
    const st = ctx.state;
    if (p.roomId < 0 || p.roomId >= st.rooms.length) return;
    st.rooms[p.roomId] = true;
    if (st.roomsEver) st.roomsEver[p.roomId] = true;
    render?.refreshRooms();
  });
  bus.on('world:reset', () => render?.refreshAll());

  const api: MuseumImpl = {
    get render() {
      return render;
    },

    init(): void {
      try {
        render = createMuseumRender(ctx);
      } catch (err) {
        console.error('[museum] render init failed', err);
        render = null;
      }
    },

    update(dt: number): void {
      render?.update(dt);
    },

    collectionPercent(): number {
      const st = ctx.state;
      let have = 0;
      let total = 0;
      for (let i = 0; i < FINDS.length; i++) {
        total++;
        if (st.finds[i]) have++;
      }
      for (let s = 0; s < FOSSIL_SETS.length; s++) {
        const n = FOSSIL_SETS[s].pieces.length || FOSSIL_PIECES;
        for (let p = 0; p < n; p++) {
          total++;
          if (st.fossils[s]?.[p]) have++;
        }
      }
      for (let r = 0; r < ROOM_DEFS.length; r++) {
        if (!ROOM_DEFS[r].enabled) continue;
        total++;
        if (st.rooms[r] || st.roomsEver?.[r]) have++;
      }
      const certs = B.inspector.certificateDepths;
      for (let i = 0; i < certs.length; i++) {
        total++;
        if (st.certificates.indexOf(certs[i]) >= 0) have++;
      }
      return total > 0 ? (100 * have) / total : 0;
    },

    grantFind(findId: number): void {
      const p = ctx.player;
      const x = p ? p.x : 0;
      const y = p ? Math.max(0, p.y) : 0;
      awardFind(findId, x, y, layerOfRow(y));
    },

    oreEquivalent,
  };
  return api;
}
