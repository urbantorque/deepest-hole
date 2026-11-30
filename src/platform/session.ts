/**
 * Lane E (Phase 4). Session shell: when the first gameplayStart() may go out, and what a hidden tab
 * does to the gameplay gate. src/main.ts wires the DOM events to it; tests drive it directly.
 *
 * First start: main calls firstFrame() right after loadingStop(). gameplay.begin() follows at once,
 * unless a return card is due ('offline:earnings' is emitted a tick after boot). Then begin() waits
 * for that event, so the card's own block ('panel:return', QA R2-11: the card is a short blocking
 * welcome panel) is in place first and the first gameplayStart() goes out when the card closes,
 * through the normal gate. No zero-length start/stop pair at boot. A short safety limit (frames,
 * not counting a pending ad) begins anyway if the event never comes.
 * (Round 1's hold of the first gameplayStart while a non-blocking card offered ×2 is gone: the card
 * now stops gameplay itself.)
 *
 * Hidden tab (QA R1-38): no gameplayStop() on hide (docs, DECISIONS.md Phase 0). If the rebirth
 * cinematic is running, it is finished at once (the confirmed rebirth is applied before the save)
 * under a 'hidden' block, so its unblock('cinematic') cannot send gameplayStart() to a hidden page.
 * Gameplay was already stopped by the cinematic, so the extra reason sends nothing either. The
 * block lifts when the page is visible again, which sends the gameplayStart().
 *
 * Leaving the page (QA R3-27): main calls leave('hidden' | 'pagehide'), which runs pageHidden()
 * and then the save, except while the blocking return card is still open. The offline payout is
 * only added when the card is collected, and every save stamps lastSeen = now, so a save under
 * the card would throw the payout away on a reload or a discarded tab. The card pauses the sim, so
 * nothing worth keeping changed since the last save: skipping it leaves the old save and its
 * lastSeen, and the next boot shows the same card again (×2 offer included).
 */
import type { Ctx } from '../core/context';

/** The blocking return card's gameplay block (ReturnCard's RETURN_BLOCK; a test keeps them equal). */
export const RETURN_CARD_BLOCK = 'panel:return';

/** The slice of the ads manager the shell needs (AdsImpl in the game). */
export interface OfferView {
  readonly busy: boolean;
}

export interface SessionShellOptions {
  /** An 'offline:earnings' (a return card) is about to be emitted (main emits it a tick later). */
  offlineExpected: boolean;
  /** Longest wait for that event in frame seconds (default 2 s). */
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
  /**
   * visibilitychange -> hidden ('hidden') or pagehide ('pagehide'): pageHidden(), then an immediate
   * save, skipped while the blocking return card is open (QA R3-27). True when it saved.
   */
  leave(reason: 'hidden' | 'pagehide'): boolean;
  /** gameplay.begin() has been called. */
  readonly begun: boolean;
  /** The 'hidden' block is held (a cinematic was cut short by a tab hide). */
  readonly holdingHidden: boolean;
}

/** Default wait for the boot-time 'offline:earnings' (it normally comes within one frame). */
export const OFFLINE_EVENT_WAIT_S = 2;

export function createSessionShell(ctx: Ctx, ads: OfferView, opts: SessionShellOptions): SessionShell {
  const holdMaxS = opts.holdMaxS ?? OFFLINE_EVENT_WAIT_S;
  let ready = false;
  let begun = false;
  let offlineSeen = !opts.offlineExpected;
  let heldS = 0;
  let hiddenHeld = false;

  // Kept subscribed (one boot-time event): unsubscribing inside an emit would skip the next listener.
  ctx.bus.on('offline:earnings', () => {
    offlineSeen = true;
  });

  function begin(): void {
    if (begun) return;
    begun = true;
    ctx.gameplay.begin();
  }

  function tryBegin(dt: number): void {
    if (begun || !ready) return;
    if (offlineSeen) {
      begin();
      return;
    }
    if (!ads.busy) heldS += dt > 0 && Number.isFinite(dt) ? dt : 0;
    if (heldS >= holdMaxS) begin();
  }

  const shell: SessionShell = {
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
    leave(reason: 'hidden' | 'pagehide'): boolean {
      shell.pageHidden();
      const gp = ctx.gameplay;
      if (typeof gp.has === 'function' && gp.has(RETURN_CARD_BLOCK)) return false;
      ctx.save.save(reason, true);
      return true;
    },
    get begun(): boolean {
      return begun;
    },
    get holdingHidden(): boolean {
      return hiddenHeld;
    },
  };
  return shell;
}
