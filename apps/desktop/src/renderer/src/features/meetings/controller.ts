/**
 * Meetings controller in the renderer: connects `startMeetingCapture` + turn-based TinyASR worker (`@labib/dictation/meeting`)
 * + gateway RPC (`meetings.*`) + Notes/Tasks/Chat actions. Real Share screen + microphone + TinyASR run by default;
 * pass `?meetings=sim` in the URL to simulate bilingual live turns without hardware.
 */
import { getLocale } from '@appubot/chat-core';
import { buildMinutesPrompt } from '@labib/meetings';
import { startMeetingHearing, type MeetingChannel, type MeetingHearing } from '@labib/dictation/meeting';
import { meetingsUi, patchLiveMeeting, reloadMeetings, setMeetingsUi, type MeetingsBridge } from '@labib/ui/meetings';
import { setTasksUi } from '@labib/ui/tasks';
import { showNote } from '@labib/ui/notes/host';
import type { Meeting, MeetingLanguage, MeetingSegment } from '@appubot/protocol';
import { confirm, openBot, openThread, sendMessage } from '../../lib/actions';
import { rpc } from '../../lib/gateway';
import { t } from '../../lib/i18n';
import { native } from '../../lib/native';
import { isLocalId } from '../../lib/outbox';
import { dismissToast, getState, pushToast, useStore } from '../../lib/store';
import { drafts } from '../chat/attachments';
import { notesBridge } from '../tasks/TasksHost';
import { MeetingCaptureError, startMeetingCapture, type MeetingCapture } from './capture';

const IS_SIM = typeof location !== 'undefined' && new URLSearchParams(location.search).get('meetings') === 'sim';

const MOCK_LINES: { speaker: MeetingChannel; text: string; lang: string }[] = [
  { speaker: 'others', text: 'Let us confirm the Q2 supplier timeline before Friday.', lang: 'en' },
  { speaker: 'you', text: 'تمام، نعتمد الجدول المبدئي ونرسل الملخص للفريق اليوم.', lang: 'ar' },
  { speaker: 'others', text: 'Sounds good — please share the updated budget breakdown as well.', lang: 'en' },
  { speaker: 'you', text: 'أكيد، راح نربط الخطوات بالمهام مباشرة بعد الاجتماع.', lang: 'ar' },
];

let capture: MeetingCapture | null = null;
let hearing: MeetingHearing | null = null;
let flushTimer: ReturnType<typeof setInterval> | null = null;
let mockTimer: ReturnType<typeof setInterval> | null = null;
let mockIdx = 0;
let pendingSegments: MeetingSegment[] = [];
let segSeq = 0;
let activeId: string | null = null;

const nextSegId = () => `seg_${Date.now().toString(36)}_${(++segSeq).toString(36)}`;

async function flushPending(): Promise<void> {
  if (!activeId || !pendingSegments.length) return;
  const batch = pendingSegments;
  pendingSegments = [];
  try {
    await rpc('meetings.append', { id: activeId, segments: batch });
  } catch {
    pendingSegments = [...batch, ...pendingSegments];
  }
}

function addCommittedSegment(seg: MeetingSegment): void {
  const live = meetingsUi().live;
  if (!live || live.meetingId !== activeId) return;
  pendingSegments.push(seg);
  patchLiveMeeting({
    segments: [...live.segments, seg],
    partials: { ...live.partials, [seg.speaker]: '' },
  });
}

function stopTimers(): void {
  if (flushTimer) { clearInterval(flushTimer); flushTimer = null; }
  if (mockTimer) { clearInterval(mockTimer); mockTimer = null; }
}

function cleanupLocal(): void {
  stopTimers();
  try { capture?.stop(); } catch { /* ignore */ }
  capture = null;
  native().setMeetingActive?.(false);
}

function startMockStream(mode: 'online' | 'screen' | 'in-person'): void {
  mockIdx = 0;
  mockTimer = setInterval(() => {
    const live = meetingsUi().live;
    if (!live || live.status !== 'listening') return;
    const item = MOCK_LINES[mockIdx % MOCK_LINES.length]!;
    mockIdx++;
    const speaker: MeetingChannel = mode === 'in-person' ? 'room' : item.speaker;
    addCommittedSegment({
      id: nextSegId(),
      atMs: Math.max(0, Date.now() - live.startedAt),
      speaker,
      text: item.text,
      lang: item.lang,
    });
  }, 3_200);
}

function isMeetingsUnavailableError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code ?? '';
  if (code === 'unavailable' || code === 'method_not_found') return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /unknown method:\s*meetings\./i.test(msg);
}

