/**
 * Labib's logo on the phone's welcome and pairing screens: the new brand kit's (the mark and LABIB beside it, the
 * wordmark redrawn to read LABIB), in place of the old owl wordmark (the owner, wave 4, 2026-12-08: the new logo
 * replaces the owl everywhere). The letters are the kit's moss on a light page and its cream on a dark one, where moss
 * would hardly show; the mark keeps its own sage and cream either way. Pure: ui/BrandLogo.tsx draws it.
 */
import { LOGO_COLORS, logoSvg } from '@labib/brand';
import type { Scheme } from './theme';

/** the logo's width over its height (its viewBox, 624.23 by 168) */
export const LOGO_RATIO = 624.23 / 168;

/** the logo as react-native-svg draws it, for the scheme on screen: no title or role (the View around it names it) */
export function brandLogoSvg(scheme: Scheme): string {
  const bare = logoSvg.replace(/<title>.*?<\/title>/, '').replace(/ role="img" aria-label="[^"]*"/, '');
  return scheme === 'dark' ? bare.replaceAll(`fill="${LOGO_COLORS.moss}"`, `fill="${LOGO_COLORS.cream}"`) : bare;
}
