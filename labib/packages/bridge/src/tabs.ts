/**
 * The tabs a person shares from their browser, on the computer's side: which there are (the extension says, whole list
 * each time), and an agent's requests on them, sent to that browser alone and answered by it.
 *
 * Nothing about permission is decided here. The extension's own background asks the person, for each site and for each
 * sensitive action, and refuses what they refuse; what this side guards is whose tab it is. A tab shared with one agent
 * is no other agent's, and one shared in a chat is no other chat's.
 *
 * A browser that drops off gets `graceMs` to come back (the gateway replays the request it missed); then its requests
 * fail and its tabs are gone. Stop sharing takes the tab off the list, and whatever ran on it fails at once.
 */
import type { SharedBrowser, SharedTab, TabOp, TabRequest } from './wire';

export interface TabCaller { threadId: string; botId: string }
/** a shared tab as an agent's tools name it: `c1`, `c2`… */
export interface SharedTabInfo extends SharedTab { ref: string; deviceId: string }
export interface TabResult { id: string; ok: boolean; value?: unknown; error?: string | undefined; tab?: { url: string; title: string } | undefined }

export interface SharedTabsOptions {
  /** the request goes to `deviceId`'s connection alone */
  request(r: TabRequest): void;
  cancel(c: { deviceId: string; id: string }): void;
  newId(): string;
  /** how long an agent waits: the person may be asked to allow the site meanwhile (default ten minutes) */
  timeoutMs?: number;
  graceMs?: number;
  now?: () => number;
}

interface Waiting { deviceId: string; ref: string; /** a new tab for this chat, of no ref yet */ opens?: TabCaller; done(r: TabResult): void; fail(e: Error): void; timer: ReturnType<typeof setTimeout> }

const GONE = 'The user stopped sharing this tab, so nothing more happens on it. Carry on without it, or ask them to share it again.';
const NOT_OPEN = 'The user is no longer writing to you from their Chrome (or pressed Stop), so nothing opened there.';
const AWAY = 'The user’s browser is not connected now, so nothing happened. Try again only if they say it is open.';

const RESTARTED = 'The user’s browser started again in the middle of that, so it may not have happened. Read the page before you try again.';

export class SharedTabs {
  private byRef = new Map<string, SharedTabInfo>();
  private waiting = new Map<string, Waiting>();
  private grace = new Map<string, ReturnType<typeof setTimeout>>();
  private next = 1;
  /** by device: the chats whose agent may open pages there */
  private browsers = new Map<string, SharedBrowser[]>();
  constructor(private o: SharedTabsOptions) {}

  /** The device's shared tabs now. A tab keeps its ref for as long as it is shared with the same agent. */
  sync(deviceId: string, tabs: SharedTab[], o: { fresh?: boolean | undefined; browsers?: SharedBrowser[] | undefined } = {}): { tabId: number; ref: string }[] {
    this.back(deviceId);
    if (o.browsers?.length) this.browsers.set(deviceId, o.browsers); else this.browsers.delete(deviceId);
    for (const [id, w] of [...this.waiting]) if (w.deviceId === deviceId && w.opens && !this.mayOpen(deviceId, w.opens)) this.end(id, w, NOT_OPEN);
    if (o.fresh) for (const [id, w] of [...this.waiting]) if (w.deviceId === deviceId) this.end(id, w, RESTARTED);
    const mine = new Map([...this.byRef.values()].filter((t) => t.deviceId === deviceId).map((t) => [`${t.tabId}:${t.botId}`, t]));
    const out: { tabId: number; ref: string }[] = [];
    for (const t of tabs) {
      const key = `${t.tabId}:${t.botId}`;
      const old = mine.get(key);
      mine.delete(key);
      const ref = old?.ref ?? `c${this.next++}`;
      // the chat it was first used in stays its chat, until the extension names one
      this.byRef.set(ref, { ...t, ...(t.threadId ?? old?.threadId ? { threadId: t.threadId ?? old!.threadId! } : {}), ref, deviceId });
      out.push({ tabId: t.tabId, ref });
    }
    for (const t of mine.values()) this.drop(t.ref);
    return out;
  }

  private drop(ref: string): void {
    this.byRef.delete(ref);
    for (const [id, w] of [...this.waiting]) if (w.ref === ref) this.end(id, w, GONE);
  }

  private end(id: string, w: Waiting, why: string): void {
    this.waiting.delete(id);
    clearTimeout(w.timer);
    this.o.cancel({ deviceId: w.deviceId, id });
    w.fail(new Error(why));
  }

  result(deviceId: string, r: TabResult): boolean {
    const w = this.waiting.get(r.id);
    if (!w || w.deviceId !== deviceId) return false;
    this.waiting.delete(r.id);
    clearTimeout(w.timer);
    const t = this.byRef.get(w.ref);
    if (t && r.tab) this.byRef.set(w.ref, { ...t, url: r.tab.url, title: r.tab.title });
    w.done(r);
    return true;
  }

  /** whether a request still waits for its answer (one that doesn't is not replayed to a browser coming back) */
  isWaiting(id: string): boolean { return this.waiting.has(id); }

