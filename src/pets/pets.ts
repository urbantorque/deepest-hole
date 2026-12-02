/**
 * Lane C. PetsApi: eggs, hatching, equip, abilities, offline rate (SPEC §7).
 * Contract: src/core/contracts.ts PetsApi. Maths: ./abilities.ts, ./eggs.ts. Table: ./species.ts.
 *
 * Visible behaviour (every ability emits 'pet:ability' {petId, ability, x, y} when it fires, so
 * Lane F animates the pet and Lane D can flash the HUD):
 *  - Digger: per pet, every 6 s (Common) .. 2 s (Legendary) underground (longer for blocks that are
 *    hard for your tool), breaks a solid block beside the player (ore first), else diagonally
 *    below (never the shaft cell straight below): world.breakCell(x, y, 'pet').
 *  - Sniffer: nearest Rare+ ore / find / fossil within 15+ blocks, refreshed every 0.5 s -> sniffTarget().
 *  - Magnet: on any dig/chain/blast/pet break, a rested Magnet pet pulls the nearest ore out of an
 *    unbroken block within 2 cells (world.pullOre 'magnet'); skipped while the backpack is full.
 *  - Guard: ready every 10 min (state.cooldowns.guardReadyAt); consumeGuard() absorbs one cave-in.
 *  - Lucky: sparkles ('pet:ability') on every Rare+ ore collected.
 *  - Hauler: wiggles its sack when you carry more than your base capacity.
 *  - Cooler: frosty breath every few seconds while Magma heat is building.
 *  - Glow / Hauler / Lucky / Cooler stat effects are read by the economy through strength().
 * Roadmap Phase 3 (lane P):
 *  - Merging (SPEC §7 P2): mergePartners(id) lists the other pets of the same species, rarity and
 *    stars (unequipped first) while the pet is under p2.merge.maxStars; merge(id) consumes
 *    p2.merge.partners of them into id with one more star (+pets.starBonus strength each). The kept
 *    pet keeps its equip slot (or takes a consumed partner's, so the lineup never loses a pet);
 *    consumed pets leave their slots. 'pet:merged', stats.merges, an immediate save.
 *  - Egg tokens (Work Order rewards, lane O): buyEggWithToken(kind) spends one on an unlocked egg
 *    ('egg:bought' {token: true}); it never raises that egg's coin price (eggs.ts).
 *  - Diggers skip cells that never break (temple chimes, the sealed temple chest).
 * Allocation-free per step: slot caches, timers and payloads are preallocated.
 */
import { emptyCell, type PetsApi, type SpeciesView } from '../core/contracts';
import type { Ctx } from '../core/context';
import type { GameEvents } from '../core/events';
import { isDiggable } from '../core/field';
import { isSealedChest } from '../world/world';
import { ABILITIES, EGG_KINDS, RARITY, SPECIAL, type AbilityId, type EggKind } from '../core/ids';
import { COOLDOWN, type GameState, type PetInstance } from '../core/state';
import { petOfflineRatePerS } from '../economy/offline';
import { permanentMultOf } from '../economy/rebirth';
import { upgradeValue } from '../economy/upgrades';
import { diggerIntervalS, diggerWorkS, magnetCooldownS, petStrengthOf, snifferRadius } from './abilities';
import { eggPrice, eggUnlocked, rollHatch, tokenEggsOf, type HatchRoll } from './eggs';
import { SPECIES } from './species';

/**
 * Digger candidate offsets (dx is multiplied by the player's facing): beside, then diagonally below.
 * Never the shaft cell straight below the player (SPEC §7: it dives into an adjacent wall block).
 */
const DIG_DX = [1, -1, 1, -1];
const DIG_DY = [0, 0, 1, 1];

function findPet(s: GameState, id: number): PetInstance | null {
  const pets = s.pets;
  for (let i = 0; i < pets.length; i++) if (pets[i].id === id) return pets[i];
  return null;
}

