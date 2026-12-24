import type { CloudVoiceAllowance, CloudVoiceCheckoutResponse, CloudVoiceSpeakRequest, CloudVoiceSpeakResponse, CloudVoiceStreamDone, CloudVoiceWarmRequest } from '@appubot/protocol';
import { SpeechError, pcmMs, speechMs, type LiveEvents, type LiveSession, type LiveSetup, type SpeechOptions, type SpeechResult } from '../adapters/speech/types';
import { computerIdFromBackendToken, type Ctx } from '../context';
import { UniqueViolation } from '../db/table';
import type { AccountRow, PaymentRow, VoiceUsageRow } from '../db/tables';
import { E } from '../errors';
import { refuseLeaving } from './leaving';
import { PLANS, priceOf } from '../plans';
import { DAY, newId } from '../util';
import { subOf, teamOwnerId } from './views';

/**
 * Spoken replies (logged items 76 and 77, the owner's decisions of 2026-12-09). The apps send words, this server has
 * them read aloud by the speech provider (Google Gemini 4 Live, its key in the server's settings alone) and counts
 * every second against the account:
 * - 15 free minutes, once per account (`VOICE_FREE_SECONDS`);
 * - a paid plan's hours each month (`PlanDef.voiceHoursMonthly`: 2, 5, 10, 20 by price, the owner's decision of 2026-12-10);
 * - hours bought on top, SAR 10 each (`VOICE_HOUR_HALALAS`), which never run out by date.
 * A reading is paid for by the plan's hours first (they end with the month), then the free minutes, then bought hours.
 * With nothing left the answer is `voice_allowance_ended` and the apps show the reply as text.
 *
 * A team's cloud computer spends its owner's minutes (the owner's decision, 2026-12-10): the team's plan gives the
 * month's hours, counted on a row of the team's own (`voice_usage` by the team's id), and past them the free minutes and
 * bought hours of the team's owner, the first admin, who pays for it. The owner's own plan, if they have one, keeps its
 * own count on their account's row.
 */

/** a plan's hours count in months of 30 days from the subscription's start */
const MONTH = 30 * DAY;
/** a bought hour */
export const VOICE_HOUR_SECONDS = 3_600;
/** readings one account may have under way at once (a call asks for the next sentence while one plays) */
const AT_ONCE = 3;
/** a live call's voice is counted against the account at least this often while it talks */
export const LIVE_CHECKPOINT_MS = 10_000;

/**
 * Who a reading is counted against: the account whose free minutes and bought hours are spent, and, for a team's
 * computer, the team whose plan gives the month's hours. Made on the server from a session or a computer's own token.
 */
export interface VoicePayer { account: AccountRow; teamId?: string }

/** what an account may have read aloud, in milliseconds, by source */
export interface VoiceGrants { freeMs: number; planMs: number; planWindowStart: number | null; boughtMs: number }

/** the plan's count for the month `g` is in (a new month starts at zero) */
const planUsedIn = (row: VoiceUsageRow, g: VoiceGrants): number => (g.planWindowStart !== null && row.planWindowStart === g.planWindowStart ? row.planUsedMs : 0);

export function voiceLeft(row: VoiceUsageRow, g: VoiceGrants): { plan: number; free: number; bought: number; total: number } {
  const plan = Math.max(0, g.planMs - planUsedIn(row, g));
  const free = Math.max(0, g.freeMs - row.freeUsedMs);
  const bought = Math.max(0, g.boughtMs - row.boughtUsedMs);
  return { plan, free, bought, total: plan + free + bought };
}

/**
 * The counters after `ms` more were read aloud: the plan's hours first, then the free minutes, then bought hours. A
 * reading that ends past the allowance takes what is left (it was already heard); the next one is refused.
 */
export function voiceCharge(row: VoiceUsageRow, g: VoiceGrants, ms: number): Pick<VoiceUsageRow, 'freeUsedMs' | 'planUsedMs' | 'planWindowStart' | 'boughtUsedMs'> {
  const left = voiceLeft(row, g);
  let rest = Math.max(0, Math.round(ms));
  const take = (room: number): number => { const n = Math.min(rest, room); rest -= n; return n; };
  const plan = take(left.plan);
  const free = take(left.free);
  const bought = take(left.bought);
  return { planUsedMs: planUsedIn(row, g) + plan, planWindowStart: g.planWindowStart, freeUsedMs: row.freeUsedMs + free, boughtUsedMs: row.boughtUsedMs + bought };
}

