// The wordmark LABIB in the kit's style, Barlow Condensed Bold at the kit's size and letter spacing, its letters turned
// into outlines so it draws the same without the font. Writes assets/logo/labib-wordmark.svg. Since the owner's new logo
// (2026-12-15) the mark is the owner's picture (scripts/make-mark.py), which also writes labib-mark.svg, labib-logo.svg
// (the mark, then this wordmark) and src/logoSvg.ts: run make-mark.py after this. Run it again only when the word changes:
//
//   npm i --prefix /tmp/ot opentype.js@1.3.4 && OPENTYPE=/tmp/ot/node_modules/opentype.js node scripts/make-logo.mjs
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, '..');
const opentype = createRequire(import.meta.url)(process.env.OPENTYPE ?? 'opentype.js');

// the wordmark's colour (the logo's charcoal)
const WORD = '#2e3136';
const f = (n) => Number(n.toFixed(2)).toString();

/* ---------- the wordmark: LABIB in Barlow Condensed Bold, cap height 132 and 10px apart, as in the kit's lockup ---------- */
const font = opentype.loadSync(join(pkg, 'assets/fonts/BarlowCondensed-Bold.ttf'));
const CAP = 132;
const SIZE = (CAP / font.tables.os2.sCapHeight) * font.unitsPerEm;
const TRACK = 10;

function word(text, x0, baseline) {
  const scale = SIZE / font.unitsPerEm;
  const glyphs = font.stringToGlyphs(text);
  let pen = x0 - glyphs[0].getBoundingBox().x1 * scale; // the first letter's ink starts at x0
  let right = 0;
  const parts = [];
  glyphs.forEach((g, i) => {
    parts.push(g.getPath(pen, baseline, SIZE).toPathData(2));
    right = pen + g.getBoundingBox().x2 * scale;
    const next = glyphs[i + 1];
    if (next) pen += (g.advanceWidth + font.getKerningValue(g, next)) * scale + TRACK;
  });
  return { d: parts.join(''), right };
}

const svg = (w, h, title, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}" role="img" aria-label="${title}"><title>${title}</title>${body}</svg>\n`;

const wm = word('LABIB', 0, CAP);
const wordmarkSvg = svg(wm.right, CAP, 'LABIB', `<path d="${wm.d}" fill="${WORD}"/>`);

writeFileSync(join(pkg, 'assets/logo/labib-wordmark.svg'), wordmarkSvg);
console.log(`wordmark ${f(wm.right)}×${CAP}; now run scripts/make-mark.py`);
