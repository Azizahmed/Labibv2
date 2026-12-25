import { afterAll, describe, expect, it } from 'vitest';
import type { KeptMessage } from '../src/adapters/messaging';
import { memoryRepo, pgRepo, type Repo } from '../src/db/repo';
import { loadConfig } from '../src/config';
import { sealSecret } from '../src/panel/totp';
import { MailError } from '../src/adapters/messaging/mailer';
import { SndrMailer } from '../src/adapters/messaging/sndr';
import { DIGEST_MS, ERRORS_MANY, MAILS_A_DAY, plain, SETTLE_MS } from '../src/services/alerts';
import { readiness, WORKER_LATE_MS } from '../src/services/watch';
import { DAY, MINUTE, newId, newToken } from '../src/util';
import { harness, OtherMailer, pgSchemaUrl, SECRET, subscribe, type Harness } from './helpers';

/** step 7: what breaks is told once, reminded of now and then, and told when it is over (services/alerts.ts, watch.ts) */
const HOUR = 60 * MINUTE;
const OPS = 'ops@labib.test';

class Mailer extends OtherMailer {
  fail: string | null = null;
  tries: KeptMessage[] = [];
  override async sendKept(m: KeptMessage): Promise<void> {
    this.tries.push(m);
    if (this.fail) throw new Error(this.fail);
    await super.sendKept(m);
  }
  get subjects(): string[] { return this.sent.map((m) => m.subject); }
}

/** the servers and the relay as they answer: a name missing is down */
const net = () => {
  const up: Record<string, unknown> = {};
  const f = (async (u: string | URL | Request) => {
    const host = new URL(String(u)).host;
    if (!(host in up)) throw new Error('connect ECONNREFUSED');
    const v = up[host];
    return typeof v === 'number' ? new Response('{}', { status: v }) : Response.json(v);
  }) as typeof fetch;
  return { up, f };
};
const info = (o: object = {}) => ({ computers: 2, running: 1, maxComputers: 20, memAvailableMb: 40_000, image: 'x', imagePresent: true, ...o });

async function withMail(env: Record<string, string> = {}, repo?: Repo, over: object = {}) {
  const mailer = new Mailer();
  const n = net();
  const h = await harness({ ALERT_EMAILS: OPS, ...env }, repo, { keptMailer: mailer, hostFetch: n.f, ...over });
  /** the minutes pass, with a look at each */
  const minutes = async (count: number, step = 1) => {
    for (let i = 0; i < count; i += step) { h.advance(step * MINUTE); await h.worker.watch.tick(); await h.ctx.alerts.settled(); }
  };
  return { h, mailer, net: n, minutes };
}
const addHost = (h: Harness, id: string, o: object = {}) => h.ctx.repo.computeHosts.insert({
  id, url: `https://${id}.test`, token: sealSecret(SECRET, 'x'.repeat(40)), state: 'active', region: 'riyadh-1', provider: 'vps', computerDomain: `${id}.c.test`, createdAt: h.now(), createdBy: 'test', ...o,
});

