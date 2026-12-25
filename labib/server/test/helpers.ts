import { loadConfig } from '../src/config';
import { build, type Built } from '../src/build';
import { FakeComputerProvider, FakeControl } from '../src/adapters/compute/fake';
import { DevKeptMailer, DevMessenger, type KeptMessage } from '../src/adapters/messaging';
import { FakePaymentProvider } from '../src/adapters/payment/fake';
import type { Repo } from '../src/db/repo';
import type { Ctx } from '../src/context';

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
    RATE_LIMIT_IP_PER_MIN: '100000', RATE_LIMIT_ACCOUNT_PER_MIN: '100000', ...env,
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
      const res = await b.app.request(path, {
        method, headers: { ...(o.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.headers ?? {}) },
        body: o.body === undefined ? undefined : JSON.stringify(o.body),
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
