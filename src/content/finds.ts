/**
 * Weird Finds (SPEC §10.1). Lane F owns. Lane A's placement reads index + depth band only.
 * Strings live in src/ui/i18n/en.content.ts as `find.<key>.name` / `find.<key>.desc`.
 * Inspector line on first find: `insp.find.<key>` (every find has one; generic `insp.find` fallback).
 *
 * Contract: exactly FIND_COUNT (40) entries; index = find id (saved bitset order: append only,
 * never reorder). minDepth/maxDepth in metres; placement picks a cell inside the band in the
 * diggable area. Rubber Duck (index 0) is pinned by FTUE to the spawn column (BALANCE.ftue.duckRow).
 * `icon` is a hint for the code-drawn icon / low-poly model.
 *
 * Bands stay at y >= 0 and never touch Gerald's cavern (rows 1000..1013): Magma bands end by
 * 998 m, Void bands start at 1020 m. Stranger and rarer the deeper you go:
 * Topsoil/Clay = lost household things, Stone/Basalt = odder and older, Crystal/Magma = absurd,
 * the Void = cosmic paperwork. `tier` = layer index of the band (glow colour, card flourish).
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
  // --- SPEC §10.1 seed finds (indices 0..14 are fixed) ---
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

  // --- Lane F finds (indices 15..39) ---
  // Topsoil: lost household things
  { key: 'tvRemote', minDepth: 3, maxDepth: 24, icon: 'remote', tier: 0 },
  { key: 'jigsawPiece', minDepth: 10, maxDepth: 25, icon: 'jigsaw', tier: 0 },
  // Clay: lost household things, muddier
  { key: 'wellyBoot', minDepth: 26, maxDepth: 48, icon: 'boot', tier: 1 },
  { key: 'pocketCalculator', minDepth: 30, maxDepth: 60, icon: 'calculator', tier: 1 },
  { key: 'kite', minDepth: 50, maxDepth: 74, icon: 'kite', tier: 1 },
  // Stone: odder, older
  { key: 'stoneDuck', minDepth: 78, maxDepth: 110, icon: 'stoneduck', tier: 2 },
  { key: 'sundial', minDepth: 90, maxDepth: 140, icon: 'sundial', tier: 2 },
  { key: 'bowlingBall', minDepth: 125, maxDepth: 160, icon: 'bowling', tier: 2 },
  { key: 'cavePainting', minDepth: 140, maxDepth: 174, icon: 'painting', tier: 2 },
  // Basalt: odder, older still
  { key: 'runnerUpTrophy', minDepth: 178, maxDepth: 230, icon: 'trophy', tier: 3 },
  { key: 'libraryBook', minDepth: 200, maxDepth: 260, icon: 'book', tier: 3 },
  { key: 'ancientComplaint', minDepth: 260, maxDepth: 330, icon: 'tablet', tier: 3 },
  { key: 'giantTooth', minDepth: 320, maxDepth: 374, icon: 'tooth', tier: 3 },
  // Crystal Caverns: absurd
  { key: 'tuningFork', minDepth: 378, maxDepth: 460, icon: 'tuningfork', tier: 4 },
  { key: 'penguinBowTie', minDepth: 440, maxDepth: 540, icon: 'bowtie', tier: 4 },
  { key: 'crystalBall', minDepth: 520, maxDepth: 620, icon: 'crystalball', tier: 4 },
  { key: 'discoBall', minDepth: 600, maxDepth: 674, icon: 'disco', tier: 4 },
  // Magma: absurd, and hot
  { key: 'thermometer', minDepth: 678, maxDepth: 760, icon: 'thermometer', tier: 5 },
  { key: 'fireExtinguisher', minDepth: 740, maxDepth: 840, icon: 'extinguisher', tier: 5 },
  { key: 'iceCube', minDepth: 820, maxDepth: 920, icon: 'icecube', tier: 5 },
  { key: 'alarmClock', minDepth: 930, maxDepth: 998, icon: 'alarmclock', tier: 5 },
  // The Void: cosmic paperwork
  { key: 'gravityManual', minDepth: 1020, maxDepth: 1080, icon: 'manual', tier: 6 },
  { key: 'pocketBlackHole', minDepth: 1060, maxDepth: 1140, icon: 'blackhole', tier: 6 },
  { key: 'universeApplication', minDepth: 1120, maxDepth: 1200, icon: 'form', tier: 6 },
  { key: 'headInspectorClipboard', minDepth: 1180, maxDepth: 1260, icon: 'clipboard', tier: 6 },
];