describe('a server that stops answering', () => {
  it('is told once it has been away two minutes, once a day while it goes on, and once when it is back', async () => {
    const { h, mailer, net, minutes } = await withMail();
    await addHost(h, 'host1');
    net.up['host1.test'] = info();
    await minutes(3);
    expect(mailer.sent).toHaveLength(0);

    delete net.up['host1.test'];
    await minutes(2);
    expect(mailer.sent).toHaveLength(0);
    await minutes(2);
    expect(mailer.subjects).toEqual(['[Labib] Problem: The server host1 doesn’t answer']);
    expect(mailer.sent[0]!.to).toBe(OPS);
    await minutes(20 * 60, 10);
    expect(mailer.sent).toHaveLength(1);
    await minutes(5 * 60, 10);
    expect(mailer.subjects[1]).toBe('[Labib] Still a problem: The server host1 doesn’t answer');
    expect(mailer.sent).toHaveLength(2);

    net.up['host1.test'] = info();
    await minutes(5);
    expect(mailer.sent).toHaveLength(2); // it stays right for a while first
    await minutes(8);
    expect(mailer.subjects[2]).toBe('[Labib] Over: The server host1 doesn’t answer');
    await minutes(3 * 24 * 60, 60);
    expect(mailer.sent).toHaveLength(3);
  });

  it('a restart (away one look) is told to nobody', async () => {
    const { h, mailer, net, minutes } = await withMail();
    await addHost(h, 'host1');
    await minutes(1);
    net.up['host1.test'] = info();
    await minutes(30);
    expect(mailer.sent).toHaveLength(0);
  });

  it('one that comes and goes gives at most two mails an hour', async () => {
    const { h, mailer, net, minutes } = await withMail();
    await addHost(h, 'host1');
    for (let i = 0; i < 12; i++) { // six hours: 15 minutes away, 15 minutes there
      delete net.up['host1.test']; await minutes(15);
      net.up['host1.test'] = info(); await minutes(15);
    }
    expect(mailer.sent.length).toBeGreaterThan(1);
    expect(mailer.sent.length).toBeLessThanOrEqual(12);
  });

  it('nearly full, short of memory, without its image; a draining one isn’t full, and one removed has no problems', async () => {
    const { h, mailer, net, minutes } = await withMail();
    await addHost(h, 'host1');
    await addHost(h, 'host2', { state: 'draining' });
    net.up['host1.test'] = info({ computers: 18, memAvailableMb: 1000, imagePresent: false });
    net.up['host2.test'] = info({ computers: 20 });
    await minutes(12);
    expect(mailer.subjects.sort()).toEqual([
      '[Labib] Problem: The server host1 can’t make computers', '[Labib] Problem: The server host1 is nearly full', '[Labib] Problem: The server host1 is short of memory',
    ]);
    await h.ctx.repo.computeHosts.update('host1', { state: 'removed' });
    await minutes(15);
    expect(mailer.subjects.filter((s) => s.startsWith('[Labib] Over'))).toHaveLength(3);
  });
});

describe('a server whose disk fills', () => {
  const LOW = 'The server host1 is low on disk space', URGENT = 'The disk of the server host1 is almost full';
  const gb = (n: number) => info({ diskFreeMb: Math.round(n * 1024) });
  const one = async () => {
    const w = await withMail();
    await addHost(w.h, 'host1');
    return { ...w, disk: async (n: number, count: number, step = 1) => { w.net.up['host1.test'] = gb(n); await w.minutes(count, step); } };
  };

  it('is told once while it is low, reminded of once a day, and told when there is room again', async () => {
    const { mailer, disk } = await one();
    await disk(31, 30);
    expect(mailer.sent).toHaveLength(0);
    await disk(29.5, 9);
    expect(mailer.sent).toHaveLength(0);
    await disk(29.5, 20 * 60, 10);
    expect(mailer.subjects).toEqual([`[Labib] Problem: ${LOW}`]);
    expect(mailer.sent[0]!.text).toContain('host1: 29 GB of disk free');
    expect(mailer.sent[0]!.text).not.toMatch(/[–—]/);
    await disk(29.5, 5 * 60, 10);
    expect(mailer.subjects.slice(1)).toEqual([`[Labib] Still a problem: ${LOW}`]);
    await disk(60, 15);
    expect(mailer.subjects.slice(2)).toEqual([`[Labib] Over: ${LOW}`]);
    await disk(60, 3 * 24 * 60, 60);
    expect(mailer.sent).toHaveLength(3);
  });

  it('nearly nothing left is an alert of its own, sooner; the early one goes on until there is room', async () => {
    const { mailer, disk } = await one();
    await disk(25, 15);
    await disk(11, 4);
    expect(mailer.subjects).toEqual([`[Labib] Problem: ${LOW}`, `[Labib] Problem: ${URGENT}`]);
    expect(mailer.sent[1]!.text).toContain('host1: 11 GB of disk free');
    expect(mailer.sent[1]!.text).not.toMatch(/[–—]/);
    await disk(25, 15);
    expect(mailer.subjects.slice(2)).toEqual([`[Labib] Over: ${URGENT}`]);
    await disk(60, 15);
    expect(mailer.subjects.slice(3)).toEqual([`[Labib] Over: ${LOW}`]);
  });

  it('a disk that is found almost full gives one mail, the urgent one', async () => {
    const { mailer, disk } = await one();
    await disk(5, 60);
    expect(mailer.subjects).toEqual([`[Labib] Problem: ${URGENT}`]);
  });

  it('free space that goes up and down around either limit doesn’t flap', async () => {
    const { mailer, disk } = await one();
    for (let i = 0; i < 12; i++) { await disk(29, 20); await disk(33, 20); }
    expect(mailer.subjects).toEqual([`[Labib] Problem: ${LOW}`]);
    for (let i = 0; i < 12; i++) { await disk(11, 20); await disk(15, 20); }
    expect(mailer.subjects).toEqual([`[Labib] Problem: ${LOW}`, `[Labib] Problem: ${URGENT}`]);
  });

  it('a short dip is told to nobody', async () => {
    const { mailer, disk } = await one();
    await disk(29, 5);
    await disk(60, 30);
    expect(mailer.sent).toHaveLength(0);
  });

  it('a server that doesn’t say (an older hostd) never alerts, and what was told isn’t called over by its silence', async () => {
    const { mailer, net, disk, minutes } = await one();
    for (const v of [info(), info({ diskFreeMb: null })]) { net.up['host1.test'] = v; await minutes(60); }
    await disk(5, 1);
    net.up['host1.test'] = info({ diskFreeMb: null });
    await minutes(60);
    expect(mailer.sent).toHaveLength(0);
    await disk(20, 15);
    net.up['host1.test'] = info({ diskFreeMb: null });
    await minutes(60);
    expect(mailer.subjects).toEqual([`[Labib] Problem: ${LOW}`]);
  });

  it('one server away doesn’t hide another’s low disk; one that takes no new computers is told of too', async () => {
    const { h, mailer, net, minutes } = await withMail();
    await addHost(h, 'host1', { state: 'draining' });
    await addHost(h, 'host2');
    await addHost(h, 'host3', { token: 'unreadable' });
    net.up['host1.test'] = gb(20);
    await minutes(15);
    expect(mailer.subjects.sort()).toEqual([
      '[Labib] Problem: The server host1 is low on disk space', '[Labib] Problem: The server host2 doesn’t answer', '[Labib] Problem: The server host3 doesn’t answer',
    ]);
  });
});

