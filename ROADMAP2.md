# Roadmap 2: the next level

A review of the live build (commit `1dd395b`, all five phases of `ROADMAP.md` built), written 4 December 2026.
It answers three questions:
- Where does the game stand?
- What would lift it further, using only work I can do and check myself?
- What would a soundtrack that grows with the game sound like?

**How this was reviewed.**
- **A live session:** I played the live page in a headless browser. A bot played 8 minutes the way a hold-to-dig player does: dig, ride up, sell, buy, hatch eggs.
- **Every layer:** I visited each layer, the Crystal Temple, Gerald and the Void with the debug hooks.
- **The sim and the docs:** I ran the pacing sim (six player profiles), and read the audio code, the spec and the 59 known shortcuts in `CUT_CORNERS.md`.

**Limits.**
- No one has heard the game. I can measure sound but not hear it.
- No human has played it yet.
- The scores below are judgement, not measurement.

## Where the game stands

| Area | 30 Nov | Now | Why |
|---|---|---|---|
| First 3 minutes | 8.5 | 9 | Dense and well taught. The first sell came at 0:36 in my run and the first egg at 0:46; six crews overtaken in 30 s. |
| Characters, writing, surprise | 8.5 | 9 | The Inspector, Wendy and Gerald, now in seven languages. |
| Look and UI | 7 | 8.5 | The lawn, shop and hatch are charming. Magma is the weak spot: repeating orange "V" cracks with no glow, lava or heat. |
| Dig feel (the 10-second loop) | 6 | 7.5 | Hits now punch, and every tool tier looks and sounds different. The input is still only "hold"; there's no decision inside a dive. |
| Trip rhythm (the 2-minute loop) | 6 | 7.5 | Shorter rides and half-value overflow fixed the worst of it. But 29% of play is surface visits (17%) and lift rides (12%) with nothing to do. |
| Long game and reasons to return | 5.5 | 8 | Work Orders, the Mother Lode race, the Temple, Gerald's finale, rebirth twists, pet merging. |
| Social and competition | 6 | 7 | The visible race works; the real board and shared fields wait for the server deploy. |
| Sound | ? | 6 | Rich effects and a "Singing Hole", but **no music at all**. The lawn, the shop and the rides are silent apart from effects, and the ore notes have nothing to sing with. |

### What I found

1. **The game has no soundtrack.**
   - There's only a quiet drone underground (`src/audio/ambient.ts`).
   - It's the biggest gap between how the game looks (warm, bright, characterful) and how it feels to sit with for an hour.
   - The audio engine is ready for one: music and ambience buses, a cave reverb, a per-layer key and mode, and pre-rendered sounds in idle time.
2. **A dive has no decisions.**
   - Holding Space is the whole input. The choices are when to ride up and where to step.
   - Proud moments (Crystal combos, fault chains, gas blasts) happen *to* you.
3. **A straight-down digger barely meets the signature mechanics.**
   - My 8-minute run dug a 1-wide shaft to 108 m and met 1 worm boost, 1 pot burst and 2 fault chains.
   - Worms and pots are about 3% and 2% of blocks, and a 1-wide shaft touches very few blocks.
   - The thing that sets the game apart ("every layer changes how you dig") is mostly missed by the most common player.
4. **Almost a third of play is waiting.**
   - Greedy sim player over 3h38: digging 60%, surface 17% (about 20 s a visit), lift 12%, walking or falling 11%.
   - `CUT_CORNERS.md` #33 and #34 already flag this.