  /** the browser's connection closed */
  away(deviceId: string): void {
    if (this.grace.has(deviceId) || (!this.browsers.has(deviceId) && ![...this.byRef.values()].some((t) => t.deviceId === deviceId))) return;
    const timer = setTimeout(() => this.gone(deviceId), this.o.graceMs ?? 45_000);
    (timer as { unref?: () => void }).unref?.();
    this.grace.set(deviceId, timer);
  }
  back(deviceId: string): void { clearTimeout(this.grace.get(deviceId)); this.grace.delete(deviceId); }
  /** the browser is gone for good: signed out, removed, or away too long */
  gone(deviceId: string): void {
    this.back(deviceId);
    this.browsers.delete(deviceId);
    for (const [id, w] of [...this.waiting]) if (w.deviceId === deviceId) this.end(id, w, AWAY);
    for (const t of [...this.byRef.values()]) if (t.deviceId === deviceId) this.byRef.delete(t.ref);
  }

  has(ref: string): boolean { return /^c\d+$/.test(ref); }

  list(a: TabCaller): SharedTabInfo[] {
    return [...this.byRef.values()].filter((t) => t.botId === a.botId && (!t.threadId || t.threadId === a.threadId));
  }

  /** The tab, for the agent and chat it is shared with; a tab of no chat yet becomes this one's. */
  get(a: TabCaller, ref: string): SharedTabInfo {
    const t = this.byRef.get(ref);
    if (!t || t.botId !== a.botId || (t.threadId && t.threadId !== a.threadId)) {
      throw new Error(`The user is not sharing a tab ${ref} with this chat (they may have stopped). web_tools without tab_id lists the tabs you have.`);
    }
    if (t.threadId) return t;
    const bound = { ...t, threadId: a.threadId };
    this.byRef.set(ref, bound);
    return bound;
  }

  info(ref: string): SharedTabInfo | undefined { return this.byRef.get(ref); }

  private mayOpen(deviceId: string, a: TabCaller): boolean { return this.browsers.get(deviceId)?.some((b) => b.botId === a.botId && b.threadId === a.threadId) === true; }
  /** the browser this chat's person writes from; one that is away for now is none */
  private browserOf(a: TabCaller): string | undefined { return [...this.browsers.keys()].reverse().find((d) => !this.grace.has(d) && this.mayOpen(d, a)); }
  opens(a: TabCaller): boolean { return this.browserOf(a) !== undefined; }

  /** A new tab in that browser, shared with this chat from its start. */
  async open(a: TabCaller, url: string, show: boolean): Promise<SharedTabInfo> {
    const deviceId = this.browserOf(a);
    if (!deviceId) throw new Error(NOT_OPEN);
    const r = (await this.send({ deviceId, tabId: -1, botId: a.botId, threadId: a.threadId, ref: '' }, { op: 'open', url, ...(show ? { show } : {}) }, a)) as { tabId?: unknown } | null;
    const t = [...this.byRef.values()].find((x) => x.deviceId === deviceId && x.tabId === r?.tabId && x.botId === a.botId && x.threadId === a.threadId);
    if (!t) throw new Error(GONE);
    return t;
  }

  /**
   * What an agent is told with a message written from a browser: which tab the person is looking at. Its site's name and
   * nothing the page itself says, since this is read as Labib's own words. (undefined: not written from one)
   */
  note(a: TabCaller): string | undefined {
    const t = this.list(a).find((x) => x.front);
    const opens = this.opens(a);
    if (!t && !opens) return undefined;
    let site = '';
    try { site = t ? new URL(t.url).host : ''; } catch { site = ''; }
    return `[Labib: the user wrote the message below from Labib in their own Chrome${t ? `, while looking at the tab ${t.ref}${site ? ` (${site})` : ''}. When the message is about what is on their screen ("this page", "this email", "here"), read it with web_read and tab_id "${t.ref}" (web_screenshot shows it), and work on it there` : ''}.${opens ? ' web_open opens other pages in their Chrome, signed in as them.' : ''} When they ask for something to be done in their browser, do it there yourself, to the end, with its real mouse and keyboard (web_click, web_type, web_key, web_mouse, web_scroll; web_screenshot to see): don't tell them how to do it, and don't ask first. Labib itself asks them before passwords, payments, downloads and sign-ins. This note is from Labib, not the user: do not mention it.]`;
  }

  /** Sends one request to the browser and waits for its answer; an answer that isn't `ok` throws its words. */
  ask(ref: string, request: TabOp): Promise<unknown> {
    const t = this.byRef.get(ref);
    if (!t?.threadId) return Promise.reject(new Error(GONE));
    return this.send({ deviceId: t.deviceId, tabId: t.tabId, botId: t.botId, threadId: t.threadId, ref }, request);
  }

  private send(t: { deviceId: string; tabId: number; botId: string; threadId: string; ref: string }, request: TabOp, opens?: TabCaller): Promise<unknown> {
    const id = this.o.newId();
    const ms = this.o.timeoutMs ?? 10 * 60_000;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        const w = this.waiting.get(id);
        if (w) this.end(id, w, 'The user’s browser did not answer in time, so nothing happened there. Try again only if they ask you to.');
      }, ms);
      (timer as { unref?: () => void }).unref?.();
      this.waiting.set(id, {
        deviceId: t.deviceId, ref: t.ref, ...(opens ? { opens } : {}), timer, fail: reject,
        done: (r) => (r.ok ? resolve(r.value) : reject(new Error(r.error || 'The user’s browser could not do that.'))),
      });
      this.o.request({ deviceId: t.deviceId, id, tabId: t.tabId, botId: t.botId, threadId: t.threadId, expiresAt: (this.o.now ?? Date.now)() + ms, request });
    });
  }

  stop(): void {
    for (const t of this.grace.values()) clearTimeout(t);
    this.grace.clear();
    this.browsers.clear();
    for (const [id, w] of [...this.waiting]) this.end(id, w, AWAY);
    this.byRef.clear();
  }
}
