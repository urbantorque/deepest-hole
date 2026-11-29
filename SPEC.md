# Deepest Hole: build spec

You are building **Deepest Hole**, a browser dig simulator for CrazyGames, end to end in this empty folder. Work autonomously. Do not ask questions. When something is ambiguous, pick the option that best serves a brand-new player in their first 3 minutes, record it in `DECISIONS.md`, and keep going. Ship a playable, submission-ready build.

This file is the source of truth. Read all of it before Phase 0. When you brief subagents, point them at section numbers in this file instead of paraphrasing it.

---

## 0. How to run this job

### 0.1 Priority tiers
Build in this order. Don't start a tier until the previous one passes its checks. Within P1, build in the order listed.
- **P0 (must ship):** dig loop, layers and ores, backpack, lift, selling, tool/backpack/lift/lamp upgrades, save/load, CrazyGames SDK lifecycle and every ad flow with a clean no-ad fallback, desktop and touch controls, FTUE hints, performance budget, all P0 tests.
- **P1 (should ship, in this order):**
  1. Signature layer mechanics (§3.1)
  2. The Hole Inspector and Hole Certificates (§11)
  3. Pets with abilities, fossil eggs, offline earnings (§7)
  4. AI rival crews and the World Depth Board (§8)
  5. Global-clock events: Gold Rush, Crystal Rain, Worm Migration (§9)
  6. Rumble/cave-in hazard with revive (§6)
  7. Weird Finds, fossils and the Museum (§10.1–10.2, §10.4)
  8. Gerald and rebirth (§12)
  9. Three Buried Rooms (§10.3)
  10. The Singing Hole audio system (§14)
- **P2 (if time):** Mother Lode race event, wall seams, remaining Buried Rooms, Crystal Temple puzzle, pet merging, Gerald's rebirth hats, per-layer ambient drone.

### 0.2 Workflow
**Phase 0 (lead agent only, sequential)**
1. `git init`. Scaffold Vite + TypeScript (strict) + three. Install every dependency in §19 now. No later phase runs `npm install`.
2. Write `ARCHITECTURE.md`: module list, file ownership per lane, the `GameState` type, event-bus event names and payloads, the `Platform` interface (§16), and each module's public API.
3. Create `src/config/balance.ts` holding every tunable in this spec, plus compiling stubs for every module. `npm run typecheck` passes. Commit.

**Phase 1 (parallel lanes, max 4 running at once, queue the rest)**
Each lane owns only its directories, never edits files outside them, and talks to other modules only through the contracts in `ARCHITECTURE.md`. If a contract must change, the lane writes the request to `CONTRACT_CHANGES.md` and the lead applies it.
- **Lane A** `src/world`, `src/render`: grid, generation (including room and find placement), chunk meshing, camera, lamp shader, particles.
- **Lane B** `src/player`, `src/input`, `src/mechanics`: controller, digging, movement, lift, hazard, and every signature layer mechanic in §3.1.
- **Lane C** `src/economy`, `src/pets`, `src/core/save.ts`, `tools/sim.ts`: ores, mutations, upgrades, shop logic, eggs, pet abilities, offline, rebirth maths, save, pacing sim.
- **Lane D** `src/ui`, `src/audio`: DOM HUD, panels, i18n, the Singing Hole audio system.
- **Lane E** `src/platform`, `src/rivals`, `src/events`: SDK wrapper, ad manager, mock platform, rival crews, leaderboard model, global-clock events.
- **Lane F** `src/content`, `src/characters`, `src/museum`: the Inspector, Gerald and Wendy (models and behaviour), Museum building and displays, plus all written content: Inspector lines, Weird Finds, fossil sets, room notes. Writing gets its own pass with the brief in §11.3: every line must earn a smile. Bland copy is a bug.

Each lane writes unit tests for its own logic and finishes with typecheck and its tests green. Commit per lane.

**Phase 2 (lead):** integrate in `src/main.ts`, run the full verification suite (§20), fix.

**Phase 3 (QA lane):** a fresh agent that wrote none of the code runs §20 end to end, walks `COMPLIANCE.md` line by line, plays the FTUE through Playwright, inspects every screenshot, reads every Inspector line and Weird Find aloud in its head and flags any that are flat, and writes `QA_REPORT.md` with failures ranked by player impact.

**Phase 4:** fix QA findings, re-run QA. Maximum 3 QA rounds.

**Phase 5:** package and report (§21).

### 0.3 Machine guardrails (mandatory)
This runs on a Windows laptop with 16GB RAM that has crashed under heavy agent load before.
- At most **4 subagents** running at once.
- Only **one browser process** at any time, across all agents. Only the lead or the QA lane runs Playwright. Lanes run unit tests only.
- Never start the Vite dev server, vitest in watch mode, `tsc -w`, or anything else that doesn't exit on its own. For e2e: `vite build`, then `vite preview` in the background, then kill it when the run ends.
- Put a timeout on every command using your Bash tool's timeout parameter (5 min max; 10 min for e2e). Don't rely on a `timeout` binary; this is Windows.
- npm scripts must be cross-platform: no `rm -rf`, no shell `zip`. Use small Node scripts.
- Run Node with `NODE_OPTIONS=--max-old-space-size=2048`.
- If anything hangs, kill it, log it in `DECISIONS.md`, move on.