function formatStartError(err: unknown): string {
  if (err instanceof MeetingCaptureError) {
    if (err.code === 'cancelled') return t('labib.meetings.error.cancelled');
    if (err.code === 'no_display_media') return t('labib.meetings.error.noDisplayMedia');
    if (err.code === 'no_system_audio') return t('labib.meetings.error.noSystemAudio');
    if (err.code === 'mic_denied') return t('labib.meetings.error.micDenied');
  }
  if (isMeetingsUnavailableError(err)) return t('labib.meetings.unavailable');
  return t('labib.meetings.error.startFailed', { detail: err instanceof Error ? err.message : String(err) });
}

async function startLive(o: {
  botId: string;
  threadId?: string;
  mode: 'online' | 'screen' | 'in-person';
  language: MeetingLanguage;
  title: string;
  screenId?: string;
}): Promise<boolean> {
  if (meetingsUi().live) {
    pushToast({ title: t('labib.meetings.alreadyLive'), level: 'info' });
    return false;
  }

  // Tell Electron which screen/window was picked before triggering getDisplayMedia.
  if (o.screenId !== undefined) {
    native().pickScreen?.(o.screenId || null);
  }

  // Buffer any PCM captured before the meeting RPC + TinyASR worker finish initializing.
  const earlyPcm: { channel: MeetingChannel; pcm: Int16Array }[] = [];
  let localCapture: MeetingCapture | null = null;

  if (!IS_SIM) {
    try {
      // Open Share Screen / Tab picker FIRST inside the click gesture so Chrome/Edge never rejects it.
      localCapture = await startMeetingCapture(
        o.mode,
        (channel, pcm) => {
          if (hearing) hearing.push(channel, pcm);
          else if (earlyPcm.length < 400) earlyPcm.push({ channel, pcm });
        },
        (channel) => {
          if (channel === 'others') {
            pushToast({ title: t('labib.meetings.error.noSystemAudio'), level: 'info' });
          }
        },
      );
    } catch (e) {
      if (e instanceof MeetingCaptureError && e.code === 'cancelled') {
        return false;
      }
      throw new Error(formatStartError(e));
    }
  }

  let created: Meeting;
  try {
    created = await rpc('meetings.start', {
      title: o.title,
      mode: o.mode,
      language: o.language,
      botId: o.botId,
      ...(o.threadId ? { threadId: o.threadId } : {}),
    });
  } catch (e) {
    localCapture?.stop();
    if (isMeetingsUnavailableError(e)) setMeetingsUi({ unavailable: true });
    pushToast({ title: formatStartError(e), level: 'error' });
    return false;
  }

  capture = localCapture;
  activeId = created.id;
  pendingSegments = [];
  const startedAt = Date.now();
  const screenLabel = localCapture?.screenLabel || (IS_SIM && o.mode === 'screen' ? 'Demo Tab' : '');
  setMeetingsUi({
    live: {
      meetingId: created.id,
      title: created.title,
      botId: o.botId,
      ...(o.threadId ? { threadId: o.threadId } : {}),
      mode: o.mode,
      language: o.language,
      status: 'listening',
      downloadProgress: null,
      startedAt,
      elapsedMs: 0,
      echoWarning: false,
      transcriptOpen: true,
      segments: [],
      partials: {},
      ...(screenLabel ? { screenLabel } : {}),
    },
  });
  native().setMeetingActive?.(true);
  flushTimer = setInterval(() => { void flushPending(); }, 2_500);

  if (IS_SIM) {
    startMockStream(o.mode);
    void reloadMeetings(meetingsBridge);
    return true;
  }

  try {
    hearing = startMeetingHearing({
      language: o.language,
      mode: o.mode === 'in-person' ? 'in-person' : 'online',
      onProgress: (value) => patchLiveMeeting({ downloadProgress: value }),
      onPartial: (channel, text) => {
        const cur = meetingsUi().live;
        if (!cur) return;
        patchLiveMeeting({ partials: { ...cur.partials, [channel]: text } });
      },
      onSegment: (seg) => {
        addCommittedSegment({
          id: nextSegId(),
          atMs: seg.startMs,
          speaker: seg.channel,
          text: seg.text,
          lang: seg.lang,
        });
      },
      onEcho: () => patchLiveMeeting({ echoWarning: true }),
      onError: (err) => {
        pushToast({ title: formatStartError(err), level: 'error' });
      },
    });
    for (const chunk of earlyPcm) hearing.push(chunk.channel, chunk.pcm);
    earlyPcm.length = 0;
    void reloadMeetings(meetingsBridge);
    return true;
  } catch (e) {
    cleanupLocal();
    hearing?.cancel();
    hearing = null;
    const failedId = activeId;
    activeId = null;
    setMeetingsUi({ live: null });
    if (failedId) void rpc('meetings.remove', { id: failedId }).catch(() => undefined);
    throw new Error(formatStartError(e));
  }
}

