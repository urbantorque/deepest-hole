/**
 * Lane A render: the surface lawn (SPEC §14 "Surface", §5 lift towers). Only visible while the camera
 * is near the surface. Lane F adds the Inspector, Museum, plinths and skeletons at SURFACE_LAYOUT.
 * Draw calls: sky (unlit gradient), scenery (lawn, hills, trees, sell stand, shop hut, egg pedestal),
 * towers (8 lift towers, rebuilt with crew colours on a new field), clouds.
 */
import {
  BoxGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SphereGeometry,
  type Material,
} from 'three';
import { FIELD_COLS, LANE_COUNT, PLAYER_LANE, SURFACE_LAYOUT, laneCenterX } from '../core/field';
import { hash01 } from '../core/rng';
import { TOWER_WHEEL_Y } from './fx';
import { GeoBuilder, xform } from './geo';

const SKY_HORIZON = 0xd8f1ff;
const SKY_MID = 0x8cc8f5;
const SKY_TOP = 0x3f8fe3;
export const PLAYER_TOWER_COLOR = 0xf2b632;

function lawnShade(px: number, _py: number, pz: number): number {
  const n = hash01(7, Math.floor(px * 0.7), Math.floor(pz * 0.7), 0x11);
  const far = Math.min(1, -pz / 70);
  return (0.88 + 0.18 * n) * (1 + 0.12 * far);
}

/** A-frame lift tower over a lane, wheel at TOWER_WHEEL_Y. */
function addTower(b: GeoBuilder, cx: number, steel: number, flag: number): void {
  const legTopY = 4.25;
  for (const side of [-1, 1]) {
    const bx = cx + side * 3.0;
    const tx = cx + side * 0.55;
    const dx = tx - bx;
    const dy = legTopY;
    const len = Math.sqrt(dx * dx + dy * dy);
    const rz = -Math.atan2(dx, dy);
    for (const z of [-0.25, 0.25]) b.add(new BoxGeometry(0.14, len, 0.14), xform((bx + tx) / 2, dy / 2, z, 0, 0, rz), steel);
    // braces between front/back legs
    for (const t of [0.3, 0.65]) b.add(new BoxGeometry(0.08, 0.08, 0.5), xform(bx + dx * t, dy * t, 0), steel);
  }
  for (const t of [0.3, 0.65]) {
    const half = 3.0 - (3.0 - 0.55) * t;
    b.add(new BoxGeometry(half * 2, 0.08, 0.08), xform(cx, legTopY * t, 0.25), steel);
  }
  b.add(new BoxGeometry(1.5, 0.16, 0.62), xform(cx, legTopY + 0.08, 0), steel);
  b.add(new CylinderGeometry(0.42, 0.42, 0.12, 10), xform(cx, TOWER_WHEEL_Y, 0.36, Math.PI / 2, 0, 0), 0x6c727a);
  b.add(new CylinderGeometry(0.1, 0.1, 0.16, 6), xform(cx, TOWER_WHEEL_Y, 0.38, Math.PI / 2, 0, 0), 0x2b2b2b);
  b.add(new BoxGeometry(0.05, 1.0, 0.05), xform(cx + 0.7, legTopY + 0.6, 0), 0x3a3a3a);
  b.add(new BoxGeometry(0.55, 0.32, 0.03), xform(cx + 0.98, legTopY + 0.92, 0), flag);
}

function addTree(b: GeoBuilder, x: number, z: number, s: number, tone: number): void {
  b.add(new CylinderGeometry(0.14 * s, 0.2 * s, 1.1 * s, 5), xform(x, 0.55 * s, z), 0x7a4f2c);
  b.add(new IcosahedronGeometry(0.85 * s, 0), xform(x, 1.55 * s, z), tone, 0, (_x, _y, _z, _nx, ny) => 0.8 + 0.25 * ny);
}

function addSellStand(b: GeoBuilder): void {
  const { x, z } = SURFACE_LAYOUT.sellStand;
  b.add(new BoxGeometry(1.5, 0.75, 0.7), xform(x, 0.375, z), 0xb57a45);
  b.add(new BoxGeometry(1.62, 0.08, 0.8), xform(x, 0.79, z), 0xd99a5c);
  for (const sx of [-0.7, 0.7]) for (const sz of [-0.3, 0.3]) b.add(new BoxGeometry(0.08, 1.75, 0.08), xform(x + sx, 0.875, z + sz), 0x8a5a33);
  for (let i = 0; i < 5; i++) b.add(new BoxGeometry(0.34, 0.06, 1.0), xform(x - 0.68 + i * 0.34, 1.78, z + 0.05, 0.25, 0, 0), i % 2 ? 0xfff2d6 : 0xe8483c);
  b.add(new CylinderGeometry(0.32, 0.32, 0.07, 14), xform(x, 2.22, z + 0.1, Math.PI / 2, 0, 0), 0xffc83a, 0.3);
  b.add(new CylinderGeometry(0.22, 0.22, 0.08, 14), xform(x, 2.22, z + 0.12, Math.PI / 2, 0, 0), 0xffe07a, 0.3);
  b.add(new BoxGeometry(0.42, 0.42, 0.42), xform(x - 1.05, 0.21, z - 0.15, 0, 0.3, 0), 0xc08850);
  b.add(new BoxGeometry(0.32, 0.32, 0.32), xform(x - 1.0, 0.58, z - 0.15, 0, -0.2, 0), 0xb07840);
  // Coin pile on the counter.
  for (let i = 0; i < 4; i++) b.add(new CylinderGeometry(0.09, 0.09, 0.04, 8), xform(x + 0.3 + (i % 2) * 0.12, 0.85 + Math.floor(i / 2) * 0.045, z + 0.1), 0xffc83a, 0.25);
}

