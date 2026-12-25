/**
 * Sending a phone notification through Firebase Cloud Messaging (the HTTP v1 API), with Node's own crypto and `fetch`:
 *
 *  - the service account comes from one environment variable (`readServiceAccount`; it is never printed, and what is
 *    wrong with it is said without any of its text);
 *  - it signs a short claim (RS256) that Google trades for an access token (`oauth2.googleapis.com/token`), kept for
 *    about an hour and renewed a few minutes before it runs out, one call at a time;
 *  - each message is one `POST /v1/projects/<id>/messages:send`, and its answer becomes the word the computer knows
 *    (`PushStatus`, @appubot/protocol push.ts).
 *
 * No message is tried again here: the computer has its own queue (4 tries in 2 minutes) and is told how long to wait.
 * While Firebase is down or says "too many", nothing is sent to it at all until the wait is over (10 s doubling to 5
 * minutes, or what `Retry-After` says), so a thousand computers trying again don't become a thousand calls. When Google
 * refuses the key itself (deleted, no role, the API off), pushes count as off and Google is asked again every 10 minutes.
 *
 * The log gets Google's error codes only: never a token, a title, a text or anything of the key.
 *
 * https://firebase.google.com/docs/reference/fcm/rest/v1/projects.messages, .../docs/cloud-messaging/error-codes,
 * .../docs/cloud-messaging/scale-fcm (retries), https://developers.google.com/identity/protocols/oauth2/service-account
 */
import { createPrivateKey, sign, type KeyObject } from 'node:crypto';
import type { PushMessage } from '@appubot/protocol';

export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const FCM_URL = 'https://fcm.googleapis.com';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
/** the phone app's package (labib/mobile/app.config.js): a token of any other app is refused by Google */
export const ANDROID_PACKAGE = 'sa.labib.app';
/** the channel the phone app makes (labib/mobile/src/platform/push.ts) */
export const ANDROID_CHANNEL = 'default';

/** a phone that was off for longer than this doesn't hear of it any more */
const TTL = '86400s';
/** a new access token is asked for this long before the old one runs out */
const RENEW_EARLY_MS = 5 * 60_000;
const TOKEN_TIMEOUT_MS = 4000;
/** Google asks for at least 10 s; the computer waits 15 s for the relay's whole answer, so both calls end before that */
const SEND_TIMEOUT_MS = 10_000;
const TOTAL_TIMEOUT_MS = 13_500;
/** Google's own floors: 10 s before a failed request is tried again, 60 s after "too many" */
const MIN_RETRY_MS = 10_000;
const QUOTA_RETRY_MS = 60_000;
const MAX_PAUSE_MS = 5 * 60_000;
/** what `Retry-After` may ask for at most */
const MAX_ASKED_MS = 15 * 60_000;
/** failures in a row before everything waits (one bad answer alone holds up only its own message) */
const FAILS_TO_PAUSE = 3;
/** after Google refused the key, it is asked again this much later */
const REFUSED_MS = 10 * 60_000;
/** the same line isn't logged again within this */
const LOG_EVERY_MS = 60_000;

/* -------------------------------------------------------------- the key */

export interface ServiceAccount {
  projectId: string;
  clientEmail: string;
  keyId: string | null;
  key: KeyObject;
}

/**
 * The service account's JSON file, as it is or in base64 (it holds line breaks, which settings pages break). What is
 * wrong is said in words of our own: a parser's message can quote the text it choked on.
 */
export function readServiceAccount(raw: string): { account: ServiceAccount } | { problem: string } {
  let text = raw.trim();
  if (!text.startsWith('{')) {
    const packed = text.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(packed)) return { problem: 'it is neither the JSON file nor its base64' };
    text = Buffer.from(packed, 'base64').toString('utf8').trim();
  }
  let j: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { problem: 'it is not a JSON object' };
    j = parsed as Record<string, unknown>;
  } catch {
    return { problem: 'it does not decode to JSON (was it cut?)' };
  }
  if (j.type !== 'service_account') {
    return { problem: j.project_info ? 'it is google-services.json (the phone app\'s file), not a service account key' : 'it is not a service account key ("type" must be "service_account")' };
  }
  const { project_id: projectId, client_email: clientEmail, private_key_id: keyId, private_key: pem } = j;
  if (typeof projectId !== 'string' || !/^[a-z0-9][a-z0-9.:-]{3,62}$/.test(projectId)) return { problem: 'its project_id is missing or malformed' };
  if (typeof clientEmail !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(clientEmail)) return { problem: 'its client_email is missing or malformed' };
  if (typeof pem !== 'string' || !pem) return { problem: 'its private_key is missing' };
  let key: KeyObject;
  try { key = createPrivateKey(pem); } catch { return { problem: 'its private_key can\'t be read' }; }
  if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) return { problem: 'its private_key is not an RSA key of 2048 bits or more' };
  return { account: { projectId, clientEmail, keyId: typeof keyId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(keyId) ? keyId : null, key } };
}

