// LABIB: the rail's chats icon in the window (@labib/ui/rail, finding #76): what "back to the chats" means in this app.
// It leaves My tasks, Settings, the Marketplace and Hire a team, opens the chats panel if it was hidden, and shows the
// conversation last open (a room, or the bot's thread it had), the first bot's when none was. It is active while the
// chat is what the window shows.
import { useEffect, useSyncExternalStore } from 'react';
import { ChatsRailButton, setChatsPanelOpen } from '@labib/ui/rail';
import { closeHire, getHireUi, subscribeHire } from '@labib/ui/hire';
import { closeTasks } from '@labib/ui/tasks';
import { JadawelIcon } from '@labib/ui/jadawel';
import { Icon, Tooltip } from '../../components/ui';
import { useT } from '../../lib/i18n';
import { SettingsChart, SettingsGear } from '../settings/settingsIcons';
import { AppWindow, CalendarClock, FolderOpen, LayoutDashboard, Waypoints } from '../../components/ui/icons';
import { getState, setState, ui, useStore } from '../../lib/store';
import { closeApp, useMadeApps } from '../apps/madeApps';
import { useTasksOpen } from '../tasks/TasksHost';
import '../settings/settingsPlace'; // Settings opened from here returns to where the person was (wave 3, #4)

/** back to the chats, from wherever the window is */
export function goToChats(): void {
  closeTasks();
  ui.closePage();
  if (getHireUi().page) closeHire();
  setChatsPanelOpen(true);
  const s = getState();
  // a room stays the room; a bot shows the thread it had open (selectBot keeps it); Settings and the Marketplace close
  if (s.selectedGroupId) ui.selectGroup(s.selectedGroupId);
  else ui.selectBot(s.selectedBotId ?? s.bots[0]?.id ?? null);
}

const hireOpen = (): boolean => getHireUi().page !== null;

/** whether the chat is what the window shows (no page over it or in its place) */
export function useChatsShowing(): boolean {
  const tasks = useTasksOpen();
  const hire = useSyncExternalStore(subscribeHire, hireOpen, hireOpen);
  const away = useStore((s) => s.settingsSection !== null || s.appsOpen || s.sideView !== null);
  return !tasks && !hire && !away;
}

export function ChatsRailSlot({ className }: { className?: string }) {
  const active = useChatsShowing();
  return <ChatsRailButton kit={{ Tooltip }} active={active} onOpen={goToChats} {...(className ? { className } : {})} />;
}

// LABIB: Usage on the rail's foot, under the Marketplace (the owner, item 49): Settings › Usage in one press, no meter of
// its own. Its name is Settings' own page name (`settings.page.usage`: Usage, «الاستخدام»), in its tooltip and label.
/**
 * Settings › Usage, from wherever the window is: My tasks, Routines and Hire a team give way to Settings (and come back
 * with its back control: features/settings/settingsPlace.ts)
 */
export function openUsage(): void {
  ui.openSettings('usage');
}

/** whether Settings › Usage is what the window shows (the icon is pressed then) */
export const usageShowing = (s: { settingsSection: string | null }): boolean => s.settingsSection === 'usage';

export function UsageRailSlot({ className }: { className?: string }) {
  const t = useT();
  const open = useStore(usageShowing);
  const label = t('settings.page.usage');
  return (
    <Tooltip label={label} side="end">
      <button type="button" aria-label={label} aria-pressed={open} onClick={openUsage} {...(open ? { 'data-open': '' } : {})} className={className}>
        <Icon icon={SettingsChart} size={16} />
      </button>
    </Tooltip>
  );
}

/** whether Settings is what the window shows (on any page but Usage, whose own icon is pressed then) */
export const settingsShowing = (s: { settingsSection: string | null }): boolean => s.settingsSection !== null && s.settingsSection !== 'usage';

// LABIB: Settings' own entry at the rail's foot, between Usage and the account (wave 3, #5, the owner's reference): it
// opens Settings, and while Settings shows it goes back to where the person was.
export function DashboardRailSlot({ className }: { className?: string }) {
  const t = useT();
  const open = useStore((s) => s.sideView === 'dashboard');
  const label = t('dashboard.title');
  return (
    <Tooltip label={label} side="end">
      <button
        type="button"
        aria-label={label}
        aria-pressed={open}
        onClick={() => { closeTasks(); if (getHireUi().page) closeHire(); ui.togglePage('dashboard'); }}
        {...(open ? { 'data-open': '' } : {})}
        className={className}
      >
        <Icon icon={LayoutDashboard} size={17} />
      </button>
    </Tooltip>
  );
}

