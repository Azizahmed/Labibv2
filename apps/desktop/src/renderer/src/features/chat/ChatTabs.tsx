// LABIB: whole file. The chat's tabs (wave 4, grown in wave 5), filling the header's start (the left in English, the
// right in Arabic): Home, the agent's chat, with its small picture and name, which can't close; a "+" right after it
// that opens a new thread in a tab; then the agent's threads open as tabs (lib/chatTabs.ts) and its Conversation tab
// (the voice conversation, conversationTab.ts) among them, each with its ✕. Closing a tab closes the tab only: the
// thread stays in the agent panel's Threads tab and opens again from there. Many tabs shrink to share the bar, as a
// browser's do (@labib/ui/segmented `TabStrip`, the shared bar's look: `Segmented` scrolls and has no ✕ or "+").
import { useEffect, useMemo, useState } from 'react';
import { voiceThread, type Bot, type Thread } from '@appubot/protocol';
import { threadTitle } from '@appubot/chat-core';
import { TabStrip, type TabStripItem } from '@labib/ui/segmented';
import { LabibLogo } from '@labib/ui/theme';
import { Plus, X } from '../../components/ui/icons';
import { BotAvatar, Icon, Tooltip } from '../../components/ui';
import { ui, upsertThreads, useStore } from '../../lib/store';
import { openThread, startThread } from '../../lib/actions';
import { rpc } from '../../lib/gateway';
import { VOICE, tabsOf, type AgentTabs } from '../../lib/chatTabs';
import { t, useT } from '../../lib/i18n';
import { LabibAgentMark } from '../bots/LabibAgentHost'; // Labib's own agent's badge beside its name
import { closeConversation, openConversation, showHome } from './conversationTab';

const HOME = 'home';

/**
 * Which tabs the bar shows after Home and which is on screen (pure, for the tests): a thread's tab while its thread is
 * here (one not read yet waits; one gone is dropped by the bar), the Conversation tab always.
 */
export function chatTabsOf(o: { tabs: AgentTabs; threads: readonly Pick<Thread, 'id'>[] }): { tabs: string[]; current: string } {
  const have = new Set(o.threads.map((x) => x.id));
  const tabs = o.tabs.open.filter((id) => id === VOICE || have.has(id));
  return { tabs: [HOME, ...tabs], current: o.tabs.on && tabs.includes(o.tabs.on) ? o.tabs.on : HOME };
}

/** Home's face: the agent's own picture, or Labib's mark where it has none of its own (the only tab with a picture). */
function HomeFace({ bot }: { bot: Bot }) {
  return (
    <>
      <span className="inline-flex size-[18px] shrink-0 items-center justify-center" aria-hidden>
        {bot.avatarStyle ? <BotAvatar bot={bot} size={18} still /> : <LabibLogo size={18} decorative />}
      </span>
      <span dir="auto" className="max-w-36 truncate font-semibold">{bot.name}</span>
      <LabibAgentMark botId={bot.id} />
      <span aria-hidden className="text-muted">·</span>
      <span>{t('labib.chatTabs.home')}</span>
    </>
  );
}

const dotOf = (kind: 'live' | 'unread') => (
  <span data-dot={kind} className={kind === 'live' ? 'block size-1.5 animate-pulse rounded-full bg-danger' : 'block size-1.5 rounded-full bg-unread'} />
);

export function ChatTabs({ bot }: { bot: Bot }) {
  useT(); // drawn again in the other language
  const mine = useStore((s) => tabsOf(s.chatTabs, bot.id));
  const threads = useStore((s) => s.threads);
  const unread = useStore((s) => s.unread);
  const live = useStore((s) => s.voiceMode?.botId === bot.id);
  const hydrated = useStore((s) => s.hydrated);
  const [adding, setAdding] = useState(false);
  const { tabs, current } = chatTabsOf({ tabs: mine, threads });

  // a tab whose thread isn't here yet (beyond the first ones the computer sends): its agent's whole list is read once;
  // one that still isn't there was deleted meanwhile, and its tab goes
  const missing = mine.open.filter((id) => id !== VOICE && !threads.some((x) => x.id === id)).join(',');
  useEffect(() => {
    if (!missing || !hydrated || bot.id.startsWith('local:')) return;
    let gone = false;
    rpc('threads.list', { botId: bot.id, limit: 200 }).then((list) => {
      if (gone) return;
      upsertThreads(list);
      for (const id of missing.split(',')) if (!list.some((x) => x.id === id) && !id.startsWith('local:')) ui.closeTab(bot.id, id);
      ui.syncSelection();
    }).catch(() => undefined);
    return () => { gone = true; };
  }, [missing, hydrated, bot.id]);

  const items = useMemo((): TabStripItem<string>[] => tabs.map((id) => {
    if (id === HOME) return { id, label: t('labib.chatTabs.homeOf', { name: bot.name }), content: <HomeFace bot={bot} />, fixed: true };
    if (id === VOICE) {
      const v = voiceThread(threads, bot.id);
      // a call on (red, beating), else a reply not seen there (the unread colour); said aloud after the tab's words
      const dot = live ? 'live' : v && unread[v.id] && current !== VOICE ? 'unread' : null;
      const note = dot ? t(dot === 'live' ? 'labib.chatTabs.live' : 'labib.chatTabs.unread') : undefined;
      return {
        id, label: t('labib.chatTabs.conversation'),
        ...(dot ? { icon: dotOf(dot), hint: note, extra: <span className="sr-only">{note}</span> } : {}),
      };
    }
    const th = threads.find((x) => x.id === id);
    const fresh = !!unread[id] && current !== id;
    return {
      id, label: threadTitle(th),
      ...(fresh ? { icon: dotOf('unread'), extra: <span className="sr-only">{t('labib.chatTabs.unread')}</span> } : {}),
    };
  }), [tabs.join(','), threads, unread, live, current, bot]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = (id: string) => {
    if (id === HOME) showHome(bot.id);
    else if (id === VOICE) void openConversation(bot.id);
    else void openThread(id);
  };
  const close = (id: string) => {
    if (id === VOICE) closeConversation(bot.id);
    else ui.closeTab(bot.id, id);
  };
  const add = async () => {
    if (adding) return;
    setAdding(true);
    try { await startThread(bot.id); } finally { setAdding(false); }
  };

  return (
    <TabStrip
      label={t('labib.chatTabs.list', { name: bot.name })}
      items={items}
      value={current}
      onChange={show}
      onClose={close}
      closeLabel={(it) => (it.id === VOICE ? t('labib.chatTabs.close') : t('labib.chatTabs.closeTab', { name: it.label }))}
      closeIcon={<Icon icon={X} size={12} />}
      add={{ label: t('labib.chatTabs.newTab'), onAdd: () => void add(), icon: <Icon icon={Plus} size={15} /> }}
      // the "+" is an icon alone: its tooltip shows even with tooltips off (Settings › Appearance)
      tip={(el, words, kind) => <Tooltip label={words} always={kind === 'add'}>{el as Parameters<typeof Tooltip>[0]['children']}</Tooltip>}
      className="min-w-0 max-w-full"
    />
  );
}

