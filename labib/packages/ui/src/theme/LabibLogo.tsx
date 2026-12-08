/**
 * Labib's logo inside the app: the new brand kit's mark (the green rounded square with two eye slots, the app icon's),
 * in every look and in light and dark (the owner, wave 4, 2026-12-08: the new logo replaces the owl everywhere; until
 * then the original look showed the owl). The same vector as the rail's (`MARK_URL`), so it stays sharp at any size.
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
