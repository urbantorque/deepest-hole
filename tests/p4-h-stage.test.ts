/**
 * Roadmap Phase 4, lane H: the 3D hatch stage (src/render/hatchStage.ts) and its wiring in the
 * renderer (src/render/showcase.ts, renderer.ts [P4-H ...]), in Node without WebGL: the timeline's
 * states, the light quads, the reduced-motion look, the camera framing (the egg lands where the
 * caption card leaves room, in the part a hub sheet leaves uncovered), and the camera's return.
 */
import { describe, expect, it } from 'vitest';
import { Group, Mesh, MeshLambertMaterial, Vector3 } from 'three';
import { BALANCE } from '../src/config/balance';
import { createTestCtx, noopPlayer } from '../src/core/testing';
import { EGG_KINDS } from '../src/core/ids';
import { CameraRig } from '../src/render/camera';
import { EGG_CENTRE_Y, HatchStage, PEDESTAL, PEDESTAL_TOP_Y, buildEggModel } from '../src/render/hatchStage';
import { Particles } from '../src/render/particles';
import { ModelCache } from '../src/render/portraits';
import { createRender } from '../src/render/renderer';

const H = BALANCE.showcase.hatch;

function stage(calm = false) {
  const st = new HatchStage(H, new MeshLambertMaterial({ vertexColors: true }), new MeshLambertMaterial({ vertexColors: true }), new ModelCache());
  const shakes: number[] = [];
  st.shake = (a) => void shakes.push(a);
  const particles = new Particles(200, 0, 40);
  st.particles = particles;
  st.calm = calm;
  let quads = 0;
  const counter = {
    addQuad: () => {
      quads++;
      return true;
    },
  } as unknown as Particles;
  const run = (s: number) => {
    for (let i = 0; i < Math.round(s * 60); i++) st.update(1 / 60);
  };
  const countQuads = () => {
    quads = 0;
    st.writeExtras(counter);
    return quads;
  };
  return { st, shakes, particles, run, countQuads };
}

describe('lane H stage: the egg models', () => {
  it('every egg kind has a model with its crack after the plain egg, ~600 triangles', () => {
    for (const k of EGG_KINDS) {
      const m = buildEggModel(k);
      const n = m.geo.getAttribute('position').count;
      expect(m.eggVerts).toBeGreaterThan(100);
      expect(n).toBeGreaterThan(m.eggVerts);
      expect(n / 3).toBeLessThan(800);
      // Standing on y = 0, centred on the axis.
      m.geo.computeBoundingBox();
      expect(m.geo.boundingBox!.min.y).toBeGreaterThan(-0.01);
      expect(Math.abs(m.geo.boundingBox!.max.x + m.geo.boundingBox!.min.x)).toBeLessThan(0.05);
    }
  });
});