describe('the relay', () => {
  it('is looked at where RELAY_HEALTH_URL says, and told when it is down', async () => {
    const { mailer, net, minutes } = await withMail({ RELAY_HEALTH_URL: 'https://relay.test/health' });
    net.up['relay.test'] = { ok: true };
    await minutes(5);
    expect(mailer.sent).toHaveLength(0);
    net.up['relay.test'] = 503;
    await minutes(5);
    expect(mailer.subjects).toEqual(['[Labib] Problem: The relay doesn’t answer']);
    expect(mailer.sent[0]!.text).toContain('HTTP 503');
  });

  it('the brand’s relay in production, none elsewhere, and none when switched off', () => {
    const prod = {
      NODE_ENV: 'production', DATABASE_URL: 'postgres://x', SERVER_SECRET: SECRET, CONNECT_TICKET_SECRET_HEX: 'a'.repeat(64),
      PAYMENT_PROVIDER: 'edfapay', EDFAPAY_API_KEY: 'k', EDFAPAY_WEBHOOK_SECRET: 's', COMPUTE_PROVIDER: 'cranl', CRANL_API_KEY: 'k', EMAIL_API_KEY: 'k',
    };
    expect(loadConfig(prod).relayHealthUrl).toMatch(/^https:\/\/relay\..+\/health$/);
    expect(loadConfig({ ...prod, RELAY_HEALTH_URL: 'none' }).relayHealthUrl).toBeNull();
    expect(loadConfig({ MEMORY_DB: '1' }).relayHealthUrl).toBeNull();
  });
});