/** The signed claim Google trades for an access token (RFC 7523, RS256). */
export function signedClaim(a: ServiceAccount, nowMs: number): string {
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const iat = Math.floor(nowMs / 1000);
  const text = `${b64({ alg: 'RS256', typ: 'JWT', ...(a.keyId ? { kid: a.keyId } : {}) })}.${b64({ iss: a.clientEmail, scope: SCOPE, aud: GOOGLE_TOKEN_URL, iat, exp: iat + 3600 })}`;
  return `${text}.${sign('RSA-SHA256', Buffer.from(text), a.key).toString('base64url')}`;
}

/* ----------------------------------------------------------- the message */

/** What Firebase is given for one Android phone. Every value under `data` must be text. */
export function androidMessage(m: PushMessage): Record<string, unknown> {
  return {
    token: m.token,
    notification: { ...(m.title ? { title: m.title } : {}), body: m.body },
    // the tag again, where the app itself shows it (it is open): expo-notifications reads it here
    data: { ...m.data, ...(m.collapse ? { tag: m.collapse } : {}) },
    android: {
      // a sleeping phone is woken for it: the person asked to be told, and each one shows a notification
      priority: 'HIGH',
      ttl: TTL,
      restricted_package_name: ANDROID_PACKAGE,
      // the tag: a newer word on a chat takes the older one's place on the phone (Firebase ignores collapse_key for these)
      notification: { channel_id: ANDROID_CHANNEL, ...(m.collapse ? { tag: m.collapse } : {}) },
    },
  };
}

/* ------------------------------------------------------------ the sender */

/** `off`: Google refuses the relay's key, so no message can go */
export type SendResult =
  | { status: 'sent' | 'drop' | 'limited' | 'failed' }
  | { status: 'retry'; retryAfter: number }
  | { status: 'off'; retryAfter: number };

export interface FcmSenderOptions {
  account: ServiceAccount;
  /** messages on their way to Google at once; more are told to come back */
  inFlight: number;
  fetch?: typeof fetch;
  now?: () => number;
  random?: () => number;
  log?: (line: string) => void;
}

/** Google won't take the key (as opposed to being down) */
class Refused extends Error {}
/** Google can't be reached or is failing; `afterMs` when it said for how long */
class Busy extends Error { constructor(readonly code: string, readonly afterMs: number | null = null) { super(code); } }

interface GoogleError { code: string; message: string; fcm: string | null; fields: string[] }

export class FcmSender {
  private token: { value: string; renewAt: number; expiresAt: number } | null = null;
  private asking: Promise<string> | null = null;
  private inFlight = 0;
  private fails = 0;
  /** nothing goes to Google before this (it is down, or said "too many") */
  private pausedUntil = 0;
  private refused = false;
  private refusedUntil = 0;
  private logged = new Map<string, number>();
  /** calls made to Google since start (tests, stats) */
  readonly calls = { token: 0, send: 0 };
  private fetchFn: typeof fetch;
  private now: () => number;
  private random: () => number;

  constructor(private o: FcmSenderOptions) {
    this.fetchFn = o.fetch ?? fetch;
    this.now = o.now ?? Date.now;
    this.random = o.random ?? Math.random;
  }

  /** Whether Google took the key the last time it was used (true until it has been). */
  get ready(): boolean { return !this.refused; }

  /** Seconds until Google is asked again after it refused the key; 0 when a message may go. */
  get offFor(): number { return this.refused ? Math.max(0, Math.ceil((this.refusedUntil - this.now()) / 1000)) : 0; }

  /** Ask Google whether the key may send, without sending anything (`validate_only`): what /health says is then true from the start. */
  async check(): Promise<'ok' | 'refused' | 'busy'> {
    const r = await this.post({ validate_only: true, message: { topic: 'labib-check', data: { check: '1' } } });
    return r.status === 'off' ? 'refused' : r.status === 'retry' ? 'busy' : 'ok';
  }

