/**
 * The one close control of the desktop window: every panel, overlay, page, wizard and dialog closes with this ✕ and
 * nothing else (no second "Close" or "Cancel" beside it), and Escape does the same.
 *
 * Why it moves: on Windows and Linux the system draws the window's own buttons (minimize, maximize and its ✕, which
 * hides Labib) over the window's top-right corner (`titleBarOverlay`, apps/desktop/src/main/electron/window.ts); on a
 * Mac the traffic lights sit at the top left. A ✕ of ours beside them reads as a second close of the same thing. So a
 * surface that reaches the window's top edge puts its ✕ on the side away from the window's buttons, whatever the
 * language: the left on Windows and Linux, the right on a Mac (`place="away"`, close.css). A card or dialog in the middle
 * of the window keeps it at its own top end corner (`place="end"`, the default).
 *
 *   <header className="flex …"><CloseButton place="away" onClose={close} /><h1>…</h1></header>
 *   useCloseOnEscape(close, { within: ref })                   // a modal surface (an overlay, a full-window page)
 *   useCloseOnEscape(close, { within: ref, focusOnly: true })  // a side panel: only while the focus is in it
 */
import { useEffect, useRef, type RefObject } from 'react';
import { t } from '@appubot/chat-core';
import './close.css';

export type ClosePlace = 'end' | 'away' | 'corner';

export interface CloseButtonProps {
  onClose: () => void;
  /**
   * `end` (default): in a card's or dialog's header row, at its end. `away`: a direct child of a flex row that reaches
   * the window's top edge (a panel's top strip, a full-window page's bar), moved to the side away from the window's own
   * buttons. `corner`: the same side, placed absolutely in the top corner of a positioned surface with no row of its own.
   */
  place?: ClosePlace;
  /** what a screen reader says and the tooltip shows (default "Close" / "إغلاق"); the tooltip adds (Esc) */
  label?: string;
  disabled?: boolean;
  /** a surface that stays dark in either theme (the computer viewer): a light ✕ on it */
  onDark?: boolean;
  /** extra classes; they place it (position, margins) and can't restyle it (close.css is unlayered) */
  className?: string;
}

export function CloseButton({ onClose, place = 'end', label, disabled, onDark, className }: CloseButtonProps) {
  const name = label ?? t('common.close');
  return (
    <button
      type="button"
      className={className ? `lb-close ${className}` : 'lb-close'}
      data-place={place}
      data-tone={onDark ? 'on-dark' : undefined}
      aria-label={name}
      title={`${name} (Esc)`}
      disabled={disabled}
      onClick={onClose}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    </button>
  );
}

/** The element-like shape `escapeCloses` reads (a DOM element; a stand-in in the tests). */
export interface EscapeNode { contains(other: never): boolean; closest(selector: string): EscapeNode | null }

/** Whether this key closes the surface (`useCloseOnEscape`'s rule, apart from the DOM so it can be tested). */
export function escapeCloses(
  e: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'isComposing'>,
  ctx: { root: EscapeNode | null; at: EscapeNode | null; focusOnly: boolean; onTop: boolean },
): boolean {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return false;
  const { root, at, focusOnly, onTop } = ctx;
  if (focusOnly) return !!root && !!at && root.contains(at as never);
  if (!onTop) return false;
  // a dialog opened over the surface has the focus: Escape is the dialog's
  const modal = at?.closest('[aria-modal="true"]') ?? null;
  return !(modal && root && !root.contains(modal as never) && !modal.contains(root as never));
}

/** the modal surfaces listening for Escape, the newest last: Escape closes only the one on top */
const open: object[] = [];

/**
 * Escape closes the surface, as its ✕ does. `within` is the surface's own element: a modal surface (the default) then
 * leaves Escape to a dialog opened over it (the focus is in another `aria-modal` element), and with `focusOnly` a side
 * panel beside the chat answers only while the focus is inside it, so the chat keeps its own Escape. A key another
 * handler already took (a menu, a field clearing its text) is left alone, and of two modal surfaces the newest answers.
 */
export function useCloseOnEscape(
  onClose: () => void,
  opts: { when?: boolean; within?: RefObject<HTMLElement | null>; focusOnly?: boolean } = {},
): void {
  const { when = true, within, focusOnly = false } = opts;
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    if (!when) return;
    const me = {};
    if (!focusOnly) open.push(me);
    const onKey = (e: KeyboardEvent): void => {
      if (!escapeCloses(e, { root: within?.current ?? null, at: document.activeElement, focusOnly, onTop: open[open.length - 1] === me })) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = open.indexOf(me);
      if (i >= 0) open.splice(i, 1);
    };
  }, [when, within, focusOnly]);
}