### 0.4 Definition of done
`npm run verify` passes (§20), `COMPLIANCE.md` has no ❌ on P0 items, the zip in §21 exists, and the final report is written. Any P1/P2 item that didn't make it is listed in `CUT_CORNERS.md`.

---

## 1. The game

Eight mining crews dig side by side into the same field, seen in cutaway like an ant farm. You are one of them. Hold to dig, fill your backpack, ride your lift up, sell, upgrade, ride back down, go deeper. Your shaft sits on screen next to your rivals' shafts, so the race for depth is something you watch happen.

The tone is dry and funny. A tiny bureaucrat called the Hole Inspector grades your hole from a clipboard. The ground is full of odd things people lost. Every layer plays differently. And something enormous is snoring at 1,000 metres. His name is Gerald.

What sets it apart from the other dig games on CrazyGames:
1. **Every layer changes how you dig.** Fault lines that crumble in chains, gas pockets that blast, crystals that sing in combos, magma heat, low-gravity Void.
2. **The ground is full of stories.** Weird Finds, fossil skeletons and Buried Rooms, collected in a Museum on your lawn.
3. **It has characters.** The Inspector's running commentary, Wendy the giant worm, and Gerald at the bottom.
4. **The race is visible and the clock is shared.** Rival shafts are on screen, and events run on fixed UTC slots, so every player in the world sees Wendy tunnel through at the same moment.
5. **Danger is earned.** Cave-ins are telegraphed push-your-luck moments you can escape. Never random wipes.
6. **The hole sings.** Ore chimes on a musical scale, so a good run of digging plays a melody.

---

## 2. View, controls, movement
- **View:** 2.5D cutaway. The world is a 2D grid (x = columns, y = depth rows, 1 block = 1m) rendered as low-poly 3D cubes one block deep, in front of a dark back wall. PerspectiveCamera, FOV ~35°, slight downward tilt (~8°), follows the player with smoothing and a small downward look-ahead. About 22 blocks visible horizontally at 16:9.
- **Field layout:** 8 lanes, each 5 blocks wide, separated by 2-block walls (walls have 2× hardness and more ore). The player is lane 4. The player can dig inside their lane and both adjacent walls, never into rival lanes. Every effect that clears cells (gas blasts, chains, pets, Wendy) clamps to that diggable area, except Wendy's purely visual tunnel through rival lanes.
- **Movement:** grid-based with smooth interpolation, no physics engine. Player occupies one cell. Walk left/right on solid floor; fall when the cell below is empty; no jumping. Going up is lift-only, except in the Void (§3.1).
- **Digging:** hold to dig the targeted adjacent cell (below, left or right). Break time = blockHP / digPower, minimum 0.08s. Releasing keeps partial damage on that block for 2s.
- **Desktop:** hold Left Mouse on an adjacent block, or hold Space/S to dig down. A/D or ←/→ walk, and dig sideways when blocked. E or ↑ calls the lift (↑ also floats up in the Void). Esc closes panels.
- **Touch:** hold anywhere on the playfield to dig down. Large ◀ ▶ buttons bottom-left and bottom-right walk or dig sideways. Lift button top-right (in the Void, a ▲ float button appears). Touch targets ≥ 48px. `touch-action: none` on the canvas; no pinch or double-tap zoom.

---

## 3. World and layers
Generated deterministically from one global seed, so every player digs the same world. Ore, finds, mechanic blocks and room positions come from a seeded hash of (x, y), so untouched cells need no storage.

| # | Layer | Depth | Block HP | Value mult | Palette | Signature mechanic |
|---|---|---|---|---|---|---|
| 1 | Topsoil | 0–25m | 1 | 1 | warm browns, grass top | Worms |
| 2 | Clay | 25–75m | 3 | 3 | terracotta | Buried pots |
| 3 | Stone | 75–175m | 8 | 10 | cool greys | Fault lines |
| 4 | Basalt | 175–375m | 20 | 30 | dark slate, teal veins | Gas pockets |
| 5 | Crystal Caverns | 375–675m | 50 | 100 | violet, cyan glow | Resonance combos |
| 6 | Magma | 675–1000m | 120 | 300 | black rock, orange cracks | Heat |
| 7 | The Void | 1000m+ | 300, +10% per 50m | 1000 | near-black, starfield specks | Low gravity |

Crossing into a layer triggers a one-time banner ("STONE · 75m"), a short sting, a palette shift and an Inspector line. The first time each signature mechanic appears, a one-line hint explains it.

### 3.1 Signature layer mechanics (P1)
Each is one rule with one strong visual. Keep them readable at a glance.
- **Topsoil: Worms.** ~3% of blocks hold a wriggling worm (visible poking out). Breaking one gives "Worm Boost": +50% dig speed for 5s, with a green trail on the player. Teaches that blocks hide surprises.
- **Clay: Buried pots.** ~2% of blocks are clay pots. Breaking one bursts into a shower of coins (worth ~10 ore of the layer) that fly into the coin counter. No backpack space used.
- **Stone: Fault lines.** Glowing diagonal or horizontal crack lines run 4–8 blocks through the rock. Breaking any block on a line makes the whole line crumble in a rippling chain (50ms per block), collecting any ore on it. The best moment in Stone.
- **Basalt: Gas pockets.** Some blocks hiss and leak green vapour. Breaking one starts a 1s fuse, then a blast clears a 3×3 area (clamped to the diggable area) and collects its ore. The player is never hurt, only shoved one cell sideways with a comic "poof".
- **Crystal Caverns: Resonance combos.** Crystal clusters come in 4 colours. Breaking crystals of the same colour within 4s of each other builds a combo: ×2, ×3, ×4 value (max ×5), each break playing the next rising note (§14). Combo counter pops beside the player. Clusters also brighten your lamp radius by +2 while you stand next to them.
- **Magma: Heat.** A heat bar fills while you dig in Magma. At full, dig speed halves until it cools (heat drains at the surface or near blue frost geodes, which appear every ~15m and reset heat when broken). Cooling Suit upgrade and Cooler pets (§7) slow heat gain. Screen edges shimmer as heat rises.
- **The Void: Low gravity.** Fall speed drops to 30%. Hold ↑ (or the ▲ button) to float up one block every 0.5s. Ore drifts out of broken blocks and floats into your backpack from up to 3 blocks away. Starfield specks in the back wall. Some blocks "phase" (flicker translucent and unbreakable for 1s at a time).

