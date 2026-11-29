/**
 * Hole Inspector trigger table (SPEC §11). Lane F owns.
 * Each trigger maps to `variants` lines in en.content.ts: `insp.<trigger>.<n>` for n in [0, variants).
 * Every trigger needs 3+ variants (SPEC §11.2), except `find.<key>` one-offs (a find is found once).
 * `milestone` triggers may jump the 20 s rate limit queue.
 */
export interface InspectorTrigger {
  id: string;
  variants: number;
  milestone: boolean;
}

export const INSPECTOR_TRIGGERS: readonly InspectorTrigger[] = [
  { id: 'firstDig', variants: 3, milestone: true },
  { id: 'depth10', variants: 3, milestone: true },
  { id: 'firstSell', variants: 3, milestone: true },
  { id: 'layer.clay', variants: 3, milestone: true },
  { id: 'layer.stone', variants: 3, milestone: true },
  { id: 'layer.basalt', variants: 3, milestone: true },
  { id: 'layer.crystal', variants: 3, milestone: true },
  { id: 'layer.magma', variants: 3, milestone: true },
  { id: 'layer.void', variants: 3, milestone: true },
  { id: 'mech.worm', variants: 3, milestone: false },
  { id: 'mech.pot', variants: 3, milestone: false },
  { id: 'mech.fault', variants: 3, milestone: false },
  { id: 'mech.gas', variants: 3, milestone: false },
  { id: 'mech.crystal', variants: 3, milestone: false },
  { id: 'mech.heat', variants: 3, milestone: false },
  { id: 'mech.void', variants: 3, milestone: false },
  { id: 'overtaken', variants: 3, milestone: false },
  { id: 'overtook', variants: 3, milestone: false },
  { id: 'rumbleEscape', variants: 3, milestone: true },
  { id: 'caveIn', variants: 3, milestone: true },
  { id: 'rareOre', variants: 3, milestone: false },
  { id: 'find', variants: 4, milestone: false },
  { id: 'room.minersCamp', variants: 3, milestone: true },
  { id: 'room.dinoNest', variants: 3, milestone: true },
  { id: 'room.rowboat', variants: 3, milestone: true },
  { id: 'event.goldRush', variants: 3, milestone: false },
  { id: 'event.crystalRain', variants: 3, milestone: false },
  { id: 'event.wormMigration', variants: 3, milestone: false },
  { id: 'gerald.knock', variants: 3, milestone: false },
  { id: 'gerald.near', variants: 3, milestone: false },
  { id: 'gerald.reveal', variants: 3, milestone: true },
  { id: 'rebirth', variants: 3, milestone: true },
  { id: 'idle', variants: 3, milestone: false },
  { id: 'certificate', variants: 3, milestone: true },
  { id: 'fossil', variants: 3, milestone: false },
  { id: 'fossilSet', variants: 3, milestone: true },
  { id: 'hatch', variants: 3, milestone: false },
  { id: 'record', variants: 3, milestone: false },
];

/** Hole Grade verdict line keys: `grade.<letter>.<n>`. */
export const GRADE_VARIANTS = 4;
