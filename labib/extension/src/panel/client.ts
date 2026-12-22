/**
 * The panel's end of the channel to the background, and what it draws from: the background's state, and the computer's
 * lists and messages kept by the phone's own reducers (labib/mobile `core/store`). Nothing here is written to disk.
 */
import { useSyncExternalStore } from 'react';
import { intlLocale, isLocalId, localMessages, localTime, newLocalId, openQuestion, replyIdOf, rosterTime, TRANSIENT_CODES } from '@appubot/chat-core';
import { currentChat, groupChatOf, type EventName, type GroupMessage, type MethodName, type MethodParams, type MethodResult, type Provider, type Settings as ComputerSettings, type Snapshot, type Thread } from '@appubot/protocol';
import {
  applyEvent, dropGroupMessage, emptyData, finishesReply, markGroupLoading, markLoading, markRead, markUnread, mergeGroupHistory, mergeHistory, putLocalGroupMessage, putMessages, settleSend, type Data,
} from '@labib/mobile/src/core/store';
import { PANEL_PORT } from '../shared/config';
import { CodedError } from '../shared/failure';
import { say, type Key } from '../shared/strings';
import type { BackgroundApi, BackgroundCall, Lang, PanelState, ToBackground, ToPanel } from '../shared/types';

export type View =
  | { at: 'home' } | { at: 'chat'; botId: string; threadId?: string } | { at: 'group'; groupId: string; chatId?: string }
  | { at: 'settings' } | { at: 'computers' } | { at: 'bot'; botId?: string } | { at: 'groupEdit'; groupId?: string } | { at: 'folder' };

export interface Model {
  state: PanelState | null;
  data: Data;
  computerSettings: ComputerSettings | null;
  providers: Provider[];
  view: View;
  /** messages that didn't go: their words, to send again */
  failed: Record<string, string>;
  /** a sentence at the bottom, gone by itself */
  toast: string | null;
}

const PAGE = 40;

class Client {
  model: Model = { state: null, data: emptyData(), computerSettings: null, providers: [], view: { at: 'home' }, failed: {}, toast: null };
  private port: chrome.runtime.Port | null = null;
  private n = 0;
  private waiting = new Map<number, { resolve(v: unknown): void; reject(e: unknown): void }>();
  private subs = new Set<() => void>();
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private computerId: string | null = null;

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  get = () => this.model;
  patch(p: Partial<Model>): void { this.model = { ...this.model, ...p }; for (const f of this.subs) f(); }
  data(f: (d: Data) => Data): void { this.patch({ data: f(this.model.data) }); }

  start(): void {
    this.connect();
    document.addEventListener('visibilitychange', () => this.post({ t: 'seen', on: document.visibilityState === 'visible' }));
  }

  private connect(): void {
    const port = chrome.runtime.connect({ name: PANEL_PORT });
    this.port = port;
    port.onMessage.addListener((m: ToPanel) => this.took(m));
    port.onDisconnect.addListener(() => {
      if (this.port !== port) return;
      this.port = null;
      for (const w of this.waiting.values()) w.reject(new CodedError('disconnected'));
      this.waiting.clear();
      // Chrome stopped the background: connecting starts it again
      setTimeout(() => this.connect(), 300);
    });
  }
  private post(m: ToBackground): void { try { this.port?.postMessage(m); } catch { /* reconnecting */ } }
  private request<T>(m: { t: 'call'; name: BackgroundCall; args: unknown } | { t: 'rpc'; method: MethodName; params: unknown }): Promise<T> {
    if (!this.port) return Promise.reject(new CodedError('disconnected'));
    const id = ++this.n;
    return new Promise<T>((resolve, reject) => { this.waiting.set(id, { resolve: resolve as (v: unknown) => void, reject }); this.post({ ...m, id } as ToBackground); });
  }

  call<K extends BackgroundCall>(name: K, ...a: BackgroundApi[K][0] extends undefined ? [] : [BackgroundApi[K][0]]): Promise<BackgroundApi[K][1]> { return this.request({ t: 'call', name, args: a[0] }); }
  rpc<M extends MethodName>(method: M, params?: MethodParams<M>): Promise<MethodResult<M>> { return this.request({ t: 'rpc', method, params }); }

  private took(m: ToPanel): void {
    switch (m.t) {
      case 'state': this.patch({ state: m.state }); return;
      case 'reply': { const w = this.waiting.get(m.id); this.waiting.delete(m.id); if (m.ok) w?.resolve(m.value); else w?.reject(Object.assign(new CodedError(m.error.code, m.error.message, m.error.retryAfter))); return; }
      case 'hello': this.hello(m.snapshot, m.computerId, m.resumed); return;
      case 'event': this.event(m.event, m.payload); return;
    }
  }

