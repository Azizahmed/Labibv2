/** The blocks of Jadawel's own logo (its repository's `logo.png`), which read at any size where its whole word doesn't: where each starts, in a 100 by 100 square, the lowest first. */
export const JADAWEL_BLOCKS: readonly (readonly [x: number, y: number])[] = [[19, 68], [52, 68], [19, 37], [52, 37], [19, 5]];
/** one block's size and corner */
export const JADAWEL_BLOCK = { width: 29, height: 28, rx: 4.5 } as const;

const BLOCKS = JADAWEL_BLOCKS.map(([x, y]) => `<rect x="${x}" y="${y}" width="29" height="28" rx="4.5"/>`).join('');
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g fill="#0058fa">${BLOCKS}</g></svg>`;
/** the same as an address an `<img>` takes: no request leaves for it */
export const JADAWEL_LOGO = `data:image/svg+xml,${encodeURIComponent(SVG)}`;