5. **Magma is the emptiest hour.**
   - The greedy player spends 61 minutes there.
   - Visually it's the flattest layer.
   - In content, the gap between "new things" is up to 10.6 minutes, inside the 11-minute limit only because Mother Lode races fill it (#43).
6. **Small things.**
   - Once, on reaching Stone in my layer tour, the screen briefly stacked two find toasts, a Buried Room card with the Inspector, a hint and the backpack bar. It happened once, not often.
   - A hold-Space player can miss the rumble warning and lose a load in Stone at minute 7, as my bot did. That's fair, but the warning could be louder (a bigger musical cue).

## The plan: four phases I can build and verify myself

Each phase ends the way Phases 1–5 did:
- `npm run verify` green (types, tests, sim, build, size, e2e, compliance, package);
- screenshots checked;
- the perf probe in budget;
- docs updated.

What only people can check goes into `PLAYTEST.md`.

### Phase 6: The Deep Score (an adaptive soundtrack)

**Status: built, not yet heard** (`DECISIONS.md` "Roadmap Phase 6"). What changed from the plan below:
- **Tempos:** Gerald's waltz is 80 bpm, not 66, so two bars (4.5 s) are one snore; the Void runs at 60 bpm with the motif at half speed rather than in free time, so ore notes still have a grid to land on.
- **The motif's instruments:** whistle (lawn), ocarina (Topsoil, where a kalimba plays the ostinato instead of a marimba), wooden flute (Clay), electric piano (Stone and Basalt), music box (Crystal and Gerald), horn (Magma) and celesta (the Void).
- **Controls:** Music is its own HUD button (a notes icon) beside the sound toggle, not a menu: one tap, and both are saved.
- **Cost:** notes are scheduled 0.4 s ahead, not 0.3 s, and built from a queue spread over the frames before they start and over idle time; the plucked instruments are baked. The first version cost too much per frame (`DECISIONS.md` "Frame cost").
- **Size:** about 50 KB of code, not 20 KB.
- **Not built:** chords leaning toward the next layer's key (only the filters open), and a new verse of Gerald's lullaby each field (`CUT_CORNERS.md` #54, #55).

**Goal:** a lush, warm score that knows where you are and what you're doing, and grows with you from the lawn to the Void.

**Rules.**
- **Synthesised, like every other sound** (`SPEC.md` §14: no audio files). About 20 KB of code, nothing extra to download, no licensing.
- **In key with the Singing Hole.** Each place plays in its layer's key and mode.
  - Ore notes lean toward the current chord's tones and land on the beat when they're within about 60 ms of it, so your digging plays along with the band.
  - The cadence at the end of a run resolves to the chord that's playing.
- **One tune that runs through the whole game.** A four-bar motif, restated in every place:
  - whistled on the lawn and on marimba in Topsoil;
  - on bells in Stone, glass in Crystal and warm brass in Magma;
  - a slow lullaby for Gerald, and floating fragments in the Void.
  - Players should recognise it by the second layer.

**Places and their music.**

| Place | Key | Tempo | Instruments | Mood |
|---|---|---|---|---|
| Lawn and shop | C major | 100 | whistle or ocarina lead, felt piano, nylon pluck, shaker | sunny, "home" |
| Topsoil | C major | 100 | marimba ostinato, plucked bass, woodblock | bouncy, curious |
| Clay | F major | 94 | kalimba, soft pluck, warm pad, hand drum | warm, folk |
| Stone | D major | 88 | bells, felt piano, airy pad | spacious, echoing |
| Basalt | A minor | 84 | low mallet pulse, dark pad, ticking hats | mysterious, a little tense |
| Crystal Caverns | E major | 92 | glass arpeggios, choir-like pad, music box | sparkling wonder |
| Magma | Bb minor | 78 | brass swells, sub bass, big low drums | heavy, warm, heroic |
| Gerald's hall | Eb major, 3/4 | 66 | music-box lullaby, soft string pad; the snore lands on beat 1 | sleepy, tender |
| The Void | Eb suspended, free time | none | wide pads, distant celesta, choir | floating, vast |

**It reacts to what you do.** Each place has four layers, faded in and out on bar lines:

| Level | Adds | When |
|---|---|---|
| 0 Breath | pads and a soft bass note | always, in that place; at the shop and in menus |
| 1 Pulse | bassline and ostinato | while you dig |
| 2 Groove | soft percussion and a counter-melody | about 20 s of steady digging, a fault chain, a gas blast, a Crystal combo of ×3 or more, or a rival within 5 m |
| 3 Peak | the motif and the full kit | Gold Rush, the Mother Lode race, a ×5 combo, and Dig Fever (Phase 7) |

It steps down one level after about 8 s without digging.

**Cues for every moment:**
- **Lift ride:** a rising sweep going up, a falling one going down, landing on the next place's first bar.
- **Rumble:** the band drops out to a heartbeat and a rising tension note. Escaping resolves it; a cave-in gets a sad, comic tuba.
- **Events:**
  - Wendy brings a wobbly tuba bassline.
  - Gold Rush swings.
  - Crystal Rain adds a glass shimmer.
- **Big moments:** the rebirth cinematic plays the full motif, and the finale and certificates get flourishes.
- **Ducking:** the music dips under the big stings (new layer, hatch, record sell) so they stay the moment.

**It changes as you go deeper:**
- **Down:** a new key, tempo, instruments and mood in every layer, from bright and bouncy at the top, through spacious and glassy, to heavy and warm, then floating in the Void.
- **Within a layer:** as you near the next layer, the filter opens and the chords lean toward the next key. Crossing plays the layer sting, and the new theme starts on the next bar.
- **Over time:** seeded variation (arpeggio patterns, voicings, fills, A/B sections), so a phrase never repeats exactly. After about 3 minutes in one place the arrangement thins out for a phrase, so it never wears you down.
- **Across rebirths:** each new field adds something: a counter-melody instrument, a brighter lawn key, a new verse of Gerald's lullaby.

**Controls:**
- The sound button gets a small menu with Music on/off and Sounds on/off, both saved.
- CrazyGames' mute and ads still silence everything, as now.

**Lush on a budget:**
- **Sound design:** detuned oscillator stacks through slowly moving filters, stereo spread, and chorus on the pads. A longer "hall" reverb for music only; effects keep the cave reverb.
- **Instruments:** felt piano, soft FM electric piano, kalimba, music box, glass bells, choir-like pads, warm brass and sub bass.
- **Cost:** music gets its own voice budget, separate from the effects' 24 voices. It's scheduled 0.3 s ahead from the game loop with no allocations.
- **Slow devices:** a lighter mix (fewer layers, no chorus) when the frame-time guard has dropped the resolution.

**Done when:**
- Unit tests cover the score logic: harmony, layers, scheduling and transitions.
- `tools/music.mjs` renders every place at every level in Chromium and checks loudness, peaks, low-end balance and silence. It writes WAV previews to `audio-previews/` (not shipped) **so you can listen before anything goes live**.
- The 4× CPU-throttle perf probe and the size budget still pass.
- The human check is a listening pass added to `PLAYTEST.md`: speakers and headphones, 20 minutes, "would you turn it off?".

**Size:** L. It's the biggest phase, and the one you asked for, so it goes first.

### Phase 7: Dig Fever, and more of each layer on your path

**Status: built, not yet played** (`DECISIONS.md` "Roadmap Phase 7"). What changed from the plan below:
- **Fever ore fills the backpack.** Letting it ride free made the greedy player 25–35% deeper per hour, past every depth window; counted, firing on an empty backpack is part of the decision.
- **Harder rock:** to keep the milestones in their windows, rock from Stone down is about 1.5 times harder and a few prices moved.
- **The pet ability is the Digger's:** Digger pets fill the meter up to 60% faster, rather than a new ability.
- **The path:** a worm, pot or gas pocket in every lane column every 10, 12 and 16 rows, the random roll 1.1–1.25 times as likely in the lane, 2.6 times the fault lines in Stone and 1.25 times the crystal clusters. A hold-dig player meets each layer's mechanic every 23–42 s in the sim, against 81–122 s before.
- **Robustness:** every check passes on the sim's default seed; over six seeds, 31 of 42 profile runs pass, against 40 of 42 for Phase 6 (`CUT_CORNERS.md` #59).

**Goal:** a decision and a power spike inside every dive, and every layer's mechanic met by the player who just holds dig.

**Dig Fever.**
- **The meter:** it fills as you break blocks, faster from ore, chains, blasts and combos. It's full after about 60–90 s of digging.
- **Firing it:** press F, or tap the big button that appears when it's full. You get 8 seconds of:
  - four times the dig power;
  - every break also cracks the blocks either side (a 3-wide tunnel);
  - double ore value;
  - gems flying to you, a camera punch, and the score jumping to Peak with a drum fill.
- **The decision is when to fire it:** a hard row, the Mother Lode race, the Temple, or to retake a place on the Depth Board.
- **The rest of the game hooks in:**
  - The Inspector gets lines ("Fever is not an approved digging posture").
  - Work Orders get "Fire Dig Fever 3 times".
  - One pet ability fills it faster.

**More of each layer on your path.**
- Worms, pots, fault lines, gas pockets and crystal clusters cluster a little more around the centre of your lane, where a straight-down digger goes.
- The world stays deterministic and the same for everyone.
- **Target:** a hold-dig player meets each layer's mechanic at least every 30–45 s instead of every few minutes. The sim gains a counter for it.

**Pacing:** the sim models Fever the way a greedy player would fire it (when full), and balance is retuned so every milestone stays in its window.

**Done when:**
- The sim passes with Fever on, and the new "mechanic met" target passes for every profile.
- Unit and e2e tests cover the meter, firing, both inputs, saving and the Peak cue.
- The perf probe holds during Fever (the worst case for particles and chunk rebuilds).

**Size:** M.

### Phase 8: Less waiting, more playing

**Status: built, not yet played** (`DECISIONS.md` "Roadmap Phase 8"). What changed from the plan below:
- **The visit model is about 8 s:** the sim prices a visit at 7 s beyond what it times itself (the big stamp, purchases past the first); its mean visit, pet hatches aside, is 7.8–9.2 s for the checked profiles (5.6–6.1 s for the pure hold-Space players). The e2e test measures the game's own part, from calling the lift at 12 m to the hub on screen, at 5.0–5.2 s.
- **Skip and the catch never share the screen:** the rewarded Skip shows for the first 3 s of a ride up at most, the catch opens after it, and a catch press drops the offer.
- **Dig Fever starts after the third trip** (was the first): with shorter visits the opening came half a minute sooner, and the greedy player's first egg fell under its 4-minute floor.
- **Rival cages:** one crew next door rides up beside you on a ride of 2.5 s or more and waves or shakes a fist, judged against the depth board as the cages come level.
- **Pacing:** control time is 75.0–83.3% for every checked profile (floor 75%, was 60%): 10–16% of play is on the surface and 7–9% on rides without a catch, against 29% before. Every SPEC §4 window holds on the canonical seed, and the Ride Catch pays 1.8–3.0% of earnings. Over six seeds 24 of 42 profile runs pass every check (Phase 7: 31), and the Laser costs 224M, about an hour of Void earnings, so the greedy player still meets Gerald after 3 h (`CUT_CORNERS.md` #62).

**Goal:** turn the 29% of play spent on surface visits and rides into play, or cut it.

- **Quicker surface visits:**
  - Ore sells automatically on arrival, with the coin shower.
  - The full grade stamp shows only for a new grade or a record (otherwise a short stamp in the corner).
  - The shop opens on the best buy, with one-tap "Buy and ride down".
  - **Target:** about 20 s a visit down to about 8 s.
- **Ride Catch:**
  - On rides up, 2–3 glinting gems or coin bags drift through the shaft. Press Space or tap as one crosses the cage to grab it: a small bonus, and a pluck in the score's key. A perfect catch gives a little more.
  - Optional and never needed, but a 6–10 s ride becomes a tiny skill moment.
  - Rival cages pass with their crews waving or shaking a fist, depending on who's ahead.
- **Pacing:** the sim gets the new surface time and the catch bonus. Its floor for time in control goes from 60% to 75%.

**Done when** the sim's time in control is at least 75% for every profile and the milestones hold; e2e covers auto-sell, the short stamp and a catch.

**Size:** M.

### Phase 9: The Magma makeover

**Goal:** make the longest layer the most dramatic one.

**Look:**
- glowing lava veins in the terrain shader instead of repeated cracks, pulsing slowly;
- embers drifting up, and heat shimmer that grows with depth;
- lava falls on the back wall;
- frost geodes that glow blue.

**Two set pieces in 600–850 m:**
- **The Lost Forge** (a Buried Room at about 720 m). An old forge with an anvil, where you temper your tool once for a permanent dig-power bonus on that tier, with an Inspector scene.
- **The Salamander.** A glowing creature crawls through the rock for 20 s about every 6 minutes in Magma, leaving fire-opal ore behind it. Chase it and dig its trail.

**Done when:**
- Screenshots in every Magma situation are approved (by me first, then you).
- The perf probe holds (embers and lava falls are the risk).
- The sim's "something new" check passes at 10 minutes, back to the roadmap's figure, with the Mother Lode races turned off.

**Size:** M.

## What only you (or players) can do
- **Listen.** I'll measure the soundtrack carefully and give you WAV previews, but only ears can say it's lovely.
- **Playtests.** The `PLAYTEST.md` sessions for Phases 1–5, then for these.
- **Native review of the translations.** New strings from these phases get AI translations first, like Phase 5.
- **Deploy the World server and submit to CrazyGames** (`server/DEPLOY.md`, the `README.md` checklist).
