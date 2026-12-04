/**
 * LABIB: the tray's pictures, drawn from Labib's mark (labib/packages/brand/assets/logo/labib-mark.svg: a sage face
 * square, a cream ring, two eye slots), flat (no extrusion: at 16 to 22 px it would only shrink the face). Pure (no
 * electron import): BGRA pixels, premultiplied, antialiased by supersampling.
 * - `drawGlyph`: the macOS menu bar's template image, in black with alpha: the face and its border are ink, the ring
 *   and the eyes are cut out, so it reads like the mark in black or white.
 * - `drawMark`: Windows' and Linux's tray, in the mark's own colours: its cream ring inside the sage reads on a light or
 *   a dark taskbar alike, so no one-colour version is needed there.
 * Every edge lands on a whole pixel (the face is a whole number of pixels), so the ring and the eyes stay sharp at 16 px.
 */

/** the mark in its SVG's units (make-logo.mjs): the face square, then what is drawn on it, in order */
export const MARK = {
  face: { w: 152, r: 15, fill: 'sage' },
  rects: [
    { x: 12, y: 12, w: 128, h: 128, r: 5, fill: 'cream' },
    { x: 32, y: 32, w: 88, h: 88, r: 7, fill: 'sage' },
    { x: 49, y: 63.5, w: 14, h: 25, r: 7, fill: 'cream' },
    { x: 89, y: 63.5, w: 14, h: 25, r: 7, fill: 'cream' },
  ],
} as const;
/** the kit's colours (BGR order is applied when writing) */
export const MARK_COLORS = { sage: [0x77, 0x98, 0x78], cream: [0xf2, 0xef, 0xe1] } as const;

type Fill = 'sage' | 'cream';
interface Box { x0: number; y0: number; x1: number; y1: number; r: number; fill: Fill }

/** inside a rounded rectangle covering [x0, x1) × [y0, y1) */
function inside(b: Box, x: number, y: number): boolean {
  if (x < b.x0 || x >= b.x1 || y < b.y0 || y >= b.y1) return false;
  const qx = Math.max(b.x0 + b.r - x, 0, x - (b.x1 - b.r));
  const qy = Math.max(b.y0 + b.r - y, 0, y - (b.y1 - b.r));
  return qx * qx + qy * qy <= b.r * b.r;
}

/** The mark's boxes in pixels for a `size` px square with a `pad` px margin, every edge on a whole pixel. */
export function markBoxes(size: number, pad: number): Box[] {
  const face = size - 2 * pad;
  const s = face / MARK.face.w;
  const at = (v: number) => pad + Math.round(v * s);
  const box = (x0: number, y0: number, x1: number, y1: number, r: number, fill: Fill): Box => {
    // an eye keeps a whole pixel each way, however small the picture
    const w = Math.max(x1 - x0, 1), h = Math.max(y1 - y0, 1);
    // under 4 px across, rounded corners only blur it (a 2 or 3 px eye would read as a plus): square
    return { x0, y0, x1: x0 + w, y1: y0 + h, r: Math.min(w, h) < 4 ? 0 : Math.min(r, w / 2, h / 2), fill };
  };
  return [
    box(pad, pad, pad + face, pad + face, MARK.face.r * s, 'sage'),
    ...MARK.rects.map((q) => box(at(q.x), at(q.y), at(q.x + q.w), at(q.y + q.h), q.r * s, q.fill)),
  ];
}

/** what colour the mark is at a point (the last box that holds it), or nothing */
function fillAt(boxes: Box[], x: number, y: number): Fill | null {
  let f: Fill | null = null;
  for (const b of boxes) if (inside(b, x, y)) f = b.fill;
  return f;
}

function draw(size: number, pad: number, mono: boolean): Buffer {
  const boxes = markBoxes(size, pad);
  const buf = Buffer.alloc(size * size * 4);
  const SS = 8;
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let a = 0, r = 0, g = 0, b = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const f = fillAt(boxes, px + (sx + 0.5) / SS, py + (sy + 0.5) / SS);
      if (!f || (mono && f === 'cream')) continue;
      a++;
      if (!mono) { const c = MARK_COLORS[f]; r += c[0]; g += c[1]; b += c[2]; }
    }
    const n = SS * SS;
    const o = (py * size + px) * 4;
    // premultiplied: the colour sums already carry each sample's coverage
    buf[o] = Math.round(b / n);
    buf[o + 1] = Math.round(g / n);
    buf[o + 2] = Math.round(r / n);
    buf[o + 3] = Math.round((a / n) * 255);
  }
  return buf;
}

/** The menu bar glyph at `size`×`size` pixels (BGRA, black with alpha): the face fills it but for a one-pixel margin
 *  (a whole pixel, so its edges stay crisp at 1x), centred. */
export function drawGlyph(size: number): Buffer {
  return draw(size, Math.max(1, Math.round(size / 36)), true);
}

/** The mark in colour at `size`×`size` pixels (BGRA, premultiplied), edge to edge but for a pixel from 24 px up. */
export function drawMark(size: number): Buffer {
  return draw(size, size >= 24 ? Math.max(1, Math.round(size / 32)) : 0, false);
}
