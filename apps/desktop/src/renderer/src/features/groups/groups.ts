// Groups of bots (protocol groups.ts): reading a room, posting to it (shown at once as a copy until the computer's
// message arrives: lib/events.ts swaps it by clientId), making and changing groups. The computer tells who is working
// (`Group.working`) and what the bots say (`group.message`).
import { currentGroupChat, groupChats, type Group, type GroupMessage, type MethodParams } from '@appubot/protocol';
import { rpc, upload } from '../../lib/gateway'; // LABIB: `upload`, a room's attached files
import { toastCallError } from '../../lib/actions';
import { t as tr } from '../../lib/i18n'; // LABIB: the failures and the delete confirmation in the interface's language (labib.ft.gr.*)
import { byId, getState, setState, ui, upsertBy, useStore } from '../../lib/store';

let seq = 0;

/** the newest messages read when a room opens; older ones come a page at a time as you scroll up */
const FIRST_PAGE = 200;
const OLDER_PAGE = 100;

/**
 * A group thread's newest messages, once per thread (and again after a reconnect: `groupLoaded` is cleared on
 * hydrate). `groupMessages`/`groupLoaded` are keyed by the thread's id (the group's own for its first thread).
 * False when the computer couldn't be read (the room offers Try again).
 */
export async function loadGroup(groupId: string, chatId: string): Promise<boolean> {
  const s = getState();
  if (s.groupLoaded[chatId]) return true;
  try {
    // a computer from before group threads has only the first, whose id is the group's: it takes no chatId
    const r = await rpc('groups.history', { id: groupId, ...(chatId !== groupId ? { chatId } : {}), limit: FIRST_PAGE });
    setState((st) => {
      const locals = (st.groupMessages[chatId] ?? []).filter((m) => m.id.startsWith('local:') && !r.messages.some((x) => x.clientId && x.clientId === m.clientId));
      return {
        groupMessages: { ...st.groupMessages, [chatId]: [...r.messages, ...locals] },
        groupLoaded: { ...st.groupLoaded, [chatId]: true },
        groupMore: { ...st.groupMore, [chatId]: r.hasMore },
      };
    });
    return true;
  } catch (e) { toastCallError(e, tr('labib.ft.gr.readFailed') /* LABIB */); return false; }
}

/** The page before the oldest message read, put in front of it. False when there was nothing more or it failed. */
export async function loadOlderGroup(groupId: string, chatId: string): Promise<boolean> {
  const s = getState();
  const oldest = (s.groupMessages[chatId] ?? []).find((m) => !m.id.startsWith('local:'));
  if (!s.groupMore[chatId] || !oldest) return false;
  try {
    const r = await rpc('groups.history', { id: groupId, ...(chatId !== groupId ? { chatId } : {}), before: oldest.createdAt, limit: OLDER_PAGE });
    setState((st) => {
      const list = st.groupMessages[chatId] ?? [];
      const known = new Set(list.map((m) => m.id));
      return {
        groupMessages: { ...st.groupMessages, [chatId]: [...r.messages.filter((m) => !known.has(m.id)), ...list] },
        groupMore: { ...st.groupMore, [chatId]: r.hasMore },
      };
    });
    return r.messages.length > 0;
  } catch (e) { toastCallError(e, tr('labib.ft.gr.readFailed') /* LABIB */); return false; }
}

/**
 * Post to one of the group's threads: shown at once, sent behind. False when the computer didn't take it: the copy
 * goes and the words go back to the composer. LABIB: `files`, attached in the composer: uploaded to the computer first
 * (`POST /api/files`, through the channel to a remote one), then each member that answers gets them in its own inbox
 * (the core's GroupsService).
 */
export async function sendGroupMessage(groupId: string, chatId: string, text: string, files: readonly File[] = []): Promise<boolean> {
  const t = text.trim();
  if (!t && !files.length) return false;
  const clientId = `local:g${Date.now().toString(36)}${(seq++).toString(36)}`;
  const at = chatId !== groupId ? { chatId } : {};
  const shown = files.map((f, i) => ({ id: `${clientId}:${i}`, name: f.name, mimeType: f.type || 'application/octet-stream', size: f.size, url: '' }));
  const copy: GroupMessage = { id: clientId, groupId, ...at, from: { kind: 'user' }, text: t, mentions: [], hop: 0, clientId, ...(shown.length ? { files: shown } : {}), createdAt: Date.now() };
  setState((s) => ({ groupMessages: { ...s.groupMessages, [chatId]: [...(s.groupMessages[chatId] ?? []), copy] } }));
  try {
    const attachments: { id: string }[] = [];
    for (const f of files) attachments.push({ id: (await upload(f, f.name)).id });
    const m = await rpc('groups.send', { id: groupId, ...at, text: t, clientId, attachments });
    setState((s) => ({ groupMessages: { ...s.groupMessages, [chatId]: (s.groupMessages[chatId] ?? []).map((x) => (x.id === clientId ? m : x)).filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i) } }));
    return true;
  } catch (e) {
    setState((s) => ({ groupMessages: { ...s.groupMessages, [chatId]: (s.groupMessages[chatId] ?? []).filter((x) => x.id !== clientId) } }));
    toastCallError(e, tr('labib.ft.gr.notSent') /* LABIB */);
    return false;
  }
}

