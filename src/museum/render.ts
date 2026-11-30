/**
 * Lane F. Museum visuals (SPEC §10.2-10.4, §14 "Surface", §18):
 *  - the Museum building on the lawn at SURFACE_LAYOUT.museum,
 *  - a little plinth per found Weird Find with its code-built mini model (SURFACE_LAYOUT.plinths,
 *    two rows of fixed slots by find id, so the lawn fills up over time),
 *  - a big low-poly skeleton per completed fossil set (SURFACE_LAYOUT.skeletons),
 *  - props inside discovered Buried Rooms (hut, lantern, note, nest, bones, rowboat...), behind
 *    the cut plane, from ctx.world.rooms() + ROOM_DEFS props. QA R3-13: a room's props are built
 *    hidden once the camera is within ROOM_PREBUILD_ROWS of it and shown when it is discovered, so
 *    they are on screen in the frame the room opens.
 * Surface groups exist only while the camera is near the surface; room props only near their room.
 *
 * Perf (QA R1-11): nothing is built inside a discovery event. refreshFinds/refreshRooms/... only
 * mark work; update() does at most ONE unit of it (one find model, one room's props, the skeletons,
 * or the final plinth merge), from requestIdleCallback when the browser has one (else inline).
 * Each find's model is built once and cached as typed arrays, so a new find costs one small model
 * plus a memcpy merge instead of rebuilding every plinth. The model code is JIT-warmed at init.
 * flush() finishes all pending work at once (boot, tests). update() allocates nothing when idle.
 */
import { BufferAttribute, BufferGeometry, Group, Mesh, type Material } from 'three';
import { FINDS } from '../content/finds';
import { ROOM_DEFS } from '../content/rooms';
import type { Ctx } from '../core/context';
import type { RoomPlacement } from '../core/contracts';
import { SURFACE_LAYOUT } from '../core/field';
import { GeoBuilder } from '../characters/geo';
import { IDLE_MUSEUM, idleMeter, idleNow } from '../render/idle';
import { buildFindModel, buildMuseumBuilding, buildPlinth, buildRoomProp, buildSkeleton } from './models';

/** Plinth slots per row (two rows: 40 finds). */
export const PLINTHS_PER_ROW = 20;
const PLINTH_ROW_Z = [SURFACE_LAYOUT.plinths.z, SURFACE_LAYOUT.plinths.z - 0.55];
/** Camera y above which the lawn props are shown (Lane A shows the surface over a similar range). */
const SURFACE_CAM_Y = -26;
/** Room props are shown while the camera is within this many rows of the room. */
const ROOM_NEAR_ROWS = 28;
/**
 * QA R3-13: a room's props are built (in idle time, hidden) once the camera comes within this many
 * rows of the room, discovered or not, so they are there the moment it opens. Room depths are fixed
 * per field; this is well beyond the terrain chunk window (±2 screens), as for Gerald.
 */
export const ROOM_PREBUILD_ROWS = 120;
/**
 * QA R2-30: Buried Room props are pressed into the back of the room, z in [ROOM_PROP_BACK_Z,
 * ROOM_PROP_FRONT_Z], behind the miner (his body reaches z -0.2 at most when turned) and his pets,
 * so a miner falling through a room always reads in front of the hut or the rowboat. Only depth
 * changes: the props keep their size, shading (normals untouched) and depth testing, so nothing
 * hides them that did not before. The room's back wall is at z -0.5 (render/mesher BACK_Z).
 */
export const ROOM_PROP_BACK_Z = -0.495;
export const ROOM_PROP_FRONT_Z = -0.26;
/**
 * Every prop as built (models.ts) lies inside this depth range: the hut roof reaches -0.54, the
 * nest's front twigs 0.303. The press is then a pure affine squash; the clamp in roomPropZ is only
 * a guard, because clamped parts would land on one plane and z-fight (tests/f-museum checks it).
 */
export const PROP_MODEL_BACK_Z = -0.56;
export const PROP_MODEL_FRONT_Z = 0.32;