describe('work that failed for good', () => {
  it('the first at once, the next ones together an hour later, and never the same twice', async () => {
    const { h, mailer, minutes } = await withMail();
    const fail = (id: string) => h.ctx.alerts.event('job:computer.wake', 'A cloud computer did not wake', { key: id, text: `${id}: no` });
    for (const id of ['cmp_1', 'cmp_2', 'cmp_1', 'cmp_3']) await fail(id);
    await minutes(30);
    expect(mailer.sent).toHaveLength(1);
    await minutes(35);
    expect(mailer.subjects[1]).toBe('[Labib] More of it: A cloud computer did not wake');
    expect(mailer.sent[1]!.text).toContain('cmp_3');
    expect(mailer.sent[1]!.text).not.toContain('cmp_1');
    await minutes(25 * 60, 10);
    expect(mailer.subjects.slice(2)).toEqual(['[Labib] Over: A cloud computer did not wake']);
  });

  it('a job’s last try is told, by the worker', async () => {
    const { h, mailer } = await withMail();
    await subscribe(h, 'a@x.test');
    const c = (await h.ctx.repo.computers.find({}))[0]!;
    await h.ctx.repo.jobs.insert({ id: 'job_b', key: null, kind: 'computer.backup', payload: { computerId: c.id }, runAt: h.now(), attempts: 4, status: 'queued', lastError: null, createdAt: h.now(), lockedUntil: null });
    h.compute.failNext = 'disk full for a@x.test';
    await h.work();
    await h.ctx.alerts.settled();
    expect(mailer.subjects).toEqual(['[Labib] Problem: A nightly copy failed']);
    expect(mailer.sent[0]!.text).toContain(c.id);
    expect(mailer.sent[0]!.text).not.toContain('a@x.test');
  });

  it('a computer that could not be made says which payment paid for it, once', async () => {
    const { h, mailer } = await withMail();
    const token = await h.signIn('b@x.test');
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    await h.pay(co.json.sessionId);
    for (let i = 0; i < 9; i++) { h.compute.failNext = 'down'; await h.work(); h.advance(6 * MINUTE); }
    await h.ctx.alerts.settled();
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.text).toContain(co.json.sessionId);
  });

  it('renewals that end in an error, until they don’t', async () => {
    const { h, mailer, minutes } = await withMail();
    await subscribe(h, 'c@x.test');
    h.advance(31 * DAY);
    const find = h.ctx.repo.payments.find.bind(h.ctx.repo.payments);
    h.ctx.repo.payments.find = async () => { throw new Error('broken'); };
    await h.services.billing.runRenewals();
    await h.ctx.alerts.settled();
    expect(mailer.subjects).toEqual(['[Labib] Problem: Renewals end in an error']);
    h.ctx.repo.payments.find = find;
    h.advance(DAY);
    await h.services.billing.runRenewals();
    await minutes(SETTLE_MS / MINUTE + 1);
    expect(mailer.subjects.at(-1)).toBe('[Labib] Over: Renewals end in an error');
  });
});

describe('nightly copies', () => {
  it('a copy older than 36 hours is told; a new computer and one that is stopped are not', async () => {
    const { h, mailer } = await withMail();
    await subscribe(h, 'd@x.test');
    const look = async () => { await h.worker.watch.backups(); await h.ctx.alerts.settled(); };
    h.advance(40 * HOUR); await look();
    expect(mailer.sent).toHaveLength(0); // its first is due by 48 hours
    h.advance(10 * HOUR); await look();
    expect(mailer.subjects).toEqual(['[Labib] Problem: Nightly copies are not being made']);
    const c = (await h.ctx.repo.computers.find({}))[0]!;
    await h.services.computers.runBackup(c.id);
    h.advance(2 * HOUR); await look();
    h.advance(20 * MINUTE); await h.worker.watch.tick(); await h.ctx.alerts.settled();
    expect(mailer.subjects[1]).toBe('[Labib] Over: Nightly copies are not being made');
    // most looks ask its server nothing
    const calls = h.compute.calls.length;
    h.advance(2 * HOUR); await look();
    expect(h.compute.calls.length).toBe(calls);
    await h.ctx.repo.computers.update(c.id, { state: 'export-only' });
    h.advance(10 * DAY); await look();
    expect(mailer.sent).toHaveLength(2);
  });
});

describe('nightly copies without room', () => {
  it('are told in one alert with the computers they are of, not as failed jobs, and it is over once they are made again', async () => {
    const { h, mailer, minutes } = await withMail();
    await subscribe(h, 'n1@x.test'); await subscribe(h, 'n2@x.test');
    const ids = (await h.ctx.repo.computers.find({})).map((c) => c.id);
    h.advance(DAY);
    h.compute.noRoom = true;
    await h.worker.schedule(); await h.work(); await h.ctx.alerts.settled();
    expect(mailer.subjects).toEqual(['[Labib] Problem: Nightly copies are skipped for lack of disk space']);
    await minutes(70, 10);
    // the second computer came after the first mail went: told an hour later
    const said = mailer.sent.map((m) => m.text).join('\n');
    for (const id of ids) expect(said).toContain(id);
    expect(said).toContain('host1: The disk has 5120 MB free');
    expect(said).toContain('tried again every 3 hours');
    const told = mailer.sent.length;
    expect(told).toBeLessThanOrEqual(2);
    // the tries go on and tell nothing new
    for (let i = 0; i < 6; i++) { h.advance(HOUR); await h.worker.schedule(); await h.work(); await h.worker.watch.tick(); await h.ctx.alerts.settled(); }
    expect(mailer.sent).toHaveLength(told);
    h.compute.noRoom = false;
    for (let i = 0; i < 12; i++) { h.advance(HOUR); await h.worker.schedule(); await h.work(); await h.worker.watch.tick(); await h.ctx.alerts.settled(); }
    expect(mailer.subjects.slice(told)).toEqual(['[Labib] Over: Nightly copies are skipped for lack of disk space']);
  });
});

