/**
 * Lane F. The Hole Inspector in 3D (SPEC §11.1): a small, deadpan bureaucrat by your lift tower.
 * White hard hat with an orange band, round glasses, a magnificent walrus moustache, brown suit,
 * red tie, clipboard in one hand and a rubber stamp in the other. Original design.
 * Idle: breathing, blink, a glance toward the miner, the occasional pen tap. stamp() plays the
 * Hole Grade stamp (raise, slam onto the clipboard). Zero allocation per frame.
 */
import { BufferGeometry, Group, Mesh, type Material } from 'three';
import { GeoBuilder, xf } from './geo';

const PI = Math.PI;
const SKIN = 0xf0c4a0;
const SUIT = 0x7a6450;
const SUIT_DARK = 0x5e4b3a;
const SHIRT = 0xf6f3ea;
const TIE = 0xd8352e;
const HAT = 0xf7f7f2;
const BAND = 0xff8a2e;
const TACHE = 0x6d5a4a;
const DARK = 0x26222a;

export function buildInspectorBody(): BufferGeometry {
  const b = new GeoBuilder();
  for (const sx of [-0.06, 0.06]) {
    b.box(0.09, 0.05, 0.13, xf(sx, 0.025, 0.02), DARK);
    b.box(0.075, 0.13, 0.08, xf(sx, 0.11, 0), SUIT_DARK);
  }
  // Round little torso: jacket, shirt front, tie, buttons.
  b.ball(xf(0, 0.3, 0, 0, 0, 0, 0.16, 0.15, 0.13), SUIT, 10, 8);
  b.box(0.07, 0.14, 0.02, xf(0, 0.33, 0.12), SHIRT);
  b.box(0.03, 0.11, 0.015, xf(0, 0.32, 0.133), TIE);
  b.box(0.04, 0.03, 0.016, xf(0, 0.385, 0.134), TIE);
  for (let i = 0; i < 2; i++) b.ball(xf(0.05, 0.27 - i * 0.05, 0.125, 0, 0, 0, 0.01), 0xe2b23f, 4, 3);
  // Left arm holding the clipboard in front of the chest.
  b.box(0.06, 0.15, 0.07, xf(-0.16, 0.31, 0.04, 0.5, 0, -0.3), SUIT);
  b.box(0.17, 0.22, 0.015, xf(-0.07, 0.31, 0.15, -0.35, 0, 0.12), 0xa8743f);
  b.box(0.145, 0.18, 0.006, xf(-0.07, 0.3, 0.16, -0.35, 0, 0.12), 0xfbf8ef);
  for (let i = 0; i < 4; i++) b.box(0.1, 0.008, 0.004, xf(-0.07, 0.35 - i * 0.035, 0.168 - i * 0.012, -0.35, 0, 0.12), 0x9aa0b0);
  b.box(0.06, 0.025, 0.02, xf(-0.06, 0.415, 0.19, -0.35, 0, 0.12), 0xc9ccd2);
  b.ball(xf(-0.15, 0.25, 0.14, 0, 0, 0, 0.03), SKIN, 5, 4);
  return b.build();
}

/** Head (origin at the neck), facing +z. */
export function buildInspectorHead(): BufferGeometry {
  const b = new GeoBuilder();
  b.ball(xf(0, 0.11, 0, 0, 0, 0, 0.12, 0.12, 0.11), SKIN, 10, 8);
  for (const sx of [-0.115, 0.115]) b.ball(xf(sx, 0.1, 0, 0, 0, 0, 0.025), SKIN, 5, 4);
  // Big round nose and a walrus moustache drooping over the mouth.
  b.ball(xf(0, 0.09, 0.115, 0, 0, 0, 0.035), 0xe59f85, 6, 5);
  for (const sx of [-1, 1]) {
    b.ball(xf(sx * 0.045, 0.055, 0.1, 0, sx * 0.3, sx * 0.35, 0.06, 0.028, 0.03), TACHE, 7, 5);
    b.ball(xf(sx * 0.085, 0.035, 0.085, 0, sx * 0.5, sx * 0.9, 0.03, 0.018, 0.02), TACHE, 5, 4);
  }
  // Bushy eyebrows and round glasses.
  for (const sx of [-0.045, 0.045]) {
    b.box(0.05, 0.014, 0.014, xf(sx, 0.165, 0.104, 0, 0, sx > 0 ? -0.15 : 0.15), TACHE);
    b.torus(0.025, 0.005, 3, 10, PI * 2, xf(sx, 0.13, 0.112), DARK);
  }
  b.box(0.03, 0.005, 0.005, xf(0, 0.135, 0.116), DARK);
  // Hard hat: dome, brim, orange band, ridge.
  b.dome(xf(0, 0.165, 0, 0, 0, 0, 0.13, 0.1, 0.125), HAT, 10, 4);
  b.cyl(0.155, 0.155, 0.018, 12, xf(0, 0.17, 0.01), HAT);
  b.cyl(0.132, 0.132, 0.025, 12, xf(0, 0.185, 0), BAND);
  b.box(0.022, 0.022, 0.24, xf(0, 0.262, 0), 0xe8e8e2);
  return b.build();
}

