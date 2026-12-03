# Next: the five highest-value post-launch updates

Ranked by expected impact on retention and approval, highest first.

> **Roadmap Phase 5 built #1, #2 and #5** (and Phase 3 built #3 and the merging part of #4): the six languages ship, and the World server and its client are built and tested locally but not deployed (`server/DEPLOY.md`, `CUT_CORNERS.md` #49–#51).

1. **Real shared fields (small multiplayer server).** Replace the AI crews in your field with real players who
   joined in the last few minutes, via a tiny authoritative server (one room per field, depth + lift position
   at 2 Hz, no chat). The `LeaderboardSource` interface (`src/core/contracts.ts`) and the rival shaft renderer
   already take any depth source, so the client change is a new `RivalsApi` implementation. Keep the AI crews
   as fill when a field has fewer than 7 players, and keep their crew badges so nobody mistakes them for people.
   Impact: the "race you can watch" pillar becomes literal; biggest retention lever we have.

2. **A real global World Depth Board.** Weekly board of record depth and rebirth count, signed with the
   CrazyGames user token (`user.getUserToken`, verified server-side against the JWKS), guests excluded. One
   endpoint, one table. Impact: a long-term goal past Gerald, and a reason to sign in (cross-device saves).

3. **The P2 rooms and Gerald's hats.** Crystal Temple (rising-note puzzle that ties into the Singing Hole),
   Gerald's Snack Cupboard (~850 m) and the Abandoned Alien Pod (Void); a new hat on Gerald per rebirth,
   collected in the Museum. The templates and loot tables are already in `src/content/rooms.ts` behind
   `enabled: false`. Impact: fills the long 375–1000 m stretch where discoveries thin out.

4. **More pets and pet merging.** Four more species per egg tier and the P2 merge (3 identical → 1 starred
   pet, +50% ability strength), plus a Void-only fifth ability. Impact: the egg loop is the main coin sink
   after the first hour; merging turns duplicates from a disappointment into progress.

5. **Localisation.** The string table is already key-based (`src/ui/i18n/en.ts`) and the locale comes from
   the SDK's `user.systemInfo.locale`. Ship Spanish, Portuguese (BR), French, German, Turkish and Polish
   first (largest CrazyGames audiences), with a writer per language for the Inspector, because his deadpan
   voice is the product. Impact: most CrazyGames traffic is not English-first.
