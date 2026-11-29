/**
 * Lane E (Phase 4). Session shell: when the first gameplayStart() may go out, and what a hidden tab
 * does to the gameplay gate. src/main.ts wires the DOM events to it; tests drive it directly.
 *
 * First start (QA R1-07): main calls firstFrame() right after loadingStop(). gameplay.begin()
 * follows at once, unless the return card's rewarded ×2 is on offer (ads.offlineOfferOpen: card up,
 * player still idle on the lawn, ads not hidden). Then the first gameplayStart() waits until the
 * offer closes: the player acts (dig, step, lift), collects, watches the ad, or the card
 * auto-collects. So the SDK is never told gameplay started while a rewarded button is on screen.
 * A safety limit (card auto-collect + 5 s of frames, not counting a pending ad) closes the offer and
 * starts anyway. Holding begin() never pauses the simulation (the gate's reason set is untouched).
 *
 * Hidden tab (QA R1-38): no gameplayStop() on hide (docs, DECISIONS.md Phase 0). If the rebirth
 * cinematic is running, it is finished at once (the confirmed rebirth is applied before the save)
 * under a 'hidden' block, so its unblock('cinematic') cannot send gameplayStart() to a hidden page.
 * Gameplay was already stopped by the cinematic, so the extra reason sends nothing either. The
 * block lifts when the page is visible again, which sends the gameplayStart().
 */
import type { Ctx } from '../core/context';

/** The slice of the ads manager the shell needs (AdsImpl in the game). */
export interface OfferView {
  readonly busy: boolean;
  readonly offlineOfferOpen: boolean;
  endOfflineOffer(): void;
}

export interface SessionShellOptions {
  /** An 'offline:earnings' with coins > 0 is about to be emitted (main emits it a tick later). */
  offlineExpected: boolean;
  /** Longest hold of the first gameplayStart() in frame seconds (default: auto-collect + 5 s). */
  holdMaxS?: number;
}

export interface SessionShell {
  /** The first frame rendered and loadingStop() was sent: begin gameplay as soon as nothing holds it. */
  firstFrame(): void;
  /** Once per rendered frame (zero allocation). */
  frame(dt: number): void;
  /** visibilitychange -> hidden, or pagehide. Call before saving. */
  pageHidden(): void;
  /** visibilitychange -> visible, or pageshow. */
  pageVisible(): void;
  /** gameplay.begin() has been called. */
  readonly begun: boolean;
  /** The 'hidden' block is held (a cinematic was cut short by a tab hide). */
  readonly holdingHidden: boolean;
}

export function createSessionShell(ctx: Ctx, ads: OfferView, opts: SessionShellOptions): SessionShell {
  const holdMaxS = opts.holdMaxS ?? ctx.balance.offline.returnCardAutoCollectS + 5;
  let ready = false;
  let begun = false;
  let offlineSeen = !opts.offlineExpected;
  let heldS = 0;
  let hiddenHeld = false;

  // Kept subscribed (one boot-time event): unsubscribing inside an emit would skip the next listener.
  ctx.bus.on('offline:earnings', () => {
    offlineSeen = true;
  });

  function holding(): boolean {
    return !offlineSeen || ads.offlineOfferOpen;
  }

  function begin(): void {
    if (begun) return;
    begun = true;
    // From here on the ×2 can never appear: it only exists before gameplay starts.
    ads.endOfflineOffer();
    ctx.gameplay.begin();
  }

  function tryBegin(dt: number): void {
    if (begun || !ready) return;
    if (!holding()) {
      begin();
      return;
    }
    if (!ads.busy) heldS += dt > 0 && Number.isFinite(dt) ? dt : 0;
    if (heldS >= holdMaxS) begin();
  }

  return {
    firstFrame(): void {
      ready = true;
      tryBegin(0);
    },
    frame(dt: number): void {
      tryBegin(dt);
    },
    pageHidden(): void {
      const ch = ctx.characters;
      if (!ch || !ch.cinematic) return;
      if (!hiddenHeld) {
        hiddenHeld = true;
        ctx.gameplay.block('hidden');
      }
      ch.skipCinematic();
    },
    pageVisible(): void {
      if (!hiddenHeld) return;
      hiddenHeld = false;
      ctx.gameplay.unblock('hidden');
    },
    get begun(): boolean {
      return begun;
    },
    get holdingHidden(): boolean {
      return hiddenHeld;
    },
  };
}
