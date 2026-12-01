import type { CloudDevice } from '@appubot/protocol';
import { redirectMatches } from '../config';
import type { Ctx } from '../context';
import { UniqueViolation } from '../db/table';
import type { AccountRow, SessionRow } from '../db/tables';
import { E } from '../errors';
import { DAY, MINUTE, hmacHex, newId, newOtpCode, newToken, safeEqual, sha256b64url, sha256hex } from '../util';

export const SESSION_TTL_MS = 90 * DAY;
export const OTP_TTL_MS = 10 * MINUTE;
const OTP_MAX_ATTEMPTS = 5;
/** at most this many codes to one address in a window, and one every RESEND_MS */
const OTP_PER_WINDOW = 5;
const OTP_WINDOW_MS = 15 * MINUTE;
const RESEND_MS = 30_000;
const GRANT_TTL_MS = 5 * MINUTE;

export interface Identifier { kind: 'email' | 'phone'; value: string }

/** An email (lower-cased) or a phone number (digits with a country code, `+` first; a Saudi local 05… becomes +9665…). */
export function parseIdentifier(raw: string): Identifier | null {
  const s = raw.trim();
  if (s.includes('@')) {
    const v = s.toLowerCase();
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) && v.length <= 254 ? { kind: 'email', value: v } : null;
  }
  let d = s.replace(/[\s\-().]/g, '');
  if (d.startsWith('00')) d = `+${d.slice(2)}`;
  if (/^05\d{8}$/.test(d)) d = `+966${d.slice(1)}`;
  else if (/^5\d{8}$/.test(d)) d = `+966${d}`;
  else if (/^966\d{9}$/.test(d)) d = `+${d}`;
  return /^\+\d{8,15}$/.test(d) ? { kind: 'phone', value: d } : null;
}

export class AuthService {
  constructor(private ctx: Ctx) {}

  private codeHash(identifier: string, code: string): string { return hmacHex(this.ctx.config.serverSecret, `otp:${identifier}:${code}`); }

  /** Is `redirect` a place a sign-in may return to (the app's deep link; outside production one Expo dev host)? */
  redirectAllowed(redirect: string): boolean {
    return redirectMatches(this.ctx.config.allowedRedirects, redirect);
  }

  /**
   * Send a one-time code. The answer never says whether the address has an account (no way to probe for customers);
   * a phone number that no account has simply gets nothing: an account is born from an email. With sign-ups closed a
   * new email still gets its code, and only the person who proves it with that code is told sign-ups are closed.
   */
  async requestOtp(raw: string): Promise<{ sent: true; ttlSeconds: number }> {
    const id = parseIdentifier(raw);
    if (!id) throw E.invalid('Enter an email address or a mobile number with its country code.');
    const now = this.ctx.clock();
    const recent = await this.ctx.repo.otps.find({ identifier: id.value, createdAt: { gt: now - OTP_WINDOW_MS } }, { orderBy: ['createdAt', 'desc'] });
    if (recent[0] && now - recent[0].createdAt < RESEND_MS) throw E.rateLimited(Math.ceil((RESEND_MS - (now - recent[0].createdAt)) / 1000), 'Wait a few seconds before asking for another code.');
    if (recent.length >= OTP_PER_WINDOW) throw E.rateLimited(Math.ceil((recent[recent.length - 1]!.createdAt + OTP_WINDOW_MS - now) / 1000), 'Too many codes asked for. Try again in a few minutes.');
    const known = id.kind === 'email' ? await this.ctx.repo.accounts.one({ email: id.value }) : await this.ctx.repo.accounts.one({ phone: id.value });
    const code = newOtpCode();
    await this.ctx.repo.otps.insert({
      id: newId('otp'), identifier: id.value, channel: id.kind === 'email' ? 'email' : 'sms', codeHash: this.codeHash(id.value, code), createdAt: now, expiresAt: now + OTP_TTL_MS, attempts: 0, consumedAt: null,
    });
    // a phone nobody has gets a challenge row (so the timing and the limits are the same) but no message
    if (known || id.kind === 'email') await this.ctx.messenger.sendOtp({ channel: id.kind === 'email' ? 'email' : 'sms', to: id.value, code, ttlMinutes: OTP_TTL_MS / MINUTE });
    return { sent: true, ttlSeconds: OTP_TTL_MS / 1000 };
  }