const seconds = (ms: number): number => Math.round(ms / 100) / 10;

/** a paid order for an hour is written down once (the order's id is the row's), whatever the gateway delivers twice */
export async function creditVoiceHour(ctx: Ctx, pay: PaymentRow): Promise<void> {
  try {
    await ctx.repo.voicePurchases.insert({ id: pay.id, accountId: pay.accountId, seconds: pay.meta.voiceSeconds ?? VOICE_HOUR_SECONDS, amount: pay.amount, currency: pay.currency, paidAt: ctx.clock() });
  } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
}

/** A live call under way: the voice's session and the count of what it says. */
export interface VoiceLiveCall {
  session: LiveSession;
  /** the allowance as last written */
  allowance(): CloudVoiceAllowance;
  /** a piece of voice was made; `false`: the minutes are used up (it was still made, and is counted) */
  add(bytes: number, sampleRate: number): boolean;
  /** what was made so far is written against the payer now */
  checkpoint(): Promise<CloudVoiceAllowance>;
  /** closes the voice, writes the rest and frees the place; safe to call twice */
  end(why: string): Promise<{ durationMs: number; allowance: CloudVoiceAllowance }>;
}

export class VoiceService {
  private underWay = new Map<string, number>();

  constructor(private ctx: Ctx) {}

  /**
   * Who a cloud computer speaks for, by its own token and the ids on record (never by anything it says): its owner's
   * account, or for a team's computer the team and the account of the team's owner.
   */
  async payerOfComputer(bearer: string): Promise<VoicePayer> {
    const id = computerIdFromBackendToken(this.ctx, bearer);
    const c = id ? await this.ctx.repo.computers.get(id) : undefined;
    if (!c || c.state === 'deleted') throw E.unauthorized('Unknown computer.');
    let accountId = c.ownerId;
    if (c.ownerKind === 'team') {
      const team = await this.ctx.repo.teams.get(c.ownerId);
      const owner = team && team.deletedAt === null ? await teamOwnerId(this.ctx, team.id) : null;
      if (!owner) throw E.unauthorized('Unknown computer.');
      accountId = owner;
    }
    const account = await this.ctx.repo.accounts.get(accountId);
    if (!account || account.deletedAt !== null || account.suspended) throw E.unauthorized('Unknown computer.');
    return c.ownerKind === 'team' ? { account, teamId: c.ownerId } : { account };
  }

  private async grants(p: VoicePayer, now: number): Promise<VoiceGrants & { renewsAt?: number }> {
    const account = p.account;
    const sub = await subOf(this.ctx, p.teamId ? { kind: 'team', id: p.teamId } : { kind: 'account', id: account.id });
    const hours = sub && sub.status === 'active' ? PLANS[sub.plan].voiceHoursMonthly : 0;
    const window = hours > 0 && sub ? sub.periodStart + Math.floor(Math.max(0, now - sub.periodStart) / MONTH) * MONTH : null;
    const bought = (await this.ctx.repo.voicePurchases.find({ accountId: account.id })).reduce((n, p) => n + p.seconds, 0);
    return {
      freeMs: this.ctx.config.VOICE_FREE_SECONDS * 1000, planMs: hours * 3_600_000, planWindowStart: window, boughtMs: bought * 1000,
      ...(window !== null ? { renewsAt: window + MONTH } : {}),
    };
  }

  private view(row: VoiceUsageRow, g: VoiceGrants & { renewsAt?: number }): CloudVoiceAllowance {
    const left = voiceLeft(row, g);
    return {
      available: !!this.ctx.speech,
      remainingSeconds: seconds(left.total),
      free: { seconds: seconds(g.freeMs), usedSeconds: seconds(Math.min(g.freeMs, row.freeUsedMs)) },
      ...(g.planWindowStart !== null ? { plan: { seconds: seconds(g.planMs), usedSeconds: seconds(g.planMs - left.plan), renewsAt: g.renewsAt! } } : {}),
      bought: { seconds: seconds(g.boughtMs), usedSeconds: seconds(Math.min(g.boughtMs, row.boughtUsedMs)) },
      extraHour: priceOf(this.ctx.config.VOICE_HOUR_HALALAS, 'once'),
    };
  }

