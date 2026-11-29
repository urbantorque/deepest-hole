import { describe, expect, it } from 'vitest';
import type { RewardedPlacement } from '../src/core/ids';
import {
  CountUp,
  GradeFlow,
  PanelStack,
  RecordBanner,
  ReturnCardLogic,
  Throttle,
  adsNoticeKey,
  groupInt,
  hasCoinAlternative,
  joinNames,
  newPair,
  pairState,
  type AdsView,
} from '../src/ui/logic/core';

describe('Lane D: HUD throttle (SPEC §15: text updates <= 10 Hz)', () => {
  for (const fps of [30, 60, 144, 165, 240]) {
    it(`never exceeds 10 Hz at ${fps} fps`, () => {
      const th = new Throttle(10);
      let ticks = 0;
      const frames = fps * 10;
      for (let i = 0; i < frames; i++) if (th.tick(1 / fps)) ticks++;
      expect(ticks).toBeLessThanOrEqual(101);
      expect(ticks).toBeGreaterThanOrEqual(fps === 30 || fps === 60 || fps === 240 ? 99 : 85);
    });
  }
  it('drops backlog after a long frame instead of bursting', () => {
    const th = new Throttle(10);
    th.tick(0); // first tick fires immediately
    expect(th.tick(2)).toBe(true);
    expect(th.tick(0.001)).toBe(false);
    expect(th.tick(0.001)).toBe(false);
  });
  it('ignores bad dt values', () => {
    const th = new Throttle(10);
    th.tick(0);
    expect(th.tick(Number.NaN)).toBe(false);
    expect(th.tick(-5)).toBe(false);
  });
});

describe('Lane D: coin count-up (SPEC §14)', () => {
  it('counts up smoothly to the target and snaps down on spend', () => {
    const c = new CountUp(0.8);
    c.snap(100);
    c.setTarget(1340);
    c.update(0.1);
    expect(c.display()).toBeGreaterThan(100);
    expect(c.display()).toBeLessThan(1340);
    for (let i = 0; i < 20; i++) c.update(0.1);
    expect(c.display()).toBe(1340);
    c.setTarget(40);
    expect(c.display()).toBe(40);
    expect(c.animating).toBe(false);
  });
});

