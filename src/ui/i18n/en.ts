/**
 * English string table (SPEC §15). Lane D owns the UI strings here; Lane F owns written content
 * in en.content.ts, which is merged in below (the lead inlines it into this file in Phase 2).
 * Never hard-code a player-facing string anywhere else.
 */
import { enContent } from './en.content';

export const en: Record<string, string> = {
  // --- layers ---
  'layer.topsoil': 'Topsoil',
  'layer.clay': 'Clay',
  'layer.stone': 'Stone',
  'layer.basalt': 'Basalt',
  'layer.crystal': 'Crystal Caverns',
  'layer.magma': 'Magma',
  'layer.void': 'The Void',
  // --- rarities ---
  'rarity.common': 'Common',
  'rarity.uncommon': 'Uncommon',
  'rarity.rare': 'Rare',
  'rarity.epic': 'Epic',
  'rarity.legendary': 'Legendary',
  'rarity.mythic': 'Mythic',
  'rarity.secret': 'Secret',
  // --- tools ---
  'tool.shovel': 'Shovel',
  'tool.pickaxe': 'Pickaxe',
  'tool.ironDrill': 'Iron Drill',
  'tool.steelDrill': 'Steel Drill',
  'tool.diamondDrill': 'Diamond Drill',
  'tool.plasmaDrill': 'Plasma Drill',
  'tool.laser': 'Laser',
  'tool.voidLaser': 'Void Laser',
  // --- upgrades ---
  'upgrade.backpack': 'Backpack',
  'upgrade.liftSpeed': 'Lift Speed',
  'upgrade.lamp': 'Lamp',
  'upgrade.luck': 'Luck',
  'upgrade.supports': 'Supports',
  'upgrade.cooling': 'Cooling Suit',
  'upgrade.nightShift': 'Night Shift',
  'upgrade.petSlots': 'Pet Slots',
  // --- eggs ---
  'egg.dirt': 'Dirt Egg',
  'egg.stone': 'Stone Egg',
  'egg.crystal': 'Crystal Egg',
  'egg.void': 'Void Egg',
  'egg.fossil': 'Fossil Egg',
  // --- pets ---
  'pet.molePup': 'Mole Pup',
  'pet.drillBeetle': 'Drill Beetle',
  'pet.rockHound': 'Rock Hound',
  'pet.trufflePig': 'Truffle Pig',
  'pet.glowworm': 'Glowworm',
  'pet.lanternMoth': 'Lantern Moth',
  'pet.magnetNewt': 'Magnet Newt',
  'pet.ironHedgehog': 'Iron Hedgehog',
  'pet.armadillo': 'Armadillo',
  'pet.shellCrab': 'Shell Crab',
  'pet.packRat': 'Pack Rat',
  'pet.camelCricket': 'Camel Cricket',
  'pet.gemGolem': 'Gem Golem',
  'pet.cloverSnail': 'Clover Snail',
  'pet.frostSlug': 'Frost Slug',
  'pet.snowAxolotl': 'Snow Axolotl',
  'ability.digger': 'Digger',
  'ability.sniffer': 'Sniffer',
  'ability.glow': 'Glow',
  'ability.magnet': 'Magnet',
  'ability.guard': 'Guard',
  'ability.hauler': 'Hauler',
  'ability.lucky': 'Lucky',
  'ability.cooler': 'Cooler',
  // --- crews ---
  'crew.molePatrol': 'Mole Patrol',
  'crew.drillSergeants': 'Drill Sergeants',
  'crew.rockBottom': 'Rock Bottom',
  'crew.pebblePushers': 'Pebble Pushers',
  'crew.gemGrubbers': 'Gem Grubbers',
  'crew.deepDivers': 'Deep Divers',
  'crew.graniteGang': 'Granite Gang',
  'board.you': 'You',
  // --- events ---
  'event.goldRush': 'Gold Rush',
  'event.crystalRain': 'Crystal Rain',
  'event.wormMigration': 'Wendy',
  'event.chip.next': '{name} arrives in {time}',
  'event.chip.live': '{name} · {time}',
  // --- ads (SPEC §16) ---
  'ads.noAd': 'No ad available right now, try again later',
  'ads.hiddenNotice': 'Video rewards are resting. Coin options below.',

  ...enContent,
};
