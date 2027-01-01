import { useEffect, useRef, useState } from 'react';
import { type TabItem } from '../ui';
import { CloseButton, useCloseOnEscape } from '@labib/ui/CloseButton'; // LABIB: the one close, away from the window's buttons
import { selectSelectedBot, selectSelectedThread, setState, ui, useStore, type RightTab } from '../../lib/store';
import { BotHero } from '../../features/bots/BotHero';
import { BotPanel } from '../../features/bots/BotPanel';
import { ThreadsPanel } from '../../features/chat/ThreadsPanel';
import { SkillsPanel } from '../../features/skills/SkillsPanel';
import { MemoryPanel } from '../../features/memory/MemoryPanel';
import { RoutinesPanel } from '../../features/routines/RoutinesPanel';
import { FilesPanel } from '../../features/files/FilesPanel';
import { ComputerPanel } from '../../features/cloud/ComputerPanel';
import { useCloudScreen } from '../../features/cloud/screenAccess'; // LABIB
import { ComputerPromo } from '../../features/cloud/ComputerPromo';
import { useCloudLink } from '../../features/cloud/cloudClient';
import { TeamPanel } from '../../features/groups/TeamPanel'; // LABIB: a team's own panel (item 3)
import { BrowserTab } from '../../features/bots/BrowserTab'; // LABIB: the Browser tab (the bot's pages in the Labib browser)
import { useBrowserTabLabel } from '@labib/ui/BrowserPanel'; // LABIB: its word, in the interface's language
import { ResizeHandle } from './ResizeHandle';
import { PanelTabs } from '../ui/PanelTabs';
import { RAIL_WIDTH, useChatsPanelOpen } from '@labib/ui/rail'; // LABIB: the icon rail's width, part of the sidebar's, and whether the chats panel beside it is open
import { useT } from '../../lib/i18n'; // LABIB: the tabs in the interface's language (release check 6cb8435, Found B)

/** The top row: Threads, Computer (on your AppuBot computer or a team's its screen; on This Mac, what a cloud computer
 * gives, `ComputerPromo`, since watching this Mac from itself makes no sense) and Advanced, whose own row of the rest
 * opens under it. LABIB: the screen is for the person to watch and open; agents don't use apps on it (2027-01-01). */
type TopTab = 'threads' | 'computer' | 'browser' /* LABIB: in the interface's language */ | 'advanced';
const THREADS_TAB: TabItem<TopTab> = { id: 'threads', label: 'Threads' };
const COMPUTER_TAB: TabItem<TopTab> = { id: 'computer', label: 'Computer' };
// LABIB: the bot's pages in the Labib browser, for a bot on this computer only (the cloud computer has none); its label
// is the interface's word, set where the row is drawn
const BROWSER_TAB: TabItem<TopTab> = { id: 'browser', label: 'Browser' };
const ADVANCED_TAB: TabItem<TopTab> = { id: 'advanced', label: 'Advanced' };
/** under Advanced: the bot's setup and what it keeps */
const ADVANCED: TabItem<RightTab>[] = [
  { id: 'bot', label: 'Details' },
  { id: 'skills', label: 'Skills' },
  { id: 'memory', label: 'Memory' },
  { id: 'routines', label: 'Routines' },
  { id: 'files', label: 'Files' },
];
// LABIB: the owner's call (2026-11-30): the panel's close button away from the window's own
/** LABIB: each tab's word, by its id (Details is the bot's own tab, `bot`) */
const TAB_WORD: Record<string, string> = {
  threads: 'labib.app.panel.threads', computer: 'labib.app.panel.computer', advanced: 'labib.app.panel.advanced', bot: 'labib.app.panel.details',
  skills: 'labib.app.panel.skills', memory: 'labib.app.panel.memory', routines: 'labib.app.panel.routines', files: 'labib.app.panel.files',
};
const topOf = (t: RightTab): TopTab => (t === 'threads' || t === 'computer' || t === 'browser' /* LABIB: in the interface's language */ ? t : 'advanced');
/** the Advanced tab picked last in this run, so Advanced reopens where it was left */
let lastAdvanced: RightTab = 'bot';
/** dev: `?screen=<state>` shows the Computer tab in the browser mock (no remote computer there) */
const MOCK_SCREEN = import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('screen');

/** the chat beside the panel keeps at least this much room (a readable column) */
const CHAT_MIN = 440;
const PANEL_MIN = 280;
const PANEL_MAX = 720;

/** How wide the panel can be in a window this wide: what was dragged, less what the chat needs (never under PANEL_MIN). */
function panelWidth(wanted: number, windowWidth: number, sidebarWidth: number): number {
  const room = Math.max(PANEL_MIN, windowWidth - sidebarWidth - CHAT_MIN);
  return Math.min(wanted, room, PANEL_MAX);
}

function useWindowWidth(): number {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return w;
}

function Body({ tab, remote }: { tab: RightTab; remote: boolean }) {
  switch (tab) {
    case 'threads': return <ThreadsPanel />;
    case 'bot': return <BotPanel />;
    case 'skills': return <SkillsPanel />;
    case 'memory': return <MemoryPanel />;
    case 'routines': return <RoutinesPanel />;
    case 'files': return <FilesPanel />;
    case 'computer': return remote ? <ComputerPanel /> : <ComputerPromo />;
    // LABIB: the owner's call (2026-11-30): the panel's close button away from the window's own
    case 'browser': return <BrowserTab />; // LABIB: in the interface's language
  }
}

