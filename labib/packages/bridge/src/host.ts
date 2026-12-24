/**
 * Labib in Chrome on the person's computer (AppuBot's core makes one: apps/desktop/src/main/core/app.ts, `s.bridge`):
 *
 * - the sign-in requests waiting for this account's answer (`signin.*`): asked for in one held request to the backend at
 *   a time, told to the window and, as a push, to the person's phone. The phone has no account session: it answers
 *   through this computer. Approving here pairs the browser too, sealed for its key alone (./seal.ts);
 * - the tabs a person shares from that browser (`tabs.*`, ./tabs.ts).
 *
 * The core is seen as structural types, so this package doesn't import it.
 */
import { AnswererApi, BridgeApiError } from './api';
import { confirmationCode, spacedCode, type PendingRequest } from './requests';
import { seal, type SealedPairing } from './seal';
import { SharedTabs } from './tabs';
import type { SignInRequest, TabRequest } from './wire';

export interface BridgeAccess { baseUrl: string; token: string; /** a cloud computer, with its own token */ computer: boolean; fetch?: typeof fetch }

export interface BridgeCore {
  deps: { systemLanguage?: () => string | undefined; hostName: string };
  log: { info(msg: string, ...a: unknown[]): void; warn(msg: string, ...a: unknown[]): void };
  bus: {
    emit(event: 'signin.changed', payload: { items: SignInRequest[] }): void;
    emit(event: 'tabs.request', payload: TabRequest): void;
    emit(event: 'tabs.cancel', payload: { deviceId: string; id: string }): void;
    on(fn: (e: { event: string; payload: unknown }) => void): () => void;
  };
  s: {
    cloudAccount: { bridgeAccess(): BridgeAccess | null };
    devices: { startPairing(ttlSec: number): Promise<{ code: string; expiresAt: number; hosts: { host: string; port: number }[]; connectKey?: string | undefined; connectId?: string | undefined; hostName: string }>; cancelPairing(): unknown };
    /** where the person's one Labib works; away: this computer's agents are asleep and pairing with it is no use */
    home?: { away: boolean } | undefined;
    notifications?: { notify(o: { title: string; body: string }): void } | undefined;
    push?: { notice(n: { nid: string; kind: 'needs-you'; botName: string; title: string; text: string }): void } | undefined;
  };
}

export interface BridgeHostOptions { waitS?: number; idleMs?: number; retryMs?: number; newId?: () => string; tabs?: { timeoutMs?: number; graceMs?: number } }

const PAIR_TTL_S = 300;
const WORDS = {
  en: { title: 'Sign in to Labib?', body: (d: string, c: string) => `${d} wants to sign in. Code ${c}` },
  ar: { title: 'هل تسجّل الدخول إلى لبيب؟', body: (d: string, c: string) => `${d} يريد الدخول إلى حسابك. الرمز ${c}` },
};

export class BridgeAnswerError extends Error { constructor(public code: 'not_found' | 'unavailable' | 'unsupported', message: string) { super(message); } }

export class SignInHost {
  private items: PendingRequest[] = [];
  private rev: string | undefined;
  private told = new Set<string>();
  private stopAt: AbortController | null = null;
  private expiry: ReturnType<typeof setTimeout> | undefined;
  private wake: (() => void) | null = null;
  constructor(private core: BridgeCore, private o: BridgeHostOptions = {}) {}

  start(): void {
    if (this.stopAt) return;
    this.stopAt = new AbortController();
    void this.loop(this.stopAt.signal);
  }
  stop(): void {
    this.stopAt?.abort();
    this.stopAt = null;
    clearTimeout(this.expiry);
    this.wake?.();
  }

  private api(a: BridgeAccess): AnswererApi { return new AnswererApi({ baseUrl: a.baseUrl, token: () => a.token, computer: a.computer, ...(a.fetch ? { fetch: a.fetch } : {}) }); }

