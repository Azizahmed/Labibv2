import { loadConfig } from '../src/config';
import { build, type Built } from '../src/build';
import { FakeComputerProvider, FakeControl } from '../src/adapters/compute/fake';
import { DevKeptMailer, DevMessenger, type KeptMessage } from '../src/adapters/messaging';
import { FakePaymentProvider } from '../src/adapters/payment/fake';
import type { Repo } from '../src/db/repo';
import type { Ctx } from '../src/context';
import { panelEnrolCommand } from '../src/admin/panelEnrol';
import { totpAt, TOTP_STEP_MS } from '../src/panel/totp';
import { hashPassword } from '../src/services/passwords';

export const SECRET = 'test-secret-test-secret-test-secret-0123';

export interface Harness extends Built {
  payments: FakePaymentProvider;
  compute: FakeComputerProvider;
  control: FakeControl;
  mail: DevMessenger;
  logs: string[];
  /** move the server's clock forward */
  advance(ms: number): void;
  /** the server's clock */
  now(): number;
  /** a request to the app with an optional bearer token and JSON body */
  call(method: string, path: string, o?: { token?: string; body?: unknown; headers?: Record<string, string> }): Promise<{ status: number; json: any; res: Response }>;
  /** sign an address in through the one-time code (the API way) and return the session token */
  signIn(email: string, device?: { name: string; platform: string }): Promise<string>;
  /** play "the customer paid this order on the gateway": the signed webhook, delivered */
  pay(orderId: string, o?: Parameters<FakePaymentProvider['webhookFor']>[1]): Promise<{ status: number; json: any }>;
  /** run the worker's due jobs until none are */
  work(): Promise<void>;
}

export async function harness(env: Record<string, string> = {}, repo?: Repo, over: Partial<Ctx> = {}): Promise<Harness> {
  const config = loadConfig({
    MEMORY_DB: '1', SERVER_SECRET: SECRET, PUBLIC_URL: 'https://api.test', WEB_URL: 'https://web.test', APP_SCHEME: 'labib',
    RATE_LIMIT_IP_PER_MIN: '100000', RATE_LIMIT_ACCOUNT_PER_MIN: '100000', COMPANY_PLANS: 'open', ...env,
  });
  const payments = new FakePaymentProvider();
  const compute = new FakeComputerProvider();
  const control = new FakeControl();
  const mail = new DevMessenger(() => undefined);
  const logs: string[] = [];
  let offset = 0;
  const now = () => Date.now() + offset;
  compute.now = now;
  // a wait in the server is the worker doing its jobs: so a pairing that waits for a waking computer finishes in a test
  let work = async (): Promise<void> => undefined;
  const b = await build(config, {
    payments, compute, control, messenger: mail, log: (l) => logs.push(l), clock: now, sleep: async () => { await work(); },
    ...(repo ? { repo } : {}), ...over,
  });
  work = async () => { await b.worker.runDue(); };
  const h: Harness = {
    ...b, payments, compute, control, mail, logs, advance: (ms) => { offset += ms; }, now, work,
    async call(method, path, o = {}) {
      const sent = o.body === undefined ? undefined : JSON.stringify(o.body);
      const res = await b.app.request(path, {
        // the length too, as every app sends it
        method, headers: { ...(sent !== undefined ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(sent)) } : {}), ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.headers ?? {}) },
        body: sent,
      });
      const text = await res.text();
      let json: any = null;
      try { json = text ? JSON.parse(text) : null; } catch { json = text; }
      return { status: res.status, json, res };
    },
    async signIn(email, device = { name: 'Test Mac', platform: 'macos' }) {
      const r = await h.call('POST', '/v1/auth/otp/request', { body: { identifier: email } });
      if (r.status !== 200) throw new Error(`otp request failed: ${JSON.stringify(r.json)}`);
      const v = await h.call('POST', '/v1/auth/otp/verify', { body: { identifier: email, code: mail.lastCode(email), device } });
      if (v.status !== 200) throw new Error(`otp verify failed: ${JSON.stringify(v.json)}`);
      return v.json.token as string;
    },
    async pay(orderId, o) {
      const w = payments.webhookFor(orderId, o);
      const res = await b.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body });
      return { status: res.status, json: await res.json().catch(() => null) };
    },
  };
  return h;
}

export const ADMIN_PW = 'AdminStrongPass#2026';
export interface Admin { token: string; panelToken: string; code: (offsetSteps?: number) => string; call(method: string, path: string, body?: unknown): ReturnType<Harness['call']>; signIn(): Promise<void> }