  private async one(id: string, now: number): Promise<VoiceUsageRow> {
    return (await this.ctx.repo.voiceUsage.get(id)) ?? { id, freeUsedMs: 0, planUsedMs: 0, planWindowStart: null, boughtUsedMs: 0, updatedAt: now };
  }

  /** the payer's counters as one row: the account's, with the plan's month read from the team's row on a team's computer */
  private async row(p: VoicePayer, now: number): Promise<VoiceUsageRow> {
    const own = await this.one(p.account.id, now);
    if (!p.teamId) return own;
    const team = await this.one(p.teamId, now);
    return { ...own, planUsedMs: team.planUsedMs, planWindowStart: team.planWindowStart };
  }

  /**
   * Count `ms` more against the payer: the row after, as `row` reads it. A team's computer changes two rows, each
   * atomically: the team's (the plan's month), then the owner's with what the plan's hours did not cover. The owner's
   * own plan count is never touched from a team's computer.
   */
  private async charge(p: VoicePayer, g: VoiceGrants, ms: number): Promise<VoiceUsageRow> {
    const id = p.account.id;
    if (!p.teamId) return this.ctx.repo.voiceCharge(id, this.ctx.clock(), (r) => voiceCharge(r, g, ms));
    let rest = Math.max(0, Math.round(ms));
    let plan = { planUsedMs: 0, planWindowStart: g.planWindowStart };
    if (g.planWindowStart !== null) {
      const team = await this.ctx.repo.voiceCharge(p.teamId, this.ctx.clock(), (r) => {
        const took = Math.min(rest, voiceLeft(r, { ...g, freeMs: 0, boughtMs: 0 }).plan);
        rest -= took;
        return { planUsedMs: planUsedIn(r, g) + took, planWindowStart: g.planWindowStart };
      });
      plan = { planUsedMs: team.planUsedMs, planWindowStart: team.planWindowStart };
    }
    const own = rest > 0
      ? await this.ctx.repo.voiceCharge(id, this.ctx.clock(), (r) => { const next = voiceCharge(r, { ...g, planMs: 0 }, rest); return { freeUsedMs: next.freeUsedMs, boughtUsedMs: next.boughtUsedMs }; })
      : await this.one(id, this.ctx.clock());
    return { ...own, ...plan };
  }

  /** `GET /v1/voice/allowance` */
  async allowance(p: VoicePayer): Promise<CloudVoiceAllowance> {
    const now = this.ctx.clock();
    return this.view(await this.row(p, now), await this.grants(p, now));
  }

  /**
   * A reading may start: speech is on, the payer has minutes left and not too many readings under way. Answers how to
   * run it: `run` has the words read (each piece of audio to `opts.onAudio` as it is made), counts what was made
   * against the payer, also of a reading stopped half way (`opts.signal`: the app closed the connection because the
   * person talked over it), and frees the place. What is counted is what the voice produced, never what the app says
   * it played.
   */
  private async begin(p: VoicePayer, req: CloudVoiceSpeakRequest): Promise<(opts?: SpeechOptions) => Promise<{ out: SpeechResult | null; ms: number; row: VoiceUsageRow; g: VoiceGrants & { renewsAt?: number } }>> {
    const speech = this.ctx.speech;
    if (!speech) throw E.voiceUnavailable('Spoken replies aren’t turned on.');
    const account = p.account;
    const now = this.ctx.clock();
    const g = await this.grants(p, now);
    if (voiceLeft(await this.row(p, now), g).total <= 0) throw E.voiceAllowanceEnded();
    const n = this.underWay.get(account.id) ?? 0;
    if (n >= AT_ONCE) throw E.rateLimited(1, 'Too many readings at once. Try again in a moment.');
    this.underWay.set(account.id, n + 1);
    let ran = false;
    const free = () => {
      const left = (this.underWay.get(account.id) ?? 1) - 1;
      if (left > 0) this.underWay.set(account.id, left); else this.underWay.delete(account.id);
    };
    return async (opts = {}) => {
      if (ran) throw new Error('a reading runs once');
      ran = true;
      try {
        const ask = { text: req.text, ...(req.language ? { language: req.language } : {}) };
        // LABIB: the agent's own voice (feedback 2026-12-20 #8); one Google won't take is read in the server's own instead
        const out = req.voice
          ? await speech.speak({ ...ask, voice: req.voice }, opts).catch((e: unknown) => {
            if (!(e instanceof SpeechError) || e.kind !== 'rejected' || opts.signal?.aborted) throw e;
            this.ctx.log(`voice: ${speech.name} refused the voice ${req.voice}; read in the server's own`);
            return speech.speak(ask, opts);
          })
          : await speech.speak(ask, opts);
        const ms = speechMs(out);
        const t = out.timing;
        // one line per reading: sizes and times, never the words
        this.ctx.log(`voice: ${speech.name} read ${req.text.length} chars as ${ms} ms${out.cut ? ' (cut short)' : ''}${t ? `: session ${t.warm ? 'ready ahead' : 'opened now'}, ready ${t.readyMs} ms, first audio ${t.firstMs ?? '-'} ms, all ${t.totalMs} ms` : ''}`);
        return { out, ms, row: await this.charge(p, g, ms), g };
      } catch (e) {
        // stopped before any audio was made: nothing to count
        if (opts.signal?.aborted && e instanceof SpeechError) return { out: null, ms: 0, row: await this.row(p, this.ctx.clock()), g };
        if (!(e instanceof SpeechError)) throw e;
        // the provider's own words stay in the log (they hold no key); the apps get one plain line
        this.ctx.log(`voice: ${speech.name} couldn’t read aloud (${e.kind}): ${e.message}`);
        throw E.voiceUnavailable();
      } finally { free(); }
    };
  }