---

## 4. Ores, mutations, economy
- About 8% of blocks hold ore (denser in the first 10m for onboarding). Ore shows as faceted gems poking out of the block face, coloured by rarity.
- **Rarity and base value** (× layer multiplier): Common 1, Uncommon 5, Rare 20, Epic 100, Legendary 500, Mythic 3,000, Secret 25,000. Weights shift toward rarer tiers with depth. Secret only below 375m.
- **Mutations** (max one per ore): Golden ×2 (1%), Rainbow ×10 (0.1%), Crystal ×3 (20%, only during Crystal Rain). Separately, all ore mined during Gold Rush carries a ×2 tag that stacks with one mutation. Mutated ore gets a distinct look (gold sheen, cycling rainbow, crystal facets).
- **Backpack** counts ore only. When full, ore blocks still break but the ore is lost, with a "BACKPACK FULL" pulse and a pulsing lift button. Finds, fossils, eggs and pot coins never use backpack space.
- **Selling** at the surface sell stand: one big "SELL ALL +1,240" button; coins count up.
- **Number format:** 999, 1.2K, 3.4M, 5.6B, 7.8T.

### Upgrades (cost = base × 1.55^level; tune in the sim)
- **Tools** (dig power): Shovel 1, Pickaxe 3, Iron Drill 8, Steel Drill 20, Diamond Drill 50, Plasma Drill 130, Laser 350, Void Laser 900. Each tier has 5 levels at +15% power each and its own model.
- **Backpack:** 10 to start, +5 per level early, scaling later.
- **Lift speed:** 5 m/s base. Ride time is capped at 25s regardless of depth.
- **Lamp radius:** 3 → 10 blocks. Outside the radius the world fades to dark; Rare+ ore and finds glint faintly in the dark as a tease.
- **Luck:** +% to rarity rolls.
- **Supports:** −% rumble chance (§6).
- **Cooling Suit:** −% heat gain in Magma (unlocks at 600m).
- **Night Shift:** offline cap 2h → 4h → 8h (§7).

### Pacing targets (enforced by `npm run sim`)
A simulated greedy player (holds dig, rides up when full, buys the best-value affordable upgrade, hatches eggs when affordable, never watches ads) must hit the targets below. The sim must model the §3.1 mechanics at their expected rates (worm boosts, pot coins, chain and blast clears, combo multipliers, heat slowdown, Void float), not ignore them.
- first sell 45–90s; first upgrade ≤ 2:00; first egg 4–8 min
- 75m (Stone) 8–15 min; 175m 25–45 min; 375m 60–100 min; 1000m (Gerald) 3–5h of active play
- in the first hour, never more than 4 min between purchases

Tune `balance.ts` until every target passes. Print the milestone table.

---

## 5. Lift
Each lane has a lift on a cable. Pressing Lift brings the cage to you instantly, then it rides to the surface at lift speed. During the ride the player has no control; the camera follows up the shaft, rival lifts pass in their shafts, and the Inspector may comment over the walkie-talkie. At the surface the miner auto-walks to the sell stand. "Ride down" returns you to your deepest point at lift speed. A rewarded "Skip ride" appears on the ride overlay when ride time > 6s (§16).

---

## 6. Rumble and cave-in (P1)
- When depth > 30m and the backpack is ≥ 50% full, each block broken can start a Rumble. Chance scales with backpack fill and layer, reduced by Supports. Never in the first 5 minutes of a player's first session; at most one Rumble per 4 minutes.
- **Rumble:** 3s warning with screen shake, falling dust, red vignette and a big "RIDE UP!" prompt on the lift button. Calling the lift within 3s escapes safely, with a near-miss whoosh and an Inspector line.
- **Cave-in** (failed escape): gameplay stops and the cave-in panel shows the backpack's value. Options, all the same size and style: [▶ Watch ad: keep backpack] (5 min cooldown, hidden otherwise), [Pay X coins: keep backpack] (30% of backpack value), [Let it go]. An equipped Guard pet (§7) absorbs the cave-in instead, once per 10 min. The player stays at their depth whatever happens. Only the backpack is ever at risk.

---

## 7. Pets, eggs, offline (P1)
Pets do visible things. No pet is just a percentage.

- **Eggs:** bought with coins at the surface egg pedestal: Dirt Egg (always), Stone Egg (unlocks at 75m), Crystal Egg (375m), Void Egg (1000m). **Fossil Eggs** are also found in the rock (~1 per 60m, glowing amber) and hatch with better odds (no Commons).
- Rarities: Common 60 / Uncommon 25 / Rare 10 / Epic 4 / Legendary 1. Rarity scales the ability's strength and the pet's size and sparkle.
- **16 original species, 8 abilities (2 species each).** Each egg holds 4 species. Nothing that resembles existing IP.

