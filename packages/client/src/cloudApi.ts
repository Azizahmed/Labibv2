/**
 * The typed client for AppuBot Cloud's backend (account.appubot.com; protocol `cloud.ts`),
 * used by the Mac's core (`services/cloudAccount.ts`) and the phone. Plain fetch, zod-checked answers, errors as
 * `CloudApiError` with the backend's own code (`CloudErrorCode`) so callers can branch (on hold, plan ended…).
 * It holds a session token; the PKCE helpers make the apps' browser sign-in (§6.5: the page signs in with Firebase).
 */
import { z } from 'zod';
import {
  CLOUD_API_PREFIX, CLOUD_API_URL, CLOUD_CATALOG_VERSION, CLOUD_NOTICE_KINDS_ADDED, LANGUAGE_HEADER, TIME_ZONE_HEADER, knownCatalogPlans, CLOUD_SIGNED_IN_LINK, CloudAccessLogSchema, CloudBackupListSchema, CloudRepairResponseSchema, CloudAccountSchema, CloudAuthTokenResponseSchema, CloudCatalogSchema, CloudCheckoutResponseSchema, CloudComputerSchema, CloudDesktopLinkSchema, CloudErrorSchema,
  ConnectTicketResponseSchema, type ConnectTicketResponse, JadawelPageSchema, type JadawelPage,
  CloudNoticesSchema, CloudOverviewSchema, CloudPairResponseSchema, CloudPairedDevicesSchema, CloudPlanChangePreviewSchema, CloudPlanChangeResponseSchema, CloudPortalResponseSchema, CloudSessionSchema, CloudTeamSchema,
  type CloudBackupList, type CloudRepairRequest, type CloudRepairResponse, type CloudTeam, type CloudTeamLogins, type CloudTeamRole, type CloudAccessLog, type CloudAccount, type CloudAuthTokenResponse, type CloudCatalog, type CloudCheckoutRequest, type CloudCheckoutResponse, type CloudComputer, type CloudDesktopLink, type CloudDevice, type CloudErrorCode, type CloudPairedDevices, type CloudNotices, type CloudOverview, type CloudPairResponse, type CloudPlanChangePreview, type CloudPlanChangeRequest, type CloudPlanChangeResponse, type CloudPortalResponse, type CloudSession,
} from '@appubot/protocol';
// LABIB: included photos, and what is bought on top of a plan
import {
  CloudPhotoAllowanceSchema, CloudPhotoCheckoutResponseSchema, CloudPhotoMakeResponseSchema,
  type CloudExtra, type CloudExtras, type CloudPhotoAllowance, type CloudPhotoCheckoutResponse, type CloudPhotoMakeRequest, type CloudPhotoMakeResponse,
} from '@appubot/protocol';
// LABIB: spoken replies
import {
  CloudVoiceAllowanceSchema, CloudVoiceCheckoutResponseSchema, CloudVoiceSpeakResponseSchema, CloudVoiceStreamLineSchema, type CloudVoiceStreamDone,
  type CloudVoiceAllowance, type CloudVoiceCheckoutResponse, type CloudVoiceSpeakRequest, type CloudVoiceSpeakResponse,
} from '@appubot/protocol';
import type { CloudEmailCode, CloudEmailConfirm, CloudReport, CloudReportRequest } from '@appubot/protocol'; // LABIB: confirming the account's email
import { CloudReportSchema } from '@appubot/protocol'; // LABIB: a report to support
import { CloudHomeResponseSchema, type CloudHomeRequest, type CloudHomeResponse } from '@appubot/protocol'; // LABIB: the home (docs/HOME-DESIGN.md)
import { CloudRunnerSchema, CloudSealedSchema, type CloudRunner, type CloudRunnerRequest, type CloudSealed, type CloudSealedRequest } from '@appubot/protocol'; // LABIB
// LABIB: team workspaces (labib/packages/workspaces): join codes, join requests, a team made as a workspace, its archive
import {
  CloudJoinCodeSchema, CloudJoinRequestsSchema, CloudJoinResponseSchema, CloudTeamArchiveResponseSchema, CloudTeamWorkspaceResponseSchema,
  type CloudJoinCode, type CloudJoinRequests, type CloudJoinResponse, type CloudTeamWorkspaceRequest, type CloudTeamWorkspaceResponse,
} from '@appubot/protocol';
import { openVoiceLive, type VoiceLiveLine, type VoiceLiveOptions } from './voiceLive';

/** LABIB: a code to the account's email: how long until another may be asked for, when the backend doesn't say */
const EMAIL_CODE_WAIT_S = 30;
const emailCodeSchema = z.object({ emailVerified: z.boolean().optional(), waitSeconds: z.number().optional() });

