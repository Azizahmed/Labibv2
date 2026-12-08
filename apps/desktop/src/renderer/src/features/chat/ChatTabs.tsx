// LABIB: whole file. The chat's tabs (wave 4), at the header's start (the left in English, the right in Arabic): Home,
// the agent's chat, which can't be closed, and Conversation, its voice conversation (conversationTab.ts), while open,
// with its ✕. They are the app's one row of choices (@labib/ui/segmented `Segmented`, kind tabs): a shaded rounded bar,
// the tab on screen a filled block; its arrow keys move between them in reading order (← is next in Arabic). The
// Conversation tab's dot (a call on, or a reply not seen) is its icon; its ✕ sits beside it through `wrap`, over a
// small room kept at the tab's end (`extra`), so Segmented itself is unchanged.
import type { ReactElement } from 'react';
import { voiceThread, type Bot } from '@appubot/protocol';
import { Segmented, type SegmentItem } from '@labib/ui/segmented';
import { X } from '../../components/ui/icons';
import { Icon, Tooltip } from '../../components/ui';
import { selectSelectedThread, useStore } from '../../lib/store';
import { t, useT } from '../../lib/i18n';
import { closeConversation, openConversation, showHome } from './conversationTab';

type TabId = 'home' | 'voice';

/** The ✕'s room at the Conversation tab's end (the ✕ is drawn over it, beside the tab, not inside its button). */
export const CLOSE_ROOM = 'inline-block w-3.5 shrink-0';
/** The ✕: a small round button at the tab's inline end, the side away from where its words start. */
export const CLOSE_BUTTON = 'absolute end-1.5 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-fg/10 hover:text-fg focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]';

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
  // a call on (red, beating), else a reply not seen there (the unread colour); said aloud after the tab's words
  const dot = live ? 'live' : unread && current !== 'voice' ? 'unread' : null;
  const items: SegmentItem<TabId>[] = tabs.map((id) => id === 'home'
    ? { id, label: t('labib.chatTabs.home') }
    : {
        id,
        label: t('labib.chatTabs.conversation'),
        ...(dot ? { icon: <span data-dot={dot} className={dot === 'live' ? 'size-1.5 animate-pulse rounded-full bg-danger' : 'size-1.5 rounded-full bg-unread'} /> } : {}),
        ...(dot ? { hint: t(dot === 'live' ? 'labib.chatTabs.live' : 'labib.chatTabs.unread') } : {}),
        extra: <>{dot ? <span className="sr-only">{t(dot === 'live' ? 'labib.chatTabs.live' : 'labib.chatTabs.unread')}</span> : null}<span aria-hidden className={CLOSE_ROOM} /></>,
      });
  const wrap = (entry: ReactElement, item: SegmentItem<TabId>) => (item.id !== 'voice' ? entry : (
    <span className="relative inline-flex shrink-0" data-chat-tab="voice">
      {entry}
      <Tooltip label={t('labib.chatTabs.close')}>
        <button type="button" aria-label={t('labib.chatTabs.close')} onClick={() => closeConversation(bot.id)} className={CLOSE_BUTTON}>
          <Icon icon={X} size={12} />
        </button>
      </Tooltip>
    </span>
  ));
  return (
    <Segmented
      kind="tabs"
      label={t('labib.chatTabs.list', { name: bot.name })}
      items={items}
      value={current}
      onChange={(id) => (id === 'home' ? showHome(bot.id) : void openConversation(bot.id))}
      wrap={wrap}
      className="shrink-0"
    />
  );
}