/** Map a prop vertex depth into the back of the room (monotonic, clamped). */
export function roomPropZ(z: number): number {
  const t = (z - PROP_MODEL_BACK_Z) / (PROP_MODEL_FRONT_Z - PROP_MODEL_BACK_Z);
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return ROOM_PROP_BACK_Z + c * (ROOM_PROP_FRONT_Z - ROOM_PROP_BACK_Z);
}

/** Press a built room-prop geometry into the back of the room (QA R2-30). */
function pressBack(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position');
  const a = p.array as Float32Array;
  for (let i = 2; i < a.length; i += 3) a[i] = roomPropZ(a[i]);
  p.needsUpdate = true;
  g.computeBoundingSphere();
  return g;
}

export interface MuseumRender {
  readonly group: Group;
  update(dt: number): void;
  refreshFinds(): void;
  refreshSkeletons(): void;
  refreshRooms(): void;
  refreshAll(): void;
  /** Finish every pending rebuild now (boot, tests). */
  flush(): void;
  /** Rebuild work still waiting (0 = up to date). */
  pendingWork(): number;
  /** Triangles currently built (tests / budget checks). */
  triangles(): number;
}

/** requestIdleCallback-like scheduler; null = do the work inline in update(). */
export type MuseumIdle = (fn: (deadline: { didTimeout: boolean; timeRemaining(): number }) => void) => void;

function defaultIdle(): MuseumIdle | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { requestIdleCallback?: (fn: IdleRequestCallback, o?: IdleRequestOptions) => number };
  const ric = w.requestIdleCallback;
  if (typeof ric !== 'function') return null;
  const opts: IdleRequestOptions = { timeout: 400 };
  return (fn) => {
    ric.call(window, fn, opts);
  };
}

/** One find's plinth + model, built once (world space) and merged into the plinths mesh. */
interface FindPart {
  pos: Float32Array;
  nor: Float32Array;
  col: Float32Array;
}

/** World x of plinth slot `id` (0..39). */
export function plinthX(id: number): number {
  const L = SURFACE_LAYOUT.plinths;
  const col = id % PLINTHS_PER_ROW;
  return L.x0 + ((L.x1 - L.x0) * col) / (PLINTHS_PER_ROW - 1);
}

export function plinthZ(id: number): number {
  const row = Math.floor(id / PLINTHS_PER_ROW) % PLINTH_ROW_Z.length;
  return PLINTH_ROW_Z[row];
}

/** The back row sits half a slot over so it peeks between the front plinths. */
function plinthXOffset(id: number): number {
  const L = SURFACE_LAYOUT.plinths;
  const row = Math.floor(id / PLINTHS_PER_ROW) % 2;
  return row ? (L.x1 - L.x0) / (PLINTHS_PER_ROW - 1) / 2 : 0;
}

export function skeletonX(set: number): number {
  const L = SURFACE_LAYOUT.skeletons;
  const slot = (L.x1 - L.x0) / 4;
  return L.x0 + slot * (set + 0.5);
}

interface RoomMesh {
  roomId: number;
  x0: number;
  y0: number;
  h: number;
  mesh: Mesh | null;
  glow: Mesh | null;
}

