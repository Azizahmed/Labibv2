// Writes assets/fonts.css: the app's own typeface (Thmanyah Sans, labib/packages/brand/assets/fonts), four weights,
// inside the file, so the mock-ups open from disk in any browser. The real site serves the .woff2 files instead.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('../../../../labib/packages/brand/assets/fonts/', import.meta.url);
const css = [['Regular', 400], ['Medium', 500], ['Bold', 700], ['Black', 900]].map(([n, w]) =>
  `@font-face{font-family:'Thmanyah Sans';font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${readFileSync(new URL(`thmanyahsans-${n}.woff2`, dir)).toString('base64')}) format('woff2')}`).join('\n');
writeFileSync(new URL('../assets/fonts.css', import.meta.url), css + '\n');
