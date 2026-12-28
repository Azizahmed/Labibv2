/**
 * Labib's mark drawn as shapes, so its eyes can move: for a page that waits, asks or is done (the backend's pages, the
 * website's sign-in, the web version's loading screens). The same face on a computer, a phone, a cloud and a browser
 * shows two things finding each other. The proportions are the owner's logo's, the same numbers as
 * scripts/make-mark.py, which draws the still one (`markSvg`) and the icons. `mark.css` beside this file holds the eyes' states and the line between two faces.
 */
export type MarkKind = 'labib' | 'computer' | 'phone' | 'cloud' | 'browser';
/** `start` and `end` look towards the line's start or end, whichever way the page reads */
export type MarkEyes = 'open' | 'closed' | 'down' | 'start' | 'end' | 'happy';

interface Shape { w: number; h: number; /** drawn this wide, in px */ px: number; /** the eyes' middle, their size and how far apart */ x: number; y: number; k: number; dx: number; body: string }
const SHAPE: Record<MarkKind, Shape> = {
  labib: { w: 100, h: 100, px: 148, x: 50, y: 46.4, k: 1, dx: 26.04, body: '<rect class="tile" width="100" height="100" rx="23.8"/>' },
  computer: { w: 150, h: 108, px: 158, x: 75, y: 46, k: 0.8, dx: 28.5, body: '<rect class="tile" x="13" width="124" height="94" rx="17"/><rect class="tile" y="98" width="150" height="10" rx="5"/>' },
  phone: { w: 70, h: 124, px: 76, x: 35, y: 54, k: 0.56, dx: 14.8, body: '<rect class="tile" width="70" height="124" rx="16"/>' },
  cloud: { w: 158, h: 108, px: 164, x: 80, y: 62, k: 0.8, dx: 28.5, body: '<path class="tile" d="M36 108a34 34 0 0 1-5-67A46 46 0 0 1 118 32a38 38 0 0 1 4 76z"/>' },
  browser: { w: 146, h: 108, px: 154, x: 73, y: 62, k: 0.8, dx: 28.5, body: '<path class="tile" d="M10 0h126a10 10 0 0 1 10 10v98H0V10A10 10 0 0 1 10 0z"/><g class="lid" opacity=".75"><circle cx="13" cy="12" r="3.4"/><circle cx="24" cy="12" r="3.4"/><rect x="36" y="8" width="96" height="8" rx="4"/></g>' },
};
const n = (v: number): string => String(Math.round(v * 100) / 100);

/** what is inside the `<svg>`: every state's eyes, of which `data-eyes` on the svg shows one */
export function markParts(kind: MarkKind): { viewBox: string; width: number; inner: string } {
  const s = SHAPE[kind];
  const { k, y } = s;
  const at = [-1, 1].map((side) => s.x + side * s.dx);
  const w = 14.3 * k, h = 35.8 * k;
  const open = at.map((x) => `<rect class="eye" x="${n(x - w / 2)}" y="${n(y - h / 2)}" width="${n(w)}" height="${n(h)}" rx="${n(w / 2)}"/>`).join('');
  const shut = at.map((x) => `<rect class="lid" x="${n(x - 9 * k)}" y="${n(y + 3 * k)}" width="${n(18 * k)}" height="${n(6.4 * k)}" rx="${n(3.2 * k)}"/>`).join('');
  const smile = at.map((x) => `<path d="M${n(x - 9.6 * k)} ${n(y + 7 * k)}q${n(9.6 * k)} ${n(-17 * k)} ${n(19.2 * k)} 0"/>`).join('');
  return { viewBox: `0 0 ${s.w} ${s.h}`, width: s.px, inner: `${s.body}<g class="eyes">${open}</g><g class="shut">${shut}</g><g class="smile">${smile}</g>` };
}

/** the drawing as markup; decorative (the words beside it say the same), so screen readers skip it */
export function markArt(kind: MarkKind, eyes: MarkEyes = 'open', id = ''): string {
  const m = markParts(kind);
  return `<svg class="mark"${id ? ` id="${id}"` : ''} viewBox="${m.viewBox}" width="${m.width}" data-eyes="${eyes}" aria-hidden="true" focusable="false">${m.inner}</svg>`;
}