| Ability | Species | What the player sees |
|---|---|---|
| Digger | Mole Pup, Drill Beetle | Every few seconds the pet dives into an adjacent wall block and breaks it |
| Sniffer | Rock Hound, Truffle Pig | A sniffing arrow points to the nearest Rare+ ore or find within 15 blocks |
| Glow | Glowworm, Lantern Moth | Pet glows; +lamp radius |
| Magnet | Magnet Newt, Iron Hedgehog | Ore within 2 blocks of any break flies to you |
| Guard | Armadillo, Shell Crab | Rolls into a ball and absorbs a cave-in (once per 10 min); shield icon on HUD when ready |
| Hauler | Pack Rat, Camel Cricket | Carries a tiny sack; +backpack capacity |
| Lucky | Gem Golem, Clover Snail | Sparkles on rare drops; +luck |
| Cooler | Frost Slug, Snow Axolotl | Frosty breath; slower Magma heat |

- **Hatch moment:** egg wobbles, cracks, bursts, pet revealed in a rarity-coloured beam with its ability shown in one line. Skippable after 1s.
- 3 equip slots (upgradeable to 5). Equipped pets follow the player, bobbing (InstancedMesh), and animate when their ability fires.
- **Offline:** equipped pets mine coins while you're away, at a rate based on their rarity and your current layer, capped by Night Shift (2h default). Pets never add depth.
- **Return card** (non-blocking, slides in): "Your pets mined 12,400 coins while you were away." [Collect] and [▶ Watch ad: ×2]. Auto-collects after 15s or as soon as the player starts digging.
- P2: merge 3 identical pets into 1 starred pet with +50% ability strength.

---

## 8. Rival crews and the World Depth Board (P1)
- 7 AI crews in the other lanes: Mole Patrol, Drill Sergeants, Rock Bottom, Pebble Pushers, Gem Grubbers, Deep Divers, Granite Gang. Each carries a crew badge so they read as computer crews. Never imply they are online players: no "online" dots, no fake chat, no fake usernames.
- Your row shows your CrazyGames username and avatar when signed in, otherwise "You".
- Rival depth follows your expected progress curve × a skill factor (0.6–1.15) with noise. One crew in an **adjacent lane** is your nemesis, kept 5–15% deeper than you with some lag, so someone is always just ahead. Rivals advance while you're offline; the return card can say "Mole Patrol passed you while you were away."
- Rival shafts render as hollow columns down to their depth (simple boxes, not voxels), with a small crew miner and a lift that moves now and then.
- **Board:** 8 rows ranked by current depth, your row highlighted, animated row swaps, and a toast plus a small coin bonus when you overtake a crew. Collapsible on mobile. Also shows your record depth and rebirth count.
- Build the board behind a `LeaderboardSource` interface so a real backend can replace the AI later.
- **Seams (P2):** horizontal ore bands running through the walls. When a rival passes a seam's depth, their half of it is mined out, so being behind costs you wall ore.

---

## 9. Global-clock events (P1)
- Slot = floor(UTC ms / 300,000), i.e. 5-minute slots. Each slot's event comes from a deterministic hash of the slot index, never the same event twice in a row. The event runs for the first 90s of its slot. Identical schedule for every player everywhere.
- HUD chip: "Wendy arrives in 2:14", then the live event name and timer.
- **Gold Rush:** ore mined during the event gets ×2. Gold particles, warm tint, Inspector line.
- **Crystal Rain:** 20% of ore mined becomes Crystal (×3). Crystal shards fall through the shafts.
- **Worm Migration:** Wendy, a giant friendly low-poly worm, tunnels horizontally across the entire field 5–15m below your current depth, left to right over ~8s. Her tunnel is 2 blocks high: in your lane and walls it clears real cells (saved as dug); through rival lanes it's visual only. She leaves glowing worm castings (Rare-tier ore) along her tunnel in your lane. Camera does a short pan to show her passing; everyone's shafts get a fresh tunnel at the same moment.
- **Mother Lode (P2):** a geode (Mythic-tier value × layer) spawns in the wall between you and your nemesis, 8–20m below you. A race bar shows the nemesis closing in. Break it first for the payout, otherwise the nemesis takes it.
- Until P2 lands, rotate Gold Rush, Crystal Rain and Worm Migration.

---

## 10. Discoveries (P1 unless marked)

### 10.1 Weird Finds
- 40 hand-written finds buried across the layers (rarer and stranger deeper), each placed deterministically. Each appears as a small glowing object poking out of a block. Digging it out shows a card (name, one-line description, low-poly model or code-drawn icon) and adds it to the **Finds Journal**. Duplicates convert to coins.
- Write all 40 in this voice (these are in, write 25 more):
  - **Rubber Duck:** "Unbothered. Moisturised. Underground."
  - **Car Keys:** "Someone, somewhere, is still checking their pockets."
  - **Half a Sandwich:** "Still warm. Don't think about it."
  - **Old Phone:** "One bar of signal at 40 metres. Incredible."
  - **Message in a Bottle:** "It says 'dig deeper'. Rude."
  - **Garden Gnome:** "Looks like it was trying to escape."
  - **Single Sock:** "Found it. The other one is still missing."
  - **Dinosaur Toothbrush:** "Bristles: worn. Owner: extinct."
  - **Time Capsule (1997):** "Contains a yo-yo and very strong opinions."
  - **Treasure Map:** "X marks the spot. The spot is 'down'."
  - **Tiny Door:** "Locked. Nobody answers. Probably for the best."
  - **Lava Lamp:** "Found in the Magma layer. Somewhat redundant."
  - **Snow Globe:** "There's a tiny hole inside it. With a tiny you."
  - **A Ladder:** "Would have been useful 300 metres ago."
  - **Sign Reading 'BOTTOM':** "It isn't."
