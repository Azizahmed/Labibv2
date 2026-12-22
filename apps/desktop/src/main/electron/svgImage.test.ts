import { afterEach, beforeEach, expect, test, vi } from 'vitest';

/** a hidden window as Electron's behaves: once destroyed, touching it throws */
const h = vi.hoisted(() => ({ paints: true, captures: 0, made: [] as { destroyed: boolean }[] }));

vi.mock('electron', () => ({
  BrowserWindow: class {
    destroyed = false;
    private onPaint: ((e: unknown, dirty: unknown, image: unknown) => void) | null = null;
    constructor() { h.made.push(this); }
    get webContents() {
      if (this.destroyed) throw new TypeError('Object has been destroyed');
      return {
        setZoomFactor: () => undefined,
        on: (_name: string, fn: typeof this.onPaint) => { this.onPaint = fn; },
        capturePage: async () => { h.captures++; return picture('captured'); },
      };
    }
    async loadURL() { if (h.paints) this.onPaint?.({}, {}, picture('painted')); }
    destroy() { this.destroyed = true; }
  },
}));

const picture = (from: string) => ({ isEmpty: () => false, getSize: () => ({ width: 64 }), toJPEG: () => Buffer.from(from) });

import { svgToJpeg } from './svgImage';

beforeEach(() => { vi.useFakeTimers(); h.paints = true; h.captures = 0; h.made.length = 0; });
afterEach(() => { vi.useRealTimers(); });

test('a picture painted at once: nothing touches the window after it is closed', async () => {
  expect((await svgToJpeg('<svg/>', 64)).toString()).toBe('painted');
  expect(h.made[0]!.destroyed).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  expect(() => vi.advanceTimersByTime(5000)).not.toThrow(); // it threw "Object has been destroyed", which stops the app
  expect(h.captures).toBe(0);
});

test('no paint: the page is captured instead, and the window closed', async () => {
  h.paints = false;
  const drawn = svgToJpeg('<svg/>', 64);
  await vi.advanceTimersByTimeAsync(1500);
  expect((await drawn).toString()).toBe('captured');
  expect(h.made[0]!.destroyed).toBe(true);
});
