/**
 * Settings › Appearance › Theme (finding #71): the app's default look and the Labib theme as two preview tiles beside
 * the colour scheme's, each a tiny window drawn in its own tones for the scheme on screen (light or dark). Picking one
 * repaints the app at once and is remembered on this device (store.ts). Logical CSS only (theme.css), so the row
 * mirrors in Arabic.
 */
import { t } from '@appubot/chat-core';
import { LABIB_ACCENT, LABIB_TOKENS, LABIB_THEMES, LOGO_COLORS, type LabibThemeId } from '@labib/brand';
import { useLang } from '../lang';
import { labibTheme, useLabibTheme } from './store';
import './theme.css';

interface Tones { side: string; page: string; raised: string; line: string; bubble: string; mine: string }

/** The default look's tones (packages/theme tokens.css with brand theme.css's amber) and the Labib theme's (the kit's). */
const TONES: Record<LabibThemeId, Record<'light' | 'dark', Tones>> = {
  default: {
    light: { side: '#f7f7f7', page: '#fdfdfd', raised: '#ffffff', line: 'rgba(28,28,28,.11)', bubble: 'rgba(28,28,28,.08)', mine: '#c88840' },
    dark: { side: '#0e0e0e', page: '#121212', raised: '#1f1f1f', line: 'rgba(252,252,252,.13)', bubble: '#1f1f1f', mine: '#e8b868' },
  },
  labib: {
    light: { side: LABIB_TOKENS.light.surfaceSunken, page: LABIB_TOKENS.light.surface, raised: LABIB_TOKENS.light.surfaceRaised, line: 'rgba(38,44,36,.16)', bubble: 'rgba(38,44,36,.08)', mine: LABIB_ACCENT.light },
    dark: { side: LABIB_TOKENS.dark.surfaceSunken, page: LABIB_TOKENS.dark.surface, raised: LABIB_TOKENS.dark.surfaceRaised, line: 'rgba(238,235,221,.14)', bubble: LABIB_TOKENS.dark.surfaceRaised, mine: LABIB_ACCENT.dark },
  },
};

/** A tile's tiny window: a sidebar, its lines and two chat bubbles; the Labib theme's carries the mark at the top. */
function Wireframe({ look, dark }: { look: LabibThemeId; dark: boolean }) {
  const c = TONES[look][dark ? 'dark' : 'light'];
  return (
    <svg viewBox="0 0 120 72" aria-hidden className="lb-theme-wire" preserveAspectRatio="none">
      <rect width="120" height="72" fill={c.page} />
      <rect width="34" height="72" fill={c.side} />
      {look === 'labib' ? (
        <g transform="translate(6 6)">
          <rect x="1.4" y="1.1" width="9" height="9" rx="1.6" fill={LOGO_COLORS.shadow} />
          <rect width="9" height="9" rx="1.6" fill={LOGO_COLORS.sage} />
          <rect x="1.4" y="1.4" width="6.2" height="6.2" rx=".6" fill={LOGO_COLORS.cream} />
          <rect x="2.6" y="2.6" width="3.8" height="3.8" rx=".6" fill={LOGO_COLORS.sage} />
        </g>
      ) : <rect x="6" y="9" width="20" height="4" rx="2" fill={c.line} />}
      <rect x="6" y="20" width="16" height="4" rx="2" fill={c.line} />
      <rect x="6" y="29" width="18" height="4" rx="2" fill={c.line} />
      <rect x="42" y="12" width="44" height="10" rx="5" fill={c.bubble} />
      <rect x="74" y="28" width="38" height="10" rx="5" fill={c.mine} />
      <rect x="42" y="44" width="56" height="10" rx="5" fill={c.bubble} />
    </svg>
  );
}

const LABEL: Record<LabibThemeId, string> = { default: 'labib.theme.default', labib: 'labib.theme.labib' };
const ARIA: Record<LabibThemeId, string> = { default: 'labib.theme.defaultAria', labib: 'labib.theme.labibAria' };

/** The two looks as tiles; `dark` is the scheme on screen, so each tile shows its look as it would draw now. */
export function ThemeTiles({ dark }: { dark: boolean }) {
  useLang();
  const value = useLabibTheme();
  return (
    <div role="radiogroup" aria-label={t('labib.theme.title')} className="lb-theme-tiles">
      {LABIB_THEMES.map((look) => {
        const on = look === value;
        return (
          <button
            key={look}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={t(ARIA[look])}
            data-look={look}
            onClick={() => labibTheme.set(look)}
            className="lb-theme-tile"
          >
            <span className="lb-theme-frame" data-on={on || undefined}><Wireframe look={look} dark={dark} /></span>
            <span className="lb-theme-name" data-on={on || undefined}>{t(LABEL[look])}</span>
          </button>
        );
      })}
    </div>
  );
}
