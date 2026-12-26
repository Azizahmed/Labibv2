/**
 * The tabs shared with an agent, and everything an agent does in one (labib/packages/bridge `tabs.*`).
 *
 * Every request comes through `handle`, which settles, in this order: is this tab shared with this agent, in this chat;
 * may the agent work on the site the tab is on now (asked only when the person chose that, or the browser keeps Labib out of it); is the step one the person decides each time; is the page still the
 * one they decided about. Only then does anything reach the page. The computer, the agent and the page are all on the
 * other side of that.
 *
 * Stop ends all of it at once: the record goes first, so nothing new starts; what is running is aborted between its
 * steps; the glow, the pill, the tab group and any access lent for this sharing are taken back.
 */
import { avatarForBot, safeId, styleSvg } from '@labib/avatar/core';
import type { SharedTab, TabOp, TabRequest } from '@labib/bridge/wire';
import type { Bot, Thread } from '@appubot/protocol';
import { parseKey, readTools, runAction, siteOf, type ActOutcome, type CallOutcome, type ElementLook, type OpAnswer, type PageAction, type PageDriver, type PageRead, type PageTool } from '@labib/webmcp/page-tools';
import { MAX_SHARED_TABS } from '../shared/config';
import { isWebPage } from '../shared/hosts';
import { CodedError } from '../shared/failure';
import { say } from '../shared/strings';
import type { Lang, OverlayState, SharedView, ToTab } from '../shared/types';
import { pageOf, settled, tabDriver, type TabPage } from './driver';
import { hostPattern, type Gate } from './gate';
import { sensitiveAct, sensitiveCall, sensitiveGo, type Sensitive } from './sensitive';
import type { ChatRecord, SharedRecord } from './storage';
import type { Debug } from './debug';
import { ForAgent } from './forAgent';

/** what the agent reads when a step didn't happen */
const NO = {
  gone: 'The user stopped sharing this tab, so nothing more happens on it. Carry on without it, or ask them to share it again.',
  site: (s: string) => `The user did not allow you to work on ${s}. Nothing was read or done there. Do not try that site again unless they ask you to.`,
  step: (what: string) => `The user did not allow this step (${what}). It was not done. Ask them how they want to go on instead of trying it another way.`,
  page: 'This tab shows a page Labib cannot work on (a browser page, a file or an empty tab). Open a web page in it with web_open first.',
  moved: 'The page moved to another site before this ran, so nothing happened. Read the tab again.',
  changed: 'The page changed while the user was deciding, so nothing happened. Read it again before you act.',
  left: 'The page went away before this ran, so nothing happened. Read the tab again.',
  tool: (n: string) => `The page has no tool “${n}” now. web_tools with this tab_id lists what it has.`,
  time: 'The user did not answer in time, so nothing happened.',
  open: 'The user is no longer writing to you from their Chrome (or pressed Stop), so nothing opened there.',
  full: 'Too many tabs are shared now. Close one of yours with web_close first.',
  history: 'There is no page to go to that way in this tab.',
  picture: 'Their Chrome does not let Labib picture this tab now (another tool may be holding it). Read it with web_read.',
  noPicture: 'x and y are points of a web_screenshot of the page as it is now: take one first.',
  frame: (s: string) => `A frame of another site (${s}) is there, and Labib does not work inside those. Ask the user to do that step themselves.`,
  unknown: 'This version of Labib in Chrome can’t do that. The user can update it.',
};
const WHAT: Record<Sensitive['what'], string> = { password: 'entering a password', code: 'entering a one-time code', payment: 'a payment', download: 'a download', upload: 'choosing a file to hand over', 'sign-in': 'signing in' };

export interface SharingDeps {
  gate: Gate;
  /** the computer's own methods; throws when it isn't connected */
  call(method: 'tabs.sync' | 'tabs.result', params: unknown): Promise<unknown>;
  connected(): boolean;
  bot(id: string): Bot | undefined;
  thread(id: string): Thread | undefined;
  lang(): Lang;
  keepDefault(): boolean;
  save(records: SharedRecord[], chats: ChatRecord[]): void;
  /** the browser's own mouse, keyboard and camera; without it, scripted input and no pictures */
  debug?: Debug;
  onChange(): void;
  pause?: (ms: number) => Promise<void>;
  now?: () => number;
}

interface Live {
  url: string; title: string; icon?: string;
  working: boolean;
  stop: AbortController;
  ops: Map<string, AbortController>;
  queue: Promise<void>;
  tools: PageTool[];
  toolsKnown?: () => void;
  calls: Map<string, { documentId: string; done(o: CallOutcome): void }>;
  /** when the agent last did something in it, and a download the person already said yes to */
  actedAt: number;
  downloadOk: number;
  /** the last picture the agent has of it: of which document, and how many of the page's pixels one of its is */
  shot?: { documentId: string; scale: number };
}
const live = (tab?: chrome.tabs.Tab): Live => ({
  url: tab?.url ?? '', title: tab?.title ?? '', ...(tab?.favIconUrl ? { icon: tab.favIconUrl } : {}), working: false, stop: new AbortController(), ops: new Map(), queue: Promise.resolve(), tools: [], calls: new Map(), actedAt: 0, downloadOk: 0,
});

const DOWNLOAD_AFTER_MS = 8_000;
const TOOL_TIMEOUT_MS = 120_000;
const REQUEST_TIMEOUT_MS = 10 * 60_000;
const GROUP_NAMES = ['Labib', 'لبيب'];

