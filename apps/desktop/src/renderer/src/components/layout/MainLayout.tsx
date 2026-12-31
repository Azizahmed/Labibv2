import { Activity, useEffect, useState } from 'react';
import { lazyComponent } from '../../lib/lazyComponent';
import { PREFETCH_DELAY_MS, loadConversation, prefetchChats, startThread } from '../../lib/actions';
import { isDialogOpen } from '../ui';
import { useHotkey } from '../../lib/hooks';
import { getState, ui, useStore, type SideView } from '../../lib/store';
import { ThreadView } from '../../features/chat/ThreadView';
import { GroupView } from '../../features/groups/GroupView';
import { TeachBanner } from '../../features/skills/TeachBanner';
// LABIB: no Crisp support chat widget (support is email to Labib's own address)
import { useWhatsNewAutoOpen } from '../../features/whatsNew/WhatsNew';
import { useAgentUpdateNotices } from '../../features/providers/agentUpdates';
import { ReconnectBanner } from './Connection';
import { preloadDialogs } from './ModalHost';
import { RightPanel } from './RightPanel';
import { Sidebar } from './Sidebar';
import { CloudPane } from '../../features/cloud/CloudPane';
import { DesktopView } from '../../features/cloud/DesktopView';
import { MoveBotDialog } from '../../features/bots/MoveBotDialog';
import { ShareAgentDialog } from '../../features/bots/ShareAgentDialog'; // LABIB: Share agent (its panel)
import { AddSharedAgentDialog } from '../../features/bots/AddSharedAgentDialog'; // LABIB: Add a shared agent
import { useCloudLink, watchCloudCopies, watchCloudVisibility } from '../../features/cloud/cloudClient';
import { CloudSyncStrip } from '../../features/cloud/CloudSyncStrip';
import { HomeStrip } from '../../features/cloud/HomeStrip'; // LABIB: where Labib is (docs/HOME-DESIGN.md)
import { markOnce } from '../../lib/perfMarks';
import { appearanceNow } from '../../lib/appearance';
import { loadMath } from '../../features/chat/Markdown';
import { TasksMain, useTasksOpen } from '../../features/tasks/TasksHost'; // LABIB: My tasks' page in the main area
import { LiveMeetingSlot } from '../../features/meetings/LiveMeetingSlot'; // LABIB: slim live meeting bar
import '../../features/settings/settingsPlace'; // LABIB: Settings returns to where the person was (wave 3, #4)
import { useWindowGlass } from '../../lib/windowGlass';

function useShortcuts(): void {
  const cmd = (e: KeyboardEvent) => e.metaKey || e.ctrlKey;
  useHotkey((e) => cmd(e) && e.key.toLowerCase() === 'k', () => {
    const m = getState().modal;
    if (m?.kind === 'quick') ui.closeModal(); else if (!isDialogOpen()) ui.openModal({ kind: 'quick' });
  });
  useHotkey((e) => cmd(e) && e.key === ',', () => ui.openSettings());
  // ⌘N: a new thread with the selected bot (settings steps aside so you see it)
  useHotkey((e) => cmd(e) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n', () => {
    const s = getState();
    if (isDialogOpen() || !s.selectedBotId) return;
    if (s.settingsSection !== null) ui.closeSettings();
    void startThread(s.selectedBotId);
  });
  // ⌘1…⌘9 jump to the n-th bot
  useHotkey((e) => cmd(e) && !e.shiftKey && /^[1-9]$/.test(e.key), (e) => {
    const bot = getState().bots[Number(e.key) - 1];
    if (bot && !isDialogOpen()) ui.selectBot(bot.id);
  });
}

/** Mark the thread on screen read while the window has focus (Akeru: a visit only counts when you can see it). */
function useReadTracking(): void {
  const threadId = useStore((s) => s.selectedThreadId);
  const isUnread = useStore((s) => !!s.selectedThreadId && !!s.unread[s.selectedThreadId]);
  // the settings page covers the chat
  const hidden = useStore((s) => s.settingsSection !== null || s.selectedGroupId !== null);
  useEffect(() => {
    if (!threadId || hidden) return;
    const mark = () => { if (document.hasFocus() && document.visibilityState === 'visible') ui.markRead(threadId); };
    mark();
    window.addEventListener('focus', mark);
    document.addEventListener('visibilitychange', mark);
    return () => { window.removeEventListener('focus', mark); document.removeEventListener('visibilitychange', mark); };
  }, [threadId, isUnread, hidden]);
}