  /** One message to one phone. Never rejects. */
  send(m: PushMessage): Promise<SendResult> { return this.post({ message: androidMessage(m) }); }

  private async post(body: unknown): Promise<SendResult> {
    if (this.offFor > 0) return { status: 'off', retryAfter: this.offFor };
    const waiting = this.pausedUntil - this.now();
    if (waiting > 0) return this.later(waiting);
    if (this.inFlight >= this.o.inFlight) return this.later(MIN_RETRY_MS);
    this.inFlight += 1;
    const deadline = this.now() + TOTAL_TIMEOUT_MS;
    try {
      let token = await this.accessToken();
      let r = await this.call(token, body, deadline);
      if (r === 'token') {
        // an access token Google no longer takes: a new one, once
        if (this.token?.value === token) this.token = null;
        token = await this.accessToken();
        r = await this.call(token, body, deadline);
        if (r === 'token') throw new Refused('UNAUTHENTICATED');
      }
      this.refused = false;
      this.fails = 0;
      return r;
    } catch (e) {
      if (e instanceof Refused) {
        this.refused = true;
        this.refusedUntil = this.now() + REFUSED_MS;
        this.say(`push: Google refuses the relay's Firebase key (${e.message}): notifications are off, asking again in ${REFUSED_MS / 60_000} min`);
        return { status: 'off', retryAfter: this.offFor };
      }
      return this.failed(e instanceof Busy ? e : new Busy('ERROR'));
    } finally {
      this.inFlight -= 1;
    }
  }

  /** Try again in at least `ms`, each computer at its own moment. */
  private later(ms: number): SendResult {
    return { status: 'retry', retryAfter: Math.ceil(Math.max(MIN_RETRY_MS, ms) / 1000) + Math.floor(this.random() * 10) };
  }

  /** Google is down or busy: after a few in a row (or when it says how long) everything waits, longer each time. */
  private failed(e: Busy): SendResult {
    const now = this.now();
    // one that was already on its way when the wait began doesn't make it longer
    if (now >= this.pausedUntil) {
      this.fails += 1;
      const ms = e.afterMs ?? (this.fails >= FAILS_TO_PAUSE ? Math.min(MAX_PAUSE_MS, MIN_RETRY_MS * 2 ** Math.min(10, this.fails - FAILS_TO_PAUSE)) : 0);
      if (ms > 0) this.pausedUntil = now + ms;
      this.say(`push: Firebase can't take a message now (${e.code})${ms > 0 ? `: waiting ${Math.ceil(ms / 1000)} s` : ''}`);
    }
    return this.later(this.pausedUntil - now);
  }

