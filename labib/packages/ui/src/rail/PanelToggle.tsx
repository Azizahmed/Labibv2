/**
 * The rail's panel toggle, second under the Labib mark (finding #76; #73 put it on the chats icon): a sidebar icon, a
 * rectangle with a divider on the start side, that closes and opens the chats panel beside the rail. Its tooltip says
 * what a click does ("Hide chats" / "Show chats"), with the shortcut (⌘B / Ctrl+B), which works without it too.
 */
import { t } from '@appubot/chat-core';
import { useEffect, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { isChatsPanelShortcut, toggleChatsPanel, useChatsPanelOpen } from './chats';

export interface RailButtonKit {
  /** the app's tooltip, round the one button (whose props the app's tooltip adds to: `any`) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Tooltip: ComponentType<{ label: ReactNode; children: ReactElement<any>; side?: 'end' | 'bottom' }>;
}

/** a window with its side panel (Lucide's panel-left): the divider on the start side, so it flips in Arabic */
export const PanelIcon = ({ size = 17 }: { size?: number }) => (
  <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="lb-rail-flip" style={{ flexShrink: 0 }}>
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M9 3v18" />
  </svg>
);

/** the tooltip's words: what a click does now */
export const panelToggleLabel = (open: boolean): string => t(open ? 'labib.rail.chats.hide' : 'labib.rail.chats.show');

export function PanelToggleButton({ kit, className, shortcut, mac = false, controls, tooltipSide = 'end' }: {
  kit: RailButtonKit;
  className?: string;
  /** the shortcut as this system writes it (⌘B, Ctrl+B), shown in the tooltip; the key works without it */
  shortcut?: string;
  /** a Mac: ⌘ rather than Ctrl */
  mac?: boolean;
  /** the panel's element id, for `aria-controls` */
  controls?: string;
  /** tooltip placement: 'end' in the vertical rail, 'bottom' in the top conversation bar */
  tooltipSide?: 'end' | 'bottom';
}) {
  const open = useChatsPanelOpen();
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || !isChatsPanelShortcut(e, mac)) return;
      e.preventDefault();
      toggleChatsPanel();
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [mac]);
  const label = panelToggleLabel(open);
  return (
    <kit.Tooltip label={shortcut ? <>{label} <bdi dir="ltr">{shortcut}</bdi></> : label} side={tooltipSide}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        {...(controls ? { 'aria-controls': controls } : {})}
        onClick={toggleChatsPanel}
        className={['lb-rail-panel', className ?? ''].join(' ').trim()}
      >
        <PanelIcon />
      </button>
    </kit.Tooltip>
  );
}
