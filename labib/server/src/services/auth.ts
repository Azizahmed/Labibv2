import type { CloudDevice } from '@appubot/protocol';
import { redirectMatches } from '../config';
import { RateLimiter } from '../http/ratelimit';
import type { Ctx } from '../context';
import { UniqueViolation } from '../db/table';
import type { AccountRow, SessionRow } from '../db/tables';
import { E } from '../errors';
import type { GoogleClaims } from '../adapters/google';
import { MailError } from '../adapters/messaging/mailer';
import { DAY, MINUTE, errMessage, hmacHex, newId, newOtpCode, newToken, openPayload, safeEqual, sha256b64url, sha256hex, signPayload } from '../util';
import { dummyHash, hashPassword, passwordProblem, PASSWORD_MIN, verifyPassword } from './passwords';

export const SESSION_TTL_MS = 90 * DAY;
export const OTP_TTL_MS = 10 * MINUTE;
export const OTP_MAX_ATTEMPTS = 5;
/** at most this many codes to one address in a window, and one every RESEND_MS */
const OTP_PER_WINDOW = 5;
const OTP_WINDOW_MS = 15 * MINUTE;
/** and at most this many in a day, so nobody's mailbox can be filled from here */
const OTP_PER_DAY = 20;
/** reset links to one address in an hour, whether or not it has an account */
const RESETS_PER_HOUR = 3;
const RESEND_MS = 30_000;
const GRANT_TTL_MS = 5 * MINUTE;
export const RESET_TTL_MS = 30 * MINUTE;