  private hello(s: Snapshot | null, computerId: string | null, resumed: boolean): void {
    if (!s || computerId !== this.computerId) {
      const moved = this.computerId !== null && computerId !== this.computerId;
      this.computerId = computerId;
      this.patch({ data: emptyData(), computerSettings: null, providers: [], failed: {}, ...(moved ? { view: { at: 'home' } as View } : {}) });
      if (!s) return;
    }
    this.patch({ data: applyEvent(this.model.data, 'hello', s), computerSettings: s.settings, providers: s.providers });
    // the stream had a gap: what is on screen is read again
    if (!resumed) {
      this.data((d) => ({ ...d, chats: {}, groupChats: {} }));
      const v = this.model.view;
      if (v.at === 'chat') { const t = this.threadOf(v); if (t) void this.history(t.id); }
      if (v.at === 'group') { const key = this.groupKey(v); if (key) void this.groupHistory(v.groupId, key); }
    }
  }

  private event(event: EventName, payload: unknown): void {
    if (event === 'settings.updated') { this.patch({ computerSettings: payload as ComputerSettings }); return; }
    if (event === 'providers.updated') { this.patch({ providers: payload as Provider[] }); return; }
    if (event === 'provider.updated') { const p = payload as Provider; this.patch({ providers: this.model.providers.map((x) => (x.id === p.id ? p : x)) }); return; }
    let d = applyEvent(this.model.data, event, payload);
    const done = finishesReply(event, payload);
    if (done && done !== this.openThread()?.id) d = markUnread(d, done);
    if (d !== this.model.data) this.patch({ data: d });
  }

  /* ---------- where the person is ---------- */

  go(view: View): void {
    this.patch({ view });
    if (view.at === 'chat') { const t = this.threadOf(view); if (t) { this.data((d) => markRead(d, t.id)); void this.history(t.id); } }
    if (view.at === 'group') { const key = this.groupKey(view); if (key) void this.groupHistory(view.groupId, key); }
  }
  threadOf(v: { botId: string; threadId?: string }): Thread | undefined {
    const all = this.model.data.threads;
    return v.threadId ? all.find((t) => t.id === v.threadId) : currentChat(all, v.botId);
  }
  openThread(): Thread | undefined { const v = this.model.view; return v.at === 'chat' && document.visibilityState === 'visible' ? this.threadOf(v) : undefined; }
  groupKey(v: { groupId: string; chatId?: string }): string | undefined {
    const g = this.model.data.groups.find((x) => x.id === v.groupId);
    if (!g) return undefined;
    return v.chatId ?? g.currentChatId ?? g.chats[g.chats.length - 1]?.id ?? g.id;
  }

  say(e: unknown): void {
    const lang = langOf(this.model.state);
    const code = (e as { code?: string })?.code ?? 'failed';
    this.toast(failureText(lang, { code, message: (e as Error)?.message, retryAfter: (e as { retryAfter?: number })?.retryAfter }));
  }
  toast(text: string): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.patch({ toast: text });
    this.toastTimer = setTimeout(() => this.patch({ toast: null }), 6000);
  }
  /** runs it; a failure becomes the toast */
  async try<T>(f: () => Promise<T>): Promise<T | undefined> { try { return await f(); } catch (e) { this.say(e); return undefined; } }

  /* ---------- messages ---------- */

  async history(threadId: string, older = false): Promise<void> {
    const c = this.model.data.chats[threadId];
    if (c?.loading || (!older && c?.loaded) || (older && !c?.hasMore)) return;
    this.data((d) => markLoading(d, threadId, true));
    const first = (this.model.data.messages[threadId] ?? []).find((m) => !isLocalId(m.id));
    try {
      const r = await this.rpc('threads.history', { id: threadId, limit: PAGE, ...(older && first ? { before: first.createdAt } : {}) } as MethodParams<'threads.history'>);
      this.data((d) => mergeHistory(d, threadId, r.messages, r.hasMore));
    } catch { this.data((d) => markLoading(d, threadId, false)); }
  }
  async groupHistory(groupId: string, chatId: string, older = false): Promise<void> {
    const c = this.model.data.groupChats[chatId];
    if (c?.loading || (!older && c?.loaded) || (older && !c?.hasMore)) return;
    this.data((d) => markGroupLoading(d, chatId, true));
    const first = (this.model.data.groupMessages[chatId] ?? [])[0];
    try {
      const r = await this.rpc('groups.history', { id: groupId, chatId, limit: PAGE, ...(older && first ? { before: first.createdAt } : {}) });
      this.data((d) => mergeGroupHistory(d, chatId, r.messages, r.hasMore));
    } catch { this.data((d) => markGroupLoading(d, chatId, false)); }
  }

  /** The agent's chat to write in, made when it has none. */
  async threadFor(botId: string, threadId?: string): Promise<Thread> {
    const had = this.threadOf({ botId, ...(threadId ? { threadId } : {}) });
    if (had) return had;
    const t = await this.rpc('threads.start', { botId });
    this.data((d) => applyEvent(d, 'thread.updated', t));
    return t;
  }

  async send(botId: string, text: string, threadId?: string, retryId?: string): Promise<void> {
    const body = text.trim();
    if (!body) return;
    const t = await this.threadFor(botId, threadId);
    // the page in front goes with the message; a message never waits on it for long, nor fails for it
    if (this.model.state?.settings.page) await Promise.race([chrome.windows.getCurrent().then((w) => this.call('page.attach', { botId, threadId: t.id, ...(w.id !== undefined ? { windowId: w.id } : {}) })).catch(() => undefined), new Promise((r) => { setTimeout(r, 2500); })]);
    const list = this.model.data.messages[t.id] ?? [];
    const question = retryId ? undefined : openQuestion(list);
    if (question) {
      try { await this.rpc('chat.answer', { questionId: question, answer: body, clientId: newLocalId() }); return; } catch (e) { if ((e as { code?: string }).code !== 'not_found') throw e; }
    }
    const localId = retryId ?? newLocalId();
    if (retryId) { const failed = { ...this.model.failed }; delete failed[retryId]; this.patch({ failed }); }
    else {
      const busy = list.some((m) => m.role === 'agent' && m.status === 'streaming');
      const last = list.reduce((n, m) => Math.max(n, m.createdAt), 0);
      this.data((d) => putMessages(d, t.id, (cur) => [...cur, ...localMessages({ localId, threadId: t.id, text: body, images: [], via: 'desktop', at: localTime(Date.now(), last), withReply: !busy })]));
    }
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await this.rpc('chat.send', { threadId: t.id, text: body, clientId: localId } as MethodParams<'chat.send'>);
        this.data((d) => settleSend(d, t.id, localId, r.userMessage, r.agentMessageId));
        return;
      } catch (e) {
        // the line failed, not the computer: the same id is sent again, so it arrives once
        if (attempt < 3 && TRANSIENT_CODES.includes((e as { code?: string }).code ?? '')) { await new Promise((r) => { setTimeout(r, 1500 * (attempt + 1)); }); continue; }
        this.data((d) => putMessages(d, t.id, (cur) => cur.filter((x) => x.id !== replyIdOf(localId))));
        this.patch({ failed: { ...this.model.failed, [localId]: body } });
        return;
      }
    }
  }

  async sendToGroup(groupId: string, chatId: string, text: string): Promise<void> {
    const body = text.trim();
    if (!body) return;
    const clientId = newLocalId();
    const m: GroupMessage = { id: clientId, groupId, from: { kind: 'user' }, text: body, chatId, mentions: [], hop: 0, clientId, createdAt: Date.now() };
    this.data((d) => putLocalGroupMessage(d, m));
    try {
      const sent = await this.rpc('groups.send', { id: groupId, chatId, text: body, clientId } as MethodParams<'groups.send'>);
      this.data((d) => applyEvent(dropGroupMessage(d, groupChatOf(m), clientId), 'group.message', sent));
    } catch (e) { this.data((d) => dropGroupMessage(d, groupChatOf(m), clientId)); throw e; }
  }
}

