/**
 * Weird Finds (SPEC §10.1). Lane F owns. Lane A's placement reads index + depth band only.
 * Strings live in src/ui/i18n/en.content.ts as `find.<key>.name` / `find.<key>.desc`.
 * Inspector line on first find: `insp.find.<key>` (optional; generic `insp.find` fallback).
 *
 * Contract: exactly FIND_COUNT (40) entries; index = find id (saved bitset order: append only,
 * never reorder). minDepth/maxDepth in metres; placement picks a cell inside the band in the
 * diggable area. Rubber Duck (index 0) is pinned by FTUE to the spawn column (BALANCE.ftue.duckRow).
 * `icon` is a hint for the code-drawn icon / low-poly model.
 */
export interface FindDef {
  key: string;
  minDepth: number;
  maxDepth: number;
  icon: string;
  /** Rarity tier of the find for glow colour (0..6). Stranger = deeper = rarer. */
  tier: number;
}

export const FINDS: readonly FindDef[] = [
  { key: 'rubberDuck', minDepth: 0, maxDepth: 8, icon: 'duck', tier: 0 },
  { key: 'carKeys', minDepth: 9, maxDepth: 24, icon: 'keys', tier: 0 },
  { key: 'halfSandwich', minDepth: 12, maxDepth: 24, icon: 'sandwich', tier: 0 },
  { key: 'singleSock', minDepth: 20, maxDepth: 34, icon: 'sock', tier: 0 },
  { key: 'oldPhone', minDepth: 38, maxDepth: 44, icon: 'phone', tier: 1 },
  { key: 'gardenGnome', minDepth: 45, maxDepth: 70, icon: 'gnome', tier: 1 },
  { key: 'messageBottle', minDepth: 50, maxDepth: 74, icon: 'bottle', tier: 1 },
  { key: 'treasureMap', minDepth: 55, maxDepth: 74, icon: 'map', tier: 1 },
  { key: 'timeCapsule', minDepth: 80, maxDepth: 120, icon: 'capsule', tier: 2 },
  { key: 'dinoToothbrush', minDepth: 110, maxDepth: 170, icon: 'toothbrush', tier: 2 },
  { key: 'tinyDoor', minDepth: 180, maxDepth: 280, icon: 'door', tier: 3 },
  { key: 'ladder', minDepth: 300, maxDepth: 370, icon: 'ladder', tier: 3 },
  { key: 'snowGlobe', minDepth: 400, maxDepth: 660, icon: 'globe', tier: 4 },
  { key: 'lavaLamp', minDepth: 690, maxDepth: 990, icon: 'lavalamp', tier: 5 },
  { key: 'bottomSign', minDepth: 1020, maxDepth: 1200, icon: 'sign', tier: 6 },
  // 25 more, written by Lane F (§10.1 voice). Keys/bands are placeholders until then.
  { key: 'find16', minDepth: 5, maxDepth: 24, icon: 'generic', tier: 0 },
  { key: 'find17', minDepth: 26, maxDepth: 74, icon: 'generic', tier: 1 },
  { key: 'find18', minDepth: 26, maxDepth: 74, icon: 'generic', tier: 1 },
  { key: 'find19', minDepth: 26, maxDepth: 74, icon: 'generic', tier: 1 },
  { key: 'find20', minDepth: 76, maxDepth: 174, icon: 'generic', tier: 2 },
  { key: 'find21', minDepth: 76, maxDepth: 174, icon: 'generic', tier: 2 },
  { key: 'find22', minDepth: 76, maxDepth: 174, icon: 'generic', tier: 2 },
  { key: 'find23', minDepth: 76, maxDepth: 174, icon: 'generic', tier: 2 },
  { key: 'find24', minDepth: 176, maxDepth: 374, icon: 'generic', tier: 3 },
  { key: 'find25', minDepth: 176, maxDepth: 374, icon: 'generic', tier: 3 },
  { key: 'find26', minDepth: 176, maxDepth: 374, icon: 'generic', tier: 3 },
  { key: 'find27', minDepth: 176, maxDepth: 374, icon: 'generic', tier: 3 },
  { key: 'find28', minDepth: 376, maxDepth: 674, icon: 'generic', tier: 4 },
  { key: 'find29', minDepth: 376, maxDepth: 674, icon: 'generic', tier: 4 },
  { key: 'find30', minDepth: 376, maxDepth: 674, icon: 'generic', tier: 4 },
  { key: 'find31', minDepth: 376, maxDepth: 674, icon: 'generic', tier: 4 },
  { key: 'find32', minDepth: 676, maxDepth: 998, icon: 'generic', tier: 5 },
  { key: 'find33', minDepth: 676, maxDepth: 998, icon: 'generic', tier: 5 },
  { key: 'find34', minDepth: 676, maxDepth: 998, icon: 'generic', tier: 5 },
  { key: 'find35', minDepth: 676, maxDepth: 998, icon: 'generic', tier: 5 },
  { key: 'find36', minDepth: 1020, maxDepth: 1300, icon: 'generic', tier: 6 },
  { key: 'find37', minDepth: 1020, maxDepth: 1300, icon: 'generic', tier: 6 },
  { key: 'find38', minDepth: 1020, maxDepth: 1300, icon: 'generic', tier: 6 },
  { key: 'find39', minDepth: 1020, maxDepth: 1300, icon: 'generic', tier: 6 },
  { key: 'find40', minDepth: 1020, maxDepth: 1300, icon: 'generic', tier: 6 },
];