describe('lane H stage: the timeline', () => {
  it('egg, steps, crack, reveal, leave: what shows, the light and the camera claim', () => {
    const { st, shakes, particles, run, countQuads } = stage();
    expect(st.busy).toBe(false);
    expect(countQuads()).toBe(0);
    st.begin('crystal', 9, 3);
    expect(st.busy).toBe(true);
    expect(st.wantsCamera).toBe(true);
    expect(st.egg.visible).toBe(true);
    expect(st.pet.visible).toBe(false);
    expect(st.egg.position.y).toBeGreaterThan(EGG_CENTRE_Y); // dropping in
    run(0.5);
    expect(st.egg.position.y).toBeCloseTo(PEDESTAL_TOP_Y - 0.024, 2); // landed on the cap
    expect(countQuads()).toBe(4); // beam, core, halo, cap glow (dim before the first step)
    for (let k = 0; k <= 3; k++) {
      st.stepTo(k);
      expect(st.step).toBe(k);
      run(0.5);
    }
    expect(shakes.length).toBe(4);
    const drawn = (st.egg.geometry.drawRange.count as number);
    st.crack();
    expect(st.egg.geometry.drawRange.count).toBeGreaterThan(drawn);
    const alive = particles.alive;
    st.reveal(9, 3);
    expect(st.phase).toBe('reveal');
    expect(st.egg.visible).toBe(false);
    expect(st.pet.visible).toBe(true);
    expect(particles.alive).toBeGreaterThan(alive + 20);
    expect(particles.alive).toBeLessThanOrEqual(200);
    run(1);
    // The pet popped up to its showcase size and turns.
    const s = st.pet.scale.x;
    expect(s).toBeGreaterThan(0.9);
    const yaw = st.pet.rotation.y;
    run(0.5);
    expect(st.pet.rotation.y).not.toBeCloseTo(yaw, 3);
    // Light plus the sunburst: 3 + rarity streaks.
    expect(countQuads()).toBe(4 + 3 + 3);
    st.leave();
    expect(st.wantsCamera).toBe(false);
    run(2);
    expect(st.busy).toBe(false);
    expect(st.pet.visible).toBe(false);
    expect(st.group.visible).toBe(false);
    expect(countQuads()).toBe(0);
  });

  it('a skip lands the light straight on the pet’s rarity; a second egg swaps the pet out', () => {
    const { st, run } = stage();
    st.begin('dirt', 0, 4);
    run(1);
    st.stepTo(0);
    st.reveal(0, 4); // skipped Uncommon..Epic
    expect(st.step).toBe(4);
    run(1);
    st.begin('stone', 4, 1);
    expect(st.egg.visible).toBe(true);
    expect(st.pet.visible).toBe(true); // shrinking away
    run(0.5);
    expect(st.pet.visible).toBe(false);
    expect(st.step).toBe(-1);
    // Events out of order are ignored.
    st.reveal(4, 1);
    expect(st.phase).toBe('reveal');
    st.stepTo(2);
    st.crack();
    expect(st.step).toBe(1);
  });

  it('reduced motion: no shake, no wobble, no drop or hop; the light still climbs', () => {
    const { st, shakes, run, countQuads } = stage(true);
    st.begin('void', 12, 2);
    expect(st.egg.position.y).toBeCloseTo(PEDESTAL_TOP_Y - 0.024, 2);
    run(0.3);
    for (let k = 0; k <= 2; k++) {
      st.stepTo(k);
      run(0.4);
      expect(st.egg.rotation.z).toBe(0);
    }
    st.crack();
    st.reveal(12, 2);
    run(0.1);
    expect(st.pet.position.y).toBe(PEDESTAL_TOP_Y);
    expect(shakes.length).toBe(0);
    expect(countQuads()).toBeGreaterThan(4);
  });
});

describe('lane H stage: the camera framing', () => {
  /** Run a rig on the hatch focus for 3 s, as the showcase does every frame. */
  function framed(aspect: number, insetPx: number, w: number, h: number) {
    const st = stage().st;
    const rig = new CameraRig();
    rig.setAspect(aspect);
    rig.keepMinerInFocus = false;
    rig.snap();
    // The miner at the sell stand, far right of the pedestal.
    for (let i = 0; i < 180; i++) {
      rig.focus(st.focusX, st.focusY(aspect), 0.3, H.zoom);
      rig.update({ px: 28.5, py: 0.5, dt: 1 / 60, realTime: i / 60 });
    }
    const cam = rig.camera;
    if (insetPx > 0) cam.setViewOffset(w, h, insetPx / 2, 0, w, h);
    cam.updateProjectionMatrix();
    const toScreen = (x: number, y: number, z: number) => {
      const v = new Vector3(x, y, z).project(cam);
      return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
    };
    return { toScreen };
  }

  it('puts the egg subjectFromTop down the view, centred in the part a hub sheet leaves uncovered', () => {
    for (const [w, h, inset] of [
      [1280, 720, 0],
      [1280, 720, 560],
      [800, 450, 380],
      [1920, 1080, 600],
    ]) {
      const { toScreen } = framed(w / h, inset, w, h);
      const egg = toScreen(PEDESTAL.x, EGG_CENTRE_Y, PEDESTAL.z);
      expect(Math.abs(egg.x - (w - inset) / 2)).toBeLessThan(w * 0.01);
      expect(Math.abs(egg.y / h - H.subjectFromTop)).toBeLessThan(0.03);
      // The pedestal's cap stays above the caption card (the bottom ~30%) and the top of a
      // Legendary pet (about 0.8 tall) below the top edge.
      expect(toScreen(PEDESTAL.x, PEDESTAL_TOP_Y, PEDESTAL.z).y / h).toBeLessThan(0.7);
      expect(toScreen(PEDESTAL.x, PEDESTAL_TOP_Y + 1.1, PEDESTAL.z).y).toBeGreaterThan(0);
      // Big enough to read: the egg (0.73 tall) spans at least a sixth of the screen height.
      const top = toScreen(PEDESTAL.x, PEDESTAL_TOP_Y + 0.73, PEDESTAL.z).y;
      const bottom = toScreen(PEDESTAL.x, PEDESTAL_TOP_Y, PEDESTAL.z).y;
      expect((bottom - top) / h).toBeGreaterThan(1 / 6);
    }
  });
});

