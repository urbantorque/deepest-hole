/**
 * Buried Rooms (SPEC §10.3). Lane F wrote the content; Lane A's generator embeds the templates.
 * Roadmap Phase 3 (lane P) turned the three P2 rooms on and added the Crystal Temple's puzzle cells.
 * Index = roomId (matches ROOM_IDS in core/state.ts). Strings: `room.<key>.name`, `room.<key>.note`.
 *
 * Template legend (rows top->bottom, exactly `w` chars each, h rows):
 *   '#' room shell: solid, breakable (layer HP), special RoomWall. Breaking any shell cell
 *       discovers the room ('room:discovered').
 *   '.' air (the room interior; lit up on discovery)
 *   'C' loot chest: solid, special Chest, HP 1. Breaking it pays the room's loot ('room:chest').
 *   'E' fossil egg block, 'F' fossil piece block (set/piece from `fossil`).
 *   'H' temple chime (Roadmap Phase 3): solid, special Chime, never breaks. A dig hit rings it; its
 *       note (0..3, low to high) is in crystalColor, dealt per field (src/world/placement.ts) so the
 *       rising order is never simply left to right or right to left.
 *   'S' sealed chest (Roadmap Phase 3): special Chest that refuses every break until the room's
 *       chimes are rung low to high (state.templeSolved); solving opens it (src/mechanics/temple.ts).
 * Decorations (hut, lantern, rowboat, scrawled note) are rendered by Lane F from `props`, at
 * template-relative cell positions, behind the cut plane; they never affect cells.
 * Rooms are centred in the 9-column diggable area: x0 = DIG_MIN_X + (9 - w) / 2. The 7-wide rooms
 * have template column 3 on the spawn column (x = SPAWN_X = 25) a player falls down while holding
 * Space; the 9-wide Crystal Temple fills the whole diggable width and has it in column 4.
 * Loot (QA R1-03, R2-02): the miner takes all of a room's loot as soon as they stand in any open
 * cell of the room (src/world/roomLoot.ts), whichever column they came in by, so loot can sit
 * anywhere inside the footprint. It stays in the spawn column (right under the hole a hold-Space
 * player digs) so it reads as found where it lies. The temple's sealed chest is the exception: it is
 * a puzzle reward, set into the wall, and nothing unbreakable ever sits on a column a player digs
 * straight down (x 23..27): its chimes are in the wall columns, so the temple never blocks a shaft.
 * `p1` rooms shipped in P1; the P2 rooms are placed because `enabled` (Roadmap Phase 3).
 * Every room has a 'note' prop (SPEC §10.3: each room has a scrawled note); its text is
 * `room.<key>.note`. Props sit inside the footprint, never on a shell ('#') cell.
 */
import type { LayerId } from '../core/ids';
import { LAYER } from '../core/ids';

export interface RoomDef {
  key: string;
  /** Top row depth (m) of the footprint. */
  depth: number;
  layer: LayerId;
  w: number;
  h: number;
  template: readonly string[];
  props: readonly { kind: string; cx: number; cy: number }[];
  loot: { coinsOre: number; epicOre: number; fossilEgg: boolean };
  fossil?: { set: number; piece: number };
  p1: boolean;
  enabled: boolean;
}

export const ROOM_DEFS: readonly RoomDef[] = [
  {
    key: 'minersCamp',
    depth: 40,
    layer: LAYER.Clay,
    w: 7,
    h: 5,
    template: ['#######', '#.....#', '#.....#', '#..C..#', '#######'],
    props: [
      { kind: 'hut', cx: 2, cy: 2 },
      { kind: 'lantern', cx: 4, cy: 1 },
      { kind: 'note', cx: 5, cy: 3 },
    ],
    loot: { coinsOre: 40, epicOre: 0, fossilEgg: false },
    p1: true,
    enabled: true,
  },
  {
    key: 'dinoNest',
    depth: 120,
    layer: LAYER.Stone,
    w: 7,
    h: 5,
    template: ['#######', '#..F..#', '#.....#', '#..E..#', '#######'],
    props: [
      { kind: 'nest', cx: 3, cy: 3 },
      { kind: 'bones', cx: 5, cy: 2 },
      { kind: 'note', cx: 1, cy: 3 },
    ],
    loot: { coinsOre: 0, epicOre: 0, fossilEgg: true },
    fossil: { set: 0, piece: 0 },
    p1: true,
    enabled: true,
  },
  {
    key: 'rowboat',
    depth: 250,
    layer: LAYER.Basalt,
    w: 7,
    h: 5,
    template: ['#######', '#.....#', '#.....#', '#..C..#', '#######'],
    props: [
      { kind: 'rowboat', cx: 3, cy: 3 },
      { kind: 'note', cx: 5, cy: 3 },
    ],
    loot: { coinsOre: 0, epicOre: 4, fossilEgg: false },
    p1: true,
    enabled: true,
  },
  {
    // A wide hall across both walls. The four chimes sit where nobody digs straight down: in the
    // side walls at floor level (struck sideways) and in the floor under the two wall columns
    // (struck from above). The sealed chest is set into the right wall above its chime.
    key: 'crystalTemple',
    // ~450 m (SPEC §10.3). With the sim modelling the ~25 s chime solve (tools/sim.ts), 455 keeps
    // every checked profile inside its windows on the standard seed and fails the fewest of 12 seeds
    // (8 of 84 runs; 435 m: 14, 445 m: 9, 465 m: 10). The sim is chaotic: small moves swing it.
    depth: 455,
    layer: LAYER.Crystal,
    w: 9,
    h: 5,
    template: ['#########', '#.......#', '#.......S', 'H.......H', '#H#####H#'],
    props: [
      { kind: 'pillars', cx: 4, cy: 2 },
      { kind: 'note', cx: 2, cy: 2 },
    ],
    loot: { coinsOre: 60, epicOre: 2, fossilEgg: false },
    p1: false,
    enabled: true,
  },
  {
    key: 'snackCupboard',
    depth: 850,
    layer: LAYER.Magma,
    w: 7,
    h: 5,
    template: ['#######', '#.....#', '#.....#', '#..C..#', '#######'],
    props: [
      { kind: 'coinPile', cx: 3, cy: 3 },
      { kind: 'note', cx: 5, cy: 3 },
    ],
    loot: { coinsOre: 200, epicOre: 0, fossilEgg: false },
    p1: false,
    enabled: true,
  },
  {
    // The pod's last passenger: a Fossil Egg resting on its hatch, over the chest.
    key: 'alienPod',
    depth: 1080,
    layer: LAYER.Void,
    w: 7,
    h: 5,
    template: ['#######', '#.....#', '#..E..#', '#..C..#', '#######'],
    props: [
      { kind: 'pod', cx: 3, cy: 2 },
      { kind: 'note', cx: 5, cy: 3 },
    ],
    loot: { coinsOre: 100, epicOre: 3, fossilEgg: true },
    p1: false,
    enabled: true,
  },
];

/** Roadmap Phase 3: the room whose chimes are the temple puzzle (its key; the roomId is its index). */
export const TEMPLE_KEY = 'crystalTemple';
/** Roadmap Phase 3: the room whose chest also holds Gerald's snacks. */
export const SNACK_KEY = 'snackCupboard';
