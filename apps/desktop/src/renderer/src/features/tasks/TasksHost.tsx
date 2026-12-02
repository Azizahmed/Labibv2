// LABIB: My tasks in the window (@labib/ui/tasks): the icon with its badge in the sidebar's rail, and the page in the main
// area where the chat usually is, drawn with the app's own tooltip and reaching the app through this bridge. The calls
// go to the computer on screen (`rpc`): on a team's cloud computer that is the team's list. The list is read again on
// `tasks.changed` (lib/events.ts), on every connection and on a switch of computer.
import { useEffect, type ComponentProps } from 'react';
import { TasksPage, TasksRailButton, closeTasks, reloadTasks, tickToday, todayKey, useTasksUi, type TasksBridge, type TasksKit } from '@labib/ui/tasks';
import { shownWorkspace, useWorkspacesUi, workspaceName } from '@labib/ui/workspaces';
import { Menu, Popover, Tooltip } from '../../components/ui';
import { rpc } from '../../lib/gateway';
import { confirm, openThread } from '../../lib/actions';
import { pushToast, ui, useStore } from '../../lib/store';
import { useCloudLink } from '../cloud/cloudClient';

export const tasksBridge: TasksBridge = {
  call: (method, params) => rpc(method, params),
  useBots: () => useStore((s) => s.bots),
  useTeamName: () => {
    const items = useWorkspacesUi((s) => s.items);
    const cloud = useCloudLink((s) => s.computer === 'cloud');
    const team = useCloudLink((s) => s.team);
    const shown = shownWorkspace(items, team ? { cloud, team } : { cloud });
    return shown ? workspaceName(shown) : undefined;
  },
  openChat: (threadId) => { closeTasks(); void openThread(threadId); },
  toast: (title, level = 'info') => pushToast({ title, level }),
  confirm,
  openApps: () => { closeTasks(); ui.openApps(); },
};

// the app's own tooltip, popover and menu: My tasks' pickers look like every other picker in the app
const KIT: TasksKit = {
  Tooltip: Tooltip as unknown as TasksKit['Tooltip'],
  Popover: Popover as unknown as TasksKit['Popover'],
  Menu: Menu as unknown as TasksKit['Menu'],
};

// navigating anywhere else (a bot, a chat, a room, settings) leaves the page, as it leaves settings
let wrapped = false;
function leaveOnNavigation(): void {
  if (wrapped) return;
  wrapped = true;
  for (const k of ['selectBot', 'selectGroup', 'openThread', 'openSettings'] as const) {
    const was = ui[k] as (...a: unknown[]) => void;
    (ui as Record<string, unknown>)[k] = (...a: unknown[]) => { closeTasks(); return was(...a); };
  }
}

/** the rail's icon: it also keeps the list (and so the badge) current while the window is open */
export function TasksRailSlot({ className }: { className?: string }) {
  const conn = useStore((s) => s.conn);
  const computer = useCloudLink((s) => s.computer);
  const team = useCloudLink((s) => s.team);
  useEffect(() => { leaveOnNavigation(); }, []);
  useEffect(() => { if (conn === 'connected') void reloadTasks(tasksBridge); }, [conn, computer, team]);
  // the badge follows midnight
  useEffect(() => {
    const id = setInterval(() => tickToday(todayKey()), 60_000);
    return () => clearInterval(id);
  }, []);
  return <TasksRailButton kit={KIT} {...(className ? { className } : {})} />;
}

/** whether the page is in the main area */
export const useTasksOpen = (): boolean => useTasksUi((s) => s.open);

/** the page, in the main area */
export function TasksMain(props: Partial<ComponentProps<typeof TasksPage>>) {
  return (
    <div className="flex min-h-0 flex-1">
      <TasksPage bridge={tasksBridge} kit={KIT} {...props} />
    </div>
  );
}
