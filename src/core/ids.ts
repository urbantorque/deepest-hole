/**
 * Shared identifiers used across every lane. Lead-owned. Plain const objects (no TS enums)
 * so the code runs unchanged under Vite, Vitest and the sim runner.
 */

export const LAYER = { Topsoil: 0, Clay: 1, Stone: 2, Basalt: 3, Crystal: 4, Magma: 5, Void: 6 } as const;
export type LayerId = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const LAYER_COUNT = 7;
export const LAYER_KEYS = ['topsoil', 'clay', 'stone', 'basalt', 'crystal', 'magma', 'void'] as const;

export const RARITY = { Common: 0, Uncommon: 1, Rare: 2, Epic: 3, Legendary: 4, Mythic: 5, Secret: 6 } as const;
export type RarityId = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const RARITY_COUNT = 7;
export const RARITY_KEYS = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic', 'secret'] as const;
/** SPEC §14 rarity colours (Secret animates through a rainbow at render time). */
export const RARITY_COLORS = [0xb8bcc4, 0x5fd35f, 0x4a9dff, 0xb45cff, 0xff9a2e, 0xff4fb8, 0xffffff] as const;

/** Ore mutations (SPEC §4). Max one per ore. Gold Rush x2 is a separate flag. */
export const MUTATION = { None: 0, Golden: 1, Rainbow: 2, Crystal: 3 } as const;
export type MutationId = 0 | 1 | 2 | 3;

/**
 * What a solid block contains besides plain rock/ore (generated deterministically).
 * Air cells report special None and solid=false.
 */
export const SPECIAL = {
  None: 0,
  Worm: 1, // Topsoil §3.1
  Pot: 2, // Clay §3.1
  Fault: 3, // Stone §3.1 (block lies on a fault line; faultId set)
  Gas: 4, // Basalt §3.1
  Crystal: 5, // Crystal Caverns §3.1 (crystalColor set)
  Frost: 6, // Magma frost geode §3.1
  Phase: 7, // Void phasing block §3.1
  FossilEgg: 8, // §7
  Find: 9, // §10.1 (findId set)
  FossilPiece: 10, // §10.2 (fossilSet/fossilPiece set)
  Chest: 11, // §10.3 room loot chest (roomId set)
  RoomWall: 12, // §10.3 room shell (roomId set)
  Bedrock: 13, // unbreakable (outside the diggable area it is never asked; used for safety)
  MotherLode: 14, // Roadmap Phase 3: the Mother Lode geode (SPEC §9 P2), a dynamic wall cell (lane P)
  Chime: 15, // Roadmap Phase 3: a Crystal Temple chime (SPEC §10.3 P2), rung by dig hits (lane P)
} as const;
export type SpecialId = (typeof SPECIAL)[keyof typeof SPECIAL];

/**
 * Who/what broke a block. Drives which listeners react (see ARCHITECTURE.md §Events).
 * 'fever' (Roadmap Phase 7): the cells beside a block dug during Dig Fever (the 3-wide tunnel).
 */
export type BreakCause = 'dig' | 'chain' | 'blast' | 'pet' | 'wendy' | 'debug' | 'fever';

export type UpgradeKind = 'backpack' | 'liftSpeed' | 'lamp' | 'luck' | 'supports' | 'cooling' | 'nightShift' | 'petSlots';
export const UPGRADE_KINDS: readonly UpgradeKind[] = ['backpack', 'liftSpeed', 'lamp', 'luck', 'supports', 'cooling', 'nightShift', 'petSlots'];

export type EggKind = 'dirt' | 'stone' | 'crystal' | 'void' | 'fossil';
export const EGG_KINDS: readonly EggKind[] = ['dirt', 'stone', 'crystal', 'void', 'fossil'];

/** Pet abilities (SPEC §7). Two species each. */
export type AbilityId = 'digger' | 'sniffer' | 'glow' | 'magnet' | 'guard' | 'hauler' | 'lucky' | 'cooler';
export const ABILITIES: readonly AbilityId[] = ['digger', 'sniffer', 'glow', 'magnet', 'guard', 'hauler', 'lucky', 'cooler'];
/** Pet rarity 0..4 = Common..Legendary (pets have no Mythic/Secret). */
export type PetRarity = 0 | 1 | 2 | 3 | 4;

/** 'motherLode' (Roadmap Phase 3, SPEC §9 P2): lane P decides how it joins the EVENT_KINDS rotation. */
export type EventKind = 'goldRush' | 'crystalRain' | 'wormMigration' | 'motherLode';
export const EVENT_KINDS: readonly EventKind[] = ['goldRush', 'crystalRain', 'wormMigration'];

/**
 * Roadmap Phase 3: a Field's twist (lane G, src/content/twists.ts). Field #1 is always 'none';
 * from Field #2 on, the player picks one of two offered twists before waking Gerald.
 */
export type TwistId = 'none' | 'crystalRich' | 'doubleWorms' | 'secondWendy' | 'goldVeins' | 'fossilBeds' | 'potLuck';
export const TWIST_IDS: readonly TwistId[] = ['none', 'crystalRich', 'doubleWorms', 'secondWendy', 'goldVeins', 'fossilBeds', 'potLuck'];

/** Signature mechanics, for first-appearance hints/inspector lines. */
export type MechanicId = 'worm' | 'pot' | 'fault' | 'gas' | 'crystal' | 'heat' | 'void';
export const MECHANIC_OF_LAYER: readonly MechanicId[] = ['worm', 'pot', 'fault', 'gas', 'crystal', 'heat', 'void'];

/** Rewarded placements (SPEC §16: only these four). */
export type RewardedPlacement = 'oreBoost' | 'skipRide' | 'keepBackpack' | 'offlineDouble';

/** Panels. "Full" panels stop gameplay (SPEC §16 lifecycle). */
export type PanelId = 'hub' | 'caveIn' | 'hatch' | 'rebirth' | 'museumCard' | 'certificate' | 'findCard';

/** Hole grade letters, worst..best (SPEC §11.2). */
export const GRADES = ['D', 'C', 'B', 'A', 'S'] as const;
export type Grade = (typeof GRADES)[number];

/**
 * The SDK-only gameplay hold (GameplayApi.sdkHold) the ride overlay takes while its rewarded Skip
 * is on screen (QA R2-05). Roadmap Phase 8: Ride Catch reads it too, and opens only once it is let
 * go, so the rewarded button and the catch are never on screen together.
 */
export const SDK_HOLD_RIDE = 'ride';
