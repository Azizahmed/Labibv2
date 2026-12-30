import { applyDelta, groupChatOf, groupChats, messagePreview, setPart, type EventName, type EventPayload, type Message, type Part, type Provider, type Snapshot } from '@appubot/protocol';
import { updateToast } from './store'; // LABIB: the outward action's card turns into its outcome
import { FRAME_RING, arriveMessage, byId, dropGroupMessage, dropMessage, dropThreads, getState, groupThreadOf, hydrate, isChannelThread, isGroupThread, pushToast, seenOnScreen, setState, threadOnScreen, toastHere, ui, updateMessage, upsertBy, upsertThread } from './store';
import { absorbSent, isLocalId } from './outbox';
import { layOverStore, noteServerEvent } from './optimistic';
import { openThread } from './actions';
import { settingsFromServer } from './choices';
import { endsNothingNewRun } from '@appubot/chat-core';
import { t } from './i18n'; // LABIB: the operator's low-credit toast, in the window's language
import { reloadTasks as labibTasksChanged } from '@labib/ui/tasks/host'; // LABIB: My tasks read their list again on `tasks.changed`
import { notesChanged as labibNotesChanged } from '@labib/ui/notes/host'; // Notes read again on `notes.changed`, once their tab was opened
import { meetingsChanged as labibMeetingsChanged } from '@labib/ui/meetings'; // LABIB: Meetings read again on `meetings.changed`
import { knowledgeChanged } from '../features/files/ReferenceFiles'; // LABIB: an agent's reference files read again
import { createOutwardNotices, heldNow, setNetHold } from '@labib/ui/notices'; // LABIB: a bot's outward action counting down with Undo
import { rpc } from './gateway';
import { remember } from './remembered';
import { pagesChanged } from '../features/pages/pagesNav'; // LABIB: Pages reads its list again
import { workflowDeleted, workflowFolders, workflowRun, workflowUpdated, workflowVersions } from '../features/workflows/workflowsClient';
import { workflowChatEdited, workflowChatUpdated } from '../features/workflows/workflowChatClient';
import { forgetChoices } from '../features/providers/useChoices';

const providerChoicesKey = (p: Provider | undefined): string =>
  p ? JSON.stringify([p.installed, p.version ?? '', p.command, p.auth?.state ?? '', p.auth?.account ?? '', p.auth?.plan ?? '']) : '';

type P<E extends EventName> = EventPayload<E>;

// LABIB: a bot's outward action (labib/packages/outward) counting down with Undo, then what became of it, in one card
const outwardNotices = createOutwardNotices({
  push: (id, n) => { pushToast({ ...n, id }); },
  update: (id, n) => updateToast(id, n),
  undo: async (id) => (await rpc('outward.undo', { id })).undone,
  botName: (botId) => getState().bots.find((b) => b.id === botId)?.name,
});

const folderListeners = new Set<() => void>();
/** The Library's folders changed on this computer, here or elsewhere (`features/library/useFolders.ts`). */
export function onLibraryFolders(fn: () => void): () => void {
  folderListeners.add(fn);
  return () => { folderListeners.delete(fn); };
}

const turnListeners = new Set<(threadId: string, botId: string | undefined, status: string) => void>();
/** A reply finished on this computer (Planning & Usage read their numbers again). */
export function onTurnDone(fn: (threadId: string, botId: string | undefined, status: string) => void): () => void {
  turnListeners.add(fn);
  return () => { turnListeners.delete(fn); };
}

function stub(threadId: string, messageId: string): () => Message {
  const now = Date.now();
  return () => ({ id: messageId, threadId, role: 'agent', parts: [], status: 'streaming', via: 'desktop', createdAt: now, updatedAt: now });
}

/**
 * A reply's first word (a delta, a part, a question) for a message not here yet: it comes in through `arriveMessage`,
 * so it takes the working row placed under a message sent from here instead of opening a second one.
 */
function ensureReply(threadId: string, messageId: string): void {
  const c = getState().convo[threadId];
  if (c && !c.byId[messageId]) arriveMessage(threadId, stub(threadId, messageId)());
}

function patchThreadPreview(threadId: string, msg: Message | undefined): void {
  if (!msg) return;
  const preview = messagePreview(msg);
  if (!preview) return;
  setState((s) => ({ threads: s.threads.map((t) => (t.id === threadId ? { ...t, lastMessagePreview: preview, updatedAt: Math.max(t.updatedAt, msg.updatedAt) } : t)) }));
}

