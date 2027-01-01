// LABIB: My tasks in the window (@labib/ui/tasks): the icon with its badge in the sidebar's rail, and the page in the main
// area where the chat usually is, drawn with the app's own tooltip and reaching the app through this bridge. The calls
// go to the computer on screen (`rpc`): on a team's cloud computer that is the team's list. The list is read again on
// `tasks.changed` (lib/events.ts), on every connection and on a switch of computer.
// What the window last saw of a computer's list shows at once when that computer comes on screen, while it is asked again
// (a sleeping cloud computer takes a while to wake): a cloud computer's goes in its sealed saved copy (`remembered`,
// features/cloud/cloudCacheData.ts), this Mac's stays in memory for the run (its core answers in milliseconds, and this
// window's localStorage keeps no one's tasks).
// Notes (@labib/ui/notes, the owner's gonote) is the page's third tab: the same computer keeps the notes, and nothing
// of them is read (nor its editor loaded) until the tab first opens. A note's checklist line goes to Tasks with Send to
// Tasks (`tasks.add`, as the list adds one); the task's Open its note comes back to the Notes tab on that note.
import { useEffect, useRef, type ComponentProps } from 'react';
import { t } from '@appubot/chat-core';
import { notesChanged, notesComputerChanged, showNote, type NotesBridge } from '@labib/ui/notes/host';
import { meetingsComputerChanged, reloadMeetings } from '@labib/ui/meetings'; // LABIB: Meetings tab
import { TasksPage, TasksRailButton, closeTasks, reloadTasks, setTasksUi, showComputerTasks, tickToday, todayKey, useTasksUi, type TasksBridge, type TasksKit } from '@labib/ui/tasks';
import { shownWorkspace, useWorkspacesUi, workspaceName } from '@labib/ui/workspaces';
import { Menu, Popover, Tooltip } from '../../components/ui';
import { fileUrl, linkTarget, rpc, upload } from '../../lib/gateway';
import { confirm, openBot, openThread } from '../../lib/actions';
import { dismissToast, getState, pushToast, setState, ui, useStore } from '../../lib/store';
import { keepTasks, keptTasks, tasksWhere } from './keptTasks';
import { isLocalId } from '../../lib/outbox';
import { native } from '../../lib/native';
import { openFileById } from '../../lib/openFile';
import { drafts } from '../chat/attachments';
import { useTeamPeople } from '../bots/teamAgents';
import { useCloudLink } from '../cloud/cloudClient';
import { meetingsBridge } from '../meetings/controller'; // LABIB: Meetings bridge

export const tasksBridge: TasksBridge = {
  call: (method, params) => rpc(method, params),
  where: tasksWhere,
  kept: keptTasks,
  keep: keepTasks,
  useBots: () => useStore((s) => s.bots),
  useTeamName: () => {
    const items = useWorkspacesUi((s) => s.items);
    const cloud = useCloudLink((s) => s.computer === 'cloud');
    const team = useCloudLink((s) => s.team);
    const shown = shownWorkspace(items, team ? { cloud, team } : { cloud });
    return shown ? workspaceName(shown) : undefined;
  },
  useTeam: useTeamPeople,
  openChat: (threadId) => { closeTasks(); void openThread(threadId); },
  toast: (title, level = 'info') => pushToast({ title, level }),
  confirm,
  openApps: () => { closeTasks(); ui.openApps(); },
  // a task sent from a note: the Notes tab on that note (the note's own rules decide whether this person may read it)
  openNote: (noteId) => {
    setTasksUi({ view: 'notes' });
    void showNote(notesBridge, noteId).then((ok) => { if (!ok) pushToast({ title: t('labib.notes.noteGone'), level: 'info' }); });
  },
};

