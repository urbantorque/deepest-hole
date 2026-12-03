/**
 * Roadmap Phase 4, lane H: the DOM side of the portraits (src/ui/portrait.ts) and the find card's
 * icon (src/ui/panels/cards.ts): the 2D icon until render has a portrait, the rendered portrait
 * after, upgraded in place on 'portraits:ready' with no per-frame work, and no leak of waiting
 * elements.
 */
import { describe, expect, it } from 'vitest';
import { createTestCtx } from '../src/core/testing';
import { FakeDocument, type FakeElement } from '../src/ui/dev/fakeDom';
import { byClass, harness } from '../src/ui/dev/harness';
import type { Kit } from '../src/ui/kit';
import { PENDING_CAP, findPortrait, pendingPortraits, petPortrait } from '../src/ui/portrait';

function kitWith(urls: { pets: (string | null)[]; finds: (string | null)[] }): Kit {
  const ctx = createTestCtx();
  ctx.render.petPortrait = (i) => urls.pets[i] ?? null;
  ctx.render.findPortrait = (i) => urls.finds[i] ?? null;
  const doc = new FakeDocument() as unknown as Document;
  return { ctx, doc, unlock: () => {}, isTouch: () => false, toast: () => {}, reward: () => {} };
}

describe('lane H portraits in the DOM', () => {
  it('is the icon until render has the portrait, then the same element shows the render', () => {
    const urls = { pets: [] as (string | null)[], finds: [] as (string | null)[] };
    const kit = kitWith(urls);
    const el = petPortrait(kit, 0, 'dh-ico dh-x') as unknown as FakeElement;
    expect(el.classList.contains('dh-ico')).toBe(true);
    expect(el.classList.contains('dh-x')).toBe(true);
    expect(el.classList.contains('dh-portrait')).toBe(true);
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.innerHTML).toContain('<svg');
    expect(el.classList.contains('is-3d')).toBe(false);
    const find = findPortrait(kit, 0) as unknown as FakeElement;
    expect(pendingPortraits(kit)).toBe(2);
    // The pets batch is ready: the pet upgrades in place, the find waits for the next batch.
    urls.pets[0] = 'data:image/png;base64,AAA';
    kit.ctx.bus.emit('portraits:ready', {});
    expect(el.classList.contains('is-3d')).toBe(true);
    expect(el.children.length).toBe(1);
    const img = el.children[0];
    expect(img.tagName).toBe('IMG');
    expect(img.src).toBe('data:image/png;base64,AAA');
    expect(img.alt).toBe('Mole Pup');
    expect(img.classList.contains('dh-portrait__img')).toBe(true);
    expect(find.classList.contains('is-3d')).toBe(false);
    expect(pendingPortraits(kit)).toBe(1);
    urls.finds[0] = 'data:image/png;base64,BBB';
    kit.ctx.bus.emit('portraits:ready', {});
    expect(find.children[0].src).toBe('data:image/png;base64,BBB');
    expect(find.children[0].alt).toBe('Rubber Duck');
    expect(pendingPortraits(kit)).toBe(0);
    // Made after the portraits exist: the render straight away, nothing to remember.
    const later = petPortrait(kit, 0) as unknown as FakeElement;
    expect(later.classList.contains('is-3d')).toBe(true);
    expect(pendingPortraits(kit)).toBe(0);
  });

  it('never remembers more than PENDING_CAP waiting elements (a hub rebuilding tiles without WebGL)', () => {
    const kit = kitWith({ pets: [], finds: [] });
    for (let i = 0; i < PENDING_CAP * 3; i++) petPortrait(kit, i % 16);
    expect(pendingPortraits(kit)).toBeLessThanOrEqual(PENDING_CAP);
    // An unknown species falls back to the first one's icon instead of throwing.
    expect((petPortrait(kit, 99) as unknown as FakeElement).innerHTML).toContain('<svg');
  });

  it('the find card shows the find’s portrait node, upgraded in place once render has it', () => {
    const urls: (string | null)[] = [];
    const h = harness({ configure: (ctx) => (ctx.render.findPortrait = (i) => urls[i] ?? null) });
    h.ctx.bus.emit('find:found', { id: 0, duplicate: false, coins: 0, x: 25, y: 6 });
    h.frames(0.1);
    const box = byClass(h.root, 'dh-card__icon')!;
    const node = box.children[0];
    expect(node.classList.contains('dh-portrait')).toBe(true);
    expect(node.innerHTML).toContain('<svg');
    urls[0] = 'data:image/png;base64,DUCK';
    h.ctx.bus.emit('portraits:ready', {});
    expect(box.children[0]).toBe(node);
    expect(node.children[0].src).toBe('data:image/png;base64,DUCK');
    // Certificates keep their own icon.
    h.frames(6);
    h.ctx.bus.emit('certificate', { depth: 100 });
    h.frames(0.6);
    expect(box.children[0].classList.contains('dh-portrait')).toBe(false);
  });
});