export function createPets(ctx: Ctx): PetsApi {
  const b = ctx.balance;
  const MAX = b.pets.slots.max;

  // ---- slot cache (rebuilt only when state/equipped/pets change) ------------------------
  const slotPet: (PetInstance | null)[] = new Array<PetInstance | null>(MAX).fill(null);
  const slotStrength = new Float64Array(MAX);
  const slotTimer = new Float64Array(MAX);
  const magnetReadyS = new Float64Array(MAX);
  const snapIds = new Int32Array(MAX).fill(-2);
  const equippedList: PetInstance[] = [];
  const totals: Record<AbilityId, number> = { digger: 0, sniffer: 0, glow: 0, magnet: 0, guard: 0, hauler: 0, lucky: 0, cooler: 0 };
  let snapState: GameState | null = null;
  let snapPetsLen = -1;
  let snapSlots = -1;
  let forceRefresh = true;

  // ---- reused scratch ------------------------------------------------------------------
  const cell = emptyCell();
  const ability: GameEvents['pet:ability'] = { petId: 0, ability: 'digger', x: 0, y: 0 };
  const equippedEv: GameEvents['pet:equipped'] = { petId: 0, slot: 0 };
  const sniffOut = { x: 0, y: 0 };
  const sniffView = { x: 0, y: 0 };
  let sniffHas = false;
  let sniffTimer = b.pets.abilities.sniffer.refreshS;
  let lastSackS = -1e9;
  const hatchRoll: HatchRoll = { species: 0, rarity: 0 };
  const views: SpeciesView[] = SPECIES.map((sp, index) => ({ index, key: sp.key, ability: sp.ability, egg: sp.egg, color: sp.color }));

  function slotCount(s: GameState): number {
    return upgradeValue(b, 'petSlots', s.upgrades.petSlots ?? 0);
  }

  function normalizeSlots(s: GameState): void {
    const n = Math.min(MAX, slotCount(s));
    while (s.equipped.length < n) s.equipped.push(-1);
    if (s.equipped.length > n) s.equipped.length = n;
    // An id may appear in one slot only; unknown ids are cleared.
    for (let i = 0; i < s.equipped.length; i++) {
      const id = s.equipped[i];
      if (id < 0) continue;
      if (!findPet(s, id)) s.equipped[i] = -1;
      else for (let j = 0; j < i; j++) if (s.equipped[j] === id) s.equipped[i] = -1;
    }
  }

  function refresh(): void {
    const s = ctx.state;
    const eq = s.equipped;
    let dirty = forceRefresh || s !== snapState || s.pets.length !== snapPetsLen || eq.length !== snapSlots;
    if (!dirty) {
      for (let i = 0; i < MAX; i++) {
        if ((i < eq.length ? eq[i] : -1) !== snapIds[i]) {
          dirty = true;
          break;
        }
      }
    }
    if (!dirty) return;
    if (s !== snapState || forceRefresh) normalizeSlots(s);
    forceRefresh = false;
    snapState = s;
    snapPetsLen = s.pets.length;
    snapSlots = eq.length;
    equippedList.length = 0;
    for (let k = 0; k < ABILITIES.length; k++) totals[ABILITIES[k]] = 0;
    for (let i = 0; i < MAX; i++) {
      const id = i < eq.length ? eq[i] : -1;
      snapIds[i] = id;
      const pet = id >= 0 ? findPet(s, id) : null;
      if (pet !== slotPet[i]) {
        slotTimer[i] = 0;
        magnetReadyS[i] = 0;
      }
      slotPet[i] = pet;
      if (pet) {
        const st = petStrengthOf(b, pet);
        slotStrength[i] = st;
        const sp = SPECIES[pet.species];
        if (sp) totals[sp.ability] += st;
        equippedList.push(pet);
      } else slotStrength[i] = 0;
    }
  }

  function firstWith(a: AbilityId): PetInstance | null {
    for (let i = 0; i < MAX; i++) {
      const p = slotPet[i];
      if (p && SPECIES[p.species]?.ability === a) return p;
    }
    return null;
  }

  function emitAbility(pet: PetInstance, a: AbilityId, x: number, y: number): void {
    ability.petId = pet.id;
    ability.ability = a;
    ability.x = x;
    ability.y = y;
    ctx.bus.emit('pet:ability', ability);
  }

  function breakable(x: number, y: number): boolean {
    if (!isDiggable(x, y)) return false;
    ctx.world.getCell(x, y, cell);
    if (!cell.solid || cell.special === SPECIAL.Bedrock || cell.special === SPECIAL.Chime) return false;
    if (cell.special === SPECIAL.Chest && isSealedChest(ctx.world.seed, x, y, ctx.state.templeSolved)) return false;
    const m = ctx.mechanics;
    return !(m && m.isPhased(x, y));
  }

  /**
   * Digger dive for slot i: target = ore-bearing neighbour first, then any solid neighbour (beside,
   * then diagonally below). The pet needs diggerWorkS (its rest interval, or longer for blocks
   * that are hard for your tool) before the block breaks, so Diggers never outdig an under-tooled player.
   */
  function diggerTry(pet: PetInstance, i: number): void {
    const p = ctx.player;
    const f = p.facing;
    let tx = 0;
    let ty = 0;
    let hp = -1;
    for (let pass = 0; pass < 2 && hp < 0; pass++) {
      for (let k = 0; k < DIG_DX.length; k++) {
        const x = p.x + DIG_DX[k] * f;
        const y = p.y + DIG_DY[k];
        if (!breakable(x, y)) continue;
        if (pass === 0 && cell.ore < 0) continue;
        tx = x;
        ty = y;
        hp = cell.hp;
        break;
      }
    }
    if (hp < 0) {
      slotTimer[i] = diggerIntervalS(b, slotStrength[i]) * 0.75;
      return;
    }
    const power = ctx.economy ? ctx.economy.digPower() : 1;
    if (slotTimer[i] < diggerWorkS(b, hp, power, slotStrength[i])) return;
    if (ctx.world.breakCell(tx, ty, 'pet')) {
      slotTimer[i] = 0;
      emitAbility(pet, 'digger', tx, ty);
    }
  }

  function backpackFull(): boolean {
    const e = ctx.economy;
    return !!e && ctx.state.backpack.count >= e.backpackCapacity();
  }

  /** Magnet pull near a break. Returns true if an ore was pulled. */
  function magnetPull(pet: PetInstance, cx: number, cy: number): boolean {
    const R = b.pets.abilities.magnet.radius;
    const r2max = (R + 0.5) * (R + 0.5);
    let bx = 0;
    let by = 0;
    let bestD = Infinity;
    let bestR = -1;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 === 0 || d2 > r2max) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (!breakable(x, y) || cell.ore < 0) continue;
        if (d2 < bestD || (d2 === bestD && cell.ore > bestR)) {
          bestD = d2;
          bestR = cell.ore;
          bx = x;
          by = y;
        }
      }
    }
    if (bestR < 0) return false;
    emitAbility(pet, 'magnet', bx, by);
    return ctx.world.pullOre(bx, by, 'magnet') >= 0;
  }

  const api: PetsApi = {
    update(dt: number): void {
      refresh();
      const p = ctx.player;
      if (!p || equippedList.length === 0) {
        sniffHas = false;
        return;
      }
      const underground = !p.atSurface && p.y >= 0 && p.mode !== 'lift' && p.mode !== 'frozen';
      for (let i = 0; i < MAX; i++) {
        const pet = slotPet[i];
        if (!pet) continue;
        const a = SPECIES[pet.species]?.ability;
        if (a === 'digger') {
          if (!underground) continue;
          slotTimer[i] += dt;
          if (slotTimer[i] >= diggerIntervalS(b, slotStrength[i])) diggerTry(pet, i);
        } else if (a === 'cooler') {
          const m = ctx.mechanics;
          if (!underground || !m || m.heat01() < 0.25) continue;
          slotTimer[i] += dt;
          if (slotTimer[i] >= b.pets.abilities.cooler.breathEveryS) {
            slotTimer[i] = 0;
            emitAbility(pet, 'cooler', p.x, p.y);
          }
        }
      }
      const refreshS = b.pets.abilities.sniffer.refreshS;
      if (totals.sniffer > 0 && underground) {
        sniffTimer += dt;
        if (sniffTimer >= refreshS) {
          sniffTimer = 0;
          const found = ctx.world.findNearest(p.x, p.y, snifferRadius(b, totals.sniffer), 'rarePlus', sniffOut);
          if (found && (!sniffHas || sniffOut.x !== sniffView.x || sniffOut.y !== sniffView.y)) {
            const pet = firstWith('sniffer');
            if (pet) emitAbility(pet, 'sniffer', sniffOut.x, sniffOut.y);
          }
          sniffHas = found;
          sniffView.x = sniffOut.x;
          sniffView.y = sniffOut.y;
        }
      } else {
        sniffHas = false;
        sniffTimer = refreshS; // scan at once when a Sniffer is next active
      }
    },

    equippedPets(): readonly PetInstance[] {
      refresh();
      return equippedList;
    },

    strength(a: AbilityId): number {
      refresh();
      return totals[a];
    },

    sniffTarget: () => (sniffHas ? sniffView : null),

    guardReady(): boolean {
      refresh();
      if (totals.guard <= 0) return false;
      return ctx.clock.now() >= (ctx.state.cooldowns[COOLDOWN.guardReadyAt] ?? 0);
    },

    consumeGuard(): boolean {
      if (!api.guardReady()) return false;
      ctx.state.cooldowns[COOLDOWN.guardReadyAt] = ctx.clock.now() + b.pets.abilities.guard.cooldownS * 1000;
      const pet = firstWith('guard');
      const pl = ctx.player;
      if (pet) emitAbility(pet, 'guard', pl ? pl.x : 0, pl ? pl.y : 0);
      return true;
    },

    species: (index: number) => views[Math.max(0, Math.min(views.length - 1, index | 0))],

    eggPrice: (kind: EggKind) => eggPrice(b, ctx.state, kind),

    eggUnlocked: (kind: EggKind) => eggUnlocked(b, kind, ctx.state.recordDepth),

    buyEgg(kind: EggKind): boolean {
      if (kind === 'fossil' || !eggUnlocked(b, kind, ctx.state.recordDepth)) return false;
      const price = eggPrice(b, ctx.state, kind);
      if (!ctx.economy.spend(price)) return false;
      const s = ctx.state;
      s.eggs.push({ id: s.nextId++, kind });
      ctx.bus.emit('egg:bought', { kind });
      ctx.bus.emit('purchase', { item: 'egg', level: s.eggs.length, cost: price });
      return true;
    },

    hatch(eggId: number): PetInstance | null {
      const s = ctx.state;
      const idx = s.eggs.findIndex((e) => e.id === eggId);
      if (idx < 0) return null;
      const egg = s.eggs[idx];
      s.eggs.splice(idx, 1);
      rollHatch(b, ctx.rng, egg.kind, s.recordDepth, hatchRoll);
      const pet: PetInstance = { id: s.nextId++, species: hatchRoll.species, rarity: hatchRoll.rarity, stars: 0 };
      s.pets.push(pet);
      ctx.bus.emit('hatch:start', { eggId, kind: egg.kind });
      forceRefresh = true;
      refresh();
      const slot = s.equipped.indexOf(-1);
      if (slot >= 0) s.equipped[slot] = pet.id;
      ctx.bus.emit('pet:hatched', { petId: pet.id, species: pet.species, rarity: pet.rarity });
      if (slot >= 0) {
        equippedEv.petId = pet.id;
        equippedEv.slot = slot;
        ctx.bus.emit('pet:equipped', equippedEv);
      }
      return pet;
    },

    equip(petId: number, slot: number): boolean {
      const s = ctx.state;
      refresh();
      if (slot < 0 || slot >= s.equipped.length || !findPet(s, petId)) return false;
      for (let i = 0; i < s.equipped.length; i++) if (s.equipped[i] === petId) s.equipped[i] = -1;
      s.equipped[slot] = petId;
      equippedEv.petId = petId;
      equippedEv.slot = slot;
      ctx.bus.emit('pet:equipped', equippedEv);
      return true;
    },

    unequip(slot: number): void {
      const s = ctx.state;
      if (slot < 0 || slot >= s.equipped.length || s.equipped[slot] < 0) return;
      s.equipped[slot] = -1;
      equippedEv.petId = -1;
      equippedEv.slot = slot;
      ctx.bus.emit('pet:equipped', equippedEv);
    },

    offlineRatePerS(): number {
      refresh();
      const s = ctx.state;
      const perm = permanentMultOf(s, b);
      let rate = 0;
      for (let i = 0; i < MAX; i++) if (slotPet[i]) rate += petOfflineRatePerS(b, slotStrength[i], s.fieldMaxDepth, perm);
      return rate;
    },

    // ---- Roadmap Phase 3 (lane P): merging and egg tokens ----
    mergePartners(petId: number): number[] {
      const s = ctx.state;
      const pet = findPet(s, petId);
      const out: number[] = [];
      if (!pet || (pet.stars | 0) >= b.p2.merge.maxStars) return out;
      // Unequipped partners first: a merge should not empty a slot when a spare twin will do.
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < s.pets.length; i++) {
          const q = s.pets[i];
          if (q.id === pet.id || q.species !== pet.species || q.rarity !== pet.rarity || (q.stars | 0) !== (pet.stars | 0)) continue;
          if ((s.equipped.indexOf(q.id) >= 0) === (pass === 0)) continue;
          out.push(q.id);
        }
      }
      return out;
    },

    merge(petId: number): PetInstance | null {
      const s = ctx.state;
      const pet = findPet(s, petId);
      if (!pet) return null;
      const need = Math.max(1, b.p2.merge.partners | 0);
      const partners = api.mergePartners(petId);
      if (partners.length < need) return null;
      const consumed = partners.slice(0, need);
      refresh();
      // Slots: the kept pet keeps its own, or takes the first consumed partner's; the others empty.
      let keptSlot = s.equipped.indexOf(pet.id);
      for (let k = 0; k < consumed.length; k++) {
        const slot = s.equipped.indexOf(consumed[k]);
        if (slot < 0) continue;
        if (keptSlot < 0) {
          keptSlot = slot;
          s.equipped[slot] = pet.id;
          equippedEv.petId = pet.id;
        } else {
          s.equipped[slot] = -1;
          equippedEv.petId = -1;
        }
        equippedEv.slot = slot;
        ctx.bus.emit('pet:equipped', equippedEv);
      }
      for (let i = s.pets.length - 1; i >= 0; i--) if (consumed.indexOf(s.pets[i].id) >= 0) s.pets.splice(i, 1);
      pet.stars = (pet.stars | 0) + 1;
      s.stats.merges = (s.stats.merges | 0) + 1;
      forceRefresh = true;
      refresh();
      ctx.bus.emit('pet:merged', { petId: pet.id, species: pet.species, rarity: pet.rarity, stars: pet.stars, consumed });
      ctx.bus.emit('save:request', { reason: 'merge', immediate: true });
      if (s.stats.merges === 1) ctx.inspector.trigger('merge.first', { priority: true });
      return pet;
    },

    buyEggWithToken(kind: EggKind): boolean {
      const s = ctx.state;
      if (kind === 'fossil' || !eggUnlocked(b, kind, s.recordDepth) || !(s.eggTokens > 0)) return false;
      s.eggTokens = Math.floor(s.eggTokens) - 1;
      s.tokenEggs[EGG_KINDS.indexOf(kind)] = tokenEggsOf(s, kind) + 1;
      s.eggs.push({ id: s.nextId++, kind });
      ctx.bus.emit('egg:bought', { kind, token: true });
      ctx.bus.emit('save:request', { reason: 'eggToken', immediate: true });
      return true;
    },
  };

  // ---- listeners ------------------------------------------------------------------------
  ctx.bus.on('block:broken', (c) => {
    if (c.cause === 'wendy' || c.cause === 'debug') return;
    refresh();
    if (totals.magnet <= 0 || backpackFull()) return;
    const now = ctx.clock.gameS;
    for (let i = 0; i < MAX; i++) {
      const pet = slotPet[i];
      if (!pet || SPECIES[pet.species]?.ability !== 'magnet' || magnetReadyS[i] > now) continue;
      if (!magnetPull(pet, c.x, c.y)) break;
      magnetReadyS[i] = now + magnetCooldownS(b, slotStrength[i]);
      if (backpackFull()) break;
    }
  });

  ctx.bus.on('ore:collected', (o) => {
    refresh();
    if (o.rarity >= RARITY.Rare && totals.lucky > 0) {
      const pet = firstWith('lucky');
      if (pet) emitAbility(pet, 'lucky', o.x, o.y);
    }
    if (totals.hauler > 0) {
      const s = ctx.state;
      const base = upgradeValue(b, 'backpack', s.upgrades.backpack);
      const now = ctx.clock.gameS;
      if (s.backpack.count > base && now - lastSackS >= b.pets.abilities.hauler.sackEveryS) {
        lastSackS = now;
        const pet = firstWith('hauler');
        if (pet) emitAbility(pet, 'hauler', o.x, o.y);
      }
    }
  });

  return api;
}