async function switchScreen(): Promise<void> {
  if (!capture) return;
  try {
    const label = await capture.switchScreen();
    if (label !== null) {
      patchLiveMeeting({ screenLabel: label });
    }
  } catch (e) {
    pushToast({ title: formatStartError(e), level: 'error' });
  }
}

function pauseLive(): void {
  const live = meetingsUi().live;
  if (!live || live.status !== 'listening') return;
  hearing?.pause();
  patchLiveMeeting({ status: 'paused', partials: {} });
}

function resumeLive(): void {
  const live = meetingsUi().live;
  if (!live || live.status !== 'paused') return;
  hearing?.resume();
  patchLiveMeeting({ status: 'listening' });
}

function addQuickNote(text: string): void {
  const live = meetingsUi().live;
  if (!live) return;
  addCommittedSegment({
    id: nextSegId(),
    atMs: Math.max(0, Date.now() - live.startedAt),
    speaker: live.mode === 'in-person' ? 'room' : 'you',
    text: text.trim(),
    note: true,
  });
}

async function endLive(): Promise<void> {
  const live = meetingsUi().live;
  if (!live || live.status === 'ending') return;
  patchLiveMeeting({ status: 'ending' });
  stopTimers();
  try { capture?.stop(); } catch { /* ignore */ }
  capture = null;
  if (hearing) {
    const h = hearing;
    hearing = null;
    await h.finish();
  }
  await flushPending();
  const id = live.meetingId;
  const elapsedMs = Math.max(0, Date.now() - live.startedAt);
  const finished = await rpc('meetings.finish', { id, durationMs: elapsedMs }).catch(() => null);
  native().setMeetingActive?.(false);
  activeId = null;
  setMeetingsUi({ live: null });
  void reloadMeetings(meetingsBridge);

  if (finished) {
    const lang = getLocale() === 'ar' ? 'ar' : 'en';
    const bot = getState().bots.find((b) => b.id === live.botId);
    const prompt = buildMinutesPrompt(finished, lang, bot?.name);
    openBot(live.botId);
    const tid = live.threadId ?? getState().selectedThreadId;
    await sendMessage(live.botId, tid && !isLocalId(tid) ? tid : null, prompt);
  }
}

export const meetingsBridge: MeetingsBridge = {
  call: (method, params) => rpc(method, params),
  useBots: () => useStore((s) => s.bots),
  toast: (title, level = 'info', action) => {
    if (!action) { pushToast({ title, level }); return; }
    const id = `mtg-${Date.now().toString(36)}`;
    pushToast({ id, title, level, actions: [{ label: action.label, onClick: () => { dismissToast(id); action.onClick(); } }] });
  },
  confirm,
  openChat: (threadId) => { void openThread(threadId); },
  openNote: (noteId) => {
    setTasksUi({ open: true, view: 'notes' });
    void showNote(notesBridge, noteId);
  },
  saveNote: async (meeting) => {
    const body = meeting.summary || meeting.segments.map((s) => `- ${s.text}`).join('\n');
    const note = await rpc('notes.add', {
      title: meeting.title || t('labib.meetings.untitled'),
      body,
      tags: ['Meeting'],
    });
    const updated = await rpc('meetings.update', { id: meeting.id, patch: { noteId: note.id } });
    setMeetingsUi({ open: updated });
    void reloadMeetings(meetingsBridge);
    meetingsBridge.toast(t('labib.meetings.noteSaved'), 'success', {
      label: t('labib.meetings.openNote'),
      onClick: () => meetingsBridge.openNote(note.id),
    });
  },
  addTask: (input) => rpc('tasks.add', input),
  askBot: (botId, text, send = false) => {
    openBot(botId);
    const tid = getState().selectedThreadId;
    if (send) {
      void sendMessage(botId, tid && !isLocalId(tid) ? tid : null, text);
    } else {
      drafts.set(tid && !isLocalId(tid) ? `thread:${tid}` : `bot:${botId}`, text);
    }
  },
  exportDoc: (meeting) => {
    const botId = meeting.botId ?? getState().bots[0]?.id;
    if (!botId) { pushToast({ title: t('labib.meetings.noBots'), level: 'info' }); return; }
    meetingsBridge.askBot(
      botId,
      t('labib.meetings.exportDocPrompt', { title: meeting.title || t('labib.meetings.untitled'), id: meeting.id }),
      true,
    );
  },
  pullComposio: (botId) => {
    meetingsBridge.askBot(botId, t('labib.meetings.pullComposioPrompt'), true);
  },
  startLive,
  switchScreen,
  pauseLive,
  resumeLive,
  endLive,
  addQuickNote,
  isDesktop: () => !!native().isDesktop,
  listScreens: () => native().listScreens?.() ?? Promise.resolve([]),
};
