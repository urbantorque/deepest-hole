/**
 * Lane A render: layer palettes (SPEC §3 table, §14 art direction) and colour helpers.
 * Colours are authored as sRGB hex and converted once to linear (three's working space) for
 * vertex colours. Pure module: no scene objects, safe to import from tests.
 */
import { Color } from 'three';
import { LAYER_COUNT, RARITY_COLORS, SPECIAL } from '../core/ids';

export interface LayerPalette {
  /** Rock colour range: per-block variation lerps A -> B. */
  rockA: number;
  rockB: number;
  /** Wall columns (2x HP, more ore) read slightly different. */
  wall: number;
  /** Back wall behind dug cells (darker). */
  back: number;
  /** Decoration (veins, cracks, specks, strata). */
  decal: number;
  /** 0 = matte decoration, 1 = fully glowing (resists lamp darkness). */
  decalGlow: number;
  /** Share of blocks that carry a decoration. */
  decalChance: number;
  /** Clear colour while the camera is in this layer. */
  bg: number;
  /** Light level outside the lamp radius (0..1). */
  minLight: number;
  /** Ambient light colour. */
  ambient: number;
}

/** SPEC §3: Topsoil warm browns, Clay terracotta, Stone cool greys, Basalt slate + teal veins,
 * Crystal violet + cyan glow, Magma black rock + orange cracks, Void near-black + starfield. */
export const LAYER_PALETTES: readonly LayerPalette[] = [
  { rockA: 0x8f5c33, rockB: 0xa36d3e, wall: 0x7a4b2a, back: 0x3b2414, decal: 0x5e3a1e, decalGlow: 0, decalChance: 0.16, bg: 0x140c07, minLight: 0.34, ambient: 0xfff1de },
  { rockA: 0xc2653a, rockB: 0xd67c4b, wall: 0xa9532f, back: 0x4a2215, decal: 0xe39a6c, decalGlow: 0, decalChance: 0.2, bg: 0x160906, minLight: 0.25, ambient: 0xffe8da },
  { rockA: 0x868e99, rockB: 0x9ea7b2, wall: 0x737b86, back: 0x2b2f35, decal: 0x5b616b, decalGlow: 0, decalChance: 0.14, bg: 0x0b0c0f, minLight: 0.19, ambient: 0xeef3ff },
  { rockA: 0x3c4450, rockB: 0x4a5461, wall: 0x323943, back: 0x15181c, decal: 0x2fd6c0, decalGlow: 0.55, decalChance: 0.2, bg: 0x06080a, minLight: 0.15, ambient: 0xe2f4f2 },
  { rockA: 0x553a86, rockB: 0x6b4aa2, wall: 0x47306f, back: 0x1c1130, decal: 0x7ff6ff, decalGlow: 0.85, decalChance: 0.16, bg: 0x0a0614, minLight: 0.17, ambient: 0xeee2ff },
  { rockA: 0x2a2220, rockB: 0x372b26, wall: 0x221a18, back: 0x130a07, decal: 0xff7a1a, decalGlow: 1, decalChance: 0.3, bg: 0x120503, minLight: 0.15, ambient: 0xffe0cc },
  { rockA: 0x15131d, rockB: 0x1d1a29, wall: 0x110f18, back: 0x07060c, decal: 0xcfd8ff, decalGlow: 0.7, decalChance: 0.07, bg: 0x020207, minLight: 0.11, ambient: 0xdcdcff },
];

/** Resonance crystal colours (SPEC §3.1: 4 colours). */
export const CRYSTAL_COLORS = [0x4ff0ff, 0xff5fd2, 0xffe14f, 0x7dff5a] as const;

export const GRASS_TOP = 0x62c43c;
export const GRASS_DARK = 0x46a12c;
export const PLANK = 0x9a6a3c;
export const PLANK_DARK = 0x5a3b22;
export const PLANK_BACK = 0x4a3020;
export const FAULT_GLOW = 0xffd23a;
export const FAULT_HALO = 0xff8a1e;
export const GAS_TINT = 0x6f9a3a;
export const GAS_PORE = 0x9cff5a;
export const FROST_TINT = 0xa8e6ff;
export const PHASE_TINT = 0x6a5cff;
export const BEDROCK = 0x1c1a1f;
export const VOID_SPECKS = [0xffffff, 0xbfd0ff, 0xe2c8ff] as const;

