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
import type { Bot, Thread } from '@appubot/protocol';
import { useStore } from '../../lib/store'; // LABIB: opening the panel is HeaderTools' now (wave 3 #2)
import { t } from '../../lib/i18n'; // LABIB: the header in the interface's language
import { LabibAgentMark } from '../bots/LabibAgentHost'; // LABIB: Labib's own agent's badge beside its name (item 49)
import { HeaderButtons, HeaderIdentity } from './HeaderTools'; // LABIB: the header of wave 3 #2: name and role line, and its icon buttons
import { roleLine } from '@labib/ui/appWords'; // LABIB: the agent's short description (wave 2's role line)
import { useCloudLink } from '../cloud/cloudClient'; // LABIB: the screen on a cloud computer, the browser on this one
import { useVoiceRoute } from '../voice/macVoice'; // LABIB: the voice button where voice can be heard
import { openConversation } from './conversationTab'; // LABIB: what the voice button does (wave 4)
import { ChatTabs } from './ChatTabs'; // LABIB: Home and Conversation (wave 4)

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
  // LABIB: the voice conversation's own unread mark is on its tab (ChatTabs)
  const othersUnread = useStore((s) => s.threads.some((t) => t.botId === bot.id && t.id !== thread?.id && !t.voice && !!s.unread[t.id]));
  /** a reply waits in one of the bot's other threads */
  // LABIB: in the interface's language
  const unreadDot = othersUnread ? <span role="img" aria-label={t('labib.app.header.unread')} className="size-1.5 shrink-0 rounded-full bg-unread" /> : null;

  // no "Working…" up here (the owner's call, 2026-11-17): the working row under the last message and the avatar's
  // motion already say it
  // LABIB: in the interface's language
  const status = needsYou ? <span className="text-warning">{t('sidebar.needsYou')}</span>
    : thread?.status === 'error' ? <span className="text-danger">{t('labib.app.header.error')}</span>
        : null;

  // LABIB: wave 3 #2: the agent's picture, name and role line on one line, and the icon buttons at the end
  const remote = useCloudLink((s) => s.computer === 'cloud') || MOCK_SCREEN;
  const hears = useVoiceRoute().hear !== null;
  return (
    <header className={HEADER_STRIP} style={panelOpen ? undefined : { paddingInlineEnd: 'calc(12px + var(--wco-end))' }} /* LABIB: the window's buttons' side */>
      {/* LABIB: the chat's tabs at the start (wave 4) */}
      <div className="flex items-center justify-start"><ChatTabs bot={bot} /></div>
      <div className={CRUMB_CAPSULE}>
        <HeaderIdentity
          picture={unreadDot /* LABIB: no picture since wave 4 #1; a reply waiting elsewhere still shows */}
          name={bot.name}
          extra={<LabibAgentMark botId={bot.id} />}
          role={roleLine(bot)}
          label={t('labib.app.header.botAria', { bot: bot.name })}
        />
      </div>
      {/* LABIB: the one-line header's end: a status, then the agent's buttons (HeaderTools, wave 3) */}
      <div className="flex min-w-0 items-center justify-end gap-2">
        {status ? <span className="min-w-0 shrink truncate text-note text-muted">{status}</span> : null}
        <HeaderButtons voice={hears ? () => void openConversation(bot.id, { call: true }) : undefined} screen={remote} browser={!remote} />
      </div>
    </header>
  );
}
