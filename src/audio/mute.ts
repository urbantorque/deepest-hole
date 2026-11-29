/**
 * Lane D. Mute priority (SPEC §14, §16), pure.
 *
 *  - user:     the in-game sound toggle (state.muted, saved by Lane C's save system).
 *  - platform: CrazyGames settings.muteAudio. Wins over the in-game toggle: while it is on, the
 *              game is silent whatever the toggle says, and the toggle is left untouched.
 *  - ad:       set by the ad manager only between adStarted and adFinished/adError.
 *  - hidden:   the tab is in the background.
 * Sound plays only when none of them is set.
 */
export class MuteState {
  user = false;
  platform = false;
  ad = false;
  hidden = false;

  get effective(): boolean {
    return this.platform || this.ad || this.hidden || this.user;
  }

  /** Which source is silencing the game right now (first by priority), or null. */
  reason(): 'platform' | 'ad' | 'hidden' | 'user' | null {
    if (this.platform) return 'platform';
    if (this.ad) return 'ad';
    if (this.hidden) return 'hidden';
    if (this.user) return 'user';
    return null;
  }
}
