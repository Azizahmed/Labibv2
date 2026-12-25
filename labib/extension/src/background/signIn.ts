/**
 * The three ways in, all ending in a session of the account's own server:
 *  1. `apps`: the request goes to the person's Labib apps (@labib/bridge `RequesterApi`); one that approves on a computer
 *     sends a pairing with it, sealed for this extension.
 *  2. `web`: run.labib.bot in the browser's own sign-in window, and its grant code redeemed with PKCE.
 *  3. `code`: six digits by email.
 * Verifiers and keys stay in this object's memory; the view it gives the panel has none of them.
 */
import { CloudApi, parseSignedInLink, startPkce } from '@appubot/client';
import { EXTENSION } from '@labib/brand';
import {
  BridgeApiError, RequesterApi, callApi, confirmationCode, newSealKeys, newVerifier, openPairing, type RequestDevice, type SealKeys, type SealedPairing,
} from '@labib/bridge';
import { z } from 'zod';
import { digitsOf } from '../shared/code';
import { CodedError, failureOf } from '../shared/failure';
import type { Account, Lang, SignInView } from '../shared/types';

/** how long the server makes a person wait between two requests or two codes */
export const RESEND_MS = 30_000;
const POLL_WAIT_S = 20;

const SessionSchema = z.object({ account: z.object({ email: z.string().nullable(), phone: z.string().nullish(), name: z.string().nullish() }) });
const VerifiedSchema = z.object({ token: z.string().min(10), session: SessionSchema });
const SentSchema = z.object({ sent: z.literal(true), ttlSeconds: z.number() });

export interface SignedIn { token: string; account: Account; pairing: SealedPairing | null }
export interface SignInDeps {
  api: string;
  fetch?: typeof fetch;
  device(): Promise<RequestDevice>;
  /** the panel's language, for the words of the code's email and the page of run.labib.bot */
  lang?(): Lang;
  onView(v: SignInView): void;
  onSignedIn(s: SignedIn): Promise<void>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface PendingRequest { id: string; verifier: string; challenge: string; keys: SealKeys; stop: AbortController; expiresAt: number }

/** One request to the person's apps, from its making to its answer: for the sign-in, and for a computer afterwards. */
export class AppRequest {
  private api: RequesterApi;
  constructor(private o: { api: string; fetch?: typeof fetch; token?: () => string | null; device(): Promise<RequestDevice>; now: () => number; sleep: (ms: number) => Promise<void> }) {
    this.api = new RequesterApi({ baseUrl: o.api, ...(o.fetch ? { fetch: o.fetch } : {}), ...(o.token ? { token: o.token } : {}) });
  }

  async make(identifier?: string): Promise<PendingRequest & { code: string }> {
    const { verifier, challenge } = newVerifier();
    const keys = newSealKeys();
    const b = { challenge, publicKey: keys.public, device: await this.o.device() };
    const made = identifier === undefined ? await this.api.connect(b) : await this.api.create({ identifier, ...b });
    // the server's clock and this one may differ: its length counts, from now
    const expiresAt = this.o.now() + made.ttlSeconds * 1000;
    return { id: made.id, verifier, challenge, keys, stop: new AbortController(), expiresAt, code: confirmationCode({ challenge, publicKey: keys.public }) };
  }

  /** The request's end: what was approved, or null when nobody did in time. */
  async wait(r: PendingRequest): Promise<{ token?: string; session?: unknown; pairing: SealedPairing | null } | null> {
    let bad = 0;
    while (this.o.now() < r.expiresAt) {
      r.stop.signal.throwIfAborted();
      try {
        const p = await this.api.poll(r.id, Math.max(0, Math.min(POLL_WAIT_S, Math.floor((r.expiresAt - this.o.now()) / 1000))), r.stop.signal);
        bad = 0;
        if (p.status === 'ended' || p.status === 'refused') return null;
        if (p.status === 'approved') {
          const got = await this.api.redeem(r.id, r.verifier);
          return { ...(got.token ? { token: got.token } : {}), session: got.session, pairing: got.sealed ? openPairing(r.keys, r.challenge, got.sealed) : null };
        }
      } catch (e) {
        r.stop.signal.throwIfAborted();
        // the network came and went: the request still waits at the server
        if (!(e instanceof BridgeApiError) || (e.status !== 0 && e.status < 500 && e.status !== 429)) throw e;
        await this.o.sleep(Math.min(10_000, 1000 * 2 ** bad++));
      }
    }
    return null;
  }

