// LABIB: the rail's chats icon in the window (@labib/ui/rail, finding #76): what "back to the chats" means in this app.
// It leaves My tasks, Settings, the Marketplace and Hire a team, opens the chats panel if it was hidden, and shows the
// conversation last open (a room, or the bot's thread it had), the first bot's when none was. It is active while the
// chat is what the window shows.
import { useSyncExternalStore } from 'react';
import { ChatsRailButton, setChatsPanelOpen } from '@labib/ui/rail';
import { closeHire, getHireUi, subscribeHire } from '@labib/ui/hire';
import { closeTasks } from '@labib/ui/tasks';
import { Icon, Tooltip } from '../../components/ui';
import { useT } from '../../lib/i18n';
import { SettingsChart } from '../settings/settingsIcons';
import { getState, ui, useStore } from '../../lib/store';
import { useTasksOpen } from '../tasks/TasksHost';

/** back to the chats, from wherever the window is */
export function goToChats(): void {
  closeTasks();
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
  const away = useStore((s) => s.settingsSection !== null || s.appsOpen);
  return !tasks && !hire && !away;
}

export function ChatsRailSlot({ className }: { className?: string }) {
  const active = useChatsShowing();
  return <ChatsRailButton kit={{ Tooltip }} active={active} onOpen={goToChats} {...(className ? { className } : {})} />;
}

// LABIB: Usage on the rail's foot, under the Marketplace (the owner, item 49): Settings › Usage in one press, no meter of
// its own. Its name is Settings' own page name (`settings.page.usage`: Usage, «الاستخدام»), in its tooltip and label.
/** Settings › Usage, from wherever the window is: My tasks and Hire a team close, as the chats icon closes them */
export function openUsage(): void {
  closeTasks();
  if (getHireUi().page) closeHire();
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
