/**
 * The token every Bot Framework delivery carries (`Authorization: Bearer <JWT>`), checked as Microsoft's "Authenticate
 * requests from the Bot Connector service" says: signed (RS256) by one of the keys Bot Framework's OpenID metadata
 * lists, issued by `https://api.botframework.com`, for this bot's app id, within its time (five minutes either way),
 * and endorsed for the channel when the key says which it may sign for. The `serviceurl` claim is what replies may
 * go to (the activity's own `serviceUrl` must match it).
 */
import { createPublicKey, verify, type JsonWebKeyInput } from 'node:crypto';
import { ChannelError } from './types';

type JsonWebKey = JsonWebKeyInput['key'];

export const BOT_FRAMEWORK_OPENID = 'https://login.botframework.com/v1/.well-known/openidconfiguration';
export const BOT_FRAMEWORK_ISSUER = 'https://api.botframework.com';
const SKEW_S = 300;
/** the keys are read again at most this often for a key id not seen yet, and kept a day */
const REFRESH_MIN_MS = 5 * 60_000;
const KEEP_MS = 24 * 60 * 60_000;

export interface Jwk extends JsonWebKey { kid?: string; endorsements?: string[] }
export interface BotClaims { iss?: string; aud?: string; exp?: number; nbf?: number; serviceurl?: string; [k: string]: unknown }

const b64 = (s: string): Buffer => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

export class BotFrameworkKeys {
  private keys: Jwk[] = [];
  private at = 0;
  private loading: Promise<void> | null = null;

  constructor(private f: typeof fetch, private openid = BOT_FRAMEWORK_OPENID, private now: () => number = Date.now) {}

  private async load(): Promise<void> {
    const meta = await (await this.f(this.openid, { signal: AbortSignal.timeout(15_000) })).json() as { jwks_uri?: string };
    if (!meta.jwks_uri) throw new ChannelError('Bot Framework\'s metadata has no keys', true);
    const set = await (await this.f(meta.jwks_uri, { signal: AbortSignal.timeout(15_000) })).json() as { keys?: Jwk[] };
    this.keys = set.keys ?? [];
    this.at = this.now();
  }

  async key(kid: string): Promise<Jwk | undefined> {
    const stale = this.now() - this.at > KEEP_MS;
    let k = stale ? undefined : this.keys.find((x) => x.kid === kid);
    if (!k && (stale || this.now() - this.at > REFRESH_MIN_MS || !this.keys.length)) {
      this.loading ??= this.load().finally(() => { this.loading = null; });
      await this.loading;
      k = this.keys.find((x) => x.kid === kid);
    }
    return k;
  }
}

/** The token's claims when it holds; else throws why not. */
export async function verifyBotToken(token: string, o: { appId: string; keys: BotFrameworkKeys; channelId?: string; now?: number }): Promise<BotClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('not a JWT');
  const [h, p, sig] = parts as [string, string, string];
  let header: { alg?: string; kid?: string };
  let claims: BotClaims;
  try {
    header = JSON.parse(b64(h).toString('utf8')) as typeof header;
    claims = JSON.parse(b64(p).toString('utf8')) as BotClaims;
  } catch { throw new Error('unreadable token'); }
  if (header.alg !== 'RS256' || !header.kid) throw new Error('not signed with RS256');
  const jwk = await o.keys.key(header.kid);
  if (!jwk) throw new Error('signed with a key Bot Framework does not list');
  const ok = verify('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: 'jwk' }), b64(sig));
  if (!ok) throw new Error('bad signature');
  if (claims.iss !== BOT_FRAMEWORK_ISSUER) throw new Error('not issued by Bot Framework');
  if (claims.aud !== o.appId) throw new Error('not for this bot');
  const now = (o.now ?? Date.now()) / 1000;
  if (typeof claims.exp !== 'number' || claims.exp < now - SKEW_S) throw new Error('expired');
  if (typeof claims.nbf === 'number' && claims.nbf > now + SKEW_S) throw new Error('not valid yet');
  if (o.channelId && Array.isArray(jwk.endorsements) && jwk.endorsements.length && !jwk.endorsements.includes(o.channelId)) throw new Error('key not endorsed for this channel');
  return claims;
}
