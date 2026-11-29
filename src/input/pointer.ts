/**
 * Lane B. Mouse and touch tracking (SPEC §2).
 *  - Mouse (and pen): hold the left button on the canvas; the CSS-pixel position (relative to the
 *    canvas) is kept so input.update() can ask render.screenToCell for the cell under it.
 *  - Touch: hold anywhere on the playfield (the canvas) = dig down. Virtual ◀ ▶ / lift / ▲ buttons
 *    are DOM elements owned by Lane D, which call input.setVirtual().
 */

export class MouseTracker {
  held = false;
  /** CSS px relative to the canvas' top-left. */
  px = 0;
  py = 0;
  private left = 0;
  private top = 0;
  pointerId = -1;

  /** Pointer down at client coords; rectLeft/Top = canvas bounding rect at that moment. */
  down(id: number, clientX: number, clientY: number, rectLeft: number, rectTop: number): void {
    this.held = true;
    this.pointerId = id;
    this.left = rectLeft;
    this.top = rectTop;
    this.px = clientX - rectLeft;
    this.py = clientY - rectTop;
  }

  move(clientX: number, clientY: number): void {
    if (!this.held) return;
    this.px = clientX - this.left;
    this.py = clientY - this.top;
  }

  up(): void {
    this.held = false;
    this.pointerId = -1;
  }
}

/** Active touches on the playfield (identifiers), fixed capacity, no allocation. */
export class TouchTracker {
  private readonly ids: number[] = [];

  get count(): number {
    return this.ids.length;
  }

  add(id: number): void {
    if (this.ids.indexOf(id) >= 0) return;
    if (this.ids.length >= 10) return;
    this.ids.push(id);
  }

  remove(id: number): void {
    const i = this.ids.indexOf(id);
    if (i < 0) return;
    const last = this.ids.length - 1;
    if (i !== last) this.ids[i] = this.ids[last];
    this.ids.pop();
  }

  clear(): void {
    this.ids.length = 0;
  }
}