/** Eyes behind the glasses (origin at the eye line, blink = scale y). */
export function buildInspectorEyes(): BufferGeometry {
  const b = new GeoBuilder();
  for (const sx of [-0.045, 0.045]) b.ball(xf(sx, 0, 0, 0, 0, 0, 0.012, 0.016, 0.008), DARK, 5, 4);
  return b.build();
}

/** Right arm + rubber stamp (origin at the shoulder, hanging along -y). */
export function buildInspectorArm(): BufferGeometry {
  const b = new GeoBuilder();
  b.box(0.06, 0.15, 0.07, xf(0, -0.07, 0), SUIT);
  b.ball(xf(0, -0.15, 0, 0, 0, 0, 0.03), SKIN, 5, 4);
  b.cyl(0.018, 0.022, 0.06, 6, xf(0, -0.17, 0.0), TIE);
  b.ball(xf(0, -0.145, 0, 0, 0, 0, 0.022), TIE, 5, 4);
  b.box(0.06, 0.02, 0.045, xf(0, -0.205, 0), DARK);
  return b.build();
}

export class InspectorModel {
  readonly root = new Group();
  private readonly body: Mesh;
  private readonly head: Mesh;
  private readonly eyes: Mesh;
  private readonly arm = new Group();
  private t = 0;
  private stampT = -1;
  private tapIn = 4;
  private tapT = -1;
  private blinkIn = 3;
  private blinkT = 0;
  private hopT = -1;
  private look = 0;

  constructor(mat: Material, x: number, z: number) {
    this.root.name = 'inspector';
    this.body = new Mesh(buildInspectorBody(), mat);
    this.head = new Mesh(buildInspectorHead(), mat);
    this.head.position.set(0, 0.43, 0);
    this.eyes = new Mesh(buildInspectorEyes(), mat);
    this.eyes.position.set(0, 0.13, 0.108);
    this.head.add(this.eyes);
    const armMesh = new Mesh(buildInspectorArm(), mat);
    this.arm.add(armMesh);
    this.arm.position.set(0.16, 0.4, 0.19);
    this.root.add(this.body, this.head, this.arm);
    this.root.position.set(x, 0, z);
    this.root.rotation.y = 0.25;
    this.root.scale.setScalar(1.05);
  }

  /** Play the Hole Grade stamp. */
  stamp(): void {
    this.stampT = 0;
  }

  /** A startled little hop (rebirth landing). */
  hop(): void {
    this.hopT = 0;
  }

  update(dt: number, visible: boolean, minerX: number): void {
    this.root.visible = visible;
    if (!visible) return;
    this.t += dt;
    const r = this.root;
    // Breathing + hop.
    let y = 0;
    if (this.hopT >= 0) {
      this.hopT += dt;
      const k = this.hopT / 0.45;
      if (k >= 1) this.hopT = -1;
      else y = Math.sin(k * PI) * 0.12;
    }
    r.position.y = y;
    this.body.scale.set(1, 1 + Math.sin(this.t * 2.1) * 0.015, 1);
    // Glance toward the miner (head turn), clamped.
    const want = Math.max(-0.7, Math.min(0.7, (minerX - r.position.x) * 0.35));
    this.look += (want - this.look) * (1 - Math.exp(-3 * dt));
    this.head.rotation.y = this.look - 0.25;
    this.head.rotation.z = Math.sin(this.t * 0.9) * 0.03;
    // Blink.
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) {
      this.blinkT = 0.12;
      this.blinkIn = 2.6 + ((this.t * 5.31) % 3);
    }
    if (this.blinkT > 0) this.blinkT = Math.max(0, this.blinkT - dt);
    this.eyes.scale.y = this.blinkT > 0 ? 0.15 : 1;
    // Arm: stamp > pen tap > rest.
    let a = 0.15;
    if (this.stampT >= 0) {
      this.stampT += dt;
      const s = this.stampT;
      if (s < 0.35) a = -2.5 * smooth(s / 0.35);
      else if (s < 0.45) a = -2.5 + 1.55 * ((s - 0.35) / 0.1);
      else if (s < 0.9) a = -0.95;
      else if (s < 1.2) a = -0.95 + 1.1 * smooth((s - 0.9) / 0.3);
      else this.stampT = -1;
      if (s >= 0.45 && s < 0.5) this.head.position.y = 0.43 - 0.012;
      else this.head.position.y = 0.43;
    } else {
      this.tapIn -= dt;
      if (this.tapIn <= 0) {
        this.tapT = 0;
        this.tapIn = 4.5 + ((this.t * 3.7) % 4);
      }
      if (this.tapT >= 0) {
        this.tapT += dt;
        if (this.tapT > 0.8) this.tapT = -1;
        else a = -0.75 + Math.abs(Math.sin(this.tapT * 12)) * 0.12;
      }
    }
    this.arm.rotation.z = a;
  }

  dispose(): void {
    this.body.geometry.dispose();
    this.head.geometry.dispose();
    this.eyes.geometry.dispose();
  }
}

function smooth(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