export const client = new Client();
export const useModel = (): Model => useSyncExternalStore(client.subscribe, client.get);

/* ---------- words ---------- */

export const langOf = (s: PanelState | null): Lang => s?.settings.lang ?? s?.browserLang ?? 'en';
export type T = (key: Key, p?: Record<string, string | number>) => string;
export function useT(): T { const lang = langOf(useModel().state); return (key, p) => say(lang, key, p); }
/** a row's time as the apps write it, "yesterday" in the panel's language too */
export const when = (ts: number | undefined): string => { const s = rosterTime(ts); return s === 'Yesterday' ? new Intl.RelativeTimeFormat(intlLocale() ?? 'en', { numeric: 'auto' }).format(-1, 'day') : s; };
export const clock = (ms: number): string => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

const SAME: Record<string, Key> = {
  offline: 'e.offline', network: 'e.offline', code_shape: 'e.code_shape', code_wrong: 'e.code_wrong', code_expired: 'e.code_expired', no_codes: 'e.no_codes', web_failed: 'e.web_failed', web_unknown_id: 'e.web_unknown_id',
  limit: 'e.limit', pair_failed: 'e.pair_failed', unreachable: 'e.unreachable', no_host: 'e.unreachable', connect_failed: 'e.unreachable', timeout: 'e.unreachable', no_pairing: 'e.no_pairing',
  not_connected: 'e.not_connected', disconnected: 'e.not_connected', closed: 'e.not_connected', not_ready: 'e.not_ready', voice_not_ready: 'e.voice_not_ready', forbidden: 'e.forbidden', site_blocked: 'e.site_blocked',
  too_many_tabs: 'e.too_many_tabs', too_large: 'e.too_large', x_incomplete: 'x.need', x_need: 'x.need', nothing_heard: 'mic.nothing', mic_missing: 'mic.missing', id_bad: 'in.id.bad', id_email: 'in.id.email',
};
/** A failure in the person's language; the other side's own words only in English, where they are written. */
export function failureText(lang: Lang, f: { code: string; message?: string; retryAfter?: number }): string {
  if (f.code === 'rate_limited') return say(lang, 'e.rate_limited', { time: clock((f.retryAfter ?? 30) * 1000) });
  const key = SAME[f.code];
  if (key) return say(lang, key);
  if (lang === 'en' && f.message && f.message !== f.code) return f.message;
  return say(lang, 'e.failed');
}