describe('Lane D: full panels pair gameplay.block/unblock exactly once (SPEC §16)', () => {
  function gate() {
    const calls: string[] = [];
    return { calls, g: { block: (r: string) => calls.push('block:' + r), unblock: (r: string) => calls.push('unblock:' + r) } };
  }
  it('open/close calls block and unblock once each, repeats are ignored', () => {
    const { calls, g } = gate();
    const changes: string[] = [];
    const ps = new PanelStack(() => g, (p, open) => changes.push(p + ':' + open));
    expect(ps.openPanel('hub')).toBe(true);
    expect(ps.openPanel('hub')).toBe(false);
    expect(ps.any()).toBe(true);
    expect(ps.closePanel('hub')).toBe(true);
    expect(ps.closePanel('hub')).toBe(false);
    expect(calls).toEqual(['block:panel:hub', 'unblock:panel:hub']);
    expect(changes).toEqual(['hub:true', 'hub:false']);
  });
  it('tracks several full panels independently and closeAll releases each once', () => {
    const { calls, g } = gate();
    const ps = new PanelStack(() => g);
    ps.openPanel('hub');
    ps.openPanel('hatch');
    ps.openPanel('caveIn');
    ps.closeAll();
    ps.closeAll();
    expect(calls.filter((c) => c.startsWith('block')).length).toBe(3);
    expect(calls.filter((c) => c.startsWith('unblock')).length).toBe(3);
    expect(ps.any()).toBe(false);
  });
  it('cards are not full panels and never block gameplay', () => {
    const { calls, g } = gate();
    const ps = new PanelStack(() => g);
    expect(ps.openPanel('findCard')).toBe(false);
    expect(ps.openPanel('certificate')).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe('Lane D: rewarded button pairing (SPEC §16)', () => {
  const placements: RewardedPlacement[] = ['oreBoost', 'skipRide', 'keepBackpack', 'offlineDouble'];
  it('a rewarded button is never shown without its twin; coin twins stay while ads are hidden', () => {
    const out = newPair();
    for (const p of placements)
      for (const visible of [true, false])
        for (const hidden of [true, false])
          for (const open of [true, false]) {
            const ads: AdsView = { rewardedVisible: () => visible, adsHidden: hidden };
            pairState(ads, p, open, out);
            if (out.ad) expect(out.alt).toBe(true);
            if (!open) expect(out.ad || out.alt || out.notice).toBe(false);
            if (open && hasCoinAlternative(p)) expect(out.alt).toBe(true);
            if (out.notice) {
              expect(hasCoinAlternative(p)).toBe(true);
              expect(out.alt).toBe(true);
              expect(out.ad).toBe(false);
            }
          }
  });
  it('hidden ads: no ad button, coin option plus a short inline notice', () => {
    const ads: AdsView = { rewardedVisible: () => false, adsHidden: true };
    const s = pairState(ads, 'oreBoost', true, newPair());
    expect(s).toEqual({ ad: false, alt: true, notice: true, noticeKey: 'ads.hiddenNotice' });
  });
  it('skip ride has a decline twin only while the ad itself is offered', () => {
    const on = pairState({ rewardedVisible: () => true, adsHidden: false }, 'skipRide', true, newPair());
    expect(on).toEqual({ ad: true, alt: true, notice: false, noticeKey: '' });
    const off = pairState({ rewardedVisible: () => false, adsHidden: true }, 'skipRide', true, newPair());
    expect(off).toEqual({ ad: false, alt: false, notice: false, noticeKey: '' });
  });
});

describe('Lane D: hidden-ads notice text (QA R1-19)', () => {
  it('one helper picks the line by AdsApi.hiddenReason', () => {
    expect(adsNoticeKey('adblock')).toBe('ads.adblockNotice');
    expect(adsNoticeKey('disabled')).toBe('ads.unavailableNotice');
    expect(adsNoticeKey('error')).toBe('ads.hiddenNotice');
    expect(adsNoticeKey(null)).toBe('ads.hiddenNotice');
    expect(adsNoticeKey(undefined)).toBe('ads.hiddenNotice');
  });
  it('pairState carries the key only while the notice shows', () => {
    const out = newPair();
    for (const reason of ['adblock', 'disabled', 'error'] as const) {
      pairState({ rewardedVisible: () => false, adsHidden: true, hiddenReason: reason }, 'keepBackpack', true, out);
      expect(out.notice).toBe(true);
      expect(out.noticeKey).toBe(adsNoticeKey(reason));
    }
    pairState({ rewardedVisible: () => true, adsHidden: false, hiddenReason: null }, 'keepBackpack', true, out);
    expect(out.noticeKey).toBe('');
    pairState({ rewardedVisible: () => false, adsHidden: true, hiddenReason: 'adblock' }, 'keepBackpack', false, out);
    expect(out.noticeKey).toBe('');
  });
});

describe('Lane D: grade stamp flow (exactly one grade:done per surface:arrived)', () => {
  function run(g: GradeFlow, s: number): number {
    let done = 0;
    for (let i = 0; i < s * 60; i++) if (g.update(1 / 60)) done++;
    return done;
  }
  it('stamp delivered before arrival (Lane F listener runs first)', () => {
    const g = new GradeFlow(1.6, 2.5);
    expect(g.onStamped('B', 'grade.B.0')).toBe(true);
    g.onArrived();
    expect(run(g, 1.5)).toBe(0);
    expect(run(g, 5)).toBe(1);
  });
  it('arrival before the stamp', () => {
    const g = new GradeFlow(1.6, 2.5);
    g.onArrived();
    run(g, 0.2);
    g.onStamped('S', 'grade.S.0');
    expect(g.stamping).toBe(true);
    expect(run(g, 5)).toBe(1);
  });
  it('no stamp at all: the fallback still releases the hub once', () => {
    const g = new GradeFlow(1.6, 2.5);
    g.onArrived();
    expect(run(g, 2)).toBe(0);
    expect(run(g, 5)).toBe(1);
  });
  it('a late stamp after the fallback does not emit a second grade:done', () => {
    const g = new GradeFlow(1.6, 2.5);
    g.onArrived();
    expect(run(g, 3)).toBe(1);
    g.onStamped('C', 'grade.C.0');
    expect(run(g, 3)).toBe(0);
  });
  it('one done per trip over many trips', () => {
    const g = new GradeFlow(1.6, 2.5);
    let total = 0;
    for (let trip = 0; trip < 5; trip++) {
      g.onStamped('A', 'grade.A.0');
      g.onArrived();
      g.onArrived(); // duplicate delivery
      total += run(g, 4);
    }
    expect(total).toBe(5);
  });
});

describe('Lane D: NEW DEPTH RECORD gating', () => {
  it('shows at most once per trip, only past a real previous record', () => {
    const r = new RecordBanner(10);
    r.startTrip(0);
    expect(r.onRecord(1)).toBe(false); // the first trip has nothing to beat
    r.startTrip(18);
    expect(r.onRecord(19)).toBe(true);
    expect(r.onRecord(20)).toBe(false);
    r.startTrip(20);
    expect(r.onRecord(20)).toBe(false);
    expect(r.onRecord(21)).toBe(true);
  });
});

describe('Lane D: return card logic (SPEC §7)', () => {
  it('auto-collects after 15 s exactly once', () => {
    const rc = new ReturnCardLogic(15);
    rc.open(12400, ['Mole Patrol']);
    let fired = 0;
    for (let i = 0; i < 60 * 14; i++) if (rc.update(1 / 60, false)) fired++;
    expect(fired).toBe(0);
    for (let i = 0; i < 90; i++)
      if (rc.update(1 / 60, false)) {
        fired++;
        expect(rc.collect(false)).toEqual({ coins: 12400, doubled: false });
      }
    expect(fired).toBe(1);
    expect(rc.collect(false)).toBeNull();
  });
  it('collects on the first dig', () => {
    const rc = new ReturnCardLogic(15);
    rc.open(500, []);
    expect(rc.onDig()).toBe(true);
    expect(rc.collect(false)?.coins).toBe(500);
    expect(rc.onDig()).toBe(false);
  });
  it('pauses the auto-collect while an ad is pending, and pays double once', () => {
    const rc = new ReturnCardLogic(15);
    rc.open(300, []);
    for (let i = 0; i < 60 * 30; i++) expect(rc.update(1 / 60, true)).toBe(false);
    expect(rc.collect(true)).toEqual({ coins: 600, doubled: true });
    expect(rc.collect(false)).toBeNull();
  });
});

describe('Lane D: formatting', () => {
  it('groups metres', () => {
    expect(groupInt(0)).toBe('0');
    expect(groupInt(999)).toBe('999');
    expect(groupInt(1000)).toBe('1,000');
    expect(groupInt(1234567)).toBe('1,234,567');
    expect(groupInt(-1500)).toBe('-1,500');
  });
  it('joins names as a sentence (QA R1-29)', () => {
    const and = (first: string, last: string) => first + ' and ' + last;
    expect(joinNames([], and)).toBe('');
    expect(joinNames(['A'], and)).toBe('A');
    expect(joinNames(['A', 'B'], and)).toBe('A and B');
    expect(joinNames(['A', 'B', 'C'], and)).toBe('A, B and C');
    expect(joinNames(['A', 'B', 'C', 'D'], and)).toBe('A, B, C and D');
    // the word order comes from the callback (en.ts return.and), not from code
    expect(joinNames(['A', 'B'], (f, l) => l + ' & ' + f)).toBe('B & A');
  });
});
