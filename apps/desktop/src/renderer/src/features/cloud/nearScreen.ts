/**
 * LABIB: tells how near the screen an element is (previewLine.ts). Two watchers serve the whole window, however many
 * pictures a page holds, and a change draws nothing again by itself.
 */
import type { Near } from './previewLine';

/** How far past the edge of what scrolls a picture starts to come over, px. */
const AHEAD_PX = 400;

interface Watch { ahead: boolean; on: boolean; said: Near; tell: (n: Near) => void }
const watches = new Map<Element, Set<Watch>>();
let watchers: IntersectionObserver[] | null = null;

function watcher(which: 'ahead' | 'on', px: number): IntersectionObserver {
  // `scrollMargin` reaches past the edge of a list that scrolls inside the window (`rootMargin` only past the window's).
  // A browser without it still tells what is on the screen.
  const opts: IntersectionObserverInit & { scrollMargin?: string } = { rootMargin: `${px}px`, scrollMargin: `${px}px` };
  return new IntersectionObserver((entries) => {
    for (const e of entries) {
      for (const w of watches.get(e.target) ?? []) {
        w[which] = e.isIntersecting;
        const n: Near = w.on ? 2 : w.ahead ? 1 : 0;
        if (n === w.said) continue;
        w.said = n;
        w.tell(n);
      }
    }
  }, opts);
}

/** Calls `tell` as the element comes near the screen, onto it and away. Gives back what stops it. */
export function watchNear(el: Element, tell: (n: Near) => void): () => void {
  if (typeof IntersectionObserver === 'undefined') { tell(2); return () => undefined; }
  // what is on the screen is told first, so a picture there never counts as only about to be
  watchers ??= [watcher('on', 0), watcher('ahead', AHEAD_PX)];
  const mine: Watch = { ahead: false, on: false, said: 0, tell };
  const all = watches.get(el);
  if (all) {
    // told again from the start: a watcher speaks of an element only when something changes
    all.add(mine);
    for (const o of watchers) o.unobserve(el);
  } else watches.set(el, new Set([mine]));
  for (const o of watchers) o.observe(el);
  return () => {
    const now = watches.get(el);
    now?.delete(mine);
    if (now?.size) return;
    watches.delete(el);
    for (const o of watchers ?? []) o.unobserve(el);
  };
}
