/**
 * Google, in miniature, on a local port: the token endpoint (it checks the signed claim against the made-up service
 * account's public key, as Google does) and `messages:send` (it takes only an access token it gave out). `answer` decides
 * each send. `fetch` leads the two Google addresses here and refuses any other, so nothing in a test leaves the machine.
 */
import { generateKeyPairSync, verify } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { FCM_URL, GOOGLE_TOKEN_URL, readServiceAccount, type ServiceAccount } from '../src/fcm';

const pair = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });

/** a made-up service account file: the shape of the real one, a key made for this run */
export const ACCOUNT_FILE = {
  type: 'service_account', project_id: 'labib-test', private_key_id: 'kid0123456789', private_key: pair.privateKey,
  client_email: 'relay@labib-test.iam.gserviceaccount.com', client_id: '1', token_uri: 'https://evil.example/token',
};
export const ACCOUNT_JSON = JSON.stringify(ACCOUNT_FILE, null, 2);
export const ACCOUNT_B64 = Buffer.from(ACCOUNT_JSON).toString('base64');
export function account(): ServiceAccount {
  const r = readServiceAccount(ACCOUNT_B64);
  if ('problem' in r) throw new Error(r.problem);
  return r.account;
}

export interface Sent { token: string; message: Record<string, any>; validateOnly: boolean }
export interface Answer { status: number; body?: unknown; headers?: Record<string, string>; hang?: boolean }

export const fcmError = (status: number, code: string, errorCode?: string, message = 'x', details: unknown[] = []): Answer => ({
  status,
  body: { error: { code: status, message, status: code, details: [...(errorCode ? [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode }] : []), ...details] } },
});
export const UNREGISTERED = fcmError(404, 'NOT_FOUND', 'UNREGISTERED', 'Requested entity was not found.');

export class FakeGoogle {
  private server: Server;
  private base = '';
  tokensGiven = 0;
  claims: Array<Record<string, unknown>> = [];
  sends: Sent[] = [];
  /** how long the access tokens live, in seconds */
  expiresIn = 3599;
  live = new Set<string>();
  tokenAnswer: () => Answer | null = () => null;
  answer: (s: Sent, n: number) => Answer = () => ({ status: 200, body: { name: 'projects/labib-test/messages/1' } });

  constructor() {
    this.server = createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on('data', (d: Buffer) => parts.push(d));
      req.on('end', () => {
        const a = this.on(req.url ?? '', String(req.headers.authorization ?? ''), Buffer.concat(parts).toString('utf8'));
        if (a.hang) return;
        res.writeHead(a.status, { 'content-type': 'application/json', ...a.headers });
        res.end(typeof a.body === 'string' ? a.body : JSON.stringify(a.body ?? {}));
      });
    });
  }

  async start(): Promise<this> {
    await new Promise<void>((r) => { this.server.listen(0, '127.0.0.1', r); });
    this.base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  stop(): Promise<void> { return new Promise((r) => { this.server.close(() => r()); this.server.closeAllConnections(); }); }

  fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url === GOOGLE_TOKEN_URL) return fetch(`${this.base}/token`, init);
    if (url.startsWith(`${FCM_URL}/`)) return fetch(`${this.base}/fcm${url.slice(FCM_URL.length)}`, init);
    throw new Error(`a call to somewhere else: ${url}`);
  }) as typeof fetch;

  private on(url: string, auth: string, body: string): Answer {
    if (url === '/token') {
      const own = this.tokenAnswer();
      if (own) return own;
      const form = new URLSearchParams(body);
      const [h, c, s] = (form.get('assertion') ?? '').split('.');
      const good = form.get('grant_type') === 'urn:ietf:params:oauth:grant-type:jwt-bearer'
        && verify('RSA-SHA256', Buffer.from(`${h}.${c}`), pair.publicKey, Buffer.from(s ?? '', 'base64url'));
      if (!good) return { status: 400, body: { error: 'invalid_grant', error_description: `Invalid JWT Signature for ${ACCOUNT_FILE.client_email}` } };
      this.claims.push(JSON.parse(Buffer.from(c!, 'base64url').toString()) as Record<string, unknown>);
      this.tokensGiven += 1;
      const token = `ya29.access-${this.tokensGiven}`;
      this.live.add(token);
      return { status: 200, body: { access_token: token, expires_in: this.expiresIn, token_type: 'Bearer' } };
    }
    if (url !== '/fcm/v1/projects/labib-test/messages:send') return { status: 404, body: '<html>not found</html>' };
    const token = auth.replace(/^Bearer /, '');
    if (!this.live.has(token)) return fcmError(401, 'UNAUTHENTICATED');
    const j = JSON.parse(body) as { message: Record<string, any>; validate_only?: boolean };
    const s: Sent = { token: String(j.message.token), message: j.message, validateOnly: j.validate_only === true };
    this.sends.push(s);
    return this.answer(s, this.sends.length);
  }
}
