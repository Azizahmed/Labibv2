/**
 * Labib's logo on the phone's welcome and pairing screens: the mark (the owner's new logo, 2026-12-15: the sage tile
 * wearing round cream glasses) and LABIB beside it, in place of the old owl wordmark (the owner, wave 4, 2026-12-08).
 * The letters are the kit's moss on a light page and the logo's cream on a dark one, where moss would hardly show; the
 * mark is its own picture either way. Pure: ui/BrandLogo.tsx draws it.
 */
import { LOGO_COLORS, logoSvg } from '@labib/brand';
import type { Scheme } from './theme';

/** the logo's width over its height (its viewBox) */
export const LOGO_RATIO = ((m) => Number(m![1]) / Number(m![2]))(/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(logoSvg));

/** the logo as react-native-svg draws it, for the scheme on screen: no title or role (the View around it names it) */
export function brandLogoSvg(scheme: Scheme): string {
  const bare = logoSvg.replace(/<title>.*?<\/title>/, '').replace(/ role="img" aria-label="[^"]*"/, '');
  return scheme === 'dark' ? bare.replaceAll(`fill="${LOGO_COLORS.moss}"`, `fill="${LOGO_COLORS.cream}"`) : bare;
}