// ---- Roadmap Phase 3 (lane V): the Void art pass and the new cell looks ----
/**
 * Crystal Temple chime notes, low to high (CellInfo.crystalColor = note 0..3): violet, blue, cyan,
 * pale ice. Hue climbs and lightness rises with the note, so the scale reads without colour too
 * (each chime also shows note + 1 pips and a taller crystal for a higher note).
 */
export const CHIME_COLORS = [0x8a5cff, 0x4f8dff, 0x3fe0ff, 0xd2fff6] as const;
/** The Mother Lode geode: a dark rind around Mythic-pink crystals (RARITY_COLORS[Mythic]). */
export const LODE_RIND = 0x3b2340;
export const LODE_GLOW = RARITY_COLORS[5];
/** Roadmap Phase 7: Dig Fever sparks (the HUD accent yellow) and its pale burst. */
export const FEVER_GLOW = 0xffc531;
export const FEVER_PALE = 0xfff1a6;
/** Faint nebula behind the Void starfield: indigo, deep teal, and a magenta for the densest wisps. */
export const SKY_NEBULA = [0x2a1f66, 0x0f4a5c, 0x4e2160] as const;
/** Floating Void debris: rock bits a shade lighter than Void rock so they read against it. */
export const VOID_DEBRIS_ROCK = 0x5a5478;
/** Phase block rim (solid: bright edge; phased: faint outline and shimmer). */
export const PHASE_RIM = 0x9fe6ff;

const tmp = new Color();

/** sRGB hex -> linear rgb into out[o..o+2]. */
export function hexToLinear(hex: number, out: Float32Array | number[], o = 0): void {
  tmp.setHex(hex);
  out[o] = tmp.r;
  out[o + 1] = tmp.g;
  out[o + 2] = tmp.b;
}

function linTable(hexes: readonly number[]): Float32Array {
  const a = new Float32Array(hexes.length * 3);
  for (let i = 0; i < hexes.length; i++) hexToLinear(hexes[i], a, i * 3);
  return a;
}

/** Linear tables, index = layer * 3. */
export const LIN_ROCK_A = linTable(LAYER_PALETTES.map((p) => p.rockA));
export const LIN_ROCK_B = linTable(LAYER_PALETTES.map((p) => p.rockB));
export const LIN_WALL = linTable(LAYER_PALETTES.map((p) => p.wall));
export const LIN_BACK = linTable(LAYER_PALETTES.map((p) => p.back));
export const LIN_DECAL = linTable(LAYER_PALETTES.map((p) => p.decal));
export const LIN_BG = linTable(LAYER_PALETTES.map((p) => p.bg));
export const LIN_AMBIENT = linTable(LAYER_PALETTES.map((p) => p.ambient));
export const LIN_CRYSTAL = linTable(CRYSTAL_COLORS);
export const LIN_RARITY = linTable(RARITY_COLORS);
export const LIN_VOID_SPECKS = linTable(VOID_SPECKS);
export const LIN_CHIME = linTable(CHIME_COLORS);

function lin1(hex: number): Float32Array {
  const a = new Float32Array(3);
  hexToLinear(hex, a, 0);
  return a;
}
export const LIN_GRASS = lin1(GRASS_TOP);
export const LIN_GRASS_DARK = lin1(GRASS_DARK);
export const LIN_PLANK = lin1(PLANK);
export const LIN_PLANK_DARK = lin1(PLANK_DARK);
export const LIN_PLANK_BACK = lin1(PLANK_BACK);
export const LIN_FAULT = lin1(FAULT_GLOW);
export const LIN_FAULT_HALO = lin1(FAULT_HALO);
export const LIN_GAS = lin1(GAS_TINT);
export const LIN_GAS_PORE = lin1(GAS_PORE);
export const LIN_FROST = lin1(FROST_TINT);
export const LIN_PHASE = lin1(PHASE_TINT);
export const LIN_BEDROCK = lin1(BEDROCK);
export const LIN_LODE_RIND = lin1(LODE_RIND);
export const LIN_LODE_GLOW = lin1(LODE_GLOW);