describe('many 500s', () => {
  it('are told once, by route and without the rest of the address', async () => {
    const { h, mailer, minutes } = await withMail();
    for (let i = 0; i < ERRORS_MANY - 1; i++) h.ctx.alerts.serverError('GET', '/j/SECRET-CODE/x');
    await h.ctx.alerts.settled();
    expect(mailer.sent).toHaveLength(0);
    for (let i = 0; i < 50; i++) h.ctx.alerts.serverError('GET', '/v1/account/acc_1/x');
    await h.ctx.alerts.settled();
    expect(mailer.subjects).toEqual(['[Labib] Problem: The backend answers many requests with an error (500)']);
    expect(mailer.sent[0]!.text).not.toContain('acc_1');
    await minutes(20);
    expect(mailer.subjects[1]).toMatch(/^\[Labib\] Over/);
  });
  it('a request that ends in one is counted', async () => {
    const { h, mailer } = await withMail();
    const token = await h.signIn('e@x.test');
    h.ctx.repo.sessions.get = async () => { throw new Error('broken'); };
    for (let i = 0; i < ERRORS_MANY; i++) expect((await h.call('GET', '/v1/account', { token })).status).toBe(500);
    await h.ctx.alerts.settled();
    expect(mailer.sent).toHaveLength(1);
  });
});

describe('what a mail may hold', () => {
  it('no address, secret, link’s query or answer of a customer’s computer; our ids stay', () => {
    const id = newId('cmp');
    expect(plain(`computer ${id} on host1:labib-${id} is unreachable: connect ECONNREFUSED 10.0.0.1:443`)).toBe(`computer ${id} on host1:labib-${id} is unreachable: connect ECONNREFUSED 10.0.0.1:443`);
    expect(plain(`the computer's control API answered 500 for /control/bootstrap: {"chat":"my secret plans"}\nand more`)).toBe("the computer's control API answered 500 for /control/bootstrap");
    for (const t of [newToken('enrol'), newToken('cs'), newToken('bk'), 'a1'.repeat(24), `eyJhbGciOi.${'x'.repeat(30)}.y`]) expect(plain(`failed with ${t} there`)).toBe('failed with (token) there');
    expect(plain('GET https://h.test/x?sig=abc&e=1 by Someone.Else+1@mail.example.sa, Bearer abc')).toBe('GET https://h.test/x?(cut) by (address) (token)');
  });

  it('a log line that begins with ALERT: is mailed too, the same trouble once', async () => {
    const { h, mailer, minutes } = await withMail();
    const id = 'mv_abcdefghijk-'; // an id may end in a hyphen
    h.ctx.log('nothing special');
    for (let i = 0; i < 5; i++) { h.ctx.log(`ALERT: move ${id} is stuck: try ${i} for alice@x.test`); await minutes(20, 10); }
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.text).toContain(id);
    expect(mailer.sent[0]!.text).not.toContain('alice@');
  });
});