/** how long `pair` may take: the backend wakes the computer and waits for its gateway before it asks for the code */
export const CLOUD_PAIR_WAIT_MS = 240_000;

export class CloudApiError extends Error {
  constructor(public code: CloudErrorCode | 'network' | 'bad_answer', message: string, public status: number, public retryAfter?: number, /** LABIB: which refusal of a code that has several (`password`, `expired`…) */ public reason?: string) {
    super(message);
    this.name = 'CloudApiError';
  }
  /** the backend refused because of the computer's state: the apps explain instead of retrying */
  get isState(): boolean { return ['on_hold', 'export_only', 'suspended', 'not_ready', 'no_subscription'].includes(this.code); }
}

export interface CloudApiOptions {
  /** the backend's origin; default `CLOUD_API_URL` (staging: https://account-staging.appubot.com) */
  baseUrl?: string;
  /** the session token, if signed in already */
  token?: string | null;
  fetch?: typeof fetch;
  /** per request; a wake is never waited on here (the backend never wakes the computer) */
  timeoutMs?: number;
  /** called when a request answers 401: the session is gone */
  onUnauthorized?: () => void;
  /** LABIB: the language the app is shown in now ("ar"), or undefined while it isn't known */
  language?: () => string | undefined;
}

export class CloudApi {
  readonly baseUrl: string;
  private token: string | null;
  private fetchFn: typeof fetch;
  private timeoutMs: number;
  private onUnauthorized?: () => void;
  private language?: () => string | undefined;
  /** the language the backend last took from here: said again only when it changes, so two devices in two languages don't take turns */
  private toldLanguage: string | undefined;
  /** the backend answered `/overview` with 404 (one from before it): read the parts instead, for this client's life */
  private noOverview = false;

