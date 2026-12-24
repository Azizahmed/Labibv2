/**
 * Settings › Appearance › Font: selectable system typefaces as live specimen tiles (Thmanyah Sans default, Thmanyah
 * Serif, Noto Naskh, IBM Plex, System; on the web IBM Plex first and no Thmanyah). Each tile renders its preview glyph and sample line in its own typeface so the
 * user compares Arabic and Latin rendering before picking. Switching is instant and device-local (`fontStore.ts`).
 */
import { t } from '@appubot/chat-core';
import { LABIB_FONT_PREVIEW, type LabibFontId } from '@labib/brand';
import { useLang } from '../lang';
import { FONT_IDS, labibFont, useLabibFont } from './fontStore';
import './theme.css';

const LABEL: Record<LabibFontId, string> = {
  thmanyah: 'labib.font.thmanyah',
  'thmanyah-serif': 'labib.font.thmanyahSerif',
  naskh: 'labib.font.naskh',
  plex: 'labib.font.plex',
  system: 'labib.font.system',
};

const ARIA: Record<LabibFontId, string> = {
  thmanyah: 'labib.font.thmanyahAria',
  'thmanyah-serif': 'labib.font.thmanyahSerifAria',
  naskh: 'labib.font.naskhAria',
  plex: 'labib.font.plexAria',
  system: 'labib.font.systemAria',
};

/** Selectable font specimen tiles for Settings › Appearance › Font. */
export function FontTiles() {
  useLang();
  const value = useLabibFont();
  const glyph = t('labib.font.specimenGlyph');
  const sample = t('labib.font.specimenSample');
  return (
    <div role="radiogroup" aria-label={t('labib.font.title')} className="lb-theme-tiles">
      {FONT_IDS.map((id) => {
        const on = id === value;
        const preview = LABIB_FONT_PREVIEW[id];
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={t(ARIA[id])}
            data-font={id}
            onClick={() => labibFont.set(id)}
            className="lb-theme-tile"
          >
            <span className="lb-theme-frame lb-font-specimen" data-on={on || undefined}>
              <span className="lb-font-glyph" style={{ fontFamily: preview.display }}>{glyph}</span>
              <span className="lb-font-sample" style={{ fontFamily: preview.body }}>{sample}</span>
            </span>
            <span className="lb-theme-name" data-on={on || undefined}>{t(LABEL[id])}</span>
          </button>
        );
      })}
    </div>
  );
}
