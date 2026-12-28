/**
 * Labib's logo on the phone's first screens: the mark (the owner's logo, 2026-12-28: a charcoal tile with two white
 * eyes) and LABIB beside it; on a dark page both are reversed. Pure: ui/BrandLogo.tsx draws it.
 */
import { logoDarkSvg, logoSvg } from '@labib/brand';
import type { Scheme } from './theme';

/** the logo's width over its height (its viewBox) */
export const LOGO_RATIO = ((m) => Number(m![1]) / Number(m![2]))(/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(logoSvg));

/** the logo as react-native-svg draws it, for the scheme on screen: no title or role (the View around it names it) */
export function brandLogoSvg(scheme: Scheme): string {
  return (scheme === 'dark' ? logoDarkSvg : logoSvg).replace(/<title>.*?<\/title>/, '').replace(/ role="img" aria-label="[^"]*"/, '');
}
