// LABIB: whole file. The chat's tabs (wave 4, grown in wave 5), filling the header's start (the left in English, the
// right in Arabic): Home, the agent's chat, with its small picture and name, which can't close; then the agent's
// threads open as tabs (lib/chatTabs.ts) and its Conversation tab (the voice conversation, conversationTab.ts) among
// them, each with its ✕; then a "+" after the last tab that opens a new thread in a tab, as a browser's (the owner,
// 2026-12-09; it sat right after Home before): right after Home while only Home is open, and kept at the bar's end
// when the tabs overflow. Closing a tab closes the tab only: the thread stays in the agent panel's Threads tab and
// opens again from there. Many tabs shrink to share the bar, as a browser's do (@labib/ui/segmented `TabStrip`, the
// shared bar's look: `Segmented` scrolls and has no ✕ or "+").
import { useEffect, useMemo, useState } from 'react';
import { voiceThread, type Bot, type Thread } from '@appubot/protocol';
import { threadTitle } from '@appubot/chat-core';
import { TabStrip, type TabStripItem } from '@labib/ui/segmented';
import { LabibLogo } from '@labib/ui/theme';
import { Plus, X } from '../../components/ui/icons';
import { BotAvatar, Icon, Tooltip } from '../../components/ui';
import { ui, upsertThreads, useStore } from '../../lib/store';
import { closeThreadTab, openThread, startThread } from '../../lib/actions';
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

/**
 * Home's face: the agent's own face, the one the agents list and its panel draw (its chosen look, else the default
 * face it was given; wave 5 fix: an agent that never picked a look showed Labib's mark here); the mark only for
 * something with no face at all. It is the only tab with a picture.
 * Where the bar is short of room (the 1040-px window with the chat list and the agent panel open) Home gives way first,
 * so the tab on screen keeps its words and its ✕: under 420 px of bar it drops "· Home" and shortens the name, under
 * 300 px it is the picture alone (its name and "Home" stay its accessible name and tooltip). `@container/tabs` is the
 * header's tab column (ChatHeader).
 */
export function HomeFace({ bot }: { bot: Bot }) {
  return (
    <>
      <span className="inline-flex size-[18px] shrink-0 items-center justify-center" aria-hidden>
        {bot.id ? <BotAvatar bot={bot} size={18} still /> : <LabibLogo size={18} decorative />}
      </span>
      <span dir="auto" className={HOME_NAME}>{bot.name}</span>
      <span className={HOME_MARK}><LabibAgentMark botId={bot.id} /></span>
      <span aria-hidden className={`text-muted ${HOME_FULL_ONLY}`}>·</span>
      <span className={HOME_FULL_ONLY}>{t('labib.chatTabs.home')}</span>
    </>
  );
}
/** Home's name: cut shorter in a short bar, gone in a very short one (the tab is then its picture alone) */
export const HOME_NAME = 'max-w-36 truncate font-semibold @max-[420px]/tabs:max-w-24 @max-[300px]/tabs:hidden';
/**
 * what only a roomy bar shows: "· Home". Each part stays a flex item of its own, never `display: contents` (its text
 * would join the next part's in one anonymous item, and the tab's gap would no longer fall between them: "·Home")
 */
export const HOME_FULL_ONLY = '@max-[420px]/tabs:hidden';
/** Labib's own agent's badge beside the name: goes with the name */
export const HOME_MARK = 'contents @max-[300px]/tabs:hidden';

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
    if (id === HOME) {
      const label = t('labib.chatTabs.homeOf', { name: bot.name });
      // its words as a tooltip too: in a short bar Home is the agent's picture alone
      return { id, label, hint: label, content: <HomeFace bot={bot} />, fixed: true };
    }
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
    else closeThreadTab(bot.id, id); // LABIB (wave 5 fix): a thread never written in goes with its tab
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