describe('sending', () => {
  it('a mail that doesn’t go out breaks nothing and goes out later, once', async () => {
    const { h, mailer, minutes } = await withMail();
    mailer.fail = 'the email service did not answer';
    await expect(h.ctx.alerts.event('x:y', 'It broke', { key: 'k', text: 'it' })).resolves.toBeUndefined();
    await h.ctx.alerts.settled();
    await minutes(12);
    expect(mailer.sent).toHaveLength(0);
    expect(new Set(mailer.tries.map((m) => m.key)).size).toBe(1); // the same message, to a service that knows it by its key
    mailer.fail = null;
    await minutes(12);
    await minutes(30);
    expect(mailer.sent).toHaveLength(1);
  });

  it('a database that fails doesn’t reach whoever raised it', async () => {
    const { h } = await withMail();
    h.ctx.repo.changeAlert = async () => { throw new Error('no database'); };
    await expect(h.ctx.alerts.event('x:y', 'It broke', { key: 'k', text: 'it' })).resolves.toBeUndefined();
    expect(h.logs.some((l) => l.includes('an alert was not kept: no database'))).toBe(true);
  });

  it('without an address it is in the log; once there is one, what is still wrong is mailed', async () => {
    const repo = memoryRepo();
    let at = Date.now();
    const clock = () => at;
    const a = await withMail({ ALERT_EMAILS: '' }, repo, { clock });
    await a.h.ctx.alerts.state('relay:down', 'The relay doesn’t answer', [{ key: 'relay', text: 'HTTP 502' }]);
    await a.h.ctx.alerts.settled();
    expect(a.mailer.sent).toHaveLength(0);
    expect(a.h.logs.filter((l) => l.startsWith('ALERT [relay:down] open'))).toHaveLength(1);
    at += MINUTE;
    const b = await withMail({ ALERT_EMAILS: '', ALERT_ACCOUNTS: 'Boss@labib.test' }, repo, { clock });
    await b.h.ctx.alerts.flushAll();
    expect(b.mailer.sent.map((m) => m.to)).toEqual(['boss@labib.test']);
  });

  it('ALERT_EMAILS must be addresses', () => {
    expect(() => loadConfig({ MEMORY_DB: '1', ALERT_EMAILS: 'nobody' })).toThrow(/ALERT_EMAILS/);
  });
});

describe('several addresses, and the month’s emails', () => {
  const TWO = 'one@labib.test, two@labib.test';
  const event = async (h: Harness, id: string, key = 'k') => { await h.ctx.alerts.event(id, `Broke: ${id}`, { key, text: `it: ${key}` }); await h.ctx.alerts.settled(); };

  it('through SNDR each address gets an email of its own', async () => {
    const posts: { to: string[]; key: string; auth: string }[] = [];
    const fetcher = (async (u: string, o: RequestInit) => {
      expect(String(u)).toBe('https://api.sndr.sh/v1/send');
      const head = o.headers as Record<string, string>;
      posts.push({ to: JSON.parse(String(o.body)).to, key: head['idempotency-key']!, auth: head.authorization! });
      return Response.json({ id: 'x' }, { status: 202 });
    }) as typeof fetch;
    // the service is the one the settings name, and the alerts use it with no key of CranL's
    const config = loadConfig({ MEMORY_DB: '1', SNDR_API_KEY: 'k1', ALERT_EMAILS: TWO });
    expect(config.email?.service).toBe('sndr');
    const { h } = await withMail({ SNDR_API_KEY: 'k1', ALERT_EMAILS: TWO }, undefined, { keptMailer: new SndrMailer({ ...config.email!, fetch: fetcher }) });
    await event(h, 'x:y');
    expect(posts.map((p) => p.to)).toEqual([['one@labib.test'], ['two@labib.test']]);
    expect(new Set(posts.map((p) => p.key)).size).toBe(2);
    for (const p of posts) expect(p.key).not.toContain('@');
  });

  it('an address whose mail bounced is left out; one that fails for a while neither stops the others nor what comes next', async () => {
    const { h, mailer, minutes } = await withMail({ ALERT_EMAILS: TWO });
    const send = mailer.sendKept.bind(mailer);
    let no: Error = new MailError('the email was not sent (400 suppressed)', true, true);
    mailer.sendKept = async (m) => { if (m.to.startsWith('one@')) { mailer.tries.push(m); throw no; } return send(m); };
    await event(h, 'x:bounced');
    await minutes(60, 10);
    expect(mailer.tries.filter((m) => m.to.startsWith('one@'))).toHaveLength(1);
    expect(mailer.sent.map((m) => m.to)).toEqual(['two@labib.test']);
    expect(h.logs.join('\n')).toMatch(/address 1 of ALERT_EMAILS takes no mail/);
    expect(h.logs.join('\n')).not.toContain('one@');

    no = new MailError('the email service did not answer');
    await event(h, 'x:slow', 'first');
    await event(h, 'x:slow', 'second');
    await minutes(70, 10);
    expect(mailer.sent.filter((m) => m.text.includes('it: second'))).toHaveLength(1); // held up by nobody
    mailer.sendKept = send;
    await minutes(20, 10);
    // and it hears all of it at last, in one mail
    const late = mailer.sent.filter((m) => m.to.startsWith('one@'));
    expect(late).toHaveLength(1);
    expect(late[0]!.text).toMatch(/it: first[\s\S]*it: second/);
  });

  it('a storm: so many emails a day, then all of the rest together every four hours, and nothing is lost', async () => {
    const { h, mailer, minutes } = await withMail({ ALERT_EMAILS: TWO });
    const each = Math.floor(MAILS_A_DAY / 2);
    for (let i = 0; i < 60; i++) await event(h, `storm:${i}`, `thing-${i}`);
    expect(mailer.sent).toHaveLength(each * 2);
    await minutes(1);
    expect(mailer.sent).toHaveLength(each * 2 + 2);
    expect(mailer.subjects.at(-1)).toBe(`[Labib] ${60 - each} alerts`);
    for (const to of ['one@', 'two@']) {
      const all = mailer.sent.filter((m) => m.to.startsWith(to)).map((m) => m.text).join('\n');
      for (let i = 0; i < 60; i++) expect(all).toMatch(new RegExp(`it: thing-${i}\\b`));
    }
    // it goes on for two days, everything breaking again every hour
    const from = mailer.sent.length;
    for (let i = 0; i < 48; i++) { for (let j = 0; j < 8; j++) void h.ctx.alerts.event(`storm:${j}`, 'Broke', { key: `${i}-${j}`, text: `again-${i}-${j}` }); await minutes(60, 60); }
    expect(mailer.sent.length - from).toBeLessThanOrEqual(2 * (MAILS_A_DAY + (2 * DAY) / DIGEST_MS));
    await minutes(DIGEST_MS / MINUTE, 60);
    const all = mailer.sent.map((m) => m.text).join('\n');
    expect(all).toContain('again-47-7');
  });

  it('the month is used up: said in the log once, asked for again hours later, and mailed when it can be', async () => {
    const { h, mailer, minutes } = await withMail();
    const send = mailer.sendKept.bind(mailer);
    let tries = 0;
    mailer.sendKept = async () => { tries++; throw new MailError("ALERT: SNDR's emails for this month are used up (402 quota_exceeded)", true); };
    for (let i = 0; i < 20; i++) h.ctx.log("one-time code not sent: ALERT: SNDR's emails for this month are used up (402 quota_exceeded)");
    await h.ctx.alerts.settled();
    await minutes(5 * 60, 10);
    expect(tries).toBe(1);
    expect(h.logs.filter((l) => l.startsWith('ALERT [log] open'))).toHaveLength(1);
    mailer.sendKept = send;
    await minutes(2 * 60, 10);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.text).toContain('used up');
  });

  it('five addresses at most, each once', () => {
    const many = Array.from({ length: 6 }, (_, i) => `a${i}@x.test`).join();
    expect(() => loadConfig({ MEMORY_DB: '1', ALERT_EMAILS: many })).toThrow(/5 addresses at most/);
    expect(loadConfig({ MEMORY_DB: '1', ALERT_EMAILS: 'a@x.test,A@x.test' }).alertEmails).toEqual(['a@x.test']);
    expect(loadConfig({ MEMORY_DB: '1', ALERT_ACCOUNTS: many }).alertEmails).toHaveLength(5);
  });
});

