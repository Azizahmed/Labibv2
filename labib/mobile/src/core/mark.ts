/**
 * Labib's face as the sign-in pages have it (@labib/brand mark.ts), for react-native-svg: it reads no style sheet, so
 * the state the page's CSS would show is picked here and its colours are written on the shapes. Pure: ui/Front.tsx draws it.
 */
import { LABIB_TOKENS, LOGO_COLORS, LOGO_COLORS_DARK, markParts, type MarkEyes, type MarkKind } from '@labib/brand';
import type { Scheme } from './theme';

/** a face asleep, as webLook.ts has it */
const ASLEEP: Record<Scheme, string> = { light: '#8b8f96', dark: '#8d9199' };
/** the hard shadow under the sign-in's main button (webLook.ts `--block`) */
export const BLOCK: Record<Scheme, string> = { light: '#a4a8ae', dark: LABIB_TOKENS.dark.shadowInk };

/** the face as one SVG; `start` and `end` look towards the line's start or end, so Arabic turns them */
export function markXml(kind: MarkKind, eyes: MarkEyes, scheme: Scheme, rtl = false): { xml: string; width: number; ratio: number } {
  const m = markParts(kind);
  // reversed on a dark page: a white tile with charcoal eyes
  const logo = scheme === 'dark' ? LOGO_COLORS_DARK : LOGO_COLORS;
  const [, , w, h] = m.viewBox.split(' ').map(Number) as [number, number, number, number];
  const group = (name: string) => new RegExp(`<g class="${name}">(.*?)</g>`).exec(m.inner)![1]!;
  const body = m.inner.slice(0, m.inner.indexOf('<g class="eyes">'));
  const side = eyes === 'end' ? 5 : eyes === 'start' ? -5 : 0;
  const face = eyes === 'closed' ? group('shut') : eyes === 'happy' ? group('smile')
    : side ? `<g transform="translate(${rtl ? -side : side} 0)">${group('eyes')}</g>`
      : eyes === 'down' ? `<g transform="translate(0 7)">${group('eyes')}</g>` : group('eyes');
  const inner = `${body}${face}`
    .replaceAll('class="tile"', `fill="${eyes === 'closed' ? ASLEEP[scheme] : logo.tile}"`)
    .replace(/class="(?:eye|lid)"/g, `fill="${logo.eyes}"`)
    .replace(/<path d="(M[^"]*q[^"]*)"\/>/g, `<path d="$1" fill="none" stroke="${logo.eyes}" stroke-width="7" stroke-linecap="round"/>`);
  return { xml: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${m.viewBox}">${inner}</svg>`, width: m.width, ratio: w / h };
}
