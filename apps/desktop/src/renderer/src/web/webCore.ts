/**
 * The web build's own "computer" (appu.bot/app): what the desktop window gets from this Mac's gateway, done in the tab.
 * There are no bots here, so the window opens on the person's cloud computer and the switchers leave this one out,
 * reached as from the desktop app (features/cloud/cloudClient.ts: the end-to-end channel to its public port). What
 * the Mac's core does for the account (`cloudAccount.*`, main's services/cloudAccount.ts) is done here with the same
 * typed client against the backend on this host, signed in by the account pages' own session cookie (HttpOnly: never
 * read here). Anything that needs a Mac is refused as `unsupported`.
 *
 * Each browser pairs once with each cloud computer as a device of its own ("Chrome on Mac"); the device token and the
 * pinned key are kept in this origin's IndexedDB under the account, and forgotten at sign-out.
 */
import { getLocale } from '@appubot/chat-core';
import { CloudApi, CloudApiError, cloudDirectUrl, directSession, relayFetch } from '@appubot/client';
import {
  SettingsSchema, fromBase64Url, lightByDefault, newId, setChannelCipher, webCryptoChannelCipher,
  type CloudAccountView, type CloudComputer, type CloudConnection, type CloudDevice, type CloudOverview, type CloudTeamView,
  type EventName, type FileAttachment, type MethodName, type MethodParams, type MethodResult, type Settings, type Snapshot,
} from '@appubot/protocol';
import { GatewayError, type CallOptions, type ConnectionState, type GatewayLike } from '../lib/gateway';
import { browserName, browserOs, kvGet, kvKeys, kvSet } from './webNative';

/** where the app and the backend live: `/app` on this host (the dev server proxies it) */
export const WEB_BASE = (import.meta.env.BASE_URL || '/app/').replace(/\/+$/, '');
/** the header that marks the app's own requests (the backend takes the session cookie only with it) */
export const WEB_HEADER = 'x-labib-web';
/** LABIB: what a browser keeps after a sign-out: the language, which version's news were seen, and its own id (a new one would take another of the computer's device places) */
const KEPT_AFTER_SIGN_OUT: readonly string[] = ['appubot:language', 'appubot.whatsNewSeen', 'labib:web:deviceId'];

const READ_EVERY_MS = 2 * 60_000;
const VIEW_FRESH_MS = 20_000;
const QUICK_FRESH_MS = 4_000;
const SETTINGS_KEY = 'labib:web:settings';
const DEVICE_KEY = 'labib:web:deviceId';
const SIGN_IN_AT_KEY = 'labib:web:signInAt';
const PAIR_TIMEOUT_MS = 240_000;

interface Pairing { publicUrl: string; key: string; token: string; deviceId: string; hostName: string; role: 'owner' | 'full'; pairedAt: number; team?: string }

/** the sign-in page, coming back to the app */
export function signInUrl(): string {
  const q = new URLSearchParams(location.search);
  const app = q.get('app');
  const next = app && /^[a-z0-9_]{1,64}$/.test(app) ? `${WEB_BASE}?app=${app}` : WEB_BASE;
  return `/sign-in?next=${encodeURIComponent(next)}&lang=${getLocale()}`; // LABIB: the server's own sign-in page, in the app's language, then back to /app
}

const OS_LABEL = { darwin: 'Mac', win32: 'Windows', linux: 'Linux' } as const;

function webFetch(): typeof fetch {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set(WEB_HEADER, '1');
    headers.delete('authorization');
    return fetch(input, { ...init, headers, credentials: 'same-origin' });
  };
}

function windowOnly(s: Settings): Settings {
  const { launchAtLogin: _login, ...rest } = s;
  const { desktop: _desktop, ...notifications } = s.notifications;
  return { ...rest, notifications } as Settings;
}

function emptySystem(): Snapshot['system'] {
  return {
    version: '', hostName: '', platform: 'linux', arch: 'x64', homeDir: '', dataDir: '', uptimeSec: 0,
    tailscale: { installed: false, running: false }, gateway: { port: 0, bind: 'loopback' },
  } as unknown as Snapshot['system'];
}