describe('ready', () => {
  it('needs the database and a worker that was alive lately, and says nothing else', async () => {
    const { h } = await withMail();
    expect((await h.call('GET', '/health/ready')).status).toBe(503);
    expect((await h.call('GET', '/health')).status).toBe(200);
    h.advance(10_000);
    (h.worker as unknown as { movedAt: number }).movedAt = h.now();
    await h.worker.beat();
    const r = await h.call('GET', '/health/ready');
    expect([r.status, r.json]).toEqual([200, { ok: true, database: 'ok', worker: 'ok' }]);
    h.advance(WORKER_LATE_MS + 1000);
    expect((await h.call('GET', '/health/ready')).json).toEqual({ ok: false, database: 'ok', worker: 'late' });
    // a worker stuck on one job for a quarter of an hour doesn't say it is alive
    h.advance(15 * MINUTE);
    await h.worker.beat();
    expect((await h.call('GET', '/health/ready')).status).toBe(503);
  });

  it('a database that hangs is an answer within the limit, and is asked once however many ask', async () => {
    const { h } = await withMail();
    let asked = 0;
    h.ctx.repo.pulses.get = () => { asked += 1; return new Promise(() => undefined); };
    const ready = readiness(h.services, 30);
    expect(await Promise.all([ready(), ready(), ready()])).toEqual(Array(3).fill({ ok: false, database: 'down', worker: 'unknown' }));
    h.advance(10_000);
    await ready();
    expect(asked).toBe(1);
  });
});

