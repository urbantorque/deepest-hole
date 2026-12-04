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
    wallOreMult: 2.3,
    /** P2 wall seams (SPEC §8): one ore row per band through every wall (Lane A). */
    seams: { startRow: 30, everyM: 40, jitterRows: 20 },
    /**
     * Spawn-column vein (QA R1-01): below the FTUE rows, x = SPAWN_X holds one guaranteed ore per
     * window of `everyByLayer[layer]` rows (0 = none), on top of the normal roll, so a player who
     * holds Space keeps filling the backpack. Index = layer (Topsoil rows are the FTUE list).
     * Side band (QA R2-01): the other columns of the player's lane within `bandCols` of SPAWN_X
     * (never a wall or rival lane) each hold one guaranteed ore per window of
     * `sideEveryByLayer[layer]` rows, with their own hashed row per column, so a player who steps
     * one or two columns over still fills the backpack and a sideways tunnel is never a solid line.
     * The band starts at `sideFromRow` (5 rows into Clay): above it the spawn column alone paces
     * the first sells, and the greedy player's first egg stays with the Miner's Camp chest (SPEC §4,
     * §13; earlier band ore made it swing 3:18-13:10 across sim seeds).
     * Crystal's spawn-column window is 3 (was 4) for the pure hold-Space player's gap (QA R2-17).
     */
    spawnVein: { everyByLayer: [3, 2, 3, 4, 3, 3, 6], bandCols: 2, sideFromRow: 30, sideEveryByLayer: [0, 4, 3, 4, 3, 2, 4] },
  },

  /** SPEC §3 table. startDepth in metres (= row index of the first row of the layer). */
  layers: [
    // minTool (Roadmap Phase 2): the tool tier (index into tools.tiers) this rock needs; below it,
    // breaking a block takes dig.underToolHpMult times longer (economy.gateMult). 0 = no gate.
    // Roadmap Phase 7: hp from Stone down about x1.5 (was 8 / 20 / 50 / 120 / 300), so Dig Fever's
    // burst does not pull every milestone early (DECISIONS.md, Roadmap Phase 7). Roadmap Phase 8: Stone
    // to Magma retuned by the sim with the shorter surface visits (12.4 / 31.2 / 79.9 / 177).
    { id: 'topsoil', startDepth: 0, hp: 1, valueMult: 1, minTool: 0 },
    { id: 'clay', startDepth: 25, hp: 3, valueMult: 3, minTool: 0 },
    { id: 'stone', startDepth: 75, hp: 12.4, valueMult: 10, minTool: 0 },
    { id: 'basalt', startDepth: 175, hp: 31.2, valueMult: 30, minTool: 3 },
    { id: 'crystal', startDepth: 375, hp: 79.9, valueMult: 100, minTool: 0 },
    { id: 'magma', startDepth: 675, hp: 177, valueMult: 300, minTool: 5 },
    { id: 'void', startDepth: 1000, hp: 442, valueMult: 1000, minTool: 6 },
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
      [55, 27, 13, 4, 0.7, 0.05, 0],
      [46, 28, 17, 7, 1.7, 0.28, 0.02],
      [40, 27, 20, 9.5, 3, 0.45, 0.05],
      [34, 26, 21, 12.5, 5, 1.3, 0.2],
    ],
    secretMinDepth: 375,
    /**
     * Lane U (QA R3-31): the lowest rarity that raises an "… ore!" toast, by the ore's layer.
     * That tier toasts at most once per 2.5 s; rarer ones always toast. Epic+ is ~19% of Void ore,
     * so deep down the bar rises: Legendary+ in Magma, Mythic+ in the Void. (The Inspector's
     * rare-ore line keeps its own rule, Legendary+, SPEC §11.2.)
     */
    toastMinByLayer: [3, 3, 3, 3, 3, 4, 5],
    /**
     * Luck (economy.luck(), 0..economy.luckCap) is the chance that a collected ore is bumped one
     * tier on collection; generation stays world-stable (ARCHITECTURE §12). Deep tails are thin so
     * one jackpot cannot skip a whole tool tier (tools/sim.ts pacing).
     */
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
    /** 'block:hit' cadence while holding dig on one block (crack stages + dig-hit sfx). */
    hitIntervalS: 0.15,
    /** Roadmap Phase 2 tool gate: a block of a layer whose minTool is above your tool tier takes this many times longer. */
    underToolHpMult: 1.4,
  },

  movement: {
    walkCellsPerS: 6,
    fallCellsPerS: 14,
    surfaceWalkCellsPerS: 5,
    /** Gas-blast shove slide speed. */
    shoveCellsPerS: 10,
  },

  /** SPEC §4 tools. power per tier; each tier has 5 levels at +15% power each. */
  tools: {
    tiers: [
      { id: 'shovel', power: 1, cost: 0 },
      { id: 'pickaxe', power: 3, cost: 6 },
      { id: 'ironDrill', power: 8, cost: 5_080 },
      { id: 'steelDrill', power: 20, cost: 43_700 },
      { id: 'diamondDrill', power: 50, cost: 782_000 },
      { id: 'plasmaDrill', power: 130, cost: 2_460_000 },
      { id: 'laser', power: 350, cost: 224_000_000 },
      { id: 'voidLaser', power: 900, cost: 404_000_000 },
    ],
    // Roadmap Phase 8: retuned by the sim with the shorter surface visits. The Laser is about an
    // hour of Void earnings (Phase 4 aimed at ~15 min): at 120M or less the greedy player buys it
    // before 1000 m and meets Gerald before SPEC §4's 3 h (DECISIONS.md, Roadmap Phase 8).
    levelsPerTier: 5,
    /** Additive: level L gives power x (1 + levelPowerBonus x L). */
    levelPowerBonus: 0.15,
    /** The starter Shovel has no levels: the first tool purchase is always the Pickaxe (SPEC §13). */
    starterLevels: 0,
    /** Level-up cost within a tier = levelBaseFrac * nextTierCost(or tier cost * lastTierNextCostMult) * growth^level. */
    levelBaseFrac: 0.0477,
    lastTierNextCostMult: 6,
    costGrowth: 1.55,
  },

  /** SPEC §4 upgrades. cost(level) = base * growth^level. value(level) per kind below. */
  upgrades: {
    backpack: { base: 150, growth: 3.2, max: 30, start: 10, earlyStep: 5, earlyLevels: 1, lateStepFrac: 0.0755 },
    liftSpeed: { base: 85, growth: 2.3, max: 25, start: 5, step: 1 },
    lamp: { base: 40, growth: 1.63, max: 7, start: 3, step: 1, cap: 10 },
    /** Luck = chance (0..1) that a collected ore is bumped one rarity tier (DECISIONS: Lane C). */
    luck: { base: 150, growth: 1.2, max: 40, step: 0.0075 },
    supports: { base: 66.6, growth: 1.41, max: 40, step: 0.015, cap: 0.6 },
    cooling: { base: 54_400, growth: 1.6, max: 15, step: 0.06, cap: 0.85, unlockDepth: 600 },
    nightShift: { base: 5_000, growth: 12, max: 2, capsHours: [2, 4, 8] },
    petSlots: { base: 2_500, growth: 8, max: 2, start: 3, cap: 5 },
  },

  /** SPEC §5. */
  // Roadmap Phase 2: rides up are capped at 10 s (was 25; SPEC §5 deviation, DECISIONS "Roadmap Phase 2");
  // rides down go downSpeedMult times faster, capped at maxRideDownS.
  // Roadmap Phase 8: the rewarded Skip is offered for the first skipOfferS of a ride up (then, or on a
  // decline or a catch press, the Ride Catch opens for the rest of the ride; never both at once).
  lift: { baseSpeed: 5, maxRideS: 10, maxRideDownS: 5, downSpeedMult: 2, skipRideMinS: 6, autoWalkCellsPerS: 5, skipOfferS: 3 },

  /** SPEC §3.1 signature mechanics. */
  mechanics: {
    worm: { chance: 0.03, digSpeedBonus: 0.5, durationS: 5 },
    pot: { chance: 0.02, oreEquivalent: 10 },
    fault: { linesPer100Cells: 0.9, minLen: 4, maxLen: 8, rippleMs: 50 },
    gas: { chance: 0.02, fuseS: 1, radius: 1, shoveRange: 2 },
    crystal: { chance: 0.06, colours: 4, comboWindowS: 4, maxMult: 5, lampBonus: 2, nearRadius: 1 },
    heat: { gainPerDigS: 0.0236, drainPerS: 0.25, surfaceDrainPerS: 1, slowMult: 0.5, coolBelow: 0.35, frostDrainRange: 2 },
    frost: { everyM: 15 },
    /** First-seen scan (rows of the lamp window per step) and proximity re-check period. */
    scan: { firstRowsPerStep: 3, proximityS: 0.1 },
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
    baseChancePerBreak: 0.0183,
    layerChanceMult: [0, 1, 1.2, 1.4, 1.6, 1.8, 2],
    firstSessionGraceS: 300,
    minIntervalS: 240,
    warnS: 3,
    payFrac: 0.3,
  },

  /** SPEC §7. */
  pets: {
    eggs: {
      dirt: { price: 339, unlockDepth: 0 },
      stone: { price: 3_380, unlockDepth: 75 },
      crystal: { price: 132_000, unlockDepth: 375 },
      void: { price: 1_660_000, unlockDepth: 1000 },
      fossil: { price: 0, unlockDepth: 0 },
    },
    /** Common 60 / Uncommon 25 / Rare 10 / Epic 4 / Legendary 1. Fossil eggs: no Commons. */
    rarityWeights: [60, 25, 10, 4, 1],
    fossilRarityWeights: [0, 62, 25, 10, 3],
    /** Rarity scales ability strength (index = pet rarity 0..4). */
    rarityStrength: [1, 1.5, 2.2, 3.2, 5],
    /** P2 merge stars: each star adds this fraction of ability strength. */
    starBonus: 0.5,
    /** Egg price = price x eggPriceGrowth^(pets + unhatched eggs you own from that egg). */
    eggPriceGrowth: 1.42,
    fossilEggEveryM: 60,
    slots: { start: 3, max: 5 },
    hatchSkipAfterS: 1,
    abilities: {
      /**
       * Per Digger pet: one adjacent block every max(intervalS / (0.5 + 0.5 x strength),
       * blockHp / (digPower x powerFrac x strength)) seconds.
       */
      digger: { intervalS: 8, powerFrac: 0.043 },
      /** Radius grows radiusPerStrength per strength above 1; target refreshed every refreshS. */
      sniffer: { radius: 15, radiusPerStrength: 2, refreshS: 0.5 },
      /** + lampBonus x strength blocks of lamp radius. */
      glow: { lampBonus: 0.6 },
      /** Per Magnet pet: pulls one ore within `radius` of a break, then waits cooldownS / (0.5 + 0.5 x strength). */
      magnet: { radius: 2, maxPullPerBreak: 1, cooldownS: 65.8 },
      guard: { cooldownS: 600 },
      /** + capacityBonusFrac x strength of base backpack capacity; sack wiggle at most every sackEveryS. */
      hauler: { capacityBonusFrac: 0.12, sackEveryS: 1.5 },
      /** + luckBonus x strength to the rarity-bump chance. */
      lucky: { luckBonus: 0.03 },
      /** Heat gain x (1 - min(maxReduction, heatReduction x strength)); frosty breath every breathEveryS while hot. */
      cooler: { heatReduction: 0.12, maxReduction: 0.8, breathEveryS: 4 },
    },
  },

  /**
   * SPEC §7 offline. Coins per second per equipped pet =
   * rateBase x rarityStrength x (expected value of one ore in the layer of your deepest point) x permanentMult.
   */
  offline: { rateBase: 0.02, minAwayS: 60, returnCardAutoCollectS: 15 },

  /** SPEC §8. */
  rivals: {
    count: 7,
    skillMin: 0.6,
    skillMax: 1.15,
    nemesisLeadMin: 0.05,
    nemesisLeadMax: 0.15,
    nemesisLagS: 8,
    overtakeBonusCoinsFrac: 0.15,
    overtakeBonusMin: 5,
    liftEveryS: [20, 60],
    /** Expected player depth (m) vs active play seconds, from the SPEC §4 pacing targets (Lane E). */
    expectedCurve: {
      t: [0, 45, 120, 300, 660, 1260, 2100, 3300, 4800, 7200, 10800, 14400, 21600, 36000],
      d: [0, 6, 14, 32, 75, 120, 175, 270, 375, 560, 800, 1000, 1150, 1350],
    },
    noiseRate: 0.6,
    offlineRate: 0.5,
    /**
     * Offline cap relative to YOUR hole (QA R1-24): while you are away a crew advances at most
     * as far as you would have dug in that time (expected curve x its skill), and never past
     * your depth x (1 + offlineMaxLeadFrac) + offlineMaxLeadM. Crews already deeper keep their depth.
     */
    offlineMaxLeadFrac: 0.25,
    offlineMaxLeadM: 12,
    /**
     * Offline target per crew (QA R2-13, Lane E): (your depth x (1 + offlineLeadFrac) + offlineLeadM)
     * x its skill, +/- offlineNoiseM seeded metres, still under the cap above. A crew that would end
     * between you and your nemesis stops just behind you, and at most offlineMaxPassers crews pass
     * you while you are away, so the nemesis stays the first crew just ahead.
     */
    offlineLeadFrac: 0.1,
    offlineLeadM: 4,
    offlineNoiseM: 3,
    offlineMaxPassers: 3,
    nemesisMinLeadM: 1.5,
    nemesisMaxLeadM: 4,
    nemesisLeadPeriodS: 150,
    overtakeCrewCooldownS: 45,
    overtakeGapS: 4,
    /**
     * QA R2-14 (Lane E): passing the same crew again within this many game seconds pays only
     * overtakeBonusMin, so a close race stays a small bonus next to ore income.
     */
    overtakeBonusCrewCooldownS: 300,
    startTauS: [30, 200],
    /**
     * Pace anchor (QA R2-14, Lane E): the crews' curve clock runs at max(real time, the curve time
     * where the expected curve reaches your hole), eased with this time constant (s) so it never jumps.
     */
    paceAnchorLagS: 30,
  },

  /** SPEC §9. */
  events: {
    slotMs: 300_000,
    activeMs: 90_000,
    wendyDepthOffset: [5, 15],
    wendyDurationS: 8,
    wendyTunnelRows: 2,
    crystalRainShare: 0.2,
    wendyCastingStep: 2,
    /** Wendy never tunnels above this row: the FTUE spawn column (rows 0..24) stays intact. */
    wendyMinRow: 25,
    /** Camera pans to Wendy only if her row is within this many rows below an underground player. */
    wendyPanMaxRows: 20,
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
  inspector: {
    minGapS: 20,
    bubbleS: 3,
    idleS: 60,
    certificateDepths: [100, 250, 500, 1000],
    queueCap: 6,
    milestoneTtlS: 30,
    normalTtlS: 10,
    knockLineEveryS: 75,
    nearLineEveryS: 60,
    recordLineMinPrevM: 10,
    /** Hole Grade score -> letter boundaries (score < t[0] = D, ... >= t[3] = S). */
    gradeThresholds: [0.3, 0.6, 0.95, 1.35],
    gradeWeights: { ore: 0.5, depth: 0.3, find: 0.2 },
    gradeCaps: { ore: 2.5, depth: 1.5, finds: 2 },
    /** Expected metres gained per full trip, by layer (normalises the depth part of the grade). */
    depthPerTrip: [8, 10, 10, 12, 12, 14, 14],
    /**
     * Lane U (QA R3-11): seconds the Hole Grade stamp stays before the hub opens (the verdict is
     * ~10 words), and the fade-out at its end, which finishes before the hub slides in.
     */
    gradeStampS: 3.4,
    gradeStampFadeS: 0.4,
    /**
     * Roadmap Phase 8: a trip that is neither the first nor a record (the best grade score so far)
     * gets a short stamp in the corner instead: shortStampS on screen, and the hub opens after
     * shortHoldS (the auto-sell's coin shower lands first).
     */
    shortStampS: 2.8,
    shortHoldS: 0.7,
  },

  /** SPEC §12. */
  gerald: {
    cavernTopRow: 1000,
    cavernRows: 14,
    knockFromM: 500,
    syncFromM: 900,
    snoreEveryS: 4.5,
    knockEveryS: 3.4,
    knockPairGapS: 0.32,
    syncMinS: 0.42,
    syncHoldS: 1.2,
    revealHoldS: 3.5,
    revealZoom: 1.3,
  },
  rebirth: { valueBonusPerRebirth: 0.5, cinematicS: 6 },

  /**
   * SPEC §13 FTUE guarantees (spawn column = lane centre). Roadmap Phase 8: the fifth spawn-column
   * ore is at 18 m (was 17): with the sale on arrival, the player who steps one column over at 2 m
   * sold before SPEC §4's 0:45 (DECISIONS.md, Roadmap Phase 8).
   */
  ftue: {
    commonOreRow: 2,
    wormRow: 4,
    duckRow: 6,
    spawnColumnOreRows: [2, 5, 9, 13, 18, 19, 21, 22, 23, 24],
    denseRows: 10,
    denseOreChance: 0.0823,
    topsoilOreChance: 0.08,
  },

  /** SPEC §16 rewarded/midgame rules. */
  ads: {
    oreBoostS: 300,
    oreBoostMult: 2,
    oreBoostCooldownS: 600,
    oreBoostCoinMinutes: 5,
    /** Floor for the coin alternative so it is never trivially cheap. */
    oreBoostCoinMin: 25,
    skipRideCooldownS: 180,
    keepBackpackCooldownS: 300,
    hideAfterErrorS: 600,
    midgameMinSessionS: 180,
    /** Safety timeout for an SDK that never calls back: counted from the request, re-armed on adStarted. Late callbacks are still honoured. */
    playWatchdogS: 120,
    /** Longest wait for hasAdblock() before rewarded buttons may show. */
    adblockCheckMaxMs: 5000,
  },

  /** Platform (SPEC §16): fall back to the mock if SDK init hangs. */
  platform: { initTimeoutMs: 6000 },

  /** SPEC §17. */
  save: { key: 'dh_save_v1', backupKey: 'dh_save_v1_backup', autosaveS: 15, throttleMs: 500, targetBytes: 50_000, maxBytes: 200_000 },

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
  economy: {
    numberFormatUnits: ['', 'K', 'M', 'B', 'T'],
    /** Total rarity-bump chance (Luck upgrade + Lucky pets) is capped here. */
    luckCap: 0.4,
    /** Lamp radius cap including Glow pets (the upgrade alone caps at upgrades.lamp.cap). */
    lampCapWithPets: 14,
    /**
     * Rough earning-rate model (earningRatePerS): seconds per trip spent walking/selling at the surface.
     * Roadmap Phase 8: 16 -> 7 (the ore sells on arrival, the short stamp holds 0.7 s, one tap rides
     * down, and a moment to read the shop).
     */
    surfaceOverheadS: 7,
    /**
     * Roadmap Phase 2 overflow: past a full backpack, ore goes into an overflow holding capacityFrac x
     * the backpack's capacity, worth valueMult each; only past that is ore lost. It unlocks after
     * afterTrips completed trips, so the first trip still ends at a full backpack (FTUE).
     */
    overflow: { capacityFrac: 0.4, valueMult: 0.5, afterTrips: 1 },
  },

  // ---- Roadmap Phase 3: each lane adds its own top-level section below its marker (Edit only) ----
  // [P3-O balance]
  /**
   * Roadmap Phase 3, lane O: Inspector Work Orders (src/orders). Three daily orders and one weekly,
   * rolled by the player's local calendar date (the weekly on Monday).
   */
  orders: {
    /**
     * Unlock (after the FTUE): the first surface return once the player has made `afterTrips` trips,
     * or `afterTripsWithPet` with a pet hatched (the first egg ends the FTUE arc), or, in a later
     * session, `returningTrips`. Any rebirth or claimed order also counts.
     */
    unlock: { afterTrips: 8, afterTripsWithPet: 4, returningTrips: 3 },
    /** Game seconds between unlock checks while locked (the date check itself is allocation-free every step). */
    checkEveryS: 1,
    /** 'order:progress' at most this often per slot (game seconds); completion always emits at once. */
    progressEmitS: 0.25,
    /**
     * Coin rewards: minutes of the current earning rate (economy.earningRatePerS), never more than
     * capFrac of everything earned so far and never less than the floor. The cap binds in the first
     * session (3 min of income at minute 15 is ~30% of all coins earned; three claims in a row
     * compound) and briefly on entering the Crystal Caverns; later the minutes decide. Daily slot
     * ORDER_DAILY-1 pays tokenMinutes plus an egg token; the weekly pays weeklyMinutes plus
     * weeklyTokens egg tokens.
     */
    reward: {
      dailyMinutes: 3,
      tokenMinutes: 2,
      weeklyMinutes: 20,
      dailyCapFrac: 0.15,
      weeklyCapFrac: 0.3,
      dailyMin: 50,
      weeklyMin: 400,
      dailyTokens: 1,
      weeklyTokens: 2,
    },
    /** A layer-bound order (pots in Clay, fault lines in Stone...) is offered only with this many metres of the layer left. */
    layerRoomM: 30,
    /** The weekly finds order counts Weird Finds whose band ends at least this far below the field's deepest metre. */
    findsAheadMarginM: 40,
    /**
     * Targets by order key (src/orders/defs.ts). A number, or one per working layer (the layer of the
     * field's deepest metre, Topsoil..Void). sellCoins and weekCoins are minutes of the earning rate.
     */
    targets: {
      blocks: [80, 100, 100, 100, 100, 90, 70],
      walls: [20, 25, 25, 25, 25, 20, 15],
      metres: [30, 35, 30, 25, 25, 20, 12],
      fullPacks: 3,
      gradeB: 3,
      sellCoinsMinutes: 6,
      upgrades: 2,
      hatch: 1,
      overtakes: 3,
      rumble: 1,
      goldRush: [6, 6, 6, 8, 8, 8, 8],
      petDigs: 15,
      rareClay: 3,
      epicDeep: [2, 2, 2, 2, 3, 3, 4],
      legendary: [1, 1, 1, 1, 1, 2, 3],
      pots: 3,
      faults: 3,
      gas: 3,
      combo: 2,
      comboMult: 3,
      frost: 2,
      floats: 8,
      /** Weekly: daily orders signed off this week (never more than 3 x the days left, minus a day's worth). */
      signOff: 9,
      weekMetres: [250, 200, 180, 150, 120, 100, 50],
      gradeA: 5,
      finds: 4,
      golden: 3,
      mythic: 1,
      lode: 1,
      /** Roadmap Phase 7: Dig Fevers fired (about one a minute and a half underground). */
      fever: 3,
    },
    /** Pick weights by order key (default 1): layer mechanics are the flavourful ones; chance-bound orders are rarer. */
    weights: { pots: 2, faults: 2, gas: 2, combo: 2, frost: 2, floats: 2, goldRush: 0.6, rumble: 0.5, petDigs: 0.8 },
  },
  // [P3-P balance]
  /**
   * Roadmap Phase 3, lane P: the P2 content (SPEC §7, §9, §10.3): the Crystal Temple puzzle, Gerald's
   * Snack Cupboard, the Mother Lode race, pet merging and egg tokens.
   */
  p2: {
    temple: {
      /** A chime's HP is its layer's HP x this: it never breaks, this only paces the digger's retries while a dig is held on it. */
      chimeHpMult: 3,
      /** Hits on the same chime closer together than this (game s) are one held strike (hits come every dig.hitIntervalS). */
      strikeGapS: 0.4,
      /** Crystal Eggs the solved temple gives on top of its chest (rooms.ts loot). */
      rewardEggs: 1,
      /** Game seconds between "sealed" hints while a dig is held on the closed chest. */
      sealedHintGapS: 8,
      /**
       * Pacing sim (tools/sim.ts, lead): seconds a first-time player spends solving the temple: reading
       * the note, walking the 7-cell hall 4-6 times and 8-12 strikes with a couple of wrong-note resets.
       */
      simSolveS: 25,
    },
    /** Snacks the Snack Cupboard's chest holds (once per field): one Gerald finale's worth (lane G). */
    snacks: { perCupboard: 3 },
    lode: {
      /**
       * Schedule (src/events/schedule.ts): a Mother Lode takes over 1 in `evenSlotOneIn` EVEN slots
       * (so never two in a row). Until the player qualifies, those slots keep their usual event.
       * Lead (Roadmap Phase 3 sim): every even slot, a race every ~10 min, at half lane P's payout
       * (valueMult 0.5; the same lode income as 1 in 4 at 1). The roadmap asks for something new at
       * least every 10 min past 375 m; 1 in 4 left 10–18 min gaps in the sim, 1 in 2 holds them to
       * 10:49 at most over 12 seeds x 7 profiles. The other three events take the odd slots.
       */
      evenSlotOneIn: 1,
      /**
       * Qualify: this much play time (s, all sessions) and this deep in the current field (m).
       * Lead (Roadmap Phase 3 sim): after the first hour and from 375 m (the Crystal layer), where
       * the roadmap wants set pieces. From 10 min and 40 m, one Mythic ore of the layer paid ~11 races
       * before Gerald on the standard seed (375 m at 57:46, Gerald at 2:53), and the detours stretched
       * the first-hour purchase gaps (SPEC §4) to 4–5 min; from 375 m alone, divers (at 375 m by ~30
       * min) still raced inside the first hour: 21 of 84 seed runs missed a check, against 8 now.
       */
      minPlayS: 3600,
      minDepthM: 375,
      /**
       * A race may start this long into its slot (the first settled step underground), not only in
       * the slot's 90 s window: a miner on the lawn at the slot's start still gets a race. With
       * maxRaceS it still ends inside the 300 s slot, before the next slot's event.
       */
      spawnWindowS: 210,
      /** The geode spawns this many rows below the miner (SPEC §9: 8-20 m), in the wall on the nemesis's side. */
      rowsBelow: [8, 20] as readonly [number, number],
      /** Geode HP = its cell's HP x this. */
      hpMult: 2,
      /** Payout = the value of one Mythic ore of the geode's layer (economy.oreValue, permanent mult and boost included) x this. */
      valueMult: 0.5,
      /**
       * Race length: the time to dig down to it and across at the current tool (break times along the
       * path, plus walking) x paceMult + slackS, clamped to [minRaceS, maxRaceS]. The nemesis reaches
       * it at the end, closing in linearly.
       */
      paceMult: 1.5,
      slackS: 8,
      minRaceS: 20,
      maxRaceS: 90,
      /** Seconds between placement tries while the miner is not settled during a Mother Lode slot. */
      retryS: 0.5,
      /** Metres the nemesis gains on the board when it takes the geode. */
      nemesisBonusM: 3,
    },
    merge: {
      /** Merging needs the pet plus this many identical partners (same species, rarity and stars): 3 into 1. */
      partners: 2,
      /** Stars cap (each star adds pets.starBonus ability strength). */
      maxStars: 3,
    },
  },
  // [P3-G balance]
  /**
   * Roadmap Phase 3 lane G, the rebirth ladder: the Gerald finale set piece (src/characters/finale.ts)
   * and the Field twists (src/content/twists.ts, runtime effects only).
   */
  ladder: {
    finale: {
      /** Quiet snoring before the first prompt (s). */
      introS: 1.6,
      /** One breath while feeding / one snore while tickling (s). The beat (his inhale) lands at beatAt of it. */
      feedCycleS: 1.7,
      wakeCycleS: 2,
      beatAt: 0.75,
      /** A press within this many seconds of the beat lands. One try per breath. */
      windowS: 0.3,
      /** Never a fail state: after this many misses on one step, or this many breaths with no press, the step lands by itself. */
      maxMisses: 3,
      idleCycles: 2,
      /** A tossed snack flies this long before he munches it (s). */
      tossS: 0.3,
      /** Snacks tossed one by one at most; any more go down in the last gulp. */
      maxTosses: 3,
      tickles: 3,
      /** Gerald's reaction to a landed step (s): no new press counts until it is over. */
      reactS: 0.6,
      rollS: 3,
      roarS: 1.6,
      /** The ore rain: rainGems over rainS, falling from the cavern roof (+ bellyGems after a roll-over, over a longer time at the same rate). */
      rainS: 6,
      rainGems: 24,
      bellyGems: 12,
      gemGravity: 9,
      /** Half-width (cells) of the rain and of the miner's walk around the lane centre. */
      rainHalfWidth: 5,
      catchRadius: 0.95,
      walkCellsPerS: 7,
      /** Each caught gem is worth gemOreEq ore of layer gemOreLayer (Clay) at the NEW field's permanent multiplier. */
      gemOreEq: 3,
      gemOreLayer: 1,
      /** Skip pays this share of the gems not caught yet (the reward card shows the same keepsake and tokens). */
      skipCatchFrac: 0.5,
      /** The reward card continues by itself after this long (s). */
      rewardAutoS: 10,
      /** Egg tokens per finale, + the rolled-over belly bonus, + a spare keepsake (all eight already earned). */
      eggTokens: 1,
      bellyEggTokens: 1,
      spareKeepsakeTokens: 1,
      /** Camera shake (amount, s); reduced motion multiplies the amount. */
      tickleShake: 0.1,
      rollShake: 0.25,
      roarShake: 0.9,
      roarShakeS: 1.4,
      reducedMotionShake: 0.2,
    },
    twists: {
      /** Crystal mutation on this share of ore with no other mutation, anywhere; Crystal combo m pays 1 + (m - 1) x comboBoost. */
      crystalRich: { crystalShare: 0.05, comboBoost: 1.5 },
      /** Golden ore goldenChanceMult times as often, worth goldenMult (instead of mutations.golden.mult). */
      goldVeins: { goldenChanceMult: 4, goldenMult: 3 },
      /** Worm boosts last boostMult times as long; a worm leaves a casting of castingRarity; Wendy casts in every column. */
      doubleWorms: { boostMult: 2, castingRarity: 1 },
      /** Wendy's twin passes on Gold Rush and Crystal Rain (once per live event, as Wendy does on Worm Migration). */
      secondWendy: { onEvents: ['goldRush', 'crystalRain'] as const },
      /** A plain dig break turns up a Fossil egg with eggChance, at most once per minGapS of play. */
      fossilBeds: { eggChance: 1 / 350, minGapS: 90 },
      /** Pots pay potMult; below Clay a plain dig break bursts like a stray pot with strayChance. */
      potLuck: { potMult: 3, strayChance: 0.0005 },
    },
  },
  // [P3-V balance]
  // [P4-S balance]
  // [P4-H balance]
  /**
   * Roadmap Phase 4 lane H: the hatch reveal on the lawn's egg pedestal (src/ui/panels/hatch.ts runs
   * the timeline, src/render/hatchStage.ts draws it) and the portraits rendered from the 3D models
   * (src/render/portraits.ts). Times in seconds of real time (the simulation is paused meanwhile).
   */
  showcase: {
    hatch: {
      /** The egg wobbles alone this long before the rarity build-up's first step (Common). */
      eggS: 0.8,
      /** Step k (1 = Uncommon .. 4 = Legendary) lands stepS + (k - 1) x stepGrowS after the step before it. */
      stepS: 0.5,
      stepGrowS: 0.06,
      /** The shell cracks this long after the last step, and bursts (the reveal) this long after the crack. */
      crackAfterS: 0.35,
      burstAfterS: 0.4,
      /** A tap jumps to the reveal from skipAfterS; after the reveal a tap continues once it has been up continueAfterS. */
      skipAfterS: 1,
      continueAfterS: 0.45,
      /** The reveal moves on by itself after this long. */
      autoCloseS: 7,
      /** Hatches waiting behind the one on screen (beyond this their reveal is dropped; the pets still hatched). */
      queueMax: 8,
      /** Camera: zoom (share of the normal view's height) and where the egg sits (share of the view height from the top). */
      zoom: 0.26,
      subjectFromTop: 0.4,
      /** The pet on the pedestal: in-world rarity scale (PET_SCALE) x petScale; turn speed (rad/s), calmTurn with reduced motion. */
      petScale: 1.8,
      turn: 0.6,
      calmTurn: 0.15,
    },
    portraits: {
      /** Output size (px, square), supersampling (rendered at size x supersample), dark outline (px at output size, 0 = none). */
      size: 128,
      supersample: 2,
      outlinePx: 2,
      /**
       * Start this many rendered frames after boot. A portrait is two bake calls (render + read back,
       * then pixels + PNG); an idle callback makes one only while it has max(minSliceMs, the running
       * average call time) left, except when the browser forces it after idleTimeoutMs (then exactly one).
       */
      startFrame: 30,
      minSliceMs: 6,
      // Lead (browser pass): 3 s left software WebGL (6–8 fps, almost no idle time) at ~1 portrait per
      // 5 s; at 1 s one forced call (~30 ms there) per second finishes all 56 in about 2 minutes.
      idleTimeoutMs: 1000,
    },
  },
  // [P4-F balance]
  /**
   * Roadmap Phase 4 lane F: each Weird Find in the rock shows its own model (render only,
   * src/render/findModels.ts). Sizes in cells (a cell is ~36 px at 800x450).
   */
  findArt: {
    /**
     * Pooled meshes: at most this many finds drawn at once, one draw call each (only finds on
     * screen get one). The densest 19 rows over 200 fields hold 7 finds (Topsoil and Clay).
     */
    pool: 8,
    /** The model's longer side seen from the front, and how far its centre sits in front of the rock face (about half its depth is buried). */
    fit: 0.56,
    embed: 0.03,
    /** Largest offset of the model from its cell centre (the ring stays inside its cell). */
    jitter: 0.05,
    /** Radius of the dent of darker rock it is buried in, and the soft ring around it in the find's tier colour. */
    dent: 0.34,
    ring: { radius: 0.37, tube: 0.04 },
    /** Tilt of the model's top away from the camera (radians; each find varies it a little). */
    lean: -0.11,
    /**
     * The hole's near lip over the model's base (what makes it read as buried): its top edge height
     * at the sides, how much higher it arcs in the middle, and its rock shade (mixed toward the dug back wall).
     */
    lip: { top: -0.16, arc: 0.045, shade: 0.3 },
    /** Content glow and glint (dark-resistance, twinkle in the dark) of the model and of the ring. */
    glow: { model: 0.3, modelGlint: 0.35, ring: 0.95, ringGlint: 1.2 },
    /**
     * Peek (off with prefers-reduced-motion): the model rocks in its dent (radians, period s) and
     * breathes (scale share, period s); while it is being dug it rattles harder with dig progress (radians).
     */
    peek: { rock: 0.05, rockS: 2.6, breathe: 0.025, breatheS: 1.9, rattle: 0.12 },
    /** Cells beyond the camera's visible rows before a find gets a mesh (no pop-in at the edge). */
    margin: 1.5,
  },
  /** Roadmap Phase 3 lane V: the Void art pass and the new cell looks (render only, src/render/voidfx.ts). */
  voidArt: {
    /**
     * Starfield seen through dug Void cells below Gerald's cavern: world z of the near, mid and far
     * star planes and of the nebula (the cut plane is z 0.5, the back wall z -0.5). Farther planes
     * drift slower as the camera moves (true perspective parallax, computed per pixel).
     */
    sky: { nearZ: -6, midZ: -20, farZ: -60, nebulaZ: -120, starBrightness: 1 },
    /**
     * Phase blocks (timing stays BALANCE.mechanics.void): seconds the solid/ghost change takes, seconds
     * of the tell before each change, and the outline width in cells.
     */
    phase: { fadeS: 0.15, tellS: 0.5, outline: 0.08 },
    /**
     * Floating debris in front of the cut plane below Gerald's cavern: rock bits and pale motes,
     * fade in/out seconds, and the share kept once the renderer drops to DPR 1 for slow frames.
     * Off with prefers-reduced-motion.
     */
    debris: { rocks: 12, motes: 28, fadeS: 1.2, lowDprShare: 0.5 },
    /** Mother Lode beacon: pulse period (s) at spawn and as the nemesis arrives, sparkle period (s). */
    lode: { pulseS: 1.1, urgentPulseS: 0.45, sparkleS: 0.7 },
  },
  // [P5-W balance]
  /**
   * Roadmap Phase 5, lane W: the World server (server/, client in src/online). Everything online is
   * OFF while `url` is '' (the default): no request is ever made and the game is unchanged. A build
   * may set VITE_DH_ONLINE_URL / VITE_DH_SHARED instead (src/online/config.ts); the mock platform
   * also takes ?online=<url> and ?shared=1 for local tests. See server/DEPLOY.md.
   */
  online: {
    /** World server base URL, e.g. 'https://deepest-hole-world.fly.dev'. '' = off. */
    url: '',
    /** Real shared fields (NEXT.md #1): their own flag, off until stable (ROADMAP Phase 5). Needs url. */
    sharedFields: false,
    /** At most one record submission per this many seconds (after a sell or a new record). */
    submitEveryS: 60,
    /** Wait this long after a trigger before sending (a sell and a record together send once). */
    submitDelayS: 2,
    /** Give up on a request after this long (s); failures stay quiet. */
    timeoutS: 6,
    /** A board fetched this recently is not fetched again when the World section reopens (s). */
    boardFreshS: 15,
    /** Shared field tick (s) until the server says otherwise (it sends tickMs on join). */
    tickS: 0.5,
    /** Failed ticks in a row before the field falls back to AI crews. */
    failLimit: 3,
    /** Back-off before joining again after failures: first and longest wait (s). */
    rejoinS: [4, 60] as readonly [number, number],
    /** Seconds a real player's shaft eases toward a new depth (2 Hz updates look continuous). */
    peerEaseS: 0.45,
    /** Hard-hat yellow: real players' helmets and board rows (AI crews keep their crew colours). */
    peerColor: 0xffc531,
  },

  // ---- Roadmap Phase 7: Dig Fever, and more of each layer on your path ------------------------
  /**
   * Dig Fever (src/fever). The meter fills while you dig (digPerS per second a dig lands) and jumps
   * on what you break: breakPts per block you dig, sidePts per cell a fault chain, gas blast or
   * the Fever's own crack clears, orePts + orePerRarity x rarity per ore you collect from those,
   * mechPts per worm boost, pot, fault chain or gas pocket you set off, comboPts x step per Crystal
   * combo step. Full at `full` points: about 60–90 s of digging. It starts filling after
   * unlockTrips trips (the first dives stay the FTUE's: sell, Pickaxe, first egg; Roadmap Phase 8
   * moved it from 1 to 3) and stops while full. Firing it (F, or the
   * big button) gives durationS of powerMult x dig speed, a 3-wide tunnel (every block you dig
   * also cracks the two beside it, across the way you dig) and oreMult x ore value. Digger pets
   * stoke it: the fill rate x (1 + petPerStrength x Digger strength), at most + maxPetBonus.
   * freeOre (0/1): 1 lets Fever ore ride outside the backpack. Off: it fills the backpack like any
   * ore (and spills into the overflow), so firing it on an empty pack is part of the decision; on,
   * the sim's greedy player went 25–35% deeper per hour than every SPEC §4 window allows
   * (DECISIONS.md "Roadmap Phase 7").
   */
  fever: {
    full: 85,
    digPerS: 0.6,
    breakPts: 0.1,
    sidePts: 0.2,
    orePts: 0.6,
    orePerRarity: 0.35,
    mechPts: 2,
    comboPts: 1,
    unlockTrips: 3,
    durationS: 8,
    powerMult: 4,
    oreMult: 2,
    freeOre: 0,
    petPerStrength: 0.08,
    maxPetBonus: 0.6,
  },
  /**
   * The layer mechanics gather toward the lane centre, where a straight-down digger goes (world
   * generation, deterministic and the same for every player). In the player's lane (columns
   * d = 0..2 from its centre):
   *  - every[layer] > 0: each column holds one worm / pot / gas block per window of that many rows
   *    (a hashed row per column and window, never the ore vein's row), like the ore vein;
   *  - the random worm / pot / gas roll is x lane[d].
   * Walls and rival lanes keep the plain chance. Fault lines in the diggable area: linesPer100Cells
   * x faultMult. Crystal cluster tiles that overlap the lane: cluster chance x clusterMult.
   */
  path: {
    lane: [1.37, 1.25, 1.1] as readonly number[],
    every: [10, 12, 0, 16, 0, 0, 0] as readonly number[],
    faultMult: 2.6,
    clusterMult: 1.25,
  },
  /**
   * Roadmap Phase 8: Ride Catch (src/catch). On a ride up of at least minRideS, up to maxItems gems
   * or coin bags (bagChance) drift across the shaft at driftCellsPerS, each shown leadS before it
   * crosses your cage. Crossings are at least spacingS apart, the first firstAtS after the catch
   * opens, the last endGapS before the ride ends. A fresh press within windowS of a crossing
   * catches it (within perfectS: perfect); a press with nothing there locks presses for
   * whiffLockS. A gem pays valueS seconds of economy.earningRatePerS (at least minValue), a bag
   * bagMult times that, a perfect catch perfectMult times.
   */
  rideCatch: {
    minRideS: 2.2,
    maxItems: 3,
    spacingS: 1.7,
    leadS: 1.2,
    firstAtS: 1.5,
    endGapS: 0.7,
    driftCellsPerS: 2.3,
    windowS: 0.2,
    perfectS: 0.07,
    whiffLockS: 0.5,
    valueS: 2.5,
    bagMult: 2,
    bagChance: 0.25,
    perfectMult: 1.6,
    minValue: 2,
  },
};

export type Balance = typeof BALANCE;
