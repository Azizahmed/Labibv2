import { E } from '../errors';

/**
 * Sign in with Google: OAuth 2.0 / OpenID Connect, authorization code with PKCE (https://developers.google.com/identity/openid-connect/openid-connect).
 * The client id and secret come from GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET; without them the button isn't shown.
 */
export interface GoogleClaims { sub: string; email: string; emailVerified: boolean; name: string | null }
export interface GoogleAuthorize { state: string; nonce: string; codeChallenge: string; redirectUri: string }
export interface GoogleOAuth {
  /** where the browser goes to sign in with Google */
  authorizeUrl(p: GoogleAuthorize): string;
  /** the code Google sent back, swapped for the person's verified claims (checked: issuer, audience, expiry, nonce) */
  exchange(p: { code: string; codeVerifier: string; redirectUri: string; nonce: string }): Promise<GoogleClaims>;
}

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

/** the ID token's claims, checked as OpenID Connect Core 3.1.3.7 asks; the token came straight from Google over TLS, so its TLS stands for the signature (3.1.3.7 item 6) */
export function checkIdToken(idToken: string, o: { clientId: string; nonce: string; now: number }): GoogleClaims {
  const part = idToken.split('.')[1];
  let c: Record<string, unknown>;
  try { c = JSON.parse(Buffer.from(part ?? '', 'base64url').toString('utf8')) as Record<string, unknown>; } catch { throw E.unauthorized('Google’s answer couldn’t be read.'); }
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!ISSUERS.includes(String(c.iss))) throw E.unauthorized('That sign-in isn’t from Google.');
  if (!aud.includes(o.clientId) || (aud.length > 1 && c.azp !== o.clientId)) throw E.unauthorized('That sign-in was for another app.');
  if (typeof c.exp !== 'number' || c.exp * 1000 < o.now) throw E.unauthorized('That sign-in expired. Try again.');
  if (c.nonce !== o.nonce) throw E.unauthorized('That sign-in isn’t the one this page started.');
  if (typeof c.sub !== 'string' || !c.sub || typeof c.email !== 'string') throw E.unauthorized('Google gave no account.');
  return { sub: c.sub, email: c.email.toLowerCase(), emailVerified: c.email_verified === true || c.email_verified === 'true', name: typeof c.name === 'string' ? c.name.slice(0, 120) : null };
}

export class GoogleOidc implements GoogleOAuth {
  constructor(private o: { clientId: string; clientSecret: string; now?: () => number; fetch?: typeof fetch }) {}

  authorizeUrl(p: GoogleAuthorize): string {
    const q = new URLSearchParams({
      client_id: this.o.clientId, redirect_uri: p.redirectUri, response_type: 'code', scope: 'openid email profile',
      state: p.state, nonce: p.nonce, code_challenge: p.codeChallenge, code_challenge_method: 'S256', prompt: 'select_account',
    });
    return `${AUTH}?${q}`;
  }

  async exchange(p: { code: string; codeVerifier: string; redirectUri: string; nonce: string }): Promise<GoogleClaims> {
    const f = this.o.fetch ?? fetch;
    let res: Response;
    try {
      res = await f(TOKEN, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15_000),
        body: new URLSearchParams({ code: p.code, client_id: this.o.clientId, client_secret: this.o.clientSecret, redirect_uri: p.redirectUri, grant_type: 'authorization_code', code_verifier: p.codeVerifier }),
      });
    } catch { throw E.providerError('Google didn’t answer.'); }
    const j = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
    if (!res.ok || !j.id_token) throw E.unauthorized(`Google refused the sign-in${j.error ? ` (${String(j.error).slice(0, 40)})` : ''}.`);
    return checkIdToken(j.id_token, { clientId: this.o.clientId, nonce: p.nonce, now: (this.o.now ?? Date.now)() });
  }
}

/** for tests and development: Google that signs in whoever `next` says, after checking what a real one would */
export class FakeGoogle implements GoogleOAuth {
  next: GoogleClaims = { sub: 'g-1', email: 'you@gmail.test', emailVerified: true, name: 'You' };
  readonly started: GoogleAuthorize[] = [];
  readonly exchanged: { code: string; codeVerifier: string; redirectUri: string; nonce: string }[] = [];
  authorizeUrl(p: GoogleAuthorize): string { this.started.push(p); return `https://accounts.google.test/auth?state=${encodeURIComponent(p.state)}`; }
  async exchange(p: { code: string; codeVerifier: string; redirectUri: string; nonce: string }): Promise<GoogleClaims> {
    this.exchanged.push(p);
    const start = this.started.find((s) => s.nonce === p.nonce);
    if (!start || start.redirectUri !== p.redirectUri || p.code !== 'good-code') throw E.unauthorized('Google refused the sign-in.');
    const { createHash } = await import('node:crypto');
    if (createHash('sha256').update(p.codeVerifier).digest('base64url') !== start.codeChallenge) throw E.unauthorized('Google refused the sign-in.');
    return this.next;
  }
}
