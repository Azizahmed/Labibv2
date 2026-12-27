/**
 * Sadu, the weaving of Arabia's Bedouin, worked out stitch by stitch: each band is a small grid of coloured stitches that
 * repeats along the row, as on a loom. components/Sadu.tsx draws it. Colours are letters here and custom properties in
 * the page (`--sadu-r` …), so light, dark and an agent's own colour share one weave.
 */
export type Thread = 'r' | 'o' | 'g' | 'b' | 'w' | 'k';
type Grid = Thread[][];

/** every band repeats within this many stitches, so bands of different patterns sit in one tile */
export const REPEAT = 48;
const grid = (h: number, at: (x: number, y: number) => Thread): Grid => Array.from({ length: h }, (_, y) => Array.from({ length: REPEAT }, (_, x) => at(x, y)));

const line = (c: Thread, h = 1): Grid => grid(h, () => c);
/** blocks in turn, like teeth */
const teeth = (a: Thread, b: Thread, w = 4, h = 3): Grid => grid(h, (x) => (Math.floor(x / w) % 2 ? b : a));
/** single stitches in turn, one row off the next */
const grain = (a: Thread, b: Thread, h = 2): Grid => grid(h, (x, y) => ((Math.floor(x / 2) + y) % 2 ? b : a));
/** triangles standing on their base, `n` stitches high; the gaps between them hang down */
const peaks = (a: Thread, b: Thread, n: number): Grid => grid(n, (x, y) => (Math.abs((x % (2 * n)) - n + 0.5) < y + 1 ? a : b));
/** diamonds, one ring of colour inside the other, `n` stitches from the middle to the tip */
const eyes = (ground: Thread, rings: Thread[], n: number): Grid => grid(2 * n - 1, (x, y) => {
  const d = Math.floor(Math.abs((x % (2 * n)) - n + 0.5)) + Math.abs(y - n + 1);
  return d >= n ? ground : rings[Math.min(rings.length - 1, Math.floor(((n - 1 - d) / n) * rings.length))]!;
});
const flip = (g: Grid): Grid => [...g].reverse();

/** a narrow strip: a border, the foot of a page */
export const STRIP: Grid = [line('k'), teeth('r', 'w', 4, 2), line('k'), peaks('o', 'r', 6), line('k'), teeth('w', 'r', 4, 2), line('k')].flat();

/** the whole cloth: behind the app's window, and under the last section */
export const CLOTH: Grid = [
  line('r', 3), line('k'), grain('w', 'k'), line('k'), line('o', 2), line('k'),
  peaks('w', 'r', 8), line('k', 2), flip(peaks('w', 'r', 8)), line('k'),
  line('g', 2), line('k'), teeth('o', 'k', 4, 3), line('k'), line('r', 3), line('k'),
  eyes('k', ['w', 'r', 'o', 'k'], 12), line('k'),
  line('r', 3), line('k'), teeth('k', 'o', 4, 3), line('k'), line('b', 2), line('k'),
  peaks('o', 'g', 6), line('k'), flip(peaks('o', 'b', 6)), line('k'),
  line('w'), teeth('r', 'k', 2, 2), line('w'), line('k'),
].flat();

/** a door's painting */
export const DOOR: Grid = [line('o'), peaks('w', 'r', 4), line('k'), teeth('o', 'g', 4, 2), line('k'), eyes('r', ['o', 'w', 'g'], 6), line('k'), teeth('g', 'o', 4, 2), line('k'), flip(peaks('w', 'r', 4)), line('o')].flat();

/** the stitches of one colour as one path: each run along a row is a single box */
export function paths(g: Grid): [Thread, string][] {
  const out = new Map<Thread, string>();
  g.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      const c = row[x]!;
      let end = x + 1;
      while (row[end] === c) end++;
      out.set(c, `${out.get(c) ?? ''}M${x} ${y}h${end - x}v1H${x}z`);
      x = end;
    }
  });
  return [...out];
}
