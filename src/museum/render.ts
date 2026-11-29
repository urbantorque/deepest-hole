/**
 * Lane F. Museum visuals (SPEC §10.2-10.4, §14 "Surface", §18):
 *  - the Museum building on the lawn at SURFACE_LAYOUT.museum,
 *  - a little plinth per found Weird Find with its code-built mini model (SURFACE_LAYOUT.plinths,
 *    two rows of fixed slots by find id, so the lawn fills up over time),
 *  - a big low-poly skeleton per completed fossil set (SURFACE_LAYOUT.skeletons),
 *  - props inside discovered Buried Rooms (hut, lantern, note, nest, bones, rowboat...), behind
 *    the cut plane, from ctx.world.rooms() + ROOM_DEFS props.
 * Surface groups exist only while the camera is near the surface; room props only near their room.
 * Geometry is rebuilt only when the collection changes (rare); update() is allocation-free.
 */
import { BufferGeometry, Group, Mesh, type Material } from 'three';
import { FINDS } from '../content/finds';
import { ROOM_DEFS } from '../content/rooms';
import type { Ctx } from '../core/context';
import type { RoomPlacement } from '../core/contracts';
import { SURFACE_LAYOUT } from '../core/field';
import { GeoBuilder } from '../characters/geo';
import { buildFindModel, buildMuseumBuilding, buildPlinth, buildRoomProp, buildSkeleton } from './models';

/** Plinth slots per row (two rows: 40 finds). */
export const PLINTHS_PER_ROW = 20;
const PLINTH_ROW_Z = [SURFACE_LAYOUT.plinths.z, SURFACE_LAYOUT.plinths.z - 0.55];
/** Camera y above which the lawn props are shown (Lane A shows the surface over a similar range). */
const SURFACE_CAM_Y = -26;
/** Room props are shown while the camera is within this many rows of the room. */
const ROOM_NEAR_ROWS = 28;

export interface MuseumRender {
  readonly group: Group;
  update(dt: number): void;
  refreshFinds(): void;
  refreshSkeletons(): void;
  refreshRooms(): void;
  refreshAll(): void;
  /** Triangles currently built (tests / budget checks). */
  triangles(): number;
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
  y0: number;
  h: number;
  mesh: Mesh | null;
  glow: Mesh | null;
}

export function createMuseumRender(ctx: Ctx): MuseumRender {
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

  function rebuildFinds(): void {
    findSig = findSignature();
    const b = new GeoBuilder();
    const f = ctx.state.finds;
    for (let id = 0; id < f.length && id < FINDS.length; id++) {
      if (!f[id]) continue;
      const def = FINDS[id];
      const x = plinthX(id) + plinthXOffset(id);
      const z = plinthZ(id);
      const top = buildPlinth(b, x, z, def.tier);
      buildFindModel(b, def.icon, def.tier, x, top, z, 1);
    }
    plinths.geometry.dispose();
    plinths.geometry = b.build();
    plinths.visible = b.vertexCount > 0;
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
    const rm: RoomMesh = { roomId: pl.roomId, y0: pl.y0, h: pl.h, mesh: null, glow: null };
    if (b.vertexCount > 0) {
      rm.mesh = new Mesh(b.build(), mat);
      rm.mesh.name = 'room-props-' + pl.roomId;
      rm.mesh.matrixAutoUpdate = false;
      roomsGroup.add(rm.mesh);
    }
    if (g.vertexCount > 0) {
      rm.glow = new Mesh(g.build(), glowMat);
      rm.glow.name = 'room-glow-' + pl.roomId;
      rm.glow.matrixAutoUpdate = false;
      roomsGroup.add(rm.glow);
    }
    return rm;
  }

  function rebuildRooms(): void {
    roomSig = roomSignature();
    disposeRooms();
    let placements: readonly RoomPlacement[] = [];
    try {
      placements = ctx.world.rooms();
    } catch {
      placements = [];
    }
    const seen = ctx.state.rooms;
    for (const pl of placements) if (seen[pl.roomId]) roomMeshes.push(buildRoom(pl));
  }

  function camY(): number {
    return ctx.render.camera.position.y;
  }

  function updateVisibility(): void {
    const cy = camY();
    surface.visible = cy > SURFACE_CAM_Y;
    for (let i = 0; i < roomMeshes.length; i++) {
      const r = roomMeshes[i];
      const ry = -(r.y0 + r.h * 0.5);
      const near = Math.abs(cy - ry) < ROOM_NEAR_ROWS;
      if (r.mesh) r.mesh.visible = near;
      if (r.glow) r.glow.visible = near;
    }
  }

  rebuildFinds();
  rebuildSkeletons();
  rebuildRooms();
  updateVisibility();

  return {
    group,
    update(dt: number): void {
      checkT -= dt;
      if (checkT <= 0) {
        // Cheap change detection (state may be replaced wholesale on load / rebirth).
        checkT = 0.5;
        if (findSignature() !== findSig) rebuildFinds();
        if (setSignature() !== setSig) rebuildSkeletons();
        if (roomSignature() !== roomSig) rebuildRooms();
      }
      updateVisibility();
    },
    refreshFinds: rebuildFinds,
    refreshSkeletons: rebuildSkeletons,
    refreshRooms: rebuildRooms,
    refreshAll(): void {
      rebuildFinds();
      rebuildSkeletons();
      rebuildRooms();
    },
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
