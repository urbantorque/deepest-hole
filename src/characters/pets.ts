/**
 * Lane F. Equipped pets in the world (SPEC §7 "pets do visible things"):
 *  - follow the miner in a little conga line along his recent path (a breadcrumb trail, so they
 *    stay inside the dug tunnel), bobbing; they sit at his feet while the lift rides;
 *  - QA R3-09: where the trail runs straight up a shaft above him (digging down, waiting on a
 *    block) they would sit on his head, so there (and on a straight trail below him, after a ride
 *    up or a float) they sit at his feet instead, either side of him
 *    (petTarget); in the lift they ride in the cage at his feet, carried with it (no lag above
 *    him on the way down) and on the cage's plane underground. Sideways tunnels are unchanged;
 *  - one InstancedMesh per species model (<= 5 pets), size and sparkle by rarity, glowing
 *    material for Glow pets;
 *  - animate when their ability fires ('pet:ability'): Digger dives into the block and back,
 *    Magnet tugs toward the ore, Lucky hops in a sparkle, Cooler puffs frosty breath, Hauler
 *    wiggles its sack, Glow pulses, Sniffer nods;
 *  - Sniffer arrow above the sniffer pet pointing at ctx.pets.sniffTarget();
 *  - Guard rolls into a ball around the miner on 'cavein' {guard:true}.
 * Zero allocation per frame (reused matrices/vectors, fixed slot array, typed trail buffer).
 */
import { InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import type { Ctx } from '../core/context';
import { RARITY_COLORS } from '../core/ids';
import { SPECIES } from '../pets/species';
import { LIFT_FACE_Z } from '../render/fx';
import { buildGuardBall, buildPetModel, buildSnifferArrow } from './petModels';

export const MAX_PETS = 5;
const TRAIL = 160;
const GAP = 0.58;
const Z = 0.16;
/**
 * QA R3-09 seats at the miner's feet: in a shaft, ±side (+sideStep per extra pair, at most maxSide)
 * cells either side of him, each extra pair a little further back (back); in the lift cage the
 * seats are tighter (lift*) so the pets stay inside its bars (half-width 0.49).
 */
export const PET_SEAT = { side: 0.38, sideStep: 0.035, maxSide: 0.45, back: 0.07, liftSide: 0.28, liftStep: 0.06, liftMax: 0.4, feetY: 0.02 } as const;
/**
 * z of pets riding the lift underground: the cage and the miner run on the cut face there
 * (LIFT_FACE_Z), so the pets sit on it too, as far in front of him as they are in a tunnel (Z vs
 * his z 0): clear of the rock face (z 0.5) and inside the cage's bars.
 */
export const PET_LIFT_Z = LIFT_FACE_Z + Z;

/** Which side of the miner seat `i` is on: pets alternate left and right (never cross him on a turn). */
function seatSide(i: number): number {
  return i % 2 === 0 ? -1 : 1;
}

/** Sideways offset of shaft seat `i` (cells). */
export function shaftSeatX(i: number): number {
  return seatSide(i) * Math.min(PET_SEAT.maxSide, PET_SEAT.side + PET_SEAT.sideStep * Math.floor(i / 2));
}

/** Sideways offset of lift seat `i` (cells). */
export function liftSeatX(i: number): number {
  return seatSide(i) * Math.min(PET_SEAT.liftMax, PET_SEAT.liftSide + PET_SEAT.liftStep * Math.floor(i / 2));
}

/**
 * Where pet `i` stands, given the miner's feet (fx, fy) and its point (tx, ty) back along his trail
 * (QA R3-09). w = how much the trail runs straight up (or down) from him: 0 for a sideways tunnel
 * (the trail point is kept as it is), 1 for a shaft, where the pet takes a seat at his feet beside
 * him instead of sitting on his head (or hanging below him after a ride up). Writes out.x/y/w.
 */
export function petTarget(i: number, fx: number, fy: number, tx: number, ty: number, out: { x: number; y: number; w: number }): void {
  const up = Math.abs(ty - fy);
  const side = Math.abs(tx - fx);
  let w = (up - side) / (GAP * 0.5);
  w = w < 0 ? 0 : w > 1 ? 1 : w;
  out.w = w;
  out.x = tx + (fx + shaftSeatX(i) - tx) * w;
  out.y = ty + (fy + PET_SEAT.feetY - ty) * w;
}
/** Model scale by pet rarity (Common..Legendary). */
export const PET_SCALE = [0.62, 0.68, 0.75, 0.84, 0.95];
/** ?capture=1 hero shot (QA R1-20): pets sit beside the miner, larger and a little forward. */
export const CAPTURE_PET = { dx: 1.0, step: 0.95, scale: 1.75, dz: 0.3 } as const;
const SPARK_EVERY = [0, 0, 2.4, 1.5, 0.8];

interface PetLike {
  id: number;
  species: number;
  rarity: number;
}
const NO_PETS: readonly PetLike[] = [];

const A_NONE = 0;
const A_DIVE = 1;
const A_TUG = 2;
const A_HOP = 3;
const A_PUFF = 4;
const A_WIGGLE = 5;
const A_BALL = 6;
const A_GLOW = 7;
const A_SNIFF = 8;

interface Slot {
  petId: number;
  species: number;
  rarity: number;
  x: number;
  y: number;
  dir: number;
  turn: number;
  bob: number;
  anim: number;
  animT: number;
  animDur: number;
  tx: number;
  ty: number;
  sparkT: number;
}

export class PetFollowers {
  private readonly meshes: (InstancedMesh | null)[] = new Array(SPECIES.length).fill(null);
  private readonly balls: (BufferGeometry | null)[] = new Array(SPECIES.length).fill(null);
  private ball: Mesh | null = null;
  private arrow: Mesh | null = null;
  private readonly trail = new Float32Array(TRAIL * 2);
  private head = 0;
  private len = 0;
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  /** The miner's feet last frame: pets ride along with his lift and his falls down a shaft (QA R3-09). */
  private feetX = Number.NaN;
  private feetY = Number.NaN;
  /** Pets' z: their usual plane, or the lift cage's plane while riding underground (QA R3-09). */
  private z = Z;
  private readonly tgt = { x: 0, y: 0, w: 0 };
  private readonly slots: Slot[] = [];
  private t = 0;
  hidden = false;
  private readonly m = new Matrix4();
  private readonly pos = new Vector3();
  private readonly q = new Quaternion();
  private readonly scl = new Vector3();
  private readonly pt = { x: 0, y: 0 };
  private readonly axisY = new Vector3(0, 1, 0);
  private readonly qz = new Quaternion();
  private readonly axisZ = new Vector3(0, 0, 1);

  constructor(
    private readonly ctx: Ctx,
    private readonly mat: Material | null,
    private readonly glowMat: Material | null,
  ) {
    for (let i = 0; i < MAX_PETS; i++)
      this.slots.push({ petId: -1, species: 0, rarity: 0, x: 0, y: 0, dir: 1, turn: 0, bob: i * 1.3, anim: A_NONE, animT: 0, animDur: 0, tx: 0, ty: 0, sparkT: 1 + i });
    ctx.bus.on('pet:ability', (p) => {
      const s = this.slotOf(p.petId);
      if (!s) return;
      const wx = p.x + 0.5;
      const wy = -(p.y + 0.5);
      switch (p.ability) {
        case 'digger':
          this.play(s, A_DIVE, 0.55, wx, wy);
          break;
        case 'magnet':
          this.play(s, A_TUG, 0.6, wx, wy);
          break;
        case 'lucky':
          this.play(s, A_HOP, 0.5, wx, wy);
          this.fx('sparkle', s.x, s.y + 0.25, 0x7dff5a, 8);
          break;
        case 'cooler':
          this.play(s, A_PUFF, 0.6, wx, wy);
          this.fx('burst', s.x + s.dir * 0.25, s.y + 0.15, 0xcff6ff, 6);
          break;
        case 'hauler':
          this.play(s, A_WIGGLE, 0.5, wx, wy);
          break;
        case 'glow':
          this.play(s, A_GLOW, 0.6, wx, wy);
          break;
        case 'sniffer':
          this.play(s, A_SNIFF, 0.4, wx, wy);
          break;
        default:
          break;
      }
    });
    ctx.bus.on('cavein', (p) => {
      if (!p.guard) return;
      for (const s of this.slots) {
        if (s.petId < 0) continue;
        if (SPECIES[s.species]?.ability === 'guard') {
          this.play(s, A_BALL, 1.8, s.x, s.y);
          break;
        }
      }
    });
  }

  private slotOf(petId: number): Slot | null {
    for (const s of this.slots) if (s.petId === petId) return s;
    return null;
  }

  private play(s: Slot, anim: number, dur: number, tx: number, ty: number): void {
    s.anim = anim;
    s.animT = 0;
    s.animDur = dur;
    s.tx = tx;
    s.ty = ty;
  }

  private fx(kind: 'sparkle' | 'burst', x: number, y: number, color: number, n: number): void {
    try {
      const pa = this.ctx.render.particles;
      if (kind === 'sparkle') pa.sparkle(x, y, color, n);
      else pa.burst(x, y, color, n, 0.5);
    } catch {
      /* particles optional */
    }
  }

  private meshFor(species: number): InstancedMesh | null {
    let m = this.meshes[species];
    if (m || !this.mat) return m;
    const def = SPECIES[species];
    if (!def) return null;
    const glow = def.ability === 'glow' && this.glowMat ? this.glowMat : this.mat;
    m = new InstancedMesh(buildPetModel(def), glow, MAX_PETS);
    m.name = 'pet-' + def.key;
    m.frustumCulled = false;
    m.count = 0;
    this.meshes[species] = m;
    this.ctx.render.scene.add(m);
    return m;
  }

  private ballMesh(species: number): Mesh | null {
    if (!this.mat) return null;
    let g = this.balls[species];
    if (!g) g = this.balls[species] = buildGuardBall(SPECIES[species]?.color ?? 0xc49a6c);
    if (!this.ball) {
      this.ball = new Mesh(g, this.mat);
      this.ball.name = 'pet-guard-ball';
      this.ctx.render.scene.add(this.ball);
    } else this.ball.geometry = g;
    return this.ball;
  }

  private arrowMesh(): Mesh | null {
    if (this.arrow || !this.glowMat) return this.arrow;
    this.arrow = new Mesh(buildSnifferArrow(), this.glowMat);
    this.arrow.name = 'pet-sniffer-arrow';
    this.ctx.render.scene.add(this.arrow);
    return this.arrow;
  }

  private push(x: number, y: number): void {
    this.trail[this.head * 2] = x;
    this.trail[this.head * 2 + 1] = y;
    this.head = (this.head + 1) % TRAIL;
    if (this.len < TRAIL) this.len++;
    this.lastX = x;
    this.lastY = y;
  }

  /** Point `d` units back along the trail from (cx, cy), into this.pt. */
  private trailAt(cx: number, cy: number, d: number, facing: number): void {
    let px = cx;
    let py = cy;
    let rem = d;
    for (let k = 0; k < this.len; k++) {
      const idx = (this.head - 1 - k + TRAIL) % TRAIL;
      const qx = this.trail[idx * 2];
      const qy = this.trail[idx * 2 + 1];
      const dx = qx - px;
      const dy = qy - py;
      const seg = Math.sqrt(dx * dx + dy * dy);
      if (seg >= rem && seg > 1e-6) {
        this.pt.x = px + (dx * rem) / seg;
        this.pt.y = py + (dy * rem) / seg;
        return;
      }
      rem -= seg;
      px = qx;
      py = qy;
    }
    this.pt.x = px - facing * rem;
    this.pt.y = py;
  }

  /** Per render frame. (fx, fy) = the miner's feet in world space. */
  update(dt: number, fx: number, fy: number): void {
    const ctx = this.ctx;
    this.t += dt;
    let pets: readonly PetLike[] = NO_PETS;
    try {
      pets = ctx.pets.equippedPets();
    } catch {
      pets = NO_PETS;
    }
    const p = ctx.player;
    const facing = p ? p.facing : 1;
    const riding = p ? p.mode === 'lift' : false;
    // Trail (reset on teleports / rebirth so pets never stream across the map).
    const jump = Number.isNaN(this.lastX) || Math.abs(fx - this.lastX) + Math.abs(fy - this.lastY) > 3;
    if (jump) {
      this.len = 0;
      this.push(fx, fy);
    } else {
      const dx = fx - this.lastX;
      const dy = fy - this.lastY;
      if (dx * dx + dy * dy > 0.0064) this.push(fx, fy);
    }
    for (let i = 0; i < this.meshes.length; i++) {
      const m = this.meshes[i];
      if (m) m.count = 0;
    }
    // Riding underground: the cage runs on the cut face, so the pets ride on its plane too.
    const zWant = riding && fy < -1.5 ? PET_LIFT_Z : Z;
    this.z += (zWant - this.z) * (1 - Math.exp(-10 * dt));
    const moveX = Number.isNaN(this.feetX) || jump ? 0 : fx - this.feetX;
    const moveY = Number.isNaN(this.feetY) || jump ? 0 : fy - this.feetY;
    this.feetX = fx;
    this.feetY = fy;
    const n = Math.min(MAX_PETS, pets.length);
    let sniffer: Slot | null = null;
    let ballSlot: Slot | null = null;
    const k = 1 - Math.exp(-9 * dt);
    for (let i = 0; i < MAX_PETS; i++) {
      const s = this.slots[i];
      if (i >= n) {
        s.petId = -1;
        continue;
      }
      const pet = pets[i];
      let snap = jump;
      if (s.petId !== pet.id) {
        s.petId = pet.id;
        s.species = pet.species;
        s.rarity = pet.rarity;
        s.anim = A_NONE;
        snap = true;
      }
      s.rarity = pet.rarity;
      // Target: a seat in the cage while riding, else a point back along the path (or, up a
      // shaft, a seat at his feet: QA R3-09).
      let tx: number;
      let ty: number;
      let seated = 0;
      if (riding) {
        tx = fx + liftSeatX(i);
        ty = fy + PET_SEAT.feetY;
        seated = 1;
      } else {
        this.trailAt(fx, fy, GAP * (i + 1), facing);
        petTarget(i, fx, fy, this.pt.x, this.pt.y, this.tgt);
        tx = this.tgt.x;
        ty = this.tgt.y;
        seated = this.tgt.w;
      }
      if (snap) {
        s.x = tx;
        s.y = ty;
      } else {
        // Seated pets move with him (the cage, a fall down the shaft), then settle into the seat,
        // so they never trail above his head on the way down.
        if (riding) {
          s.x += moveX;
          s.y += moveY;
        } else if (seated > 0) s.y += moveY * seated;
        const ox = s.x;
        s.x += (tx - s.x) * k;
        s.y += (ty - s.y) * k;
        const vx = s.x - ox;
        if (Math.abs(vx) > 0.002) s.dir = vx > 0 ? 1 : -1;
      }
      if (riding) s.dir = facing;
      const def = SPECIES[s.species];
      if (def?.ability === 'sniffer' && !sniffer) sniffer = s;
      // Animation overlays.
      let x = s.x;
      let y = s.y;
      let sc = PET_SCALE[Math.max(0, Math.min(4, s.rarity))] ?? 0.62;
      let spin = 0;
      let roll = 0;
      s.bob += dt * (Math.abs(tx - s.x) > 0.05 ? 13 : 4);
      y += Math.abs(Math.sin(s.bob)) * 0.05;
      if (s.anim !== A_NONE) {
        s.animT += dt;
        const u = Math.min(1, s.animT / Math.max(0.01, s.animDur));
        const arc = Math.sin(u * Math.PI);
        switch (s.anim) {
          case A_DIVE:
            x += (s.tx - x) * arc;
            y += (s.ty - 0.2 - y) * arc;
            roll = u * Math.PI * 2;
            break;
          case A_TUG: {
            const dx = s.tx - x;
            const dy = s.ty - y;
            const d = Math.sqrt(dx * dx + dy * dy) || 1;
            const pull = Math.abs(Math.sin(u * Math.PI * 3)) * 0.16;
            x += (dx / d) * pull;
            y += (dy / d) * pull;
            roll = -0.25 * arc * s.dir;
            break;
          }
          case A_HOP:
            y += arc * 0.28;
            spin = u * Math.PI * 2;
            break;
          case A_PUFF:
            sc *= 1 + 0.18 * arc;
            break;
          case A_WIGGLE:
            roll = Math.sin(u * Math.PI * 6) * 0.3;
            break;
          case A_GLOW:
            sc *= 1 + 0.28 * arc;
            break;
          case A_SNIFF:
            roll = Math.sin(u * Math.PI * 4) * 0.18;
            break;
          case A_BALL:
            ballSlot = s;
            break;
          default:
            break;
        }
        if (u >= 1) s.anim = A_NONE;
      }
      // Sparkle by rarity (Rare+).
      const every = SPARK_EVERY[s.rarity] ?? 0;
      if (every > 0 && !this.hidden) {
        s.sparkT -= dt;
        if (s.sparkT <= 0) {
          s.sparkT = every;
          this.fx('sparkle', x, y + 0.3 * sc, RARITY_COLORS[s.rarity] ?? 0xffffff, s.rarity - 1);
        }
      }
      // Extra pairs at his feet sit a little further back (they share the two seats).
      let z = this.z - PET_SEAT.back * Math.floor(i / 2) * seated;
      if (ctx.flags.capture) {
        x = fx + CAPTURE_PET.dx + i * CAPTURE_PET.step;
        y = fy;
        sc *= CAPTURE_PET.scale;
        z = Z + CAPTURE_PET.dz;
        s.dir = -1;
      }
      if (ballSlot === s) continue;
      const mesh = this.meshFor(s.species);
      if (!mesh) continue;
      // Three-quarter turn toward the camera, facing the travel direction.
      const wantTurn = s.dir > 0 ? -0.5 : Math.PI + 0.5;
      let dTurn = wantTurn - s.turn;
      while (dTurn > Math.PI) dTurn -= Math.PI * 2;
      while (dTurn < -Math.PI) dTurn += Math.PI * 2;
      s.turn += dTurn * (1 - Math.exp(-10 * dt));
      this.q.setFromAxisAngle(this.axisY, s.turn + spin);
      if (roll !== 0) {
        this.qz.setFromAxisAngle(this.axisZ, roll);
        this.q.premultiply(this.qz);
      }
      this.pos.set(x, y, z);
      this.scl.set(sc, sc, sc);
      this.m.compose(this.pos, this.q, this.scl);
      mesh.setMatrixAt(mesh.count, this.m);
      mesh.count++;
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (let i = 0; i < this.meshes.length; i++) {
      const m = this.meshes[i];
      if (m) m.visible = m.count > 0 && !this.hidden;
    }
    // Guard ball rolling around the miner.
    if (ballSlot) {
      const s = ballSlot;
      const b = this.ballMesh(s.species);
      if (b) {
        b.visible = !this.hidden;
        const u = s.animT;
        b.position.set(fx + Math.sin(u * 5) * 0.45, fy + 0.13, Z + 0.05);
        b.rotation.z = -u * 12;
        b.scale.setScalar(PET_SCALE[s.rarity] ?? 0.7);
      }
    } else if (this.ball) this.ball.visible = false;
    // Sniffer arrow.
    let target: { x: number; y: number } | null = null;
    if (sniffer) {
      try {
        target = ctx.pets.sniffTarget();
      } catch {
        target = null;
      }
    }
    if (sniffer && target && !this.hidden) {
      const a = this.arrowMesh();
      if (a) {
        const ax = sniffer.x;
        const ay = sniffer.y + 0.5 + Math.sin(this.t * 4) * 0.04;
        a.position.set(ax, ay, Z + 0.1);
        a.rotation.z = Math.atan2(-(target.y + 0.5) - ay, target.x + 0.5 - ax);
        a.visible = true;
      }
    } else if (this.arrow) this.arrow.visible = false;
  }
}