- Rules: PEGI 12, no brands, no real people, no mean jokes. Short: description ≤ 12 words.

### 10.2 Fossils
- 4 skeleton sets of 5 pieces, found in Stone, Basalt, Crystal and Magma (one set per layer): **Mole-asaurus Rex**, **Great Earth Eel**, **Crystal Penguin**, **Lava Lizard King**.
- Completing a set assembles a big low-poly skeleton on your surface lawn (a landmark you see on every return) and grants a permanent +5% ore value. First completed set calls `happytime()`.

### 10.3 Buried Rooms
Small hand-authored prefabs (about 7×5 cells) embedded in your lane at fixed depths. Breaking into one: the room lights up, short sting, camera nudges in, Inspector line, loot chest. Each room has a scrawled note.
- **P1 (ship these three):**
  - **Miner's Camp** (~40m, Clay): hut, lantern, chest of coins. Note: "Gone for lunch. Back soon. 1962."
  - **Dino Nest** (~120m, Stone): contains a guaranteed Fossil Egg and a fossil piece.
  - **Sunken Rowboat** (~250m, Basalt): chest of Epic ore. Note: "How?"
- **P2:** Crystal Temple (~450m, break the crystals in rising-note order to open it), Gerald's Snack Cupboard (~850m, Magma, huge coin pile, note: "G's. Do not touch."), Abandoned Alien Pod (Void, below 1,050m).

### 10.4 The Museum
A building on your surface lawn. Its panel shows the Finds Journal (silhouettes for unfound items), fossil sets, rooms discovered and Hole Certificates (§11), with a total collection %. Found items appear on little plinths outside the Museum, so your lawn fills up over time.

---

## 11. The Hole Inspector (P1)

### 11.1 Character
A small, deadpan bureaucrat in a hard hat with a clipboard and a moustache, standing by your lift at the surface. Original design. Underground, he talks over a walkie-talkie: a small portrait bubble in the bottom-left corner.

### 11.2 Behaviour
- Speaks on triggers: first dig, 10m, first sell, each new layer, each mechanic's first appearance, overtaking or being overtaken, rumble escape, cave-in, rare ore (Legendary+), each find and room, each event start, Gerald, rebirth, 60s idle.
- Speech bubble, 3s, non-blocking. At most one line per 20s (milestones can jump the queue). No line repeats within a session; each trigger has 3+ variants.
- **Hole Grade:** on each surface return he stamps a letter grade (D to S) based on depth gained, ore value and finds that trip, with a one-line verdict.
- **Hole Certificates:** at 100m, 250m, 500m and 1,000m he presents a stamped certificate card ("This hole is officially Quite Deep"). Collected in the Museum.

### 11.3 Writing brief
Dry, deadpan, slightly weary, secretly proud of you. Never mean to the player, never sarcastic about ads. PEGI 12. One sentence, ≤ 14 words. 80+ lines in total. These are in; match them:
- First dig: "Ah. A hole. I'll need to see some depth before I get excited."
- 10m: "Ten metres. My nan's garden has deeper bits."
- First sell: "Money for dirt. Don't tell anyone how easy this is."
- Being overtaken: "Mole Patrol just passed you. They look like they're having fun."
- Overtaking: "You passed Granite Gang. Noting that on my clipboard. In pen."
- Clay: "Clay. Wonderful. Mind your boots."
- Stone: "Stone. Now it's a proper hole."
- Fault line: "Ooh. That one went all the way along. Do it again."
- Cave-in: "That's a cave-in. That's a form. That's my afternoon."
- Near miss: "Close one. I'd already started the paperwork."
- Rubber Duck: "A rubber duck. Filing it under 'why'."
- Gold Rush: "Gold Rush! Everything's shiny for ninety seconds. Act natural."
- Wendy: "That was Wendy. She's harmless. Mostly."
- Idle: "Holes don't dig themselves. Well. Your pets are having a go."
- Hole grade: "Hole grade: B minus. Straight sides. Lacks ambition."

---

## 12. Gerald and rebirth (P1)
- **The build-up:** from 500m, faint rhythmic knocking sounds below. From 900m, the knocking falls into time with your digging. Inspector lines get nervous.
- **The reveal:** at 1,000m you break into a vast cavern. Filling it is Gerald: a colossal, sleepy, round, friendly creature (part mole, part whale, all original), snoring. Each snore gently shakes the screen. Inspector: "Ah. That's Gerald. We don't wake Gerald."
- **Choice:** keep digging past Gerald into the Void (endless), or press **Wake Gerald** at the surface Rebirth tab, which unlocks once you've seen him.
- **Rebirth cinematic** (≤ 6s, skippable): Gerald opens one eye, yawns, sneezes; you're launched up the shaft, your hole fills in behind you, and you land on a fresh lawn in "Field #2" with a new set of rival crews tuned to your new multiplier.
- **Effect:** resets coins, tools, upgrades and depth; keeps pets, unhatched eggs, finds, fossils, certificates and the Museum; grants +50% permanent ore value per rebirth (additive). Board shows a rebirth badge. First rebirth calls `happytime()`.
- **P2: Gerald's hats.** Each rebirth, Gerald wears a different hat next time you reach him (party hat, crown, tiny beanie...). Collected in the Museum.