export class WebCore implements GatewayLike {
  state: ConnectionState = 'idle';
  snapshot: Snapshot | null = null;
  readonly serverFeatures: readonly string[] = [];
  private any = new Set<(event: EventName, payload: unknown, seq: number) => void>();
  private states = new Set<(s: ConnectionState, err?: string) => void>();
  private seq = 0;
  private settings: Settings;
  private api: CloudApi;
  private view: CloudAccountView = { signedIn: false, paired: false };
  private reading: Promise<CloudAccountView> | null = null;
  private pairings: Record<string, Pairing> = {};
  private pairingsOf: string | null = null;
  /** LABIB: signed out by the person: nothing is kept here from then on */
  private left = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private signedOut = false;

  constructor(private origin = location.origin) {
    const c = webCryptoChannelCipher();
    if (c) setChannelCipher(c);
    this.settings = this.loadSettings();
    this.api = new CloudApi({ baseUrl: `${origin}${WEB_BASE}`, token: null, fetch: webFetch(), onUnauthorized: () => this.toSignIn(), language: getLocale });
  }

  /* ---------- GatewayLike ---------- */

  connect(): void {
    if (this.state === 'connected') return;
    this.setState('connecting');
    void (async () => {
      await this.refresh().catch(() => undefined);
      if (this.signedOut) return;
      this.snapshot = this.makeSnapshot();
      this.setState('connected');
      this.deliver('hello' as EventName, this.snapshot);
      this.follow();
    })();
  }

  close(): void {
    this.unfollow();
    this.setState('closed');
  }

  onAny(fn: (event: EventName, payload: unknown, seq: number) => void): () => void { this.any.add(fn); return () => { this.any.delete(fn); }; }
  onState(fn: (s: ConnectionState, err?: string) => void): () => void { this.states.add(fn); return () => { this.states.delete(fn); }; }
  fileUrl(file: Pick<FileAttachment, 'url'> | string): string { const raw = typeof file === 'string' ? file : file.url; return /^(data:|blob:|https?:)/.test(raw) ? raw : ''; }

  async call<M extends MethodName>(method: M, params?: MethodParams<M>, _opts?: CallOptions): Promise<MethodResult<M>> {
    const fn = (this.handlers as Record<string, ((p: never) => unknown) | undefined>)[method];
    if (!fn) throw new GatewayError('unsupported', 'Open Labib on your computer for this.');
    return (await fn((params ?? {}) as never)) as MethodResult<M>;
  }

  /* ---------- the window's own settings ---------- */

