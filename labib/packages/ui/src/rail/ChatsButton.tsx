/**
 * The rail's chats icon, directly under the Labib mark (finding #73): a speech bubble that closes and opens the chats
 * panel beside the rail. Its tooltip says what a click does ("Hide chats" / "Show chats"), with the shortcut.
 */
import { t } from '@appubot/chat-core';
import { useEffect, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { isChatsPanelShortcut, toggleChatsPanel, useChatsPanelOpen } from './chats';

export interface ChatsButtonKit {
  /** the app's tooltip, round the one button (whose props the app's tooltip adds to: `any`) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Tooltip: ComponentType<{ label: ReactNode; children: ReactElement<any>; side?: 'end' }>;
}

/** a speech bubble with two lines of text (Lucide's message-square-text); it does not mirror: nothing in it points */
export const ChatBubble = ({ size = 17 }: { size?: number }) => (
  <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    <path d="M13 8H7" />
    <path d="M17 12H7" />
  </svg>
);

/** the tooltip's words: what a click does now */
export const chatsButtonLabel = (open: boolean): string => t(open ? 'labib.rail.chats.hide' : 'labib.rail.chats.show');

export function ChatsRailButton({ kit, className, shortcut, mac = false, controls }: {
  kit: ChatsButtonKit;
  className?: string;
  /** the shortcut as this system writes it (⌘B, Ctrl+B), shown in the tooltip; the key works without it */
  shortcut?: string;
  /** a Mac: ⌘ rather than Ctrl */
  mac?: boolean;
  /** the panel's element id, for `aria-controls` */
  controls?: string;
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
  const label = chatsButtonLabel(open);
  return (
    <kit.Tooltip label={shortcut ? <>{label} <bdi dir="ltr">{shortcut}</bdi></> : label} side="end">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        {...(controls ? { 'aria-controls': controls } : {})}
        onClick={toggleChatsPanel}
        className={['lb-rail-chats', className ?? ''].join(' ').trim()}
      >
        <ChatBubble />
      </button>
    </kit.Tooltip>
  );
}
