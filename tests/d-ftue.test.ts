import { describe, expect, it } from 'vitest';
import { DIG_HINT_DELAY_S, Ftue, HintBook, type FtueInput } from '../src/ui/logic/ftue';

function input(over: Partial<FtueInput> = {}): FtueInput {
  return {
    panelOpen: false,
    hubOpen: false,
    riding: false,
    atSurface: true,
    inVoid: false,
    backpackFull: false,
    oreBeside: false,
    coins: 0,
    dirtEggPrice: 90,
    blocksBroken: 0,
    soldOnce: true,
    mechHint: false,
    ...over,
  };
}

function setup(flags: Record<string, boolean> = {}) {
  const events: string[] = [];
  const book = new HintBook(
    () => flags,
    (shown, id) => events.push((shown ? 'show:' : 'hide:') + id),
  );
  return { flags, events, book, ftue: new Ftue(book) };
}

function step(f: Ftue, inp: FtueInput, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 10); i++) f.update(0.1, inp);
}

describe('Lane D: FTUE hints show once ever (SPEC §13)', () => {
  it('HintBook.claim is once-only and writes the saved flag', () => {
    const { book, flags, events } = setup();
    expect(book.claim('egg')).toBe(true);
    expect(book.claim('egg')).toBe(false);
    expect(flags.egg).toBe(true);
    expect(events).toEqual(['show:egg']);
  });

  it('"Hold to dig" appears after a short settle and is marked seen only when the player digs', () => {
    const { ftue, flags } = setup();
    step(ftue, input(), DIG_HINT_DELAY_S / 2);
    expect(ftue.isActive('dig')).toBe(false);
    step(ftue, input(), DIG_HINT_DELAY_S);
    expect(ftue.isActive('dig')).toBe(true);
    expect(flags.dig).toBeUndefined();
    ftue.onDig(false);
    expect(ftue.isActive('dig')).toBe(false);
    expect(flags.dig).toBe(true);
    step(ftue, input(), 5);
    expect(ftue.isActive('dig')).toBe(false);
  });

  it('a save that already dug never shows the dig hint', () => {
    const { ftue, flags } = setup();
    step(ftue, input({ blocksBroken: 12 }), 3);
    expect(ftue.isActive('dig')).toBe(false);
    expect(flags.dig).toBe(true);
  });

  it('no hint survives a reload once seen (flags come from the saved state)', () => {
    const flags: Record<string, boolean> = {};
    const a = setup(flags);
    a.ftue.onDig(false);
    step(a.ftue, input({ atSurface: false, oreBeside: true }), 1);
    expect(a.ftue.isActive('sideways')).toBe(true);
    const b = setup(flags); // reload with the same saved flags
    step(b.ftue, input({ atSurface: false, oreBeside: true }), 10);
    expect(b.ftue.isActive('sideways')).toBe(false);
    expect(b.ftue.isActive('dig')).toBe(false);
  });

  it('sideways hint needs ore beside the miner underground, after the dig hint, and times out', () => {
    const { ftue } = setup({ dig: true });
    step(ftue, input({ atSurface: true, oreBeside: true }), 1);
    expect(ftue.isActive('sideways')).toBe(false);
    step(ftue, input({ atSurface: false, oreBeside: false }), 1);
    expect(ftue.isActive('sideways')).toBe(false);
    step(ftue, input({ atSurface: false, oreBeside: true }), 0.2);
    expect(ftue.isActive('sideways')).toBe(true);
    step(ftue, input({ atSurface: false, oreBeside: true }), 8);
    expect(ftue.isActive('sideways')).toBe(false);
  });

  it('sideways hint ends when the player digs sideways', () => {
    const { ftue } = setup({ dig: true });
    step(ftue, input({ atSurface: false, oreBeside: true }), 0.2);
    ftue.onDig(false);
    expect(ftue.isActive('sideways')).toBe(true);
    ftue.onDig(true);
    expect(ftue.isActive('sideways')).toBe(false);
  });

  it('"Backpack full: ride up!" only underground and not while riding; ends when the lift is called', () => {
    const { ftue } = setup({ dig: true });
    step(ftue, input({ backpackFull: true, atSurface: true }), 1);
    expect(ftue.isActive('backpackFull')).toBe(false);
    step(ftue, input({ backpackFull: true, atSurface: false, riding: true }), 1);
    expect(ftue.isActive('backpackFull')).toBe(false);
    step(ftue, input({ backpackFull: true, atSurface: false }), 0.2);
    expect(ftue.isActive('backpackFull')).toBe(true);
    ftue.onLiftCalled();
    expect(ftue.isActive('backpackFull')).toBe(false);
    step(ftue, input({ backpackFull: true, atSurface: false }), 2);
    expect(ftue.isActive('backpackFull')).toBe(false);
  });

  it('Pickaxe highlight on the first hub visit only', () => {
    const { ftue } = setup({ dig: true });
    step(ftue, input({ hubOpen: true, panelOpen: true }), 0.2);
    expect(ftue.isActive('pickaxe')).toBe(true);
    ftue.onToolBought();
    expect(ftue.isActive('pickaxe')).toBe(false);
    step(ftue, input(), 0.2); // hub closed
    step(ftue, input({ hubOpen: true, panelOpen: true }), 0.2);
    expect(ftue.isActive('pickaxe')).toBe(false);
  });

  it('"You can afford an egg!" when coins first reach the Dirt Egg price at the hub', () => {
    const { ftue, flags } = setup({ dig: true, pickaxe: true });
    step(ftue, input({ hubOpen: true, panelOpen: true, coins: 50, dirtEggPrice: 90 }), 0.5);
    expect(ftue.isActive('egg')).toBe(false);
    step(ftue, input({ hubOpen: true, panelOpen: true, coins: 95, dirtEggPrice: 90 }), 0.2);
    expect(ftue.isActive('egg')).toBe(true);
    expect(flags.egg).toBe(true);
    ftue.onEggsTab();
    expect(ftue.isActive('egg')).toBe(false);
    step(ftue, input({ hubOpen: true, panelOpen: true, coins: 500, dirtEggPrice: 90 }), 1);
    expect(ftue.isActive('egg')).toBe(false);
  });

  it('egg hint waits while the Pickaxe highlight is up', () => {
    const { ftue } = setup({ dig: true });
    step(ftue, input({ hubOpen: true, panelOpen: true, coins: 500, dirtEggPrice: 90 }), 0.5);
    expect(ftue.isActive('pickaxe')).toBe(true);
    expect(ftue.isActive('egg')).toBe(false);
    ftue.onToolBought();
    step(ftue, input({ hubOpen: true, panelOpen: true, coins: 500, dirtEggPrice: 90 }), 0.2);
    expect(ftue.isActive('egg')).toBe(true);
  });

  it('Void float hint once, ends on the first float', () => {
    const { ftue } = setup({ dig: true });
    step(ftue, input({ atSurface: false, inVoid: true }), 0.2);
    expect(ftue.isActive('float')).toBe(true);
    ftue.onFloat();
    expect(ftue.isActive('float')).toBe(false);
    step(ftue, input({ atSurface: false, inVoid: true }), 3);
    expect(ftue.isActive('float')).toBe(false);
  });

  it('sideways hint waits for the first sell and never shows with a full backpack (QA R1-02)', () => {
    const { ftue } = setup({ dig: true });
    // A brand-new player at 2 m with a gem beside them: stay on the spawn column (duck, starter ore).
    step(ftue, input({ atSurface: false, oreBeside: true, soldOnce: false }), 3);
    expect(ftue.isActive('sideways')).toBe(false);
    step(ftue, input({ atSurface: false, oreBeside: true, soldOnce: true, backpackFull: true }), 3);
    expect(ftue.isActive('sideways')).toBe(false);
    step(ftue, input({ atSurface: false, oreBeside: true, soldOnce: true }), 0.2);
    expect(ftue.isActive('sideways')).toBe(true);
  });

  it('sideways hint shows before the first sell once the miner has left the spawn column early (QA R3-01, EARLY-D)', () => {
    const { ftue } = setup({ dig: true });
    // On the spawn column: still waits for the sale.
    step(ftue, input({ atSurface: false, oreBeside: true, soldOnce: false, offSpawnEarly: false }), 3);
    expect(ftue.isActive('sideways')).toBe(false);
    // One column over at 2 m with column 25's ore beside him: the tip points him back at it.
    step(ftue, input({ atSurface: false, oreBeside: true, soldOnce: false, offSpawnEarly: true }), 0.2);
    expect(ftue.isActive('sideways')).toBe(true);
  });

  it('the float hint waits until the Void mechanic hint has gone (QA R1-13)', () => {
    const { ftue } = setup({ dig: true });
    step(ftue, input({ atSurface: false, inVoid: true, mechHint: true }), 5);
    expect(ftue.isActive('float')).toBe(false);
    step(ftue, input({ atSurface: false, inVoid: true }), 0.2);
    expect(ftue.isActive('float')).toBe(true);
  });

  it('timed hints pause while a full panel is open', () => {
    const { ftue } = setup({ dig: true });
    step(ftue, input({ atSurface: false, inVoid: true }), 0.2);
    step(ftue, input({ atSurface: false, inVoid: true, panelOpen: true }), 30);
    expect(ftue.isActive('float')).toBe(true);
  });
});

