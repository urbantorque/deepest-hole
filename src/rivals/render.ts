/**
 * Lane E. Rival shafts (SPEC §8: "hollow columns down to their depth, simple boxes, not voxels,
 * with a small crew miner and a lift that moves now and then") and Wendy's visual tunnel through
 * the rival lanes (SPEC §9).
 *
 * Everything sits just in front of the cut plane (z ≈ 0.51) over the plain rock Lane A draws in
 * rival lanes, in TWO InstancedMeshes (two draw calls):
 *  - `dark`  (lit, lamp-darkened): shaft interiors, inner rims, timber shoring every 4 m, the dirt
 *            at the bottom, and Wendy's tunnels (ring of the last few, revealed as her head passes);
 *  - `crew`  (lit, slightly emissive so a crew reads in the dark): badge colour strip, miner body +
 *            helmet in crew colour, lift cage bars and cable.
 * Gerald's cavern (rows cavernTopRow .. +cavernRows) is open air across the field: shafts and lift
 * cables stop at its roof and resume below its floor, cages park at the roof when they cannot hang
 * below the floor and are hidden while riding through it, so nothing crosses Gerald's face (QA
 * R1-20). Only a crew whose depth lies inside the cavern stands on its floor.
 * Only the part within ±VIEW_ROWS of the camera is emitted; instances are packed every frame
 * (mesh.count), writing matrices/colours straight into the attribute arrays: zero allocations.
 * Built lazily on the first update (ctx.render.scene / createLitMaterial exist by then).
 * Roadmap Phase 5 (lane W): a lane held by a real player (src.isReal) has no crew badge strip and
 * a hard-hat yellow helmet (BALANCE.online.peerColor), and its lift follows the player's own lift
 * (src.peerLift: phase + ride progress) instead of the render-only crew timetable.
 * Roadmap Phase 8: on your ride up, one AI crew next door paces you in its shaft. Its cage waits at
 * its shaft bottom until yours comes past (or starts beside you when it is deeper), follows a couple
 * of rows below and eases level; while level its miner waves (the crew is ahead of you on the
 * board) or shakes a fist (you are ahead), and 'rival:pace' fires once so the UI can name the crew.
 * Who is ahead is read as it comes level (crews dig on while you ride), so the wave agrees with the
 * board on screen. At the top it waits a moment and rides back down on its usual timetable.
 * Render-only.
 */
import { BALANCE } from '../config/balance';
import { BoxGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, type Material } from 'three';
import type { Ctx } from '../core/context';
import { DIG_MAX_X, DIG_MIN_X, FIELD_COLS, PLAYER_LANE, RIVAL_LANES, laneCenterX } from '../core/field';
import { wendyHeadX } from '../events/wendy';
import { CREWS } from './crews';

export interface RivalRender {
  update(dt: number): void;
  /** Crews changed (new field / load): refresh colours and lift timers. */
  onField(): void;
  readonly built: boolean;
  /** Instances drawn last frame [dark, crew] (tests/perf). */
  counts(): [number, number];
  dispose(): void;
}

export interface RivalSource {
  depthOf(i: number): number;
  crewIdOf(i: number): number;
  /** Roadmap Phase 5 (lane W): lane i is a real player (no badge strip, hard-hat helmet). */
  isReal?(i: number): boolean;
  /**
   * Roadmap Phase 5 (lane W): a real player's lift: phase (0 bottom, 1 up, 2 top, 3 down) and ride
   * progress u (0..1) into `out`; false for an AI crew (the renderer's own lift timetable).
   */
  peerLift?(i: number, out: { phase: number; u: number }): boolean;
}

/** Gerald's cavern rows are open air: rival shafts stop at its roof and resume below its floor. */
const CAVERN_TOP = BALANCE.gerald.cavernTopRow;
const CAVERN_END = BALANCE.gerald.cavernTopRow + BALANCE.gerald.cavernRows;
/** Rows a parked lift cage needs below its shaft bottom's top (cage ~1.2 rows tall). */
const CAGE_ROWS = 1.2;
const N = RIVAL_LANES.length;
const Z = 0.512;
const SHAFT_W = 3;
const RIM_W = 0.16;
const RUNG_EVERY = 4;
const VIEW_ROWS = 28;
const DARK_CAP = 192;
const CREW_CAP = 112;
const TUNNELS = 4;