  /** `POST /v1/voice/speak`: the words read aloud, and the seconds counted once they are */
  async speak(p: VoicePayer, req: CloudVoiceSpeakRequest): Promise<CloudVoiceSpeakResponse> {
    const r = await (await this.begin(p, req))();
    const out = r.out!;
    return { audio: Buffer.from(out.pcm.buffer, out.pcm.byteOffset, out.pcm.byteLength).toString('base64'), sampleRate: out.sampleRate, durationMs: r.ms, allowance: this.view(r.row, r.g) };
  }

  /**
   * `POST /v1/voice/speak/stream`: refused here (before a byte is sent) as `speak` is; otherwise the audio goes to
   * `onAudio` as it is made and the answer is the stream's last line.
   */
  async speakStream(p: VoicePayer, req: CloudVoiceSpeakRequest): Promise<(opts: SpeechOptions) => Promise<CloudVoiceStreamDone>> {
    const run = await this.begin(p, req);
    return async (opts) => {
      const r = await run(opts);
      return { done: true, durationMs: r.ms, ...(r.out?.cut || !r.out ? { cut: true } : {}), allowance: this.view(r.row, r.g), ...(r.out?.timing ? { timing: r.out.timing } : {}) };
    };
  }

  /**
   * `GET /v1/voice/live` (item 83): a live call may start: live speech is on, the payer has minutes left and not too
   * many readings or calls under way (a call takes one of `AT_ONCE`). Opens the voice and answers the call's meter.
   *
   * What is counted is the voice the provider made (its bytes as milliseconds, on this server, never what the app
   * says it heard): written against the payer every `LIVE_CHECKPOINT_MS` of voice at the latest, at each turn's end
   * and at the call's. `add` answers `false` once nothing is left: the caller then ends the call (`end`).
   */
  async live(p: VoicePayer, setup: LiveSetup, events: LiveEvents): Promise<VoiceLiveCall> {
    const live = this.ctx.live;
    if (!live) throw E.voiceUnavailable('Live calls aren’t turned on.');
    const account = p.account;
    const now = this.ctx.clock();
    let g = await this.grants(p, now);
    let row = await this.row(p, now);
    if (voiceLeft(row, g).total <= 0) throw E.voiceAllowanceEnded();
    const n = this.underWay.get(account.id) ?? 0;
    if (n >= AT_ONCE) throw E.rateLimited(1, 'Too many calls at once. Try again in a moment.');
    this.underWay.set(account.id, n + 1);
    let freed = false;
    const free = () => {
      if (freed) return;
      freed = true;
      const left = (this.underWay.get(account.id) ?? 1) - 1;
      if (left > 0) this.underWay.set(account.id, left); else this.underWay.delete(account.id);
    };
    const t0 = Date.now();
    /** voice made and not yet written down; all of it; the last write, one at a time */
    let pending = 0;
    let total = 0;
    let writing: Promise<void> = Promise.resolve();
    const write = (): Promise<void> => {
      const ms = pending;
      pending = 0;
      writing = writing.then(async () => {
        // the grants are read again: a month may have turned, an hour may have been bought meanwhile
        g = await this.grants(p, this.ctx.clock());
        row = ms > 0 ? await this.charge(p, g, ms) : await this.row(p, this.ctx.clock());
      }).catch((e: unknown) => { pending += ms; this.ctx.log(`voice: a live call's count couldn’t be written: ${e instanceof Error ? e.message : String(e)}`); });
      return writing;
    };
    let session: LiveSession;
    try {
      session = await live.open(setup, events);
    } catch (e) {
      if (setup.voice && e instanceof SpeechError && e.kind === 'rejected') {
        this.ctx.log(`voice: ${live.name} refused the voice ${setup.voice}; opening in the server's own`);
        const { voice: _drop, ...fallback } = setup;
        try {
          session = await live.open(fallback, events);
        } catch (e2) {
          free();
          if (!(e2 instanceof SpeechError)) throw e2;
          this.ctx.log(`voice: ${live.name} couldn’t open a live call (${e2.kind}): ${e2.message}`);
          throw E.voiceUnavailable();
        }
      } else {
        free();
        if (!(e instanceof SpeechError)) throw e;
        this.ctx.log(`voice: ${live.name} couldn’t open a live call (${e.kind}): ${e.message}`);
        throw E.voiceUnavailable();
      }
    }
    let ended = false;
    return {
      session,
      allowance: () => this.view(row, g),
      add: (bytes, sampleRate) => {
        const ms = pcmMs(bytes, sampleRate);
        pending += ms;
        total += ms;
        const left = voiceLeft(row, g).total;
        if (pending >= left) { void write(); return false; }
        if (pending >= LIVE_CHECKPOINT_MS) void write();
        return true;
      },
      checkpoint: async () => { await write(); return this.view(row, g); },
      end: async (why) => {
        if (!ended) {
          ended = true;
          try { session.close(); } catch { /* already gone */ }
          await write();
          free();
          // one line per call: sizes and times, never a word of it
          this.ctx.log(`voice: live session on ${live.name} ended (${why}): ${Math.round(total)} ms of voice in ${Date.now() - t0} ms`);
        }
        return { durationMs: Math.round(total), allowance: this.view(row, g) };
      },
    };
  }