  /** Check a code; the right one signs the person in (a new email makes the account) and is used up. */
  async verifyOtp(raw: string, code: string): Promise<AccountRow> {
    const id = parseIdentifier(raw);
    if (!id || !/^\d{6}$/.test(code.trim())) throw E.invalid('That code isn’t right.');
    const now = this.ctx.clock();
    const open = (await this.ctx.repo.otps.find({ identifier: id.value, consumedAt: null, expiresAt: { gt: now } }, { orderBy: ['createdAt', 'desc'] }))[0];
    // the attempt is counted before the code is compared, in one step in the database: parallel guesses can't share a count
    const taken = open ? await this.ctx.repo.takeOtpAttempt(open.id, OTP_MAX_ATTEMPTS) : undefined;
    if (!open || !taken) throw E.invalid('That code has expired. Ask for a new one.');
    const ok = safeEqual(open.codeHash, this.codeHash(id.value, code.trim()));
    if (!ok) throw E.invalid('That code isn’t right.');
    // used once: of two right guesses at the same moment only one signs in
    if (!(await this.ctx.repo.consumeOtp(open.id, now))) throw E.invalid('That code has expired. Ask for a new one.');
    let account = id.kind === 'email' ? await this.ctx.repo.accounts.one({ email: id.value }) : await this.ctx.repo.accounts.one({ phone: id.value });
    if (!account) {
      if (id.kind !== 'email') throw E.invalid('That code isn’t right.');
      if (!this.ctx.config.SIGNUPS_OPEN) throw E.signupsClosed();
      const row: AccountRow = { id: newId('acc'), email: id.value, phone: null, name: null, createdAt: now, emailVerified: true, timeZone: null, locale: null, suspended: false, deletedAt: null };
      try { account = await this.ctx.repo.accounts.insert(row); } catch (e) {
        if (!(e instanceof UniqueViolation)) throw e;
        account = await this.ctx.repo.accounts.one({ email: id.value });
      }
    }
    if (!account || account.deletedAt) throw E.unauthorized('This account is closed.');
    if (account.suspended) throw E.suspended('This account is suspended; contact support.');
    return account;
  }

  /** attach a verified phone number to an account (a later sign-in by SMS): the number is proved by a code sent to it */
  async addPhone(accountId: string, raw: string): Promise<void> {
    const id = parseIdentifier(raw);
    if (!id || id.kind !== 'phone') throw E.invalid('Enter a mobile number with its country code.');
    const taken = await this.ctx.repo.accounts.one({ phone: id.value });
    if (taken && taken.id !== accountId) throw E.conflict('That number belongs to another account.');
    await this.ctx.repo.accounts.update(accountId, { phone: id.value });
  }

  /* --------------------------------------------------- the browser round trip (PKCE) */

  /** A one-time code for the app: bound to the page's PKCE challenge and state, good for five minutes, once. */
  async issueGrant(accountId: string, p: { challenge: string; state: string; redirect: string }): Promise<{ code: string; redirectUrl: string }> {
    if (!this.redirectAllowed(p.redirect)) throw E.invalid('That return address isn’t one this service sends people back to.');
    const code = newToken('grant');
    const now = this.ctx.clock();
    await this.ctx.repo.grants.insert({ id: sha256hex(code), accountId, challenge: p.challenge, state: p.state, redirect: p.redirect, createdAt: now, expiresAt: now + GRANT_TTL_MS, usedAt: null });
    const u = `${p.redirect}${p.redirect.includes('?') ? '&' : '?'}code=${encodeURIComponent(code)}&state=${encodeURIComponent(p.state)}`;
    return { code, redirectUrl: u };
  }

  async redeemGrant(code: string, verifier: string, device: CloudDevice): Promise<{ token: string; account: AccountRow; session: SessionRow }> {
    const g = await this.ctx.repo.grants.get(sha256hex(code));
    const now = this.ctx.clock();
    if (!g || g.usedAt || g.expiresAt <= now) throw E.unauthorized('That sign-in has expired. Start it again.');
    // used before anything else is checked: a wrong verifier burns the code too
    await this.ctx.repo.grants.update(g.id, { usedAt: now });
    if (!safeEqual(sha256b64url(verifier), g.challenge)) throw E.unauthorized('That sign-in isn’t the one this computer started.');
    const account = await this.ctx.repo.accounts.get(g.accountId);
    if (!account || account.deletedAt) throw E.unauthorized('This account is closed.');
    return this.createSession(account, device);
  }

  /* --------------------------------------------------------------- sessions */

  async createSession(account: AccountRow, device: CloudDevice): Promise<{ token: string; account: AccountRow; session: SessionRow }> {
    const token = newToken('cs');
    const now = this.ctx.clock();
    const session = await this.ctx.repo.sessions.insert({ id: sha256hex(token), accountId: account.id, deviceName: device.name, devicePlatform: device.platform, createdAt: now, expiresAt: now + SESSION_TTL_MS, revokedAt: null, lastSeenAt: now });
    return { token, account, session };
  }

  /** The account a bearer token belongs to, or a 401. Touches `lastSeenAt` (at most once a minute). */
  async authenticate(token: string | null | undefined): Promise<{ account: AccountRow; session: SessionRow }> {
    if (!token || !token.startsWith('cs_')) throw E.unauthorized();
    const session = await this.ctx.repo.sessions.get(sha256hex(token));
    const now = this.ctx.clock();
    if (!session || session.revokedAt || session.expiresAt <= now) throw E.unauthorized('Your session ended.');
    const account = await this.ctx.repo.accounts.get(session.accountId);
    if (!account || account.deletedAt) throw E.unauthorized('Your session ended.');
    if (account.suspended) throw E.suspended('This account is suspended; contact support.');
    if (now - session.lastSeenAt > MINUTE) await this.ctx.repo.sessions.update(session.id, { lastSeenAt: now });
    return { account, session };
  }

  async signOut(token: string): Promise<void> {
    const s = await this.ctx.repo.sessions.get(sha256hex(token));
    if (s && !s.revokedAt) await this.ctx.repo.sessions.update(s.id, { revokedAt: this.ctx.clock() });
  }
}
