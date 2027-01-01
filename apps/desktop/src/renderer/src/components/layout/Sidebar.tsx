import { useT, t as say } from '../../lib/i18n'; // LABIB: `say`, the words in the interface's language (labib.app.c.*)
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { botThreads, type Bot, type Group, type Thread } from '@appubot/protocol';
import { GROUP_TILE_MAX, GROUP_TILE_TURN_S, buildRoster, byPlace, folderOrder, groupTileLayout, inFolders, moveFolder, moveTo, placeOf, sameFolder, threadTitle } from '@appubot/chat-core';
import { usePlaceWords } from '../../features/chat/PlaceBar'; // LABIB: a message that waits for a free place on the cloud computer
import { botWaits } from '@appubot/chat-core'; // LABIB
import { Clock, PauseCircle, Play } from '../ui/icons'; // LABIB
import { roleLine, rosterRoleWords } from '@labib/ui/appWords'; // LABIB: a row's role line in place of its last message (wave 2 item 3)
// LABIB: Hire a team beside +, the bot wizard, and the icon rail with Settings in the account menu (Usage its own rail icon)
import { AppsAdd, ChevronDown, ChevronRight, CircleArrowUp, Folder, FolderMinus, FolderOpen, FolderPlus, LogOut, Mail, Pencil, Pin, Plus, Settings, Smartphone, SquarePen, Trash2, UserPlus, Users } from '../ui/icons';
import { BotAvatar, Button, Icon, Menu, Spinner, Tooltip, cn, contextMenu, type BotPresence, type MenuItem } from '../ui';
import { call, deleteBot, deleteThread, openBot, openBotDetails, openThread, renameThread, setPinned, startThread, updateBot } from '../../lib/actions';
import { rpc } from '../../lib/gateway';
import { native } from '../../lib/native';
import { IS_MAC, shortcut } from '../../lib/platform'; // LABIB: IS_MAC, the rail's top room under the traffic lights
import { useHeldFor } from '../../lib/connectionQuiet';
import { useOffscreenPause } from '../../lib/away';
import { SIDEBAR_WIDTH, getState, setState, ui, upsertThreads, useStore } from '../../lib/store';
import { openHire, type HireBridge } from '@labib/ui/hire'; // LABIB: Hire a team (labib/packages/ui; opened from the + menu and chats right-click menu)
import { pinnedTiles } from '@labib/ui/pinnedTiles'; // LABIB: the pinned row's order and centring
import { freePlanWords } from '@labib/ui/accountPages'; // LABIB: the account menu's "Free" in the interface's language
import { useWorkMood } from '../../lib/workMood';
import { WhatsNewCard } from '../../features/whatsNew/WhatsNew';
import { useTasksOpen } from '../../features/tasks/TasksHost'; // LABIB: My tasks fills the window, the chats panel closed
import { CloudPromoCard } from '../../features/cloud/CloudPromoCard';
import { UpdateRow } from '../../features/update/UpdateRow';
import { ComputerMenu } from '../../features/cloud/ComputerMenu';
import { forgetCloud, useCloudLink } from '../../features/cloud/cloudClient';
import { paywallStart, signOutOfCloud, useCloud } from '../../features/cloud/cloudAccount';
import { reportProblem } from '../../features/support/support'; // LABIB
import { startAgents, stopAllAgents } from '../../features/support/brake'; // LABIB: Stop all agents
import { standingOf, useTeamPeople } from '../../features/bots/teamAgents'; // LABIB: agents the team shares
import { BILLING_PLANS_TITLE, settingAnchorId, teamInviteTarget } from '../../features/settings/nav';
import { accountPlan } from './accountMenu';
import { PersonAvatar } from '../../features/cloud/CloudTeams';
import { ResizeHandle } from './ResizeHandle';
import { UsageRings } from './UsageRings';
import { slideOf, useRowDrag } from './rowDrag';
import { inFolder, moveToFolder, newFolder, orderFolders, readFoldedFolders, removeFolder, renameFolder, writeFoldedFolders, type FiledRow } from '../../features/folders/folders';
import { deleteGroup, updateGroup } from '../../features/groups/groups';
import { openCopyBot } from '../../features/bots/MoveBotDialog'; // LABIB: Copy to… (AppuBot's Move dialog in copy mode)
import { Copy } from '../ui/icons'; // LABIB: Copy to…'s icon
import { WorkspacePanelSlot } from '../../features/workspaces/WorkspacesHost'; // LABIB: the workspace switcher, at the chats panel's top (findings #72, #73)
import { LabibMark, LabibRail, RAIL_BUTTON, RAIL_WIDTH, useChatsPanelOpen } from '@labib/ui/rail'; // LABIB: the icon rail at the sidebar's start (panel toggle now lives in the conversation header bar)
import { SettingsUser } from '../../features/settings/settingsIcons'; // LABIB: the signed-out avatar
import { ChatsRailSlot, DashboardRailSlot, JadawelRailSlot, LibraryRailSlot, PagesRailSlot, PlanningRailSlot, SettingsRailSlot, UsageRailSlot, WorkflowsRailSlot } from '../../features/rail/RailHost'; // LABIB: the rail's chats icon, back to the chats from anywhere (finding #76); Usage under the Marketplace (item 49)
import { TasksRailSlot } from '../../features/tasks/TasksHost'; // LABIB: My tasks' icon with its badge, in the rail's top group
import { closeTasks } from '@labib/ui/tasks';
import { LabibAgentMark } from '../../features/bots/LabibAgentHost'; // LABIB: Labib's own agent's badge beside its name (item 49)
import { PlusMenu } from '../../features/rail/PlusMenu'; // LABIB: the + beside the workspace switcher: Search, New agent, Hire a team
import { startConnect } from '../../features/apps/appsData'; // LABIB: a hired ready agent's missing apps, connected the Apps way
import { hirePickers } from '../../features/bots/HirePickers'; // LABIB: New agent's model, permissions and folder, in the side panel's own pickers
import { browseFolder } from '../../features/bots/browseFolder'; // LABIB: a cloud computer's folders
import { openSharedAgentFile } from '../../features/bots/AddSharedAgentDialog'; // LABIB: an agent's file from New agent
import { listWords } from '@labib/ui/appWords'; // LABIB: names kept whole in Arabic

/**
 * The roster's type and fills, one set for bots and groups (2026-11-27). A row is 58px from
 * one to the next with no fill at rest; its two lines are as tall as its picture (18 + 1 + 17 = 36), so the name starts
 * level with the avatar's top; the second line sits a step back from the name, so the list reads by its names. The
 * hover and the chosen row's wash are rounded rectangles (two-line rows are never pills). No row says when it was last
 * active (the owner's call, 2026-11-11).
 */
const AVATAR = 36;