---

## 13. First three minutes (FTUE)
No title screen, no menu, no click-to-start. The page loads straight into gameplay.
- Spawn on the grass at the top of your lane, shovel in hand, rival crews already digging, the Inspector by your lift. Bouncing hint: "Hold to dig" (desktop: "Hold Click or Space"). Inspector's first-dig line fires on the first break.
- The 3rd block down holds a sparkling Common ore. The 5th holds a worm (first Worm Boost). The first 10m guarantee the 10-slot backpack fills by about 40s.
- The Rubber Duck is guaranteed within the first 8m, so the first Weird Find lands in the first minute.
- "Backpack full: ride up!" hint pointing at the pulsing lift button.
- At the surface: first Hole Grade stamp, then the shop slides in with the Pickaxe highlighted; the first sell must be able to afford it.
- When coins first reach the Dirt Egg price, a hint points at the egg pedestal.
- The Miner's Camp at ~40m is the first big discovery, typically around minute 4–6.
- Each hint shows once, then never again (saved).

---

## 14. Art, juice, audio
- Low-poly, chunky, bright, saturated, readable at 800×450. One shared bevelled-cube geometry with per-block vertex-colour variation. Rarity colours: Common grey, Uncommon green, Rare blue, Epic purple, Legendary orange, Mythic hot pink, Secret animated rainbow.
- **Characters**, all low-poly with simple procedural animation (bob, squash, blink): the miner (helmet lamp; tool model changes per tier), the Inspector, Gerald (big, soft shapes, slow breathing), Wendy (segmented body with a sine-wave wiggle), 16 pets.
- **Surface:** grass field with 8 lift towers, the Inspector, a sell stand, a shop hut, an egg pedestal, the Museum with plinths, fossil skeletons as they complete, gradient sky, a few low-poly clouds. Only render surface props when the camera is near the surface.
- **Juice:** block crack stages, debris particles in the block's colour (pooled, ≤ 200 alive), small screen shake on break, floating "+value" pops coloured by rarity, a toast for Epic and above, "NEW DEPTH RECORD" banner, coin count-up on sell, chain-ripple on fault lines, comic "poof" on gas blasts, combo counter in Crystal.
- `happytime()` only for: first Mythic ore, first fossil set, first rebirth, first Mother Lode win.

### The Singing Hole (P1)
WebAudio-synthesized audio only, no audio files.
- Every ore break plays a note from a pentatonic scale. Breaks within 2s of each other climb the scale, so steady digging plays a rising phrase that resolves when the chain breaks. Higher rarity jumps further up the scale and adds a sparkle layer.
- Each layer has its own key and timbre: Topsoil wooden marimba, Clay soft pluck, Stone bell, Basalt low mallet, Crystal glass, Magma warm brass-like synth, Void airy pad.
- Crystal resonance combos step up the scale on every combo hit, ending on a chord at ×5.
- Also: dig hit (filtered noise, pitch by hardness), break, sell, purchase, egg crack and hatch fanfare, rumble, event stings, near-miss whoosh, gas fuse hiss and poof, fault-line ripple, Wendy's rumbling pass, Gerald's snore and the knocking.
- Mute toggle, saved. P2: quiet per-layer ambient drone.

---

## 15. UI (DOM overlay on top of the canvas)
- **Top-left:** depth (large) and layer name, record depth, coins.
- **Top-right:** event chip, sound toggle, lift button (underground only).
- **Left:** World Depth Board (collapsible).
- **Bottom-left:** Inspector walkie-talkie bubble (underground).
- **Bottom-centre:** backpack bar (count/capacity, segments coloured by rarity), heat bar in Magma, combo counter in Crystal.
- **Surface hub panel** with tabs Tools, Upgrades, Eggs, Pets, Museum, Rebirth, plus the big Sell button and the 2× Ore rewarded offer.
- No custom fullscreen button (CrazyGames provides fullscreen). No external links, no cross-promotion.
- Layout must work at 821×462, 1216×684, 1280×720, 1920×1080, 800×450 (mobile) and 1080×607 (tablet), at `devicePixelRatio` 1 and above. Text must be legible at 800×450.
- Throttle HUD text updates to ≤ 10 Hz. No layout thrash inside the frame loop.
- Every string, including all Inspector lines and Weird Finds, lives in `src/ui/i18n/en.ts`, looked up by key. Choose language from the SDK's `user.systemInfo.locale`, falling back to English. Ship English only.

---

## 16. CrazyGames SDK v3 integration
All SDK access goes through `src/platform/` behind a `Platform` interface with two implementations, `CrazyPlatform` and `MockPlatform`. Nothing else touches `window.CrazyGames`.