/** an account with a confirmed email and the password `ADMIN_PW`; gives back its id */
export async function withPassword(h: Harness, email: string): Promise<string> {
  const { id } = (await h.ctx.repo.accounts.one({ email })) ?? (await h.services.auth.makeAccount(email));
  await h.ctx.repo.accounts.update(id, { emailVerified: true });
  if (!(await h.ctx.repo.passwords.get(id))) await h.ctx.repo.passwords.insert({ id, hash: await hashPassword(ADMIN_PW), updatedAt: h.now() });
  return id;
}
/** enrol an operator's authenticator with the server's own command, and give back what makes its codes */
export async function enrol(h: Harness, email: string, ...flags: string[]): Promise<(offsetSteps?: number) => string> {
  const secret = /secret: ([A-Z2-7]+)/.exec(await panelEnrolCommand(h.services, [email, ...flags]))![1]!;
  return (offset = 0) => totpAt(secret, Math.floor(h.now() / TOTP_STEP_MS) + offset);
}
/** an operator all the way in to the admin console: the password, then the authenticator's code */
export async function admin(h: Harness, email: string): Promise<Admin> {
  await withPassword(h, email);
  const a: Admin = {
    token: '', panelToken: '', code: await enrol(h, email),
    async signIn() {
      const r = await h.call('POST', '/v1/admin/login', { body: { email, password: ADMIN_PW, code: a.code() } });
      if (r.status !== 200 || !r.json.panelToken) throw new Error(`admin sign-in: ${r.status} ${JSON.stringify(r.json)}`);
      a.token = r.json.token; a.panelToken = r.json.panelToken;
    },
    call: (method, path, body) => h.call(method, path, { token: a.token, headers: { 'x-panel-token': a.panelToken }, body }),
  };
  await a.signIn();
  return a;
}

/** the mailbox of a test about other emails: those about a plan and its money (planMail.test.ts) go, and aren't in it */
export class OtherMailer extends DevKeptMailer {
  override async sendKept(m: KeptMessage): Promise<void> { if (!m.key.startsWith('plan-')) await super.sendKept(m); }
}

/** an account that bought `plan` (the customer paid on the gateway) and has its computer running */
export async function subscribe(h: Harness, email = 'you@example.com', body: Record<string, unknown> = { plan: 'starter', interval: 'monthly' }) {
  const token = await h.signIn(email);
  const co = await h.call('POST', '/v1/billing/checkout', { token, body });
  if (co.status !== 200) throw new Error(`checkout: ${JSON.stringify(co.json)}`);
  const paid = await h.pay(co.json.sessionId);
  if (paid.status !== 200) throw new Error(`webhook: ${JSON.stringify(paid.json)}`);
  await h.work();
  return { token, orderId: co.json.sessionId as string };
}

/** a Postgres schema of its own (when DATABASE_URL is set), so a run never meets another's rows; null without a database */
export async function pgSchemaUrl(): Promise<string | null> {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  const { default: pg } = await import('pg');
  const schema = `t_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.end();
  const u = new URL(url);
  u.searchParams.set('options', `-c search_path=${schema}`);
  return u.toString();
}

/** every write counts, and from the `crashAt`th on nothing this process does arrives anywhere; `undo`: another process goes on */
export function mortal(h: Harness, crashAt: number) {
  let n = 0, dead = false, inside = false;
  const undo: (() => void)[] = [];
  for (const target of [...Object.values(h.ctx.repo), h.ctx.repo] as Record<string, unknown>[]) {
    for (const m of ['insert', 'update', 'delete', 'deleteWhere', 'changePayment', 'changeBilling', 'changeAlert', 'beat']) {
      const f = target?.[m];
      if (typeof f !== 'function') continue;
      target[m] = async (...a: unknown[]) => {
        // (one step of two rows is one write: in memory it goes through the tables' own, at once)
        if (inside) return (f as (...x: unknown[]) => unknown).apply(target, a);
        n += 1;
        if (dead || n === crashAt) { dead = true; throw new Error('the process died'); }
        inside = m === 'changeBilling';
        try { return (f as (...x: unknown[]) => unknown).apply(target, a); } finally { inside = false; }
      };
      undo.push(() => { target[m] = f; });
    }
  }
  return { undo: () => { for (const f of undo) f(); }, writes: () => n };
}
