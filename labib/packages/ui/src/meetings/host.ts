/**
 * Window-side Meetings store and bridge (`apps/desktop/src/renderer/src/features/meetings/controller.ts`).
 * Keeps state light and decoupled from Electron/WASM so both desktop and web work identically.
 */
import { useSyncExternalStore } from 'react';
import type {
  Bot, Meeting, MeetingLanguage, MeetingMode, MeetingSegment, MeetingSummary, MethodName, MethodParams, MethodResult, Task,
} from '@appubot/protocol';

export type MeetingsMethod = Extract<MethodName, `meetings.${string}`>;

export interface LiveMeetingState {
  meetingId: string;
  title: string;
  botId: string;
  threadId?: string;
  mode: 'online' | 'screen' | 'in-person';
  language: MeetingLanguage;
  status: 'starting' | 'listening' | 'paused' | 'ending';
  downloadProgress: number | null;
  startedAt: number;
  elapsedMs: number;
  echoWarning: boolean;
  transcriptOpen: boolean;
  segments: MeetingSegment[];
  partials: Partial<Record<'you' | 'others' | 'room', string>>;
  screenLabel?: string;
  error?: string;
}

export interface MeetingsBridge {
  call<M extends MeetingsMethod>(method: M, params: MethodParams<M>): Promise<MethodResult<M>>;
  useBots(): readonly Bot[];
  toast(title: string, level?: 'success' | 'error' | 'info', action?: { label: string; onClick: () => void }): void;
  confirm(o: { title: string; body: string; confirmLabel: string; danger?: boolean; onConfirm: () => void | Promise<void> }): void;
  openChat(threadId: string): void;
  openNote(noteId: string): void;
  saveNote(meeting: Meeting): Promise<void>;
  addTask(input: MethodParams<'tasks.add'>): Promise<Task>;
  askBot(botId: string, text: string, send?: boolean): void;
  exportDoc(meeting: Meeting): void;
  pullComposio(botId: string): void;
  startLive(o: { botId: string; threadId?: string; mode: 'online' | 'screen' | 'in-person'; language: MeetingLanguage; title: string; screenId?: string }): Promise<boolean>;
  switchScreen?(): Promise<void>;
  isDesktop?(): boolean;
  listScreens?(): Promise<{ id: string; name: string }[]>;
  pauseLive(): void;
  resumeLive(): void;
  endLive(): Promise<void>;
  addQuickNote(text: string): void;
}

export interface MeetingsUi {
  items: MeetingSummary[];
  loaded: boolean;
  unavailable: boolean;
  query: string;
  selected: string | null;
  open: Meeting | null;
  live: LiveMeetingState | null;
}

const initial = (): MeetingsUi => ({
  items: [], loaded: false, unavailable: false, query: '', selected: null, open: null, live: null,
});

let state: MeetingsUi = initial();
const listeners = new Set<() => void>();

export function setMeetingsUi(patch: Partial<MeetingsUi>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export function patchLiveMeeting(patch: Partial<LiveMeetingState>): void {
  if (!state.live) return;
  setMeetingsUi({ live: { ...state.live, ...patch } });
}

export const meetingsUi = (): MeetingsUi => state;
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useMeetingsUi<T>(pick: (s: MeetingsUi) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state), () => pick(state));
}

let bridgeNow: MeetingsBridge | null = null;
let reading: Promise<void> | null = null;
let again = false;

const notThere = (e: unknown) => ['unavailable', 'method_not_found'].includes((e as { code?: string })?.code ?? '');
const isGone = (e: unknown) => (e as { code?: string })?.code === 'not_found';

export function reloadMeetings(bridge: MeetingsBridge | null = bridgeNow): Promise<void> {
  if (!bridge) return Promise.resolve();
  bridgeNow = bridge;
  if (reading) { again = true; return reading; }
  const query = state.query.trim();
  reading = bridge.call('meetings.list', query ? { query } : {}).then(
    (res) => {
      setMeetingsUi({ items: res.items, loaded: true, unavailable: false });
      const sel = state.selected;
      if (sel && !res.items.some((x) => x.id === sel)) {
        setMeetingsUi({ selected: null, open: null });
      }
    },
    (e) => {
      if (notThere(e)) setMeetingsUi({ loaded: true, unavailable: true, items: [] });
      else setMeetingsUi({ loaded: true });
    },
  ).finally(() => {
    reading = null;
    if (again) { again = false; void reloadMeetings(bridgeNow); }
  });
  return reading;
}

export async function selectMeeting(bridge: MeetingsBridge, id: string | null): Promise<void> {
  bridgeNow = bridge;
  setMeetingsUi({ selected: id, open: id && state.open?.id === id ? state.open : null });
  if (!id) return;
  try {
    const full = await bridge.call('meetings.get', { id });
    if (state.selected === id) setMeetingsUi({ open: full });
  } catch (e) {
    if (isGone(e) && state.selected === id) setMeetingsUi({ selected: null, open: null });
  }
}

export function setMeetingsQuery(bridge: MeetingsBridge, query: string): void {
  setMeetingsUi({ query });
  void reloadMeetings(bridge);
}

export function meetingsChanged(payload: { id?: string }): void {
  if (!bridgeNow) return;
  void reloadMeetings(bridgeNow);
  if (payload.id && state.selected === payload.id) {
    void selectMeeting(bridgeNow, payload.id);
  }
}

export function meetingsComputerChanged(): void {
  state = { ...initial(), live: state.live };
  for (const l of listeners) l();
}

export function formatModeLabel(mode: MeetingMode): string {
  return mode;
}
