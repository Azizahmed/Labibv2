// LABIB: whole file. The chat's tabs (wave 4), at the header's start (the left in English, the right in Arabic): Home,
// the agent's chat, which can't be closed, and Conversation, its voice conversation (conversationTab.ts), while open,
// with its ✕. They look like Settings' segmented switches (Appearance's Light / Dark / System): a shaded rounded track,
// the tab on screen a raised chip. The arrow keys move between them, in reading order (← is next in Arabic).
import { useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { voiceThread, type Bot } from '@appubot/protocol';
import { X } from '../../components/ui/icons';
import { Icon, Tooltip, cn } from '../../components/ui';
import { pageIsRtl, radioTarget } from '../../components/ui/menuKeys';
import { SEGMENT, SEGMENT_SIZE, SEGMENT_TRACK, SegmentChip } from '../../components/ui/Tabs';
import { selectSelectedThread, useStore } from '../../lib/store';
import { t, useT } from '../../lib/i18n';
import { closeConversation, openConversation, showHome } from './conversationTab';

/** The track, as wide as its tabs: the header's start column keeps that width (`HEADER_STRIP`), the middle gives way. */
export const CHAT_TABS = cn(SEGMENT_TRACK, 'shrink-0');
/** One tab: a segment of the track. */
export const CHAT_TAB = cn(SEGMENT, SEGMENT_SIZE.md);

type TabId = 'home' | 'voice';

/** Which tabs the bar shows and which is on screen, from the store (pure, for the tests). */
export function chatTabsOf(o: { voiceTab: 'open' | 'shown' | undefined; onVoice: boolean }): { tabs: TabId[]; current: TabId } {
  const tabs: TabId[] = o.voiceTab ? ['home', 'voice'] : ['home'];
  return { tabs, current: o.voiceTab && o.onVoice ? 'voice' : 'home' };
}

export function ChatTabs({ bot }: { bot: Bot }) {
  useT(); // drawn again in the other language
  const voiceTab = useStore((s) => s.voiceTab[bot.id]);
  const onVoice = useStore((s) => !!selectSelectedThread(s)?.voice);
  const live = useStore((s) => s.voiceMode?.botId === bot.id);
  const unread = useStore((s) => { const v = voiceThread(s.threads, bot.id); return !!v && !!s.unread[v.id]; });
  const { tabs, current } = chatTabsOf({ voiceTab, onVoice });
  const list = useRef<HTMLDivElement>(null);
  const go = (id: TabId) => (id === 'home' ? showHome(bot.id) : void openConversation(bot.id));
  const onKey = (e: ReactKeyboardEvent) => {
    const next = radioTarget(e.key, tabs.indexOf(current), tabs.length, pageIsRtl());
    if (next === null || !tabs[next]) return;
    e.preventDefault();
    go(tabs[next]);
    list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  const tab = (id: TabId, label: string, extra?: ReactNode) => {
    const active = current === id;
    return (
      <button
        type="button"
        role="tab"
        aria-selected={active}
        tabIndex={active ? 0 : -1}
        onClick={() => go(id)}
        className={cn(CHAT_TAB, id === 'voice' && 'pe-7', active ? 'text-fg' : 'text-muted hover:text-fg')}
      >
        <span className="relative inline-flex items-center gap-1.5">
          {extra}
          <span>{label}</span>
        </span>
      </button>
    );
  };
  return (
    <div ref={list} role="tablist" aria-label={t('labib.chatTabs.list', { name: bot.name })} className={CHAT_TABS} onKeyDown={onKey}>
      <span className="relative inline-flex">
        {current === 'home' ? <SegmentChip /> : null}
        {tab('home', t('labib.chatTabs.home'))}
      </span>
      {tabs.includes('voice') ? (
        <span className="relative inline-flex items-center" data-chat-tab="voice">
          {current === 'voice' ? <SegmentChip /> : null}
          {tab('voice', t('labib.chatTabs.conversation'),
            live ? <span role="img" aria-label={t('labib.chatTabs.live')} className="size-1.5 shrink-0 animate-pulse rounded-full bg-danger" />
              : unread && current !== 'voice' ? <span role="img" aria-label={t('labib.chatTabs.unread')} className="size-1.5 shrink-0 rounded-full bg-unread" />
                : null)}
          <Tooltip label={t('labib.chatTabs.close')}>
            <button
              type="button"
              aria-label={t('labib.chatTabs.close')}
              onClick={() => closeConversation(bot.id)}
              className="ab-pill absolute end-1 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-fg/10 hover:text-fg focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]"
            >
              <Icon icon={X} size={12} />
            </button>
          </Tooltip>
        </span>
      ) : null}
    </div>
  );
}