/** When each member started on its current work (`groupId:botId`), from when this window first heard of it. */
const workingSince = new Map<string, number>();

/** Since when a member has been working: kept across the room's re-renders and visits, so its timer doesn't restart. */
export function memberWorkingSince(groupId: string, botId: string): number {
  const key = `${groupId}:${botId}`;
  const at = workingSince.get(key);
  if (at !== undefined) return at;
  const now = Date.now();
  workingSince.set(key, now);
  return now;
}

/** Note who started and stopped working (each change of the groups): a member that stopped starts afresh next time. */
export function trackGroupWork(groups: readonly Group[], now = Date.now()): void {
  const on = new Set(groups.flatMap((g) => g.working.map((b) => `${g.id}:${b}`)));
  for (const key of workingSince.keys()) if (!on.has(key)) workingSince.delete(key);
  for (const key of on) if (!workingSince.has(key)) workingSince.set(key, now);
}
useStore.subscribe((s, prev) => { if (s.groups !== prev.groups) trackGroupWork(s.groups); });

/** A new thread in the group (the computer reuses an empty current one); every member starts it afresh. */
export async function newGroupChat(groupId: string): Promise<void> {
  try {
    const g = await rpc('groups.newChat', { id: groupId });
    setState((s) => ({ groups: upsertBy(s.groups, g, byId) }));
  } catch (e) { toastCallError(e, tr('labib.ft.gr.newThreadFailed') /* LABIB */); }
}

/** Open one of the group's threads: at once here, then on the computer (a bot's post goes to the current one). */
export async function openGroupChat(groupId: string, chatId: string): Promise<void> {
  const before = getState().groups.find((g) => g.id === groupId);
  if (!before || currentGroupChat(before).id === chatId) return;
  setState((s) => ({ groups: s.groups.map((g) => (g.id === groupId ? { ...g, chats: groupChats(g), currentChatId: chatId } : g)) }));
  try {
    const g = await rpc('groups.useChat', { id: groupId, chatId });
    setState((s) => ({ groups: upsertBy(s.groups, g, byId) }));
  } catch (e) {
    setState((s) => ({ groups: s.groups.map((g) => (g.id === groupId ? before : g)) }));
    toastCallError(e, tr('labib.ft.gr.openFailed') /* LABIB */);
  }
}

export async function stopGroup(id: string): Promise<void> {
  try { await rpc('groups.stop', { id }); } catch (e) { toastCallError(e); }
}

export async function createGroup(p: { name: string; botIds: string[]; leadId?: string; /* LABIB: the room's own hop limit */ hopsMax?: number }): Promise<Group | undefined> {
  try {
    const g = await rpc('groups.create', p);
    setState((s) => ({ groups: upsertBy(s.groups, g, byId) }));
    ui.selectGroup(g.id);
    return g;
  } catch (e) { toastCallError(e, tr('labib.ft.gr.makeFailed') /* LABIB */); return undefined; }
}

/** Change a group; its model pick shows at once (and goes back if the computer refuses it). */
export async function updateGroup(id: string, patch: MethodParams<'groups.update'>['patch']): Promise<Group | undefined> {
  const before = getState().groups.find((g) => g.id === id);
  if (before && (patch.providerId !== undefined || patch.modelId !== undefined || patch.effort !== undefined || patch.pinned !== undefined)) {
    const next: Group = { ...before };
    if (patch.pinned !== undefined) { if (patch.pinned) next.pinned = true; else delete next.pinned; }
    if (patch.providerId === '') { delete next.providerId; delete next.modelId; delete next.effort; }
    else if (patch.providerId !== undefined) { if (patch.providerId !== before.providerId) { delete next.modelId; delete next.effort; } next.providerId = patch.providerId; }
    if (patch.modelId !== undefined) { if (patch.modelId) next.modelId = patch.modelId; else delete next.modelId; }
    if (patch.effort !== undefined) { if (patch.effort) next.effort = patch.effort; else delete next.effort; }
    setState((s) => ({ groups: s.groups.map((g) => (g.id === id ? next : g)) }));
  }
  try {
    const g = await rpc('groups.update', { id, patch });
    setState((s) => ({ groups: upsertBy(s.groups, g, byId) }));
    return g;
  } catch (e) {
    if (before) setState((s) => ({ groups: s.groups.map((g) => (g.id === id ? before : g)) }));
    toastCallError(e, tr('labib.ft.gr.changeFailed') /* LABIB */);
    return undefined;
  }
}

export function deleteGroup(g: Group): void {
  ui.openModal({
    // LABIB: Arabic
    kind: 'confirm', title: tr('labib.ft.gr.deleteTitle', { name: g.name }), body: tr('labib.ft.gr.deleteBody'), confirmLabel: tr('labib.ft.gr.deleteConfirm'), danger: true,
    onConfirm: async () => {
      try {
        await rpc('groups.delete', { id: g.id });
        setState((s) => ({ groups: s.groups.filter((x) => x.id !== g.id), ...(s.selectedGroupId === g.id ? { selectedGroupId: null } : {}) }));
      } catch (e) { toastCallError(e, tr('labib.ft.gr.deleteFailed') /* LABIB */); }
    },
  });
}