export class Sharing {
  private lives = new Map<number, Live>();
  private seen = new Set<string>();
  private results: unknown[] = [];
  private syncing: ReturnType<typeof setTimeout> | null = null;
  private fresh = true;
  private now: () => number;
  /** what the computer in use can do with this browser, as it last answered: all of it, shared tabs alone (Labib before 0.2), or nothing */
  private can: 'unknown' | 'all' | 'tabs' | 'nothing' = 'unknown';
  /** tabs an agent asked to open, while the person is asked */
  private opens = new Map<string, { chat: ChatRecord; own: AbortController }>();
  constructor(private o: SharingDeps, public records: SharedRecord[] = [], public chats: ChatRecord[] = []) { this.now = o.now ?? Date.now; }

  /** After a start of the service worker: the tabs that are still there. */
  async restore(): Promise<void> {
    for (const r of [...this.records]) {
      const tab = await chrome.tabs.get(r.tabId).catch(() => null);
      if (tab) this.lives.set(r.tabId, live(tab)); else this.records = this.records.filter((x) => x !== r);
    }
    this.changed();
  }

  private rec(tabId: number): SharedRecord | undefined { return this.records.find((r) => r.tabId === tabId); }
  private at(tabId: number): Live { let l = this.lives.get(tabId); if (!l) { l = live(); this.lives.set(tabId, l); } return l; }
  private changed(): void { this.o.save(this.records, this.chats); this.o.onChange(); }
  private chatOf(r: { botId: string; threadId?: string | undefined }): ChatRecord | undefined { return this.chats.find((c) => c.botId === r.botId && c.threadId === r.threadId); }

  views(): SharedView[] {
    return this.records.map((r) => {
      const l = this.at(r.tabId);
      return { tabId: r.tabId, botId: r.botId, botName: this.o.bot(r.botId)?.name ?? '', ...(r.threadId ? { threadId: r.threadId } : {}), title: l.title, url: l.url, ...(l.icon ? { icon: l.icon } : {}), working: l.working, keep: r.keep, auto: r.auto === true };
    });
  }

  /** The computer's Labib is from before the page in front could go with a message: the panel says so, and none is taken along. */
  get old(): boolean { return this.can === 'tabs' || this.can === 'nothing'; }
  /** Another computer is in use: what the last one could do says nothing about it. */
  switched(): void { this.can = 'unknown'; void this.stop(); }

  /* ---------- sharing and stopping ---------- */

