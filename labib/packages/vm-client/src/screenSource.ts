/**
 * ScreenSource (apps/desktop/src/main/core/context.ts) over labib-vmd: live view's pictures of the computer's screen.
 * `CoreDeps.liveScreen` makes one on the first watch; `frame` answers the newest picture when it is newer than `after`,
 * and `stop` leaves the machine alone (it sleeps by its own idle rule).
 *
 * The types are the same shape as context.ts's (`ScreenSource`, `ScreenFrame`), written out here so this package does not
 * pull the desktop app's whole context into its type-check; `typecheck.compat.ts` asserts they stay assignable.
 */
import type { VmdClient } from './client';

export interface ScreenFrame {
  unchanged?: boolean;
  seq?: number;
  /** base64 picture, when changed */
  image_base64?: string;
  width?: number;
  height?: number;
  bounds?: { x: number; y: number; width: number; height: number };
  cursor?: { x: number; y: number };
}

export interface ScreenSource {
  frame(o: { maxDim: number; quality: number; after: number }): Promise<ScreenFrame>;
  stop(): void;
}

export class VmScreenSource implements ScreenSource {
  private opened = false;
  private stopped = false;
  private getClient: () => Promise<VmdClient>;

  constructor(client: VmdClient | (() => Promise<VmdClient>), private screen = 'main') {
    this.getClient = typeof client === 'function' ? client : () => Promise.resolve(client);
  }

  async frame(o: { maxDim: number; quality: number; after: number }): Promise<ScreenFrame> {
    if (this.stopped) throw new Error('the screen source was stopped');
    const c = await this.getClient();
    // Live view watches a screen that is there: it does not start the machine for a watcher.
    if (!this.opened) {
      const st = await c.status();
      if (!st.screens.includes(this.screen)) throw new Error("Labib's computer is not running");
      this.opened = true;
    }
    const quality = Math.max(1, Math.min(100, Math.round(o.quality <= 1 ? o.quality * 100 : o.quality)));
    let r;
    try { r = await c.shot(this.screen, { max_width: o.maxDim, quality, format: 'jpeg', ...(o.after >= 0 ? { after: o.after } : {}) }); }
    catch (e) { this.opened = false; throw e; }
    if ('unchanged' in r) return { unchanged: true, seq: r.seq };
    return {
      seq: r.seq,
      image_base64: r.data,
      width: r.width,
      height: r.height,
      bounds: { x: 0, y: 0, width: r.screen_width, height: r.screen_height },
    };
  }

  stop(): void { this.stopped = true; }
}