  private rest(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      if (signal.aborted) { resolve(); return; }
      const done = () => { clearTimeout(t); this.wake = null; resolve(); };
      const t = setTimeout(done, ms);
      (t as { unref?: () => void }).unref?.();
      this.wake = done;
    });
  }

  private async loop(signal: AbortSignal): Promise<void> {
    let failures = 0;
    let who = '';
    while (!signal.aborted) {
      const a = this.core.s.cloudAccount.bridgeAccess();
      if (!a) {
        who = '';
        if (this.items.length) this.take([], undefined);
        this.rev = undefined;
        await this.rest(this.o.idleMs ?? 5_000, signal);
        continue;
      }
      // another account is signed in now: its list starts afresh
      if (a.token !== who) { who = a.token; this.rev = undefined; this.items = []; }
      try {
        const r = await this.api(a).list(this.rev, this.o.waitS ?? 25, signal);
        if (signal.aborted) return;
        failures = 0;
        if (this.core.s.cloudAccount.bridgeAccess()?.token !== who) continue;
        if (r.rev !== this.rev) this.take(r.items, r.rev);
      } catch (e) {
        if (signal.aborted) return;
        failures += 1;
        // a backend from before this, or a session it no longer takes: asked again rarely
        const slow = e instanceof BridgeApiError && (e.status === 404 || e.status === 401 || e.status === 403);
        const base = this.o.retryMs ?? 5_000;
        await this.rest(slow ? base * 60 : Math.min(base * 2 ** Math.min(failures - 1, 6), base * 60), signal);
      }
    }
  }

  private take(items: PendingRequest[], rev: string | undefined): void {
    this.rev = rev;
    // a cloud computer pairs through the account itself, so it has nothing to answer to a browser asking for a computer
    this.items = this.core.s.cloudAccount.bridgeAccess()?.computer ? items.filter((r) => r.kind === 'sign-in') : items;
    this.tell();
    for (const r of this.list()) {
      if (this.told.has(r.id)) continue;
      this.told.add(r.id);
      const w = WORDS[(this.core.deps.systemLanguage?.() ?? 'en').toLowerCase().startsWith('ar') ? 'ar' : 'en'];
      const body = w.body(r.device.name, spacedCode(r.code));
      try {
        this.core.s.notifications?.notify({ title: w.title, body });
        this.core.s.push?.notice({ nid: `signin-${r.id}`, kind: 'needs-you', botName: 'Labib', title: w.title, text: body });
      } catch (e) { this.core.log.warn('sign-in request: the notice failed', String(e)); }
    }
    if (this.told.size > 200) this.told = new Set([...this.told].slice(-50));
  }

  private tell(): void {
    const items = this.list();
    this.core.bus.emit('signin.changed', { items });
    clearTimeout(this.expiry);
    if (!items.length) return;
    this.expiry = setTimeout(() => this.tell(), Math.max(250, Math.min(...items.map((r) => r.expiresAt)) - Date.now() + 100));
    (this.expiry as { unref?: () => void }).unref?.();
  }

  list(): SignInRequest[] {
    const now = Date.now();
    return this.items.filter((r) => r.expiresAt > now).map((r) => ({
      id: r.id, kind: r.kind, code: confirmationCode(r), device: r.device, createdAt: r.createdAt, expiresAt: r.expiresAt,
    }));
  }

  /** The person's answer. Yes on a computer hands the browser a pairing with it, when it can. */
  async answer(id: string, approve: boolean): Promise<void> {
    const r = this.items.find((x) => x.id === id && x.expiresAt > Date.now());
    const a = this.core.s.cloudAccount.bridgeAccess();
    if (!r || !a) throw new BridgeAnswerError('not_found', 'This request has ended. Send it again from the browser.');
    let sealed: string | undefined;
    if (approve && !a.computer) {
      try { sealed = await this.pairing(r); } catch (e) {
        // signing in still works without it: the browser asks for a computer afterwards
        if (r.kind === 'connect') throw new BridgeAnswerError('unavailable', e instanceof Error ? e.message : 'This computer can’t pair now.');
        this.core.log.warn('sign-in request: no pairing with it', e instanceof Error ? e.message : String(e));
      }
    }
    try {
      await this.api(a).answer({ id, approve, ...(sealed ? { sealed } : {}) });
    } catch (e) {
      if (sealed) this.core.s.devices.cancelPairing();
      if (e instanceof BridgeApiError && (e.status === 404 || e.status === 409 || e.status === 410)) { this.forget(id); throw new BridgeAnswerError('not_found', 'This request has ended, or was answered already.'); }
      throw new BridgeAnswerError('unavailable', 'Labib’s server can’t be reached. Try again.');
    }
    this.forget(id);
  }

  private forget(id: string): void { this.items = this.items.filter((x) => x.id !== id); this.tell(); }

  private async pairing(r: PendingRequest): Promise<string> {
    if (this.core.s.home?.away) throw new Error('Your Labib works in the cloud now, so the browser connects to it there.');
    const p = await this.core.s.devices.startPairing(PAIR_TTL_S);
    if (!p.connectKey) throw new Error('This computer has no key to pair with.');
    const hosts = [...new Set(['127.0.0.1', ...p.hosts.map((h) => h.host)])].slice(0, 20);
    const v: SealedPairing = { v: 1, code: p.code, expiresAt: p.expiresAt, hostName: p.hostName.slice(0, 200), port: p.hosts[0]!.port, hosts, connectKey: p.connectKey, ...(p.connectId ? { connectId: p.connectId } : {}) };
    return seal(r.publicKey, r.challenge, v);
  }
}

