/**
 * Lane E. RivalsApi + LeaderboardSource: 7 AI crews, the nemesis, the World Depth Board (SPEC §8).
 *
 *  - Crews sit in RIVAL_LANES order (state.rivals arrays are indexed by rival 0..6). crewIds maps a
 *    rival to its CREWS entry (badge, colour, name). They are computer crews with badges: no online
 *    dots, no chat, no usernames, ever.
 *  - Depth = expectedDepth(tau) x skill (0.6..1.15), where tau is the crew's own play clock: it runs
 *    with the fixed step at a smoothly noisy rate (holes never get shallower) and, after rebirth,
 *    faster by (1 + rebirth bonus) so Field #N crews match the new multiplier.
 *  - Pace anchor (QA R2-14): "your expected progress" is anchored to YOU. The shared curve clock
 *    runs at max(real time, the curve time where the expected curve reaches your hole), the latter
 *    eased over paceAnchorLagS so it never jumps. A greedy-pace player sees the old behaviour; a
 *    fast digger keeps the crews near skill x their depth, so 2-3 rows keep swapping.
 *  - The nemesis (lane 2 or 4, adjacent to yours) tracks YOUR hole depth 5–15% ahead (nemesis.ts).
 *  - Offline: crews advance for min(away, offline cap) x offlineRate, but by at most your own
 *    expected progress in that time (x skill), never past your depth x (1 + offlineMaxLeadFrac)
 *    + offlineMaxLeadM (QA R1-24), and toward their own target (your depth x (1 + offlineLeadFrac)
 *    + offlineLeadM) x skill +/- seeded noise (QA R2-13). A crew that would land between you and the
 *    nemesis stops just behind you, and at most offlineMaxPassers crews pass you, so the nemesis
 *    stays the first crew just ahead; advanceOffline() returns the names of crews that passed you.
 *  - Overtakes compare whole metres (as the board shows them): 'rival:overtake' (+ a small coin
 *    bonus when you pass a crew), rate-limited per crew and globally so the toasts stay readable.
 *    They are checked at 5 Hz (RIVAL_TUNING.overtakeCheckEveryS), not every step (QA R1-11).
 *  - Player hole depth = state.fieldMaxDepth (riding up to sell never drops you down the board).
 *  - Roadmap Phase 5 (lane W), shared fields (ctx.online, its own flag): real players of your room
 *    take rival lanes, nearest yours first, never the nemesis's lane. That lane's board row shows
 *    their CrazyGames username (or "Guest 1234") without a crew badge, and its shaft their depth
 *    (eased between the 2 Hz updates) and lift. AI crews keep every other lane and their badges,
 *    and keep advancing underneath, so a lane a player leaves goes back to its crew. The nemesis is
 *    always an AI crew: it exists to stay 5-15% ahead of YOU (SPEC §8), it races you to the Mother
 *    Lode and "takes" the geode when you lose; a real person can do neither, and the race would
 *    tell a lie about someone real. Overtakes count real players like crews. Offline catch-up is AI
 *    only (nobody is in your room while you are away).
 * Allocation-free per step; rows() reuses its 8 row objects (read them, don't keep them).
 */
import { BALANCE } from '../config/balance';
import type { Ctx } from '../core/context';
import type { BoardRow, OnlinePeer, PlatformUser, RivalsApi } from '../core/contracts';
import type { GameEvents } from '../core/events';
import { PLAYER_LANE, RIVAL_LANES, fieldSeed } from '../core/field';
import { hash01, hash1 } from '../core/rng';
import type { RivalState } from '../core/state';
import { t } from '../ui/i18n';
import { CREWS } from './crews';
import { expectedDepth, expectedTime } from './curve';
import { nemesisLead, nemesisStep, type NemesisTuning } from './nemesis';
import { createRivalRender, type RivalRender } from './render';