  async share(tabIds: number[], botId: string, threadId?: string): Promise<void> {
    if (!this.o.bot(botId)) throw new CodedError('not_found');
    for (const tabId of tabIds) {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) continue;
      const old = this.rec(tabId);
      if (old && old.botId === botId && old.threadId === threadId) continue;
      if (old) await this.stop(tabId);
      if (this.records.length >= MAX_SHARED_TABS) throw new CodedError('too_many_tabs');
      this.lives.set(tabId, live(tab));
      this.records = [...this.records, { tabId, botId, ...(threadId ? { threadId } : {}), keep: this.o.keepDefault(), once: [], denied: [], lent: [], grouped: false, ran: false }];
      // a site allowed for good shows the pill at once; another shows nothing until the person says yes
      void this.dress(tabId).catch(() => undefined);
    }
    this.changed();
    await this.syncNow();
    if (this.can === 'nothing') { await this.release(this.records.filter((r) => tabIds.includes(r.tabId))); throw new CodedError('old_computer'); }
  }

  /**
   * The person writes to an agent from this browser: the page in front of them goes with the message, and until the turn
   * ends its agent may open pages here. That a page is shared says only which site it is on; reading it is asked about
   * like in any other tab.
   */
  async attach(botId: string, threadId: string, windowId?: number): Promise<void> {
    if (!this.o.bot(botId) || this.old) return;
    const [tab] = await chrome.tabs.query({ active: true, ...(windowId === undefined ? { lastFocusedWindow: true } : { windowId }) });
    const running = ['running', 'waiting'].includes(this.o.thread(threadId)?.status ?? '');
    // a no was the answer to the message before; this one may be asked about again
    const chat: ChatRecord = { botId, threadId, on: true, ran: running, denied: [] };
    this.chats = [...this.chats.filter((c) => c !== this.chatOf(chat)), chat].slice(-20);
    for (const r of this.records) if (r.botId === botId && r.threadId === threadId) r.denied = [];
    if (tab?.id !== undefined && isWebPage(tab.url)) {
      const old = this.rec(tab.id);
      if (old && old.botId === botId && (!old.threadId || old.threadId === threadId)) { old.threadId = threadId; chat.front = tab.id; }
      // shared by hand with another agent, or one works in it now: it stays theirs
      else if (!old || (old.auto && !this.at(tab.id).working)) {
        if (old) await this.release([old]);
        if (await this.room()) {
          this.lives.set(tab.id, live(tab));
          this.records = [...this.records, { tabId: tab.id, botId, threadId, keep: true, once: [], denied: [], lent: [], grouped: false, ran: running, auto: true }];
          chat.front = tab.id;
        }
      }
    }
    // the pages of earlier messages that nobody looked into
    await this.release(this.records.filter((r) => r.auto && !r.used && r.botId === botId && r.threadId === threadId && r.tabId !== chat.front && !this.at(r.tabId).ops.size));
    this.changed();
    await this.syncNow();
    // it answered only now, and can't: nothing is said to be shared that no agent hears of
    if (this.old) await this.leave();
  }
  /** The person no longer wants that: what was shared by itself is given back. */
  async leave(): Promise<void> { this.endChats(() => true); await this.release(this.records.filter((r) => r.auto)); this.changed(); await this.syncNow(); }

  /** Room for one more tab: the oldest that rests makes it. */
  private async room(): Promise<boolean> {
    if (this.records.length < MAX_SHARED_TABS) return true;
    const old = this.records.find((r) => r.auto && !this.at(r.tabId).working && !this.at(r.tabId).ops.size && !this.chats.some((c) => c.front === r.tabId));
    if (old) await this.release([old]);
    return !!old;
  }
  private endChats(which: (c: ChatRecord) => boolean): void {
    const gone = this.chats.filter(which);
    this.chats = this.chats.filter((c) => !gone.includes(c));
    for (const x of this.opens.values()) if (gone.includes(x.chat)) x.own.abort(new ForAgent(NO.open));
  }

  keep(tabId: number, keep: boolean): void { const r = this.rec(tabId); if (r) { r.keep = keep; this.changed(); } }

  /** The person's Stop. It ends more than the tab: that agent opens nothing here either, until they write to it again. */
  async stop(tabId?: number): Promise<void> {
    const gone = this.records.filter((r) => tabId === undefined || r.tabId === tabId);
    this.endChats((c) => tabId === undefined || gone.some((r) => r.botId === c.botId && r.threadId === c.threadId));
    if (tabId === undefined && !gone.length) { this.changed(); await this.syncNow(); return; }
    await this.release(gone);
  }

  private async release(gone: SharedRecord[]): Promise<void> {
    if (!gone.length) return;
    this.records = this.records.filter((r) => !gone.includes(r));
    const lives = gone.map((r) => this.at(r.tabId));
    for (const r of gone) this.lives.delete(r.tabId);
    for (const l of lives) l.stop.abort(new ForAgent(NO.gone));
    this.changed();
    const told = this.syncNow();
    await Promise.all(gone.map((r) => this.undress(r)));
    await told;
  }

  /** The glow, the pill, the group and lent access go. */
  private async undress(r: SharedRecord): Promise<void> {
    await this.o.debug?.detach(r.tabId);
    await this.tell(r.tabId, { labib: 'overlay', state: this.overlay(r, false) });
    await this.ungroup(r);
    const origins = r.lent.filter((h) => {
      if (this.o.gate.sites.some((s) => hostPattern(s.site) === h)) return false;
      // another shared tab works there on the same access: it gives it back in its turn
      const heir = this.records.find((x) => x.lent.includes(h) || x.once.some((s) => hostPattern(s) === h));
      if (heir && !heir.lent.includes(h)) { heir.lent.push(h); this.changed(); }
      return !heir;
    });
    if (origins.length) await chrome.permissions.remove({ origins }).catch(() => false);
  }

  /** The chat's turn ended: what was shared for it is given back, or (kept) rests until the next one. */
  onThread(t: Pick<Thread, 'id' | 'status'>): void {
    const busy = t.status === 'running' || t.status === 'waiting';
    for (const c of this.chats.filter((x) => x.threadId === t.id && x.on)) {
      if (busy) { if (!c.ran) { c.ran = true; this.changed(); } } else if (c.ran) { c.on = false; delete c.front; this.changed(); this.syncSoon(); }
    }
    for (const r of this.records.filter((x) => x.threadId === t.id)) {
      if (busy) { if (!r.ran) { r.ran = true; this.changed(); } continue; }
      if (!r.ran) continue;
      if (!r.keep) { void this.release([r]); continue; }
      void this.o.debug?.detach(r.tabId);
      r.ran = false;
      this.at(r.tabId).working = false;
      this.changed();
      // the tabs it opened stay together, where the person finds them
      if (!r.opened) void this.ungroup(r);
      void this.tell(r.tabId, { labib: 'overlay', state: this.overlay(r, true) });
    }
  }

  /* ---------- telling the computer ---------- */

  private visible(r: SharedRecord, url: string): boolean { const s = siteOf(url); return !!s && (this.o.gate.always(s) || r.once.includes(s)); }

  /** A tab as the computer hears of it: until its site is allowed, the site's name and nothing else. */
  private wire(r: SharedRecord): SharedTab {
    const l = this.at(r.tabId);
    const base = { tabId: r.tabId, botId: r.botId, ...(r.threadId ? { threadId: r.threadId } : {}), ...(this.chatOf(r)?.front === r.tabId ? { front: true } : {}) };
    return this.visible(r, l.url)
      ? { ...base, url: l.url.slice(0, 4096), title: l.title.slice(0, 500), tools: l.tools.map((t) => ({ name: t.name, description: t.description ?? '', ...(t.title ? { title: t.title.slice(0, 200) } : {}), ...(t.inputSchema ? { inputSchema: t.inputSchema as Record<string, unknown> } : {}), ...(t.annotations ? { annotations: t.annotations } : {}) })).slice(0, 100) }
      : { ...base, url: siteOf(l.url) ?? 'about:blank', title: '', tools: [] };
  }

  private syncSoon(): void { this.syncing ??= setTimeout(() => { this.syncing = null; void this.syncNow(); }, 120); }
  async syncNow(): Promise<void> {
    if (this.syncing) { clearTimeout(this.syncing); this.syncing = null; }
    if (!this.o.connected()) return;
    const fresh = this.fresh;
    const was = this.can;
    try {
      const r = (await this.o.call('tabs.sync', { tabs: this.records.map((r) => this.wire(r)), browsers: this.chats.filter((c) => c.on).map(({ botId, threadId }) => ({ botId, threadId })), ...(fresh ? { fresh: true } : {}) })) as { opens?: boolean } | undefined;
      this.fresh = false;
      this.can = r?.opens ? 'all' : 'tabs';
    } catch (e) { if ((e as { code?: string }).code === 'unknown_method') this.can = 'nothing'; /* anything else is said again on the next hello */ }
    if (was !== this.can) this.o.onChange();
  }

  /** The computer is connected (again), updated meanwhile perhaps: what is shared, which also asks what it can do, then the answers it missed. */
  async onHello(threads: readonly Pick<Thread, 'id' | 'status'>[]): Promise<void> {
    await this.syncNow();
    const missed = this.results.splice(0);
    for (const r of missed) await this.result(r);
    for (const t of threads) this.onThread(t);
  }

  private async result(r: unknown): Promise<void> {
    if (!this.o.connected()) { this.results = [...this.results, r].slice(-20); return; }
    try { await this.o.call('tabs.result', r); } catch (e) { if (!this.o.connected() || (e as { code?: string }).code === 'disconnected') this.results = [...this.results, r].slice(-20); }
  }

  /* ---------- an agent's request ---------- */

  async handle(req: TabRequest): Promise<void> {
    if (this.seen.has(req.id)) return;
    this.seen.add(req.id);
    if (this.seen.size > 500) this.seen = new Set([...this.seen].slice(-200));
    if (req.request.op === 'open') { await this.open(req, req.request); return; }
    const r = this.records.find((x) => x.tabId === req.tabId && x.botId === req.botId && (!x.threadId || x.threadId === req.threadId));
    if (!r) { await this.result({ id: req.id, ok: false, error: NO.gone }); return; }
    if (!r.threadId || !r.ran) { r.threadId = req.threadId; r.ran = true; this.changed(); }
    const l = this.at(r.tabId);
    const own = new AbortController();
    l.ops.set(req.id, own);
    const timer = setTimeout(() => own.abort(new ForAgent(NO.time)), REQUEST_TIMEOUT_MS);
    const signal = AbortSignal.any([own.signal, l.stop.signal]);
    // one step at a time in a tab: two at once would act on each other's page
    const mine = l.queue.then(async () => {
      try {
        signal.throwIfAborted();
        let value = await this.run(r, l, req.request, signal);
        signal.throwIfAborted();
        await this.look(r.tabId);
        // a tab it opened goes, unless the person is on it
        if (req.request.op === 'close' && r.opened && !(await chrome.tabs.get(r.tabId)).active) value = { closed: true };
        await this.syncNow();
        await this.result({ id: req.id, ok: true, ...(value === undefined ? {} : { value }), tab: (({ url, title }) => ({ url, title }))(this.wire(r)) });
        if (req.request.op === 'close') { await this.release([r]); if (value) await chrome.tabs.remove(r.tabId).catch(() => undefined); }
      } catch (e) {
        const why = signal.aborted ? signal.reason : e;
        const words = why instanceof ForAgent ? why.message : this.rec(r.tabId) ? NO.left : NO.gone;
        await this.result({ id: req.id, ok: false, error: words });
      } finally { clearTimeout(timer); l.ops.delete(req.id); if (req.request.op !== 'read' && l.actedAt) l.actedAt = this.now(); }
    });
    l.queue = mine;
    await mine;
  }

  /** A new tab for the chat the person writes in: its site is asked about before there is one. */
  private async open(req: TabRequest, op: Extract<TabOp, { op: 'open' }>): Promise<void> {
    const chat = this.chatOf(req);
    const own = new AbortController();
    const r: SharedRecord = { tabId: -1, botId: req.botId, threadId: req.threadId, keep: true, once: [], denied: [], lent: [], grouped: false, ran: true, auto: true, opened: true, used: true };
    const timer = setTimeout(() => own.abort(new ForAgent(NO.time)), REQUEST_TIMEOUT_MS);
    try {
      if (!chat?.on) throw new ForAgent(NO.open);
      this.opens.set(req.id, { chat, own });
      const site = siteOf(op.url);
      if (!site) throw new ForAgent(NO.page);
      await this.site(r, site, own.signal);
      const s = sensitiveGo(op.url);
      if (s) await this.step(r, null, site, s, own.signal);
      if (!(await this.room())) throw new ForAgent(NO.full);
      const near = chat.front === undefined ? null : await chrome.tabs.get(chat.front).catch(() => null);
      own.signal.throwIfAborted();
      const tab = await chrome.tabs.create({ url: op.url, active: op.show === true, ...(near ? { windowId: near.windowId, index: near.index + 1 } : {}) });
      r.tabId = tab.id!;
      const l = live(tab);
      l.actedAt = this.now();
      if (s?.what === 'download') l.downloadOk = l.actedAt;
      this.lives.set(r.tabId, l);
      this.records = [...this.records, r];
      this.changed();
      const signal = AbortSignal.any([own.signal, l.stop.signal]);
      l.ops.set(req.id, own);
      try {
        await settled(r.tabId, signal, this.o.pause);
        await this.look(r.tabId);
        await this.work(r, l);
        signal.throwIfAborted();
      } finally { l.ops.delete(req.id); }
      await this.syncNow();
      await this.result({ id: req.id, ok: true, value: { tabId: r.tabId } });
    } catch (e) {
      const why = own.signal.aborted ? own.signal.reason : e;
      // the access that was lent for a tab that never came
      if (!this.records.includes(r) && r.tabId === -1) await this.undress(r);
      await this.result({ id: req.id, ok: false, error: why instanceof ForAgent ? why.message : NO.left });
    } finally { clearTimeout(timer); this.opens.delete(req.id); }
  }

  cancel(id: string): void {
    this.opens.get(id)?.own.abort(new ForAgent(NO.gone));
    for (const l of this.lives.values()) l.ops.get(id)?.abort(new ForAgent(NO.gone));
  }

  private async run(r: SharedRecord, l: Live, op: TabOp, signal: AbortSignal): Promise<unknown> {
    if (op.op === 'close') return undefined;
    if (op.op === 'go') {
      const site = siteOf(op.url);
      if (!site) throw new ForAgent(NO.page);
      await this.site(r, site, signal);
      const s = sensitiveGo(op.url);
      if (s) await this.step(r, l, site, s, signal);
      await this.work(r, l);
      signal.throwIfAborted();
      l.actedAt = this.now();
      await chrome.tabs.update(r.tabId, { url: op.url });
      await settled(r.tabId, signal, this.o.pause);
      const now = await this.look(r.tabId);
      // a redirect may end on a site nobody allowed: it is asked about when the agent reads it
      if (this.visible(r, now)) await this.dress(r.tabId);
      return undefined;
    }

    if (op.op === 'nav' && op.action === 'show') { await this.show(r.tabId); return undefined; }

    const site = siteOf(await this.look(r.tabId));
    if (!site) throw new ForAgent(NO.page);
    if ('site' in op && op.site !== site) throw new ForAgent(NO.moved);
    await this.site(r, site, signal);
    await this.work(r, l);
    if (op.op === 'nav') {
      l.actedAt = this.now();
      try { await (op.action === 'back' ? chrome.tabs.goBack(r.tabId) : op.action === 'forward' ? chrome.tabs.goForward(r.tabId) : chrome.tabs.reload(r.tabId)); } catch { throw new ForAgent(NO.history); }
      await settled(r.tabId, signal, this.o.pause);
      return undefined;
    }
    // the browser's own input goes on before anything is measured: its bar moves the page
    const debug = this.o.debug;
    const real = debug && (op.op === 'shot' || op.op === 'find' || op.op === 'mouse' || (op.op === 'act' && op.action.kind !== 'scroll')) && (await debug.attach(r.tabId)) ? debug : undefined;
    signal.throwIfAborted();
    const page = await this.page(r.tabId, site);
    const pause = this.o.pause ? { pause: this.o.pause } : {};
    const driver = tabDriver(r.tabId, page, { signal, real, debug, ...pause });
    if (op.op === 'shot') {
      if (!real) throw new ForAgent(NO.picture);
      // a card or a code that is typed in shows as dots in the picture, as a password does by itself
      await driver.run({ op: 'veil', on: true });
      try {
        const p = await real.picture(r.tabId);
        const width = await this.widthOf(r.tabId, page);
        l.shot = { documentId: page.documentId, scale: width / p.width };
        return p;
      } finally { await tabDriver(r.tabId, page, { signal: new AbortController().signal, ...pause }).run({ op: 'veil', on: false }); }
    }
    const point = (at: { x: number; y: number }) => {
      if (l.shot?.documentId !== page.documentId) throw new ForAgent(NO.noPicture);
      return { x: at.x * l.shot.scale, y: at.y * l.shot.scale };
    };
    if (op.op === 'mouse') return this.mouse(r, l, site, driver, real, { ...op, at: point(op.at), ...(op.to ? { to: point(op.to) } : {}), dx: (op.dx ?? 0) * (l.shot?.scale ?? 1), dy: (op.dy ?? 0) * (l.shot?.scale ?? 1) }, signal);
    if (op.op === 'find') {
      const f = (await driver.run({ op: 'find', ...(op.at ? point(op.at) : {}) })) as OpAnswer;
      if (f.error === 'frame') throw new ForAgent(NO.frame(f.site ?? ''));
      if (!f.ok) throw new ForAgent(NO.left);
      return f;
    }
    if (op.op === 'read') {
      const read = (await driver.run({ op: 'read', maxChars: op.maxChars, maxItems: op.maxItems })) as PageRead & { error?: string };
      if (!read || read.error || !Array.isArray(read.items)) throw new ForAgent(NO.left);
      return read;
    }
    if (op.op === 'act') {
      const a = op.action;
      if (a.kind === 'key') { const k = parseKey(a.key); if ('error' in k) throw new ForAgent(k.error); }
      return this.act(r, l, site, driver, a.kind === 'click' && a.at ? { ...a, at: point(a.at) } : a, signal);
    }
    if (op.op !== 'call') throw new ForAgent(NO.unknown);
    return this.call(r, l, site, page, op.tool, op.input, signal);
  }

  /** how wide the page's view is, in its own pixels */
  private async widthOf(tabId: number, page: TabPage): Promise<number> {
    const [w] = await chrome.scripting.executeScript({ target: { tabId, documentIds: [page.documentId] }, func: () => window.innerWidth }).catch(() => []);
    if (typeof w?.result !== 'number') throw new ForAgent(NO.left);
    return w.result;
  }

  /** The document in the tab now, on the site that was allowed. */
  private async page(tabId: number, site: string): Promise<TabPage> {
    let page: TabPage;
    try { page = await pageOf(tabId); } catch { throw new ForAgent(NO.left); }
    if (siteOf(page.url) !== site) throw new ForAgent(NO.moved);
    return page;
  }

  private async site(r: SharedRecord, site: string, signal: AbortSignal): Promise<void> {
    const chat = this.chatOf(r);
    if (r.denied.includes(site) || chat?.denied.includes(site)) throw new ForAgent(NO.site(site));
    const open = await chrome.permissions.contains({ origins: [hostPattern(site)] });
    if (open && (this.o.gate.always(site) || r.once.includes(site))) return;
    // allowed in another tab of this chat already
    if (open && r.threadId && this.records.some((x) => x !== r && x.botId === r.botId && x.threadId === r.threadId && x.once.includes(site))) { r.once.push(site); this.changed(); return; }
    const answer = await this.o.gate.ask({ kind: 'site', tabId: r.tabId, botId: r.botId, botName: this.o.bot(r.botId)?.name ?? '', site }, signal);
    signal.throwIfAborted();
    if (answer === 'deny') { r.denied.push(site); chat?.denied.push(site); this.changed(); throw new ForAgent(NO.site(site)); }
    if (answer === 'once') {
      if (!r.once.includes(site)) r.once.push(site);
      const host = hostPattern(site);
      if (!open && !r.lent.includes(host)) r.lent.push(host);
    }
    this.changed();
  }

  /** Dragging, the right button and the wheel, at points of the page's own. */
  private async mouse(r: SharedRecord, l: Live, site: string, driver: PageDriver, real: Debug | undefined, op: Extract<TabOp, { op: 'mouse' }> & { dx: number; dy: number }, signal: AbortSignal): Promise<ActOutcome> {
    if (!real) return { ok: false, error: 'no-keyboard' };
    const under = async (at: { x: number; y: number }) => {
      const f = (await driver.run({ op: 'find', ...at })) as OpAnswer;
      if (f.error === 'frame') throw new ForAgent(NO.frame(f.site ?? ''));
      if (!f.ok || !f.ref || !f.token) throw new ForAgent(NO.left);
      return { ref: f.ref, token: f.token, label: f.label };
    };
    const { x, y } = op.at;
    const on = await under(op.at);
    if (op.to) await under(op.to);
    const label = on.label ? { label: on.label } : {};
    if (op.do === 'wheel') {
      l.actedAt = this.now();
      await real.wheel(r.tabId, x, y, op.dx, op.dy);
      await settled(r.tabId, signal, this.o.pause);
      return { ok: true, how: 'input', ...label };
    }
    if (op.do === 'drag' && !op.to) throw new ForAgent(NO.unknown);
    // a press that is held may be the click itself ("slide to pay")
    const ready = await this.cleared(r, l, site, driver, { kind: 'click', ref: on.ref, token: on.token }, signal);
    if ('error' in ready) return ready;
    l.actedAt = this.now();
    const still = async () => ((await driver.run({ op: 'hit', ref: on.ref, token: on.token, x, y })) as OpAnswer).ok;
    // a page without a menu of its own would get the browser's, which waits for the person over their page
    if (op.do === 'right') await chrome.scripting.executeScript({ target: { tabId: r.tabId }, func: () => { window.addEventListener('contextmenu', (e) => e.preventDefault(), { once: true }); } }).catch(() => undefined);
    const done = op.do === 'drag' ? await real.drag(r.tabId, op.at, op.to!, still) : await real.rightClick(r.tabId, x, y, still);
    if (done === false) return { ok: false, error: 'stale' };
    await settled(r.tabId, signal, this.o.pause);
    return { ok: true, how: 'input', ...label };
  }

  /** The element, once the person said yes if this is a step they decide. */
  private async cleared(r: SharedRecord, l: Live, site: string, driver: PageDriver, action: Exclude<PageAction, { kind: 'scroll' }>, signal: AbortSignal): Promise<{ look: ElementLook; asked: boolean } | (ActOutcome & { error: 'disabled' | 'stale' })> {
    const look = async () => (await driver.run({ op: 'look', ref: action.ref, token: action.token })) as OpAnswer;
    const first = await look();
    if (!first.ok || !first.look) return { ok: false, error: first.error === 'disabled' ? 'disabled' : 'stale' };
    const s = sensitiveAct(first.look, action);
    if (s) {
      await this.step(r, l, site, s, signal);
      // the same element, saying the same things of itself: the yes was for that one
      const again = await look();
      if (!again.ok || JSON.stringify(again.look) !== JSON.stringify(first.look)) throw new ForAgent(NO.changed);
    }
    return { look: first.look, asked: !!s };
  }

  /** A step the person decides each time. */
  private async step(r: SharedRecord, l: Live | null, site: string, s: Sensitive, signal: AbortSignal): Promise<void> {
    const answer = await this.o.gate.ask({ kind: 'sensitive', what: s.what, label: s.label.slice(0, 160), tabId: r.tabId, botId: r.botId, botName: this.o.bot(r.botId)?.name ?? '', site }, signal);
    signal.throwIfAborted();
    if (answer !== 'once') throw new ForAgent(NO.step(WHAT[s.what]));
    if (s.what === 'download' && l) l.downloadOk = this.now();
  }

  private async act(r: SharedRecord, l: Live, site: string, driver: PageDriver, action: PageAction, signal: AbortSignal): Promise<ActOutcome> {
    let go = action;
    if (action.kind !== 'scroll') {
      const ready = await this.cleared(r, l, site, driver, action, signal);
      if ('error' in ready) return ready;
      if (action.kind === 'type' && ready.look.secret) go = { ...action, secret: true };
      if (action.kind === 'key' && (action.times ?? 1) > 1 && ready.asked) go = { ...action, times: 1 };
    }
    l.actedAt = this.now();
    return runAction(driver, go);
  }

  private async call(r: SharedRecord, l: Live, site: string, page: TabPage, name: string, input: Record<string, unknown>, signal: AbortSignal): Promise<CallOutcome> {
    const tool = l.tools.find((t) => t.name === name);
    if (!tool) throw new ForAgent(NO.tool(name));
    const s = sensitiveCall(tool, input);
    if (s) {
      await this.step(r, l, site, s, signal);
      const now = l.tools.find((t) => t.name === name);
      if (!now || JSON.stringify(now) !== JSON.stringify(tool)) throw new ForAgent(NO.changed);
    }
    const id = crypto.randomUUID();
    l.actedAt = this.now();
    return new Promise<CallOutcome>((resolve, reject) => {
      const end = () => { l.calls.delete(id); clearTimeout(timer); signal.removeEventListener('abort', stopped); };
      const stopped = () => { end(); reject(signal.reason); };
      const timer = setTimeout(() => { end(); resolve({ ok: false, text: 'The page’s tool did not answer in two minutes.' }); }, TOOL_TIMEOUT_MS);
      signal.addEventListener('abort', stopped, { once: true });
      l.calls.set(id, { documentId: page.documentId, done: (o) => { end(); resolve(o); } });
      chrome.tabs.sendMessage(r.tabId, { labib: 'tool', id, name, input: JSON.stringify(input) } satisfies ToTab, { documentId: page.documentId }).catch(() => { end(); reject(new ForAgent(NO.left)); });
    });
  }

  /* ---------- the page's side (content/tab.ts) ---------- */

  fromTab(tabId: number, documentId: string | undefined, m: { labib: 'tools'; json: string } | { labib: 'tool-done'; id: string; ok: boolean; text: string } | { labib: 'tool-person' }): void {
    const r = this.rec(tabId);
    const l = this.lives.get(tabId);
    if (!r || !l) return;
    if (m.labib === 'tools') {
      if (!this.visible(r, l.url)) return;
      l.tools = readTools(String(m.json).slice(0, 2_000_000));
      l.toolsKnown?.();
      this.syncSoon();
    } else if (m.labib === 'tool-done') {
      const c = l.calls.get(String(m.id));
      if (c && c.documentId === documentId) c.done({ ok: m.ok === true, text: String(m.text).slice(0, 2_000_000) });
    } else if (l.calls.size) void this.show(tabId);
  }

  async show(tabId: number): Promise<void> {
    const tab = await chrome.tabs.update(tabId, { active: true }).catch(() => undefined);
    if (tab?.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
  }

  /** Reads the tab's address and title; its address is the answer. */
  private async look(tabId: number): Promise<string> {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const l = this.lives.get(tabId);
    if (!tab) throw new ForAgent(NO.gone);
    if (l) this.took(l, tab);
    return tab.url ?? '';
  }
  private took(l: Live, tab: chrome.tabs.Tab): void {
    if (tab.url !== undefined && tab.url !== l.url) { if (siteOf(tab.url) !== siteOf(l.url) || tab.status === 'loading') l.tools = []; l.url = tab.url; }
    l.title = tab.title ?? '';
    if (tab.favIconUrl) l.icon = tab.favIconUrl; else delete l.icon;
  }

  onUpdated(tabId: number, change: { url?: string; title?: string; status?: string }, tab: chrome.tabs.Tab): void {
    const l = this.lives.get(tabId);
    const r = this.rec(tabId);
    if (!l || !r) return;
    if (change.status === 'loading') {
      l.tools = [];
      // the page a tool ran in is gone: a form that sent itself ends this way
      for (const c of [...l.calls.values()]) c.done({ ok: true, text: 'null', ...(siteOf(tab.url ?? '') ? { navigatedTo: this.visible(r, tab.url!) ? tab.url! : siteOf(tab.url!)! } : {}) });
    }
    this.took(l, tab);
    if (change.status) void this.dress(tabId).catch(() => undefined);
    if (change.url !== undefined || change.title !== undefined || change.status === 'complete') { this.o.onChange(); this.syncSoon(); }
  }
  onRemoved(tabId: number): void {
    const l = this.lives.get(tabId);
    const r = this.rec(tabId);
    if (!r) return;
    this.records = this.records.filter((x) => x !== r);
    this.lives.delete(tabId);
    l?.stop.abort(new ForAgent('The user closed this tab.'));
    this.changed();
    void this.syncNow();
    void this.undress(r);
  }
  onReplaced(added: number, removed: number): void {
    const r = this.rec(removed);
    if (!r) return;
    const l = this.at(removed);
    this.lives.delete(removed);
    r.tabId = added;
    this.lives.set(added, l);
    this.changed();
    void this.syncNow();
    void this.dress(added).catch(() => undefined);
  }

  /* ---------- what the person sees ---------- */

  private overlay(r: SharedRecord, on: boolean): OverlayState {
    const lang = this.o.lang();
    const bot = this.o.bot(r.botId);
    const working = on && this.lives.get(r.tabId)?.working === true;
    // the page of a message shows nothing until the agent is in it: the panel says it is shared
    if (r.auto && !working) on = false;
    const name = bot?.name ?? 'Labib';
    return {
      on, working, name, label: say(lang, working ? 'pill.working' : 'pill.shared', { name }), stop: say(lang, 'share.stop'), rtl: lang === 'ar',
      avatar: bot ? styleSvg(avatarForBot(bot), { id: safeId(`lb-${bot.id}`), state: working ? 'thinking' : 'idle' }) : '',
    };
  }

  private async tell(tabId: number, m: ToTab): Promise<void> { await chrome.tabs.sendMessage(tabId, m, { frameId: 0 }).catch(() => undefined); }

  /** Where the agent's mouse is, drawn on the page for the person. */
  pointer(tabId: number, x: number, y: number, down = false): void { void this.tell(tabId, { labib: 'pointer', x, y, down }); }

  /** Puts the page's side into the tab's page, when its site is allowed, and says what to show. */
  private async dress(tabId: number): Promise<void> {
    const r = this.rec(tabId);
    const l = this.lives.get(tabId);
    if (!r || !l || !this.visible(r, l.url) || !(await chrome.permissions.contains({ origins: [hostPattern(siteOf(l.url)!)] }))) return;
    const page = await pageOf(tabId);
    if (!this.visible(r, page.url)) return;
    const target = { tabId, documentIds: [page.documentId] };
    await chrome.scripting.executeScript({ target, files: ['content/tab.js'] });
    await chrome.scripting.executeScript({ target, world: 'MAIN', files: ['content/page.js'] });
    if (this.rec(tabId) === r) await this.tell(tabId, { labib: 'overlay', state: this.overlay(r, true) });
  }

  /** The agent works in the tab from here on: the group, the glow, and what the page offers. */
  private async work(r: SharedRecord, l: Live): Promise<void> {
    if (l.working) return;
    l.working = true;
    r.used = true;
    this.o.onChange();
    await this.group(r);
    const known = new Promise<void>((done) => { l.toolsKnown = done; });
    await this.dress(r.tabId).catch(() => undefined);
    // a page's tools come a moment after its script does; one without any answers with an empty list
    if (this.visible(r, l.url)) await Promise.race([known, (this.o.pause ?? ((ms: number) => new Promise<void>((x) => { setTimeout(x, ms); })))(400)]);
    delete l.toolsKnown;
  }

  private async group(r: SharedRecord): Promise<void> {
    if (r.grouped) return;
    try {
      const tab = await chrome.tabs.get(r.tabId);
      // a pinned tab can't be in a group: joining one would unpin it
      if (tab.pinned) return;
      const title = this.o.lang() === 'ar' ? 'لبيب' : 'Labib';
      const had = (await chrome.tabGroups.query({ windowId: tab.windowId })).find((g) => GROUP_NAMES.includes(g.title ?? ''));
      if (had && tab.groupId === had.id) return;
      const groupId = await chrome.tabs.group({ tabIds: [r.tabId], ...(had ? { groupId: had.id } : { createProperties: { windowId: tab.windowId } }) });
      r.grouped = true;
      if (tab.groupId >= 0) r.groupBefore = tab.groupId;
      if (!had) await chrome.tabGroups.update(groupId, { title, color: 'green' });
      this.changed();
    } catch { /* the person is dragging tabs, or the window has no groups: the glow and the pill still say it */ }
  }

  private async ungroup(r: SharedRecord): Promise<void> {
    if (!r.grouped) return;
    r.grouped = false;
    const before = r.groupBefore;
    delete r.groupBefore;
    try {
      const tab = await chrome.tabs.get(r.tabId);
      const group = tab.groupId >= 0 ? await chrome.tabGroups.get(tab.groupId) : null;
      // moved by the person since: theirs to keep where it is
      if (!group || !GROUP_NAMES.includes(group.title ?? '')) return;
      const back = before !== undefined && await chrome.tabGroups.get(before).then((g) => g.windowId === tab.windowId, () => false);
      if (back) await chrome.tabs.group({ tabIds: [r.tabId], groupId: before });
      else await chrome.tabs.ungroup([r.tabId]);
    } catch { /* closed meanwhile */ }
  }

  /** The panel's language changed: the pills say it. */
  relabel(): void { for (const r of this.records) void this.tell(r.tabId, { labib: 'overlay', state: this.overlay(r, true) }); }

  /* ---------- downloads (background/downloads.ts) ---------- */

  /** Whose doing a download that just began is: a tab an agent is acting in, or acted in a moment ago. */
  downloader(from: string | undefined): { tabId: number; botId: string; botName: string; site: string; signal: AbortSignal; allowed: boolean } | null {
    const now = this.now();
    for (const r of this.records) {
      const l = this.at(r.tabId);
      if (!l.actedAt) continue;
      const site = siteOf(l.url) ?? '';
      const recent = now - l.actedAt < DOWNLOAD_AFTER_MS;
      const busy = l.ops.size > 0;
      if (!recent && !(busy && from && siteOf(from) === site)) continue;
      const allowed = now - l.downloadOk < 60_000;
      l.downloadOk = 0;
      return { tabId: r.tabId, botId: r.botId, botName: this.o.bot(r.botId)?.name ?? '', site: site || (from ? siteOf(from) ?? '' : ''), signal: l.stop.signal, allowed };
    }
    return null;
  }
}