function mixInto(out: Float32Array | number[], o: number, src: Float32Array, si: number, t: number): void {
  out[o] += (src[si] - out[o]) * t;
  out[o + 1] += (src[si + 1] - out[o + 1]) * t;
  out[o + 2] += (src[si + 2] - out[o + 2]) * t;
}

/**
 * Base colour of a solid block (linear rgb into out[o..o+2]).
 * @param tint 0..1 world per-block variation (CellInfo.tint)
 * @param jitter 0..1 extra hash variation (luminance)
 */
export function blockColor(
  layer: number,
  wall: boolean,
  edge: boolean,
  special: number,
  crystalColor: number,
  tint: number,
  jitter: number,
  out: Float32Array | number[],
  o: number,
): void {
  const l = (layer < 0 ? 0 : layer >= LAYER_COUNT ? LAYER_COUNT - 1 : layer) * 3;
  if (special === SPECIAL.RoomWall) {
    out[o] = LIN_PLANK[0];
    out[o + 1] = LIN_PLANK[1];
    out[o + 2] = LIN_PLANK[2];
    const k = 0.86 + 0.24 * jitter;
    out[o] *= k;
    out[o + 1] *= k;
    out[o + 2] *= k;
    return;
  }
  if (special === SPECIAL.Bedrock) {
    out[o] = LIN_BEDROCK[0];
    out[o + 1] = LIN_BEDROCK[1];
    out[o + 2] = LIN_BEDROCK[2];
    return;
  }
  // Mix of world tint and our own jitter so even a flat generator shows variation.
  const t = tint * 0.7 + jitter * 0.3;
  out[o] = LIN_ROCK_A[l] + (LIN_ROCK_B[l] - LIN_ROCK_A[l]) * t;
  out[o + 1] = LIN_ROCK_A[l + 1] + (LIN_ROCK_B[l + 1] - LIN_ROCK_A[l + 1]) * t;
  out[o + 2] = LIN_ROCK_A[l + 2] + (LIN_ROCK_B[l + 2] - LIN_ROCK_A[l + 2]) * t;
  if (wall) mixInto(out, o, LIN_WALL, l, 0.65);
  switch (special) {
    case SPECIAL.Gas:
      mixInto(out, o, LIN_GAS, 0, 0.38);
      break;
    case SPECIAL.Frost:
      mixInto(out, o, LIN_FROST, 0, 0.5);
      break;
    case SPECIAL.Crystal:
      if (crystalColor >= 0 && crystalColor < 4) mixInto(out, o, LIN_CRYSTAL, crystalColor * 3, 0.22);
      break;
    case SPECIAL.Phase:
      mixInto(out, o, LIN_PHASE, 0, 0.3);
      break;
    case SPECIAL.MotherLode:
      // A dark geode rind with a pink cast: the block itself already reads as "not rock".
      mixInto(out, o, LIN_LODE_RIND, 0, 0.7);
      mixInto(out, o, LIN_LODE_GLOW, 0, 0.12);
      break;
    case SPECIAL.Chime:
      if (crystalColor >= 0 && crystalColor < 4) mixInto(out, o, LIN_CHIME, crystalColor * 3, 0.32);
      break;
    case SPECIAL.Fault:
      out[o] *= 0.9;
      out[o + 1] *= 0.9;
      out[o + 2] *= 0.9;
      break;
    default:
      break;
  }
  const lum = (edge ? 0.74 : 1) * (0.93 + 0.14 * jitter);
  out[o] *= lum;
  out[o + 1] *= lum;
  out[o + 2] *= lum;
}

const tmpLin = new Float32Array(3);
const tmpColor = new Color();

/** sRGB hex of a block's colour (debris particles). */
export function blockColorHex(layer: number, wall: boolean, special: number, crystalColor: number): number {
  blockColor(layer, wall, false, special, crystalColor, 0.5, 0.5, tmpLin, 0);
  // Debris reads a touch brighter than the face so it pops against the hole.
  tmpColor.setRGB(Math.min(1, tmpLin[0] * 1.25), Math.min(1, tmpLin[1] * 1.25), Math.min(1, tmpLin[2] * 1.25));
  return tmpColor.getHex();
}
