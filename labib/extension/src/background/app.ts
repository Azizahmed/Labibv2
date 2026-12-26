/**
 * The background, put together: the account, the computers, the shared tabs, the replies from X, and the one channel to
 * the side panel. `index.ts` ties it to Chrome's events.
 */
import { CloudApi } from '@appubot/client';
import type { DeviceIdentity, EventName, MethodName, Thread } from '@appubot/protocol';
import { spacedCode } from '@labib/bridge';
import type { TabRequest } from '@labib/bridge/wire';
import type { RouteDeps } from '@labib/mobile/src/core/route';
import { API, MIC_PAGE, PANEL_PAGE, PANEL_PORT } from '../shared/config';
import { CodedError, failureOf } from '../shared/failure';
import type { Account, BackgroundApi, BackgroundCall, ConnectView, FromTab, Lang, PanelState, Settings, ToBackground, ToPanel, CloudChoice, Failure } from '../shared/types';
import { Awake } from './awake';
import { Computers, type Pairing } from './computers';
import { describeBrowser } from './device';
import { Debug } from './debug';
import { Gate, hostPattern } from './gate';
import { Sharing } from './sharing';
import { AppRequest, SignIn, type PendingRequest, type SignedIn } from './signIn';
import { SettingsSchema, local, session } from './storage';
import { X_ORIGINS, cleanHandle, names, readReply, registerX } from './x';
import { XQueue, xPrompt } from './xQueue';

const X_ALARM = 'x';
const REVIVE_ALARM = 'revive';
const LINGER_MS = 15_000;
const MAX_FILE = 20 * 1024 * 1024;
export const DEFAULT_SETTINGS: Settings = { theme: 'system', keepShared: false, page: true, askSites: false, x: { on: false, handle: '' } };

export interface AppOptions { api?: string; fetch?: typeof fetch; routeDeps?: RouteDeps; pause?: (ms: number) => Promise<void>; sleep?: (ms: number) => Promise<void> }

const browserLang = (): Lang => (/^ar\b/i.test(chrome.i18n.getUILanguage()) ? 'ar' : 'en');
const toBase64 = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

export class App {
  settings: Settings = DEFAULT_SETTINGS;
  account: Account | null = null;
  private token: string | null = null;
  private deviceId = '';
  private connect: ConnectView = { step: 'idle' };
  private connecting: PendingRequest | null = null;
  private connectTurn = 0;
  /** the person picks the computer themselves; else Labib does (`findHome`) */
  private byHand = false;
  private homing: Promise<void> | null = null;
  private cloud: PanelState['cloud'] = { loading: false, items: [] };
  private panels = new Map<chrome.runtime.Port, boolean>();
  private pushing: ReturnType<typeof setTimeout> | null = null;
  private linger: ReturnType<typeof setTimeout> | null = null;
  private xTimer: ReturnType<typeof setTimeout> | null = null;

  signIn: SignIn;
  gate!: Gate;
  computers!: Computers;
  sharing!: Sharing;
  debug = new Debug({ cancelled: (tabId) => { void this.sharing.stop(tabId); }, pointer: (tabId, x, y, down) => this.sharing.pointer(tabId, x, y, down) });
  x!: XQueue;
  private awake = new Awake((needed) => this.onNeed(needed));
  private appRequest: AppRequest;
  private api: string;