// LABIB: what the Hire a team pages take from the app: the window's gateway, its agents, and what to select once hired
// (the Marketplace's Agents hires a team through the same bridge)
export const hireBridge = (): HireBridge => ({
  call: rpc,
  providers: getState().providers,
  defaultProviderId: getState().settings?.defaultProviderId ?? 'claude-code',
  // Settings' "Permissions for new bots": the choice New agent starts on
  defaultModeId: getState().settings?.defaultModeId,
  onHired: (hired) => {
    if (hired.groupId) { ui.selectGroup(hired.groupId); return; }
    const first = Object.values(hired.botIds)[0];
    if (first) ui.selectBot(first);
  },
  // the hire-a-team wizard: the person's agents a team can take in, and the folder it works in (picked here only when
  // the computer on screen is this one)
  bots: getState().bots,
  homeDir: getState().system?.homeDir,
  teamFolders: getState().groups.flatMap((g) => (g.folder ? [g.folder] : [])),
  pickFolder: useCloudLink.getState().computer === 'cloud' ? undefined : async () => (await native().pickFiles({ directories: true }).catch(() => [] as string[]))[0] ?? null,
  // LABIB: a cloud computer's folders, listed in the page (no folder window here can look into it)
  ...(useCloudLink.getState().computer === 'cloud' ? { browseFolder } : {}),
  // LABIB: a ready agent's missing apps connect through the window's own Apps flow (Composio's sign-in first when needed)
  connectApp: (slug) => startConnect({ slug, name: slug, categories: [], authKind: 'oauth' }),
  // LABIB: New agent's "Import a file": the shared-agent dialog reads it, shows it whole, then adds it
  importFile: openSharedAgentFile,
  // LABIB: New agent changes the model, permissions and folder with the side panel's own pickers
  pickers: hirePickers,
});
/** a pinned bot's picture on its tile: three tiles across the default sidebar, each about 95×92 */
const PINNED_AVATAR = 56;
/** a pinned tile: filled at rest (the rows aren't), a step lighter under the pointer and when open */
const TILE = 'squircle relative min-w-0 rounded-[12px]';
const TILE_IDLE = 'bg-surface-2 hover:bg-surface-3';
const TILE_ON = 'bg-surface-3 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--ab-fg)_6%,transparent)]';
const TILE_BUTTON = 'ab-press squircle no-drag relative flex h-[92px] w-full min-w-0 flex-col items-center justify-center gap-1.5 rounded-[12px] px-1 outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ab-ring)]';
const TILE_NAME = 'min-w-0 truncate text-[13px] leading-[17px] font-medium text-fg';
const ROW_ON = 'bg-[color-mix(in_srgb,var(--ab-fg)_7.5%,transparent)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--ab-fg)_4%,transparent)]';
const ROW_HOVER = 'hover:bg-[color-mix(in_srgb,var(--ab-fg)_4%,transparent)]';
const ROW_BUTTON = 'ab-press squircle no-drag relative flex min-w-0 flex-1 items-center gap-2.5 rounded-row px-2 py-[11px] text-start outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ab-ring)]';
const ROW_NAME = 'min-w-0 truncate text-lead leading-[18px] font-semibold tracking-ui text-fg';
const ROW_PREVIEW = 'truncate text-ui leading-[17px]';
// LABIB: a role line sits under the name at the row's start, even an English one in Arabic (its own direction only
// decides where it is cut)
const ROLE_LINE = 'max-w-full self-start';
const PREVIEW_INK = 'text-[color-mix(in_srgb,var(--ab-fg)_66%,transparent)]';
/** the sidebar's round buttons, one size: search and + in the top strip, Connect apps at the bottom */
export const STRIP_BUTTON = 'ab-press ab-pill squircle no-drag relative grid size-[35px] shrink-0 place-items-center rounded-control text-fg-2 hover:text-fg focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]';
const FOLDER_HEAD = 'ab-press squircle no-drag flex h-[34px] min-w-0 flex-1 items-center gap-2 rounded-row px-2.5 text-start outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ab-ring)]';
const LIFTED = 'relative z-30 rounded-row bg-surface shadow-[var(--ab-shadow-raised-hover)]';
const SLIDING = 'transition-transform duration-150 ease-[var(--ease-t3)] motion-reduce:transition-none';
const DROP_RING = 'bg-[color-mix(in_srgb,var(--ab-accent)_10%,transparent)] shadow-[inset_0_0_0_1.5px_var(--ab-accent)]';

type FolderDropTarget = { kind: 'folder'; name: string } | { kind: 'unfiled' };

/** Hit-test which sidebar folder (or the unfiled zone) lies under the pointer while dragging a bot row. */
function hitFolderTarget(clientX: number, clientY: number, currentFolder: string): FolderDropTarget | null {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    if (el.closest('[data-dragging-row]')) continue;
    const folderEl = el.closest<HTMLElement>('[data-folder]');
    if (folderEl) {
      const name = folderEl.dataset.folder ?? '';
      return name && !sameFolder(name, currentFolder) ? { kind: 'folder', name } : null;
    }
    if (currentFolder && el.closest('[data-unfiled-drop]')) return { kind: 'unfiled' };
  }
  return null;
}

/** The sidebar's roster folders context: every folder name in order and whether the computer supports them. */
const FolderCtx = createContext<{ names: readonly string[]; on: boolean }>({ names: [], on: false });

/** "Move to folder ›" submenu item for any bot or group row (uses Bot.rosterFolder / Group.rosterFolder). */
function useFolderMenuItem(row: FiledRow): MenuItem | null {
  const t = useT();
  const f = useContext(FolderCtx);
  if (!f.on) return null;
  const filed = ('bot' in row ? row.bot.rosterFolder : row.group.rosterFolder) ?? '';
  const current = filed ? f.names.find((n) => sameFolder(n, filed)) ?? filed : '';
  return {
    label: t('folders.moveTo'),
    icon: Folder,
    onSelect: () => {},
    items: [
      ...f.names.filter((n) => n !== current).map((n) => ({ label: n, icon: Folder, onSelect: () => void moveToFolder(row, n) })),
      { label: t('folders.newEllipsis'), icon: FolderPlus, onSelect: () => ui.openModal({ kind: 'folder', onSave: (name) => newFolder(name, row) }) },
      ...(current ? [{ label: t('folders.takeOut'), icon: FolderMinus, separatorBefore: true, onSelect: () => void moveToFolder(row, '') }] : []),
    ],
  };
}

/** One collapsible folder in the roster, with right-click Rename/Remove, drag handle, and drop-target highlight. */
function FolderSection({ name, count, folded, dropOver, onToggle, rows, handle, children }: {
  name: string; count: number; folded: boolean; dropOver?: boolean; onToggle: () => void; rows: () => FiledRow[]; handle: object; children: ReactNode;
}) {
  const t = useT();
  const items: MenuItem[] = [
    { label: t('folders.rename'), icon: Pencil, onSelect: () => ui.openModal({ kind: 'folder', name, onSave: (to) => renameFolder(name, to, rows()) }) },
    { label: t('folders.remove'), icon: FolderMinus, onSelect: () => void removeFolder(name, rows()) },
  ];
  return (
    <div data-folder={name} className={cn('squircle rounded-row transition-[background-color,box-shadow] duration-150', dropOver && DROP_RING)}>
      <div {...handle} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" onContextMenu={contextMenu(items)} className={cn('group/folder ab-within squircle relative flex w-full items-center rounded-row', !dropOver && ROW_HOVER)}>
        <button type="button" aria-expanded={!folded} onClick={onToggle} className={FOLDER_HEAD}>
          <Icon icon={Folder} size={16} className={cn('shrink-0 transition-colors', dropOver ? 'text-[var(--ab-accent)]' : 'text-muted')} />
          <span dir="auto" className={cn('min-w-0 flex-1 truncate text-ui font-medium', dropOver ? 'text-fg' : 'text-fg-2')}>{name}</span>
          {count > 0 ? <span className="text-note tabular-nums text-muted">{count}</span> : null}
          <Icon icon={ChevronDown} size={14} className={cn('shrink-0 text-muted opacity-0 transition-[opacity,transform] duration-200 group-hover/folder:opacity-100 group-data-focus-visible/folder:opacity-100 motion-reduce:transition-none', folded && '-rotate-90 opacity-100 rtl:rotate-90')} />
        </button>
      </div>
      {!folded ? <div className="ps-2 pt-0.5 pb-1">{children}</div> : null}
    </div>
  );
}