/**
 * The bot's panel beside its chat, opened and closed by the bot's name in the chat header, and the one place a bot is
 * set up (there is no editor dialog). No bar: ✕ in a clear strip (the window drags by it; LABIB: on the side away from
 * the window's own buttons, and Escape while the focus is in the panel), then the bot's avatar, name
 * and job, each changed where it stands (features/bots/BotHero.tsx), with the tabs in words under them (Threads, the
 * first and the one the header opens; Computer on a remote computer; Advanced, with its own row under it: Details,
 * everything it runs on and its instructions; Skills, Memory, Routines, Files), then the tab, which carries no heading of its own. LABIB: a team's room shows the team's own
 * panel in the same frame (features/groups/TeamPanel: its picture, name and members, Threads, Members, Computer).
 */
export function RightPanel() {
  const wantOpen = useStore((s) => s.rightOpen);
  const remote = useCloudLink((s) => s.computer === 'cloud') || MOCK_SCREEN;
  const chosen = useStore((s) => s.rightTab);
  const inGroup = useStore((s) => s.selectedGroupId !== null);
  const bot = useStore(selectSelectedBot);
  const working = useStore((s) => { const t = selectSelectedThread(s); return !!t && t.botId === s.selectedBotId && t.status === 'running'; });
  const screen = useCloudScreen() || MOCK_SCREEN; // LABIB: a company's screen is its admins'
  const tab: RightTab = remote && (chosen === 'browser' || (chosen === 'computer' && !screen)) ? 'threads' : chosen; // LABIB: no Browser tab on a remote computer
  const top = topOf(tab);
  const browserLabel = useBrowserTabLabel(); // LABIB: in the interface's language
  const t = useT(); // LABIB: the tabs' words
  const said = <T extends string>(items: TabItem<T>[]): TabItem<T>[] => items.map((x) => (TAB_WORD[x.id] ? { ...x, label: t(TAB_WORD[x.id]!) } : x)); // LABIB: in the interface's language
  const tops = said(remote ? [THREADS_TAB, ...(screen ? [COMPUTER_TAB] : []), ADVANCED_TAB] : [THREADS_TAB, COMPUTER_TAB, { ...BROWSER_TAB, label: browserLabel }, ADVANCED_TAB]); // LABIB: Browser on this computer
  if (top === 'advanced') lastAdvanced = tab;
  // LABIB: a team's room has its own panel (features/groups/TeamPanel, item 3), opened by its name as a bot's is
  const open = wantOpen;
  const wanted = useStore((s) => s.rightWidth);
  const chatsOpen = useChatsPanelOpen(); // LABIB: the chats panel beside the rail closes from the rail (finding #73)
  const sidebar = useStore((s) => (chatsOpen ? s.sidebarWidth : 0)) + RAIL_WIDTH; // LABIB: the sidebar's icon rail sits beside the list (@labib/ui/rail), the rail alone while the chats panel is closed
  // a narrow window: the panel gives way so the chat stays usable (the dragged width comes back as the window grows)
  const windowWidth = useWindowWidth();
  const width = panelWidth(wanted, windowWidth, sidebar);
  const maxWidth = panelWidth(PANEL_MAX, windowWidth, sidebar);
  // LABIB: the owner's call (2026-11-30): the panel's close button away from the window's own
  const panel = useRef<HTMLElement>(null);
  useCloseOnEscape(() => setState({ rightOpen: false }), { when: open, within: panel, focusOnly: true });

  // opens and closes at once, like T3 Code's panels
  if (!open) return null;
  return (
    <aside ref={panel} style={{ width }} className="app-panel relative flex h-full shrink-0 flex-col ps-1.5">
      <div className="content-card flex h-full flex-col overflow-hidden" style={{ width: width - 6 }}>
        {/* LABIB: the one ✕, on the side away from the window's own buttons (@labib/ui CloseButton) */}
        {/* LABIB: a small title, "Agent" («الوكيل») or "Team" («الفريق»), filling the row so it always sits beside ✕ (wave 3 #2) */}
        <div className="drag flex h-16 shrink-0 items-center gap-2 pe-[calc(10px+var(--wco-end))] ps-4">
          <h2 className="min-w-0 flex-1 truncate text-copy font-medium text-fg-2">{t(inGroup ? 'labib.chatLook.panel.team' : 'labib.chatLook.panel.agent')}</h2>
          <CloseButton place="away" onClose={() => setState({ rightOpen: false })} />
        </div>
        {bot && !inGroup ? (
          <div className="-mt-3 flex shrink-0 flex-col items-center px-4 pb-4">
            <BotHero bot={bot} working={working} />
            {/* 12px into the side padding each way, and never wider than that: a row too wide for a narrow panel (English
                at the 1040-px window) scrolls inside its bar instead of spilling past both edges */}
            <div className="-mx-3 mt-3 max-w-[calc(100%+24px)]"><PanelTabs label={t('labib.app.panel.tabs')} items={tops} value={top} onChange={(t) => ui.openRight(t === 'advanced' ? lastAdvanced : t)} /></div>
            {top === 'advanced' ? (
              // 8px into the side padding each way: the five fit on one line at the panel's own width (they scroll in a narrower one)
              <div className="-mx-2 mt-1.5 max-w-[calc(100%+16px)]"><PanelTabs small label={t('labib.app.panel.advancedTabs')} items={said(ADVANCED) /* LABIB: in the interface's language */} value={tab} onChange={(t) => ui.openRight(t)} /></div>
            ) : null}
          </div>
        ) : null}
        {inGroup ? <TeamPanel remote={remote && screen} /> /* LABIB: a team's own panel (item 3) */ : <div className="min-h-0 flex-1"><Body tab={tab} remote={remote} /></div>}
      </div>
      {/* LABIB: its label in the interface's language */}
      <ResizeHandle side="start" label={t('labib.app.panel.resize')} width={width} min={Math.min(320, maxWidth)} max={maxWidth} onWidth={(w) => setState({ rightWidth: w })} onReset={() => setState({ rightWidth: 380 })} />
    </aside>
  );
}