  constructor(opts: CloudApiOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? CLOUD_API_URL).replace(/\/$/, '');
    this.token = opts.token ?? null;
    // a plain function, never the global itself: some runtimes refuse `fetch` called as a method
    this.fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.onUnauthorized = opts.onUnauthorized;
    this.language = opts.language;
  }

  get signedIn(): boolean { return !!this.token; }
  setToken(token: string | null): void { this.token = token; this.toldLanguage = undefined; }

  /** This device's IANA time zone ("Asia/Kolkata"), or null where the runtime can't say. */
  static deviceTimeZone(): string | null {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return tz && /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(tz) ? tz : null;
    } catch { return null; }
  }

  private async call<T>(method: 'GET' | 'POST', path: string, schema: z.ZodType<T>, body?: unknown, opts: { auth?: boolean; timeoutMs?: number } = {}): Promise<T> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? this.timeoutMs);
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (opts.auth !== false && this.token) headers.authorization = `Bearer ${this.token}`;
    // this device's time zone: the backend keeps the owner's and the cloud computer's routines and clock follow it
    const tz = CloudApi.deviceTimeZone();
    if (tz) headers[TIME_ZONE_HEADER] = tz;
    const language = opts.auth === false ? undefined : this.language?.();
    if (language && language !== this.toldLanguage) headers[LANGUAGE_HEADER] = language;
    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrl}${CLOUD_API_PREFIX}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal });
    } catch (e) {
      throw new CloudApiError('network', `Couldn’t reach Labib’s account service: ${(e as Error).message}`, 0);
    } finally { clearTimeout(timer); }
    const text = await res.text();
    let json: unknown = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    if (!res.ok) {
      const err = CloudErrorSchema.safeParse(json);
      if (res.status === 401) this.onUnauthorized?.();
      if (err.success) throw new CloudApiError(err.data.error.code, err.data.error.message, res.status, err.data.error.retryAfter, err.data.error.reason);
      throw new CloudApiError(res.status === 401 ? 'unauthorized' : 'internal', `Labib’s account service answered ${res.status}`, res.status);
    }
    if (language) this.toldLanguage = language;
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new CloudApiError('bad_answer', `Labib’s account service answered in a shape this app doesn’t know (update Labib?): ${parsed.error.issues[0]?.message ?? ''}`, res.status);
    return parsed.data;
  }

  // --- sign-in (§6.5) ---
  // LABIB: no `/auth/firebase` (AppuBot's Firebase sign-in): Labib's backend signs in only through its page and PKCE
  /** the apps: the browser page's grant code plus the PKCE verifier for a session */
  async redeemGrant(code: string, codeVerifier: string, device: CloudDevice): Promise<CloudAuthTokenResponse> {
    const r = await this.call('POST', '/auth/token', CloudAuthTokenResponseSchema, { code, codeVerifier, device }, { auth: false });
    this.setToken(r.token);
    return r;
  }
  // LABIB: the phone signs in with an emailed code on its own screen, with no browser (docs/contracts/backend-api.md 2.1)
  /** a six-digit code to an email, for signing in or joining: the answer never says whether it has an account */
  async askSignInCode(email: string, locale: 'ar' | 'en'): Promise<void> {
    await this.call('POST', '/auth/otp/request', z.object({ sent: z.boolean() }), { identifier: email, locale }, { auth: false });
  }
  /** that code for a session: a new email makes its account */
  async signInWithCode(email: string, code: string, device: CloudDevice): Promise<CloudAuthTokenResponse> {
    const r = await this.call('POST', '/auth/otp/verify', CloudAuthTokenResponseSchema, { identifier: email, code, device }, { auth: false });
    this.setToken(r.token);
    return r;
  }
  session(): Promise<CloudSession> { return this.call('GET', '/auth/session', CloudSessionSchema); }
  async signOut(): Promise<void> { try { await this.call('POST', '/auth/signout', okSchema, {}); } finally { this.token = null; } }

  // --- LABIB: confirming the account's email (docs/contracts/backend-api.md, "Whose email it is") ---
  /** a code to the account's own email; only where the account says `confirmEmail` */
  async emailCode(): Promise<CloudEmailCode> {
    try {
      const r = await this.call('POST', '/account/verify-email/request', emailCodeSchema, {});
      return r.emailVerified ? { state: 'verified' } : { state: 'sent', wait: r.waitSeconds ?? EMAIL_CODE_WAIT_S };
    } catch (e) {
      if (!(e instanceof CloudApiError)) throw e;
      if (e.status === 429) return { state: 'wait', wait: Math.ceil(e.retryAfter ?? EMAIL_CODE_WAIT_S) };
      if (e.reason === 'undeliverable') return { state: 'undeliverable' };
      throw e;
    }
  }
  /** a report to Labib's support from the app; the answer comes by email and on the account's page */
  report(p: CloudReportRequest): Promise<CloudReport> { return this.call('POST', '/support/reports', CloudReportSchema, { ...p, channel: 'app' }); }
  /** that code, and the account's password where it has one; `account`: as it is once confirmed */
  async confirmEmail(code: string, password?: string): Promise<CloudEmailConfirm & { account?: CloudAccount }> {
    try {
      return { state: 'verified', account: await this.call('POST', '/account/verify-email', CloudAccountSchema, { code, ...(password ? { password } : {}) }) };
    } catch (e) {
      if (!(e instanceof CloudApiError)) throw e;
      if (e.status === 429) return { state: 'wait', wait: Math.ceil(e.retryAfter ?? EMAIL_CODE_WAIT_S) };
      if (e.reason === 'code' || e.reason === 'expired' || e.reason === 'password') return { state: e.reason };
      throw e;
    }
  }

  // --- LABIB: the runner lease (docs/SYNC-PLAN.md, Phase 3): which copy runs the routines and goals ---
  runner(req: CloudRunnerRequest, timeoutMs = 10_000): Promise<CloudRunner> { return this.call('POST', '/runner', CloudRunnerSchema, req, { timeoutMs }); }
  /** LABIB: moves the account's home (docs/HOME-DESIGN.md) */
  home(req: CloudHomeRequest, timeoutMs = 15_000): Promise<CloudHomeResponse> { return this.call('POST', '/home', CloudHomeResponseSchema, req, { timeoutMs }); }
  /** LABIB: the sealed secrets of the person's one synced Labib (docs/SYNC-PLAN.md, Phase 4): read, or keep newer ones */
  sealed(req: CloudSealedRequest, timeoutMs = 10_000): Promise<CloudSealed> { return this.call('POST', '/sealed', CloudSealedSchema, req, { timeoutMs }); }

  // --- LABIB: spoken replies (the server reads aloud and counts the seconds; §"Spoken replies") ---
  voiceAllowance(): Promise<CloudVoiceAllowance> { return this.call('GET', '/voice/allowance', CloudVoiceAllowanceSchema); }
  /** words read aloud: 16-bit PCM in base64; refused as `voice_allowance_ended` or `voice_unavailable` */
  voiceSpeak(req: CloudVoiceSpeakRequest, timeoutMs = 30_000): Promise<CloudVoiceSpeakResponse> { return this.call('POST', '/voice/speak', CloudVoiceSpeakResponseSchema, req, { timeoutMs }); }
  /**
   * The same reading while it is made: each piece of audio goes to `onAudio` as it arrives (16-bit little-endian mono
   * PCM), and the answer is the stream's last line. `signal` aborted (the person talked over the reply): the
   * connection closes, the server stops the voice and counts what it had made; this then rejects as `network`.
   * `timeoutMs`: the longest wait for the next piece. A server from before has no such route (404, `not_found`).
   */
  async voiceSpeakStream(req: CloudVoiceSpeakRequest, onAudio: (pcm: Uint8Array, sampleRate: number) => void, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<CloudVoiceStreamDone> {
    const ctl = new AbortController();
    const wait = opts.timeoutMs ?? 30_000;
    let timer = setTimeout(() => ctl.abort(), wait);
    const stop = () => ctl.abort();
    opts.signal?.addEventListener('abort', stop, { once: true });
    if (opts.signal?.aborted) ctl.abort();
    const headers: Record<string, string> = { accept: 'application/x-ndjson', 'content-type': 'application/json' };
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    try {
      let res: Response;
      try {
        res = await this.fetchFn(`${this.baseUrl}${CLOUD_API_PREFIX}/voice/speak/stream`, { method: 'POST', headers, body: JSON.stringify(req), signal: ctl.signal });
      } catch (e) {
        throw new CloudApiError('network', `Couldn’t reach Labib’s account service: ${(e as Error).message}`, 0);
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let json: unknown = null;
        try { json = text ? JSON.parse(text) : null; } catch { json = null; }
        const err = CloudErrorSchema.safeParse(json);
        if (res.status === 401) this.onUnauthorized?.();
        if (err.success) throw new CloudApiError(err.data.error.code, err.data.error.message, res.status, err.data.error.retryAfter, err.data.error.reason);
        throw new CloudApiError(res.status === 401 ? 'unauthorized' : res.status === 404 ? 'not_found' : 'internal', `Labib’s account service answered ${res.status}`, res.status);
      }
      if (!res.body) throw new CloudApiError('bad_answer', 'Labib’s account service answered without the audio.', res.status);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let rest = '';
      let last: CloudVoiceStreamDone | null = null;
      const take = (raw: string): void => {
        if (!raw.trim()) return;
        let json: unknown;
        try { json = JSON.parse(raw); } catch { throw new CloudApiError('bad_answer', 'Labib’s account service answered in a shape this app doesn’t know.', res.status); }
        const line = CloudVoiceStreamLineSchema.safeParse(json);
        if (!line.success) throw new CloudApiError('bad_answer', 'Labib’s account service answered in a shape this app doesn’t know (update Labib?).', res.status);
        const l = line.data;
        if ('error' in l) throw new CloudApiError((CloudErrorSchema.safeParse(l).success ? l.error.code : 'internal') as CloudErrorCode, l.error.message, res.status);
        if ('done' in l) { last = l; return; }
        const bin = atob(l.audio);
        const pcm = new Uint8Array(bin.length & ~1);
        for (let i = 0; i < pcm.length; i++) pcm[i] = bin.charCodeAt(i);
        if (pcm.length) onAudio(pcm, l.sampleRate);
      };
      for (;;) {
        let step: ReadableStreamReadResult<Uint8Array>;
        try { step = await reader.read(); } catch (e) { throw new CloudApiError('network', `The audio broke off: ${(e as Error).message}`, 0); }
        if (step.done) break;
        clearTimeout(timer);
        timer = setTimeout(() => ctl.abort(), wait);
        rest += dec.decode(step.value, { stream: true });
        for (let nl = rest.indexOf('\n'); nl !== -1; nl = rest.indexOf('\n')) { take(rest.slice(0, nl)); rest = rest.slice(nl + 1); }
      }
      take(rest);
      if (!last) throw new CloudApiError('network', 'The audio broke off before its end.', 0);
      return last;
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', stop);
    }
  }
  /** a call is on: the server gets the voice ready for the next reading (nothing is counted); a server from before answers 404 */
  voiceWarm(language?: string, voice?: string): Promise<{ ok: boolean }> {
    return this.call('POST', '/voice/warm', okSchema, { ...(language ? { language } : {}), ...(voice ? { voice } : {}) }, { timeoutMs: 10_000 });
  }
  /**
   * LABIB: a live call as this account (or this computer): the line to `/v1/voice/live` (voiceLive.ts). Rejects as
   * `unauthorized` without a token.
   */
  voiceLive(o: Omit<VoiceLiveOptions, 'baseUrl' | 'token'>): Promise<VoiceLiveLine> {
    if (!this.token) return Promise.reject(new CloudApiError('unauthorized', 'Sign in to Labib first.', 401));
    return openVoiceLive({ ...o, baseUrl: this.baseUrl, token: this.token }).catch((e: unknown) => {
      if (e instanceof CloudApiError && e.status === 401) this.onUnauthorized?.();
      throw e;
    });
  }
  /** a hosted checkout for one more hour of spoken replies */
  // --- LABIB: included photos (the server makes them and counts them; §"Included photos") ---
  photoAllowance(): Promise<CloudPhotoAllowance> { return this.call('GET', '/photos/allowance', CloudPhotoAllowanceSchema); }
  /** one photo; refused as `photo_allowance_ended`, `photo_unavailable` or `invalid_request` (the service turned it down) */
  photoMake(req: CloudPhotoMakeRequest, timeoutMs = 100_000): Promise<CloudPhotoMakeResponse> { return this.call('POST', '/photos/make', CloudPhotoMakeResponseSchema, req, { timeoutMs }); }
  photoCheckout(): Promise<CloudPhotoCheckoutResponse> { return this.call('POST', '/photos/checkout', CloudPhotoCheckoutResponseSchema, {}); }
  /** what is left of the photos and the minutes; one the server couldn't say (or is from before) is left out */
  async extras(): Promise<CloudExtras> {
    const [photos, voice] = await Promise.allSettled([this.photoAllowance(), this.voiceAllowance()]);
    if (photos.status === 'rejected' && voice.status === 'rejected') throw voice.reason;
    return { ...(photos.status === 'fulfilled' ? { photos: photos.value } : {}), ...(voice.status === 'fulfilled' ? { voice: voice.value } : {}) };
  }
  buyExtra(extra: CloudExtra): Promise<CloudCheckoutResponse> { return extra === 'photos' ? this.photoCheckout() : this.voiceCheckout(); }
  voiceCheckout(): Promise<CloudVoiceCheckoutResponse> { return this.call('POST', '/voice/checkout', CloudVoiceCheckoutResponseSchema, {}); }

  // --- the account and the computer ---
  // Every computer and billing call takes an optional `team`: absent, the person's own cloud computer; a team's id,
  // that team's shared computer (`/v1/teams/:id/...`, §6.11; the backend checks the person is on it, and an admin for
  // billing).
  account(): Promise<CloudAccount> { return this.call('GET', '/account', CloudAccountSchema); }
  /**
   * The account, the person's own computer and each team with its computer in one request (`GET /v1/overview`). A
   * backend from before it is read the old way (account and computer, then each team and its computer), so callers
   * use this alone; a team that fails to read is named in `failedTeams` either way.
   */
  async overview(): Promise<CloudOverview> {
    if (!this.noOverview) {
      try { return await this.call('GET', '/overview', CloudOverviewSchema); } catch (e) {
        if (!(e instanceof CloudApiError && e.status === 404)) throw e;
        this.noOverview = true;
      }
    }
    const [account, computer] = await Promise.all([this.account(), this.computer()]);
    const failedTeams: string[] = [];
    const teams = (await Promise.all((account.teams ?? []).map(async ({ id }) => {
      try {
        const [team, computer] = await Promise.all([this.team(id), this.computer(id).catch(() => undefined)]);
        return { team, ...(computer ? { computer } : {}) };
      } catch { failedTeams.push(id); return null; }
    }))).filter((t): t is NonNullable<typeof t> => !!t);
    return { account, computer, teams, ...(failedTeams.length ? { failedTeams } : {}) };
  }
  /** the computer's state, plan and awake time; never wakes it */
  computer(team?: string): Promise<CloudComputer> { return this.call('GET', `${scope(team)}/computer`, CloudComputerSchema); }
  start(team?: string): Promise<CloudComputer> { return this.call('POST', `${scope(team)}/computer/start`, CloudComputerSchema, {}); }
  /** a pairing on the cloud computer (wakes it); the client then pairs over `/secure` with the pinned key */
  /** a pairing wakes a sleeping computer and waits for it (the backend polls its health for up to `CLOUD_PAIR_WAIT_MS`), so the call waits longer than the rest */
  /** `identity`: the id this device pairs as, so a computer that is full knows it from a new device (which takes the place of the one unused longest) */
  // LABIB: #20 (Jadawel 1171): pairing again once when refused; no /auth/firebase
  /** `keep`: the asking device's own identity (a phone's code is made by the desktop), which a computer that is full never removes to make room */
  pair(device: CloudDevice, role?: 'owner' | 'full', team?: string, identity?: string, keep?: string): Promise<CloudPairResponse> { return this.call('POST', `${scope(team)}/computer/pair`, CloudPairResponseSchema, { device, ...(role ? { role } : {}), ...(identity ? { identity } : {}), ...(keep ? { keep } : {}) }, { timeoutMs: CLOUD_PAIR_WAIT_MS }); }
  /**
   * The devices paired with the cloud computer, and one of them removed: for a device the computer refused as one too
   * many, which can't reach its Settings › Devices. Both wake the computer and wait for it like a pairing. A backend
   * from before answers 404.
   */
  pairedDevices(team?: string): Promise<CloudPairedDevices> { return this.call('GET', `${scope(team)}/computer/devices`, CloudPairedDevicesSchema, undefined, { timeoutMs: CLOUD_PAIR_WAIT_MS }); }
  /** a relay pass for this computer's AppuBot Connect key (`publicKey`: base64url), protocol connectTicket.ts */
  connectTicket(publicKey: string): Promise<ConnectTicketResponse> { return this.call('POST', '/connect/ticket', ConnectTicketResponseSchema, { publicKey }); }
  /** LABIB: Jadawel's page that connects at once (one account for both); refused as `not_ready` or `email_unverified` */
  jadawelPage(url: string): Promise<JadawelPage> { return this.call('POST', '/jadawel/page', JadawelPageSchema, { url }); }
  /** LABIB: Jadawel's page that signs them in and goes on to one of their apps (`/page/12`), for a window of Labib's own */
  jadawelSignIn(next: string): Promise<JadawelPage> { return this.call('POST', '/jadawel/sign-in', JadawelPageSchema, { next }); }
  removePairedDevice(id: string, team?: string): Promise<CloudPairedDevices> { return this.call('POST', `${scope(team)}/computer/devices/remove`, CloudPairedDevicesSchema, { id }, { timeoutMs: CLOUD_PAIR_WAIT_MS }); }
  /** a 60 s signed noVNC link (counts as awake time) */
  desktopLink(team?: string): Promise<CloudDesktopLink> { return this.call('POST', `${scope(team)}/computer/desktop`, CloudDesktopLinkSchema, {}); }
  notices(after: number, team?: string): Promise<CloudNotices> { return this.call('GET', `${scope(team)}/computer/notices?after=${after}&kinds=${CLOUD_NOTICE_KINDS_ADDED}`, CloudNoticesSchema); }
  accessLog(team?: string): Promise<CloudAccessLog> { return this.call('GET', `${scope(team)}/computer/access-log`, CloudAccessLogSchema); }
  /** delete the person's own computer now, kept after its plan ended */
  deleteComputer(): Promise<CloudComputer> { return this.call('POST', '/computer/delete', CloudComputerSchema, { confirm: 'delete' }); }
  /** wakes a computer for "Download my agents and files", or opens one kept after its plan ended for the copy only (`copy`) */
  exportStart(team?: string): Promise<CloudComputer> { return this.call('POST', `${scope(team)}/computer/export-start`, CloudComputerSchema, {}); }
  /** Fix your computer (owners; a team's admins): its saved copies, newest first (an Agent37 read: never wakes it) */
  backups(team?: string): Promise<CloudBackupList> { return this.call('GET', `${scope(team)}/computer/backups`, CloudBackupListSchema); }
  /** Update, Recover or Reset; it runs on the backend and its progress rides `computer().repair` (a retry with the same `requestId` is the same repair) */
  repair(req: CloudRepairRequest, team?: string): Promise<CloudRepairResponse> { return this.call('POST', `${scope(team)}/computer/repair`, CloudRepairResponseSchema, req, { timeoutMs: 40_000 }); }

  // --- the free Claude day ---
  /** whether a free Claude day is on (public: a signed-out app asks too) */
  /** this account's place in the free day: the pass-through's address and the day's token (the same one however often it is asked) */

  // --- billing (§6.6) ---
  /** the plans on sale with Dodo's prices (the apps never carry a price of their own) */
  catalog(): Promise<CloudCatalog> { return this.call('GET', `/billing/catalog?v=${CLOUD_CATALOG_VERSION}`, z.preprocess(knownCatalogPlans, CloudCatalogSchema) as z.ZodType<CloudCatalog>); }
  /** a hosted checkout for a plan at an interval (a Work plan with `members`: the buyer becomes the team's first admin) */
  checkout(req: CloudCheckoutRequest): Promise<CloudCheckoutResponse> { return this.call('POST', '/billing/checkout', CloudCheckoutResponseSchema, req); }
  portal(team?: string): Promise<CloudPortalResponse> { return this.call('POST', `${scope(team)}/billing/portal`, CloudPortalResponseSchema, {}); }
  /** what a plan change would do: charged now (an upgrade, more seats) or when it applies (a downgrade, fewer seats), and the computer's new size */
  previewPlanChange(req: CloudPlanChangeRequest, team?: string): Promise<CloudPlanChangePreview> { return this.call('POST', `${scope(team)}/billing/change-plan/preview`, CloudPlanChangePreviewSchema, req); }
  /** change the plan: an upgrade now with proration, a downgrade at the period's end */
  changePlan(req: CloudPlanChangeRequest, team?: string): Promise<CloudPlanChangeResponse> { return this.call('POST', `${scope(team)}/billing/change-plan`, CloudPlanChangeResponseSchema, req); }
  /** call a scheduled downgrade off */
  cancelPlanChange(team?: string): Promise<{ ok: true }> { return this.call('POST', `${scope(team)}/billing/change-plan/cancel`, okSchema, {}); }
  /** LABIB: a team's plan that ended, as it was: a checkout like any other (its admins, when its summary says `startAgain`) */
  startTeamAgain(team: string): Promise<CloudCheckoutResponse> { return this.call('POST', `/teams/${enc(team)}/billing/start-again`, CloudCheckoutResponseSchema, {}); }

  // --- teams (§6.11) ---
  team(team: string): Promise<CloudTeam> { return this.call('GET', `/teams/${enc(team)}`, CloudTeamSchema); }
  renameTeam(team: string, name: string): Promise<CloudTeam> { return this.call('POST', `/teams/${enc(team)}/rename`, CloudTeamSchema, { name }); }
  /** admins: how the team's computer signs agents in: each person's own logins (`own`), or one shared set (`shared`), §6.11 */
  setTeamLogins(team: string, logins: CloudTeamLogins): Promise<CloudTeam> { return this.call('POST', `/teams/${enc(team)}/logins`, CloudTeamSchema, { logins }); }
  /** admins: invite by email (needs a free seat); the invitee gets a link and sees it in the apps once signed in */
  invite(team: string, email: string, role?: CloudTeamRole): Promise<CloudTeam> { return this.call('POST', `/teams/${enc(team)}/invites`, CloudTeamSchema, { email, ...(role ? { role } : {}) }); }
  resendInvite(team: string, inviteId: string): Promise<CloudTeam> { return this.call('POST', `/teams/${enc(team)}/invites/${enc(inviteId)}/resend`, CloudTeamSchema, {}); }
  /** `dropSeat`: also lower the seats by one at the next billing date (scheduled, cancellable) */
  revokeInvite(team: string, inviteId: string, opts: { dropSeat?: boolean } = {}): Promise<CloudTeam> { return this.call('POST', `/teams/${enc(team)}/invites/${enc(inviteId)}/revoke`, CloudTeamSchema, opts.dropSeat ? { dropSeat: true } : {}); }
  setMemberRole(team: string, memberId: string, role: CloudTeamRole): Promise<CloudTeam> { return this.call('POST', `/teams/${enc(team)}/members/${enc(memberId)}/role`, CloudTeamSchema, { role }); }
  /** admins: remove someone; their devices lose the team's computer at once */
  /** LABIB: the members panel: suspend a member (their devices lose the team's computer), or let them back in */
  suspendMember(team: string, memberId: string, suspended: boolean): Promise<CloudTeam> { return this.call('POST', `/teams/${enc(team)}/members/${enc(memberId)}/suspend`, CloudTeamSchema, { suspended }); }
  removeMember(team: string, memberId: string, opts: { dropSeat?: boolean } = {}): Promise<CloudTeam> { return this.call('POST', `/teams/${enc(team)}/members/${enc(memberId)}/remove`, CloudTeamSchema, opts.dropSeat ? { dropSeat: true } : {}); }
  leaveTeam(team: string): Promise<{ ok: true }> { return this.call('POST', `/teams/${enc(team)}/leave`, okSchema, {}); }
  /** accept an invite: by its id (listed in `account().invites`) or the link's token */
  acceptInvite(by: { inviteId?: string; token?: string }): Promise<CloudTeam> { return this.call('POST', '/invites/accept', CloudTeamSchema, by); }
  declineInvite(inviteId: string): Promise<{ ok: true }> { return this.call('POST', '/invites/decline', okSchema, { inviteId }); }

  // --- LABIB: team workspaces (docs/contracts/backend-api.md "Team workspaces") ---
  /** admins: the team's one active join code and its link (`rotate`: a new one, the old one ends) */
  joinCode(team: string, rotate = false): Promise<CloudJoinCode> { return this.call('POST', `/teams/${enc(team)}/join-code`, CloudJoinCodeSchema, rotate ? { rotate } : {}); }
  /** ask to join a team by its code or link: `pending` until an admin answers, `joined` when an invite was waiting */
  join(code: string): Promise<CloudJoinResponse> { return this.call('POST', '/join', CloudJoinResponseSchema, { code }); }
  /** admins: the requests waiting, oldest first */
  joinRequests(team: string): Promise<CloudJoinRequests> { return this.call('GET', `/teams/${enc(team)}/join-requests`, CloudJoinRequestsSchema); }
  /** admins: accept (a member; one seat more when none is free) or decline (nothing is sent) */
  answerJoinRequest(team: string, requestId: string, approve: boolean): Promise<{ ok: true }> { return this.call('POST', `/teams/${enc(team)}/join-requests/${enc(requestId)}`, okSchema, { approve }); }
  /** a team made as a workspace: a Work plan's checkout (`created` when nothing was due) */
  teamWorkspace(req: CloudTeamWorkspaceRequest): Promise<CloudTeamWorkspaceResponse> { return this.call('POST', '/workspaces/team', CloudTeamWorkspaceResponseSchema, req); }
  /** the owner: delete a team workspace (its plan ends, its computer stops; purged at `purgeAt`) */
  archiveTeam(team: string): Promise<{ archivedAt: number; purgeAt: number }> { return this.call('POST', `/teams/${enc(team)}/archive`, CloudTeamArchiveResponseSchema, {}); }
  /** the owner: buy an archived team's plan again (a checkout), so it comes back as it was */
  restoreTeam(team: string): Promise<CloudTeamWorkspaceResponse> { return this.call('POST', `/teams/${enc(team)}/restore`, CloudTeamWorkspaceResponseSchema, {}); }
}

