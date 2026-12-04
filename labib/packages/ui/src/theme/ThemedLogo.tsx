/**
 * Labib's logo inside the app, which follows the look picked in Settings › Appearance (the owner's decision, 2026-12-04:
 * the app icon is the mark for everyone, the logo inside the app follows the theme). The Labib theme shows the brand
 * kit's mark (the same vector as the rail's, `MARK_URL`); the original look shows its owl, whose picture the app passes
 * in (`original`: the owl tile, or the owl alone where it sits on a colour of its own, as on a team's tile).
 *
 * It replaces AppuBot's marks (its app icon's visor and eyes), which are AppuBot's trademark and never shown in Labib.
 */
import { t } from '@appubot/chat-core';
import type { LabibThemeId } from '@labib/brand';
import { MARK_URL } from '../rail/Mark';
import { useLabibTheme } from './store';

export function ThemedLogo({ size, original, look, decorative, className }: {
  /** its box, in px (the picture keeps its own shape inside it) */
  size: number;
  /** the original look's picture (a URL the app's bundler gives) */
  original: string;
  /** the look to draw; the one on screen when left out */
  look?: LabibThemeId;
  /** true where something beside it already says what it is (its alt is then empty) */
  decorative?: boolean;
  className?: string;
}) {
  const onScreen = useLabibTheme();
  const labib = (look ?? onScreen) === 'labib';
  return (
    <img
      src={labib ? MARK_URL : original}
      width={size} height={size}
      alt={decorative ? '' : t('labib.rail.mark')}
      draggable={false}
      data-look={labib ? 'labib' : 'default'}
      className={className}
      style={{ objectFit: 'contain' }}
    />
  );
}