  constructor(private o: AppOptions = {}) {
    this.api = o.api ?? API;
    const f = o.fetch ? { fetch: o.fetch } : {};
    const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => { setTimeout(r, ms); }));
    this.signIn = new SignIn({ api: this.api, ...f, device: describeBrowser, lang: () => this.lang, onView: (v) => { this.awake.need('sign-in', v.step === 'waiting' && !v.ended); this.push(); }, onSignedIn: (s) => this.signedIn(s), sleep });
    this.appRequest = new AppRequest({ api: this.api, ...f, token: () => this.token, device: describeBrowser, now: Date.now, sleep });
  }

  /** Reads what was kept. Every event waits for this. */
  async start(): Promise<void> {
    const [token, account, deviceId, file, tokens, settings, sites, x, byHand, shared, chats] = await Promise.all([
      local.get('token'), local.get('account'), local.get('deviceId'), local.get('computers'), local.get('computerTokens'), local.get('settings'), local.get('sites'), local.get('x'), local.get('byHand'), session.get('shared'), session.get('chats'),
    ]);
    this.token = token ?? null;
    this.account = this.token ? account ?? null : null;
    this.settings = settings ?? DEFAULT_SETTINGS;
    this.byHand = byHand ?? false;
    this.deviceId = deviceId ?? `web_${crypto.randomUUID().replace(/-/g, '')}`;
    if (!deviceId) await local.set('deviceId', this.deviceId);

    this.gate = new Gate({
      onChange: () => { void this.badge(); this.push(); },
      save: (s) => { void local.set('sites', s); },
      reachable: (site) => chrome.permissions.contains({ origins: [hostPattern(site)] }),
      all: () => !this.settings.askSites,
    }, sites ?? []);
    this.computers = new Computers({
      device: () => this.identity(),
      saveFile: (t) => { void local.set('computers', t); },
      saveTokens: (t) => { void local.set('computerTokens', t); },
      onChange: () => this.push(),
      onEvent: (e, p) => this.onEvent(e, p),
      onHello: (snapshot, resumed) => {
        this.toPanels({ t: 'hello', snapshot, computerId: this.computers.active?.id ?? null, resumed });
        void this.sharing.onHello(snapshot.threads);
        void this.x.flush(true);
      },
      onSwitch: () => { this.sharing.switched(); this.toPanels({ t: 'hello', snapshot: null, computerId: this.computers.active?.id ?? null, resumed: false }); },
      ...(this.o.routeDeps ? { routeDeps: this.o.routeDeps } : {}),
    }, file ?? null, tokens ?? {});
    this.sharing = new Sharing({
      gate: this.gate,
      call: (m, p) => this.computers.call(m, p),
      connected: () => this.computers.connected,
      bot: (id) => this.computers.data.bots.find((b) => b.id === id),
      thread: (id) => this.computers.data.threads.find((t) => t.id === id),
      lang: () => this.lang, keepDefault: () => this.settings.keepShared,
      debug: this.debug,
      save: (r, c) => { void session.set('shared', r); void session.set('chats', c); this.awake.need('shared', r.length > 0); void this.revive(r.length > 0); },
      onChange: () => this.push(),
      ...(this.o.pause ? { pause: this.o.pause } : {}),
    }, shared ?? [], chats ?? []);
    this.x = new XQueue({
      send: (i) => this.sendX(i),
      save: (items) => { void local.set('x', items); },
      onChange: () => { void this.badge(); this.push(); },
      wakeAt: (at) => this.wakeX(at),
    }, x ?? []);
    await this.sharing.restore();
    this.awake.need('shared', this.sharing.records.length > 0);
    if (this.x.waiting) void this.x.flush();
    void registerX(this.settings.x.on);
  }

  get lang(): Lang { return this.settings.lang ?? browserLang(); }
  private async identity(): Promise<DeviceIdentity> { const d = await describeBrowser(); return { id: this.deviceId, name: d.name, platform: 'web', appVersion: chrome.runtime.getManifest().version }; }

  /* ---------- the panel ---------- */

  state(): PanelState {
    return {
      settings: this.settings, browserLang: browserLang(), account: this.account, signIn: this.signIn.view, connect: this.connect, byHand: this.byHand, cloud: this.cloud,
      computers: this.computers.views(), conn: this.computers.conn, shared: this.sharing.views(), old: this.sharing.old, asks: this.gate.asks, sites: this.gate.sites, x: this.x.views(),
    };
  }
  private push(): void { this.pushing ??= setTimeout(() => { this.pushing = null; if (this.panels.size) this.toPanels({ t: 'state', state: this.state() }); }, 16); }
  private toPanels(m: ToPanel): void { for (const p of this.panels.keys()) try { p.postMessage(m); } catch { /* closing */ } }

  /** Only the extension's own panel, by the address Chrome gives for the sender: a content script can open a port too (its address is the page's), and gets nothing. */
  onConnect(port: chrome.runtime.Port): void {
    const from = port.sender;
    const own = from?.id === chrome.runtime.id && (from.url ?? '').split(/[?#]/)[0] === chrome.runtime.getURL(PANEL_PAGE);
    if (port.name !== PANEL_PORT || !own) { port.disconnect(); return; }
    this.panels.set(port, true);
    port.onDisconnect.addListener(() => { this.panels.delete(port); this.awake.need('panel', this.panels.size > 0); this.computers.setFront([...this.panels.values()].some(Boolean)); });
    port.onMessage.addListener((m: ToBackground) => { void this.fromPanel(port, m); });
    this.awake.need('panel', true);
    this.computers.setFront(true);
    port.postMessage({ t: 'state', state: this.state() } satisfies ToPanel);
    const snapshot = this.computers.snapshot();
    if (snapshot) port.postMessage({ t: 'hello', snapshot, computerId: this.computers.active?.id ?? null, resumed: false } satisfies ToPanel);
    if (this.account) void this.goHome();
  }

  private async fromPanel(port: chrome.runtime.Port, m: ToBackground): Promise<void> {
    if (m.t === 'seen') { this.panels.set(port, m.on); this.computers.setFront([...this.panels.values()].some(Boolean)); return; }
    let answer: ToPanel;
    try {
      if (m.t === 'rpc' && /^(tabs|signin)\./.test(m.method)) throw new CodedError('forbidden');
      const value = m.t === 'rpc' ? await this.computers.call(m.method, m.params) : await this.calls[m.name](m.args as never);
      answer = { t: 'reply', id: m.id, ok: true, value };
    } catch (e) { answer = { t: 'reply', id: m.id, ok: false, error: failureOf(e) }; }
    try { port.postMessage(answer); } catch { /* closed meanwhile */ }
  }

  private calls: { [K in BackgroundCall]: (a: BackgroundApi[K][0]) => Promise<BackgroundApi[K][1]> | BackgroundApi[K][1] } = {
    'signIn.apps': ({ identifier }) => this.signIn.withApps(identifier),
    'signIn.resend': () => this.signIn.resend(),
    'signIn.cancel': () => this.signIn.cancel(),
    'signIn.web': () => this.signIn.withWeb(),
    'signIn.code': ({ identifier }) => this.signIn.sendCode(identifier),
    'signIn.verify': ({ code }) => this.signIn.verify(code),
    signOut: () => this.signOut(),
    'cloud.refresh': async () => { await this.loadCloud(); },
    'connect.home': async () => { this.cancelConnect(); await this.hand(false); await this.goHome(); },
    'connect.choose': async () => { await this.hand(true); this.cancelConnect(); },
    'connect.cloud': async ({ key }) => { await this.hand(true); await this.connectCloud(key); },
    'connect.ask': async () => { await this.hand(true); await this.askComputers(); },
    'connect.cancel': () => this.cancelConnect(),
    'computers.use': async ({ id }) => { await this.hand(true); await this.computers.use(id); },
    'computers.remove': async ({ id }) => { await this.hand(true); await this.computers.remove(id); },
    'computers.retry': () => this.computers.retry(),
    'page.attach': ({ botId, threadId, windowId }) => (this.settings.page ? this.sharing.attach(botId, threadId, windowId) : undefined),
    'share.start': ({ tabIds, botId, threadId }) => this.sharing.share(tabIds, botId, threadId),
    'share.stop': ({ tabId }) => this.sharing.stop(tabId),
    'share.keep': ({ tabId, keep }) => this.sharing.keep(tabId, keep),
    'share.show': ({ tabId }) => this.sharing.show(tabId),
    'ask.answer': ({ id, answer }) => this.gate.answer(id, answer),
    'sites.remove': ({ site }) => this.forgetSite(site),
    'x.retry': ({ id }) => this.x.retry(id),
    'x.cancel': ({ id }) => this.x.cancel(id),
    'settings.set': ({ patch }) => this.setSettings(patch),
    'mic.open': async () => { await chrome.tabs.create({ url: `${chrome.runtime.getURL(MIC_PAGE)}?lang=${this.lang}&theme=${this.settings.theme}` }); },
    'file.read': async ({ url }) => {
      if (!this.computers.link) throw new CodedError('not_connected');
      const f = await this.computers.link.fetchBytes(url);
      if (f.bytes.length > MAX_FILE) throw new CodedError('too_large');
      return { type: f.type, base64: toBase64(f.bytes) };
    },
  };

  private async badge(): Promise<void> {
    const n = this.gate.asks.length + this.x.items.filter((i) => i.status === 'failed').length;
    await chrome.action.setBadgeBackgroundColor({ color: '#d29a2a' });
    await chrome.action.setBadgeText({ text: n ? String(n) : '' });
  }

  /* ---------- the account ---------- */

  private client(): CloudApi { return new CloudApi({ baseUrl: this.api, token: this.token, ...(this.o.fetch ? { fetch: this.o.fetch } : {}), onUnauthorized: () => { void this.sessionEnded(); } }); }

  private async signedIn(s: SignedIn): Promise<void> {
    this.token = s.token;
    this.account = s.account;
    await Promise.all([local.set('token', s.token), local.set('account', s.account)]);
    await this.hand(false);
    void this.goHome(s.pairing);
  }

  /** The server no longer knows this session. The computers paired here still do: they stay for the next sign-in. */
  private async sessionEnded(): Promise<void> {
    if (!this.token) return;
    this.token = null;
    this.account = null;
    await local.remove('token', 'account');
    await this.sharing.stop();
    this.push();
  }

  async signOut(): Promise<void> {
    await this.sharing.stop();
    this.cancelConnect();
    await this.computers.removeAll();
    const api = this.client();
    this.token = null;
    this.account = null;
    this.cloud = { loading: false, items: [] };
    for (const i of [...this.x.items]) this.x.cancel(i.id);
    for (const s of [...this.gate.sites]) await this.forgetSite(s.site);
    await this.hand(false);
    await this.setSettings({ x: { on: false, handle: this.settings.x.handle } });
    await local.remove('token', 'account', 'computers', 'computerTokens');
    this.push();
    await api.signOut().catch(() => undefined);
  }

  /* ---------- finding a computer ---------- */

  private async hand(on: boolean): Promise<void> { this.byHand = on; await local.set('byHand', on); this.push(); }

  /** To the person's agents without a question first; one look at a time. */
  private goHome(pairing: Pairing | null = null): Promise<void> { return (this.homing ??= this.findHome(pairing).finally(() => { this.homing = null; })); }

  /**
   * Where the agents are is Labib's to know (docs/HOME-PLAN.md): with a plan, in the cloud; without one, on the person's
   * own computer. The cloud computer takes this browser on the account's word. A person's own computer asks them there,
   * once. `pairing`: the computer that approved the sign-in, which is the home only where no plan is.
   */
  private async findHome(pairing: Pairing | null): Promise<void> {
    const where = await this.loadCloud();
    const busy = this.connect.step === 'pairing' || (this.connect.step === 'asking' && !this.connect.ended);
    if (!this.token || this.byHand || busy) return;
    const active = this.computers.active;
    const mine = this.cloud.items.find((c) => !c.team);
    if (mine?.ready && where !== 'computer') { if (!active || mine.pairedId !== active.id) await this.connectCloud(mine.key); return; }
    if (pairing) { await this.pairWith(pairing); return; }
    if (active) {
      // the plan ended: back to the computer it is paired with, if any
      const own = mine?.pairedId === active.id ? this.computers.views().find((c) => !c.cloud) : undefined;
      if (own) await this.computers.use(own.id);
      return;
    }
    if (this.cloud.error) return;
    const team = this.cloud.items.find((c) => c.team && c.ready);
    if (team) await this.connectCloud(team.key); else void this.askComputers();
  }

  /** The account's cloud computers; its answer is where the account's home is, once it moved. */
  private async loadCloud(): Promise<'cloud' | 'computer' | undefined> {
    if (!this.token) return undefined;
    let where: 'cloud' | 'computer' | undefined;
    this.cloud = { ...this.cloud, loading: true, error: undefined };
    this.push();
    try {
      const o = await this.client().overview();
      where = o.account.home?.where;
      const all = [{ key: 'me', team: undefined as string | undefined, name: '', c: o.computer as typeof o.computer | undefined }, ...o.teams.map((t) => ({ key: t.team.id, team: t.team.id as string | undefined, name: t.team.name, c: t.computer }))];
      const items: CloudChoice[] = all.flatMap(({ key, team, name, c }) => {
        if (!c?.computer) return [];
        const host = new URL(c.computer.publicUrl).hostname;
        const paired = this.computers.file.computers.find((x) => x.hosts.includes(host));
        return [{ key, ...(team ? { team } : {}), name: name || c.computer.hostName, state: c.state, ready: ['running', 'asleep', 'waking', 'stopped'].includes(c.state), ...(paired ? { pairedId: paired.id } : {}) }];
      });
      this.cloud = { loading: false, items };
    } catch (e) { this.cloud = { ...this.cloud, loading: false, error: failureOf(e) }; }
    this.push();
    return where;
  }

  private showConnect(v: ConnectView): void { this.connect = v; this.awake.need('connect', v.step === 'pairing' || (v.step === 'asking' && !v.ended)); this.push(); }

  private async pairWith(p: Pairing, slow = false): Promise<void> {
    const turn = ++this.connectTurn;
    this.showConnect({ step: 'pairing', name: p.hostName, ...(slow ? { slow } : {}) });
    try {
      await this.computers.pair(p);
      if (turn === this.connectTurn) this.showConnect({ step: 'idle' });
      void this.loadCloud();
    } catch (e) { if (turn === this.connectTurn) this.showConnect({ step: 'idle', error: failureOf(e) }); }
  }

  private async connectCloud(key: string): Promise<void> {
    const c = this.cloud.items.find((x) => x.key === key);
    if (!c) throw new CodedError('not_found');
    if (c.pairedId) { await this.computers.use(c.pairedId); return; }
    const turn = ++this.connectTurn;
    this.showConnect({ step: 'pairing', name: c.name, slow: c.state !== 'running' });
    try {
      const d = await this.identity();
      const r = await this.client().pair({ name: d.name, platform: 'web' }, undefined, c.team, d.id);
      if (turn !== this.connectTurn) return;
      await this.pairWith({ code: r.code, hosts: r.hosts, port: r.port, hostName: r.hostName, connectKey: r.key }, c.state !== 'running');
    } catch (e) { if (turn === this.connectTurn) this.showConnect({ step: 'idle', error: failureOf(e) }); }
  }

  /** Signed in without a computer: the account's own computers are asked for a pairing, and the person says yes on one. */
  private async askComputers(): Promise<void> {
    this.cancelConnect();
    const turn = this.connectTurn;
    try {
      const r = await this.appRequest.make();
      if (turn !== this.connectTurn) { void this.appRequest.cancel(r); return; }
      this.connecting = r;
      this.showConnect({ step: 'asking', code: spacedCode(r.code), expiresAt: r.expiresAt });
      const got = await this.appRequest.wait(r);
      if (turn !== this.connectTurn) return;
      this.connecting = null;
      if (got?.pairing) await this.pairWith(got.pairing);
      else if (got) this.showConnect({ step: 'idle', error: { code: 'no_pairing' } });
      else if (this.connect.step === 'asking') this.showConnect({ ...this.connect, ended: 'expired' });
    } catch (e) {
      if (turn !== this.connectTurn) return;
      this.connecting = null;
      const error: Failure = failureOf(e);
      if (error.code === 'unauthorized') await this.sessionEnded();
      this.showConnect({ step: 'idle', error });
    }
  }
  private cancelConnect(): void {
    ++this.connectTurn;
    if (this.connecting) void this.appRequest.cancel(this.connecting);
    this.connecting = null;
    this.showConnect({ step: 'idle' });
  }

  /* ---------- the computer's events ---------- */

  private onEvent(event: EventName, payload: unknown): void {
    if (event === 'tabs.request') { void this.sharing.handle(payload as TabRequest); return; }
    if (event === 'tabs.cancel') { this.sharing.cancel((payload as { id: string }).id); return; }
    if (event === 'thread.updated') this.sharing.onThread(payload as Thread);
    this.toPanels({ t: 'event', event, payload });
  }

  private onNeed(needed: boolean): void {
    if (this.linger) { clearTimeout(this.linger); this.linger = null; }
    if (needed) this.computers.want(true);
    // the panel is closed and opened again within seconds often enough to keep the line for it
    else this.linger = setTimeout(() => { this.linger = null; this.computers.want(false); }, LINGER_MS);
  }

  /** While tabs are shared, a worker Chrome stopped is started again within the minute. */
  private async revive(on: boolean): Promise<void> { if (on) await chrome.alarms.create(REVIVE_ALARM, { periodInMinutes: 1 }); else await chrome.alarms.clear(REVIVE_ALARM); }

  /* ---------- settings and sites ---------- */

  private async setSettings(patch: Partial<Settings>): Promise<void> {
    const next = SettingsSchema.parse({ ...this.settings, ...patch, x: { ...(patch.x ?? this.settings.x), handle: cleanHandle((patch.x ?? this.settings.x).handle) } });
    if (next.x.on && (!next.x.handle || !next.x.botId || !next.x.computerId)) throw new CodedError('x_incomplete');
    if (next.x.on && !(await chrome.permissions.contains({ origins: X_ORIGINS }))) throw new CodedError('site_blocked');
    const asks = next.askSites !== this.settings.askSites, hidden = this.settings.page && !next.page;
    const relabel = next.lang !== this.settings.lang;
    this.settings = next;
    await local.set('settings', next);
    await registerX(next.x.on);
    if (!next.x.on) await chrome.permissions.remove({ origins: X_ORIGINS.filter((h) => !this.gate.sites.some((s) => hostPattern(s.site) === h)) }).catch(() => false);
    if (asks) await this.sharing.syncNow();
    if (hidden) await this.sharing.leave();
    if (relabel) this.sharing.relabel();
    this.push();
  }

  /** A site taken off the list: work going on there stops, and the browser's access goes with it. */
  private async forgetSite(site: string): Promise<void> {
    this.gate.forget(site);
    for (const s of this.sharing.views()) if (s.url.startsWith(`${site}/`) || s.url === site) await this.sharing.stop(s.tabId);
    const origin = hostPattern(site);
    const stillX = this.settings.x.on && X_ORIGINS.includes(origin);
    if (!stillX && !this.gate.sites.some((s) => hostPattern(s.site) === origin)) await chrome.permissions.remove({ origins: [origin] }).catch(() => false);
  }

  /** The person took access back in the browser's own settings: a site it no longer opens is asked about again (sharing.ts `site`). */
  async onAccessRemoved(origins: string[]): Promise<void> {
    for (const s of this.gate.sites.filter((x) => origins.includes(hostPattern(x.site)))) await this.forgetSite(s.site);
    if (this.settings.x.on && X_ORIGINS.some((h) => origins.includes(h))) await this.setSettings({ x: { ...this.settings.x, on: false } });
  }

  /* ---------- X ---------- */

  private async sendX(i: XQueue['items'][number]): Promise<void> {
    await this.computers.callOn(i.computerId, 'chat.send' as MethodName, { botId: i.botId, text: xPrompt(i.reply, i.handle), clientId: i.id });
  }
  private wakeX(at: number | null): void {
    if (this.xTimer) { clearTimeout(this.xTimer); this.xTimer = null; }
    if (at === null) { void chrome.alarms.clear(X_ALARM); return; }
    const ms = Math.max(0, at - Date.now());
    void chrome.alarms.create(X_ALARM, { when: Date.now() + Math.max(ms, 30_000) });
    // an alarm is never sooner than half a minute
    if (ms < 30_000) this.xTimer = setTimeout(() => { this.xTimer = null; void this.x.flush(); }, ms);
  }

  onAlarm(name: string): void { if (name === X_ALARM) void this.x.flush(); }
  onOnline(): void { this.computers.retry(); void this.x.flush(true); }

  /* ---------- content scripts ---------- */

  /**
   * What a content script may say, by where it runs: a shared tab's page side speaks for that tab alone, and X's script
   * for a reply on X. Neither can answer an ask, share a tab or reach the computer.
   */
  onMessage(m: FromTab, sender: chrome.runtime.MessageSender): unknown {
    const tabId = sender.tab?.id;
    if (sender.id !== chrome.runtime.id || tabId === undefined || sender.frameId !== 0 || !m || typeof m !== 'object') return undefined;
    switch (m.labib) {
      case 'stop': void this.sharing.stop(tabId); return undefined;
      case 'tools': case 'tool-done': case 'tool-person': this.sharing.fromTab(tabId, sender.documentId, m); return undefined;
      case 'x-config': return this.onX(sender) ? { handle: this.settings.x.handle } : { handle: '' };
      case 'x-reply': {
        const x = this.settings.x;
        const reply = readReply(m.reply);
        if (!this.onX(sender) || !reply || !names(reply.text, x.handle) || !x.computerId || !x.botId) return undefined;
        try { this.x.add({ reply, handle: x.handle, computerId: x.computerId, botId: x.botId }); } catch { /* a full queue is in the panel already */ }
        return undefined;
      }
      default: return undefined;
    }
  }
  private onX(sender: chrome.runtime.MessageSender): boolean { return this.settings.x.on && /^https:\/\/(x|twitter)\.com$/.test(sender.origin ?? new URL(sender.url ?? 'about:blank').origin); }
}