/** Drag-reorderable list of folders (pointer drag or Alt+ArrowUp / Alt+ArrowDown). */
function FolderList({ names, render }: { names: readonly string[]; render: (name: string, handle: object) => ReactNode }) {
  const listRef = useRef<HTMLUListElement>(null);
  const { drag, rowProps } = useRowDrag({
    rows: () => Array.from(listRef.current?.querySelectorAll<HTMLElement>(':scope > li[data-folder-row]') ?? []),
    onDrop: (from, to) => void orderFolders(moveFolder(names, from, to)),
  });
  if (!names.length) return null;
  return (
    <ul ref={listRef} className="relative flex flex-col gap-0.5">
      {names.map((name, i) => {
        const lifted = drag?.from === i;
        const dy = drag ? (lifted ? drag.dy : slideOf(i, drag.from, drag.slot, drag.step)) : 0;
        return (
          <li key={`folder:${name}`} data-folder-row className={cn(lifted ? LIFTED : drag && SLIDING)} style={drag ? { transform: `translateY(${dy}px)` } : undefined}>
            {render(name, rowProps(i))}
          </li>
        );
      })}
    </ul>
  );
}

/** Drag-reorderable list of bots (persisted via Bot.order) with optional cross-folder drag-and-drop and trailing group rows. */
function BotList<R extends { bot: Bot }>({ rows, currentFolder = '', allowFolderDrop = false, dropActive = false, onDragTarget, onDropTarget, renderRow, renderAfter, children }: {
  rows: readonly R[];
  currentFolder?: string;
  allowFolderDrop?: boolean;
  dropActive?: boolean;
  onDragTarget?: (target: FolderDropTarget | null, fromFolder: string | null) => void;
  onDropTarget?: (bot: Bot, target: FolderDropTarget) => void;
  renderRow: (r: R) => ReactNode;
  renderAfter?: (r: R) => ReactNode;
  children?: ReactNode;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const { drag, rowProps } = useRowDrag({
    rows: () => Array.from(listRef.current?.querySelectorAll<HTMLElement>(':scope > li[data-bot-row]') ?? []),
    allowCrossDrop: allowFolderDrop,
    onDragMove: allowFolderDrop ? (_from, x, y) => {
      onDragTarget?.(hitFolderTarget(x, y, currentFolder), currentFolder);
    } : undefined,
    onDropAt: allowFolderDrop ? (from, x, y) => {
      const target = hitFolderTarget(x, y, currentFolder);
      if (!target) return false;
      const bot = rows[from]?.bot;
      if (!bot) return false;
      onDropTarget?.(bot, target);
      return true;
    } : undefined,
    onDragEnd: allowFolderDrop ? () => onDragTarget?.(null, null) : undefined,
    onDrop: (from, to) => {
      const changes = moveTo(rows.map((r) => ({ id: r.bot.id, place: placeOf(r.bot) })), from, to);
      for (const ch of changes) {
        const bot = rows.find((r) => r.bot.id === ch.id)?.bot;
        if (bot) void updateBot(bot, { order: ch.order });
      }
    },
  });
  return (
    <ul ref={listRef} className="relative flex flex-col gap-px">
      {rows.map((r, i) => {
        const lifted = drag?.from === i;
        const dy = drag ? (lifted ? drag.dy : (dropActive ? 0 : slideOf(i, drag.from, drag.slot, drag.step))) : 0;
        return (
          <li
            key={r.bot.id}
            data-bot-row
            data-dragging-row={lifted ? '' : undefined}
            className={cn(lifted ? LIFTED : drag && SLIDING)}
            style={drag ? { transform: `translateY(${dy}px)` } : undefined}
          >
            <div {...rowProps(i)} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown">{renderRow(r)}</div>
            {renderAfter?.(r)}
          </li>
        );
      })}
      {children}
    </ul>
  );
}

/** The chosen row's wash, in place (T3 Code's sidebar: nothing slides between rows). */
function RowWash() {
  return <span aria-hidden className={cn('squircle pointer-events-none absolute inset-0 rounded-row', ROW_ON)} />;
}

/**
 * A group's picture. In the sidebar its members sit on the corners of a shape that slowly turns, each bot upright
 * (Reduce motion holds it still); an empty group shows the people icon. The room's header (`bare`, a breadcrumb's
 * size, too small for a shape) lays every member in a row, each next one over the one before.
 */
export function GroupTile({ members, size = AVATAR, bare = false }: { members: Bot[]; size?: number; bare?: boolean }) {
  const tile = useRef<HTMLSpanElement>(null);
  useOffscreenPause(tile, !bare && members.length > 1);
  if (!members.length) return <span className="grid shrink-0 place-items-center text-muted" style={{ width: size, height: size }}><Icon icon={Users} size={Math.round(size * 0.5)} /></span>;
  if (!bare) {
    const shown = members.slice(0, GROUP_TILE_MAX);
    const { avatar, points } = groupTileLayout(shown.length, size);
    const spin = shown.length > 1;
    const turn = `${GROUP_TILE_TURN_S}s linear infinite`;
    return (
      <span ref={tile} aria-hidden className={cn('relative block shrink-0', spin && 'ab-idle-loop motion-reduce:!animate-none')} style={{ width: size, height: size, ...(spin ? { animation: `ab-orbit ${turn}` } : {}) }}>
        {shown.map((b, k) => (
          <span key={b.id} className="absolute grid place-items-center" style={{ left: points[k]!.x - avatar / 2, top: points[k]!.y - avatar / 2, width: avatar, height: avatar }}>
            <span className={cn('grid place-items-center', spin && 'motion-reduce:!animate-none')} style={spin ? { animation: `ab-orbit-upright ${turn}` } : undefined}>
              <BotAvatar bot={b} size={avatar} still />
            </span>
          </span>
        ))}
      </span>
    );
  }
  // the room's header: every member in a row, each next one laid over the one before it
  const shown = members.slice(0, GROUP_TILE_MAX);
  return (
    <span aria-hidden className="flex shrink-0 items-center">
      {shown.map((b, k) => (
        <span key={b.id} className="grid shrink-0 place-items-center" style={{ marginInlineStart: k ? -Math.round(size * 0.38) : 0, zIndex: k + 1 }} /* LABIB: logical */>
          <BotAvatar bot={b} size={size} still />
        </span>
      ))}
    </span>
  );
}

/** A group of bots in the roster: its members on a turning shape, its name, the room's last line, who is working. */
function GroupRow({ group, selected }: { group: Group; selected: boolean }) {
  const bots = useStore((s) => s.bots);
  const members = group.botIds.map((id) => bots.find((b) => b.id === id)).filter((b): b is Bot => !!b);
  const working = group.working.map((id) => bots.find((b) => b.id === id)?.name).filter(Boolean) as string[];
  return (
    <div
      onContextMenu={(e) => { e.preventDefault(); e.currentTarget.querySelector<HTMLButtonElement>('[data-group-actions]')?.click(); }}
      className={cn('group/row squircle relative flex w-full items-center rounded-row', !selected && ROW_HOVER)}
    >
      {selected ? <RowWash /> : null}
      <button type="button" aria-current={selected || undefined} onClick={() => ui.selectGroup(group.id)} className={ROW_BUTTON}>
        <span className="relative grid size-9 shrink-0 place-items-center">
          <GroupTile members={members} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="flex min-w-0 items-center gap-2">
            <span dir="auto" className={ROW_NAME}>{group.name}</span>
          </span>
          {/* LABIB: the team's role line in place of the room's last message (wave 2 item 3), in its own direction; a line of
              ours with names in it stays in the window's */}
          <span dir={!working.length && group.role ? 'auto' : undefined} data-role-line="" className={cn(ROW_PREVIEW, ROLE_LINE, PREVIEW_INK)}>
            {working.length ? say('labib.app.c.working', { names: listWords(working) }) : roleLine(group) || (members.length ? listWords(members.map((b) => b.name)) : say('labib.app.c.noBotsYet')) /* LABIB: Arabic */}
          </span>
        </span>
      </button>
      <GroupRowMenu group={group} />
    </div>
  );
}

/** A group's actions, from a right-click on its row or tile (the button only shows for keyboard focus). */
function GroupRowMenu({ group, className }: { group: Group; className?: string }) {
  const t = useT();
  // a computer from before groups could be pinned: no Pin there (it would never stick)
  const pins = useStore((s) => !!s.system?.groupPins);
  const folderItem = useFolderMenuItem({ key: 'here', here: true, group });
  return (
    <span className={cn('pointer-events-none absolute opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100', className ?? 'top-1/2 end-1.5 -translate-y-1/2')}>
      <Menu
        trigger={(p) => <Button {...p} size="icon-xs" variant="ghost" icon={ChevronRight} aria-label={say('labib.app.c.actionsFor', { name: group.name }) /* LABIB: Arabic */} data-group-actions className="bg-[var(--ab-popover)] shadow-[0_1px_3px_rgba(0,0,0,.12)]" />}
        items={[
          ...(pins ? [{ label: group.pinned ? t('sidebar.unpin') : t('sidebar.pin'), icon: Pin, onSelect: () => void updateGroup(group.id, { pinned: !group.pinned }) }, 'separator' as const] : []),
          ...(folderItem ? [folderItem] : []),
          { label: say('labib.ft.gr.editTitle') /* LABIB: Arabic */, icon: Pencil, onSelect: () => ui.openModal({ kind: 'group', groupId: group.id }) },
          'separator',
          { label: say('labib.ft.gr.delete') /* LABIB: Arabic */, icon: Trash2, danger: true, onSelect: () => deleteGroup(group) },
        ]}
      />
    </span>
  );
}

/**
 * A pinned group at the top of the roster, beside the pinned bots: its members' tile large, its name under it; the
 * open one filled like a selected row. Right-click for its actions (Unpin…).
 */
function GroupPinTile({ group, selected }: { group: Group; selected: boolean }) {
  const bots = useStore((s) => s.bots);
  const members = group.botIds.map((id) => bots.find((b) => b.id === id)).filter((b): b is Bot => !!b);
  return (
    <div
      onContextMenu={(e) => { e.preventDefault(); e.currentTarget.querySelector<HTMLButtonElement>('[data-group-actions]')?.click(); }}
      className={cn('group/tile', TILE, selected ? TILE_ON : TILE_IDLE)}
    >
      <button
        type="button"
        aria-current={selected || undefined}
        onClick={() => ui.selectGroup(group.id)}
        className={TILE_BUTTON}
      >
        <span className="grid place-items-center" style={{ width: PINNED_AVATAR, height: PINNED_AVATAR }}><GroupTile members={members} size={PINNED_AVATAR} /></span>
        {/* LABIB: a name keeps its own direction, so an English one is cut at its own end in Arabic */}
        <span dir="auto" className={cn(TILE_NAME, 'max-w-full')}>{group.name}</span>
      </button>
      <GroupRowMenu group={group} className="top-1.5 end-1.5" />
    </div>
  );
}

/** threads an expanded bot shows at first, and how many more each "Show more" adds */
const THREADS_SHOWN = 5;
const THREADS_MORE = 10;

/**
 * A bot: its latest message (from whichever of its threads), an unread dot for any of them, its presence. LABIB: under
 * its name its role line in a few words, in place of the last message (wave 2 item 3, the owner's decision).
 */
function BotRow({ bot, selected, unread, unreadCount, leader, presence, expanded, onToggle }: {
  bot: Bot; latest: Thread | undefined; selected: boolean; unread: boolean; unreadCount: number; leader?: boolean; presence: BotPresence;
  /** its threads are listed under it; clicking the bot that is already open shows or hides them */
  expanded: boolean; onToggle: () => void;
}) {
  const work = useWorkMood(presence === 'working' ? bot.id : undefined);
  // LABIB: a message to it waits for a free place on the cloud computer
  const waits = useStore((s) => botWaits(s.threads, bot.id));
  const place = usePlaceWords();
  return (
    <div
      // right-click opens the bot's actions (the menu button only shows for keyboard focus)
      onContextMenu={(e) => { e.preventDefault(); e.currentTarget.querySelector<HTMLButtonElement>('[data-bot-actions]')?.click(); }}
      className={cn(
        'group/row squircle relative flex w-full items-center rounded-row',
        !selected && ROW_HOVER,
      )}
    >
      {selected ? <RowWash /> : null}
      <button
        type="button"
        aria-current={selected || undefined}
        aria-expanded={selected ? expanded : undefined}
        onClick={() => (selected ? onToggle() : openBot(bot.id))}
        className={ROW_BUTTON}
      >
        <BotAvatar bot={bot} size={AVATAR} presence={presence} chief={bot.chief || leader} unreadCount={unreadCount} compact mood={presence === 'working' ? work ?? 'working' : undefined} />
        <span className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="flex min-w-0 items-center gap-2">
            <span dir="auto" className={ROW_NAME}>{bot.name}</span>
            <LabibAgentMark botId={bot.id} /* LABIB: Labib's own agent's badge (item 49) */ />
            <span className="min-w-1 flex-1" />
          </span>
          <span dir="auto" data-role-line="" className={cn(ROW_PREVIEW, ROLE_LINE, unread ? 'text-fg-2' : PREVIEW_INK)}>
            {waits && presence !== 'needs-you' ? place.short : rosterRoleWords(bot, presence) /* LABIB: its role line (wave 2 item 3), in the interface's language */}
          </span>
        </span>
      </button>
      <BotRowMenu bot={bot} />
    </div>
  );
}

/** A bot's actions, from a right-click on its row or tile (the button only shows for keyboard focus). */
function BotRowMenu({ bot, className }: { bot: Bot; className?: string }) {
  // a remote computer's workspace folder can't open in this Mac's Finder
  const remote = useCloudLink((s) => s.computer === 'cloud');
  const groups = useStore((s) => s.groupsSupported);
  const folderItem = useFolderMenuItem({ key: 'here', here: true, bot });
  const t = useT();
  const mine = standingOf(bot, useTeamPeople()).kind === 'mine'; // LABIB: a colleague's shared agent is theirs to change
  return (
    <span className={cn('pointer-events-none absolute opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100', className ?? 'top-1/2 end-1.5 -translate-y-1/2')}>
      <Menu
        trigger={(p) => <Button {...p} size="icon-xs" variant="ghost" icon={ChevronRight} aria-label={t('sidebar.actions', { name: bot.name })} data-bot-actions className="bg-[var(--ab-popover)] shadow-[0_1px_3px_rgba(0,0,0,.12)]" />}
        items={!mine ? [
          { label: t('sidebar.botSettings'), icon: Settings, onSelect: () => openBotDetails(bot.id) },
          ...(groups ? [{ label: t('sidebar.makeGroup'), icon: Users, onSelect: () => ui.openModal({ kind: 'group' as const, withBotId: bot.id }) }] : []),
        ] : [
          { label: bot.pinned ? t('sidebar.unpin') : t('sidebar.pin'), icon: Pin, onSelect: () => setPinned(bot, !bot.pinned) },
          ...(folderItem ? [folderItem] : []),
          'separator',
          { label: t('sidebar.botSettings'), icon: Settings, onSelect: () => openBotDetails(bot.id) },
          // LABIB: the bot wizard on this bot: its name and look, instructions and skills
          { label: t('labib.wizard.editMenu'), icon: Pencil, onSelect: () => ui.openModal({ kind: 'new-bot', botId: bot.id }) },
          // a group starts here (the + makes bots only): this bot in it, the others picked in the editor
          ...(groups ? [{ label: t('sidebar.makeGroup'), icon: Users, onSelect: () => ui.openModal({ kind: 'group', withBotId: bot.id }) }] : []),
          // LABIB: Copy to…: a copy of this bot on the person's cloud computer or a team's (the dialog says how to get one)
          { label: t('labib.copyBot.menu'), icon: Copy, onSelect: () => openCopyBot(bot) },
          ...(remote ? [] : [{ label: t('sidebar.openWorkspace'), icon: FolderOpen, onSelect: () => void call('system.openPath', { path: bot.folder ?? bot.workspace /* LABIB: the folder it works in */ }) }]),
          'separator',
          {
            label: t('sidebar.deleteBot'), icon: Trash2, danger: true,
            onSelect: () => deleteBot(bot, { body: t('sidebar.deleteBot.body'), confirmLabel: t('common.delete') }),
          },
        ]}
      />
    </span>
  );
}

/**
 * A pinned bot at the top of the roster: its avatar large with its presence, its name under it; the open one filled
 * like a selected row. A reply you haven't seen puts a blue dot where the presence dot sits, at the avatar's
 * bottom-right, while the bot isn't working or waiting on you. Right-click for its actions (Unpin…).
 */
function BotTile({ bot, selected, unreadCount, leader, presence }: { bot: Bot; selected: boolean; unreadCount: number; leader?: boolean; presence: BotPresence }) {
  const work = useWorkMood(presence === 'working' ? bot.id : undefined);
  return (
    <div
      onContextMenu={(e) => { e.preventDefault(); e.currentTarget.querySelector<HTMLButtonElement>('[data-bot-actions]')?.click(); }}
      className={cn('group/tile', TILE, selected ? TILE_ON : TILE_IDLE)}
    >
      <button
        type="button"
        aria-current={selected || undefined}
        onClick={() => openBot(bot.id)}
        className={TILE_BUTTON}
      >
        <span className="relative">
          <BotAvatar bot={bot} size={PINNED_AVATAR} presence={presence} chief={bot.chief || leader} unreadCount={unreadCount} compact mood={presence === 'working' ? work ?? 'working' : undefined} />
        </span>
        <span className="flex max-w-full min-w-0 items-center">
          <span dir="auto" className={TILE_NAME}>{bot.name}</span>
          <LabibAgentMark botId={bot.id} size={12} /* LABIB: Labib's own agent's badge (item 49) */ />
        </span>
      </button>
      <BotRowMenu bot={bot} className="top-1.5 end-1.5" />
    </div>
  );
}

/** A thread under its bot: opens on click; right-click for its actions (Rename edits the title in place). */
function ThreadRow({ t, rowClass, onScreen, unread, waiting, renaming, onRename, onRenamed }: {
  t: Thread; rowClass: string; onScreen: boolean; unread: boolean; waiting: boolean;
  renaming: boolean; onRename: () => void; onRenamed: () => void;
}) {
  const tr = useT();
  const place = usePlaceWords(); // LABIB
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLInputElement>(null);
  /** the edit ended (saved or cancelled): the blur of the input going away must not save it again */
  const ended = useRef(false);
  useEffect(() => {
    if (!renaming) return;
    ended.current = false;
    setDraft(threadTitle(t));
    requestAnimationFrame(() => input.current?.select());
  }, [renaming]);
  const save = () => { if (ended.current) return; ended.current = true; const v = draft; onRenamed(); void renameThread(t.id, v); };
  const cancel = () => { ended.current = true; onRenamed(); };

  if (renaming) {
    return (
      <li className="ms-1.5 flex h-7 w-[calc(100%-6px)] items-center ps-[15px]">
        <input
          ref={input}
          value={draft}
          maxLength={120}
          aria-label={say('labib.app.c.threadName') /* LABIB: Arabic */}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') { e.preventDefault(); save(); }
            else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
          }}
          className="ab-pill squircle no-drag h-6 w-full rounded-md bg-surface-2 px-2 text-ui text-fg outline-none shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--ab-fg)_22%,transparent)]"
        />
      </li>
    );
  }
  return (
    <li
      className="relative"
      // right-click opens the thread's actions (the menu button only shows for keyboard focus)
      onContextMenu={(e) => { e.preventDefault(); e.currentTarget.querySelector<HTMLButtonElement>('[data-thread-actions]')?.click(); }}
    >
      <button
        type="button"
        aria-current={onScreen || undefined}
        onClick={() => void openThread(t.id)}
        title={threadTitle(t)}
        className={cn(rowClass, onScreen ? 'font-medium text-fg' : unread ? 'text-fg-2 hover:text-fg' : 'text-muted hover:text-fg-2')}
      >
        {/* the thread on screen is the one in full ink (unread ones have their dot) */}
        <span dir="auto" className="min-w-0 flex-1 truncate">{threadTitle(t)}</span>
        {t.status === 'running' ? <Spinner size={11} className="shrink-0 text-muted" /> : null}
        {t.place ? <span role="img" aria-label={place.short} title={place.short} className="grid shrink-0 place-items-center text-muted"><Icon icon={Clock} size={11} /></span> : null /* LABIB: it waits for a free place on the cloud computer */}
        {/* LABIB: in the interface's language */}
        {waiting ? <span role="img" aria-label={tr('sidebar.needsYou')} className="size-1.5 shrink-0 rounded-full bg-attention" /> : null}
        {unread ? <span role="img" aria-label={say('labib.chat.unread')} className="size-1.5 shrink-0 rounded-full bg-unread" /> : null}
      </button>
      <span className="pointer-events-none absolute top-1/2 end-1 -translate-y-1/2 opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100">
        <Menu
          trigger={(p) => <Button {...p} size="icon-xs" variant="ghost" icon={ChevronRight} aria-label={tr('sidebar.actions', { name: threadTitle(t) })} data-thread-actions className="bg-[var(--ab-popover)] shadow-[0_1px_3px_rgba(0,0,0,.12)]" />}
          items={[
            { label: tr('common.rename'), icon: Pencil, onSelect: onRename },
            { label: tr('sidebar.newThread'), icon: SquarePen, onSelect: () => void startThread(t.botId) },
            'separator',
            { label: tr('sidebar.deleteThread'), icon: Trash2, danger: true, onSelect: () => deleteThread(t.id) },
          ]}
        />
      </span>
    </li>
  );
}