// Settings (its pages, Billing's plan cards, Team…) isn't needed to show the chat: its code loads in a quiet moment
// after launch, or at once when it is opened first. LABIB: a page in the main area now (wave 3, #4), in the chat's place
const SettingsPage = lazyComponent(() => import('../../features/settings/SettingsView').then((m) => m.SettingsPage));
const AppsPage = lazyComponent(() => import('../../features/apps/AppsView').then((m) => m.AppsPage));
const DashboardPage = lazyComponent(() => import('../../features/dashboard/DashboardView').then((m) => m.DashboardView));
const LibraryPage = lazyComponent(() => import('../../features/library/LibraryView').then((m) => m.LibraryView));
const PlanningPage = lazyComponent(() => import('../../features/planning/PlanningView').then((m) => m.PlanningView));
const WorkflowsPage = lazyComponent(() => import('../../features/workflows/WorkflowsView').then((m) => m.WorkflowsView));
const PagesPage = lazyComponent(() => import('../../features/pages/PagesView').then((m) => m.PagesView)); // LABIB: Pages (2026-12-19 #4)
const JadawelPage = lazyComponent(() => import('../../features/apps/JadawelPage').then((m) => m.JadawelPage)); // LABIB: Jadawel (2026-12-31)

function usePreloadSettings(): void {
  useEffect(() => {
    const id = requestIdleCallback(() => { void SettingsPage.preload(); void AppsPage.preload(); }, { timeout: 5000 });
    return () => cancelIdleCallback(id);
  }, []);
  useEffect(() => preloadPages(), []);
}

/**
 * The rail's pages, loaded one by one in quiet moments after launch: a lazy page draws nothing until its code is in,
 * so opening Workflows or the Library the first time showed a blank page for a beat. Each waits for the next idle
 * moment so launch and typing never pay for them.
 */
const PAGES = [WorkflowsPage, LibraryPage, DashboardPage, PlanningPage, PagesPage, JadawelPage];
function preloadPages(): () => void {
  let id = 0;
  let i = 0;
  const next = (): void => {
    const page = PAGES[i++];
    if (!page) return;
    void page.preload().finally(() => { id = requestIdleCallback(next, { timeout: 3000 }); });
  };
  id = requestIdleCallback(next, { timeout: 3000 });
  return () => cancelIdleCallback(id);
}

