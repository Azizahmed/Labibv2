// The bot chat header: no bar, a clear drag strip with one capsule in its middle and nothing but the thread's state at
// its right. The capsule is the bot alone (its avatar and name; no thread beside it since 2026-11-17, the owner's "no
// threads display on top"): it opens and closes the side panel, whose first tab lists the bot's threads, and a dot on
// it says a reply waits in another of them. New thread is ⌘N, the palette and that tab. The group room's header is
// the same strip and capsule (GroupView).
// LABIB: wave 3 #2 (owner's reference wave3-02): the capsule became the agent's picture, name and role line on one line,
// with a row of icon buttons at the strip's end (voice, the screen, the browser, the panel: HeaderTools.tsx); a team's
// room has the same header. CRUMB* stay for the tests and the Labib pages that borrow the capsule's look.
// LABIB: wave 4 #1 and #2: the agent's picture left the header (its name and role line stay), and the strip's start
// holds the chat's tabs (ChatTabs: Home, and Conversation, the voice conversation); the voice button opens that tab and
// starts the call there (conversationTab.ts). A team's room keeps its tile and has no tabs.
// LABIB: wave 5 #1-#6: the agent's name and role line left the middle too; the tabs fill the strip up to its buttons
// (ChatTabs: Home with the agent's picture and name, then the agent's threads open as tabs, then "+"), on a strip of two
// columns (`AGENT_HEADER_STRIP`). A team's room keeps `HEADER_STRIP`, its tile, name and role line.
import { useRef, useState } from 'react';
import type { Bot, Thread } from '@appubot/protocol';
import { PanelToggleButton } from '@labib/ui/rail';
import { StartMeetingPopover, useMeetingsUi } from '@labib/ui/meetings'; // LABIB: local meeting setup popover
import { Popover, Tooltip } from '../../components/ui';
import { STRIP_BUTTON } from '../../components/layout/Sidebar';
import { IS_MAC, shortcut } from '../../lib/platform';
import { useStore } from '../../lib/store'; // LABIB: opening the panel is HeaderTools' now (wave 3 #2)
import { t, useLocale } from '../../lib/i18n'; // LABIB: the header in the interface's language
import { HeaderButtons } from './HeaderTools'; // LABIB: the header's icon buttons (wave 3 #2)
import { tabsOf } from '../../lib/chatTabs'; // LABIB: the threads open as tabs have their own unread dots (wave 5)
import { useCloudLink } from '../cloud/cloudClient'; // LABIB: the screen on a cloud computer, the browser on this one
import { useCloudScreen } from '../cloud/screenAccess'; // LABIB
import { useLiveCallAvailable } from '../voice/macVoice'; // LABIB: live calls work even without local sherpa-onnx (e.g. Windows on Arm)
import { openConversation } from './conversationTab'; // LABIB: what the voice button does (wave 4)
import { ChatTabs } from './ChatTabs'; // LABIB: Home and Conversation (wave 4)
import { meetingsBridge } from '../meetings/controller'; // LABIB: Meetings bridge

/**
 * the capsule's one crumb is the capsule's whole face: the raised fill of the sidebar's own controls, a shade deeper
 * under the pointer edge to edge (no ring of the capsule left around it), 40px tall, a pill in the Round look
 */
export const CRUMB = 'ab-edge ab-pill no-drag squircle flex h-10 min-w-0 items-center gap-2 rounded-control-lg bg-surface-2 hover:bg-surface-3 focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]';
/**
 * The header's strip: three columns, so the capsule sits in the chat's middle whatever is at its right. 64px tall (main's `TOP_STRIP`: the capsule keeps 12px above it, as from the sides) and
 * a drag region like the sidebar's strip beside it; at the window's right edge (no side panel) the buttons keep clear
 * of Windows' and Linux's window buttons (`--wco-end`, set by the caller; the left in Arabic).
 */
// LABIB: the end column never narrower than its buttons (wave 3 follow-up): with the agent panel open, two equal side
// columns left the buttons less room than they take, and they spilled over the role line. Where room runs short the
// middle gives way instead (the role line first, with its ellipsis), and the capsule sits a little off the middle.
// LABIB: wave 4: the start column keeps its tabs' width too, so they are never cut; the middle gives way between them
export const HEADER_STRIP = 'app-header @container/head drag grid h-16 shrink-0 grid-cols-[minmax(min-content,1fr)_minmax(0,auto)_minmax(min-content,1fr)] items-center gap-2 pe-3 ps-3';
/**
 * LABIB: wave 5: an agent's chat header: its tabs at the start, taking whatever the buttons at the end leave (they
 * shrink to fit it), and the buttons never narrower than themselves. The drag region stays in the strip's gaps.
 */