API surface:
```html
<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>
```
```ts
await window.CrazyGames.SDK.init();              // first, during loading
SDK.environment                                   // 'local' | 'crazygames' | 'disabled'
SDK.game.loadingStart();  SDK.game.loadingStop();
SDK.game.gameplayStart(); SDK.game.gameplayStop();
SDK.game.happytime();
SDK.ad.requestAd('midgame' | 'rewarded', { adStarted, adFinished, adError });
await SDK.ad.hasAdblock();
SDK.data.setItem(k, v); SDK.data.getItem(k); SDK.data.removeItem(k);
await SDK.user.getUser();  SDK.user.systemInfo
```
Check these against the current HTML5 v3 docs at docs.crazygames.com before writing the wrapper. Where the docs differ, follow the docs and note it in `DECISIONS.md`.

**Lifecycle**
- Use `MockPlatform` when the script fails to load, `init` throws, or `environment === 'disabled'` (SDK calls throw there). The game must be fully playable with no SDK at all.
- `loadingStart()` at boot; `loadingStop()` once the first frame has rendered and input is live.
- Gameplay state machine behind an idempotent wrapper (never two `gameplayStart` calls in a row). `gameplayStop` when a full panel opens (shop, Museum, hatch, cave-in, rebirth cinematic), when an ad is requested, and on `visibilitychange` to hidden. `gameplayStart` when control returns. Unit-test the pairing.
- Stop page scrolling: `preventDefault` on Space and arrow keys (`keydown` on `window`) and on `wheel` (listener with `{ passive: false }`). Disable the canvas context menu.

**Ad flow (both types)**
- On request: pause the simulation and block input with a spinner until `adFinished` or `adError`.
- Mute audio only on `adStarted`; unmute on finish or error.
- On `adError`, carry on normally.

**Rewarded rules**
- Grant the reward only inside `adFinished`, with a visible reward animation.
- On `adError`: no reward, toast "No ad available right now, try again later", show the coin alternative.
- Every rewarded button has a video icon and a decline or coin option of identical size and style. No chained ads. Nothing ever requires an ad to progress.
- If a rewarded request errors, or `hasAdblock()` returns true, hide ad buttons for 10 minutes and show coin alternatives only. No dead buttons, no penalties, a short inline notice, never a popup.
- The Inspector never mentions ads.

**Rewarded placements (only these four)**
1. **2× Ore for 5 min:** surface hub only; 10 min cooldown after it ends; coin alternative ≈ 5 min of current earnings.
2. **Skip lift ride:** lift-ride overlay, ride > 6s, 3 min cooldown.
3. **Keep backpack after cave-in:** cave-in panel, 5 min cooldown (§6).
4. **×2 offline earnings:** return card only.

**Midgame**
- Request on surface arrival when the session is > 3 min old, at least one full trip is complete, and during that trip no revive was offered and no rewarded ad was watched. Request it after the Hole Grade stamp finishes, never in the middle of a character moment.
- Never on button presses (shop, Museum, settings, navigation), never while digging, never during the rebirth cinematic. The SDK enforces its own 3-minute spacing; don't add a separate timer beyond the rules above.

**Other**
- Basic Launch runs with ads disabled, so the game must play perfectly when every ad call errors. Test that path.
- If `getUser()` returns a user, use their username and avatar on the board. No other login of any kind.

---

## 17. Save system
- One JSON blob under key `dh_save_v1`, with a `version` field and migration functions. Written through `Platform.data` (the CrazyGames data module stores guests in localStorage and syncs signed-in players across devices). `MockPlatform` uses localStorage directly.
- **Contents:** coins, tool tier and level, upgrades, record depth, current depth, dug cells for your lane plus both walls as a per-row 9-bit mask, RLE-encoded, pets, eggs, equipped slots, ability cooldowns, rebirths, field number, rival depths and seeds, finds bitset, fossil pieces, rooms discovered, certificates, Gerald seen, hint flags, mute, cooldown timestamps, last-seen timestamp.
- Save on sell, purchase, hatch, find, room discovery, rebirth, every 15s while playing, and on `visibilitychange` hidden and `pagehide`. Target < 50KB; tests fail above 200KB (platform limit is 1MB).
- Load once after `init`. If the save is corrupt or unreadable: copy it to a backup key, start fresh, never crash.
- Offline time = clamp(now − lastSeen, 0, cap).

---

## 18. Performance budget
Target: 60fps on a low-end Chromebook (Celeron-class CPU, integrated GPU, 4GB RAM) and on mid-range phones.
- Fixed 60Hz simulation step with an accumulator and render interpolation. Behaviour must be identical at 60, 144 and 165Hz.
- ≤ 150 draw calls, ≤ 150k visible triangles, ≤ 4ms of JS update per frame, zero allocations in the hot loop (pool vectors, particles, popups, chain ripples).
- **Terrain:** chunk meshes of 16 rows × full field width, face-culled merged BufferGeometry with vertex colours and baked AO. Rebuild only on change, at most one chunk rebuild per frame (a fault-line chain or gas blast batches its changes into that budget). Only chunks within ±2 screen heights of the camera exist.
- Characters: Gerald and Wendy exist only when on or near screen. Gerald ≤ 5k triangles. Surface props only near the surface.
- One terrain material (MeshLambertMaterial, or a small custom shader that also handles lamp darkness, heat shimmer and Void phasing). One directional plus one ambient light. No shadows, no post-processing, no textures beyond one ≤ 256px canvas-generated atlas if needed.
- Pixel ratio = min(devicePixelRatio, 1.5), dropping to 1.0 automatically if frame time stays > 20ms for 2s. Antialias off when DPR > 1.
- Stop rendering while the tab is hidden.
- **Bundle:** three via ES module imports (tree-shaken). `dist` ≤ 3MB total and ≤ 30 files.

