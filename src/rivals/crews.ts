/**
 * The 7 AI crews (SPEC §8). Lane E owns. Always shown with a crew badge so they read as
 * computer crews: never "online", never chat, never usernames. Names: `crew.<key>` in en.ts.
 */
export interface CrewDef {
  key: string;
  /** Badge / helmet colour. */
  color: number;
  /** Two-letter badge text. */
  badge: string;
}

export const CREWS: readonly CrewDef[] = [
  { key: 'molePatrol', color: 0xe8b04a, badge: 'MP' },
  { key: 'drillSergeants', color: 0x6c8cff, badge: 'DS' },
  { key: 'rockBottom', color: 0xb07cff, badge: 'RB' },
  { key: 'pebblePushers', color: 0x55c98a, badge: 'PP' },
  { key: 'gemGrubbers', color: 0xff6fa8, badge: 'GG' },
  { key: 'deepDivers', color: 0x3ec6d6, badge: 'DD' },
  { key: 'graniteGang', color: 0xf07b4f, badge: 'GR' },
];