export const AGENT_HEADER_STRIP = 'app-header @container/head drag grid h-16 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 pe-3 ps-3';
/** The breadcrumb's capsule: the strip's middle column, holding its one crumb. */
export const CRUMB_CAPSULE = 'no-drag flex min-w-0 max-w-full items-center';
/** the crumb's content: an avatar of 24px (the bot, a group's members) and the name in 14px medium, 7.5px before the avatar and 13.5 after the name */
export const CRUMB_LEAD = 'shrink-0 pe-[13.5px] ps-[7.5px]';
/** the name in it */
export const CRUMB_TEXT = 'truncate text-copy font-medium leading-5 text-fg';
/** LABIB: dev: `?screen=<state>` stands for a cloud computer in the mock (as RightPanel reads it) */
const MOCK_SCREEN = import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('screen');
export function ChatHeader({ bot, thread }: { bot: Bot; thread: Thread | undefined }) {
  const panelOpen = useStore((s) => s.rightOpen);
  // the thread on screen's state
  const needsYou = useStore((s) => !!thread && (thread.status === 'waiting' || s.pendingPermissions.some((p) => p.threadId === thread.id)));
  // LABIB: the voice conversation's own unread mark is on its tab (ChatTabs); so is every open tab's (wave 5)
  const othersUnread = useStore((s) => {
    const open = tabsOf(s.chatTabs, bot.id).open;
    return s.threads.some((t) => t.botId === bot.id && t.id !== thread?.id && !t.voice && !open.includes(t.id) && !!s.unread[t.id]);
  });
  /** a reply waits in one of the bot's other threads */
  // LABIB: in the interface's language
  const unreadDot = othersUnread ? <span role="img" aria-label={t('labib.app.header.unread')} className="size-1.5 shrink-0 rounded-full bg-unread" /> : null;

  // no "Working…" up here (the owner's call, 2026-11-17): the working row under the last message and the avatar's
  // motion already say it
  // LABIB: in the interface's language
  const status = needsYou ? <span className="text-warning">{t('sidebar.needsYou')}</span>
    : thread?.status === 'error' ? <span className="text-danger">{t('labib.app.header.error')}</span>
        : null;

  // LABIB: wave 3 #2: the icon buttons at the end; wave 5: the tabs fill the rest
  const remote = useCloudLink((s) => s.computer === 'cloud') || MOCK_SCREEN;
  const screen = useCloudScreen() || MOCK_SCREEN; // LABIB: a company's screen is its admins'
  const hears = useLiveCallAvailable();
  const [mtgOpen, setMtgOpen] = useState(false);
  const mtgRef = useRef<HTMLButtonElement>(null);
  const mtgLive = useMeetingsUi((s) => !!s.live);
  const isRtl = useLocale() === 'ar';
  return (
    <header className={AGENT_HEADER_STRIP} style={panelOpen ? undefined : { paddingInlineEnd: 'calc(12px + var(--wco-end))' }} /* LABIB: the window's buttons' side */>
      {/* LABIB: sidebar toggle right before the chat tabs at the start of the conversation bar */}
      <div className="flex min-w-0 items-center justify-start gap-2">
        <PanelToggleButton kit={{ Tooltip }} mac={IS_MAC} shortcut={shortcut('B')} controls="lb-chats-panel" tooltipSide="bottom" className={STRIP_BUTTON} />
        <div className="@container/tabs min-w-0 flex-1"><ChatTabs bot={bot} /></div>
      </div>
      {/* LABIB: the one-line header's end: a status, a reply waiting in a thread not open as a tab, then the agent's
          buttons (HeaderTools, wave 3) */}
      <div className="flex items-center justify-end gap-2">
        {status ? <span className="max-w-40 truncate text-note text-muted">{status}</span> : null}
        {unreadDot}
        <HeaderButtons voice={hears ? () => void openConversation(bot.id, { call: true }) : undefined} meeting={() => setMtgOpen((v) => !v)} meetingActive={mtgOpen || mtgLive} meetingLabel={mtgLive ? t('labib.meetings.buttonActive') : t('labib.meetings.buttonHint', { name: bot.name })} meetingRef={mtgRef} screen={screen} browser={!remote} />
        <Popover open={mtgOpen} onClose={() => setMtgOpen(false)} anchor={mtgRef} side="bottom" align={isRtl ? 'start' : 'end'} label={t('labib.meetings.button')}>
          <StartMeetingPopover bridge={meetingsBridge} bot={bot} {...(thread?.id ? { threadId: thread.id } : {})} onClose={() => setMtgOpen(false)} />
        </Popover>
      </div>
    </header>
  );
}