export function LibraryRailSlot({ className }: { className?: string }) {
  const t = useT();
  const open = useStore((s) => s.sideView === 'library');
  const label = t('library.title');
  return (
    <Tooltip label={label} side="end">
      <button
        type="button"
        aria-label={label}
        aria-pressed={open}
        onClick={() => { closeTasks(); if (getHireUi().page) closeHire(); ui.togglePage('library'); }}
        {...(open ? { 'data-open': '' } : {})}
        className={className}
      >
        <Icon icon={FolderOpen} size={17} />
      </button>
    </Tooltip>
  );
}

export function PlanningRailSlot({ className }: { className?: string }) {
  const t = useT();
  const open = useStore((s) => s.sideView === 'planning');
  const label = t('planning.title');
  return (
    <Tooltip label={label} side="end">
      <button
        type="button"
        aria-label={label}
        aria-pressed={open}
        onClick={() => { closeTasks(); if (getHireUi().page) closeHire(); ui.togglePage('planning'); }}
        {...(open ? { 'data-open': '' } : {})}
        className={className}
      >
        <Icon icon={CalendarClock} size={17} />
      </button>
    </Tooltip>
  );
}

export function WorkflowsRailSlot({ className }: { className?: string }) {
  const t = useT();
  const open = useStore((s) => s.sideView === 'workflows');
  const label = t('workflows.title');
  return (
    <Tooltip label={label} side="end">
      <button
        type="button"
        aria-label={label}
        aria-pressed={open}
        onClick={() => { closeTasks(); if (getHireUi().page) closeHire(); ui.togglePage('workflows'); }}
        {...(open ? { 'data-open': '' } : {})}
        className={className}
      >
        <Icon icon={Waypoints} size={17} />
      </button>
    </Tooltip>
  );
}

// LABIB: Pages (owner feedback, 2026-12-19 #4): every page the agents built, to open again and share (features/pages)
export function PagesRailSlot({ className }: { className?: string }) {
  const t = useT();
  const open = useStore((s) => s.sideView === 'pages');
  const label = t('labib.rail.pages');
  return (
    <Tooltip label={label} side="end">
      <button
        type="button"
        aria-label={label}
        aria-pressed={open}
        onClick={() => { closeTasks(); if (getHireUi().page) closeHire(); ui.togglePage('pages'); }}
        {...(open ? { 'data-open': '' } : {})}
        className={className}
      >
        <Icon icon={AppWindow} size={17} />
      </button>
    </Tooltip>
  );
}

// LABIB: Jadawel (the owner, 2026-12-31): how Labib and Jadawel make apps together, and connecting them in one press
// (features/apps/JadawelPage.tsx); its own mark, in the rail's colour
export function JadawelRailSlot({ className }: { className?: string }) {
  const t = useT();
  const open = useStore((s) => s.sideView === 'jadawel');
  const label = t('labib.jadawel.name');
  return (
    <Tooltip label={label} side="end">
      <button
        type="button"
        aria-label={label}
        aria-pressed={open}
        onClick={() => { closeTasks(); if (getHireUi().page) closeHire(); if (open && useMadeApps.getState().open) closeApp(); else ui.togglePage('jadawel'); }}
        {...(open ? { 'data-open': '' } : {})}
        className={className}
      >
        <JadawelIcon />
      </button>
    </Tooltip>
  );
}

export function SettingsRailSlot({ className }: { className?: string }) {
  const t = useT();
  const open = useStore(settingsShowing);
  const tasks = useTasksOpen();
  // My tasks opened from its icon while Settings shows takes the main area: Settings gives way, and going back no
  // longer applies (Routines clears Settings itself: openRoutines)
  useEffect(() => { if (tasks && getState().settingsSection !== null) setState({ settingsSection: null, settingsTarget: null }); }, [tasks]);
  const label = t('labib.rail.settings');
  return (
    <Tooltip label={label} side="end">
      {/* pressed: back to where the person was; else Settings (from Usage's page too, keeping where to go back to) */}
      <button type="button" aria-label={label} aria-pressed={open} onClick={() => (open ? ui.closeSettings() : ui.openSettings())} {...(open ? { 'data-open': '' } : {})} className={className}>
        <Icon icon={SettingsGear} size={17} />
      </button>
    </Tooltip>
  );
}