/* the state is in the database: a restart repeats nothing, and of several processes one sends */
const pgUrl = await pgSchemaUrl();
const repos: Repo[] = [];
afterAll(async () => { for (const r of repos) await r.close(); });
for (const [name, two] of [
  ['memory', async () => { const r = memoryRepo(); return [r, r] as const; }],
  ...(pgUrl ? [['postgres', async () => { const r = [await pgRepo(pgUrl), await pgRepo(pgUrl)] as const; repos.push(...r); return r; }] as const] : []),
] as [string, () => Promise<readonly [Repo, Repo]>][]) {
  describe(`two processes (${name})`, () => {
    it('one mail for one problem, one reminder, one “over”', async () => {
      const [r1, r2] = await two();
      let at = Date.now();
      const clock = () => at;
      const a = await withMail({}, r1, { clock });
      const b = await withMail({}, r2, { clock });
      const sent = () => a.mailer.sent.length + b.mailer.sent.length;
      const both = async (f: (h: Harness) => Promise<void>) => {
        await Promise.all([a.h, b.h, a.h, b.h].map(f));
        await Promise.all([a.h.ctx.alerts.settled(), b.h.ctx.alerts.settled()]);
      };
      const down = (h: Harness) => h.ctx.alerts.state('relay:down', 'The relay doesn’t answer', [{ key: 'relay', text: 'HTTP 502' }]);
      await both(down);
      expect(sent()).toBe(1);
      for (let i = 0; i < 25; i++) { at += HOUR; await both(down); await both((h) => h.ctx.alerts.flushAll()); }
      expect(sent()).toBe(2);
      // a third process starts now: it repeats nothing
      const c = await withMail({}, r1, { clock });
      await down(c.h); await c.h.ctx.alerts.flushAll(); await c.h.ctx.alerts.settled();
      expect(c.mailer.sent).toHaveLength(0);
      await both((h) => h.ctx.alerts.state('relay:down', 'The relay doesn’t answer', []));
      at += SETTLE_MS;
      await both((h) => h.ctx.alerts.flushAll());
      expect(sent()).toBe(3);
    });

    it('a process that dies while it sends leaves the mail to the other', async () => {
      const [r1, r2] = await two();
      let at = Date.now() + 100 * DAY;
      const clock = () => at;
      const a = await withMail({}, r1, { clock });
      const b = await withMail({}, r2, { clock });
      a.mailer.sendKept = () => new Promise(() => undefined);
      void a.h.ctx.alerts.event('job:x', 'A job failed', { key: '1', text: 'one' });
      await new Promise((r) => setTimeout(r, 200));
      await b.h.ctx.alerts.flushAll();
      expect(b.mailer.sent).toHaveLength(0);
      at += 4 * MINUTE;
      await b.h.ctx.alerts.flushAll();
      expect(b.mailer.subjects).toEqual(['[Labib] Problem: A job failed']);
    });

    it('a storm in both shares one day’s emails', async () => {
      const [r1, r2] = await two();
      let at = Date.now() + 200 * DAY;
      const clock = () => at;
      const a = await withMail({}, r1, { clock });
      const b = await withMail({}, r2, { clock });
      const sent = () => a.mailer.sent.length + b.mailer.sent.length;
      const all = async (f: (h: Harness) => unknown) => { await Promise.all([f(a.h), f(b.h)]); await Promise.all([a.h.ctx.alerts.settled(), b.h.ctx.alerts.settled()]); };
      for (let i = 0; i < 30; i++) await all((h) => h.ctx.alerts.event(`both:${i}`, 'Broke', { key: '1', text: `thing-${i}` }));
      expect(sent()).toBeLessThanOrEqual(MAILS_A_DAY);
      expect(sent()).toBeGreaterThan(MAILS_A_DAY / 2);
      at += MINUTE;
      const before = sent();
      await all((h) => h.ctx.alerts.flushAll());
      expect(sent()).toBe(before + 1);
      const text = [...a.mailer.sent, ...b.mailer.sent].map((m) => m.text).join('\n');
      for (let i = 0; i < 30; i++) expect(text).toMatch(new RegExp(`thing-${i}\\b`));
    });

    it('a beat is noted once per gap', async () => {
      const [r1, r2] = await two();
      const got = await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2 ? r1 : r2).beat('t', 1000, 500)));
      expect(got.filter(Boolean)).toHaveLength(1);
      expect(await r1.beat('t', 1400, 500)).toBe(false);
      expect(await r2.beat('t', 1500, 500)).toBe(true);
    });
  });
}