  async cancel(r: PendingRequest): Promise<void> {
    r.stop.abort();
    await this.api.cancel(r.id, r.verifier).catch(() => undefined);
  }
}

const later = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });

export class SignIn {
  view: SignInView = { step: 'start' };
  private pending: PendingRequest | null = null;
  /** which try is on: an answer of an earlier one changes nothing */
  private turn = 0;
  private request: AppRequest;
  private now: () => number;

  constructor(private o: SignInDeps) {
    this.now = o.now ?? Date.now;
    this.request = new AppRequest({ api: o.api, ...(o.fetch ? { fetch: o.fetch } : {}), device: o.device, now: this.now, sleep: o.sleep ?? later });
  }

  private show(v: SignInView): void { this.view = v; this.o.onView(v); }
  private async drop(): Promise<number> {
    const p = this.pending;
    this.pending = null;
    if (p) void this.request.cancel(p);
    return ++this.turn;
  }

  async cancel(): Promise<void> { await this.drop(); this.show({ step: 'start' }); }

  /* ---------- the person's own apps ---------- */

  async withApps(identifier: string): Promise<void> {
    const who = identifier.trim();
    const again = this.view.step === 'waiting' && this.view.identifier === who ? this.view : null;
    const turn = await this.drop();
    this.show(again ? { ...again, busy: true, error: undefined } : { step: 'start', busy: 'apps' });
    try {
      const r = await this.request.make(who);
      if (turn !== this.turn) { void this.request.cancel(r); return; }
      this.pending = r;
      this.show({ step: 'waiting', identifier: who, code: r.code, expiresAt: r.expiresAt, resendAt: this.now() + RESEND_MS });
      void this.waitFor(r, turn);
    } catch (e) {
      if (turn !== this.turn) return;
      const error = failureOf(e);
      // the request before this one was called off, so what is left to do is to send again
      this.show(again ? { ...again, busy: false, ended: 'expired', resendAt: this.now() + (error.retryAfter ?? 0) * 1000, error } : { step: 'start', error });
    }
  }

  async resend(): Promise<void> {
    if (this.view.step === 'waiting') { if (this.now() >= this.view.resendAt || this.view.ended) await this.withApps(this.view.identifier); }
    else if (this.view.step === 'code' && this.now() >= this.view.resendAt) await this.sendCode(this.view.identifier);
  }

  private async waitFor(r: PendingRequest, turn: number): Promise<void> {
    try {
      const got = await this.request.wait(r);
      if (turn !== this.turn) return;
      this.pending = null;
      if (!got) { if (this.view.step === 'waiting') this.show({ ...this.view, ended: 'expired' }); return; }
      const session = SessionSchema.parse(got.session);
      if (!got.token) throw new CodedError('bad_answer');
      await this.done({ token: got.token, account: session.account, pairing: got.pairing });
    } catch (e) {
      if (turn !== this.turn || r.stop.signal.aborted) return;
      this.pending = null;
      if (this.view.step === 'waiting') this.show({ ...this.view, ended: 'expired', error: failureOf(e) });
    }
  }

  private async done(s: SignedIn): Promise<void> {
    ++this.turn;
    await this.o.onSignedIn(s);
    this.show({ step: 'start' });
  }

  /* ---------- run.labib.bot ---------- */

