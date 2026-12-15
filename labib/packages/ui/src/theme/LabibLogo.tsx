/**
 * Labib's logo inside the app: the mark (the app icon's), in every look and in light and dark (the owner, wave 4,
 * 2026-12-08: the logo replaces the owl everywhere). Since 2026-12-15 it is the owner's new logo, the sage tile wearing
 * round cream glasses. The same picture as the rail's (`MARK_URL`).
 *
 * It replaces AppuBot's marks (its app icon's visor and eyes), which are AppuBot's trademark and never shown in Labib.
 */
import { t } from '@appubot/chat-core';
import { MARK_URL } from '../rail/Mark';

export function LabibLogo({ size, decorative, className }: {
  /** its box, in px (the mark keeps its own shape inside it) */
  size: number;
  /** true where something beside it already says what it is (its alt is then empty) */
  decorative?: boolean;
  className?: string;
}) {
  return (
    <img
      src={MARK_URL}
      width={size} height={size}
      alt={decorative ? '' : t('labib.rail.mark')}
      draggable={false}
      className={className}
      style={{ objectFit: 'contain' }}
    />
  );
}