// Linear-space colours (Color.setHex converts from sRGB).
const C_INTERIOR = new Color(0x120d0a);
const C_RIM = new Color(0x3a2c21);
const C_RUNG = new Color(0x6e4c2c);
const C_DIRT = new Color(0x4a3524);
const C_TUNNEL = new Color(0x150f0b);
const C_BODY = new Color(0x4b5563);
const C_STEEL = new Color(0x9aa4ae);
const C_CABLE = new Color(0x2b2f35);
const C_SKIN = new Color(0xe0b48a);
/** Roadmap Phase 8: the pacing cage starts this many rows below yours and eases level at PACE_EASE /s. */
const PACE_START_OFF = -2.4;
const PACE_EASE = 1.4;
/** Level enough to gesture (rows), and your cage's centre above its floor (world). */
const PACE_LEVEL = 0.9;
const YOUR_CAGE_DY = 0.55;
/** Shortest ride up that gets a pacer (s). */
const PACE_MIN_RIDE_S = 2.5;

export function createRivalRender(ctx: Ctx, src: RivalSource): RivalRender {
  let dark: InstancedMesh | null = null;
  let crew: InstancedMesh | null = null;
  let built = false;
  let failed = false;
  let nDark = 0;
  let nCrew = 0;
  let mDark: Float32Array = new Float32Array(0);
  let cDark: Float32Array = new Float32Array(0);
  let mCrew: Float32Array = new Float32Array(0);
  let cCrew: Float32Array = new Float32Array(0);
  let time = 0;

  // Crew colours (linear) per rival.
  const crewR = new Float32Array(N);
  const crewG = new Float32Array(N);
  const crewB = new Float32Array(N);
  let coloursFor = -1;

  // Lift state per rival (render-only).
  /** 0 parked at the bottom, 1 riding up, 2 waiting at the top, 3 riding down. */
  const phase = new Uint8Array(N);
  const timer = new Float32Array(N);
  const rideS = new Float32Array(N);
  /** Lane W: the lane is a real player this frame (their lift, their ride progress). */
  const peerOn = new Uint8Array(N);
  const peerU = new Float32Array(N);
  const liftTmp = { phase: 0, u: 0 };
  const peerColor = new Color(ctx.balance.online ? ctx.balance.online.peerColor : 0xffc531);
  let lcg = 0x2545f491;
  const rand = (): number => {
    lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0;
    return lcg / 4294967296;
  };

  // Wendy tunnels: ring of the last TUNNELS passes (top row, progress 0..1).
  const tunY = new Float64Array(TUNNELS);
  const tunT = new Float32Array(TUNNELS);
  const tunOn = new Uint8Array(TUNNELS);
  let tunHead = -1;
  let wendyLive = false;

  const tmpColor = new Color();

  // Roadmap Phase 8: the crew pacing your ride up (see the header). -1 = none.
  let pace = -1;
  let paceOff = 0;
  let paceAhead = false;
  let paceSaid = false;
  const paceEv = { lane: 0, crewId: 0, ahead: false, diffM: 0, x: 0, y: 0 };

  function endPace(): void {
    if (pace < 0) return;
    const i = pace;
    pace = -1;
    // At the top it waits, then rides down on the usual timetable.
    phase[i] = 2;
    timer[i] = 2.5 + rand() * 2;
    rideS[i] = Math.min(ctx.balance.lift.maxRideS, Math.max(2, Math.max(0, src.depthOf(i)) / ctx.balance.lift.baseSpeed));
  }

  function pickPacer(durationS: number): void {
    if (!(durationS >= PACE_MIN_RIDE_S)) return;
    let pick = -1;
    let seen = 0;
    for (let i = 0; i < N; i++) {
      if (Math.abs(RIVAL_LANES[i] - PLAYER_LANE) !== 1 || peerOn[i] || src.depthOf(i) < 3) continue;
      // Waiting at the bottom or parked: free to pace (a cage mid-ride keeps its own ride).
      if (phase[i] === 1 || phase[i] === 3) continue;
      seen++;
      if (rand() * seen < 1) pick = i;
    }
    if (pick < 0) return;
    pace = pick;
    paceOff = PACE_START_OFF;
    paceSaid = false;
    phase[pick] = 1;
  }

  // SPEC §5: while you ride, the crews next door ride too now and then, so lifts pass in their shafts.
  ctx.bus.on('lift:rideStart', (p) => {
    if (!built) return;
    endPace();
    if (p && p.dir === 'up') pickPacer(p.durationS);
    for (let i = 0; i < N; i++) {
      if (i === pace || Math.abs(RIVAL_LANES[i] - PLAYER_LANE) !== 1) continue;
      if (phase[i] === 0 && timer[i] > 2 && rand() < 0.75) timer[i] = 0.3 + rand() * 1.5;
    }
  });
  ctx.bus.on('lift:arrived', () => endPace());
  ctx.bus.on('lift:rideSkipped', () => endPace());

  function build(): boolean {
    if (built) return true;
    if (failed) return false;
    const r = ctx.render;
    if (!r || !r.scene || typeof r.createLitMaterial !== 'function') return false;
    try {
      const geo = new BoxGeometry(1, 1, 1);
      const count = geo.getAttribute('position').count;
      const white = new Float32Array(count * 3).fill(1);
      geo.setAttribute('color', new Float32BufferAttribute(white, 3));
      const matDark: Material = r.createLitMaterial();
      const matCrew: Material = r.createLitMaterial({ emissive: 0x1c1a18 });
      dark = makeMesh(geo, matDark, DARK_CAP);
      crew = makeMesh(geo, matCrew, CREW_CAP);
      dark.name = 'rivalShafts';
      crew.name = 'rivalCrews';
      mDark = dark.instanceMatrix.array as Float32Array;
      cDark = (dark.instanceColor as InstancedBufferAttribute).array as Float32Array;
      mCrew = crew.instanceMatrix.array as Float32Array;
      cCrew = (crew.instanceColor as InstancedBufferAttribute).array as Float32Array;
      r.scene.add(dark);
      r.scene.add(crew);
      built = true;
      resetLifts();
      return true;
    } catch (err) {
      failed = true;
      console.warn('[rivals] shaft renderer disabled', err);
      return false;
    }
  }

  function makeMesh(geo: BoxGeometry, mat: Material, cap: number): InstancedMesh {
    const m = new InstancedMesh(geo, mat, cap);
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    m.instanceColor.setUsage(DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    return m;
  }

  function resetLifts(): void {
    for (let i = 0; i < N; i++) {
      phase[i] = 0;
      timer[i] = 4 + rand() * 30;
      rideS[i] = 1;
    }
  }

  function refreshColours(): void {
    let key = 7;
    for (let i = 0; i < N; i++) key = (Math.imul(key, 31) + src.crewIdOf(i) + 1 + (peerOn[i] ? 64 : 0)) | 0;
    if (key === coloursFor) return;
    coloursFor = key;
    for (let i = 0; i < N; i++) {
      if (peerOn[i]) {
        crewR[i] = peerColor.r;
        crewG[i] = peerColor.g;
        crewB[i] = peerColor.b;
        continue;
      }
      const c = CREWS[src.crewIdOf(i)] ?? CREWS[i % CREWS.length];
      tmpColor.setHex(c.color);
      crewR[i] = tmpColor.r;
      crewG[i] = tmpColor.g;
      crewB[i] = tmpColor.b;
    }
  }

  /**
   * Lane W: who holds each lane this frame. A real player's lift comes from the network; a lane a
   * player just left parks its crew's cage at the bottom and waits a fresh while (no stale ride).
   */
  function refreshPeers(): void {
    for (let i = 0; i < N; i++) {
      const real = !!src.peerLift && src.peerLift(i, liftTmp);
      if (real) {
        phase[i] = liftTmp.phase >= 0 && liftTmp.phase <= 3 ? liftTmp.phase : 0;
        peerU[i] = liftTmp.u;
      } else if (peerOn[i]) {
        phase[i] = 0;
        timer[i] = 4 + rand() * 20;
      }
      peerOn[i] = real ? 1 : 0;
    }
  }

  /** Axis-aligned box: centre (x, y, z), size (sx, sy, sz). Column-major matrix, no rotation. */
  function put(m: Float32Array, c: Float32Array, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, r: number, g: number, b: number): void {
    const o = i * 16;
    m[o] = sx;
    m[o + 1] = 0;
    m[o + 2] = 0;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = sy;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = 0;
    m[o + 9] = 0;
    m[o + 10] = sz;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    const k = i * 3;
    c[k] = r;
    c[k + 1] = g;
    c[k + 2] = b;
  }

  function darkBox(x: number, y: number, z: number, sx: number, sy: number, col: Color): void {
    if (nDark >= DARK_CAP || sx <= 0 || sy <= 0) return;
    put(mDark, cDark, nDark++, x, y, z, sx, sy, 0.02, col.r, col.g, col.b);
  }

  function crewBox(x: number, y: number, z: number, sx: number, sy: number, sz: number, r: number, g: number, b: number): void {
    if (nCrew >= CREW_CAP) return;
    put(mCrew, cCrew, nCrew++, x, y, z, sx, sy, sz, r, g, b);
  }

  function updateLift(i: number, depth: number, dt: number): void {
    const p = phase[i];
    timer[i] -= dt;
    if (p === 0) {
      if (timer[i] <= 0) {
        if (depth < 3) {
          timer[i] = 10;
          return;
        }
        phase[i] = 1;
        rideS[i] = Math.min(ctx.balance.lift.maxRideS, Math.max(2, depth / ctx.balance.lift.baseSpeed));
        timer[i] = rideS[i];
      }
    } else if (p === 1 && timer[i] <= 0) {
      phase[i] = 2;
      timer[i] = 2.5 + rand() * 2;
    } else if (p === 2 && timer[i] <= 0) {
      phase[i] = 3;
      timer[i] = rideS[i];
    } else if (p === 3 && timer[i] <= 0) {
      phase[i] = 0;
      const [a, b] = ctx.balance.rivals.liftEveryS;
      timer[i] = a + rand() * (b - a);
    }
  }

  /** Cage centre y (world) for rival i with shaft bottom at -depth. */
  function cageY(i: number, depth: number): number {
    const bottom = -depth + 0.6;
    const top = 0.6;
    if (i === pace) {
      // Roadmap Phase 8: level with your cage (paceOff rows below while it eases in), inside its shaft.
      const y = ctx.player.lift.cageY + YOUR_CAGE_DY + paceOff;
      return y < bottom ? bottom : y > top ? top : y;
    }
    const p = phase[i];
    if (p === 0) return bottom;
    if (p === 2) return top;
    let u = peerOn[i] ? peerU[i] : rideS[i] > 0 ? 1 - Math.max(0, timer[i]) / rideS[i] : 1;
    u = u * u * (3 - 2 * u);
    return p === 1 ? bottom + (top - bottom) * u : top + (bottom - top) * u;
  }

  function trackWendy(): void {
    const ev = ctx.events;
    const w = ev ? ev.wendy() : null;
    if (w) {
      if (!wendyLive || tunHead < 0 || tunY[tunHead] !== w.y) {
        tunHead = (tunHead + 1) % TUNNELS;
        tunY[tunHead] = w.y;
        tunOn[tunHead] = 1;
      }
      tunT[tunHead] = w.t;
      wendyLive = true;
    } else if (wendyLive) {
      if (tunHead >= 0) tunT[tunHead] = 1;
      wendyLive = false;
    }
  }

  function drawTunnels(viewTop: number, viewBot: number): void {
    for (let k = 0; k < TUNNELS; k++) {
      if (!tunOn[k]) continue;
      const top = -tunY[k];
      const bot = top - ctx.balance.events.wendyTunnelRows;
      if (bot > viewTop || top < viewBot) continue;
      const head = wendyHeadX(tunT[k]);
      const cy = (top + bot) * 0.5;
      const h = top - bot;
      // Left of your diggable area (rival lanes 1-3 and the edge) and right of it (lanes 5-8).
      const l1 = Math.min(DIG_MIN_X, Math.max(0, head));
      if (l1 > 0) darkBox(l1 * 0.5, cy, Z - 0.001, l1, h, C_TUNNEL);
      const r0 = DIG_MAX_X + 1;
      const r1 = Math.min(FIELD_COLS, head);
      if (r1 > r0) darkBox((r0 + r1) * 0.5, cy, Z - 0.001, r1 - r0, h, C_TUNNEL);
    }
  }

  const api: RivalRender = {
    get built(): boolean {
      return built;
    },

    onField(): void {
      coloursFor = -1;
      pace = -1;
      peerOn.fill(0);
      tunOn.fill(0);
      tunHead = -1;
      wendyLive = false;
      if (built) resetLifts();
    },

    counts(): [number, number] {
      return [nDark, nCrew];
    },

    update(dt: number): void {
      if (!build() || !dark || !crew) return;
      const step = dt > 0 && dt < 1 ? dt : 0;
      time += step;
      refreshPeers();
      refreshColours();
      trackWendy();
      nDark = 0;
      nCrew = 0;
      const camY = ctx.render.camera ? ctx.render.camera.position.y : 0;
      const viewTop = camY + VIEW_ROWS;
      const viewBot = camY - VIEW_ROWS;

      // Roadmap Phase 8: the pacer eases level once its cage has left its shaft bottom.
      if (pace >= 0 && (peerOn[pace] || ctx.player.lift.state !== 'up')) endPace();
      if (pace >= 0) {
        const bottom = -Math.max(0, src.depthOf(pace)) + 0.6;
        if (ctx.player.lift.cageY + YOUR_CAGE_DY + paceOff > bottom) paceOff += (0 - paceOff) * (1 - Math.exp(-PACE_EASE * step));
      }

      for (let i = 0; i < N; i++) {
        const depth = Math.max(0, src.depthOf(i));
        if (!peerOn[i] && i !== pace) updateLift(i, depth, step);
        const cx = laneCenterX(RIVAL_LANES[i]) + 0.5;
        const left = cx - SHAFT_W * 0.5;
        const right = cx + SHAFT_W * 0.5;
        // Two segments: surface -> cavern roof, and cavern floor -> depth (the shaft opens into
        // Gerald's cavern, which is open air across the field; never draw over it).
        for (let seg = 0; seg < 2; seg++) {
        const segTop = seg === 0 ? 0 : -CAVERN_END;
        const segBot = seg === 0 ? -Math.min(depth, CAVERN_TOP) : -depth;
        if (seg === 1 && depth <= CAVERN_END) break;
        const yTop = Math.min(segTop, viewTop);
        const yBot = Math.max(segBot, viewBot);
        if (yTop > yBot) {
          const h = yTop - yBot;
          const cy = (yTop + yBot) * 0.5;
          darkBox(cx, cy, Z, SHAFT_W, h, C_INTERIOR);
          darkBox(left + RIM_W * 0.5, cy, Z + 0.004, RIM_W, h, C_RIM);
          darkBox(right - RIM_W * 0.5, cy, Z + 0.004, RIM_W, h, C_RIM);
          // Timber shoring every 4 m, world-aligned so it scrolls past during rides.
          const k0 = Math.max(1, Math.ceil(-yTop / RUNG_EVERY));
          const k1 = Math.floor((-yBot - 1) / RUNG_EVERY);
          for (let k = k0; k <= k1; k++) darkBox(cx, -k * RUNG_EVERY, Z + 0.006, SHAFT_W - RIM_W * 2, 0.14, C_RUNG);
          // Crew badge strip down the inner left edge (AI crews only: real players wear no badge).
          if (!peerOn[i]) crewBox(left + RIM_W + 0.06, cy, Z + 0.008, 0.1, h, 0.01, crewR[i], crewG[i], crewB[i]);
        }
        }
        if (depth <= 0.05) continue;
        // A crew whose depth lies inside the open cavern stands on its floor, not in mid-air.
        const bottom = depth > CAVERN_TOP && depth < CAVERN_END ? -CAVERN_END : -depth;
        // Loose dirt at the bottom of the shaft.
        if (bottom + 0.2 >= viewBot && bottom <= viewTop) darkBox(cx, bottom + 0.1, Z + 0.006, SHAFT_W - RIM_W * 2, 0.2, C_DIRT);
        // Lift cage + cable (right side of the shaft). Nothing of the lift is ever drawn inside
        // Gerald's cavern (QA R1-20: cables crossed his face in the reveal, the cinematic and the
        // hero shot): a crew whose cage cannot hang below the cavern floor parks it at the roof,
        // the cable stops at the roof and resumes below the floor, and a riding cage is hidden
        // while it passes through the open cavern.
        const cageDepth = depth > CAVERN_TOP && depth < CAVERN_END + CAGE_ROWS ? CAVERN_TOP : depth;
        const cyCage = cageY(i, cageDepth);
        const cageX = cx + 0.75;
        const cageHidden = cyCage - 0.55 < -CAVERN_TOP && cyCage + 0.55 > -CAVERN_END;
        if (!cageHidden && cyCage - 0.6 <= viewTop && cyCage + 0.6 >= viewBot) {
          crewBox(cageX, cyCage + 0.55, Z + 0.02, 0.92, 0.07, 0.06, C_STEEL.r, C_STEEL.g, C_STEEL.b);
          crewBox(cageX, cyCage - 0.55, Z + 0.02, 0.92, 0.07, 0.06, C_STEEL.r, C_STEEL.g, C_STEEL.b);
          crewBox(cageX - 0.43, cyCage, Z + 0.02, 0.07, 1.1, 0.06, C_STEEL.r, C_STEEL.g, C_STEEL.b);
          crewBox(cageX + 0.43, cyCage, Z + 0.02, 0.07, 1.1, 0.06, C_STEEL.r, C_STEEL.g, C_STEEL.b);
        }
        const cageTop = cyCage + 0.58;
        // Upper cable: from the head frame down to the cage, never past the cavern roof.
        const cableTop = Math.min(0.8, viewTop);
        const cableBot = Math.max(cageTop, -CAVERN_TOP, viewBot);
        if (cableTop > cableBot) crewBox(cageX, (cableTop + cableBot) * 0.5, Z + 0.015, 0.04, cableTop - cableBot, 0.02, C_CABLE.r, C_CABLE.g, C_CABLE.b);
        // Lower cable: a cage below the cavern floor hangs from the floor down.
        if (cageTop < -CAVERN_END) {
          const lowTop = Math.min(-CAVERN_END, viewTop);
          const lowBot = Math.max(cageTop, viewBot);
          if (lowTop > lowBot) crewBox(cageX, (lowTop + lowBot) * 0.5, Z + 0.015, 0.04, lowTop - lowBot, 0.02, C_CABLE.r, C_CABLE.g, C_CABLE.b);
        }
        // The miner: digging at the bottom, or riding in the cage (hidden with it in the cavern).
        const riding = phase[i] !== 0;
        if (riding && cageHidden) continue;
        const mx = riding ? cageX : cx - 0.55;
        const bob = riding ? 0 : Math.abs(Math.sin(time * 6 + i * 1.7)) * 0.06;
        const my = riding ? cyCage - 0.18 : bottom + 0.2 + 0.3 + bob;
        if (my - 0.4 <= viewTop && my + 0.5 >= viewBot) {
          crewBox(mx, my, Z + 0.03, 0.38, 0.6, 0.12, C_BODY.r, C_BODY.g, C_BODY.b);
          crewBox(mx, my + 0.36, Z + 0.035, 0.46, 0.16, 0.14, crewR[i], crewG[i], crewB[i]);
          // Roadmap Phase 8: level with you, the pacing crew waves (ahead) or shakes a fist (behind).
          if (i === pace && paceOff > -PACE_LEVEL) {
            // The stance is settled as they come level (crews dig on while you ride), so the tag
            // agrees with the depth board you see at that moment; it then holds for the pass.
            if (!paceSaid) paceAhead = Math.floor(Math.max(0, src.depthOf(i))) > Math.floor(Math.max(0, ctx.state.fieldMaxDepth || 0));
            if (paceAhead) {
              const sway = Math.sin(time * 9) * 0.09;
              crewBox(mx - 0.27 + sway * 0.5, my + 0.42, Z + 0.04, 0.09, 0.36, 0.08, C_BODY.r, C_BODY.g, C_BODY.b);
              crewBox(mx - 0.27 + sway, my + 0.64, Z + 0.045, 0.13, 0.13, 0.1, C_SKIN.r, C_SKIN.g, C_SKIN.b);
            } else {
              const jab = Math.abs(Math.sin(time * 16)) * 0.08;
              crewBox(mx - 0.27, my + 0.3 + jab * 0.5, Z + 0.04, 0.09, 0.26, 0.08, C_BODY.r, C_BODY.g, C_BODY.b);
              crewBox(mx - 0.27, my + 0.48 + jab, Z + 0.045, 0.16, 0.15, 0.12, C_SKIN.r, C_SKIN.g, C_SKIN.b);
            }
            if (!paceSaid) {
              paceSaid = true;
              paceEv.lane = RIVAL_LANES[i];
              paceEv.crewId = src.crewIdOf(i);
              paceEv.ahead = paceAhead;
              paceEv.diffM = Math.floor(Math.max(0, src.depthOf(i))) - Math.floor(Math.max(0, ctx.state.fieldMaxDepth || 0));
              paceEv.x = mx;
              paceEv.y = cyCage + 0.9;
              ctx.bus.emit('rival:pace', paceEv);
            }
          }
        }
      }
      drawTunnels(viewTop, viewBot);

      dark.count = nDark;
      crew.count = nCrew;
      dark.instanceMatrix.needsUpdate = true;
      crew.instanceMatrix.needsUpdate = true;
      if (dark.instanceColor) dark.instanceColor.needsUpdate = true;
      if (crew.instanceColor) crew.instanceColor.needsUpdate = true;
    },

    dispose(): void {
      if (!built) return;
      const r = ctx.render;
      if (dark) {
        r.scene.remove(dark);
        dark.geometry.dispose();
        (dark.material as Material).dispose();
      }
      if (crew) {
        r.scene.remove(crew);
        (crew.material as Material).dispose();
      }
      dark = null;
      crew = null;
      built = false;
    },
  };
  return api;
}