/** Rival tunables (values in BALANCE.rivals; alias kept for existing imports). */
export const RIVAL_TUNING = {
  /** Crew dig-rate noise: rate = 1 + noiseRate x n, n in [-1, 1]. */
  noiseRate: BALANCE.rivals.noiseRate,
  /** Offline: crews advance at this fraction of the time away (capped by your offline cap). */
  offlineRate: BALANCE.rivals.offlineRate,
  /** Nemesis absolute lead in the first metres. */
  nemesisMinLeadM: BALANCE.rivals.nemesisMinLeadM,
  nemesisMaxLeadM: BALANCE.rivals.nemesisMaxLeadM,
  nemesisLeadPeriodS: BALANCE.rivals.nemesisLeadPeriodS,
  /** Same crew can't swap places with you again for this long (game s). */
  overtakeCrewCooldownS: BALANCE.rivals.overtakeCrewCooldownS,
  /** At most one overtake toast per this many game seconds. */
  overtakeGapS: BALANCE.rivals.overtakeGapS,
  /** Passing the same crew again this soon pays only the minimum bonus (game s, QA R2-14). */
  overtakeBonusCrewCooldownS: BALANCE.rivals.overtakeBonusCrewCooldownS,
  /** Crews start a field this far into their curve (s): already digging when you spawn. */
  startTauS: BALANCE.rivals.startTauS,
  /** Overtakes are checked at this period (5 Hz), not every step (QA R1-11). */
  overtakeCheckEveryS: 0.2,
  /** Pace anchor time constant (s, QA R2-14). */
  paceAnchorLagS: BALANCE.rivals.paceAnchorLagS,
  /** Board colour of your row. */
  playerColor: 0xffd24a,
} as const;

export interface RivalsImpl extends RivalsApi {
  /** Render-frame hook for the rival shafts (main may call it; otherwise update() drives them). */
  frame(dt: number): void;
  crewIdOf(i: number): number;
  skillOf(i: number): number;
  /** Your hole depth as the board sees it (m). */
  playerDepth(): number;
  /** Crew i is ahead of you on the board. */
  isAhead(i: number): boolean;
  readonly renderer: RivalRender | null;
}

const N = RIVAL_LANES.length;

function adjacentRivals(): number[] {
  const out: number[] = [];
  for (let i = 0; i < N; i++) if (Math.abs(RIVAL_LANES[i] - PLAYER_LANE) === 1) out.push(i);
  return out;
}
/** Rival indices whose lane touches yours (lanes 2 and 4 -> rivals 2 and 3). */
export const ADJACENT_RIVALS: readonly number[] = adjacentRivals();

/**
 * Roadmap Phase 5 (lane W): the order real players take rival lanes, nearest yours first (the
 * left one first on a tie): the race next door is the one you watch.
 */
export const PEER_FILL_ORDER: readonly number[] = Array.from({ length: N }, (_, i) => i).sort(
  (a, b) => Math.abs(RIVAL_LANES[a] - PLAYER_LANE) - Math.abs(RIVAL_LANES[b] - PLAYER_LANE) || a - b,
);

function finiteArr(a: unknown, n: number): a is number[] {
  if (!Array.isArray(a) || a.length !== n) return false;
  for (let i = 0; i < n; i++) if (typeof a[i] !== 'number' || !Number.isFinite(a[i])) return false;
  return true;
}

function validRivals(r: RivalState): boolean {
  if (!finiteArr(r.depths, N) || !finiteArr(r.skills, N) || !finiteArr(r.crewIds, N)) return false;
  if (ADJACENT_RIVALS.indexOf(r.nemesis) < 0) return false;
  const seen = new Array<boolean>(CREWS.length).fill(false);
  for (let i = 0; i < N; i++) {
    const c = r.crewIds[i];
    if (c < 0 || c >= CREWS.length || c !== Math.floor(c) || seen[c]) return false;
    seen[c] = true;
  }
  return true;
}