export const notesBridge: NotesBridge = {
  call: (method, params) => rpc(method, params),
  useBots: () => useStore((s) => s.bots),
  // Send to Tasks on a line already sent carries Open the task
  toast: (title, level = 'info', action) => {
    if (!action) { pushToast({ title, level }); return; }
    const id = `notes-${Date.now().toString(36)}`;
    pushToast({ id, title, level, actions: [{ label: action.label, onClick: () => { dismissToast(id); action.onClick(); } }] });
  },
  confirm,
  upload: async (file) => { const f = await upload(file, file.name); return { url: f.url, name: f.name, mimeType: f.mimeType }; },
  fileUrl: (src) => fileUrl(src),
  // a web address in the browser; one of the computer's files in its own app, never as a (tokened) gateway URL
  openLink: (href) => {
    const to = linkTarget(href);
    if (to && 'url' in to) void native().openExternal(to.url);
    else if (to) openFileById(to.fileId, href);
  },
  // Ask AI: the bot's chat, with the note's words waiting in its composer for the person's own question
  askBot: (botId, text) => {
    closeTasks();
    openBot(botId);
    const tid = getState().selectedThreadId;
    drafts.set(tid && !isLocalId(tid) ? `thread:${tid}` : `bot:${botId}`, text);
  },
  // Send to Tasks: the same call the list's Add task makes; `tasks.changed` brings the list up to date
  addTask: (input) => rpc('tasks.add', input),
};

// the app's own tooltip, popover and menu: My tasks' pickers look like every other picker in the app
const KIT: TasksKit = {
  Tooltip: Tooltip as unknown as TasksKit['Tooltip'],
  Popover: Popover as unknown as TasksKit['Popover'],
  Menu: Menu as unknown as TasksKit['Menu'],
};

// navigating anywhere else (a bot, a chat, a room) leaves the page, as it leaves settings; Settings closes it itself, after
// noting it was open so its back control returns here (features/settings/settingsPlace.ts, wave 3 #4)
let wrapped = false;
function leaveOnNavigation(): void {
  if (wrapped) return;
  wrapped = true;
  for (const k of ['selectBot', 'selectGroup', 'openThread'] as const) {
    const was = ui[k] as (...a: unknown[]) => void;
    (ui as Record<string, unknown>)[k] = (...a: unknown[]) => { closeTasks(); return was(...a); };
  }
}

/** the rail's icon: it also keeps the list (and so the badge) current while the window is open */
export function TasksRailSlot({ className }: { className?: string }) {
  const conn = useStore((s) => s.conn);
  const computer = useCloudLink((s) => s.computer);
  const team = useCloudLink((s) => s.team);
  const tasksOpen = useTasksUi((s) => s.open);
  useEffect(() => { leaveOnNavigation(); }, []);
  // Opening My tasks from the rail leaves any full-page rail view (Dashboard, Library, Planning, Workflows), Settings, or Marketplace
  useEffect(() => {
    if (!tasksOpen) return;
    const s = getState();
    if (s.sideView !== null || s.settingsSection !== null || s.appsOpen) {
      setState({ sideView: null, mainPage: null, settingsSection: null, settingsTarget: null, appsOpen: false });
    }
  }, [tasksOpen]);
  // another computer on screen (or the first look): its kept list at once, never the one before; then its own answer
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const now = tasksWhere();
    if (now !== shown.current) { shown.current = now; showComputerTasks(tasksBridge); }
    if (conn === 'connected') void reloadTasks(tasksBridge);
  }, [conn, computer, team]);
  // Notes & Meetings, once opened: a reconnect reads them again, another computer (or team) starts them afresh
  const where = useRef(`${computer}:${team ?? ''}`);
  useEffect(() => {
    const now = `${computer}:${team ?? ''}`;
    if (now !== where.current) { where.current = now; notesComputerChanged(); meetingsComputerChanged(); }
    else if (conn === 'connected') { notesChanged({}); void reloadMeetings(meetingsBridge); }
  }, [conn, computer, team]);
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
      <TasksPage bridge={tasksBridge} kit={KIT} notes={notesBridge} meetings={meetingsBridge} {...props} />
    </div>
  );
}
