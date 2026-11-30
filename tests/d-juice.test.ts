import { describe, expect, it } from 'vitest';
import type { BoardRow } from '../src/core/contracts';
import { allByClass, byClass, harness } from '../src/ui/dev/harness';
import { isShown } from '../src/ui/dev/fakeDom';
import { t } from '../src/ui/i18n';

const broken = (x: number, y: number, ore: number) => ({
  x, y, layer: 0 as const, wall: false, special: 0 as const, ore, crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1,
  fossilPiece: -1, roomId: -1, cause: 'dig' as const,
});

describe('Lane D: world pops (SPEC §14)', () => {
  it('spawns a rarity-coloured +value pop at the broken cell, tagged LUCKY! when Luck bumped it', () => {
    const h = harness();
    h.ctx.bus.emit('ore:collected', { x: 25, y: 3, rarity: 2, mutation: 0, goldRush: false, value: 20, layer: 0 });
    h.ctx.bus.emit('block:broken', broken(25, 3, 1)); // the cell held an Uncommon: bumped to Rare
    h.frames(0.05);
    const pops = allByClass(h.root, 'dh-pop').filter((p) => p.classList.contains('dh-pop-a') || p.classList.contains('dh-pop-b'));
    expect(pops.length).toBe(1);
    expect(pops[0].textContent).toBe('+20LUCKY!');
    expect(pops[0].classList.contains('dh-r2')).toBe(true);
    expect(pops[0].style.getPropertyValue('--x')).toBe('255px');
  });

  it('shows mutation tags and no LUCKY when the rarity matches the cell', () => {
    const h = harness();
    h.ctx.bus.emit('ore:collected', { x: 24, y: 5, rarity: 1, mutation: 1, goldRush: false, value: 10, layer: 0 });
    h.ctx.bus.emit('block:broken', broken(24, 5, 1));
    h.frames(0.05);
    const pop = allByClass(h.root, 'dh-pop').find((p) => p.classList.contains('dh-pop-a'))!;
    expect(pop.textContent).toBe('+10GOLDEN');
  });

  it('pot bursts pop coins and send coins flying to the counter', () => {
    const h = harness();
    h.ctx.bus.emit('pot:burst', { x: 25, y: 30, coins: 30 });
    const flying = allByClass(h.root, 'dh-fly').filter((f) => f.classList.contains('dh-fly-a'));
    expect(flying.length).toBe(7);
    const pop = allByClass(h.root, 'dh-pop').find((p) => p.classList.contains('dh-pop-a'))!;
    expect(pop.textContent).toBe('+30');
  });

  it('Epic+ ore raises a toast', () => {
    const h = harness();
    h.ctx.bus.emit('ore:collected', { x: 25, y: 3, rarity: 4, mutation: 0, goldRush: false, value: 500, layer: 0 });
    expect(h.tid('toast')!.textContent).toBe('Legendary ore!');
  });
});

describe('Lane D: banners and one-line hints', () => {
  it('layer entry banner reads "STONE · 75m" (first time only)', () => {
    const h = harness();
    h.ctx.bus.emit('layer:entered', { layer: 2, first: true });
    const banner = byClass(h.root, 'dh-banner')!;
    expect(isShown(banner)).toBe(true);
    expect(byClass(banner, 'dh-banner__main')!.textContent).toBe('STONE · 75m');
    h.frames(3);
    expect(isShown(banner)).toBe(false);
    h.ctx.bus.emit('layer:entered', { layer: 2, first: false });
    expect(isShown(banner)).toBe(false);
  });

  it('NEW DEPTH RECORD at most once per trip', () => {
    const h = harness();
    h.ctx.state.recordDepth = 18;
    h.ctx.bus.emit('surface:left', {});
    h.ctx.bus.emit('depth:record', { depth: 19, previous: 18 });
    const banner = byClass(h.root, 'dh-banner')!;
    expect(byClass(banner, 'dh-banner__main')!.textContent).toBe('NEW DEPTH RECORD');
    h.frames(3);
    h.ctx.bus.emit('depth:record', { depth: 20, previous: 19 });
    expect(isShown(banner)).toBe(false);
  });

  it('first-mechanic hint shows once ever', () => {
    const h = harness();
    h.ctx.bus.emit('mechanic:first', { mechanic: 'fault' });
    const hint = byClass(h.root, 'dh-mechhint')!;
    expect(isShown(hint)).toBe(true);
    expect(hint.textContent).toContain('Fault line!');
    expect(h.ctx.state.hints['mech.fault']).toBe(true);
    h.frames(6);
    expect(isShown(hint)).toBe(false);
    h.ctx.bus.emit('mechanic:first', { mechanic: 'fault' });
    expect(isShown(hint)).toBe(false);
  });

  it('"Hold Click or Space" bounces above the miner until the first dig', () => {
    const h = harness();
    h.frames(1.2);
    const hint = allByClass(h.root, 'dh-hint').find((e) => !e.classList.contains('dh-hint--lift') && !e.classList.contains('dh-hint--float'))!;
    expect(isShown(hint)).toBe(true);
    expect(hint.textContent).toBe(t('hint.dig.desktop')); // copy lives in en.ts (writing lane)
    h.ctx.bus.emit('block:broken', broken(25, 0, -1));
    h.frames(0.2);
    expect(isShown(hint)).toBe(false);
    expect(h.ctx.state.hints.dig).toBe(true);
  });

  it('touch players see "Hold to dig"', () => {
    const h = harness({ touch: true });
    h.frames(1.2);
    const hint = allByClass(h.root, 'dh-hint').find((e) => !e.classList.contains('dh-hint--lift') && !e.classList.contains('dh-hint--float'))!;
    expect(hint.textContent).toBe(t('hint.dig.touch'));
  });
});

