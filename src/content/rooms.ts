/**
 * Buried Rooms (SPEC §10.3). Lane F owns the content; Lane A's generator embeds the templates.
 * Index = roomId (matches ROOM_IDS in core/state.ts). Strings: `room.<key>.name`, `room.<key>.note`.
 *
 * Template legend (rows top->bottom, exactly `w` chars each, h rows):
 *   '#' room shell: solid, breakable (layer HP), special RoomWall. Breaking any shell cell
 *       discovers the room ('room:discovered').
 *   '.' air (the room interior; lit up on discovery)
 *   'C' loot chest: solid, special Chest, HP 1. Breaking it pays the room's loot ('room:chest').
 *   'E' fossil egg block, 'F' fossil piece block (set/piece from `fossil`).
 * Decorations (hut, lantern, rowboat, scrawled note) are rendered by Lane F from `props`, at
 * template-relative cell positions, behind the cut plane; they never affect cells.
 * Rooms are centred in the 9-column diggable area: x0 = DIG_MIN_X + 1, so template column 3 is the
 * spawn column (x = SPAWN_X = 25) a player falls down while holding Space.
 * Loot (QA R1-03, R2-02): the miner takes all of a room's loot as soon as they stand in any open
 * cell of the room (src/world/roomLoot.ts), whichever column they came in by, so loot can sit
 * anywhere inside the footprint. It stays in column 3 (right under the hole a hold-Space player
 * digs) so it reads as found where it lies.
 * `p1` rooms ship in P1; the rest are P2 (not placed unless `enabled`).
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
    key: 'crystalTemple',
    depth: 450,
    layer: LAYER.Crystal,
    w: 7,
    h: 5,
    template: ['#######', '#.....#', '#.....#', '#..C..#', '#######'],
    props: [
      { kind: 'pillars', cx: 3, cy: 2 },
      { kind: 'note', cx: 1, cy: 3 },
    ],
    loot: { coinsOre: 60, epicOre: 2, fossilEgg: false },
    p1: false,
    enabled: false,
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
    enabled: false,
  },
  {
    key: 'alienPod',
    depth: 1080,
    layer: LAYER.Void,
    w: 7,
    h: 5,
    template: ['#######', '#.....#', '#.....#', '#..C..#', '#######'],
    props: [
      { kind: 'pod', cx: 3, cy: 2 },
      { kind: 'note', cx: 5, cy: 3 },
    ],
    loot: { coinsOre: 100, epicOre: 3, fossilEgg: true },
    p1: false,
    enabled: false,
  },
];
