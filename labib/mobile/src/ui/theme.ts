/** Labib's look on a phone: the brand's navy ground and amber, light text, IBM Plex Sans Arabic (it draws Latin too). */
import { Platform } from 'react-native';
import { COLORS } from '@labib/brand';

export const color = {
  /** the ground */
  bg: COLORS.navy,
  /** cards, the composer */
  raised: '#223341',
  /** inputs, code */
  sunken: '#13202A',
  line: '#33485A',
  text: '#ECEEEC',
  dim: '#A2B2BE',
  faint: '#6F8394',
  /** primary: the owl's amber, and its highlight */
  accent: COLORS.amber,
  accentHi: COLORS.gold,
  /** text on amber */
  onAccent: '#1A222A',
  danger: '#E5675A',
  ok: '#62C096',
  warn: COLORS.gold,
  /** the person's own bubble */
  mine: '#2C4A63',
} as const;

/** Font names as `useFonts` registers them (app/_layout.tsx). */
export const font = {
  regular: 'PlexArabic-Regular',
  medium: 'PlexArabic-Medium',
  semibold: 'PlexArabic-SemiBold',
  bold: 'PlexArabic-Bold',
  /** code */
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }) as string,
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 18, pill: 999 } as const;
