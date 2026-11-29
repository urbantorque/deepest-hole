/**
 * Every gameplay tunable in SPEC.md lives here (SPEC §0.2 Phase 0 step 3).
 *
 * Ownership: structure = lead. Numeric VALUES may be tuned by Lane C (`npm run sim`).
 * Other lanes read only; request new keys in CONTRACT_CHANGES.md.
 * Rule of thumb: if a designer might want to tweak it, it belongs here, not in a module.
 */

export const BALANCE = {
  /** Fixed simulation step (SPEC §18). */
  sim: { stepHz: 60, maxStepsPerFrame: 5 },

  world: {
    /** One global seed: every player digs the same world (SPEC §3). Field N uses fieldSeed(N). */
    seed: 0x0de9e57,
    /** Base chance a normal block holds ore (SPEC §4: ~8%). */
    oreChance: 0.08,
    /** Wall columns: 2x hardness and more ore (SPEC §2). */
    wallHpMult: 2,
    wallOreMult: 1.75,
    /** Outer edge columns of the whole field are unbreakable bedrock-like rock (visual only). */
  },

  /** SPEC §3 table. startDepth in metres (= row index of the first row of the layer). */
  layers: [
    { id: 'topsoil', startDepth: 0, hp: 1, valueMult: 1 },
    { id: 'clay', startDepth: 25, hp: 3, valueMult: 3 },
    { id: 'stone', startDepth: 75, hp: 8, valueMult: 10 },
    { id: 'basalt', startDepth: 175, hp: 20, valueMult: 30 },
    { id: 'crystal', startDepth: 375, hp: 50, valueMult: 100 },
    { id: 'magma', startDepth: 675, hp: 120, valueMult: 300 },
    { id: 'void', startDepth: 1000, hp: 300, valueMult: 1000 },
  ],
  /** Void HP grows +10% per 50 m below its start (SPEC §3). */
  voidHpGrowthPer50m: 0.1,

  /** SPEC §4. Index = rarity id (Common..Secret). */
  rarity: {
    baseValue: [1, 5, 20, 100, 500, 3000, 25000],
    /**
     * Relative roll weights per layer (rows = layer index, cols = rarity).
     * Weights shift toward rarer tiers with depth. Secret only below secretMinDepth.
     */
    weightsByLayer: [
      [80, 17, 3, 0, 0, 0, 0],
      [70, 22, 7, 1, 0, 0, 0],
      [60, 25, 11, 3.5, 0.5, 0, 0],
      [50, 27, 15, 6, 1.6, 0.4, 0],
      [42, 27, 18, 8.5, 3, 1.2, 0.3],
      [36, 26, 20, 11, 4.5, 2, 0.5],
      [30, 25, 21, 13, 6.5, 3.5, 1],
    ],
    secretMinDepth: 375,
    /** Luck: each 1.0 of luck multiplies non-Common weights by (1 + luck). */
  },

  /** SPEC §4 mutations: max one per ore. Gold Rush x2 stacks with one mutation. */
  mutations: {
    golden: { chance: 0.01, mult: 2 },
    rainbow: { chance: 0.001, mult: 10 },
    crystal: { chance: 0.2, mult: 3 }, // only during Crystal Rain
    goldRushMult: 2,
  },

  dig: {
    /** Break time = blockHP / digPower, floored (SPEC §2). */
    minBreakS: 0.08,
    /** Partial damage is kept for this long after releasing (SPEC §2). */
    partialKeepS: 2,
  },

  movement: {
    walkCellsPerS: 6,
    fallCellsPerS: 14,
    surfaceWalkCellsPerS: 5,
  },

  /** SPEC §4 tools. power per tier; each tier has 5 levels at +15% power each. */
  tools: {
    tiers: [
      { id: 'shovel', power: 1, cost: 0 },
      { id: 'pickaxe', power: 3, cost: 15 },
      { id: 'ironDrill', power: 8, cost: 450 },
      { id: 'steelDrill', power: 20, cost: 9_000 },
      { id: 'diamondDrill', power: 50, cost: 160_000 },
      { id: 'plasmaDrill', power: 130, cost: 2_800_000 },
      { id: 'laser', power: 350, cost: 45_000_000 },
      { id: 'voidLaser', power: 900, cost: 700_000_000 },
    ],
    levelsPerTier: 5,
    levelPowerBonus: 0.15,
    /** Level-up cost within a tier = levelBaseFrac * nextTierCost(or tier cost*6) * growth^level. */
    levelBaseFrac: 0.12,
    costGrowth: 1.55,
  },

  /** SPEC §4 upgrades. cost(level) = base * growth^level. value(level) per kind below. */
  upgrades: {
    backpack: { base: 12, growth: 1.55, max: 40, start: 10, earlyStep: 5, earlyLevels: 8, lateStepFrac: 0.18 },
    liftSpeed: { base: 25, growth: 1.55, max: 25, start: 5, step: 1.5 },
    lamp: { base: 40, growth: 1.75, max: 7, start: 3, step: 1, cap: 10 },
    luck: { base: 150, growth: 1.6, max: 30, step: 0.06 },
    supports: { base: 120, growth: 1.6, max: 15, step: 0.06, cap: 0.9 },
    cooling: { base: 2_000_000, growth: 1.6, max: 15, step: 0.06, cap: 0.85, unlockDepth: 600 },
    nightShift: { base: 5_000, growth: 12, max: 2, capsHours: [2, 4, 8] },
    petSlots: { base: 2_500, growth: 8, max: 2, start: 3, cap: 5 },
  },

  /** SPEC §5. */
  lift: { baseSpeed: 5, maxRideS: 25, skipRideMinS: 6, autoWalkCellsPerS: 5 },

  /** SPEC §3.1 signature mechanics. */
  mechanics: {
    worm: { chance: 0.03, digSpeedBonus: 0.5, durationS: 5 },
    pot: { chance: 0.02, oreEquivalent: 10 },
    fault: { linesPer100Cells: 0.9, minLen: 4, maxLen: 8, rippleMs: 50 },
    gas: { chance: 0.02, fuseS: 1, radius: 1 },
    crystal: { chance: 0.06, colours: 4, comboWindowS: 4, maxMult: 5, lampBonus: 2, nearRadius: 1 },
    heat: { gainPerDigS: 0.07, drainPerS: 0.25, surfaceDrainPerS: 1, slowMult: 0.5, coolBelow: 0.35 },
    frost: { everyM: 15 },
    void: {
      fallMult: 0.3,
      floatIntervalS: 0.5,
      driftRadius: 3,
      driftIntervalS: 0.6,
      phaseChance: 0.06,
      phaseOnS: 1,
      phaseCycleS: 3,
    },
  },

  /** SPEC §6. */
  rumble: {
    minDepth: 30,
    minFill: 0.5,
    baseChancePerBreak: 0.0035,
    layerChanceMult: [0, 1, 1.2, 1.4, 1.6, 1.8, 2],
    firstSessionGraceS: 300,
    minIntervalS: 240,
    warnS: 3,
    payFrac: 0.3,
  },

  /** SPEC §7. */
  pets: {
    eggs: {
      dirt: { price: 90, unlockDepth: 0 },
      stone: { price: 6_000, unlockDepth: 75 },
      crystal: { price: 2_500_000, unlockDepth: 375 },
      void: { price: 900_000_000, unlockDepth: 1000 },
      fossil: { price: 0, unlockDepth: 0 },
    },
    /** Common 60 / Uncommon 25 / Rare 10 / Epic 4 / Legendary 1. Fossil eggs: no Commons. */
    rarityWeights: [60, 25, 10, 4, 1],
    fossilRarityWeights: [0, 62, 25, 10, 3],
    /** Rarity scales ability strength (index = pet rarity 0..4). */
    rarityStrength: [1, 1.5, 2.2, 3.2, 5],
    fossilEggEveryM: 60,
    slots: { start: 3, max: 5 },
    hatchSkipAfterS: 1,
    abilities: {
      digger: { intervalS: 6 },
      sniffer: { radius: 15 },
      glow: { lampBonus: 0.6 },
      magnet: { radius: 2, maxPullPerBreak: 1, cooldownS: 2 },
      guard: { cooldownS: 600 },
      hauler: { capacityBonusFrac: 0.12 },
      lucky: { luckBonus: 0.08 },
      cooler: { heatReduction: 0.12 },
    },
  },

  /** SPEC §7 offline. coins per second per equipped pet = rateBase * rarityStrength * layerValueMult. */
  offline: { rateBase: 0.05, minAwayS: 60, returnCardAutoCollectS: 15 },

  /** SPEC §8. */
  rivals: {
    count: 7,
    skillMin: 0.6,
    skillMax: 1.15,
    nemesisLeadMin: 0.05,
    nemesisLeadMax: 0.15,
    nemesisLagS: 8,
    noiseM: 3,
    overtakeBonusCoinsFrac: 0.15,
    overtakeBonusMin: 5,
    liftEveryS: [20, 60],
  },

  /** SPEC §9. */
  events: {
    slotMs: 300_000,
    activeMs: 90_000,
    wendyDepthOffset: [5, 15],
    wendyDurationS: 8,
    wendyTunnelRows: 2,
    crystalRainShare: 0.2,
  },

  /** SPEC §10. */
  discoveries: {
    duplicateFindCoinsOre: 15, // duplicates pay this many ore-equivalents of the layer
    fossilSetValueBonus: 0.05,
    roomDepths: { minersCamp: 40, dinoNest: 120, rowboat: 250 },
    roomChestCoinsOre: { minersCamp: 40, dinoNest: 0, rowboat: 0 },
    rowboatEpicOre: 4,
  },

  /** SPEC §11. */
  inspector: { minGapS: 20, bubbleS: 3, idleS: 60, certificateDepths: [100, 250, 500, 1000] },

  /** SPEC §12. */
  gerald: { cavernTopRow: 1000, cavernRows: 14, knockFromM: 500, syncFromM: 900, snoreEveryS: 4.5 },
  rebirth: { valueBonusPerRebirth: 0.5, cinematicS: 6 },

  /** SPEC §13 FTUE guarantees (spawn column = lane centre). */
  ftue: {
    commonOreRow: 2,
    wormRow: 4,
    duckRow: 6,
    spawnColumnOreRows: [2, 5, 7, 8, 9, 11, 13, 16, 19, 22],
    denseRows: 10,
    denseOreChance: 0.3,
    topsoilOreChance: 0.12,
  },

  /** SPEC §16 rewarded/midgame rules. */
  ads: {
    oreBoostS: 300,
    oreBoostCooldownS: 600,
    oreBoostCoinMinutes: 5,
    skipRideCooldownS: 180,
    keepBackpackCooldownS: 300,
    hideAfterErrorS: 600,
    midgameMinSessionS: 180,
  },

  /** SPEC §17. */
  save: { key: 'dh_save_v1', backupKey: 'dh_save_v1_backup', autosaveS: 15, targetBytes: 50_000, maxBytes: 200_000 },

  /** SPEC §2 / §18 camera and performance. */
  camera: { fov: 35, tiltDeg: 8, visibleCols: 22, lookAheadRows: 1.5, smoothing: 6, surfaceZoomOut: 1.15 },
  perf: {
    chunkRows: 16,
    chunkScreensAround: 2,
    maxChunkRebuildsPerFrame: 1,
    maxParticles: 200,
    maxPopups: 24,
    dprMax: 1.5,
    dprDropFrameMs: 20,
    dprDropAfterS: 2,
    hudHz: 10,
  },

  /** SPEC §8 small coin bonus when you overtake a crew. */
  economy: { numberFormatUnits: ['', 'K', 'M', 'B', 'T'] },
};

export type Balance = typeof BALANCE;