const WEAK: Record<'short' | 'long' | 'common', string> = {
  short: `Use at least ${PASSWORD_MIN} characters.`,
  long: 'That password is too long.',
  common: 'That password is too easy to guess. Choose another.',
};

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
  private resetLimit: RateLimiter;
  constructor(private ctx: Ctx) { this.resetLimit = new RateLimiter(RESETS_PER_HOUR, 60 * MINUTE, ctx.clock); }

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
  requestOtp(raw: string): Promise<{ sent: true; ttlSeconds: number }> { return this.sendCode(raw); }

  /** `later`: the answer doesn't wait for the email (nor fail with it) */
  private async sendCode(raw: string, purpose?: 'verify', later = false): Promise<{ sent: true; ttlSeconds: number }> {
    const id = parseIdentifier(raw);
    if (!id) throw E.invalid('Enter an email address or a mobile number with its country code.');
    if (id.kind === 'phone' && this.ctx.config.otpEmailOnly) throw E.invalid('Codes go by email only. Enter your email address.');
    const now = this.ctx.clock();
    const day = await this.ctx.repo.otps.find({ identifier: id.value, createdAt: { gt: now - DAY } }, { orderBy: ['createdAt', 'desc'] });
    const recent = day.filter((o) => o.createdAt > now - OTP_WINDOW_MS);
    if (recent[0] && now - recent[0].createdAt < RESEND_MS) throw E.rateLimited(Math.ceil((RESEND_MS - (now - recent[0].createdAt)) / 1000), 'Wait a few seconds before asking for another code.');
    if (recent.length >= OTP_PER_WINDOW) throw E.rateLimited(Math.ceil((recent[recent.length - 1]!.createdAt + OTP_WINDOW_MS - now) / 1000), 'Too many codes asked for. Try again in a few minutes.');
    if (day.length >= OTP_PER_DAY) throw E.rateLimited(Math.ceil((day[OTP_PER_DAY - 1]!.createdAt + DAY - now) / 1000), 'Too many codes asked for today. Try again tomorrow.');
    const known = id.kind === 'email' ? await this.ctx.repo.accounts.one({ email: id.value }) : await this.ctx.repo.accounts.one({ phone: id.value });
    const code = newOtpCode();
    const otpId = newId('otp');
    await this.ctx.repo.otps.insert({
      id: otpId, identifier: id.value, channel: id.kind === 'email' ? 'email' : 'sms', codeHash: this.codeHash(id.value, code), createdAt: now, expiresAt: now + OTP_TTL_MS, attempts: 0, consumedAt: null,
    });
    // a phone nobody has gets a challenge row (so the timing and the limits are the same) but no message
    if (known || id.kind === 'email') {
      const going = this.ctx.messenger.sendOtp({ channel: id.kind === 'email' ? 'email' : 'sms', to: id.value, code, ttlMinutes: OTP_TTL_MS / MINUTE, ...(purpose ? { purpose } : {}) }).catch(async (e) => {
        this.ctx.log(`one-time code not sent: ${errMessage(e)}`);
        // the apps say a code is waiting while one is (`confirmEmailOf`): not this one. It still counts for the limits
        if (purpose === 'verify') await this.ctx.repo.consumeOtp(otpId, this.ctx.clock());
        if (e instanceof MailError && e.suppressed) {
          // the address's mail came back before. Said to the person signed in with it; asked from outside, nothing is: that
          // Labib has written there already would tell a stranger about it
          if (purpose === 'verify') throw E.undeliverable(this.ctx.config.SUPPORT_EMAIL);
          return;
        }
        throw E.providerError('The code couldn’t be sent. Try again in a minute.');
      });
      if (later) void going.catch(() => undefined); else await going;
    }
    return { sent: true, ttlSeconds: OTP_TTL_MS / 1000 };
  }

  /** the right code for an address, used up; anything else is refused */
  private async takeCode(raw: string, code: string): Promise<Identifier> {
    const id = parseIdentifier(raw);
    if (!id || !/^\d{6}$/.test(code.trim())) throw E.badCode();
    const now = this.ctx.clock();
    const open = (await this.ctx.repo.otps.find({ identifier: id.value, consumedAt: null, expiresAt: { gt: now } }, { orderBy: ['createdAt', 'desc'] }))[0];
    // the attempt is counted before the code is compared, in one step in the database: parallel guesses can't share a count
    const taken = open ? await this.ctx.repo.takeOtpAttempt(open.id, OTP_MAX_ATTEMPTS) : undefined;
    if (!open || !taken) throw E.oldCode();
    const ok = safeEqual(open.codeHash, this.codeHash(id.value, code.trim()));
    if (!ok) throw E.badCode();
    // used once: of two right guesses at the same moment only one signs in
    if (!(await this.ctx.repo.consumeOtp(open.id, now))) throw E.oldCode();
    return id;
  }

  /**
   * Check a code; the right one signs the person in (a new email makes the account) and is used up. The code proves an
   * email its account never had proved: that account is theirs from here on (`takeOver`).
   */
  async verifyOtp(raw: string, code: string): Promise<AccountRow> {
    const id = await this.takeCode(raw, code);
    const now = this.ctx.clock();
    let account = id.kind === 'email' ? await this.ctx.repo.accounts.one({ email: id.value }) : await this.ctx.repo.accounts.one({ phone: id.value });
    if (!account) {
      if (id.kind !== 'email') throw E.badCode();
      if (!this.ctx.config.SIGNUPS_OPEN) throw E.signupsClosed();
      const row: AccountRow = { id: newId('acc'), email: id.value, phone: null, name: null, createdAt: now, emailVerified: true, timeZone: null, locale: null, suspended: false, deletedAt: null };
      try { account = await this.ctx.repo.accounts.insert(row); } catch (e) {
        if (!(e instanceof UniqueViolation)) throw e;
        account = await this.ctx.repo.accounts.one({ email: id.value });
      }
    }
    if (!account || account.deletedAt) throw E.unauthorized('This account is closed.');
    if (account.suspended) throw E.suspended('This account is suspended; contact support.');
    return id.kind === 'email' && !account.emailVerified ? this.takeOver(account, 'code') : account;
  }

  /* ------------------------------------------------- whose email it is */

  /** every way in that is open now: sessions, and grants on their way back to an app */
  private async endSessions(accountId: string): Promise<void> {
    const now = this.ctx.clock();
    await this.ctx.repo.grants.deleteWhere({ accountId, usedAt: null });
    for (const s of await this.ctx.repo.sessions.find({ accountId, revokedAt: null })) await this.ctx.repo.sessions.update(s.id, { revokedAt: now });
  }

  /**
   * Someone just proved the email of an account made without proving it (Google, or a code sent there). Whoever chose its
   * password couldn't, so the password goes and every session ends; the account is the email's owner's.
   */
  private async takeOver(account: AccountRow, by: 'google' | 'code'): Promise<AccountRow> {
    await this.ctx.repo.passwords.delete(account.id);
    await this.endSessions(account.id);
    this.ctx.log(`${by}: account ${account.id} linked by its verified email; its unverified password and sessions were removed`);
    return (await this.ctx.repo.accounts.update(account.id, { emailVerified: true }))!;
  }

  /** `POST /v1/account/verify-email/request`: a code to the signed-in account's own email; `password`: confirming asks for it too */
  async requestEmailCode(account: AccountRow): Promise<{ sent: boolean; emailVerified: boolean; ttlSeconds: number; waitSeconds: number; password: boolean }> {
    if (account.emailVerified) return { sent: false, emailVerified: true, ttlSeconds: 0, waitSeconds: 0, password: false };
    if (!this.ctx.config.verifyByCode) throw E.notFound('This server can’t send a code. Sign in with Google to confirm your email.');
    const r = await this.sendCode(account.email, 'verify');
    return { ...r, emailVerified: false, waitSeconds: RESEND_MS / 1000, password: !!(await this.ctx.repo.passwords.get(account.id)) };
  }

  /**
   * `POST /v1/account/verify-email`: the code confirms the signed-in account's email; it keeps its password and sessions.
   * That is why an account with a password asks for it here: being signed in is not enough. Someone can register another
   * person's email and get them signed in to that account (a billing link, an approved browser); their code alone would
   * then confirm an account whose password a stranger holds. Without the password, a code at sign-in takes it over instead.
   */
  async verifyEmail(account: AccountRow, code: string, password?: string | null): Promise<AccountRow> {
    if (account.emailVerified) return account;
    const pw = await this.ctx.repo.passwords.get(account.id);
    // before the code, so a mistyped password doesn't use it up
    if (pw && !(password && (await verifyPassword(password, pw.hash)))) throw E.passwordNeeded();
    await this.takeCode(account.email, code);
    this.ctx.log(`code: account ${account.id} confirmed its email`);
    return (await this.ctx.repo.accounts.update(account.id, { emailVerified: true }))!;
  }

  /* -------------------------------------------- email and password (docs: #31, the owner's decision) */

  private email(raw: string): string {
    const id = parseIdentifier(raw);
    if (!id || id.kind !== 'email') throw E.badEmail();
    return id.value;
  }
  private check(account: AccountRow): AccountRow {
    if (account.deletedAt) throw E.badCredentials();
    if (account.suspended) throw E.suspended('This account is suspended; contact support.');
    return account;
  }

  /**
   * Sign in with an email and a password. A wrong email and a wrong password get the same answer, after the same work
   * (an email with no password is checked against a dummy hash).
   */
  async signInPassword(rawEmail: string, password: string): Promise<AccountRow> {
    const email = this.email(rawEmail);
    const account = await this.ctx.repo.accounts.one({ email });
    const row = account ? await this.ctx.repo.passwords.get(account.id) : undefined;
    const ok = await verifyPassword(password, row?.hash ?? (await dummyHash()));
    if (!account || !row || !ok) throw E.badCredentials();
    return this.check(account);
  }

  /**
   * A new account with an email and a password. Its email is only a claim until it is proved: `verifyEmail` confirms it,
   * and its owner arriving by Google or an emailed code takes the account over (`takeOver`). Until then nothing meant for
   * that address reaches the account. An email that has an account already is a sign-in: the right password signs in,
   * any other gets the sign-in's answer. A new account's address gets its code at once, unless `mayMail` says no; an
   * email that doesn't go out never fails the sign-up.
   */
  async signUpPassword(rawEmail: string, password: string, name?: string | null, mayMail: () => boolean = () => true): Promise<AccountRow> {
    const email = this.email(rawEmail);
    if (!this.ctx.config.SIGNUPS_OPEN) throw E.signupsClosed();
    const weak = passwordProblem(password, email);
    if (weak) throw E.weakPassword(WEAK[weak]);
    if (await this.ctx.repo.accounts.one({ email })) return this.signInPassword(email, password);
    const now = this.ctx.clock();
    const row: AccountRow = { id: newId('acc'), email, phone: null, name: name?.trim().slice(0, 120) || null, createdAt: now, emailVerified: false, timeZone: null, locale: null, suspended: false, deletedAt: null };
    const hash = await hashPassword(password);
    try { await this.ctx.repo.accounts.insert(row); } catch (e) {
      if (e instanceof UniqueViolation) return this.signInPassword(email, password);
      throw e;
    }
    await this.ctx.repo.passwords.insert({ id: row.id, hash, updatedAt: now });
    if (this.ctx.config.verifyByCode && mayMail()) await this.sendCode(email, 'verify', true).catch((e) => this.ctx.log(`account ${row.id}: no code at sign-up: ${errMessage(e)}`));
    return row;
  }

  /**
   * Google said who this is. Its account id finds the account it signed in before; otherwise its verified email finds an
   * account with that email, which is linked to it; otherwise a new account is made (sign-ups open). An account whose
   * email was never verified (made with a password) has its password removed and its sessions ended when Google links
   * it: whoever chose that password couldn't prove the email, and Google's owner just did.
   */
  async googleSignIn(c: GoogleClaims): Promise<AccountRow> {
    if (!c.emailVerified) throw E.unauthorized('Your Google account’s email isn’t verified.');
    const now = this.ctx.clock();
    const idRow = await this.ctx.repo.identities.get(`google:${c.sub}`);
    if (idRow) {
      const a = await this.ctx.repo.accounts.get(idRow.accountId);
      if (a && !a.deletedAt) return this.check(a);
    }
    const email = c.email.toLowerCase();
    let account = await this.ctx.repo.accounts.one({ email });
    if (account && account.deletedAt) throw E.unauthorized('This account is closed.');
    if (!account) {
      if (!this.ctx.config.SIGNUPS_OPEN) throw E.signupsClosed();
      const row: AccountRow = { id: newId('acc'), email, phone: null, name: c.name, createdAt: now, emailVerified: true, timeZone: null, locale: null, suspended: false, deletedAt: null };
      try { account = await this.ctx.repo.accounts.insert(row); } catch (e) {
        if (!(e instanceof UniqueViolation)) throw e;
        account = (await this.ctx.repo.accounts.one({ email }))!;
      }
    } else if (!account.emailVerified) {
      account = await this.takeOver(account, 'google');
    }
    if (idRow) await this.ctx.repo.identities.delete(idRow.id);
    await this.ctx.repo.identities.insert({ id: `google:${c.sub}`, accountId: account.id, provider: 'google', subject: c.sub, email, createdAt: now }).catch((e) => { if (!(e instanceof UniqueViolation)) throw e; });
    return this.check(account);
  }

  /**
   * Forgot the password: with a reset mailer, a link (signed, 30 minutes, good once: it names the hash it replaces) goes to
   * an email that has an account; nothing is said either way: not by the answer, by how long it takes (the email is sent
   * after it), or by the limit, which counts every address asked for. Without a mailer, the page points to support.
   */
  async requestPasswordReset(rawEmail: string, linkBase: string): Promise<void> {
    const email = this.email(rawEmail);
    if (!this.ctx.resetMailer.configured) return;
    const gate = this.resetLimit.hit(email);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter, 'Too many reset links asked for. Try again later.');
    const account = await this.ctx.repo.accounts.one({ email });
    if (!account || account.deletedAt) return;
    const pw = await this.ctx.repo.passwords.get(account.id);
    const t = signPayload(this.ctx.config.serverSecret, { k: 'reset', a: account.id, h: pw ? sha256hex(pw.hash).slice(0, 16) : '', e: this.ctx.clock() + RESET_TTL_MS });
    void this.ctx.resetMailer.sendReset({ to: email, link: `${linkBase}/reset-password?t=${encodeURIComponent(t)}`, ttlMinutes: RESET_TTL_MS / MINUTE }).catch((e) => this.ctx.log(`reset mail failed for ${account.id}: ${errMessage(e)}`));
  }

  /** a reset link's new password: the link must be fresh and unused; every session of the account ends */
  async resetPassword(token: string, password: string): Promise<AccountRow> {
    const p = openPayload<{ k: string; a: string; h: string; e: number }>(this.ctx.config.serverSecret, token);
    const bad = () => E.unauthorized('This reset link has expired or was used. Ask for a new one.');
    if (!p || p.k !== 'reset' || p.e < this.ctx.clock()) throw bad();
    const account = await this.ctx.repo.accounts.get(p.a);
    if (!account || account.deletedAt) throw bad();
    const pw = await this.ctx.repo.passwords.get(account.id);
    if ((pw ? sha256hex(pw.hash).slice(0, 16) : '') !== p.h) throw bad();
    const weak = passwordProblem(password, account.email);
    if (weak) throw E.weakPassword(WEAK[weak]);
    const now = this.ctx.clock();
    const hash = await hashPassword(password);
    if (pw) await this.ctx.repo.passwords.update(account.id, { hash, updatedAt: now });
    else await this.ctx.repo.passwords.insert({ id: account.id, hash, updatedAt: now });
    await this.endSessions(account.id);
    // the link went to this email, or an operator gave it to someone they know: it is proved now
    return (await this.ctx.repo.accounts.update(account.id, { emailVerified: true }))!;
  }

  /** Change password for a signed-in account: checks current password when one is set, validates strength, updates hash. */
  async changePassword(accountId: string, currentPassword: string | undefined, newPassword: string): Promise<void> {
    const account = await this.ctx.repo.accounts.get(accountId);
    if (!account || account.deletedAt) throw E.unauthorized('This account is closed.');
    const pw = await this.ctx.repo.passwords.get(account.id);
    if (pw) {
      if (!currentPassword) throw E.unauthorized('Current password is required.');
      const ok = await verifyPassword(currentPassword, pw.hash);
      if (!ok) throw E.unauthorized('Current password is incorrect.');
    }
    const weak = passwordProblem(newPassword, account.email);
    if (weak) throw E.weakPassword(WEAK[weak]);
    const now = this.ctx.clock();
    const hash = await hashPassword(newPassword);
    if (pw) await this.ctx.repo.passwords.update(account.id, { hash, updatedAt: now });
    else await this.ctx.repo.passwords.insert({ id: account.id, hash, updatedAt: now });
  }

  /** Set a new password after proving ownership via one-time code (dev OTP mode only), revoking older sessions. */
  async setPasswordAfterOtp(accountId: string, newPassword: string): Promise<void> {
    const account = await this.ctx.repo.accounts.get(accountId);
    if (!account || account.deletedAt) throw E.unauthorized('This account is closed.');
    const weak = passwordProblem(newPassword, account.email);
    if (weak) throw E.weakPassword(WEAK[weak]);
    const now = this.ctx.clock();
    const hash = await hashPassword(newPassword);
    const pw = await this.ctx.repo.passwords.get(account.id);
    if (pw) await this.ctx.repo.passwords.update(account.id, { hash, updatedAt: now });
    else await this.ctx.repo.passwords.insert({ id: account.id, hash, updatedAt: now });
    await this.endSessions(account.id);
  }

  /** Update display name and/or mobile number on a signed-in account. */
  async updateProfile(accountId: string, patch: { name?: string | null; phone?: string | null }): Promise<AccountRow> {
    const account = await this.ctx.repo.accounts.get(accountId);
    if (!account || account.deletedAt) throw E.unauthorized('This account is closed.');
    const next: Partial<AccountRow> = {};
    if (patch.name !== undefined) next.name = patch.name?.trim().slice(0, 120) || null;
    if (patch.phone !== undefined) {
      if (!patch.phone || !patch.phone.trim()) {
        next.phone = null;
      } else {
        const id = parseIdentifier(patch.phone);
        if (!id || id.kind !== 'phone') throw E.invalid('Enter a mobile number with its country code (or Saudi 05xxxxxxxx).');
        const taken = await this.ctx.repo.accounts.one({ phone: id.value });
        if (taken && taken.id !== accountId) throw E.conflict('That number belongs to another account.');
        next.phone = id.value;
      }
    }
    if (!Object.keys(next).length) return account;
    return (await this.ctx.repo.accounts.update(accountId, next))!;
  }

  /**
   * An account made by an operator for someone who has none yet (the admin website, a free plan): no password and nothing
   * proved, so nobody can sign in to it until its person sets a password from the link the operator passes on
   * (`createResetLink`), or signs in with that email's Google account. Not held back by SIGNUPS_OPEN: this is the owner's own invite.
   */
  async makeAccount(rawEmail: string, name?: string | null): Promise<AccountRow> {
    const row: AccountRow = { id: newId('acc'), email: this.email(rawEmail), phone: null, name: name?.trim().slice(0, 120) || null, createdAt: this.ctx.clock(), emailVerified: false, timeZone: null, locale: null, suspended: false, deletedAt: null };
    try { return await this.ctx.repo.accounts.insert(row); } catch (e) {
      if (e instanceof UniqueViolation) throw E.conflict('That email got an account a moment ago. Search for it and try again.');
      throw e;
    }
  }
  /** the account behind an email as a person types it, if there is one */
  findByEmail(rawEmail: string): Promise<AccountRow | undefined> { return this.ctx.repo.accounts.one({ email: this.email(rawEmail) }); }

  /** Operator-generated 30-minute signed password reset link for any customer account. */
  async createResetLink(accountId: string, linkBase: string): Promise<{ url: string; expiresAt: number }> {
    const account = await this.ctx.repo.accounts.get(accountId);
    if (!account || account.deletedAt) throw E.notFound('Account not found.');
    const pw = await this.ctx.repo.passwords.get(account.id);
    const expiresAt = this.ctx.clock() + RESET_TTL_MS;
    const t = signPayload(this.ctx.config.serverSecret, { k: 'reset', a: account.id, h: pw ? sha256hex(pw.hash).slice(0, 16) : '', e: expiresAt });
    return { url: `${linkBase.replace(/\/+$/, '')}/reset-password?t=${encodeURIComponent(t)}`, expiresAt };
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