export function createMuseumRender(ctx: Ctx, opts: { idle?: MuseumIdle | null } = {}): MuseumRender {
  const idle: MuseumIdle | null = opts.idle !== undefined ? opts.idle : defaultIdle();
  const scene = ctx.render.scene;
  const mat: Material = ctx.render.createLitMaterial();
  const glowMat: Material = ctx.render.createLitMaterial({ emissive: 0xc0a050 });

  const group = new Group();
  group.name = 'museum';
  const surface = new Group();
  surface.name = 'museum-surface';
  group.add(surface);
  const roomsGroup = new Group();
  roomsGroup.name = 'museum-rooms';
  group.add(roomsGroup);
  scene.add(group);

  // The building never changes.
  const bb = new GeoBuilder();
  buildMuseumBuilding(bb, SURFACE_LAYOUT.museum.x, SURFACE_LAYOUT.museum.z);
  const building = new Mesh(bb.build(), mat);
  building.name = 'museum-building';
  building.matrixAutoUpdate = false;
  surface.add(building);

  const plinths = new Mesh(new BufferGeometry(), mat);
  plinths.name = 'museum-plinths';
  plinths.matrixAutoUpdate = false;
  surface.add(plinths);
  const skeletons = new Mesh(new BufferGeometry(), mat);
  skeletons.name = 'museum-skeletons';
  skeletons.matrixAutoUpdate = false;
  surface.add(skeletons);

  let findSig = -1;
  let setSig = -1;
  let roomSig = -1;
  let checkT = 0;
  const roomMeshes: RoomMesh[] = [];
  const findParts: (FindPart | null)[] = [];
  for (let i = 0; i < FINDS.length; i++) findParts.push(null);
  let findsDirty = false;
  let setsDirty = false;
  let roomsDirty = false;
  let idleQueued = false;
  let builtField = -1;

  function findSignature(): number {
    const f = ctx.state.finds;
    let h = 7;
    for (let i = 0; i < f.length; i++) if (f[i]) h = (Math.imul(h, 31) + i + 1) | 0;
    return h;
  }

  function setSignature(): number {
    const f = ctx.state.fossils;
    let h = 3;
    for (let s = 0; s < f.length; s++) {
      let all = f[s].length > 0;
      for (let p = 0; p < f[s].length; p++) if (!f[s][p]) all = false;
      if (all) h = (Math.imul(h, 17) + s + 1) | 0;
    }
    return h;
  }

  function roomSignature(): number {
    const r = ctx.state.rooms;
    let h = 5;
    for (let i = 0; i < r.length; i++) if (r[i]) h = (Math.imul(h, 13) + i + 1) | 0;
    return (h + Math.imul(ctx.state.fieldNumber, 977)) | 0;
  }

  function buildFindPart(id: number): FindPart {
    const b = new GeoBuilder();
    const def = FINDS[id];
    const x = plinthX(id) + plinthXOffset(id);
    const z = plinthZ(id);
    const top = buildPlinth(b, x, z, def.tier);
    buildFindModel(b, def.icon, def.tier, x, top, z, 1);
    const g = b.build();
    const part: FindPart = {
      pos: g.getAttribute('position').array as Float32Array,
      nor: g.getAttribute('normal').array as Float32Array,
      col: g.getAttribute('color').array as Float32Array,
    };
    g.dispose();
    return part;
  }

  /** The next found find without a cached model, or -1. */
  function missingFind(): number {
    const f = ctx.state.finds;
    for (let id = 0; id < f.length && id < FINDS.length; id++) if (f[id] && !findParts[id]) return id;
    return -1;
  }

  /** Merge the cached parts of every found find into the plinths mesh (one draw call). */
  function mergeFinds(): void {
    findSig = findSignature();
    const f = ctx.state.finds;
    let n = 0;
    for (let id = 0; id < f.length && id < FINDS.length; id++) {
      const p = findParts[id];
      if (f[id] && p) n += p.pos.length;
    }
    const pos = new Float32Array(n);
    const nor = new Float32Array(n);
    const col = new Float32Array(n);
    let o = 0;
    for (let id = 0; id < f.length && id < FINDS.length; id++) {
      const p = findParts[id];
      if (!f[id] || !p) continue;
      pos.set(p.pos, o);
      nor.set(p.nor, o);
      col.set(p.col, o);
      o += p.pos.length;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setAttribute('color', new BufferAttribute(col, 3));
    if (n > 0) {
      g.computeBoundingSphere();
      g.computeBoundingBox();
    }
    plinths.geometry.dispose();
    plinths.geometry = g;
    plinths.visible = n > 0;
  }

  function rebuildSkeletons(): void {
    setSig = setSignature();
    const b = new GeoBuilder();
    const f = ctx.state.fossils;
    for (let s = 0; s < f.length; s++) {
      let all = f[s].length > 0;
      for (let p = 0; p < f[s].length; p++) if (!f[s][p]) all = false;
      if (all) buildSkeleton(b, s, skeletonX(s), SURFACE_LAYOUT.skeletons.z);
    }
    skeletons.geometry.dispose();
    skeletons.geometry = b.build();
    skeletons.visible = b.vertexCount > 0;
  }

  function disposeRooms(): void {
    for (const r of roomMeshes) {
      if (r.mesh) {
        roomsGroup.remove(r.mesh);
        r.mesh.geometry.dispose();
      }
      if (r.glow) {
        roomsGroup.remove(r.glow);
        r.glow.geometry.dispose();
      }
    }
    roomMeshes.length = 0;
  }

  function buildRoom(pl: RoomPlacement): RoomMesh {
    const def = ROOM_DEFS[pl.roomId];
    const b = new GeoBuilder();
    const g = new GeoBuilder();
    if (def) {
      const floorY = -(pl.y0 + pl.h - 1);
      const ceilY = -(pl.y0 + 1);
      for (const prop of def.props) {
        const cx = pl.x0 + prop.cx;
        const cy = pl.y0 + prop.cy;
        buildRoomProp(b, g, prop.kind, { x: cx + 0.5, y: -(cy + 0.5), floorY, ceilY });
      }
    }
    const rm: RoomMesh = { roomId: pl.roomId, x0: pl.x0, y0: pl.y0, h: pl.h, mesh: null, glow: null };
    if (b.vertexCount > 0) {
      rm.mesh = new Mesh(pressBack(b.build()), mat);
      rm.mesh.name = 'room-props-' + pl.roomId;
      rm.mesh.matrixAutoUpdate = false;
      roomsGroup.add(rm.mesh);
    }
    if (g.vertexCount > 0) {
      rm.glow = new Mesh(pressBack(g.build()), glowMat);
      rm.glow.name = 'room-glow-' + pl.roomId;
      rm.glow.matrixAutoUpdate = false;
      roomsGroup.add(rm.glow);
    }
    return rm;
  }

  function placements(): readonly RoomPlacement[] {
    try {
      return ctx.world.rooms();
    } catch {
      return [];
    }
  }

  function hasRoom(roomId: number): boolean {
    for (let i = 0; i < roomMeshes.length; i++) if (roomMeshes[i].roomId === roomId) return true;
    return false;
  }

  /** The camera's row (rows grow downward; world y = -row). */
  function camRow(): number {
    return -ctx.render.camera.position.y;
  }

  /** Should this room's props exist now: discovered, or close enough to be reached soon (QA R3-13)? */
  function roomWanted(pl: RoomPlacement, cr: number): boolean {
    if (ctx.state.rooms[pl.roomId]) return true;
    return Math.abs(cr - (pl.y0 + pl.h * 0.5)) < ROOM_PREBUILD_ROWS;
  }

  /** A wanted room without props (checked at 2 Hz: at most 3 rooms per field). */
  function roomDue(): boolean {
    const pls = placements();
    const cr = camRow();
    for (let i = 0; i < pls.length; i++) if (!hasRoom(pls[i].roomId) && roomWanted(pls[i], cr)) return true;
    return false;
  }

  /**
   * One unit of room work: drop every room after a field change (new placements), else build the
   * props of ONE wanted room: a discovered one, or (QA R3-13) one the camera is approaching, built
   * hidden ahead of its discovery so it never builds in (or pops in after) the discovery frame.
   * Discovery only shows it (updateVisibility). Returns true when the rooms are up to date.
   */
  function stepRooms(): boolean {
    const field = ctx.state.fieldNumber;
    if (field !== builtField) {
      disposeRooms();
      builtField = field;
    }
    const pls = placements();
    // A room whose placement moved (a new world under the same field number): rebuild from scratch.
    for (let i = 0; i < roomMeshes.length; i++) {
      const rm = roomMeshes[i];
      let same = false;
      for (let j = 0; j < pls.length; j++) if (pls[j].roomId === rm.roomId && pls[j].x0 === rm.x0 && pls[j].y0 === rm.y0) same = true;
      if (!same) {
        disposeRooms();
        break;
      }
    }
    const cr = camRow();
    for (let i = 0; i < pls.length; i++) {
      const pl = pls[i];
      if (!hasRoom(pl.roomId) && roomWanted(pl, cr)) {
        roomMeshes.push(buildRoom(pl));
        return false;
      }
    }
    roomSig = roomSignature();
    return true;
  }

  /** Do ONE unit of pending work (rooms first: they are on screen when discovered). */
  function workOne(): void {
    if (roomsDirty) {
      if (stepRooms()) roomsDirty = false;
      return;
    }
    if (setsDirty) {
      rebuildSkeletons();
      setsDirty = false;
      return;
    }
    if (findsDirty) {
      const id = missingFind();
      if (id >= 0) findParts[id] = buildFindPart(id);
      else {
        mergeFinds();
        findsDirty = false;
      }
    }
  }

  function pendingWork(): number {
    return (roomsDirty ? 1 : 0) + (setsDirty ? 1 : 0) + (findsDirty ? 1 : 0);
  }

  function flush(): void {
    for (let guard = 0; guard < 400 && pendingWork() > 0; guard++) workOne();
  }

  function onIdle(): void {
    idleQueued = false;
    const t0 = idleNow();
    workOne();
    // Perf probe (QA R3-02): idle work is outside the frame timings.
    idleMeter.record(IDLE_MUSEUM, idleNow() - t0);
  }

  function camY(): number {
    return ctx.render.camera.position.y;
  }

  function updateVisibility(): void {
    const cy = camY();
    surface.visible = cy > SURFACE_CAM_Y;
    const seen = ctx.state.rooms;
    for (let i = 0; i < roomMeshes.length; i++) {
      const r = roomMeshes[i];
      const ry = -(r.y0 + r.h * 0.5);
      // Props built ahead of discovery stay hidden until the room opens (QA R3-13).
      const near = Math.abs(cy - ry) < ROOM_NEAR_ROWS && !!seen[r.roomId];
      if (r.mesh) r.mesh.visible = near;
      if (r.glow) r.glow.visible = near;
    }
  }

  // Boot: build what the save already holds. A throwaway model JIT-warms the model code so the
  // first find of the session is not built by cold code.
  buildFindPart(0);
  findsDirty = true;
  setsDirty = true;
  roomsDirty = true;
  flush();
  updateVisibility();

  return {
    group,
    update(dt: number): void {
      checkT -= dt;
      if (checkT <= 0) {
        // Cheap change detection (state may be replaced wholesale on load / rebirth).
        checkT = 0.5;
        if (findSignature() !== findSig) findsDirty = true;
        if (setSignature() !== setSig) setsDirty = true;
        if (roomSignature() !== roomSig || (!roomsDirty && roomDue())) roomsDirty = true;
      }
      if (pendingWork() > 0) {
        if (!idle) workOne();
        else if (!idleQueued) {
          idleQueued = true;
          idle(onIdle);
        }
      }
      updateVisibility();
    },
    refreshFinds(): void {
      findsDirty = true;
    },
    refreshSkeletons(): void {
      setsDirty = true;
    },
    refreshRooms(): void {
      roomsDirty = true;
    },
    refreshAll(): void {
      findsDirty = true;
      setsDirty = true;
      roomsDirty = true;
    },
    flush,
    pendingWork,
    triangles(): number {
      let n = 0;
      const add = (m: Mesh | null) => {
        if (!m) return;
        const p = m.geometry.getAttribute('position');
        if (p) n += p.count / 3;
      };
      add(building);
      add(plinths);
      add(skeletons);
      for (const r of roomMeshes) {
        add(r.mesh);
        add(r.glow);
      }
      return n;
    },
  };
}
