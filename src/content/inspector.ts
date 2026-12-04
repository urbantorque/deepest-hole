/**
 * Hole Inspector trigger table (SPEC §11). Lane F owns.
 * Each trigger maps to `variants` lines in en.content.ts: `insp.<trigger>.<n>` for n in [0, variants).
 * Every trigger needs 3+ variants (SPEC §11.2), except `find.<key>` one-offs (a find is found once):
 * those are `insp.find.<findKey>` (no index), one per Weird Find in src/content/finds.ts.
 * `milestone` triggers may jump the 20 s rate limit queue.
 * Find one-offs, the duplicates' `find` pool and `room.*` lines are shown inside their discovery
 * card (the Inspector's reaction, at the same moment), never in the speech bubble (QA R2-07).
 * `hub` lines (first sell, first purchase) show in the hub's Inspector strip the same way (QA R3-06).
 *
 * Variant 0 is the canonical line: say it the first time a trigger fires (the SPEC §11.3 seed
 * lines are all variant 0), then pick unused variants (no repeats within a session).
 *
 * Params: only `overtaken` and `overtook` use one, `{crew}` (the crew's display name,
 * rivals.nameOf(crewId) resolved through t()). Every other line is param-free on purpose, so a
 * trigger fired without params can never show a raw "{placeholder}". `params` below lists them.
 *
 * `when` is developer documentation (not player-facing): the event the line is written for.
 * Lines are written to that moment's tense (e.g. Wendy's lines are said after she has passed).
 *
 * `petVariants`: variants that assume the player owns an equipped pet (idle 0 is the SPEC seed
 * "Your pets are having a go"). While no pet is equipped, skip them; `noPetVariant` names the
 * pet-free twin to say first instead (QA R1-14).
 */
export interface InspectorTrigger {
  id: string;
  variants: number;
  milestone: boolean;
  /** Placeholders the lines use; the caller must pass them in `trigger(id, { params })`. */
  params?: readonly ('crew' | 'depth' | 'name')[];
  /** When to fire it (docs only). */
  when?: string;
  /** Variants that only make sense with a pet equipped: skip them while the player has none. */
  petVariants?: readonly number[];
  /** Variant to prefer over variant 0 while the player has no pet equipped. */
  noPetVariant?: number;
  /**
   * A reaction to one instant (a payoff, an escape, Gerald): if the speech bubble's 20 s gap
   * holds it back, it is dropped once it would play more than ~8 s late (QA R2-07).
   */
  moment?: boolean;
  /**
   * Said in the hub's Inspector strip at that moment (first sell, first purchase: both happen in
   * the hub, where game time and so the bubble's gap stand still), never in the speech bubble
   * (QA R3-06). Still once ever (saved flag) and never repeated in a session.
   */
  hub?: boolean;
  /** About the dig in progress (backpack full): a queued line is dropped once a lift ride starts (QA R3-15). */
  dropOnRide?: boolean;
}