  private loadSettings(): Settings {
    let saved: Partial<Settings> = {};
    try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>; } catch { /* none */ }
    const s = SettingsSchema.safeParse(lightByDefault(saved)); // LABIB: light for who never chose
    return windowOnly({ ...(s.success ? s.data : SettingsSchema.parse({})), onboarded: true });
  }

  private updateSettings(patch: Partial<Settings>): Settings {
    this.settings = windowOnly({ ...this.settings, ...patch, onboarded: true });
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* private mode */ }
    if (this.snapshot) this.snapshot = { ...this.snapshot, settings: this.settings };
    this.deliver('settings.updated' as EventName, this.settings);
    return this.settings;
  }

  private makeSnapshot(): Snapshot {
    const os = browserOs();
    return {
      bots: [], threads: [], providers: [], pendingPermissions: [], devices: [], routines: [], channels: [], skills: [], groups: [], characters: [],
      computer: { backend: 'none', available: false, permissions: { accessibility: false, screenRecording: false } } as unknown as Snapshot['computer'],
      settings: this.settings,
      system: { ...emptySystem(), hostName: `${browserName()} on ${OS_LABEL[os]}` },
    };
  }

  /* ---------- the account ---------- */

  private device(): CloudDevice {
    const os = browserOs();
    return { name: `${browserName()} on ${OS_LABEL[os]}`.slice(0, 80), platform: 'web' };
  }

  private pairId(): string {
    let id: string | null = null;
    try { id = localStorage.getItem(DEVICE_KEY); } catch { /* none */ }
    if (!id || !/^[\w-]{6,80}$/.test(id)) {
      id = newId('dev');
      try { localStorage.setItem(DEVICE_KEY, id); } catch { /* private mode: one per load */ }
    }
    return id;
  }

  private toSignIn(): void {
    if (this.signedOut) return;
    this.signedOut = true;
    this.unfollow();
    // once a minute at most: a session the backend keeps refusing right after a sign-in shows the error instead of a loop
    const last = Number(sessionStorage.getItem(SIGN_IN_AT_KEY) ?? 0);
    if (Date.now() - last < 60_000) { this.setState('unauthorized', 'Signing in didn’t work. Reload the page to try again.'); return; }
    sessionStorage.setItem(SIGN_IN_AT_KEY, String(Date.now()));
    location.assign(signInUrl());
  }

  private async loadPairings(accountId: string): Promise<void> {
    if (this.pairingsOf === accountId) return;
    this.pairings = (await kvGet<Record<string, Pairing>>(`pairings:${accountId}`).catch(() => undefined)) ?? {};
    this.pairingsOf = accountId;
  }

  private async savePairings(): Promise<void> {
    if (!this.pairingsOf || this.left) return;
    await kvSet(`pairings:${this.pairingsOf}`, this.pairings).catch(() => undefined);
  }

  private slotKey(team?: string): string { return team ?? ''; }

  /** LABIB: the person's plan on the website (`/account/plan` leads there, signed in), a team's page, or `page`: where they delete their account; in the app's language */
  private accountUrl(team?: string, page?: 'delete'): string { return `${this.origin}/account${page ? `/${page}` : team ? `/teams/${encodeURIComponent(team)}` : '/plan'}?lang=${getLocale()}`; }

  private publish(next: Partial<CloudAccountView>): CloudAccountView {
    const merged = { ...this.view, ...next };
    const teams = merged.teams?.map((t) => ({ ...t, paired: !!this.pairings[t.team.id] }));
    this.view = { ...merged, ...(teams ? { teams } : {}), signedIn: !!merged.account, paired: !!this.pairings[''] };
    this.deliver('cloudAccount.updated' as EventName, this.view);
    return this.view;
  }

  private takeTeams(o: CloudOverview): CloudTeamView[] {
    const ids = o.account.teams?.map((t) => t.id) ?? [];
    const got = new Map(o.teams.map((t) => [t.team.id, t]));
    const before = new Map((this.view.teams ?? []).map((t) => [t.team.id, t]));
    return ids.map((id) => {
      const t = got.get(id);
      return t ? { team: t.team, ...(t.computer ? { computer: t.computer } : {}), paired: !!this.pairings[id] } : before.get(id) ?? null;
    }).filter((t): t is CloudTeamView => !!t);
  }

  refresh(): Promise<CloudAccountView> {
    if (this.reading) return this.reading;
    const p = (async () => {
      try {
        const o = await this.api.overview();
        await this.loadPairings(o.account.id);
        const catalog = this.view.catalog ?? (await this.api.catalog().catch(() => undefined));
        return this.publish({ account: o.account, computer: o.computer, teams: this.takeTeams(o), ...(catalog ? { catalog } : {}), error: undefined, readAt: Date.now() });
      } catch (e) {
        if (e instanceof CloudApiError && e.status === 401) { this.toSignIn(); return this.view; }
        return this.publish({ error: e instanceof Error ? e.message : String(e) });
      }
    })().finally(() => { this.reading = null; });
    this.reading = p;
    return p;
  }

  private status(refresh?: boolean): Promise<CloudAccountView> | CloudAccountView {
    const age = Date.now() - (this.view.readAt ?? 0);
    if (age < (refresh ? QUICK_FRESH_MS : VIEW_FRESH_MS)) return this.view;
    return this.refresh();
  }

  private signedIn(): void {
    if (!this.view.account) throw new GatewayError('signed_out', 'Sign in first.');
  }

  private async act<T>(fn: () => Promise<T>, after = false): Promise<T> {
    this.signedIn();
    try {
      const r = await fn();
      if (after) void this.refresh();
      return r;
    } catch (e) {
      if (e instanceof CloudApiError) throw new GatewayError(e.code === 'unauthorized' ? 'signed_out' : e.code === 'network' ? 'cloud_unreachable' : e.code, e.message); // LABIB: the refusal's own code, as the desktop keeps it: its Arabic is found by it (the hands-on review, small slips)
      throw e;
    }
  }

  private async pair(team?: string): Promise<{ paired: true; deviceId: string; replaced?: NonNullable<MethodResult<'cloudAccount.pair'>['replaced']> }> {
    this.signedIn();
    const deviceId = this.pairId();
    let p;
    try { p = await this.api.pair(this.device(), team ? undefined : 'owner', team, deviceId); } catch (e) {
      throw new GatewayError('cloud_error', e instanceof Error ? e.message : String(e));
    }
    const key = fromBase64Url(p.key);
    if (!key) throw new GatewayError('cloud_error', 'The computer’s key didn’t come through. Try again.');
    const known = team ? this.view.teams?.find((t) => t.team.id === team)?.computer : this.view.computer;
    const publicUrl = known?.computer?.publicUrl ?? `https://${p.hosts[0] ?? ''}`;
    const session = directSession({ url: cloudDirectUrl(publicUrl), macKey: key, idleMs: 1000, requestTimeoutMs: PAIR_TIMEOUT_MS });
    let res: { token: string; deviceId: string; hostName?: string; role?: string };
    try {
      const r = await relayFetch(session)(`${publicUrl}/api/pair`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: p.code, device: { id: deviceId, name: this.device().name, platform: 'web', appVersion: import.meta.env.VITE_APPUBOT_VERSION ?? '' } }),
      });
      const body = (await r.json().catch(() => ({}))) as { token?: string; deviceId?: string; hostName?: string; role?: string; error?: string };
      if (!r.ok || !body.token || !body.deviceId) throw new GatewayError(r.status === 409 ? 'device_limit' : 'pair_failed', body.error || `The computer answered ${r.status}.`);
      res = { token: body.token, deviceId: body.deviceId, ...(body.hostName ? { hostName: body.hostName } : {}), ...(body.role ? { role: body.role } : {}) };
    } catch (e) {
      if (e instanceof GatewayError) throw e;
      throw new GatewayError('cloud_unreachable', e instanceof Error ? e.message : String(e));
    } finally {
      session.close();
    }
    this.pairings[this.slotKey(team)] = { publicUrl, key: p.key, token: res.token, deviceId: res.deviceId, hostName: res.hostName || p.hostName, role: res.role === 'owner' ? 'owner' : 'full', pairedAt: Date.now(), ...(team ? { team } : {}) };
    await this.savePairings();
    this.publish({});
    return { paired: true, deviceId: res.deviceId, ...(p.replaced?.length ? { replaced: p.replaced } : {}) };
  }

  private connection(team?: string): CloudConnection | null {
    const c = this.pairings[this.slotKey(team)];
    if (!c) return null;
    // LABIB: moved to another server since it was paired: the same computer (its key is pinned) at its new address
    const now = (team ? this.view.teams?.find((t) => t.team.id === team)?.computer : this.view.computer)?.computer;
    const publicUrl = now?.movedFrom?.includes(c.publicUrl) ? now.publicUrl : c.publicUrl;
    return { publicUrl, key: c.key, token: c.token, deviceId: c.deviceId, hostName: c.hostName, role: c.role, pairedAt: c.pairedAt, ...(team ? { team } : {}) };
  }

  private async forgetPairing(team?: string): Promise<void> {
    delete this.pairings[this.slotKey(team)];
    await this.savePairings();
    this.publish({});
  }

  private async signOut(): Promise<{ ok: true }> {
    // LABIB: the server's own. Not signed out there (offline): not signed out here either, and it says so
    const res = await fetch('/account/sign-out', { method: 'POST', credentials: 'same-origin' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // LABIB: nothing of theirs stays in a browser someone else may use. The window writes its chats' copy as it is left: not any more
    this.left = true;
    this.pairings = {};
    for (const k of await kvKeys().catch(() => [] as string[])) await kvSet(k, undefined).catch(() => undefined);
    try {
      sessionStorage.clear(); // (with SIGN_IN_AT_KEY: signing out right after signing in still goes to the sign-in page)
      for (const k of Object.keys(localStorage)) if (!KEPT_AFTER_SIGN_OUT.includes(k)) localStorage.removeItem(k);
    } catch { /* storage off */ }
    this.toSignIn();
    return { ok: true };
  }

  private publishComputer(team: string | undefined, c: CloudComputer): void {
    if (!team) { this.publish({ computer: c, readAt: Date.now() }); return; }
    this.publish({ teams: (this.view.teams ?? []).map((t) => (t.team.id === team ? { ...t, computer: c } : t)) });
  }

  private cacheKey(kind: 'cache' | 'page', team: string | undefined, id = ''): string { return `${kind}:${this.pairingsOf ?? ''}:${team ?? ''}${id ? `:${id}` : ''}`; }

  private readonly handlers: { [M in MethodName]?: (p: MethodParams<M>) => MethodResult<M> | Promise<MethodResult<M>> } = {
    'settings.get': () => this.settings,
    'settings.update': (p) => this.updateSettings(p as Partial<Settings>),
    'cloudAccount.status': (p) => this.status(p.refresh),
    'cloudAccount.signIn': () => { location.assign(signInUrl()); return { url: `${this.origin}${signInUrl()}`, state: '' }; },
    'cloudAccount.signOut': () => this.signOut(),
    'cloudAccount.checkout': (p) => this.act(() => this.api.checkout(p)),
    'cloudAccount.portal': (p) => ({ url: this.accountUrl(p.team), expiresAt: Date.now() + 60_000 }), // LABIB: the account page, signed in by the same cookie
    'cloudAccount.emailCode': async () => { const r = await this.act(() => this.api.emailCode()); if (r.state === 'verified' || r.state === 'sent') void this.refresh(); return r; }, // LABIB
    'cloudAccount.report': (p) => this.act(() => this.api.report(p)), // LABIB
    'cloudAccount.confirmEmail': async (p) => {
      const { account, ...r } = await this.act(() => this.api.confirmEmail(p.code, p.password));
      // a read under way began before the code: one more after it
      if (account) { this.publish({ account }); void Promise.resolve(this.reading).then(() => this.refresh()); }
      return r;
    },
    'cloudAccount.extras': () => this.act(() => this.api.extras()), // LABIB
    'cloudAccount.jadawelPage': (p) => this.act(() => this.api.jadawelPage(p.url)), // LABIB
    'cloudAccount.buyExtra': (p) => this.act(() => this.api.buyExtra(p.extra)), // LABIB
    'cloudAccount.accountPage': (p) => ({ url: this.accountUrl(p.team, p.page) }), // LABIB: `page`
    'cloudAccount.previewPlanChange': (p) => { const { team, ...b } = p; return this.act(() => this.api.previewPlanChange(b, team)); },
    'cloudAccount.changePlan': (p) => { const { team, ...b } = p; return this.act(() => this.api.changePlan(b, team), true); },
    'cloudAccount.cancelPlanChange': (p) => this.act(() => this.api.cancelPlanChange(p.team), true),
    'cloudAccount.startTeamAgain': (p) => this.act(() => this.api.startTeamAgain(p.team)), // LABIB
    'cloudAccount.pair': (p) => this.pair(p.team),
    'cloudAccount.devices': (p) => this.act(() => this.api.pairedDevices(p.team)),
    'cloudAccount.removeDevice': async (p) => {
      const r = await this.act(() => this.api.removePairedDevice(p.id, p.team));
      if (this.pairings[this.slotKey(p.team)]?.deviceId === p.id) await this.forgetPairing(p.team);
      return r;
    },
    'cloudAccount.connection': (p) => this.connection(p.team),
    // LABIB: a computer that dropped this browser is paired with again (cloudClient `pairAgainOnce`)
    'cloudAccount.forgetLink': async (p) => { await this.forgetPairing(p.team); return { ok: true as const }; },
    'cloudAccount.cacheGet': async (p) => (await kvGet<{ data: string; savedAt: number }>(this.cacheKey('cache', p.team)).catch(() => undefined)) ?? null,
    'cloudAccount.cacheSet': async (p) => { if (this.left) return { ok: true as const }; await kvSet(this.cacheKey('cache', p.team), p.data ? { data: p.data, savedAt: Date.now() } : undefined).catch(() => undefined); return { ok: true as const }; },
    'cloudAccount.pageGet': async () => null,
    'cloudAccount.desktopLink': (p) => this.act(() => this.api.desktopLink(p.team)),
    'cloudAccount.start': async (p) => { const c = await this.act(() => this.api.start(p.team)); this.publishComputer(p.team, c); return c; },
    'cloudAccount.notices': (p) => this.act(() => this.api.notices(p.after, p.team)),
    'cloudAccount.accessLog': (p) => this.act(() => this.api.accessLog(p.team)),
    'cloudAccount.exportStart': (p) => this.act(() => this.api.exportStart(p.team), true),
    'cloudAccount.deleteComputer': async () => { const c = await this.act(() => this.api.deleteComputer(), true); await this.forgetPairing(); return c; },
    'cloudAccount.backups': (p) => this.act(() => this.api.backups(p.team)),
    'cloudAccount.repair': (p) => { const { team, ...b } = p; return this.act(() => this.api.repair(b, team), true); },
    'cloudAccount.team': (p) => this.act(() => this.api.team(p.team)),
    'cloudAccount.invite': (p) => this.act(() => this.api.invite(p.team, p.email, p.role), true),
    'cloudAccount.resendInvite': (p) => this.act(() => this.api.resendInvite(p.team, p.inviteId)),
    'cloudAccount.revokeInvite': (p) => this.act(() => this.api.revokeInvite(p.team, p.inviteId, p.dropSeat ? { dropSeat: true } : {}), true),
    'cloudAccount.setMemberRole': (p) => this.act(() => this.api.setMemberRole(p.team, p.memberId, p.role), true),
    'cloudAccount.removeMember': (p) => this.act(() => this.api.removeMember(p.team, p.memberId, p.dropSeat ? { dropSeat: true } : {}), true),
    'cloudAccount.renameTeam': (p) => this.act(() => this.api.renameTeam(p.team, p.name), true),
    'cloudAccount.setTeamLogins': (p) => this.act(() => this.api.setTeamLogins(p.team, p.logins), true),
    'cloudAccount.leaveTeam': async (p) => { const r = await this.act(() => this.api.leaveTeam(p.team), true); await this.forgetPairing(p.team); return r; },
    'cloudAccount.acceptInvite': (p) => this.act(() => this.api.acceptInvite({ inviteId: p.inviteId }), true),
    'cloudAccount.declineInvite': (p) => this.act(() => this.api.declineInvite(p.inviteId), true),
  };

  /* ---------- keeping the view fresh, only while the tab is in use ---------- */

  private readonly onVisibility = (): void => {
    if (document.visibilityState === 'visible') { this.startTimers(); void this.refresh(); } else this.stopTimers();
  };

  private follow(): void {
    document.addEventListener('visibilitychange', this.onVisibility);
    if (document.visibilityState === 'visible') this.startTimers();
  }

  private unfollow(): void {
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.stopTimers();
  }

  private startTimers(): void {
    this.timer ??= setInterval(() => void this.refresh(), READ_EVERY_MS);
  }

  private stopTimers(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  /* ---------- plumbing ---------- */

  private setState(s: ConnectionState, err?: string): void {
    this.state = s;
    for (const h of this.states) { try { h(s, err); } catch (e) { console.warn('[web] state handler', e); } }
  }

  private deliver(event: EventName, payload: unknown): void {
    const seq = ++this.seq;
    for (const h of this.any) { try { h(event, payload, seq); } catch (e) { console.warn('[web] handler', event, e); } }
  }
}

export function createWebCore(): GatewayLike { return new WebCore(); }
