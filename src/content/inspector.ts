/**
 * Hole Inspector trigger table (SPEC §11). Lane F owns.
 * Each trigger maps to `variants` lines in en.content.ts: `insp.<trigger>.<n>` for n in [0, variants).
 * Every trigger needs 3+ variants (SPEC §11.2), except `find.<key>` one-offs (a find is found once):
 * those are `insp.find.<findKey>` (no index), one per Weird Find in src/content/finds.ts.
 * `milestone` triggers may jump the 20 s rate limit queue.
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
 */
export interface InspectorTrigger {
  id: string;
  variants: number;
  milestone: boolean;
  /** Placeholders the lines use; the caller must pass them in `trigger(id, { params })`. */
  params?: readonly ('crew' | 'depth' | 'name')[];
  /** When to fire it (docs only). */
  when?: string;
}

export const INSPECTOR_TRIGGERS: readonly InspectorTrigger[] = [
  // --- first minutes -------------------------------------------------------------------------
  { id: 'firstDig', variants: 4, milestone: true, when: "first 'block:broken' with cause dig (variant 3 suits a fresh field after rebirth)" },
  { id: 'depth10', variants: 3, milestone: true, when: "first time 'depth:changed' reaches 10 m" },
  { id: 'firstSell', variants: 3, milestone: true, when: "first 'sell' with amount > 0" },
  { id: 'firstPurchase', variants: 3, milestone: false, when: "first 'purchase' of any kind" },
  { id: 'backpackFull', variants: 4, milestone: false, when: "'backpack:full'" },
  { id: 'lift.ride', variants: 6, milestone: false, when: "'lift:rideStart' dir up, ride longer than ~6 s (walkie-talkie chatter, SPEC §5; lines never touch on skipping the ride)" },
  { id: 'welcomeBack', variants: 3, milestone: true, when: "'offline:earnings' with coins > 0 (variant 0 mentions pets)" },
  // --- layers (SPEC §3: "each new layer") ----------------------------------------------------
  { id: 'layer.clay', variants: 3, milestone: true, when: "'layer:entered' Clay" },
  { id: 'layer.stone', variants: 3, milestone: true, when: "'layer:entered' Stone" },
  { id: 'layer.basalt', variants: 3, milestone: true, when: "'layer:entered' Basalt" },
  { id: 'layer.crystal', variants: 3, milestone: true, when: "'layer:entered' Crystal Caverns" },
  { id: 'layer.magma', variants: 3, milestone: true, when: "'layer:entered' Magma" },
  { id: 'layer.void', variants: 3, milestone: true, when: "'layer:entered' Void (row 1000 is also the Gerald cavern; lines work alongside the reveal)" },
  // --- signature mechanics, first appearance (SPEC §3.1) -------------------------------------
  { id: 'mech.worm', variants: 3, milestone: false, when: "first 'worm:boost' (the payoff; the UI hint covers first sight)" },
  { id: 'mech.pot', variants: 3, milestone: false, when: "first 'pot:burst'" },
  { id: 'mech.fault', variants: 3, milestone: false, when: "first 'fault:chain' with more than one cell (the seed line reacts to a finished chain)" },
  { id: 'mech.gas', variants: 3, milestone: false, when: "first 'gas:blast' (lines react to the poof)" },
  { id: 'mech.crystal', variants: 3, milestone: false, when: "first 'combo' with mult >= 2" },
  { id: 'mech.heat', variants: 3, milestone: false, when: "first 'heat:full' (lines point at the frost geodes)" },
  { id: 'mech.void', variants: 4, milestone: false, when: "first 'void:float' or 'mechanic:first' void (variant 3 is about phasing blocks)" },
  { id: 'heat.full', variants: 3, milestone: false, when: "a later 'heat:full' in the session (mech.heat takes the first one)" },
  // --- rivals (SPEC §8) ----------------------------------------------------------------------
  { id: 'overtaken', variants: 6, milestone: false, params: ['crew'], when: "'rival:overtake' byPlayer false" },
  { id: 'overtook', variants: 6, milestone: false, params: ['crew'], when: "'rival:overtake' byPlayer true" },
  // --- hazard (SPEC §6) ----------------------------------------------------------------------
  { id: 'rumbleEscape', variants: 5, milestone: true, when: "'rumble:escaped'" },
  { id: 'caveIn', variants: 4, milestone: true, when: "'cavein' guard false (the lines also fit a Guard save)" },
  { id: 'caveIn.guard', variants: 3, milestone: true, when: "'cavein' guard true (a Guard pet absorbed it)" },
  // --- ore, finds, fossils, rooms, eggs (SPEC §4, §7, §10) -----------------------------------
  { id: 'rareOre', variants: 5, milestone: false, when: "'ore:collected' rarity >= Legendary" },
  { id: 'find', variants: 6, milestone: false, when: "'find:found' when insp.find.<key> is missing or already said (duplicates)" },
  { id: 'fossil', variants: 6, milestone: false, when: "'fossil:found' new piece that does not complete the set" },
  { id: 'fossilSet', variants: 3, milestone: true, when: "'fossil:setComplete'" },
  { id: 'eggFound', variants: 3, milestone: false, when: "'egg:found' (a Fossil Egg dug out of the rock)" },
  { id: 'hatch', variants: 5, milestone: false, when: "'pet:hatched'" },
  { id: 'room.minersCamp', variants: 3, milestone: true, when: "'room:discovered' minersCamp" },
  { id: 'room.dinoNest', variants: 3, milestone: true, when: "'room:discovered' dinoNest" },
  { id: 'room.rowboat', variants: 3, milestone: true, when: "'room:discovered' rowboat" },
  { id: 'room.crystalTemple', variants: 3, milestone: true, when: "'room:discovered' crystalTemple (P2)" },
  { id: 'room.snackCupboard', variants: 3, milestone: true, when: "'room:discovered' snackCupboard (P2)" },
  { id: 'room.alienPod', variants: 3, milestone: true, when: "'room:discovered' alienPod (P2)" },
  // --- global-clock events (SPEC §9) ---------------------------------------------------------
  { id: 'event.goldRush', variants: 3, milestone: false, when: "'event:start' goldRush" },
  { id: 'event.crystalRain', variants: 3, milestone: false, when: "'event:start' crystalRain" },
  { id: 'event.wormMigration', variants: 4, milestone: false, when: "'wendy:end' (past tense: she has just tunnelled past)" },
  // --- depth milestones (SPEC §11.2) ---------------------------------------------------------
  { id: 'record', variants: 5, milestone: false, when: "'depth:record', at most once per trip" },
  { id: 'certificate', variants: 4, milestone: true, when: "'certificate' (100, 250, 500, 1,000 m)" },
  // --- Gerald and rebirth (SPEC §12) ---------------------------------------------------------
  { id: 'gerald.knock', variants: 6, milestone: false, when: "'gerald:knock' synced false (from 500 m), now and then" },
  { id: 'gerald.near', variants: 5, milestone: false, when: "'gerald:knock' synced true (from 900 m), now and then" },
  { id: 'gerald.reveal', variants: 3, milestone: true, when: "'gerald:seen' (variant 0 is the SPEC line; always say it the first time)" },
  { id: 'rebirth', variants: 4, milestone: true, when: "'rebirth:done'" },
  // --- downtime ------------------------------------------------------------------------------
  { id: 'idle', variants: 7, milestone: false, when: '60 s without input while underground' },
];

/** Hole Grade verdict line keys: `grade.<letter>.<n>`. */
export const GRADE_VARIANTS = 4;