function addShopHut(b: GeoBuilder): void {
  const { x, z } = SURFACE_LAYOUT.shopHut;
  b.add(new BoxGeometry(2.4, 1.7, 2.0), xform(x, 0.85, z), 0xeed9b0);
  for (const sx of [-1.2, 1.2]) b.add(new BoxGeometry(0.14, 1.72, 0.14), xform(x + sx, 0.86, z + 1.0), 0x8a5a33);
  // Pitched roof: triangular prism (apex up), running front to back.
  b.add(new CylinderGeometry(1.6, 1.6, 2.4, 3), xform(x, 2.1, z, -Math.PI / 2, 0, 0, 1, 1, 0.5), 0xb5452f, 0, (_x, _y, _z, _nx, ny) => 0.8 + 0.25 * ny);
  b.add(new BoxGeometry(0.6, 1.05, 0.06), xform(x - 0.4, 0.525, z + 1.02), 0x5a3a22);
  b.add(new BoxGeometry(0.06, 0.06, 0.08), xform(x - 0.2, 0.55, z + 1.06), 0xffcc3a);
  b.add(new BoxGeometry(0.55, 0.45, 0.06), xform(x + 0.6, 1.0, z + 1.02), 0xffe9a8, 0.55);
  // Sign with a pickaxe.
  b.add(new BoxGeometry(1.3, 0.38, 0.07), xform(x, 1.52, z + 1.08), 0x3b6fb5);
  b.add(new BoxGeometry(0.05, 0.3, 0.04), xform(x, 1.52, z + 1.13, 0, 0, 0.6), 0x8a5a33);
  b.add(new BoxGeometry(0.28, 0.06, 0.04), xform(x + 0.06, 1.6, z + 1.14, 0, 0, 0.6), 0xd8dde3);
}

function addEggPedestal(b: GeoBuilder): void {
  const { x, z } = SURFACE_LAYOUT.eggPedestal;
  b.add(new CylinderGeometry(0.5, 0.58, 0.3, 8), xform(x, 0.15, z), 0x9aa0a8);
  b.add(new CylinderGeometry(0.32, 0.36, 0.5, 8), xform(x, 0.55, z), 0xb4bac2);
  b.add(new CylinderGeometry(0.48, 0.44, 0.12, 8), xform(x, 0.86, z), 0x9aa0a8);
}

/** The egg resting on the pedestal: added last to the scenery, so a draw range can leave it out (lane H). */
function addPedestalEgg(b: GeoBuilder): void {
  const { x, z } = SURFACE_LAYOUT.eggPedestal;
  b.add(new SphereGeometry(0.28, 10, 8), xform(x, 1.26, z, 0, 0, 0.1, 1, 1.3, 1), 0xfff1d0, 0.1);
  const spots = [
    [-0.12, 1.34, 0.2],
    [0.1, 1.18, 0.22],
    [0.04, 1.46, 0.17],
    [-0.16, 1.12, 0.17],
  ];
  for (const [sx, sy, sz] of spots) b.add(new SphereGeometry(0.055, 5, 4), xform(x + sx, sy, z + sz), 0xc98a4a);
}

export class Surface {
  readonly group = new Group();
  private readonly sky: Mesh;
  private readonly scenery: Mesh;
  private towers: Mesh;
  private readonly clouds: Mesh;
  private readonly lit: Material;
  /** First vertex of the pedestal's egg in the scenery geometry (lane H). */
  private readonly eggFrom: number;
  private eggShown = true;

