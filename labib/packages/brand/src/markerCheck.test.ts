/**
 * labib/scripts/marker-check.mjs (Jadawel 1171 #35): a changed block in an AppuBot file needs a `LABIB:` marker on it
 * or within three lines of it; a block inside a string, a template literal or JSX text is marked where that starts.
 */
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type Hunk = { start: number; count: number; added: string[]; removed: string[] };
type Check = {
  hunks(before: string, after: string): Hunk[];
  marked(h: Hunk, lines: string[], anchor?: number): boolean;
  markerLine(path: string, src: string, line: number): { line: number; jsx: boolean };
};
const script = fileURLToPath(new URL('../../../scripts/marker-check.mjs', import.meta.url));
const load = async (): Promise<Check> => (await import(/* @vite-ignore */ script)) as Check;

const before = ['a()', 'b()', 'c()', 'd()', 'e()', 'f()', 'g()', 'h()'].join('\n');

describe('marker-check', () => {
  it('finds an unmarked change, and accepts one marked on it or near it', async () => {
    const { hunks, marked } = await load();
    const bare = before.replace('e()', 'e(1)');
    const [h] = hunks(before, bare);
    expect(h).toMatchObject({ start: 5, count: 1, added: ['e(1)'] });
    expect(marked(h!, bare.split('\n'))).toBe(false);
    const near = before.replace('b()', '// LABIB: why').replace('e()', 'e(1)');
    expect(hunks(before, near).every((x) => marked(x, near.split('\n')))).toBe(true);
    const on = before.replace('e()', 'e(1) // LABIB: why');
    expect(marked(hunks(before, on)[0]!, on.split('\n'))).toBe(true);
  });

  it('a deletion counts too', async () => {
    const { hunks, marked } = await load();
    const gone = before.replace('e()\n', '');
    const [h] = hunks(before, gone);
    expect(h!.count).toBe(0);
    expect(marked(h!, gone.split('\n'))).toBe(false);
  });

  it('marks a block inside a template literal where the literal starts, and JSX children with the JSX form', async () => {
    const { markerLine } = await load();
    const src = ['const x = 1;', 'const t = `one', 'two', 'three`;', 'const y = 2;'].join('\n');
    expect(markerLine('a.ts', src, 3)).toEqual({ line: 2, jsx: false });
    expect(markerLine('a.ts', src, 5)).toEqual({ line: 5, jsx: false });
    const tsx = ['const v = (', '  <div className="x">', '    <span>hi</span>', '  </div>', ');'].join('\n');
    expect(markerLine('a.tsx', tsx, 3)).toEqual({ line: 3, jsx: true });
    expect(markerLine('a.tsx', tsx, 2)).toEqual({ line: 2, jsx: false });
  });
});