/**
 * An expanded bot's threads under its row (Synara's sidebar threads under a project): the latest activity first, each
 * with its state, the one on screen in bold; then "Show more" while there are more. Expanding brings
 * the bot's whole list in (the snapshot carries 200 threads in all).
 */
function BotThreads({ bot }: { bot: Bot }) {
  const all = useStore((s) => s.threads);
  const onScreenId = useStore((s) => s.selectedThreadId);
  const unread = useStore((s) => s.unread);
  const pending = useStore((s) => s.pendingPermissions);
  const threads = useMemo(() => botThreads(all, bot.id), [all, bot.id]);
  const [shown, setShown] = useState(THREADS_SHOWN);
  const [renaming, setRenaming] = useState<string | null>(null);

  useEffect(() => {
    void rpc('threads.list', { botId: bot.id, limit: 200 }).then((l) => upsertThreads(l)).catch(() => undefined);
  }, [bot.id]);

  // a hairline drops from the bot's avatar (its centre: the row's 8px inset + half the 36px avatar) and the titles
  // line up with the bot's name (54px in); rows hover inside the line, quieter than the bot row's own fill
  const ROW = 'no-drag ms-1.5 flex h-7 w-[calc(100%-6px)] min-w-0 items-center gap-2 squircle rounded-row pe-2 ps-[21px] text-start text-ui leading-normal outline-none hover:bg-[color-mix(in_srgb,var(--ab-fg)_3.5%,transparent)] focus-visible:shadow-[inset_0_0_0_2px_var(--ab-ring)]';
  return (
    <ul className="mt-0.5 mb-2 ms-[26px] flex flex-col border-s border-[color-mix(in_srgb,var(--ab-fg)_10%,transparent)]" aria-label={say('labib.app.c.threadsOf', { name: bot.name }) /* LABIB: Arabic */}>
      {threads.slice(0, shown).map((t) => {
        const onScreen = t.id === onScreenId;
        const isUnread = !!unread[t.id];
        const waiting = t.status === 'waiting' || pending.some((p) => p.threadId === t.id);
        return (
          <ThreadRow
            key={t.id} t={t} rowClass={ROW} onScreen={onScreen} unread={isUnread} waiting={waiting}
            renaming={renaming === t.id} onRename={() => setRenaming(t.id)} onRenamed={() => setRenaming(null)}
          />
        );
      })}
      {threads.length > shown ? (
        <li>
          <button type="button" onClick={() => setShown((n) => n + THREADS_MORE)} className={cn(ROW, 'text-muted/80 hover:text-fg-2')}>
            {say('labib.app.c.showMore', { n: Math.min(THREADS_MORE, threads.length - shown) }) /* LABIB: Arabic */}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

// LABIB: the raised round look (RAISED, RAISED_ON) is gone with the strip's and the foot's buttons: they are the icon rail's plain buttons now (@labib/ui/rail)

/** Opens the Marketplace as a full page in the main area (pressing again returns to the chat). */
function ConnectApps() {
  const open = useStore((s) => s.appsOpen);
  const t = useT(); // LABIB: the full-page Marketplace (Apps, Agents, Skills)
  const toggle = () => {
    if (open) { ui.closeApps(); return; }
    closeTasks();
    ui.openApps();
  };
  return (
    <Tooltip label={t('labib.market.title')} side="end">{/* LABIB: a plain rail button, its name beside it */}
      <button type="button" aria-label={t('labib.market.title')} aria-current={open ? 'page' : undefined} onClick={toggle} {...(open ? { 'data-open': '' } : {})} className={cn(STRIP_BUTTON, RAIL_BUTTON)}>
        <Icon icon={AppsAdd} size={16} />
      </button>
    </Tooltip>
  );
}

/**
 * Who is using AppuBot, at the foot's left: their picture (or initials) and name, signed in; else the Settings gear and
 * its word. Only a lost connection puts a dot on it. It opens the account menu, in three groups: the plan (Upgrade plan,
 * not on the top plan; Invite teammates, on a Work plan you run; how much is used lives in Settings › Usage, not here:
 * the owner's call, 2026-11-28), then AppuBot on your phone (a code to scan and the stores' badges), Support (a chat
 * with us or an email) and Settings, then Log out. The row has no fill of its own, under the pointer, pressed or open (the owner's call, 2026-11-27: "rm
 * this hover bro on name"). The name is grey at rest and turns white under the pointer and while the menu is open.
 * The picture is the round buttons' size with their edge, centred on their line, so the foot reads as one row of circles.
 * LABIB: the rail's last icon (the owner's reference, 2026-12-01): the picture alone (unchanged), its name in its
 * tooltip and label. Usage is the rail's own icon under the Marketplace, not a row here (the owner, item 4, 2026-12-07).
 */
function AccountButton({ down }: { down: boolean }) {
  const t = useT();
  const view = useCloud((s) => s.view);
  const supported = useCloud((s) => s.supported !== false);
  const email = view?.signedIn ? view.account?.email : undefined;
  const name = view?.signedIn ? (view.account?.name ?? email) : undefined;
  const paused = useStore((s) => !!s.settings?.agentsPaused); // LABIB
  const plan = accountPlan(view);
  const upgrade = () => {
    paywallStart.kind = plan.upgrade ?? 'personal';
    ui.openSettings('billing', plan.name === freePlanWords() /* LABIB: the name is said in the interface's language */ ? settingAnchorId(BILLING_PLANS_TITLE) : undefined);
  };
  const planRows: MenuItem[] = !supported ? [] : [
    // LABIB: the menu's words in the window's language (labib.accountMenu.*)
    ...(plan.upgrade ? [{ label: t('labib.accountMenu.upgrade'), icon: CircleArrowUp, onSelect: upgrade }] : []),
    ...(plan.inviteTeam ? [{ label: t('labib.accountMenu.invite'), icon: UserPlus, onSelect: () => ui.openSettings('team', teamInviteTarget(plan.inviteTeam!)) }] : []),
  ];
  const items: (MenuItem | 'separator')[] = [
    ...planRows,
    ...(planRows.length ? ['separator' as const] : []),
    { label: t('labib.accountMenu.mobile'), icon: Smartphone, onSelect: () => ui.openModal({ kind: 'phone-app' }) },
    { label: t('labib.report.title'), icon: Mail, onSelect: reportProblem }, // LABIB: a report to Labib's own support, an email signed out (no Crisp chat)
    paused ? { label: t('labib.brake.start.agents'), icon: Play, onSelect: () => void startAgents() } : { label: t('labib.brake.stop'), icon: PauseCircle, onSelect: () => void stopAllAgents() }, // LABIB
    { label: t('common.settings'), icon: Settings, hint: <span dir="ltr" className="text-note text-muted">{shortcut(',')}</span> /* LABIB: the shortcut reads left to right in Arabic too */, onSelect: () => ui.openSettings() },
    ...(view?.signedIn ? ['separator' as const, { label: t('labib.accountMenu.logOut'), icon: LogOut, onSelect: () => { forgetCloud(); void signOutOfCloud(); } }] : []),
  ];
  return (
    <Menu
      align="start"
      anchorClassName="lb-rail-avatar flex" // LABIB: the rail's last icon
      className="lb-rail-menu mb-1 min-w-[248px]" // LABIB: rows start where the reading does (rail.css)
      items={items}
      trigger={(p) => (
        <Tooltip label={down ? t('common.reconnecting') : (name ?? t('labib.rail.account'))} side="end">{/* LABIB: its name beside it, the row's word gone */}
          <button
            {...p}
            type="button"
            aria-label={name ? `${name}, ${t('common.settings')}` : t('common.settings')}
            // LABIB: the picture alone, no row around it (the rail is narrow)
            className="ab-press no-drag grid shrink-0 place-items-center rounded-full text-muted outline-none hover:text-fg aria-expanded:text-fg focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]"
          >
            <span className="relative grid size-[35px] shrink-0 place-items-center">
              {email ? <PersonAvatar email={email} name={view?.account?.name} size={35} photoUrl={view?.account?.photoUrl} />
                // LABIB: a person's outline, signed out: Settings has its own gear above it now (wave 3, #5)
                : <span className="grid size-[35px] place-items-center rounded-full bg-surface-2 text-fg-2"><Icon icon={SettingsUser} size={16} /></span>}
              <span aria-hidden className="ab-edge pointer-events-none absolute inset-0 rounded-full" />
              {down ? <span className="absolute end-0 bottom-0 size-2.5 rounded-full bg-attention ring-2 ring-[var(--ab-coat-solid,var(--ab-bg))]" /> : null}
            </span>
            {/* LABIB: no name beside the picture on the rail: it is in the tooltip and the label */}
          </button>
        </Tooltip>
      )}
    />
  );
}

export function Sidebar() {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const threads = useStore((s) => s.threads);
  const selectedBotId = useStore((s) => s.selectedBotId);
  const unread = useStore((s) => s.unread);
  const unreadCount = useStore((s) => s.unreadCount);
  const pending = useStore((s) => s.pendingPermissions);
  const width = useStore((s) => s.sidebarWidth);
  // LABIB: the chats panel beside the rail closes from the rail's chats icon (finding #73), and gives way to Settings'
  // own column while Settings shows (wave 3, #4); it comes back as it was
  const panelOpen = useChatsPanelOpen();
  const inSettings = useStore((s) => s.settingsSection !== null);
  const inSideView = useStore((s) => s.sideView !== null);
  // LABIB: My tasks and the Marketplace are full pages too: the chats panel gives way to them (owner feedback, 2026-12-19 #6)
  const inTasks = useTasksOpen();
  const inApps = useStore((s) => s.appsOpen);
  const chatsOpen = panelOpen && !inSettings && !inSideView && !inTasks && !inApps;
  // the cloud computer on screen, its bots not here yet (waking): the roster waits rather than saying "No bots yet"
  const cloudLoading = useCloudLink((s) => s.computer === 'cloud' && !s.ready);
  const conn = useStore((s) => s.conn);
  // opening the app, a switch or a cloud computer waking say nothing (lib/connectionQuiet.ts): the account's dot shows
  // only once the connection has been down a while, or at once for a refusal that waiting can't fix
  const down = useHeldFor(conn !== 'connected') || conn === 'unauthorized' || conn === 'incompatible';
  /** bots whose threads are listed under them */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const rows = useMemo(
    () => buildRoster(bots, threads, { unread, waiting: new Set(pending.map((p) => p.threadId)) }),
    [bots, threads, unread, pending],
  );
  // pinned bots sit on top as tiles, in the order they were made
  const pinned = bots.flatMap((b) => (b.pinned ? rows.filter((r) => r.bot.id === b.id) : []));
  const listed = useMemo(() => [...rows.filter((r) => !r.bot.pinned)].sort((a, b) => byPlace(a.bot, b.bot)), [rows]);
  const officeManagerId = useStore((s) => s.system?.officeManagerId); // LABIB: its pinned tile goes first
  const botUnreadCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const th of threads) {
      const n = unreadCount[th.id] ?? (unread[th.id] ? 1 : 0);
      if (n > 0) counts.set(th.botId, (counts.get(th.botId) ?? 0) + n);
    }
    return counts;
  }, [threads, unread, unreadCount]);
  // groups of bots, newest activity first
  const allGroups = useStore((s) => s.groups);
  const groupsSupported = useStore((s) => s.groupsSupported);
  const selectedGroupId = useStore((s) => s.selectedGroupId);
  const sortedGroups = useMemo(() => (groupsSupported ? [...allGroups] : []).sort((a, b) => (b.lastActiveAt ?? b.createdAt) - (a.lastActiveAt ?? a.createdAt)), [allGroups, groupsSupported]);
  // pinned groups sit on top as tiles, after the pinned bots; the rest in the list
  const pinnedGroups = useMemo(() => (groupsSupported ? allGroups.filter((g) => g.pinned) : []), [allGroups, groupsSupported]);
  const groups = useMemo(() => sortedGroups.filter((g) => !g.pinned), [sortedGroups]);
  // Sidebar roster folders (separate from Labib's working-directory `folder`)
  const foldersOn = useStore((s) => !!s.system?.rosterFolders);
  const keptFolderNames = useStore((s) => s.settings?.rosterFolders);
  const [folded, setFolded] = useState<Set<string>>(() => readFoldedFolders());
  const toggleFolder = (name: string) => setFolded((prev) => {
    const next = new Set(prev);
    if (!next.delete(name)) next.add(name);
    writeFoldedFolders(next);
    return next;
  });
  const folderNames = useMemo(
    () => (foldersOn ? folderOrder(keptFolderNames, [...listed.map((r) => r.bot.rosterFolder), ...groups.map((g) => g.rosterFolder)]) : []),
    [foldersOn, keptFolderNames, listed, groups],
  );
  // LABIB: the agents colleagues share, in a group of their own under the person's (features/bots/teamAgents.ts)
  const team = useTeamPeople();
  const [teamRows, ownRows] = useMemo(() => {
    const shared = team ? listed.filter((r) => standingOf(r.bot, team).kind === 'shared') : [];
    return [shared, shared.length ? listed.filter((r) => !shared.includes(r)) : listed];
  }, [listed, team]);
  const sections = useMemo(
    () => inFolders(ownRows, groups, folderNames, { bot: (r) => r.bot.rosterFolder, group: (g) => g.rosterFolder }),
    [ownRows, groups, folderNames],
  );
  const folderCtx = useMemo(() => ({ names: folderNames, on: foldersOn }), [folderNames, foldersOn]);
  const [dropTarget, setDropTarget] = useState<FolderDropTarget | null>(null);
  const [draggingFromFolder, setDraggingFromFolder] = useState<string | null>(null);
  const canFolderDrop = foldersOn && sections.folders.length > 0;
  const handleDragTarget = (target: FolderDropTarget | null, fromFolder: string | null) => {
    setDropTarget((prev) => {
      if (prev === target) return prev;
      if (prev && target && prev.kind === target.kind && (prev.kind === 'unfiled' || (target.kind === 'folder' && prev.name === target.name))) return prev;
      return target;
    });
    setDraggingFromFolder((prev) => (prev === fromFolder ? prev : fromFolder));
  };
  const handleDropTarget = (bot: Bot, target: FolderDropTarget) => {
    const dest = target.kind === 'folder' ? target.name : '';
    void moveToFolder({ key: 'here', here: true, bot }, dest);
    if (dest) {
      setFolded((prev) => {
        if (!prev.has(dest)) return prev;
        const next = new Set(prev);
        next.delete(dest);
        writeFoldedFolders(next);
        return next;
      });
    }
  };
  const filedRows = (): FiledRow[] => [
    ...bots.map((bot): FiledRow => ({ key: 'here', here: true, bot })),
    ...allGroups.map((group): FiledRow => ({ key: 'here', here: true, group })),
  ];
  const renderBotRow = (r: (typeof listed)[number]) => (
    <BotRow
      bot={r.bot} latest={r.latest} selected={selectedGroupId === null && r.bot.id === selectedBotId} unread={r.unread} unreadCount={botUnreadCount.get(r.bot.id) ?? 0} leader={r.bot.id === officeManagerId} presence={r.presence}
      expanded={expanded.has(r.bot.id)} onToggle={() => toggle(r.bot.id)}
    />
  );
  const renderBotThreads = (r: (typeof listed)[number]) => (expanded.has(r.bot.id) ? <BotThreads bot={r.bot} /> : null);

  return (
    // LABIB: the icon rail at the sidebar's start (@labib/ui/rail, the owner's reference, 2026-12-01), the list beside it
    // at its own width: the sidebar is the rail's width wider (LABIB: the rail alone while the chats panel is closed)
    <aside className="relative flex h-full shrink-0" style={{ width: (chatsOpen ? width : 0) + RAIL_WIDTH }}>
      {/* LABIB: top to bottom: Labib's mark; the panel toggle, Chats, My tasks, Routines, the computer picker and Connect apps
          (the Marketplace) (wave 3, #5; search, New agent and Hire a team are in the + menu beside the workspace switcher,
          the owner's mock, 2026-12-04); a flexible space; a short line, Usage (item 49), Settings and the person's avatar
          last (Settings in its menu too) */}
      <LabibRail
        label={t('labib.rail.label')}
        mac={IS_MAC}
        mark={<LabibMark />}
        top={<>
          {/* LABIB: Chats, My tasks, Marketplace first; then Dashboard, Library, Planning, Workflows, Computer */}
          <ChatsRailSlot className={cn(STRIP_BUTTON, RAIL_BUTTON)} />
          {/* LABIB: My tasks («مهامي»): the page in the main area; its badge counts open tasks due today or overdue */}
          <TasksRailSlot className={cn(STRIP_BUTTON, RAIL_BUTTON)} />
          <ConnectApps />
          {/* LABIB: Jadawel, where the apps agents make live: how the two work together, and connecting it (2026-12-31) */}
          <JadawelRailSlot className={cn(STRIP_BUTTON, RAIL_BUTTON)} />
          <DashboardRailSlot className={cn(STRIP_BUTTON, RAIL_BUTTON)} />
          <LibraryRailSlot className={cn(STRIP_BUTTON, RAIL_BUTTON)} />
          {/* LABIB: Pages, every page the agents built, to open again and share (2026-12-19 #4) */}
          <PagesRailSlot className={cn(STRIP_BUTTON, RAIL_BUTTON)} />
          <PlanningRailSlot className={cn(STRIP_BUTTON, RAIL_BUTTON)} />
          <WorkflowsRailSlot className={cn(STRIP_BUTTON, RAIL_BUTTON)} />
          <span className="lb-rail-plain"><ComputerMenu /></span>
        </>}
        bottom={<>
          {/* LABIB: the usage rings of the agents chosen in Settings › Usage */}
          <UsageRings />
          {/* LABIB: the foot keeps Usage (Settings › Usage in one press, item 49), Settings and the account (wave 3, #5) */}
          <UsageRailSlot className={cn(STRIP_BUTTON, RAIL_BUTTON)} />
          <SettingsRailSlot className={cn(STRIP_BUTTON, RAIL_BUTTON)} />
          <AccountButton down={down} />
        </>}
      />
      {chatsOpen ? ( // LABIB: the chats panel, closed from the rail (finding #73)
      <div id="lb-chats-panel" className="flex min-w-0 flex-1 flex-col">
        {/* top strip: it drags the window. LABIB: its buttons moved to the icon rail; the workspace switcher fills it ("Personal",
            findings #72, #73) beside a square + whose menu holds Search, New agent and Hire a team (the owner's mock,
            2026-12-04), under the window's own buttons in Arabic on Windows and Linux */}
        <div className="drag lb-rail-panelbar"><WorkspacePanelSlot /><PlusMenu /></div>

        {/* one rail, no headings: the pinned bots as tiles, every other bot, then the groups */}
        {/* LABIB: right-clicking the chats list offers New agent, Add a team, and New section */}
        <nav
          data-drag-scroll
          onContextMenu={contextMenu([
            { label: say('labib.rail.newAgent'), icon: Plus, onSelect: () => openHire(hireBridge(), 'agent') },
            { label: say('labib.hire.open'), icon: Users, onSelect: () => openHire(hireBridge()) },
            ...(foldersOn ? [{ label: t('sidebar.newFolder'), icon: FolderPlus, onSelect: () => ui.openModal({ kind: 'folder', onSave: (name) => newFolder(name) }) }] : []),
          ])}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pt-2 pb-2"
          aria-label={t('sidebar.bots')}
        >
          <FolderCtx.Provider value={folderCtx}>
            {pinned.length || pinnedGroups.length ? (
              // LABIB: the Office manager's tile first, and a row of fewer than three centred (@labib/ui/pinnedTiles): six
              // columns, each tile two wide, so a short row starts half a tile in per tile it lacks
              <ul className="mb-2 grid grid-cols-6 gap-1" aria-label={t('sidebar.pinned')}>
                {pinnedTiles<(typeof pinned)[number] | Group>([...pinned, ...pinnedGroups], (x) => 'bot' in x && x.bot.id === officeManagerId).map(({ item: x, start }) => 'bot' in x ? (
                  <li key={x.bot.id} className="col-span-2 min-w-0" style={{ gridColumnStart: start }}>
                    <BotTile bot={x.bot} selected={selectedGroupId === null && x.bot.id === selectedBotId} unreadCount={botUnreadCount.get(x.bot.id) ?? 0} leader={x.bot.id === officeManagerId} presence={x.presence} />
                  </li>
                // LABIB: Hire a team beside +, the bot wizard, and the icon rail with Settings in the account menu (Usage its own rail icon)
                ) : (
                  <li key={x.id} className="col-span-2 min-w-0" style={{ gridColumnStart: start }}><GroupPinTile group={x} selected={x.id === selectedGroupId} /></li>
                ))}
              </ul>
            ) : null}
            <FolderList
              names={sections.folders.map((f) => f.name)}
              render={(name, handle) => {
                const f = sections.folders.find((x) => x.name === name)!;
                const dropOver = dropTarget?.kind === 'folder' && sameFolder(dropTarget.name, name);
                return (
                  <FolderSection
                    name={name} count={f.bots.length + f.groups.length} folded={folded.has(name)} dropOver={dropOver} onToggle={() => toggleFolder(name)} handle={handle}
                    rows={() => filedRows().filter((r) => inFolder(r, name))}
                  >
                    <BotList
                      rows={f.bots}
                      currentFolder={name}
                      allowFolderDrop={canFolderDrop}
                      dropActive={dropTarget !== null}
                      onDragTarget={handleDragTarget}
                      onDropTarget={handleDropTarget}
                      renderRow={renderBotRow}
                      renderAfter={renderBotThreads}
                    >
                      {f.groups.map((g) => <li key={g.id}><GroupRow group={g} selected={g.id === selectedGroupId} /></li>)}
                    </BotList>
                  </FolderSection>
                );
              }}
            />
            {sections.folders.length ? <div aria-hidden className="h-1.5 shrink-0" /> : null}
            <div
              data-unfiled-drop
              className={cn(
                'squircle flex-1 rounded-row transition-[background-color,box-shadow] duration-150',
                dropTarget?.kind === 'unfiled' && DROP_RING,
                draggingFromFolder && !sections.bots.length && !sections.groups.length && 'flex min-h-[42px] items-center justify-center border border-dashed border-[color-mix(in_srgb,var(--ab-fg)_18%,transparent)]',
              )}
            >
              {draggingFromFolder && !sections.bots.length && !sections.groups.length ? (
                <span className="pointer-events-none text-note text-muted">{t('folders.takeOut')}</span>
              ) : (
                <BotList
                  rows={sections.bots}
                  allowFolderDrop={canFolderDrop}
                  dropActive={dropTarget !== null}
                  onDragTarget={handleDragTarget}
                  onDropTarget={handleDropTarget}
                  renderRow={renderBotRow}
                  renderAfter={renderBotThreads}
                >
                  {sections.groups.map((g) => <li key={g.id}><GroupRow group={g} selected={g.id === selectedGroupId} /></li>)}
                </BotList>
              )}
            </div>
            {teamRows.length ? (
              <section aria-label={t('labib.teamAgent.group')} className="pt-3" data-team-agents="">
                <h3 className="px-2 pb-1 text-note font-medium text-muted">{t('labib.teamAgent.group')}</h3>
                <ul className="flex flex-col gap-px">{teamRows.map((r) => <li key={r.bot.id}>{renderBotRow(r)}{renderBotThreads(r)}</li>)}</ul>
              </section>
            ) : null}
            {!rows.length && !groups.length && !pinnedGroups.length ? (
              cloudLoading ? <div className="flex justify-center px-3 py-8"><Spinner size={14} className="text-muted" /></div>
                : <div className="px-3 py-8 text-center text-ui text-muted">{t('sidebar.noBots')}</div>
            ) : null}
          </FolderCtx.Provider>
        </nav>

        <WhatsNewCard />
        <CloudPromoCard />
        <UpdateRow />
        {/* LABIB: the foot's account, computer picker and Connect apps are on the icon rail's foot now */}
        <div className="h-2 shrink-0" />
      </div>
      ) : <WorkspacePanelSlot hidden /> /* LABIB: closed, the workspace dialogs (a join link, a switch) still show */}

      {chatsOpen ? /* LABIB: nothing to resize while the chats panel is closed */ <ResizeHandle side="end" label={t('sidebar.resize')} width={width} min={240} max={380} onWidth={(w) => setState({ sidebarWidth: w })} onReset={() => setState({ sidebarWidth: SIDEBAR_WIDTH })} /> : null}
    </aside>
  );
}