  constructor(lit: Material) {
    this.lit = lit;
    this.group.name = 'surface';

    // Sky: unlit vertex-colour gradient far behind, plus a sun.
    const sb = new GeoBuilder();
    sb.quad(-160, -60, -110, 220, -60, -110, 220, 3, -110, -160, 3, -110, SKY_HORIZON, SKY_HORIZON, SKY_HORIZON, SKY_HORIZON);
    sb.quad(-160, 3, -110, 220, 3, -110, 220, 18, -110, -160, 18, -110, SKY_HORIZON, SKY_HORIZON, SKY_MID, SKY_MID);
    sb.quad(-160, 18, -110, 220, 18, -110, 220, 80, -110, -160, 80, -110, SKY_MID, SKY_MID, SKY_TOP, SKY_TOP);
    sb.add(new CircleGeometry(7.5, 18), xform(70, 24, -108), 0xeaf7ff);
    sb.add(new CircleGeometry(5, 18), xform(70, 24, -107), 0xfff3c4);
    this.sky = new Mesh(sb.build(), new MeshBasicMaterial({ vertexColors: true, depthWrite: false }));
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;

    // Scenery: lawn, hills, trees, props.
    const b = new GeoBuilder();
    b.add(new PlaneGeometry(200, 80, 40, 16), xform(FIELD_COLS / 2, 0, -0.5 - 40, -Math.PI / 2, 0, 0), 0x5cbf3a, 0, lawnShade);
    const hills: [number, number, number, number, number, number][] = [
      [-30, -62, 26, 8, 12, 0x4fae3a],
      [12, -70, 30, 10, 14, 0x5cba44],
      [52, -64, 24, 7, 11, 0x46a336],
      [88, -70, 30, 9, 14, 0x55b03f],
      [30, -95, 60, 16, 20, 0x86bfa6],
      [-40, -92, 50, 14, 18, 0x7db69c],
    ];
    for (const [hx, hz, sx, sy, sz, tone] of hills) b.add(new IcosahedronGeometry(1, 1), xform(hx, -sy * 0.25, hz, 0, hash01(3, hx, hz, 1) * 3, 0, sx, sy, sz), tone, 0, (_x, _y, _z, _nx, ny) => 0.82 + 0.2 * ny);
    const trees: [number, number, number][] = [
      [-6, -7, 1.1], [-2, -12, 1.3], [3, -9, 1.0], [6, -15, 1.4], [-11, -14, 1.2], [48, -8, 1.1], [52, -12, 1.35], [57, -7, 1.0],
      [62, -14, 1.3], [44, -20, 1.5], [24, -26, 1.6], [12, -22, 1.4], [36, -30, 1.7], [70, -18, 1.4], [-18, -20, 1.5],
    ];
    for (let i = 0; i < trees.length; i++) {
      const [tx, tz, s] = trees[i];
      addTree(b, tx, tz, s, i % 3 === 0 ? 0x3f9a34 : i % 3 === 1 ? 0x4fb33d : 0x5cbf48);
    }
    addSellStand(b);
    addShopHut(b);
    addEggPedestal(b);
    // Roadmap Phase 4 (lane H): the pedestal's egg is the scenery's last vertices; setPedestalEgg()
    // leaves it out while the 3D hatch stage puts its own egg there (no extra draw call).
    this.eggFrom = b.vertexCount;
    addPedestalEgg(b);
    this.scenery = new Mesh(b.build(), lit);
    this.scenery.frustumCulled = false;

    this.towers = new Mesh(this.towerGeometry(null), lit);
    this.towers.frustumCulled = false;

    // Clouds: chunky white puffs, one draw call; drift gently.
    const cb = new GeoBuilder();
    const clouds: [number, number, number, number][] = [
      [-8, 13, -52, 1.0], [14, 15, -64, 1.3], [36, 12, -50, 0.9], [58, 16, -70, 1.4], [80, 13, -58, 1.1], [26, 18, -80, 1.6],
    ];
    for (let c = 0; c < clouds.length; c++) {
      const [x, y, z, s] = clouds[c];
      for (let k = 0; k < 4; k++) {
        const ox = (k - 1.5) * 1.9 * s;
        const r = (k === 1 || k === 2 ? 2.1 : 1.5) * s;
        cb.add(new IcosahedronGeometry(r, 0), xform(x + ox, y + (k === 1 ? 0.7 : 0) * s, z, 0, hash01(5, c, k, 2) * 3, 0, 1, 0.8, 0.8), 0xffffff, 0.6, (_x, _y, _z, _nx, ny) => (ny < -0.3 ? 0.86 : 1));
      }
    }
    this.clouds = new Mesh(cb.build(), lit);
    this.clouds.frustumCulled = false;

    this.group.add(this.sky, this.scenery, this.towers, this.clouds);
  }

  private towerGeometry(crewColors: readonly number[] | null) {
    const b = new GeoBuilder();
    let r = 0;
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const cx = laneCenterX(lane) + 0.5;
      if (lane === PLAYER_LANE) addTower(b, cx, PLAYER_TOWER_COLOR, 0xffffff);
      else {
        const flag = crewColors && r < crewColors.length ? crewColors[r] : 0x888888;
        addTower(b, cx, 0x9a7a58, flag);
        r++;
      }
    }
    return b.build();
  }

  /** Rebuild towers with crew flag colours in RIVAL_LANES order (new field / rebirth). */
  setCrewColors(colors: readonly number[]): void {
    const old = this.towers.geometry;
    this.towers.geometry = this.towerGeometry(colors);
    old.dispose();
  }

  update(realTime: number, visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;
    this.clouds.position.x = Math.sin(realTime * 0.025) * 7;
  }

  /** Roadmap Phase 4 (lane H): show or leave out the egg on the pedestal (the hatch stage replaces it). */
  setPedestalEgg(on: boolean): void {
    if (on === this.eggShown) return;
    this.eggShown = on;
    this.scenery.geometry.setDrawRange(0, on ? Infinity : this.eggFrom);
  }

  get material(): Material {
    return this.lit;
  }
}