const enc = encodeURIComponent;
/** the path prefix for a team's computer and billing (none: the person's own) */
const scope = (team?: string): string => (team ? `/teams/${enc(team)}` : '');

const okSchema = z.object({ ok: z.literal(true) });

// ---------------------------------------------------------------------------------------------------------------
// PKCE for the apps' browser sign-in (§6.5): the app makes a verifier, opens `/sign-in?challenge&state&redirect`
// (the page signs in with Firebase: Google, Apple, email + password), and when `<redirect>?code&state` comes back,
// redeems the code with the verifier. The desktop returns to `appubot://cloud/signed-in`; the phone to its own link.

export interface PkceStart { verifier: string; challenge: string; state: string; url: string }

/** where a runtime without WebCrypto (React Native: expo-crypto) gets its randomness and SHA-256 */
export interface PkceCrypto {
  randomBytes(n: number): Uint8Array;
  sha256(data: Uint8Array): Promise<Uint8Array>;
}

const webCrypto: PkceCrypto = {
  randomBytes(n) { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; },
  async sha256(data) { return new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource)); },
};

function base64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * make the verifier, challenge and state, and the page URL to open (WebCrypto by default: Node 20+, browsers)
 * LABIB: `lang` is the app's language, for the page to open in it (left out: the page goes by the browser's)
 */
