/**
 * Fossil sets (SPEC §10.2). Lane F owns. 4 sets x 5 pieces, one set per layer.
 * Strings: `fossil.<key>.name`, `fossil.<key>.desc` (one-liner), `fossil.<key>.piece.<pieceKey>` in en.content.ts.
 * Lane A places pieces inside the set's layer band (deterministic, diggable area).
 * The Dino Nest room (Stone) contains piece 0 of set 0 instead of it being placed in rock.
 */
import { LAYER, type LayerId } from '../core/ids';

export interface FossilSetDef {
  key: string;
  layer: LayerId;
  pieces: readonly string[];
}

export const FOSSIL_SETS: readonly FossilSetDef[] = [
  { key: 'moleasaurusRex', layer: LAYER.Stone, pieces: ['skull', 'jaw', 'ribs', 'tail', 'claw'] },
  { key: 'greatEarthEel', layer: LAYER.Basalt, pieces: ['skull', 'spine', 'fin', 'ribs', 'tail'] },
  { key: 'crystalPenguin', layer: LAYER.Crystal, pieces: ['beak', 'skull', 'flipper', 'ribs', 'feet'] },
  { key: 'lavaLizardKing', layer: LAYER.Magma, pieces: ['crown', 'skull', 'spine', 'claw', 'tail'] },
];
