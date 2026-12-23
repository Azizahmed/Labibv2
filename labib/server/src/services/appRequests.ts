/**
 * "Send to my Labib apps" (@labib/bridge `requests.ts` has the whole exchange): a browser asks to sign in to an address,
 * the apps signed in to that address's account show the device and a code, and one of them says yes.
 *
 * What the requester learns about the address: nothing. The answer, its timing, the limits and the row are the same with
 * and without an account; a refusal reads as "waiting" until the request runs out. Only a yes changes what it hears.
 *
 * A request is good for three minutes, an approved one for two more, once: taking it is one step in the database, and a
 * wrong verifier uses it up. Its id is a secret of the requester and the account's own apps.
 */
import {
  REDEEM_TTL_MS, REQUEST_TTL_MS, type CreatedRequest, type PendingList, type PendingRequest, type RequestDevice,
} from '@labib/bridge';
import { computerIdFromBackendToken, type Ctx } from '../context';
import type { AccountRow, AppRequestRow } from '../db/tables';
import { E } from '../errors';
import { DAY, MINUTE, hmacHex, newToken, safeEqual, sha256b64url, sha256hex } from '../util';
import { parseIdentifier } from './auth';

/** per address: this many requests in a window, one every RESEND_MS */
const PER_WINDOW = 5;
const WINDOW_MS = 15 * MINUTE;
const RESEND_MS = 15_000;
/** another copy of this server may have taken the change: a held poll looks again this often */
const RECHECK_MS = 4_000;

export class AppRequestService {
  private waiting = new Map<string, Set<() => void>>();
  constructor(private ctx: Ctx) {}

  /* ------------------------------------------------ the browser's side */

  async create(raw: string, b: { challenge: string; publicKey: string; device: RequestDevice }): Promise<CreatedRequest> {
    const who = parseIdentifier(raw);
    if (!who) throw E.invalid('Enter an email address or a mobile number with its country code.');
    const now = this.ctx.clock();
    const subject = this.subject(who.value);
    await this.limit(subject, now);
    const known = who.kind === 'email' ? await this.ctx.repo.accounts.one({ email: who.value }) : await this.ctx.repo.accounts.one({ phone: who.value });
    // an email nobody proved may be another person's: the apps of whoever registered it could approve, and its owner's
    // browser would be signed in to a stranger's account. Such an account signs in with its password until it is proved
    const account = known && !known.deletedAt && !known.suspended && (who.kind === 'phone' || known.emailVerified) ? known.id : null;
    return this.insert('sign-in', subject, account, b, now);
  }

  /** a browser that is signed in asks the account's computers to connect to it */
  async connect(account: AccountRow, b: { challenge: string; publicKey: string; device: RequestDevice }): Promise<CreatedRequest> {
    const now = this.ctx.clock();
    const subject = this.subject(`connect:${account.id}`);
    await this.limit(subject, now);
    return this.insert('connect', subject, account.id, b, now);
  }

  private subject(value: string): string { return hmacHex(this.ctx.config.serverSecret, `app-request:${value}`); }

  private async limit(subject: string, now: number): Promise<void> {
    const recent = await this.ctx.repo.appRequests.find({ subject, createdAt: { gt: now - WINDOW_MS } }, { orderBy: ['createdAt', 'desc'] });
    if (recent[0] && now - recent[0].createdAt < RESEND_MS) throw E.rateLimited(Math.ceil((RESEND_MS - (now - recent[0].createdAt)) / 1000), 'Wait a few seconds before sending another request.');
    if (recent.length >= PER_WINDOW) throw E.rateLimited(Math.ceil((recent[recent.length - 1]!.createdAt + WINDOW_MS - now) / 1000), 'Too many sign-in requests. Try again in a few minutes.');
  }

  private async insert(kind: AppRequestRow['kind'], subject: string, accountId: string | null, b: { challenge: string; publicKey: string; device: RequestDevice }, now: number): Promise<CreatedRequest> {
    const id = newToken('ar');
    await this.ctx.repo.appRequests.insert({
      id: sha256hex(id), handle: newToken('arh'), kind, subject, accountId, challenge: b.challenge, publicKey: b.publicKey, device: b.device,
      status: 'waiting', sealed: null, createdAt: now, expiresAt: now + REQUEST_TTL_MS, answeredAt: null, usedAt: null,
    });
    if (accountId) this.wake(accountId);
    void this.ctx.repo.appRequests.deleteWhere({ createdAt: { lt: now - DAY } }).catch(() => undefined);
    return { id, expiresAt: now + REQUEST_TTL_MS, ttlSeconds: REQUEST_TTL_MS / 1000 };
  }

  async poll(id: string, waitS: number, signal?: AbortSignal): Promise<{ status: 'waiting' | 'approved' | 'refused' | 'ended'; expiresAt: number }> {
    const key = sha256hex(id);
    const read = async () => {
      const r = await this.ctx.repo.appRequests.get(key);
      const now = this.ctx.clock();
      if (!r || r.usedAt || r.status === 'cancelled') return { status: 'ended' as const, expiresAt: r?.expiresAt ?? now };
      if (r.expiresAt <= now) return { status: 'ended' as const, expiresAt: r.expiresAt };
      if (r.status === 'approved') return { status: 'approved' as const, expiresAt: r.expiresAt };
      // a signed-in browser may be told no; anyone else hears nothing until the request runs out
      if (r.status === 'refused' && r.kind === 'connect') return { status: 'refused' as const, expiresAt: r.expiresAt };
      return { status: 'waiting' as const, expiresAt: r.expiresAt };
    };
    return this.hold(key, waitS, read, (x) => x.status !== 'waiting', signal);
  }