export async function startPkce(baseUrl = CLOUD_API_URL, redirect = CLOUD_SIGNED_IN_LINK, c: PkceCrypto = webCrypto, lang?: string): Promise<PkceStart> {
  const verifier = base64Url(c.randomBytes(32));
  const challenge = base64Url(await c.sha256(new TextEncoder().encode(verifier)));
  const state = base64Url(c.randomBytes(16));
  const url = `${baseUrl.replace(/\/$/, '')}/sign-in?challenge=${encodeURIComponent(challenge)}&state=${encodeURIComponent(state)}&redirect=${encodeURIComponent(redirect)}${lang ? `&lang=${encodeURIComponent(lang)}` : ''}`; // LABIB: `lang`
  return { verifier, challenge, state, url };
}

/** read `code` and `state` from the deep link; null when it isn't one (no `URL`: React Native's may lack searchParams) */
export function parseSignedInLink(link: string): { code: string; state: string } | null {
  const q = link.indexOf('?');
  if (q < 0) return null;
  const params = new Map<string, string>();
  for (const pair of link.slice(q + 1).split('#')[0]!.split('&')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    try { params.set(decodeURIComponent(pair.slice(0, eq)), decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '))); } catch { return null; }
  }
  const code = params.get('code'), state = params.get('state');
  if (!code || !state) return null;
  return { code, state };
}
