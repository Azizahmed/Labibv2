/**
 * LABIB: the tray's pictures, Labib's mark (the owner's new logo, 2026-12-15: the sage tile with its darker side,
 * wearing round cream glasses). They are the logo's master picture resampled at each size by
 * labib/packages/brand/scripts/make-icons.py into `trayPictures.ts`, never redrawn. Pure (no electron import): BGRA
 * pixels, premultiplied.
 * - `drawGlyph`: the macOS menu bar's template image, in black with alpha: the tile is ink and the glasses are cut out,
 *   so it reads like the mark in black or white.
 * - `drawMark`: Windows' and Linux's tray, in the mark's own colours: its cream glasses on the sage read on a light or a
 *   dark taskbar alike, so no one-colour version is needed there.
 */
import { inflateSync } from 'node:zlib';
import { TRAY_GLYPH, TRAY_MARK } from './trayPictures';

/** the sizes each picture is made at */
export const MARK_SIZES = Object.keys(TRAY_MARK).map(Number);
export const GLYPH_SIZES = Object.keys(TRAY_GLYPH).map(Number);

function picture(table: Record<number, string>, size: number): Buffer {
  const data = table[size];
  if (!data) throw new Error(`no ${size} px tray picture (made: ${Object.keys(table).join(', ')})`);
  const buf = inflateSync(Buffer.from(data, 'base64'));
  if (buf.length !== size * size * 4) throw new Error(`the ${size} px tray picture is ${buf.length} bytes`);
  return buf;
}

/** The menu bar glyph at `size`×`size` pixels (BGRA, black with alpha), centred with a pixel's margin. */
export function drawGlyph(size: number): Buffer {
  return picture(TRAY_GLYPH, size);
}

/** The mark in colour at `size`×`size` pixels (BGRA, premultiplied), edge to edge but for a pixel from 24 px up. */
export function drawMark(size: number): Buffer {
  return picture(TRAY_MARK, size);
}
