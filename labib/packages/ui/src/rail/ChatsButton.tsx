/**
 * The rail's chats icon, under the panel toggle (finding #76): a speech bubble that takes the person back to the chats
 * from anywhere (My tasks, Settings, the Marketplace, Hire a team), to the conversation last open, and opens the chats
 * panel if it was hidden. It shows as active while the chat is what the window shows. What leaving a page takes is
 * the app's (`onOpen`); this is the button.
 */
import { t } from '@appubot/chat-core';
import type { RailButtonKit } from './PanelToggle';

/** a speech bubble with two lines of text (Lucide's message-square-text); it does not mirror: nothing in it points */
export const ChatBubble = ({ size = 17 }: { size?: number }) => (
  <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    <path d="M13 8H7" />
    <path d="M17 12H7" />
  </svg>
);

export function ChatsRailButton({ kit, active, onOpen, className }: {
  kit: RailButtonKit;
  /** the chat (a bot's conversation or a room) is what the window shows */
  active: boolean;
  /** back to the chats: leave the page on screen, open the panel, show the last conversation */
  onOpen: () => void;
  className?: string;
}) {
  const label = t('labib.rail.chats');
  return (
    <kit.Tooltip label={label} side="end">
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        {...(active ? { 'data-open': '' } : {})}
        onClick={onOpen}
        className={['lb-rail-chats', className ?? ''].join(' ').trim()}
      >
        <ChatBubble />
      </button>
    </kit.Tooltip>
  );
}
