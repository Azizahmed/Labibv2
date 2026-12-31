/**
 * One account for Labib and Jadawel (docs/contracts/backend-api.md, "Jadawel"). When someone presses Connect, Jadawel
 * must know who they are without asking: this server signs a pass that says so, for the one sign-in request their Labib
 * started. Jadawel (`docs/LABIB_ACCOUNT.md` there) finds or makes their account and connects it.
 *
 * The pass is `v1.<payload>.<signature>` (Ed25519 over CONTEXT and the payload). It works once, for ten minutes, and
 * travels behind the `#` of an address, which no server and no log is sent. It is only ever made for the person's own
 * session, never for a computer's token: a computer's agents could sign in to Jadawel as its owner with one.
 */
import { createPrivateKey, randomBytes, sign, type KeyObject } from 'node:crypto';
import type { Ctx } from '../context';
import type { AccountRow } from '../db/tables';
import { E } from '../errors';

const CONTEXT = 'labib-jadawel-pass-v1\n';
const PASS_MS = 10 * 60_000;
/** what comes before the 32 secret bytes of an Ed25519 key in PKCS #8 */
const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const REQUEST_MAX = 4000;

export type JadawelLang = 'ar' | 'en';

export class JadawelService {
  private key: KeyObject | null;
  constructor(private ctx: Ctx) {
    const hex = ctx.config.JADAWEL_LINK_SECRET_HEX;
    this.key = hex ? createPrivateKey({ key: Buffer.concat([PKCS8, Buffer.from(hex, 'hex')]), format: 'der', type: 'pkcs8' }) : null;
  }

  get on(): boolean { return !!this.key; }
  private get home(): string { return new URL(this.ctx.config.JADAWEL_URL).origin; }

  private pass(account: AccountRow, lang: JadawelLang, challenge?: string): string {
    if (!this.key) throw E.notReady('Connecting Jadawel in one step isn’t set up here.');
    // Jadawel opens the account with this address: nobody may get there with one they only typed in
    if (!account.emailVerified) throw E.emailUnverified();
    const payload = Buffer.from(JSON.stringify({
      i: randomBytes(16).toString('base64url'), s: account.id, m: account.email, ...(account.name ? { n: account.name.slice(0, 150) } : {}),
      l: lang, ...(challenge ? { c: challenge } : {}), e: Math.floor((this.ctx.clock() + PASS_MS) / 1000),
    }));
    return `v1.${payload.toString('base64url')}.${sign(null, Buffer.concat([Buffer.from(CONTEXT), payload]), this.key).toString('base64url')}`;
  }

  /**
   * Jadawel's page that connects at once, for the sign-in page a computer of theirs is waiting on (`authorizeUrl`). Only
   * for a request that comes back to Labib: an app on this device, or one of this site's own pages.
   */
  connectPage(account: AccountRow, authorizeUrl: string, lang: JadawelLang): string {
    let request = '', challenge = '', back: URL | undefined;
    try {
      const u = new URL(authorizeUrl);
      if (u.origin === this.home && /^\/oauth\/authorize\/?$/.test(u.pathname) && u.search.length <= REQUEST_MAX) {
        request = u.search.slice(1);
        challenge = u.searchParams.getAll('code_challenge').length === 1 ? u.searchParams.get('code_challenge')! : '';
        back = new URL(u.searchParams.get('redirect_uri') ?? '');
      }
    } catch { /* not an address: refused below */ }
    const ours = !!back && !back.username && !back.password
      && ((back.protocol === 'http:' && LOOPBACK.has(back.hostname)) || back.origin === new URL(this.ctx.config.publicUrl).origin);
    if (!ours || !/^[\w-]{43}$/.test(challenge)) throw E.invalid('That isn’t a sign-in page of Jadawel that comes back to Labib.');
    return this.page({ pass: this.pass(account, lang, challenge), request: Buffer.from(request).toString('base64url') });
  }

  /** The sign-in page of Jadawel for a request as the phone's link carries it (its query, base64url); null: not one. It asks the person itself. */
  askPage(request: string): string | null {
    const query = /^[\w-]{1,6000}$/.test(request) ? Buffer.from(request, 'base64url').toString('utf8') : '';
    // only what a query may hold, so nothing of it lands anywhere else in the address
    return /^[\w.~%+&=:/!*'(),-]+$/.test(query) ? `${this.home}/oauth/authorize/?${query}` : null;
  }

  /** Jadawel's page that only signs them in, and goes on to `next` (a page of Jadawel's; it checks that itself). */
  signInPage(account: AccountRow, next: string, lang: JadawelLang): string {
    return this.page({ pass: this.pass(account, lang), next });
  }

  private page(values: Record<string, string>): string { return `${this.home}/labib#${new URLSearchParams(values)}`; }
}