describe('Lane D: HUD controls', () => {
  it('lift button: underground only, pulses when full, RIDE UP! in a rumble, calls the lift', () => {
    const h = harness({
      configure: (ctx, calls) => {
        ctx.player.callLift = () => {
          calls.push('callLift');
          return true;
        };
      },
    });
    h.frames(0.2);
    const wrap = h.tid('lift-button')!.parentElement!;
    expect(isShown(wrap)).toBe(false); // at the surface
    h.ctx.player.teleport(25, 12);
    h.frames(0.2);
    expect(isShown(wrap)).toBe(true);
    h.ctx.state.backpack.count = 10;
    h.frames(0.2);
    expect(h.tid('lift-button')!.classList.contains('is-full')).toBe(true);
    (h.ctx.hazard as { state: string }).state = 'warning';
    h.frames(0.2);
    expect(h.tid('lift-button')!.textContent).toContain('RIDE UP!');
    expect(h.tid('lift-button')!.classList.contains('is-rumble')).toBe(true);
    h.tid('lift-button')!.click();
    expect(h.calls).toContain('callLift');
  });

  it('event chip counts down to the next event, then shows the live one', () => {
    const h = harness();
    const now = h.ctx.clock.now();
    h.ctx.events.next = () => ({ kind: 'wormMigration', startsAt: now + 134_000 });
    h.frames(0.2);
    expect(h.tid('event-chip')!.textContent).toBe('Wendy arrives in 2:14');
    h.ctx.events.active = () => ({ kind: 'goldRush', endsAt: now + 90_000 });
    h.frames(0.2);
    expect(h.tid('event-chip')!.textContent).toBe('Gold Rush · 1:30');
    expect(h.tid('event-chip')!.classList.contains('is-live')).toBe(true);
  });

  it('board ranks rows by depth, highlights you and marks the nemesis', () => {
    const rows: BoardRow[] = [
      { id: -1, name: '', avatarUrl: null, depth: 40, isPlayer: true, isNemesis: false, color: 0xffc531, lane: 3, rebirths: 1 },
      { id: 0, name: 'Mole Patrol', avatarUrl: null, depth: 44, isPlayer: false, isNemesis: true, color: 0xe8b04a, lane: 2, rebirths: 0 },
      { id: 1, name: 'crew.graniteGang', avatarUrl: null, depth: 12, isPlayer: false, isNemesis: false, color: 0xf07b4f, lane: 4, rebirths: 0 },
    ];
    const h = harness({ configure: (ctx) => void (ctx.rivals.rows = () => rows) });
    h.ctx.player.teleport(25, 30); // underground, #2 of 3: the compact trio (above, you, below) is the whole race
    h.frames(0.2);
    const board = h.tid('board')!;
    const shown = allByClass(board, 'dh-brow').filter((r) => isShown(r));
    expect(shown.length).toBe(3);
    const you = shown.find((r) => r.classList.contains('is-you'))!;
    expect(you.textContent).toContain('You');
    expect(you.style.getPropertyValue('--i')).toBe('1');
    const mole = shown.find((r) => r.textContent.includes('Mole Patrol'))!;
    expect(mole.style.getPropertyValue('--i')).toBe('0');
    expect(isShown(byClass(mole, 'dh-brow__nem'))).toBe(true);
    expect(mole.textContent).toContain('MP');
    expect(shown.some((r) => r.textContent.includes('Granite Gang'))).toBe(true);
    expect(board.textContent).toContain('#2/3');
    // overtake: rows swap by changing --i (CSS animates the transform)
    rows[0].depth = 50;
    h.frames(0.2);
    expect(you.style.getPropertyValue('--i')).toBe('0');
    expect(mole.style.getPropertyValue('--i')).toBe('1');
  });

  it('on the lawn the board is compact: your row and your nemesis only, with real ranks (QA R2-31)', () => {
    const rows: BoardRow[] = [
      { id: -1, name: '', avatarUrl: null, depth: 20, isPlayer: true, isNemesis: false, color: 0xffc531, lane: 3, rebirths: 0 },
      { id: 0, name: 'Mole Patrol', avatarUrl: null, depth: 26, isPlayer: false, isNemesis: true, color: 0xe8b04a, lane: 2, rebirths: 0 },
      { id: 1, name: 'crew.graniteGang', avatarUrl: null, depth: 40, isPlayer: false, isNemesis: false, color: 0xf07b4f, lane: 4, rebirths: 0 },
      { id: 2, name: 'crew.rockBottom', avatarUrl: null, depth: 12, isPlayer: false, isNemesis: false, color: 0x7fb0e0, lane: 5, rebirths: 0 },
    ];
    const h = harness({ configure: (ctx) => void (ctx.rivals.rows = () => rows) });
    h.ctx.player.teleport(25, -1); // on the lawn
    h.frames(0.2);
    const board = h.tid('board')!;
    const rowsEl = allByClass(board, 'dh-board__rows')[0];
    const shown = () => allByClass(board, 'dh-brow').filter((r) => isShown(r));
    expect(board.classList.contains('is-compact')).toBe(true);
    expect(shown().map((r) => r.textContent.includes('Mole Patrol') || r.classList.contains('is-you'))).toEqual([true, true]);
    expect(shown().length).toBe(2);
    expect(rowsEl.style.getPropertyValue('--n')).toBe('2'); // two rows tall, not eight
    const you = shown().find((r) => r.classList.contains('is-you'))!;
    const mole = shown().find((r) => r.textContent.includes('Mole Patrol'))!;
    expect(mole.style.getPropertyValue('--i')).toBe('0');
    expect(you.style.getPropertyValue('--i')).toBe('1');
    expect(you.textContent).toContain('3'); // real rank: #3 of 4
    expect(board.textContent).toContain('#3/4');
    // Underground (Phase 1): compact too, the crews just above and below you (Mole above, Rock
    // Bottom below), with real ranks; Granite Gang at #1 is not shown.
    h.ctx.player.teleport(25, 30);
    h.frames(0.2);
    expect(board.classList.contains('is-compact')).toBe(true);
    expect(shown().length).toBe(3);
    expect(rowsEl.style.getPropertyValue('--n')).toBe('3');
    expect(shown().some((r) => r.textContent.includes('Granite Gang'))).toBe(false);
    // On the lawn again; the header opens the full board (for the session); the next press collapses it.
    h.ctx.player.teleport(25, -1);
    h.frames(0.2);
    expect(shown().length).toBe(2);
    const head = allByClass(board, 'dh-board__head')[0];
    // Screen readers: the 2-row lawn view reads as not expanded, the full board as expanded (lead review).
    expect(head.getAttribute('aria-expanded')).toBe('false');
    head.click();
    h.frames(0.2);
    expect(shown().length).toBe(4);
    expect(head.getAttribute('aria-expanded')).toBe('true');
    head.click();
    expect(board.classList.contains('is-collapsed')).toBe(true);
    expect(head.getAttribute('aria-expanded')).toBe('false');
  });

  it('compact board with no nemesis shows the crew just ahead, or just behind when you lead', () => {
    const rows: BoardRow[] = [
      { id: -1, name: '', avatarUrl: null, depth: 30, isPlayer: true, isNemesis: false, color: 0xffc531, lane: 3, rebirths: 0 },
      { id: 1, name: 'crew.graniteGang', avatarUrl: null, depth: 22, isPlayer: false, isNemesis: false, color: 0xf07b4f, lane: 4, rebirths: 0 },
      { id: 2, name: 'crew.rockBottom', avatarUrl: null, depth: 12, isPlayer: false, isNemesis: false, color: 0x7fb0e0, lane: 5, rebirths: 0 },
    ];
    const h = harness({ configure: (ctx) => void (ctx.rivals.rows = () => rows) });
    h.ctx.player.teleport(25, -1);
    h.frames(0.2);
    const board = h.tid('board')!;
    const names = allByClass(board, 'dh-brow').filter((r) => isShown(r)).map((r) => r.textContent);
    expect(names.length).toBe(2);
    expect(names.some((t) => t.includes('Granite Gang'))).toBe(true);
    expect(names.some((t) => t.includes('Rock Bottom'))).toBe(false);
  });
});

describe('Lane D: Eggs tab', () => {
  it('"Buy + hatch" buys the egg and hatches it, the hatch overlay opens as a full panel', () => {
    const h = harness({
      configure: (ctx, calls) => {
        ctx.pets.buyEgg = (kind) => {
          ctx.state.eggs.push({ id: 41, kind });
          return true;
        };
        ctx.pets.hatch = (id) => {
          calls.push('hatch:' + id);
          ctx.bus.emit('hatch:start', { eggId: id, kind: 'dirt' });
          ctx.bus.emit('pet:hatched', { petId: 42, species: 1, rarity: 0 });
          return null;
        };
      },
    });
    h.ctx.bus.emit('surface:ready', {});
    h.tid('shop-tab-eggs')!.click();
    h.tid('shop-buy-egg-dirt')!.click();
    expect(h.calls).toContain('hatch:41');
    expect(h.gate).toEqual(['+panel:hub', '+panel:hatch']);
    expect(h.tid('hatch-panel')!.textContent).toContain('Glowworm');
  });
});
