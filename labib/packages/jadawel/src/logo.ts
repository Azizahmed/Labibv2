/** The blocks of Jadawel's own logo (its repository's `logo.png`), which read at any size where its whole word doesn't; as an address an `<img>` takes: no request leaves for it. */
const BLOCKS = [[0, 0], [0, 32], [33, 32], [0, 63], [33, 63]].map(([x, y]) => `<rect x="${x! + 19}" y="${y! + 5}" width="29" height="28" rx="4.5"/>`).join('');
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g fill="#0058fa">${BLOCKS}</g></svg>`;
export const JADAWEL_LOGO = `data:image/svg+xml,${encodeURIComponent(SVG)}`;
