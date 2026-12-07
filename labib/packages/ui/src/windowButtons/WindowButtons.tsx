/**
 * The window's minimise, maximise and close buttons on Windows and Linux, drawn by Labib rather than by the system.
 *
 * The system's buttons (Electron's titleBarOverlay) always sat on the right, whatever the language: Chromium places them
 * by its own locale, fixed at launch. Arabic reads from the right, so there they belong on the left, the mirror of
 * English (owner, 2026-12-07). These sit at the top strip's inline end: the right in English, the left in Arabic, and
 * they move the moment the language changes. The strip under them keeps clear by `--wco-end` (the renderer's index.css).
 * In Arabic the order mirrors too: close is the outer button on either side. A Mac keeps its traffic lights.
 */
import { t } from '@appubot/chat-core';
import { useLang } from '../lang';
import './windowButtons.css';

export type WindowAction = 'minimize' | 'maximize' | 'close';

/** The buttons in reading order: close is always the last, at the window's edge. */
export const WINDOW_BUTTONS: { action: WindowAction; label: string }[] = [
  { action: 'minimize', label: 'labib.window.minimise' },
  { action: 'maximize', label: 'labib.window.maximise' },
  { action: 'close', label: 'labib.window.close' },
];

const GLYPH: Record<WindowAction, string> = {
  minimize: 'M5 12h14',
  maximize: 'M6.5 6.5h11v11h-11z',
  close: 'M17 7 7 17M7 7l10 10',
};

export function WindowButtons({ onAction }: { onAction: (action: WindowAction) => void }) {
  // the hover labels follow a live switch of language at once: App.tsx, where these sit, doesn't draw again for it
  useLang();
  return (
    <div className="lb-window-buttons" role="group">
      {WINDOW_BUTTONS.map(({ action, label }) => (
        <button key={action} type="button" className="lb-window-button" data-action={action} aria-label={t(label)} title={t(label)} onClick={() => onAction(action)}>
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={GLYPH[action]} />
          </svg>
        </button>
      ))}
    </div>
  );
}
