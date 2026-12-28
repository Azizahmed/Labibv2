/**
 * Labib's logo inside the app: the mark (the app icon's), light and dark, whatever the theme (the owner, wave 4, 2026-12-08:
 * the logo replaces the owl everywhere). The same picture as the rail's (`MarkImage`).
 *
 * It replaces AppuBot's marks (its app icon's visor and eyes), which are AppuBot's trademark and never shown in Labib.
 */
import { t } from '@appubot/chat-core';
import { MarkImage } from '../rail/Mark';

export function LabibLogo({ size, decorative, className }: {
  /** its box, in px */
  size: number;
  /** true where something beside it already says what it is (its alt is then empty) */
  decorative?: boolean;
  className?: string;
}) {
  return <MarkImage size={size} alt={decorative ? '' : t('labib.rail.mark')} className={className} />;
}
