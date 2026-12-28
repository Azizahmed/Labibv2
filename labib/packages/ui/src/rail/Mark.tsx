/**
 * Labib's mark inside the app, and at the top of the rail (finding #72): the owner's logo (2026-12-28), the charcoal tile
 * with white eyes, and reversed on a dark ground (a white tile, charcoal eyes). A picture, not a button: a click on it does
 * nothing (the rail's empty space around it still drags the window).
 *
 * Drawn from `markSvg` and `markDarkSvg` (@labib/brand). Both are on the page and mark.css shows the one for the app's own
 * light or dark (`.dark` on <html>), never the system's: the hidden one is hidden from a screen reader too.
 */
import { t } from '@appubot/chat-core';
import { markDarkSvg, markSvg } from '@labib/brand';
import './mark.css';

/** the mark's size on the rail, in px */
export const MARK_SIZE = 32;

const url = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
/** the marks as image URLs (the renderer's CSP allows `data:` images) */
export const MARK_URL = url(markSvg);
export const MARK_DARK_URL = url(markDarkSvg);

/** The mark for the ground it is on; `alt` empty where something beside it already says what it is. */
export function MarkImage({ size, alt, className }: { size: number; alt: string; className?: string }) {
  const img = (src: string, on: string) => (
    <img src={src} width={size} height={size} alt={alt} draggable={false} className={className ? `${on} ${className}` : on} />
  );
  return <>{img(MARK_URL, 'lb-on-light')}{img(MARK_DARK_URL, 'lb-on-dark')}</>;
}

export function LabibMark({ size = MARK_SIZE }: { size?: number }) {
  return <MarkImage size={size} alt={t('labib.rail.mark')} className="lb-rail-logo" />;
}