describe('lane H stage: wired into the renderer (Node, no WebGL)', () => {
  it('takes the camera and hides the pedestal’s egg while it runs, then gives both back', () => {
    const ctx = createTestCtx();
    ctx.player = noopPlayer();
    const r = createRender(ctx);
    ctx.render = r;
    const frames = (s: number) => {
      for (let i = 0; i < Math.round(s * 60); i++) r.render(1, 1000 / 60);
    };
    frames(0.2);
    const rig = r.internals.rig;
    const surface = r.scene.getObjectByName('surface') as Group;
    const scenery = surface.children[1] as Mesh;
    expect(scenery.geometry.drawRange.count).toBe(Infinity);
    expect(r.internals.particles.extras.length).toBeGreaterThanOrEqual(3);
    const egg = r.scene.getObjectByName('hatch-egg') as Mesh;
    const pet = r.scene.getObjectByName('hatch-pet') as Mesh;
    ctx.bus.emit('hatch:stage', { phase: 'egg', kind: 'fossil', species: 6, rarity: 2, step: -1, stage: true });
    frames(1);
    expect(egg.visible).toBe(true);
    expect(rig.focusing).toBe(true);
    expect(rig.keepMinerInFocus).toBe(false);
    expect(rig.zoom).toBeLessThan(0.6);
    expect(scenery.geometry.drawRange.count).toBeLessThan(scenery.geometry.getAttribute('position').count);
    ctx.bus.emit('hatch:stage', { phase: 'step', kind: 'fossil', species: 6, rarity: 2, step: 0, stage: true });
    ctx.bus.emit('hatch:reveal', { species: 6, rarity: 2 });
    frames(0.5);
    expect(pet.visible).toBe(true);
    expect(egg.visible).toBe(false);
    ctx.bus.emit('hatch:stage', { phase: 'end', kind: 'fossil', species: 6, rarity: 2, step: 2, stage: true });
    frames(3);
    expect(rig.focusing).toBe(false);
    expect(rig.keepMinerInFocus).toBe(true);
    expect(rig.zoom).toBeGreaterThan(0.9);
    expect(pet.visible).toBe(false);
    expect(scenery.geometry.drawRange.count).toBe(Infinity);
  });

  it('a hatch shown as a sticker never touches the stage or the camera', () => {
    const ctx = createTestCtx();
    ctx.player = noopPlayer();
    const r = createRender(ctx);
    ctx.render = r;
    ctx.bus.emit('hatch:stage', { phase: 'egg', kind: 'dirt', species: 0, rarity: 0, step: -1, stage: false });
    for (let i = 0; i < 60; i++) r.render(1, 1000 / 60);
    expect((r.scene.getObjectByName('hatch-egg') as Mesh).visible).toBe(false);
    expect(r.internals.rig.focusing).toBe(false);
  });
});
