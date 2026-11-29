/**
 * 16 original pet species, 8 abilities x 2 (SPEC §7). Lane C owns (values); index order is saved
 * in PetInstance.species: append only, never reorder. Each egg holds 4 species.
 * Names: `pet.<key>` in en.ts. Models: Lane F (src/characters/pets.ts) builds one low-poly
 * model per `shape` (procedural; nothing resembling existing IP).
 */
import type { AbilityId, EggKind } from '../core/ids';

export interface SpeciesDef {
  key: string;
  ability: AbilityId;
  egg: Exclude<EggKind, 'fossil'>;
  /** Base body colour. */
  color: number;
  /** Model archetype hint for Lane F. */
  shape: 'mole' | 'beetle' | 'hound' | 'pig' | 'worm' | 'moth' | 'newt' | 'hedgehog' | 'armadillo' | 'crab' | 'rat' | 'cricket' | 'golem' | 'snail' | 'slug' | 'axolotl';
}

export const SPECIES: readonly SpeciesDef[] = [
  // Dirt Egg
  { key: 'molePup', ability: 'digger', egg: 'dirt', color: 0x8a5a3c, shape: 'mole' },
  { key: 'glowworm', ability: 'glow', egg: 'dirt', color: 0xb8f060, shape: 'worm' },
  { key: 'packRat', ability: 'hauler', egg: 'dirt', color: 0x9a8f86, shape: 'rat' },
  { key: 'cloverSnail', ability: 'lucky', egg: 'dirt', color: 0x6fcf6a, shape: 'snail' },
  // Stone Egg
  { key: 'rockHound', ability: 'sniffer', egg: 'stone', color: 0x8d97a6, shape: 'hound' },
  { key: 'armadillo', ability: 'guard', egg: 'stone', color: 0xc49a6c, shape: 'armadillo' },
  { key: 'magnetNewt', ability: 'magnet', egg: 'stone', color: 0xe0484d, shape: 'newt' },
  { key: 'drillBeetle', ability: 'digger', egg: 'stone', color: 0x3c6fd1, shape: 'beetle' },
  // Crystal Egg
  { key: 'lanternMoth', ability: 'glow', egg: 'crystal', color: 0xffd36e, shape: 'moth' },
  { key: 'gemGolem', ability: 'lucky', egg: 'crystal', color: 0x9b6bff, shape: 'golem' },
  { key: 'trufflePig', ability: 'sniffer', egg: 'crystal', color: 0xf2a2b4, shape: 'pig' },
  { key: 'frostSlug', ability: 'cooler', egg: 'crystal', color: 0x9fe8ff, shape: 'slug' },
  // Void Egg
  { key: 'ironHedgehog', ability: 'magnet', egg: 'void', color: 0x6b7280, shape: 'hedgehog' },
  { key: 'shellCrab', ability: 'guard', egg: 'void', color: 0xff7f50, shape: 'crab' },
  { key: 'camelCricket', ability: 'hauler', egg: 'void', color: 0xd9b26f, shape: 'cricket' },
  { key: 'snowAxolotl', ability: 'cooler', egg: 'void', color: 0xf4f7ff, shape: 'axolotl' },
];