---

## 19. Stack and layout
- Vite, TypeScript (strict), three. No other runtime dependencies. Dev dependencies: vitest, @playwright/test (Chromium only), typescript, one Node zip library.
- `vite.config.ts`: `base: './'` so the build works from any iframe path.
- npm scripts: `typecheck`, `test` (vitest run), `sim`, `build`, `size` (fails over budget), `e2e`, `package` (zip), `verify` (all of these in order).
- **Debug hooks** for testing and capture, active only when `environment !== 'crazygames'`: `window.__dh.setDepth(m)`, `__dh.grant(coins)`, `__dh.triggerEvent(name)`, `__dh.spawnFind(id)`, `__dh.fillBackpack()`.

```
src/main.ts
src/config/balance.ts
src/core/        loop, event bus, rng, time, save
src/world/       grid, generation, chunks, mesher, room and find placement
src/render/      scene, camera, materials, lamp, particles
src/player/      controller, digging, lift, hazard
src/mechanics/   worms, pots, fault lines, gas, resonance, heat, void
src/input/       keyboard, mouse, touch
src/economy/     ores, mutations, upgrades, shop, offline, rebirth
src/pets/        species, abilities, eggs
src/rivals/      crews, nemesis, leaderboard model
src/events/      global-clock events, Wendy
src/content/     inspector lines, finds, fossils, rooms, notes
src/characters/  inspector, gerald, wendy
src/museum/
src/ui/          hud, panels, i18n
src/platform/    Platform interface, crazy.ts, mock.ts, ads.ts
src/audio/       singing hole, sfx
tools/sim.ts
tests/
e2e/
```

---

## 20. Verification
`npm run verify` must pass. It runs:
1. **typecheck:** zero errors.
2. **Unit tests:** ore value and mutation maths; upgrade cost curve; each §3.1 mechanic (worm boost timing, pot coin payout, fault-line chain finds the whole line, gas blast clears exactly 3×3 clamped to the diggable area and never into rival lanes, combo multiplier caps at ×5 and resets after 4s, heat fills/halves/cools, Void float and ore drift); pet abilities fire on their cooldowns and Guard absorbs one cave-in; find, fossil and room placement is deterministic and every find is reachable; Inspector rate limit (≤ 1 line per 20s) and no repeats in a session; save round-trip, migration, corrupt-save recovery and size limit; offline cap and clock rollback; event schedule determinism (same slot gives same event, no repeats); ad manager (reward only on `adFinished`, none on `adError`, midgame suppressed after a revive offer or a rewarded watch, ad buttons hidden after error or adblock); `gameplayStart`/`gameplayStop` never double-fires; mesher face counts; nemesis stays 5–15% ahead.
3. **sim:** every pacing target in §4 passes; prints the table.
4. **build + size:** within budget.
5. **e2e** (Playwright, headless Chromium, against `vite preview`):
   - boots with zero uncaught errors; canvas isn't blank (pixel-variance check)
   - hold Space 20s → depth > 5m, backpack > 0, Inspector line shown, Rubber Duck in the Journal
   - ride up → Hole Grade shown → sell → coins > 0 → buy the Pickaxe
   - reload → state restored
   - advance the clock 3h (`page.clock`) → return card shows capped offline earnings
   - force every ad call to error → game continues, no reward granted, no dead buttons
   - touch emulation at 800×450: hold-to-dig works
   - `__dh.triggerEvent('wormMigration')` → Wendy crosses and a tunnel appears in your lane
   - `__dh.setDepth()` to each layer and to Gerald's cavern → screenshot each
   - screenshots at every size listed in §15 → `screenshots/`
   - perf probe: 4× CPU throttle via CDP, 10s of digging in Stone with fault-line chains, report average and p95 JS frame time. Soft gate: average < 8ms. Headless GPU timings aren't meaningful, so report render time without failing on it.
6. **COMPLIANCE.md:** every CrazyGames rule from §13, §15, §16, §17 and §18 as a checklist line marked ✅ or ❌, with the file that implements it.

---

## 21. Deliverables
- Git repo with a commit per phase.
- `dist/` and `deepest-hole-crazygames.zip` (with `index.html` at the zip root).
- `README.md`: how to run, how to test in the CrazyGames QA Tool, and a submission checklist (switch on "Does your game save progress?", landscape orientation, controls text and a short game description for the game page that leads with Gerald and the Inspector).
- `ARCHITECTURE.md`, `DECISIONS.md`, `COMPLIANCE.md`, `QA_REPORT.md`, `screenshots/` (including one per layer and one of Gerald).
- `CONTENT.md`: every Inspector line, Weird Find, fossil set and room note in one place, so the writing can be reviewed and edited without touching code.
- `CUT_CORNERS.md`: everything stubbed, faked, simplified or below spec, ranked by player impact, with the fix for each.
- `NEXT.md`: the five highest-value post-launch updates (expected: real shared fields via a small multiplayer server, a real global leaderboard, the P2 rooms and Gerald's hats, more pets, localisation).
- A `?capture=1` URL flag that hides the HUD and frames a hero shot for cover art: the cutaway with several shafts, glowing ore, a pet, and Gerald's sleeping face filling the bottom of the frame.
- Final message: what works, the sim milestone table, perf numbers, and the top 3 risks to approval or retention.