describe('Lane D: hints end with their moment (QA R2-15, R2-32)', () => {
  it('the rebirth cinematic never starts the Void float hint, and the fresh lawn never shows it', () => {
    const { ftue, flags } = setup({ dig: true });
    // Wake Gerald: the cinematic teleports the miner to 1,014 m (in the Void) for a few seconds.
    step(ftue, input({ atSurface: false, inVoid: true, cinematic: true }), 3);
    expect(ftue.isActive('float')).toBe(false);
    expect(flags.float).toBeUndefined(); // still unseen: it shows the first time they dig into the Void
    // Field #2's lawn after the cinematic.
    step(ftue, input({ atSurface: true }), 5);
    expect(ftue.isActive('float')).toBe(false);
    step(ftue, input({ atSurface: false, inVoid: true }), 0.2);
    expect(ftue.isActive('float')).toBe(true);
  });

  it('a float hint already up stops once the miner leaves the Void or the cinematic starts', () => {
    const a = setup({ dig: true });
    step(a.ftue, input({ atSurface: false, inVoid: true }), 0.2);
    expect(a.ftue.isActive('float')).toBe(true);
    step(a.ftue, input({ atSurface: true }), 0.1); // rode up without floating
    expect(a.ftue.isActive('float')).toBe(false);
    const b = setup({ dig: true });
    step(b.ftue, input({ atSurface: false, inVoid: true }), 0.2);
    step(b.ftue, input({ atSurface: false, inVoid: true, cinematic: true }), 0.1);
    expect(b.ftue.isActive('float')).toBe(false);
  });

  it('no underground hint starts while riding or during the cinematic', () => {
    const { ftue } = setup({ dig: true });
    step(ftue, input({ atSurface: false, riding: true, oreBeside: true, backpackFull: false, inVoid: true }), 2);
    step(ftue, input({ atSurface: false, cinematic: true, oreBeside: true, inVoid: true }), 2);
    step(ftue, input({ atSurface: false, cinematic: true, backpackFull: true }), 2);
    for (const id of ['sideways', 'backpackFull', 'float'] as const) expect(ftue.isActive(id), id).toBe(false);
  });

  it('"Backpack full: ride up!" stops as soon as the backpack is no longer full ("Let it go")', () => {
    const { ftue, flags } = setup({ dig: true });
    step(ftue, input({ atSurface: false, backpackFull: true }), 0.2);
    expect(ftue.isActive('backpackFull')).toBe(true);
    // The cave-in panel is open (timers paused), then "Let it go" empties the backpack.
    step(ftue, input({ atSurface: false, backpackFull: true, panelOpen: true }), 3);
    expect(ftue.isActive('backpackFull')).toBe(true);
    step(ftue, input({ atSurface: false, backpackFull: false, panelOpen: true }), 0.1);
    expect(ftue.isActive('backpackFull')).toBe(false);
    step(ftue, input({ atSurface: false, backpackFull: true }), 1);
    expect(ftue.isActive('backpackFull')).toBe(false); // once ever
    expect(flags.backpackFull).toBe(true);
  });
});