  /** the browser takes what was approved: used from here on, whatever the verifier turns out to be */
  async redeem(id: string, verifier: string): Promise<{ kind: AppRequestRow['kind']; account: AccountRow; device: RequestDevice; sealed: string | null }> {
    const expired = () => E.unauthorized('That sign-in request has ended. Send a new one.');
    const r = await this.ctx.repo.takeAppRequest(sha256hex(id), this.ctx.clock());
    if (!r || !r.accountId) throw expired();
    if (!safeEqual(sha256b64url(verifier), r.challenge)) throw E.unauthorized('That sign-in isn’t the one this browser started.');
    const account = await this.ctx.repo.accounts.get(r.accountId);
    if (!account || account.deletedAt) throw expired();
    if (account.suspended) throw E.suspended('This account is suspended; contact support.');
    return { kind: r.kind, account, device: r.device, sealed: r.sealed };
  }

  /** only the browser that asked (it has the verifier) takes its request back; the answer never says whether there was one */
  async cancel(id: string, verifier: string): Promise<void> {
    const key = sha256hex(id);
    const r = await this.ctx.repo.appRequests.get(key);
    if (!r || !safeEqual(sha256b64url(verifier), r.challenge)) return;
    if (await this.ctx.repo.settleAppRequest(key, { status: 'cancelled', answeredAt: this.ctx.clock() }, this.ctx.clock())) { this.wake(key); if (r.accountId) this.wake(r.accountId); }
  }

  /* ------------------------------------------------- the apps' side */

  /** a person's own cloud computer answers for them (their phone is paired with it): never a team's, never one that is over */
  async accountOfComputer(bearer: string | null): Promise<string> {
    const id = bearer ? computerIdFromBackendToken(this.ctx, bearer) : null;
    const c = id ? await this.ctx.repo.computers.get(id) : undefined;
    if (!c || c.state === 'deleted' || c.state === 'suspended') throw E.unauthorized('Unknown computer.');
    if (c.ownerKind !== 'account') throw E.notFound();
    return c.ownerId;
  }

  async list(accountId: string, rev: string | undefined, waitS: number, signal?: AbortSignal): Promise<PendingList> {
    const read = async (): Promise<PendingList> => {
      const rows = await this.ctx.repo.appRequests.find({ accountId, status: 'waiting', expiresAt: { gt: this.ctx.clock() } }, { orderBy: ['createdAt', 'asc'], limit: 10 });
      const items = rows.map((r): PendingRequest => ({ id: r.handle, kind: r.kind, challenge: r.challenge, publicKey: r.publicKey, device: r.device, createdAt: r.createdAt, expiresAt: r.expiresAt }));
      return { items, rev: sha256hex(items.map((i) => i.id).join('\n')).slice(0, 16) };
    };
    return this.hold(accountId, rev === undefined ? 0 : waitS, read, (x) => x.rev !== rev, signal);
  }

  async answer(accountId: string, handle: string, approve: boolean, sealed: string | undefined): Promise<void> {
    const r = await this.ctx.repo.appRequests.one({ handle });
    const gone = () => E.notFound('This request has ended, or was answered already.');
    if (!r || r.accountId !== accountId) throw gone();
    if (approve && r.kind === 'connect' && !sealed) throw E.invalid('Only a computer can answer this.');
    const now = this.ctx.clock();
    const done = await this.ctx.repo.settleAppRequest(r.id, approve
      ? { status: 'approved', answeredAt: now, sealed: sealed ?? null, expiresAt: now + REDEEM_TTL_MS }
      : { status: 'refused', answeredAt: now }, now);
    if (!done) throw gone();
    this.wake(r.id);
    this.wake(accountId);
  }

  /* ------------------------------------------------------ held polls */

  private wake(key: string): void { for (const f of [...(this.waiting.get(key) ?? [])]) f(); }

  private async hold<T>(key: string, waitS: number, read: () => Promise<T>, done: (v: T) => boolean, signal?: AbortSignal): Promise<T> {
    const until = Date.now() + waitS * 1000;
    for (;;) {
      let nudged = false;
      let release: (() => void) | undefined;
      const f = () => { nudged = true; release?.(); };
      const set = this.waiting.get(key) ?? new Set<() => void>();
      this.waiting.set(key, set.add(f)); // before the read: a change between the two is not missed
      try {
        const v = await read();
        const left = until - Date.now();
        if (done(v) || left <= 0 || signal?.aborted) return v;
        if (!nudged) await new Promise<void>((resolve) => {
          release = resolve;
          const t = setTimeout(resolve, Math.min(left, RECHECK_MS));
          signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
        });
      } finally {
        set.delete(f);
        if (!set.size) this.waiting.delete(key);
      }
    }
  }
}