/** Deterministic crews for a field: same for every player (seed = fieldSeed(field)). */
export function initRivalField(r: RivalState, fieldNumber: number, playerDepth: number, nowMs: number, b = { skillMin: 0.6, skillMax: 1.15 }): void {
  const seed = r.seed >>> 0;
  const nemesis = ADJACENT_RIVALS[hash1(seed, 11) % ADJACENT_RIVALS.length];
  // Crew order: Fisher-Yates by hash. Field 1's nemesis is Mole Patrol (the Inspector's sample line).
  const ids: number[] = [];
  for (let i = 0; i < N; i++) ids.push(i % CREWS.length);
  for (let i = N - 1; i > 0; i--) {
    const j = hash1(seed, 100 + i) % (i + 1);
    const tmp = ids[i];
    ids[i] = ids[j];
    ids[j] = tmp;
  }
  if (fieldNumber <= 1) {
    const at = ids.indexOf(0);
    ids[at] = ids[nemesis];
    ids[nemesis] = 0;
  }
  // Skills: stratified across [min, max] (someone is always faster than an average player,
  // someone slower), lightly jittered, dealt out by a second shuffle.
  const order: number[] = [];
  for (let i = 0; i < N; i++) order.push(i);
  for (let i = N - 1; i > 0; i--) {
    const j = hash1(seed, 200 + i) % (i + 1);
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }
  const skills: number[] = new Array(N).fill(1);
  const span = b.skillMax - b.skillMin;
  for (let k = 0; k < N; k++) {
    const base = b.skillMin + (span * k) / (N - 1);
    const jit = (hash01(seed, k, 300, 7) - 0.5) * 0.05;
    skills[order[k]] = Math.round(Math.min(b.skillMax, Math.max(b.skillMin, base + jit)) * 1000) / 1000;
  }
  skills[nemesis] = 1;
  const depths: number[] = new Array(N).fill(0);
  const [t0, t1] = RIVAL_TUNING.startTauS;
  for (let i = 0; i < N; i++) {
    if (i === nemesis) continue;
    const tau = t0 + hash01(seed, i, 400, 9) * (t1 - t0);
    depths[i] = Math.round(expectedDepth(tau) * skills[i] * 100) / 100;
  }
  depths[nemesis] = Math.round((playerDepth + (RIVAL_TUNING.nemesisMinLeadM + RIVAL_TUNING.nemesisMaxLeadM) * 0.5) * 100) / 100;
  r.nemesis = nemesis;
  r.crewIds = ids;
  r.skills = skills;
  r.depths = depths;
  r.lastUpdate = nowMs;
}