export interface LabibBridge {
  signin: SignInHost;
  tabs: SharedTabs;
  /** whether a connection hears one of these events (undefined: not one of them) */
  hears(c: { role: string; deviceId: string; member?: string | undefined; platform?: string | undefined }, event: string, payload: unknown): boolean | undefined;
  /** `signin`: whether the backend is asked for sign-in requests (a quiet core, a test's, asks nobody) */
  start(o?: { signin?: boolean }): void;
  stop(): void;
}

/** the person's own window and phone answer for the account: never a team member, a limited device, an agent or another browser */
export const answersForAccount = (c: { role: string; member?: string | undefined; platform?: string | undefined }): boolean => (c.role === 'owner' || c.role === 'full') && !c.member && c.platform !== 'web';

export function createLabibBridge(core: BridgeCore, o: BridgeHostOptions = {}): LabibBridge {
  const signin = new SignInHost(core, o);
  let n = 0;
  const tabs = new SharedTabs({
    request: (r) => core.bus.emit('tabs.request', r), cancel: (c) => core.bus.emit('tabs.cancel', c),
    newId: o.newId ?? (() => `tab_${Date.now().toString(36)}_${(++n).toString(36)}_${Math.random().toString(36).slice(2, 8)}`), ...o.tabs,
  });
  let off: (() => void) | null = null;
  return {
    signin, tabs,
    hears(c, event, payload) {
      if (event === 'signin.changed') return answersForAccount(c);
      if (event !== 'tabs.request' && event !== 'tabs.cancel') return undefined;
      const p = payload as { deviceId?: string; id?: string };
      return p.deviceId === c.deviceId && (event === 'tabs.cancel' || tabs.isWaiting(String(p.id)));
    },
    start(x = {}) {
      if (x.signin !== false) signin.start();
      off ??= core.bus.on((e) => {
        if (e.event === 'device.updated') { const d = e.payload as { id: string; online?: boolean }; if (d.online === false) tabs.away(d.id); else if (d.online) tabs.back(d.id); }
        if (e.event === 'device.deleted') tabs.gone((e.payload as { id: string }).id);
      });
    },
    stop() { signin.stop(); tabs.stop(); off?.(); off = null; },
  };
}