export function MainLayout() {
  const selectedThreadId = useStore((s) => s.selectedThreadId);
  const groupOpen = useStore((s) => s.selectedGroupId !== null);
  const tasksOpen = useTasksOpen(); // LABIB: My tasks (@labib/ui/tasks) takes the chat's place while it is open
  const settingsOpen = useStore((s) => s.settingsSection !== null); // LABIB: and Settings (wave 3, #4)
  const appsOpen = useStore((s) => s.appsOpen); // LABIB: Marketplace as a full page in the main area
  const sideView = useStore((s) => s.sideView);
  usePreloadSettings();
  useShortcuts();
  useWindowGlass();
  useReadTracking();
  useWhatsNewAutoOpen();
  useAgentUpdateNotices();
  useEffect(() => markOnce('appubot:main-painted', true), []);
  // what launch left out (KaTeX and the dialogs: chunks of their own) in a quiet moment, so a reply with
  // maths or a dialog opened later draws in its first frame
  useEffect(() => {
    const id = requestIdleCallback(() => { if (appearanceNow().math) void loadMath(); preloadDialogs(); }, { timeout: 8000 });
    return () => cancelIdleCallback(id);
  }, []);
  // the cloud computer's connection follows what the user looks at (plan §5.8): open while on screen, closed when not
  useEffect(() => watchCloudVisibility(), []);
  // its saved copy kept as it changes (shown at once on the next switch there)
  useEffect(() => watchCloudCopies(), []);
  // with no saved copy to show, the cloud's pane says it is waking; with one, the chat shows it (CloudSyncStrip)
  const cloudWaiting = useCloudLink((s) => s.computer === 'cloud' && !s.ready && !s.cached);

  // lazy-load the thread on screen whenever it changes (also after reconnects)
  const conn = useStore((s) => s.conn);
  const stale = useStore((s) => !!s.selectedThreadId && !s.convo[s.selectedThreadId]?.loaded);
  useEffect(() => {
    if (selectedThreadId && conn === 'connected') void loadConversation(selectedThreadId);
  }, [selectedThreadId, conn, stale]);
  // the chats opening a bot would show, fetched ahead once connected (and on each computer's hello), so they open at once
  const hydrated = useStore((s) => s.hydrated);
  const computer = useCloudLink((s) => s.computer);
  useEffect(() => {
    if (conn !== 'connected' || !hydrated) return;
    const t = setTimeout(() => void prefetchChats(), PREFETCH_DELAY_MS);
    return () => clearTimeout(t);
  }, [conn, hydrated, computer]);

  // A page once opened stays mounted while another is on screen, hidden (`Activity`: out of the layout, its effects
  // stopped, its updates left for idle time), so going back shows it as it was in a frame instead of building it again:
  // a long chat, the workflow board, the Library. Another computer starts the hidden ones afresh, as they were when
  // every visit built them. LABIB: Labib's full pages (Settings, Marketplace, My tasks) are drawn as before.
  const [kept, setKept] = useState<{ computer: string; pages: readonly SideView[] }>({ computer, pages: [] });
  const pages = kept.computer === computer ? kept.pages : kept.pages.filter((v) => v === sideView);
  if (kept.computer !== computer || (sideView !== null && !pages.includes(sideView))) setKept({ computer, pages: sideView !== null && !pages.includes(sideView) ? [...pages, sideView] : pages });
  const fullPage = settingsOpen || appsOpen || cloudWaiting;
  const shown = (on: boolean): 'visible' | 'hidden' => (on && !fullPage ? 'visible' : 'hidden');

  return (
    <div className="app-shell flex h-full" data-lead={sideView !== null ? 'rail' : undefined}>
      <Sidebar />
      <main className="app-main flex min-w-0 flex-1 py-[3px] pe-[3px]">
        <section className="content-card flex min-w-0 flex-1 flex-col overflow-hidden">
          <ReconnectBanner />
          <CloudSyncStrip />
          <HomeStrip /> {/* LABIB */}
          <LiveMeetingSlot /> {/* LABIB: persistent live meeting bar */}
          <TeachBanner />
          {settingsOpen ? (
            <SettingsPage /> /* LABIB: Settings, a page in the main area (wave 3, #4), there while a cloud computer wakes too */
          ) : appsOpen ? (
            <AppsPage onClose={ui.closeApps} /> /* LABIB: Marketplace as a full page in the main area */
          ) : cloudWaiting ? (
            <CloudPane />
          ) : null}
          {pages.map((page) => (
            <Activity key={page} mode={shown(sideView === page)}>
              <div className="flex min-h-0 flex-1">
                {page === 'dashboard' ? <DashboardPage /> : page === 'library' ? <LibraryPage /> : page === 'planning' ? <PlanningPage /> : page === 'pages' ? <PagesPage /> : page === 'jadawel' ? <JadawelPage /> : <WorkflowsPage />}
              </div>
            </Activity>
          ))}
          {tasksOpen && sideView === null && !fullPage ? <TasksMain /> /* LABIB: My tasks' page, where the chat usually is */ : null}
          <Activity mode={shown(sideView === null && !tasksOpen)}>
            <div className="flex min-h-0 flex-1">
              {groupOpen ? <GroupView /> : <ThreadView />}
            </div>
          </Activity>
        </section>
        {settingsOpen || appsOpen || sideView !== null ? null : <RightPanel /> /* LABIB: Settings, Marketplace, and full pages fill the main area */}
      </main>
      <DesktopView />
      <MoveBotDialog />
      {/* LABIB: sharing an agent by link or file, and adding one */}
      <ShareAgentDialog />
      <AddSharedAgentDialog />
      {/* LABIB: no Crisp support chat widget here */}
    </div>
  );
}