export function createRivals(ctx: Ctx, opts: { render?: boolean } = {}): RivalsImpl {
  const B = ctx.balance.rivals;
  const T = RIVAL_TUNING;
  const tuning: NemesisTuning = {
    leadMin: B.nemesisLeadMin,
    leadMax: B.nemesisLeadMax,
    lagS: B.nemesisLagS,
    minLeadM: T.nemesisMinLeadM,
    maxLeadM: T.nemesisMaxLeadM,
    leadPeriodS: T.nemesisLeadPeriodS,
  };

  const tau = new Float64Array(N);
  const w1 = new Float64Array(N);
  const w2 = new Float64Array(N);
  const ph1 = new Float64Array(N);
  const ph2 = new Float64Array(N);
  const ahead = new Uint8Array(N);
  const lastOvertakeS = new Float64Array(N);
  /** When you last earned the full pass bonus on each crew (game s, QA R2-14). */
  const lastBonusS = new Float64Array(N);
  let lastAnyOvertakeS = -1e9;
  let leadPhase = 0;
  /** Seconds of rival simulation this session (noise, lead drift, overtake spacing). */
  let simS = 0;
  /** Seconds since the last overtake check (checked at 5 Hz, QA R1-11). */
  let overtakeAcc = 0;
  /**
   * Pace anchor (QA R2-14). anchorTau eases toward expectedTime(your hole); paceTau is the shared
   * curve clock = max(paceTau + real time, anchorTau). Crews advance by paceTau's increments, so only
   * differences matter and both restart at your curve time on every (re)sync: never a jump.
   */
  let anchorTau = 0;
  let paceTau = 0;
  const offBefore = new Float64Array(N);
  const offStart = new Float64Array(N);
  const offTarget = new Float64Array(N);
  const offDone = new Uint8Array(N);
  /** Crew i was ahead of you on the board before the offline advance (offBefore = floored depth). */
  const wasAhead = (i: number, p: number): boolean => offBefore[i] > p || (offBefore[i] === p && ahead[i] === 1);
  let bound: RivalState | null = null;
  const names: string[] = new Array<string>(N).fill('');
  let userName = '';
  let userAvatar: string | null = null;

  const rowObjs: BoardRow[] = [];
  for (let i = 0; i <= N; i++) {
    rowObjs.push({ id: i - 1, name: '', avatarUrl: null, depth: 0, isPlayer: i === 0, isNemesis: false, color: 0xffffff, lane: 0, rebirths: 0 });
  }
  const rowsOut: BoardRow[] = rowObjs.slice();
  const overtakeEv: GameEvents['rival:overtake'] = { crewId: 0, byPlayer: false, bonus: 0 };

  // ---- Roadmap Phase 5 (lane W): real players in rival lanes (shared fields) ----
  /** Per lane: the ctx.online.peers() slot of the real player there, or -1 (the AI crew). */
  const peerSlot = new Int8Array(N).fill(-1);
  /** Per lane: that player's key (a slot reused by someone else is a different player). */
  const peerKey = new Float64Array(N);
  /** Per lane: the player's depth as shown (eased toward the 2 Hz updates). */
  const peerShown = new Float64Array(N);
  const peerColor = ctx.balance.online ? ctx.balance.online.peerColor : 0xffc531;

  function peerList(): readonly OnlinePeer[] | null {
    const o = ctx.online;
    return o && o.sharedFields ? o.peers() : null;
  }

  /** The real player in lane i, or null (an AI crew holds it). */
  function peerOf(i: number): OnlinePeer | null {
    const s = peerSlot[i];
    if (s < 0) return null;
    const list = peerList();
    const p = list ? list[s] : undefined;
    return p && p.active && p.key === peerKey[i] ? p : null;
  }

  /** Lane i's depth: the real player's (shown) or the crew's. */
  function effDepth(i: number, r: RivalState): number {
    if (peerSlot[i] >= 0 && peerOf(i)) return peerShown[i];
    const d = r.depths[i];
    return typeof d === 'number' ? d : 0;
  }

  /** A lane changed hands: no overtake for the swap itself (the ahead flag restarts silently). */
  function restartAhead(i: number, r: RivalState): void {
    ahead[i] = Math.floor(effDepth(i, r)) > playerDepth() ? 1 : 0;
    lastOvertakeS[i] = simS;
  }

  function releasePeers(): void {
    peerSlot.fill(-1);
    peerKey.fill(0);
  }

  /** Match lanes to the room's players: drop the ones gone, seat the new ones. Zero allocation. */
  function syncPeers(r: RivalState): void {
    const list = peerList();
    for (let i = 0; i < N; i++) {
      if (peerSlot[i] < 0) continue;
      if (!list || i === r.nemesis || !peerOf(i)) {
        peerSlot[i] = -1;
        peerKey[i] = 0;
        restartAhead(i, r);
      }
    }
    if (!list) return;
    for (let s = 0; s < list.length && s < 127; s++) {
      const p = list[s];
      if (!p.active) continue;
      let seated = false;
      for (let i = 0; i < N; i++) {
        if (peerSlot[i] === s && peerKey[i] === p.key) {
          seated = true;
          break;
        }
      }
      if (seated) continue;
      for (let k = 0; k < PEER_FILL_ORDER.length; k++) {
        const i = PEER_FILL_ORDER[k];
        if (i === r.nemesis || peerSlot[i] >= 0) continue;
        peerSlot[i] = s;
        peerKey[i] = p.key;
        peerShown[i] = p.depth;
        restartAhead(i, r);
        break;
      }
    }
  }

  /** Ease the shown depths toward the players' confirmed depths (render frames, or steps in tests). */
  function easePeers(dt: number): void {
    if (!(dt > 0)) return;
    const lag = ctx.balance.online ? ctx.balance.online.peerEaseS : 0.45;
    const k = lag > 0 ? 1 - Math.exp(-dt / lag) : 1;
    for (let i = 0; i < N; i++) {
      if (peerSlot[i] < 0) continue;
      const p = peerOf(i);
      if (!p) continue;
      peerShown[i] += (p.depth - peerShown[i]) * k;
      if (Math.abs(p.depth - peerShown[i]) < 0.01) peerShown[i] = p.depth;
    }
  }

  const renderer: RivalRender | null =
    opts.render === false
      ? null
      : createRivalRender(ctx, {
          depthOf: (i) => depthOf(i),
          crewIdOf: (i) => crewIdOf(i),
          isReal: (i) => peerSlot[i] >= 0 && peerOf(i) !== null,
          peerLift: (i, out) => {
            const p = peerSlot[i] >= 0 ? peerOf(i) : null;
            if (!p) return false;
            out.phase = p.liftPhase;
            const ride = p.liftPhase === 1 || p.liftPhase === 3;
            // Carry the ride on between updates (the cage keeps moving at the rider's pace).
            const u = ride ? p.liftT + Math.max(0, ctx.clock.now() - p.at) / 1000 / (p.liftRideS > 0 ? p.liftRideS : 1) : 0;
            out.u = u < 0 ? 0 : u > 1 ? 1 : u;
            return true;
          },
        });
  let framesDriven = false;

  function playerDepth(): number {
    const d = ctx.state.fieldMaxDepth;
    return typeof d === 'number' && Number.isFinite(d) && d > 0 ? d : 0;
  }

  function fieldMult(): number {
    const n = ctx.state.rebirths;
    return 1 + ctx.balance.rebirth.valueBonusPerRebirth * (typeof n === 'number' && n > 0 ? n : 0);
  }

  /** Make sure ctx.state.rivals is a valid field and our caches match it (state may be replaced). */
  function ensure(): RivalState {
    const st = ctx.state;
    let r = st.rivals;
    if (!r) {
      r = st.rivals = { seed: fieldSeed(st.fieldNumber || 1), depths: [], skills: [], nemesis: -1, crewIds: [], lastUpdate: ctx.clock.now() };
    }
    if (r !== bound) {
      if (!validRivals(r)) {
        if (!(typeof r.seed === 'number' && Number.isFinite(r.seed))) r.seed = fieldSeed(st.fieldNumber || 1);
        initRivalField(r, st.fieldNumber || 1, playerDepth(), ctx.clock.now(), B);
      }
      sync(r);
      bound = r;
    }
    return r;
  }

  function sync(r: RivalState): void {
    const seed = r.seed >>> 0;
    const p = playerDepth();
    for (let i = 0; i < N; i++) {
      const s = r.skills[i] > 0 ? r.skills[i] : 1;
      tau[i] = expectedTime(r.depths[i] / s);
      // Two slow sines per crew: periods ~50-140 s and ~20-45 s.
      w1[i] = (Math.PI * 2) / (50 + hash01(seed, i, 500, 1) * 90);
      w2[i] = (Math.PI * 2) / (20 + hash01(seed, i, 501, 2) * 25);
      ph1[i] = hash01(seed, i, 502, 3) * Math.PI * 2;
      ph2[i] = hash01(seed, i, 503, 4) * Math.PI * 2;
      ahead[i] = Math.floor(r.depths[i]) > p || (i === r.nemesis && r.depths[i] > p) ? 1 : 0;
      lastOvertakeS[i] = -1e9;
      lastBonusS[i] = -1e9;
      const crew = CREWS[r.crewIds[i]] ?? CREWS[i % CREWS.length];
      names[i] = t('crew.' + crew.key);
    }
    leadPhase = hash01(seed, 0, 600, 5) * Math.PI * 2;
    anchorTau = paceTau = expectedTime(p);
    // Real players are seated again against the new crews (lane W).
    releasePeers();
    if (renderer) renderer.onField();
  }

  function depthOf(i: number): number {
    return effDepth(i, ensure());
  }

  function crewIdOf(i: number): number {
    const r = ensure();
    const c = r.crewIds[i];
    return typeof c === 'number' ? c : i;
  }

  function overtakeBonus(): number {
    let rate = 0;
    try {
      rate = ctx.economy ? ctx.economy.earningRatePerS() : 0;
    } catch {
      rate = 0;
    }
    if (!Number.isFinite(rate) || rate < 0) rate = 0;
    return Math.max(B.overtakeBonusMin, Math.round(rate * 60 * B.overtakeBonusCoinsFrac));
  }

  function detectOvertakes(r: RivalState, p: number, now: number): void {
    for (let i = 0; i < N; i++) {
      const d = Math.floor(effDepth(i, r));
      let flip = 0;
      if (ahead[i] && d < p) flip = -1; // you passed them
      else if (!ahead[i] && d > p) flip = 1; // they passed you
      if (flip === 0) continue;
      if (now - lastOvertakeS[i] < T.overtakeCrewCooldownS || now - lastAnyOvertakeS < T.overtakeGapS) continue;
      ahead[i] = flip > 0 ? 1 : 0;
      lastOvertakeS[i] = now;
      lastAnyOvertakeS = now;
      // A close race swaps rows often (QA R2-14): the full bonus once per crew per cooldown.
      let bonus = 0;
      if (flip < 0) {
        const full = now - lastBonusS[i] >= T.overtakeBonusCrewCooldownS;
        bonus = full ? overtakeBonus() : B.overtakeBonusMin;
        if (full) lastBonusS[i] = now;
      }
      if (bonus > 0 && ctx.economy) ctx.economy.addCoins(bonus, 'overtake');
      overtakeEv.crewId = i;
      overtakeEv.byPlayer = flip < 0;
      overtakeEv.bonus = bonus;
      ctx.bus.emit('rival:overtake', overtakeEv);
      return; // one per step
    }
  }

  /**
   * Curve seconds the crews advance this step (QA R2-14): real time (x the Field #N multiplier),
   * or more while your hole runs ahead of the expected curve. anchorTau eases toward the curve time
   * of your hole and never moves back; paceTau = max(paceTau + real time, anchorTau).
   */
  function paceStep(p: number, dt: number): number {
    if (!(dt > 0)) return 0;
    const base = dt * fieldMult();
    const target = expectedTime(p);
    if (target > anchorTau) {
      const lag = T.paceAnchorLagS;
      anchorTau += (target - anchorTau) * (lag > 0 ? 1 - Math.exp(-dt / lag) : 1);
    }
    const next = Math.max(paceTau + base, anchorTau);
    const step = next - paceTau;
    paceTau = next;
    return step;
  }

  function advanceCrews(r: RivalState, dtTau: number, noisy: boolean, timeS: number): void {
    for (let i = 0; i < N; i++) {
      if (i === r.nemesis) continue;
      let rate = 1;
      if (noisy) rate = 1 + T.noiseRate * (0.6 * Math.sin(timeS * w1[i] + ph1[i]) + 0.4 * Math.sin(timeS * w2[i] + ph2[i]));
      tau[i] += dtTau * rate;
      const d = expectedDepth(tau[i]) * r.skills[i];
      if (d > r.depths[i]) r.depths[i] = d;
    }
  }

  ctx.bus.on('rebirth:done', (p) => {
    // Safety net if newField() ran before the field number moved on.
    const r = ctx.state.rivals;
    if (r && r.seed !== fieldSeed(p.fieldNumber)) api.newField();
  });

  // Roadmap Phase 3 Mother Lode: the nemesis that takes the geode goes a few metres deeper on the
  // board. Its step never makes a hole shallower, so the lead holds until you catch up.
  ctx.bus.on('lode:ended', (p) => {
    if (p.byPlayer) return;
    const r = ensure();
    const nem = r.nemesis;
    if (nem < 0 || nem >= r.depths.length) return;
    const bonus = ctx.balance.p2.lode.nemesisBonusM;
    if (bonus > 0) r.depths[nem] += bonus;
  });

  const api: RivalsImpl = {
    update(dt: number): void {
      const r = ensure();
      syncPeers(r);
      if (!framesDriven) easePeers(dt);
      const p = playerDepth();
      if (dt > 0) simS += dt;
      const gs = simS;
      advanceCrews(r, paceStep(p, dt), true, gs);
      const nem = r.nemesis;
      r.depths[nem] = nemesisStep(r.depths[nem], p, nemesisLead(gs, leadPhase, tuning), dt, tuning);
      r.lastUpdate = ctx.clock.now();
      // Overtakes at 5 Hz (QA R1-11): the ahead flags flip once per pass whenever it is checked,
      // so each pass still fires exactly once, at most one check period late.
      if (dt > 0) overtakeAcc += dt;
      if (overtakeAcc >= T.overtakeCheckEveryS - 1e-9) {
        overtakeAcc -= T.overtakeCheckEveryS;
        if (overtakeAcc < 0 || overtakeAcc >= T.overtakeCheckEveryS) overtakeAcc = 0;
        detectOvertakes(r, p, gs);
      }
      if (renderer && !framesDriven) renderer.update(dt);
    },

    frame(dt: number): void {
      framesDriven = true;
      // Lanes follow the room in real time, also while the game is paused under a panel.
      syncPeers(ensure());
      easePeers(dt);
      if (renderer) renderer.update(dt);
    },

    rows(): readonly BoardRow[] {
      const r = ensure();
      const st = ctx.state;
      const me = rowObjs[0];
      me.id = -1;
      me.name = userName || t('board.you');
      me.avatarUrl = userName ? userAvatar : null;
      me.depth = playerDepth();
      me.isPlayer = true;
      me.isNemesis = false;
      me.color = T.playerColor;
      me.lane = PLAYER_LANE;
      me.rebirths = st.rebirths || 0;
      for (let i = 0; i < N; i++) {
        const row = rowObjs[i + 1];
        const crew = CREWS[r.crewIds[i]] ?? CREWS[i % CREWS.length];
        const peer = peerSlot[i] >= 0 ? peerOf(i) : null;
        row.id = i;
        row.avatarUrl = null;
        row.isPlayer = false;
        row.lane = RIVAL_LANES[i];
        if (peer) {
          // A real player (lane W): their name, no crew badge, never the nemesis.
          row.name = peer.name;
          row.depth = Math.floor(peerShown[i]);
          row.isNemesis = false;
          row.color = peerColor;
          row.rebirths = peer.rebirths;
          row.real = true;
        } else {
          row.name = names[i];
          row.depth = Math.floor(r.depths[i]);
          row.isNemesis = i === r.nemesis;
          row.color = crew.color;
          row.rebirths = 0;
          row.real = false;
        }
      }
      // Insertion sort (8 rows, zero alloc): deeper first; on a tie the one that got there first.
      for (let a = 1; a < rowsOut.length; a++) {
        const x = rowsOut[a];
        let b = a - 1;
        while (b >= 0 && before(x, rowsOut[b])) {
          rowsOut[b + 1] = rowsOut[b];
          b--;
        }
        rowsOut[b + 1] = x;
      }
      return rowsOut;
    },

    depthOf,
    crewIdOf,

    laneOf(i: number): number {
      return RIVAL_LANES[i] ?? 0;
    },

    nameOf(i: number): string {
      ensure();
      const peer = peerSlot[i] >= 0 ? peerOf(i) : null;
      return peer ? peer.name : (names[i] ?? '');
    },

    get nemesis(): number {
      return ensure().nemesis;
    },

    skillOf(i: number): number {
      return ensure().skills[i] ?? 1;
    },

    isAhead(i: number): boolean {
      ensure();
      return ahead[i] === 1;
    },

    playerDepth,

    advanceOffline(awayS: number): string[] {
      const r = ensure();
      const out: string[] = [];
      if (!(awayS > 0) || !Number.isFinite(awayS)) return out;
      let cap = 7200;
      try {
        const c = ctx.economy ? ctx.economy.offlineCapS() : cap;
        if (Number.isFinite(c) && c > 0) cap = c;
      } catch {
        /* default cap */
      }
      const eff = Math.min(awayS, cap) * T.offlineRate;
      const p = playerDepth();
      for (let i = 0; i < N; i++) {
        offBefore[i] = Math.floor(r.depths[i]);
        offStart[i] = r.depths[i];
      }
      advanceCrews(r, eff * fieldMult(), false, 0);
      const nem = r.nemesis;
      r.depths[nem] = nemesisStep(r.depths[nem], p, nemesisLead(simS, leadPhase, tuning), eff, tuning);
      // QA R1-24: the race must still look winnable on return. A crew gains at most what YOU
      // would have dug in that time (your expected progress x its skill), and never ends up past
      // the lead cap over your hole; crews already deeper keep their depth.
      // QA R2-13: each crew heads for its own target, (your depth x (1 + offlineLeadFrac) +
      // offlineLeadM) x its skill, +/- a few seeded metres, so returning players see a spread board
      // (not a tie at the cap) where only the strongest crews got past.
      const tauP = expectedTime(p);
      const yourGain = expectedDepth(tauP + eff * fieldMult()) - expectedDepth(tauP);
      const leadCap = p * (1 + B.offlineMaxLeadFrac) + B.offlineMaxLeadM;
      const seed = r.seed >>> 0;
      const salt = Math.floor(ctx.clock.now() / 1000) | 0;
      for (let i = 0; i < N; i++) {
        offTarget[i] = r.depths[i];
        if (i === nem) continue;
        const s = r.skills[i] > 0 ? r.skills[i] : 1;
        const noise = (hash01(seed, i, salt, 701) * 2 - 1) * B.offlineNoiseM;
        const target = Math.min(leadCap, (p * (1 + B.offlineLeadFrac) + B.offlineLeadM) * s + noise);
        offTarget[i] = Math.min(r.depths[i], offStart[i] + yourGain * s, Math.max(offStart[i], target));
      }
      // The nemesis stays the first crew just ahead of you (SPEC §8): a crew that would newly end
      // ahead of you but not clearly past the nemesis stops just behind you instead, and at most
      // offlineMaxPassers crews (the deepest) get past you while you are away.
      const nemBoard = Math.floor(r.depths[nem]);
      let passers = 0;
      offDone.fill(0);
      for (let pass = 0; pass < N; pass++) {
        // Deepest new passer first (N <= 7: a selection pass per crew, no allocation).
        let best = -1;
        for (let i = 0; i < N; i++) {
          if (i === nem || offDone[i] || wasAhead(i, p) || Math.floor(offTarget[i]) <= p) continue;
          if (best < 0 || offTarget[i] > offTarget[best]) best = i;
        }
        if (best < 0) break;
        offDone[best] = 1;
        if (passers < B.offlineMaxPassers && Math.floor(offTarget[best]) > nemBoard) {
          passers++;
          continue;
        }
        const behind = 0.5 + hash01(seed, best, salt, 702) * 2.5;
        offTarget[best] = Math.max(offStart[best], Math.min(offTarget[best], p - behind));
      }
      for (let i = 0; i < N; i++) {
        if (i === nem || !(r.depths[i] > offTarget[i])) continue;
        const s = r.skills[i] > 0 ? r.skills[i] : 1;
        r.depths[i] = offTarget[i];
        // Keep the crew's play clock on its (clamped) depth so online play continues smoothly.
        tau[i] = expectedTime(offTarget[i] / s);
      }
      // "Passed you while you were away" compares where they were and are (as the board shows it),
      // not the deferred overtake flags.
      for (let i = 0; i < N; i++) {
        const was = wasAhead(i, p);
        const now = Math.floor(r.depths[i]);
        if (now > p) {
          if (!was) out.push(names[i]);
          ahead[i] = 1;
        } else if (now < p) ahead[i] = 0;
      }
      r.lastUpdate = ctx.clock.now();
      return out;
    },

    newField(): void {
      const st = ctx.state;
      const fieldNumber = st.fieldNumber || 1;
      const r: RivalState = { seed: fieldSeed(fieldNumber), depths: [], skills: [], nemesis: -1, crewIds: [], lastUpdate: ctx.clock.now() };
      initRivalField(r, fieldNumber, playerDepth(), ctx.clock.now(), B);
      st.rivals = r;
      bound = null;
      lastAnyOvertakeS = -1e9;
      releasePeers();
      ensure();
    },

    setPlayerIdentity(user: PlatformUser | null): void {
      const name = user && typeof user.username === 'string' ? user.username.trim().slice(0, 24) : '';
      userName = name;
      userAvatar = name && user && typeof user.avatarUrl === 'string' && user.avatarUrl ? user.avatarUrl : null;
    },

    get renderer(): RivalRender | null {
      return renderer;
    },
  };

  /** Board order: deeper first; ties go to whoever is ahead by the overtake flags. */
  function before(x: BoardRow, y: BoardRow): boolean {
    if (x.depth !== y.depth) return x.depth > y.depth;
    if (x.isPlayer === y.isPlayer) return false; // two crews: keep order (stable)
    // Player vs crew tie: the crew ranks first only if it is flagged ahead of you.
    const crew = x.isPlayer ? y : x;
    const crewFirst = ahead[crew.id] === 1;
    return x.isPlayer ? !crewFirst : crewFirst;
  }

  return api;
}