  /** One send. `token`: Google no longer takes the access token. */
  private async call(token: string, body: unknown, deadline: number): Promise<SendResult | 'token'> {
    this.calls.send += 1;
    const { res, json } = await this.google(`${FCM_URL}/v1/projects/${encodeURIComponent(this.o.account.projectId)}/messages:send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    }, Math.min(SEND_TIMEOUT_MS, Math.max(1, deadline - this.now())));
    if (res.ok) return { status: 'sent' };
    const e = readError(json, res.status);
    const what = e.fcm ?? e.code;
    if (res.status === 404 && e.fcm === 'UNREGISTERED') return { status: 'drop' };
    if (res.status === 403 && e.fcm === 'SENDER_ID_MISMATCH') {
      // another Firebase project's token: if it is every phone, the app was built with another project's google-services.json
      this.say('push: a phone\'s token belongs to another Firebase project (SENDER_ID_MISMATCH)');
      return { status: 'drop' };
    }
    if (res.status === 400) {
      // Google answers a malformed token like any other bad argument, but names it
      if (e.fields.includes('message.token') || /registration token/i.test(e.message)) return { status: 'drop' };
      this.say(`push: Firebase refused a message (400 ${what})`);
      return { status: 'failed' };
    }
    if (res.status === 429) {
      if (/device quota/i.test(e.message)) return { status: 'limited' };
      throw new Busy(`429 ${what}`, Math.max(QUOTA_RETRY_MS, retryAfterMs(res, this.now()) ?? 0));
    }
    if (res.status >= 500 || res.status === 408) throw new Busy(`${res.status} ${what}`, retryAfterMs(res, this.now()));
    if (e.fcm === 'THIRD_PARTY_AUTH_ERROR' || e.fcm === 'THIRD_PARTY_PERMISSION_DENIED') { this.say(`push: Firebase refused a message (${res.status} ${what})`); return { status: 'failed' }; }
    if (res.status === 401) return 'token';
    // no role on the project, the API switched off, no such project
    if (res.status === 403 || res.status === 404) throw new Refused(`${res.status} ${what}`);
    this.say(`push: Firebase refused a message (${res.status} ${what})`);
    return { status: 'failed' };
  }

  /* the access token: kept, renewed early, one call at a time */

  private accessToken(): Promise<string> {
    const t = this.token;
    if (t && this.now() < t.renewAt) return Promise.resolve(t.value);
    this.asking ??= this.askToken().catch((e: unknown) => {
      // the old one still works for a few minutes: use it, and ask again in one
      if (e instanceof Busy && t && this.token === t && this.now() < t.expiresAt - 30_000) { t.renewAt = this.now() + 60_000; return t.value; }
      throw e;
    }).finally(() => { this.asking = null; });
    return this.asking;
  }

  private async askToken(): Promise<string> {
    this.calls.token += 1;
    const now = this.now();
    const { res, json } = await this.google(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signedClaim(this.o.account, now) }).toString(),
    }, TOKEN_TIMEOUT_MS);
    const j = (json ?? {}) as { access_token?: unknown; expires_in?: unknown; error?: unknown };
    if (res.status === 429 || res.status >= 500 || res.status === 408) throw new Busy(`token ${res.status}`, retryAfterMs(res, this.now()));
    if (!res.ok) throw new Refused(`token ${res.status} ${codeOf(j.error)}`);
    if (typeof j.access_token !== 'string' || !/^[\x21-\x7e]+$/.test(j.access_token)) throw new Busy('token: no access_token');
    const seconds = typeof j.expires_in === 'number' && j.expires_in > 0 ? j.expires_in : 3600;
    this.token = { value: j.access_token, expiresAt: now + seconds * 1000, renewAt: now + Math.max(seconds * 500, seconds * 1000 - RENEW_EARLY_MS) };
    return j.access_token;
  }

  /** One request to Google, its answer read within `ms`. Unreachable or too slow: `Busy`. */
  private async google(url: string, init: RequestInit, ms: number): Promise<{ res: Response; json: unknown }> {
    try {
      const res = await this.fetchFn(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(ms) });
      const text = await res.text();
      let json: unknown = null;
      try { json = JSON.parse(text); } catch { /* a proxy's page: the status says enough */ }
      return { res, json };
    } catch (e) {
      // the name only: an error's own text could repeat what was sent
      throw new Busy(e instanceof Error && e.name === 'TimeoutError' ? 'no answer in time' : 'unreachable');
    }
  }

  private say(line: string): void {
    const now = this.now();
    if (now - (this.logged.get(line) ?? -Infinity) < LOG_EVERY_MS) return;
    if (this.logged.size > 200) this.logged.clear();
    this.logged.set(line, now);
    this.o.log?.(line);
  }
}

/** an error code as Google writes them, or a dash: nothing else of an answer is ever logged */
const codeOf = (v: unknown): string => (typeof v === 'string' && /^[A-Za-z_]{1,48}$/.test(v) ? v : '-');

function readError(json: unknown, status: number): GoogleError {
  const e = ((json as { error?: unknown } | null)?.error ?? {}) as { status?: unknown; message?: unknown; details?: unknown };
  const details = (Array.isArray(e.details) ? e.details : []).filter((d): d is Record<string, unknown> => !!d && typeof d === 'object');
  const fcm = details.map((d) => d.errorCode).find((c) => typeof c === 'string');
  return {
    code: e.status === undefined ? String(status) : codeOf(e.status),
    message: typeof e.message === 'string' ? e.message : '',
    fcm: fcm === undefined ? null : codeOf(fcm),
    fields: details.flatMap((d) => (Array.isArray(d.fieldViolations) ? d.fieldViolations : [])).map((v) => String((v as { field?: unknown } | null)?.field ?? '')),
  };
}

/** `Retry-After`, in seconds or as a date */
function retryAfterMs(res: Response, now: number): number | null {
  const h = res.headers.get('retry-after');
  if (!h) return null;
  const ms = /^\d+$/.test(h.trim()) ? Number(h) * 1000 : Date.parse(h) - now;
  return Number.isFinite(ms) && ms > 0 ? Math.min(MAX_ASKED_MS, ms) : null;
}