  async withWeb(): Promise<void> {
    const turn = await this.drop();
    this.show({ step: 'start', busy: 'web' });
    try {
      const redirect = chrome.identity.getRedirectURL('signed-in');
      const pkce = await startPkce(this.o.api, redirect);
      let back: string | undefined;
      try {
        // the page and its code's email in the panel's language
        back = await chrome.identity.launchWebAuthFlow({ url: `${pkce.url}${this.o.lang ? `&lang=${this.o.lang()}` : ''}`, interactive: true });
      } catch (e) {
        // the window closed by the person, or a page that never loaded: the browser gives words, not a code
        const words = e instanceof Error ? e.message : '';
        throw new CodedError(/not approve|closed|cancel/i.test(words) ? 'web_closed' : redirect === EXTENSION.redirect ? 'web_failed' : 'web_unknown_id', words);
      }
      if (turn !== this.turn) return;
      const link = back?.startsWith(redirect) ? parseSignedInLink(back) : null;
      if (!link || link.state !== pkce.state) throw new CodedError('web_failed');
      const device = await this.o.device();
      const api = new CloudApi({ baseUrl: this.o.api, ...(this.o.fetch ? { fetch: this.o.fetch } : {}) });
      const r = await api.redeemGrant(link.code, pkce.verifier, { name: device.name, platform: 'web' });
      if (turn !== this.turn) return;
      await this.done({ token: r.token, account: SessionSchema.parse(r.session).account, pairing: null });
    } catch (e) {
      if (turn !== this.turn) return;
      const error = failureOf(e);
      this.show(error.code === 'web_closed' ? { step: 'start' } : { step: 'start', error });
    }
  }

  /* ---------- a code by email ---------- */

  async sendCode(identifier: string): Promise<void> {
    const who = identifier.trim();
    const again = this.view.step === 'code' && this.view.identifier === who ? this.view : null;
    const turn = await this.drop();
    this.show(again ? { ...again, busy: 'resend', error: undefined } : { step: 'start', busy: 'code' });
    try {
      const r = await callApi({ baseUrl: this.o.api, ...(this.o.fetch ? { fetch: this.o.fetch } : {}) }, 'POST', '/v1/auth/otp/request', SentSchema, { identifier: who, ...(this.o.lang ? { locale: this.o.lang() } : {}) });
      if (turn !== this.turn) return;
      this.show({ step: 'code', identifier: who, expiresAt: this.now() + r.ttlSeconds * 1000, resendAt: this.now() + RESEND_MS });
    } catch (e) {
      if (turn !== this.turn) return;
      const error = codeFailure(e);
      this.show(again ? { ...again, busy: undefined, ...(error.retryAfter ? { resendAt: this.now() + error.retryAfter * 1000 } : {}), error } : { step: 'start', error });
    }
  }

  async verify(code: string): Promise<void> {
    if (this.view.step !== 'code' || this.view.busy) return;
    const v = this.view;
    const digits = digitsOf(code);
    if (digits.length !== 6) { this.show({ ...v, error: { code: 'code_shape' } }); return; }
    const turn = ++this.turn;
    this.show({ ...v, busy: 'verify', error: undefined });
    try {
      const device = await this.o.device();
      const r = await callApi({ baseUrl: this.o.api, ...(this.o.fetch ? { fetch: this.o.fetch } : {}) }, 'POST', '/v1/auth/otp/verify', VerifiedSchema, { identifier: v.identifier, code: digits, device: { name: device.name, platform: 'web' } });
      if (turn !== this.turn) return;
      await this.done({ token: r.token, account: r.session.account, pairing: null });
    } catch (e) {
      if (turn !== this.turn) return;
      this.show({ ...v, busy: undefined, error: codeFailure(e) });
    }
  }
}

/** The server words a wrong and an expired code itself; a server without email codes has no such route. */
function codeFailure(e: unknown) {
  const f = failureOf(e);
  if (e instanceof BridgeApiError && e.status === 404) return { code: 'no_codes' };
  if (f.message && /expired/i.test(f.message)) return { ...f, code: 'code_expired' };
  if (f.message && /isn.t right/i.test(f.message)) return { ...f, code: 'code_wrong' };
  return f;
}