/**
 * Single reducer for every gateway event (wired through client.onAny).
 * `hello` carries the snapshot (emitted by GatewayClient after a successful connect).
 */
export function applyEvent(event: EventName | 'hello', payload: unknown): void {
  // changes made here and still on their way stay shown over what the computer says meanwhile (lib/optimistic.ts)
  noteServerEvent(event, payload);
  applyServerEvent(event, payload);
  layOverStore();
}

function applyServerEvent(event: EventName | 'hello', payload: unknown): void {
  switch (event) {
    case 'hello':
      hydrate(payload as Snapshot);
      // settings picks still on their way stay on top (lib/choices.ts)
      settingsFromServer((payload as Snapshot).settings);
      // LABIB: what is counting down on this computer now (the window opened, or came back, mid-countdown)
      // (no gateway yet, as in a test: `rpc` throws at once)
      // and whether it holds its agents' network sends (the Full access note says what is held).
      // The answer is read as the protocol writes it (`heldNow`): a computer of another version may answer without
      // the list, and `for … of` over a missing one threw inside this promise with nothing to catch it
      void Promise.resolve().then(() => rpc('outward.list')).then((r) => { const held = heldNow(r); outwardNotices.resume(held.items); setNetHold(held.netHold); }, () => undefined);
      return;

    /* ---------- bots ---------- */
    case 'bot.updated': {
      const bot = payload as P<'bot.updated'>;
      setState((s) => ({ bots: upsertBy(s.bots, bot, byId), selectedBotId: s.selectedBotId ?? bot.id }));
      return;
    }
    case 'character.updated': {
      const c = payload as P<'character.updated'>;
      setState((s) => ({ characters: upsertBy(s.characters, c, byId), charactersSupported: true }));
      return;
    }
    case 'character.removed': {
      const { id } = payload as P<'character.removed'>;
      setState((s) => ({ characters: s.characters.filter((c) => c.id !== id) }));
      return;
    }
    case 'bot.deleted': {
      const { id } = payload as P<'bot.deleted'>;
      dropThreads(getState().threads.filter((t) => t.botId === id).map((t) => t.id));
      setState((s) => {
        const bots = s.bots.filter((b) => b.id !== id);
        const lostSelection = s.selectedBotId === id;
        const threadPick = { ...s.threadPick };
        delete threadPick[id];
        return {
          ...(lostSelection ? { rightOpen: false } : {}),
          bots, threadPick,
          skills: s.skills.filter((k) => k.botId !== id),
          routines: s.routines.filter((r) => r.botId !== id),
          selectedBotId: lostSelection ? (bots[0]?.id ?? null) : s.selectedBotId,
        };
      });
      ui.syncSelection();
      return;
    }

    /* ---------- threads ---------- */
    case 'thread.updated': {
      upsertThread(payload as P<'thread.updated'>);
      ui.syncSelection();
      return;
    }
    case 'thread.deleted': {
      const { id } = payload as P<'thread.deleted'>;
      // the thread on screen goes back to the bot's current one
      dropThreads([id]);
      ui.syncSelection();
      return;
    }

    /* ---------- messages ---------- */
    case 'message.created': {
      const m = payload as P<'message.created'>;
      // a message sent from here: its copy gives way (same row) and nothing more goes out for it; the bot's reply takes
      // the working row under it (lib/outbox.ts)
      if (m.role === 'user' && m.clientId && isLocalId(m.clientId)) absorbSent(m.clientId);
      arriveMessage(m.threadId, m);
      // (a routine's prompt never is the preview: its reply is, unless that had nothing to say)
      if (m.role === 'user' && m.via !== 'routine') patchThreadPreview(m.threadId, m);
      return;
    }
    case 'message.delta': {
      const d = payload as P<'message.delta'>;
      ensureReply(d.threadId, d.messageId);
      updateMessage(d.threadId, d.messageId, (m) => {
        const existing = m.parts[d.partIndex];
        if (existing) m.parts[d.partIndex] = { ...existing } as Part; // never mutate the previous snapshot's part
        applyDelta(m, d.partIndex, d.partType, d.delta);
        if (m.status !== 'streaming') m.status = 'streaming';
      }, stub(d.threadId, d.messageId));
      return;
    }
    case 'message.part': {
      const d = payload as P<'message.part'>;
      ensureReply(d.threadId, d.messageId);
      updateMessage(d.threadId, d.messageId, (m) => { setPart(m, d.partIndex, d.part); }, stub(d.threadId, d.messageId));
      return;
    }
    case 'message.reactions': {
      const d = payload as P<'message.reactions'>;
      updateMessage(d.threadId, d.messageId, (m) => { m.reactions = d.reactions; });
      return;
    }
    case 'message.completed': {
      const d = payload as P<'message.completed'>;
      updateMessage(d.threadId, d.messageId, (m) => {
        m.status = d.status;
        m.stopReason = d.stopReason;
        m.error = d.error;
        // what the bot offered as your next step with this reply (the pills under it: features/chat/Suggestions.tsx)
        if (d.followUps) m.followUps = d.followUps;
        m.updatedAt = Date.now();
      });
      const s = getState();
      // a routine's run with nothing to say ("✓") folds away in the chat: not the preview, not unread (the computer says
      // so; one from before `nothingNew` is read here from what the chat holds)
      const conv = s.convo[d.threadId];
      const nothingNew = d.status === 'complete' && (d.nothingNew ?? (!!conv && endsNothingNewRun(conv.ids.map((id) => conv.byId[id]!).filter(Boolean), d.messageId)));
      if (!nothingNew) patchThreadPreview(d.threadId, conv?.byId[d.messageId]);
      // a reply you haven't looked at yet: a dot on the thread and its bot (Telegram chats are read in Telegram)
      const seen = threadOnScreen(s, d.threadId) && document.hasFocus();
      const known = s.threads.some((t) => t.id === d.threadId);
      if (known && !isChannelThread(s, d.threadId) && !isGroupThread(s, d.threadId) && d.status !== 'cancelled' && !seen && !nothingNew) ui.markUnread(d.threadId, d.messageId);
      if (d.status === 'error' && !seenOnScreen(s, d.threadId) && toastHere(s)) {
        pushToast({ title: t('labib.chat.toast.runFailed'), body: d.error ?? t('labib.chat.toast.runFailedBody'), level: 'error', threadId: d.threadId }); // LABIB: in the window's language
      }
      const botId = s.threads.find((th) => th.id === d.threadId)?.botId;
      for (const fn of turnListeners) { try { fn(d.threadId, botId, d.status); } catch { /* ignore */ } }
      return;
    }
    case 'question.asked': {
      const q = payload as P<'question.asked'>;
      ensureReply(q.threadId, q.messageId);
      updateMessage(q.threadId, q.messageId, (m) => {
        if (!m.parts.some((p) => p.type === 'question' && p.questionId === q.questionId)) {
          m.parts.push({ type: 'question', questionId: q.questionId, question: q.question, options: q.options });
        }
      }, stub(q.threadId, q.messageId));
      if (!seenOnScreen(getState(), q.threadId) && toastHere(getState())) {
        // a member's question in a group opens the room, never its hidden thread
        const room = groupThreadOf(getState(), q.threadId);
        // LABIB: its title in the window's language
        pushToast({ title: t('labib.app.q.toast'), body: q.question, level: 'info', ...(room ? { groupId: room.groupId, groupChatId: room.chatId } : { threadId: q.threadId }) });
      }
      return;
    }

    /* ---------- permissions ---------- */
    case 'permission.requested': {
      const p = payload as P<'permission.requested'>;
      setState((s) => ({ pendingPermissions: upsertBy(s.pendingPermissions, p, byId) }));
      if (!seenOnScreen(getState(), p.threadId) && toastHere(getState())) {
        const room = groupThreadOf(getState(), p.threadId);
        pushToast({ title: t('labib.chat.toast.approval'), body: p.title, level: 'warning', /* LABIB: «مطلوب إذنك» */ ...(room ? { groupId: room.groupId, groupChatId: room.chatId } : { threadId: p.threadId }) });
      }
      return;
    }
    case 'permission.resolved': {
      const { id } = payload as P<'permission.resolved'>;
      setState((s) => ({ pendingPermissions: s.pendingPermissions.filter((p) => p.id !== id) }));
      return;
    }

    /* ---------- computer ---------- */
    // live view's pictures go to a phone watching the screen; this window is on that screen already
    case 'computer.live':
    case 'computer.liveVideo':
    case 'computer.liveState':
      return;
    case 'computer.status':
      setState({ computer: payload as P<'computer.status'> });
      return;
    case 'computer.frame': {
      const f = payload as P<'computer.frame'>;
      setState((s) => ({
        frame: f,
        actionFrames: f.action || f.threadId ? [...s.actionFrames.filter((x) => x.id !== f.id), f].slice(-FRAME_RING) : s.actionFrames,
      }));
      return;
    }
    case 'computer.action': {
      const a = payload as P<'computer.action'>;
      setState((s) => ({ lastAction: a, actions: [...s.actions, a].slice(-FRAME_RING) }));
      return;
    }

    /* ---------- providers ---------- */
    case 'provider.updated': {
      const p = payload as P<'provider.updated'>;
      const prev = getState().providers.find((x) => x.id === p.id);
      if (prev && providerChoicesKey(prev) !== providerChoicesKey(p)) forgetChoices((id) => id === p.id);
      setState((s) => ({ providers: upsertBy(s.providers, p, byId) }));
      return;
    }
    case 'providers.updated': {
      const next = payload as P<'providers.updated'>;
      const prev = new Map(getState().providers.map((x) => [x.id, x]));
      const changed = new Set(next.filter((p) => {
        const old = prev.get(p.id);
        return old && providerChoicesKey(old) !== providerChoicesKey(p);
      }).map((p) => p.id));
      if (changed.size) forgetChoices((id) => changed.has(id));
      setState({ providers: next });
      return;
    }
    case 'providers.limits':
      setState({ limits: payload as P<'providers.limits'>, limitsSupported: true });
      return;

    /* ---------- skills & teach ---------- */
    case 'skill.updated': {
      const k = payload as P<'skill.updated'>;
      setState((s) => ({ skills: upsertBy(s.skills, k, (x) => `${x.botId ?? ''}/${x.name}`) }));
      return;
    }
    case 'skill.deleted': {
      const d = payload as P<'skill.deleted'>;
      setState((s) => ({ skills: s.skills.filter((k) => !(k.name === d.name && (k.botId ?? '') === d.botId)) }));
      return;
    }
    case 'teach.updated': {
      const tc = payload as P<'teach.updated'>; // LABIB: `tc`, so `t` says the toasts in the window's language
      const prev = getState().teach;
      setState({ teach: tc.status === 'cancelled' ? null : tc });
      if (tc.status === 'done' && prev?.status !== 'done') {
        pushToast({ title: t('labib.chat.toast.skillSaved'), body: tc.skillName ? t('labib.chat.toast.skillReady', { name: tc.skillName }) : t('labib.chat.toast.skillLearned'), level: 'success', threadId: tc.threadId });
        if (tc.threadId) void openThread(tc.threadId);
        setTimeout(() => { if (getState().teach?.id === tc.id) setState({ teach: null }); }, 4000);
      } else if (tc.status === 'error') {
        pushToast({ title: t('labib.chat.toast.teachFailed'), body: tc.error ?? t('labib.chat.toast.teachFailedBody'), level: 'error' });
      }
      return;
    }

    /* ---------- routines, channels ---------- */
    case 'routine.updated': {
      const r = payload as P<'routine.updated'>;
      setState((s) => ({ routines: upsertBy(s.routines, r, byId) }));
      return;
    }
    case 'routine.deleted': {
      const { id } = payload as P<'routine.deleted'>;
      setState((s) => ({ routines: s.routines.filter((r) => r.id !== id) }));
      return;
    }
    case 'group.updated': {
      const g = payload as P<'group.updated'>;
      setState((s) => ({ groups: upsertBy(s.groups, g, byId), groupsSupported: true }));
      return;
    }
    case 'group.removed': {
      const { id } = payload as P<'group.removed'>;
      setState((s) => {
        const gone = s.groups.find((g) => g.id === id);
        const keys = gone ? groupChats(gone).map((c) => c.id) : [id];
        const groupMessages = { ...s.groupMessages }; const groupLoaded = { ...s.groupLoaded }; const groupMore = { ...s.groupMore };
        for (const k of keys) { delete groupMessages[k]; delete groupLoaded[k]; delete groupMore[k]; }
        return { groups: s.groups.filter((g) => g.id !== id), groupMessages, groupLoaded, groupMore, ...(s.selectedGroupId === id ? { selectedGroupId: null } : {}) };
      });
      return;
    }
    case 'group.message': {
      const m = payload as P<'group.message'>;
      setState((s) => {
        const key = groupChatOf(m);
        const list = s.groupMessages[key] ?? [];
        // a message sent from here: its copy (same clientId) gives way
        const rest = list.filter((x) => x.id !== m.id && !(m.clientId && x.clientId === m.clientId));
        return { groupMessages: { ...s.groupMessages, [key]: [...rest, m].sort((a, b) => a.createdAt - b.createdAt) } };
      });
      // (its toast, when one is due, comes from the computer's own notice: the `notification` event)
      return;
    }
    case 'channel.updated': {
      const c = payload as P<'channel.updated'>;
      setState((s) => ({ channels: upsertBy(s.channels, c, (x) => x.id) }));
      return;
    }
    case 'channel.removed': {
      const { id } = payload as P<'channel.removed'>;
      setState((s) => ({ channels: s.channels.filter((c) => c.id !== id) }));
      return;
    }
    case 'messenger.updated': {
      const m = payload as P<'messenger.updated'>;
      setState((s) => ({ messengers: upsertBy(s.messengers, m, (x) => x.id) }));
      return;
    }
    case 'messenger.removed': {
      const { id } = payload as P<'messenger.removed'>;
      setState((s) => ({ messengers: s.messengers.filter((m) => m.id !== id) }));
      return;
    }
    case 'apps.updated':
      setState({ apps: payload as P<'apps.updated'> });
      return;
    /* custom connectors: Settings › Apps keeps them while it shows them (features/apps/connectorsData) */
    case 'connectors.updated':
      return;

    /* ---------- devices & pairing ---------- */
    case 'device.updated': {
      const d = payload as P<'device.updated'>;
      setState((s) => ({ devices: upsertBy(s.devices, d, byId) }));
      return;
    }
    case 'device.deleted': {
      const { id } = payload as P<'device.deleted'>;
      setState((s) => ({ devices: s.devices.filter((d) => d.id !== id) }));
      return;
    }
    case 'pairing.updated':
      setState({ pairing: payload as P<'pairing.updated'> });
      return;
    case 'connect.status':
      // AppuBot Connect's state also rides system.updated; this keeps the Devices row fresh between those
      setState((s) => (s.system ? { system: { ...s.system, connect: payload as P<'connect.status'> } } : {}));
      return;

    /* ---------- files, settings, system ---------- */
    case 'file.created': {
      const f = payload as P<'file.created'>;
      setState((s) => ({ files: [f, ...s.files.filter((x) => x.id !== f.id)].slice(0, 100) }));
      if (f.mimeType === 'text/html') pagesChanged(f); // LABIB
      return;
    }
    case 'file.updated': { // LABIB: a page put in Pages or taken out: its card in the chat says so (feedback 2026-12-28 #5)
      const f = payload as P<'file.updated'>;
      setState((s) => ({ files: f.deleted ? s.files.filter((x) => x.id !== f.id) : s.files.map((x) => (x.id === f.id ? { ...x, inPages: f.inPages } : x)) })); // a deleted page leaves the list (2026-12-29 #3)
      pagesChanged(f);
      const conv = f.threadId ? getState().convo[f.threadId] : undefined;
      for (const m of conv ? Object.values(conv.byId) : []) {
        if (!m.parts.some((p) => p.type === 'page' && p.file.id === f.id)) continue;
        updateMessage(f.threadId!, m.id, (x) => { x.parts = x.parts.map((p) => (p.type === 'page' && p.file.id === f.id ? { ...p, file: { ...p.file, inPages: f.inPages, deleted: f.deleted } } : p)); }); // one that arrives after its message is there again
      }
      return;
    }
    case 'settings.updated':
      settingsFromServer(payload as P<'settings.updated'>);
      return;
    case 'system.updated':
      setState({ system: payload as P<'system.updated'> });
      return;
    case 'voice.status':
      setState({ voice: payload as P<'voice.status'> });
      return;
    case 'voice.allowance': // LABIB: the spoken minutes changed (a reply was read, an hour was bought, signed in or out)
      setState({ voiceAllowance: payload as P<'voice.allowance'> });
      return;
    case 'voice.speak.audio': // LABIB: a streamed reading's next piece: the speaker takes it itself (features/voice/speech.ts)
    case 'voice.live.event': // LABIB: a live call's events: the call takes them itself (features/voice/liveCall.ts)
      return;
    case 'notification': {
      const n = payload as P<'notification'>;
      // main sends a notice here only while the app is in front, or when its OS notification couldn't go out. A
      // question or an approval has its own toast (above) then, unless that one stayed away for an OS notification
      // that failed
      // A notice about the thread on screen (a reply that just finished there) needs none
      const s = getState();
      if (n.threadId && seenOnScreen(s, n.threadId) && document.hasFocus()) return;
      if (n.kind && toastHere(s)) return;
      // a group's notice (a member's report, its goal done or stuck): the room on screen needs none
      if (n.groupId && s.selectedGroupId === n.groupId && s.settingsSection === null) return;
      pushToast({ id: n.id, title: n.title, body: n.body, level: n.level, threadId: n.threadId, ...(n.groupId ? { groupId: n.groupId } : {}) });
      return;
    }
    /* ---------- AppuBot Cloud: the Mac's account (features/cloud keeps it; main raises the notices) ---------- */
    case 'cloudAccount.updated':
      return;
    case 'cloudAccount.notice':
      // LABIB: the backend's low-credit warning, only ever on Labib's operator accounts (ALERT_ACCOUNTS)
      if ((payload as P<'cloudAccount.notice'>).kind === 'credit_low') pushToast({ title: t('labib.cloud.creditLow.title'), body: t('labib.cloud.creditLow.body'), level: 'warning' });
      return;
    /* a sign-in run on this computer for a device elsewhere: its dialog follows it (features/cloud/CloudAgentLogin) */
    case 'provider.login':
      return;
    // LABIB: one Labib on the person's computers: this computer's is followed apart (features/cloud/oneLabib.ts)
    case 'sync.updated':
      return;
    // LABIB: the Browser tab (@labib/ui's BrowserPanel) listens for its own bot's pages and reads `web.tabs` again
    case 'web.tabs.changed':
    // LABIB: Labib in Chrome: a sign-in to answer is asked about by @labib/ui's SignInRequests; a shared tab's are the browser's
    case 'signin.changed':
    case 'tabs.request':
    case 'tabs.cancel':
    // LABIB: the workspaces changed (labib/packages/workspaces): the switcher keeps them itself (@labib/ui, wave 2)
    case 'workspaces.updated':
      return;
    // LABIB: My tasks changed on the computer on screen: the page and the rail's badge read the list again (@labib/ui/tasks)
    case 'tasks.changed':
      void labibTasksChanged();
      return;
    // Notes changed on the computer on screen (made, edited, removed here or on another screen): the list, and the open
    // note when it is the one and nothing typed here waits (@labib/ui/notes)
    case 'notes.changed':
      labibNotesChanged(payload as P<'notes.changed'>);
      return;
    // LABIB: Meetings changed on the computer on screen
    case 'meetings.changed':
      labibMeetingsChanged(payload as P<'meetings.changed'>);
      return;
    // LABIB: an agent's reference files changed (labib/packages/knowledge): the Files tab reads them again
    case 'knowledge.changed':
      knowledgeChanged(payload as P<'knowledge.changed'>);
      return;
    // LABIB: an agent's accounts changed (contract 4): its page reads `accounts.list` again itself
    case 'accounts.updated':
      return;
    // LABIB: a bot's outward action started its countdown, and how it ended (@labib/ui/notices)
    case 'outward.pending':
      outwardNotices.pending(payload as P<'outward.pending'>);
      return;
    case 'outward.settled':
      outwardNotices.settled(payload as P<'outward.settled'>);
      return;
    case 'backup.status':
      remember('backup', payload as P<'backup.status'>);
      return;
    case 'message.deleted': {
      const { threadId, messageId } = payload as P<'message.deleted'>;
      dropMessage(threadId, messageId);
      return;
    }
    case 'dashboard.updated':
      remember('dashboard', payload as P<'dashboard.updated'>);
      return;
    case 'library.folders':
      for (const fn of folderListeners) { try { fn(); } catch { /* ignore */ } }
      return;
    case 'workflow.updated':
      workflowUpdated(payload as P<'workflow.updated'>);
      return;
    case 'workflow.deleted':
      workflowDeleted((payload as P<'workflow.deleted'>).id);
      return;
    case 'workflow.run':
      workflowRun(payload as P<'workflow.run'>);
      return;
    case 'workflow.folders':
      workflowFolders(payload as P<'workflow.folders'>);
      return;
    case 'workflow.versions':
      workflowVersions(payload as P<'workflow.versions'>);
      return;
    case 'workflow.chat':
      workflowChatUpdated(payload as P<'workflow.chat'>);
      return;
    case 'workflow.chat.edit':
      workflowChatEdited(payload as P<'workflow.chat.edit'>);
      return;
    case 'group.messageDeleted': {
      const { groupId, chatId, messageId } = payload as P<'group.messageDeleted'>;
      dropGroupMessage(groupId, chatId, messageId);
      return;
    }

    default: {
      const exhaustive: never = event;
      void exhaustive;
    }
  }
}