export const INSPECTOR_TRIGGERS: readonly InspectorTrigger[] = [
  // --- first minutes -------------------------------------------------------------------------
  { id: 'firstDig', variants: 4, milestone: true, when: "first 'block:broken' with cause dig (variant 3 suits a fresh field after rebirth)" },
  { id: 'depth10', variants: 3, milestone: true, when: "first time 'depth:changed' reaches 10 m (queued, it waits until 30 m or the first ride up: QA R3-06)" },
  { id: 'firstSell', variants: 3, milestone: true, hub: true, when: "first 'sell' with amount > 0 (hub strip)" },
  { id: 'firstPurchase', variants: 3, milestone: false, hub: true, when: "first 'purchase' of any kind (hub strip)" },
  { id: 'backpackFull', variants: 4, milestone: false, moment: true, dropOnRide: true, when: "'backpack:full' (never once the lift is on its way)" },
  { id: 'lift.ride', variants: 6, milestone: false, moment: true, when: "'lift:rideStart' dir up, ride longer than ~6 s (walkie-talkie chatter, SPEC §5; lines never touch on skipping the ride)" },
  { id: 'welcomeBack', variants: 3, milestone: true, moment: true, petVariants: [0], when: "'offline:earnings' with coins > 0 (only pets earn offline; variant 0 mentions them)" },
  // --- layers (SPEC §3: "each new layer") ----------------------------------------------------
  { id: 'layer.clay', variants: 3, milestone: true, when: "'layer:entered' Clay" },
  { id: 'layer.stone', variants: 3, milestone: true, when: "'layer:entered' Stone" },
  { id: 'layer.basalt', variants: 3, milestone: true, when: "'layer:entered' Basalt" },
  { id: 'layer.crystal', variants: 3, milestone: true, when: "'layer:entered' Crystal Caverns" },
  { id: 'layer.magma', variants: 3, milestone: true, when: "'layer:entered' Magma" },
  { id: 'layer.void', variants: 3, milestone: true, when: "'layer:entered' Void (row 1000 is also the Gerald cavern; lines work alongside the reveal)" },
  // --- signature mechanics, first appearance (SPEC §3.1) -------------------------------------
  { id: 'mech.worm', variants: 3, milestone: false, moment: true, when: "first 'worm:boost' (the payoff; the UI hint covers first sight)" },
  { id: 'mech.pot', variants: 3, milestone: false, moment: true, when: "first 'pot:burst'" },
  { id: 'mech.fault', variants: 3, milestone: false, moment: true, when: "first 'fault:chain' with more than one cell (the seed line reacts to a finished chain)" },
  { id: 'mech.gas', variants: 3, milestone: false, moment: true, when: "first 'gas:blast' (lines react to the poof)" },
  { id: 'mech.crystal', variants: 3, milestone: false, moment: true, when: "first 'combo' with mult >= 2 (the payoff: lines react, the UI hint teaches the rule)" },
  { id: 'mech.heat', variants: 3, milestone: false, moment: true, when: "first 'heat:full' (lines point at the blue frost rocks: always that name, as in hint.mech.heat)" },
  { id: 'mech.void', variants: 4, milestone: false, moment: true, when: "first 'void:float' or 'mechanic:first' void (no control words: the platform hint teaches ↑/W/▲; variant 3 is about phasing blocks)" },
  { id: 'heat.full', variants: 3, milestone: false, moment: true, when: "a later 'heat:full' in the session (mech.heat takes the first one)" },
  // --- rivals (SPEC §8) ----------------------------------------------------------------------
  { id: 'overtaken', variants: 6, milestone: false, moment: true, params: ['crew'], when: "'rival:overtake' byPlayer false" },
  { id: 'overtook', variants: 6, milestone: false, moment: true, params: ['crew'], when: "'rival:overtake' byPlayer true" },
  // --- hazard (SPEC §6) ----------------------------------------------------------------------
  { id: 'rumbleEscape', variants: 5, milestone: true, moment: true, when: "'rumble:escaped'" },
  { id: 'caveIn', variants: 4, milestone: true, moment: true, when: "'cavein' guard false (the lines also fit a Guard save)" },
  { id: 'caveIn.guard', variants: 3, milestone: true, moment: true, when: "'cavein' guard true (a Guard pet absorbed it)" },
  // --- ore, finds, fossils, rooms, eggs (SPEC §4, §7, §10) -----------------------------------
  { id: 'rareOre', variants: 5, milestone: false, moment: true, when: "'ore:collected' rarity >= Legendary (never name a rarity: the toast does)" },
  { id: 'find', variants: 6, milestone: false, when: "duplicates only: 'find:found' with duplicate true (every find has its own one-off); the card says +coins" },
  { id: 'fossil', variants: 6, milestone: false, moment: true, when: "'fossil:found' new piece that does not complete the set" },
  { id: 'fossilSet', variants: 3, milestone: true, moment: true, when: "'fossil:setComplete'" },
  { id: 'eggFound', variants: 3, milestone: false, moment: true, when: "'egg:found' outside a Buried Room (a Fossil Egg dug out of the rock; the Dino Nest card speaks for its own egg: QA R3-10)" },
  { id: 'hatch', variants: 5, milestone: false, moment: true, when: "'pet:hatched'" },
  { id: 'room.minersCamp', variants: 3, milestone: true, when: "'room:discovered' minersCamp (never explain the note's joke: it is on screen)" },
  { id: 'room.dinoNest', variants: 3, milestone: true, when: "'room:discovered' dinoNest (lines point at the egg; they read right before or after it is picked up)" },
  { id: 'room.rowboat', variants: 3, milestone: true, when: "'room:discovered' rowboat (never say the note's punchline, ‘How?’)" },
  { id: 'room.crystalTemple', variants: 3, milestone: true, when: "'room:discovered' crystalTemple (P2)" },
  { id: 'room.snackCupboard', variants: 3, milestone: true, when: "'room:discovered' snackCupboard (P2)" },
  { id: 'room.alienPod', variants: 3, milestone: true, when: "'room:discovered' alienPod (P2)" },
  // --- global-clock events (SPEC §9) ---------------------------------------------------------
  { id: 'event.goldRush', variants: 3, milestone: false, when: "'event:start' goldRush" },
  { id: 'event.crystalRain', variants: 3, milestone: false, when: "'event:start' crystalRain" },
  { id: 'event.wormMigration', variants: 4, milestone: false, when: "'wendy:end' (past tense: she has just tunnelled past)" },
  // --- depth milestones (SPEC §11.2) ---------------------------------------------------------
  { id: 'record', variants: 5, milestone: false, moment: true, when: "'depth:record', at most once per trip" },
  { id: 'certificate', variants: 4, milestone: true, moment: true, when: "'certificate' (100, 250, 500, 1,000 m)" },
  // --- Gerald and rebirth (SPEC §12) ---------------------------------------------------------
  { id: 'gerald.knock', variants: 6, milestone: false, when: "'gerald:knock' synced false (from 500 m), now and then" },
  { id: 'gerald.near', variants: 5, milestone: false, when: "'gerald:knock' synced true (from 900 m), now and then" },
  { id: 'gerald.reveal', variants: 3, milestone: true, moment: true, when: "'gerald:seen' (variant 0 is the SPEC line; always say it the first time)" },
  { id: 'rebirth', variants: 4, milestone: true, when: "'rebirth:done'" },
  // --- downtime ------------------------------------------------------------------------------
  { id: 'idle', variants: 8, milestone: false, petVariants: [0], noPetVariant: 7, when: '60 s without input while underground (variant 7 is the pet-free twin of the seed line)' },
  // --- Roadmap Phase 3: each lane adds its triggers below its own marker (Edit only) ---------
  // [P3-O triggers]
  // Work Orders (src/orders). The hub lines are picked by src/ui/hub.ts and shown in its strip.
  { id: 'orders.intro', variants: 3, milestone: true, hub: true, when: 'the first hub visit after Work Orders unlock (once ever, hub strip)' },
  { id: 'orders.new', variants: 5, milestone: false, hub: true, when: 'the first hub visit of a session on a day with none of its orders claimed yet (hub strip)' },
  { id: 'orders.allDaily', variants: 4, milestone: false, hub: true, when: 'the last of the day’s three daily orders claimed (hub strip)' },
  { id: 'orders.done', variants: 6, milestone: false, moment: true, when: "'order:done' underground: the first in a session, and every weekly (the toast always shows)" },
  // [P3-P triggers]
  { id: 'temple.chime', variants: 3, milestone: false, moment: true, when: "first 'temple:chime' of a session (src/mechanics/temple.ts; the room card already said ‘low to high’)" },
  { id: 'temple.solved', variants: 3, milestone: true, moment: true, when: "'temple:solved' (the sealed chest opens and a Crystal Egg is given)" },
  { id: 'temple.sealed', variants: 3, milestone: false, moment: true, when: 'a dig on the Crystal Temple’s chest while it is still sealed (at most every 8 s)' },
  { id: 'snack.found', variants: 3, milestone: false, moment: true, when: "'snack:found' (the Snack Cupboard chest; the snacks are for Gerald’s finale)" },
  { id: 'event.motherLode', variants: 3, milestone: false, moment: true, when: "'event:start' motherLode: a Mother Lode race starts (fired by the Inspector without params)" },
  { id: 'lode.won', variants: 3, milestone: true, moment: true, params: ['crew'], when: "'lode:ended' byPlayer true ({crew} = the nemesis)" },
  { id: 'lode.lost', variants: 3, milestone: false, moment: true, params: ['crew'], when: "'lode:ended' byPlayer false: the nemesis took the geode ({crew})" },
  { id: 'merge.first', variants: 3, milestone: true, moment: true, when: "the first 'pet:merged' ever (stats.merges = 1)" },
  // [P3-G triggers]
  { id: 'finale.feed', variants: 3, milestone: true, moment: true, when: "'finale:beat' feed, the first snack Gerald munches in the finale (never waits behind the line gap)" },
  { id: 'finale.roll', variants: 3, milestone: true, moment: true, when: "'finale:beat' roll: Gerald rolls over, belly up, after his last snack" },
  { id: 'finale.roar', variants: 3, milestone: true, moment: true, when: "'finale:beat' roar: the third tickle wakes him for one roar, and ore rains down" },
  { id: 'twist.crystalRich', variants: 3, milestone: true, when: "'rebirth:done' into a crystalRich field (Crystal ore everywhere, stronger combos)" },
  { id: 'twist.goldVeins', variants: 3, milestone: true, when: "'rebirth:done' into a goldVeins field (Golden ore four times as often, worth more)" },
  { id: 'twist.doubleWorms', variants: 3, milestone: true, when: "'rebirth:done' into a doubleWorms field (longer worm boosts, worm castings, Wendy casts more)" },
  { id: 'twist.secondWendy', variants: 3, milestone: true, when: "'rebirth:done' into a secondWendy field (Wendy’s twin, Wanda, passes on Gold Rush and Crystal Rain)" },
  { id: 'twist.fossilBeds', variants: 3, milestone: true, when: "'rebirth:done' into a fossilBeds field (Fossil eggs turn up as you dig)" },
  { id: 'twist.potLuck', variants: 3, milestone: true, when: "'rebirth:done' into a potLuck field (pots pay triple, stray pots deeper down)" },
  // Roadmap Phase 7: Dig Fever (src/fever). Lines never name the control: the UI hint does.
  { id: 'fever.ready', variants: 3, milestone: false, moment: true, when: "the first 'fever:ready' of a session (the meter is full; variant 0 is the seed line)" },
  { id: 'fever.start', variants: 4, milestone: false, moment: true, when: "'fever:start' (the player fired it; no repeats within a session, so the first four Fevers at most)" },
];

/**
 * Hole Grade verdict line keys: `grade.<letter>.<n>` for n in [0, GRADE_VARIANTS).
 * A verdict shows on every surface return and early trips are mostly B or C, so each letter has
 * enough lines for a long session without a repeat (QA R1-15).
 */
export const GRADE_VARIANTS = 10;