  /** `POST /v1/voice/warm`: a call is on: the voice gets ready for its next reading (nothing is counted) */
  async warm(p: VoicePayer, req: CloudVoiceWarmRequest): Promise<{ ok: true }> {
    const speech = this.ctx.speech;
    if (!speech?.warm) return { ok: true };
    const now = this.ctx.clock();
    if (voiceLeft(await this.row(p, now), await this.grants(p, now)).total > 0) speech.warm(req.language, req.voice);
    return { ok: true };
  }

  /** `POST /v1/voice/checkout`: a hosted checkout for one more hour (the same gateway and return page as a plan's) */
  async checkout(account: AccountRow): Promise<CloudVoiceCheckoutResponse> {
    if (!account.emailVerified) throw E.emailUnverified();
    await refuseLeaving(this.ctx, account.id);
    const now = this.ctx.clock();
    const order: PaymentRow = {
      id: newId('ord'), subscriptionId: null, ownerKind: 'account', ownerId: account.id, accountId: account.id, purpose: 'voice_hour', amount: this.ctx.config.VOICE_HOUR_HALALAS, currency: 'SAR',
      status: 'pending', providerTxnId: null, meta: { voiceSeconds: VOICE_HOUR_SECONDS }, createdAt: now, updatedAt: now,
    };
    await this.ctx.repo.payments.insert(order);
    const back = (status: 'success' | 'failure') => `${this.ctx.config.publicUrl}/checkout/return?order=${encodeURIComponent(order.id)}&status=${status}`;
    try {
      const s = await this.ctx.payments.createCheckout({
        orderId: order.id, amountHalalas: order.amount, currency: 'SAR', saveCard: false,
        customer: { name: account.name ?? account.email.split('@')[0]!, email: account.email, ...(account.phone ? { phone: account.phone } : {}) },
        successUrl: back('success'), failureUrl: back('failure'),
      });
      return { checkoutUrl: s.redirectUrl, sessionId: order.id };
    } catch (e) {
      await this.ctx.repo.payments.update(order.id, { status: 'declined', updatedAt: this.ctx.clock() });
      throw e;
    }
  }
}
