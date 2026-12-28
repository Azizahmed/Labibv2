import { createHash, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { HostdConfig } from './config';
import { DockerError } from './docker';
import { HostdError, type Hostd, type Knock } from './hostd';
import { GRANT_HEADER, type Op } from './transfer';

/** fixed-window rate limit per key (the backend makes few calls; anything else is noise) */
export class RateLimit {
  private hits = new Map<string, { n: number; until: number }>();
  constructor(private perMin: number, private now: () => number = Date.now) {}
  hit(key: string): boolean {
    const t = this.now();
    const h = this.hits.get(key);
    if (!h || h.until <= t) {
      if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.until <= t) this.hits.delete(k);
      this.hits.set(key, { n: 1, until: t + 60_000 });
      return true;
    }
    h.n++;
    return h.n <= this.perMin;
  }
}

const same = (a: string, b: string): boolean => {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
};

const CreateSchema = z.object({
  idempotencyKey: z.string().min(1).max(200),
  cpu: z.number().positive().max(64),
  memoryMb: z.number().int().positive().max(1_048_576),
  diskGb: z.number().int().positive().max(10_000).optional(),
  port: z.number().int().min(1).max(65535),
  env: z.record(z.string(), z.string()),
  // a computer moving here from another host (README, "Moving computers")
  id: z.string().max(40).optional(),
  start: z.boolean().optional(),
  aliases: z.array(z.string().max(253)).max(20).optional(),
});
const KeySchema = z.object({ key: z.string().min(1).max(80) });
const ImportSchema = KeySchema.extend({
  from: z.string().min(1).max(300), grant: z.string().min(1).max(100), backupId: z.string().min(1).max(60),
  sizeBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), sha256: z.string().length(64), contentBytes: z.number().int().positive().nullish(),
});
const FillSchema = KeySchema.extend({ backupId: z.string().min(1).max(60), arch: z.string().min(1).max(16) });
// a copy off the server (README, "Copies off the server"): the backend's own id of the computer, its key, and addresses it signed
const StoreUrl = z.string().min(1).max(3000);
const OffsiteSchema = KeySchema.extend({ about: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/), secret: z.string().length(43), limitMs: z.number().int().positive().max(48 * 3_600_000) });
const SendSchema = OffsiteSchema.extend({ backupId: z.string().min(1).max(60), partBytes: z.number().int().min(1024).max(5 * 1024 ** 3), urls: z.array(StoreUrl).min(1).max(1000) });
const CheckSchema = OffsiteSchema.extend({ url: StoreUrl, storedBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), sizeBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), sha256: z.string().length(64) });
const FetchSchema = CheckSchema.extend({ backupId: z.string().min(1).max(60) });
const MovedSchema = z.object({ to: z.string().max(300).nullable() });
const ResizeSchema = z.object({ cpu: z.number().positive().max(64), memoryMb: z.number().int().positive().max(1_048_576), diskGb: z.number().int().positive().max(10_000).optional() });
const BackupSchema = z.object({ kind: z.enum(['nightly', 'manual']) });

const KNOCK_ANSWER: Record<Knock, { status: 404 | 503; message: string }> = {
  waking: { status: 503, message: 'Your Labib computer is waking up. Try again in a few seconds.' },
  asleep: { status: 503, message: 'Your Labib computer is asleep. Open Labib to wake it.' },
  stopped: { status: 503, message: 'Your Labib computer is stopped.' },
  not_ready: { status: 503, message: 'Your Labib computer is starting. Try again in a few seconds.' },
  unknown: { status: 404, message: 'No such computer.' },
};

/**
 * What a visitor of a shared page (`/p/<key>`, labib/packages/share) meets while the computer sleeps: while it wakes,
 * a short page in Arabic and English that loads again by itself in 5 seconds (by then the computer answers with the
 * page itself); otherwise that the page is not available now. Nothing of the computer's state beyond that, noindex, and
 * a policy that lets it do nothing but show itself.
 */
export const VISITOR_HEADERS: Readonly<Record<string, string>> = {
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};
export function visitorPage(waking: boolean): string {
  const [ar, en] = waking
    ? ['الصفحة قيد التحميل، وستفتح خلال ثوان.', 'This page is waking up. It opens in a few seconds.']
    : ['هذه الصفحة غير متاحة الآن. حاول مرة أخرى لاحقا.', 'This page isn’t available right now. Try again later.'];
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + `<meta name="robots" content="noindex, nofollow">${waking ? '<meta http-equiv="refresh" content="3">' : ''}<title>Labib</title>`
    + '<style>body{margin:0;padding:15vh 16px;text-align:center;font:15px/1.6 "IBM Plex Sans Arabic",system-ui,sans-serif;color:#1b1d20;background:#fff}'
    + '@media (prefers-color-scheme:dark){body{color:#f3f4f5;background:#16171a}}</style></head>'
    + `<body><p dir="rtl" lang="ar">${ar}</p><p dir="ltr" lang="en">${en}</p></body></html>`;
}

/**
 * The API the backend calls (labib/server/src/adapters/compute/host.ts). Every `/v1` route needs
 * `Authorization: Bearer <HOSTD_TOKEN>`. Errors are `{ error: { code, message } }`.
 *
 * `/knock/:id` takes KNOCK_TOKEN in `X-Labib-Knock`, not the backend's token: nginx calls it (127.0.0.1) when a
 * computer's address gets no answer from it, with the path that was asked in `X-Labib-Path` (`Hostd.knock`). hostd
 * listens on the host's loopback only and host1.labib.bot does not pass `/knock` on, so a computer can't reach it at all;
 * the token is the second lock.
 */
export function createApp(h: Hostd, c: HostdConfig, o: { now?: () => number; clientIp?: (ctx: Context) => string } = {}): Hono {
  const app = new Hono();
  const limit = new RateLimit(c.RATE_LIMIT_PER_MIN, o.now);
  const ip = o.clientIp ?? ((ctx: Context) => ctx.req.header('x-real-ip') ?? ctx.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'direct');

  app.onError((e, ctx) => {
    if (e instanceof HostdError) return ctx.json({ error: { code: e.code, message: e.message } }, e.status);
    if (e instanceof z.ZodError) return ctx.json({ error: { code: 'invalid', message: e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') } }, 400);
    if (e instanceof SyntaxError) return ctx.json({ error: { code: 'invalid', message: 'The body is not JSON.' } }, 400);
    const msg = e instanceof DockerError ? e.message : 'Internal error.';
    console.error(`${new Date().toISOString()} ${ctx.req.method} ${ctx.req.path}: ${(e as Error).message}`);
    return ctx.json({ error: { code: e instanceof DockerError ? 'docker_error' : 'internal', message: msg } }, 500);
  });

  app.get('/health', (ctx) => ctx.json({ ok: true }));

  const knocks = new RateLimit(60, o.now);
  app.post('/knock/:id', async (ctx) => {
    if (!same(ctx.req.header('x-labib-knock') ?? '', c.KNOCK_TOKEN)) return ctx.json({ error: { code: 'unauthorized', message: 'Bad token.' } }, 401);
    const id = ctx.req.param('id');
    if (!knocks.hit(id)) return ctx.json({ error: { code: 'rate_limited', message: 'Too many requests.' } }, 429);
    const path = ctx.req.header('x-labib-path') ?? '';
    const k = await h.knock(id, path);
    const a = KNOCK_ANSWER[k];
    const isVisitor = path === '/p' || path.startsWith('/p/');
    // Hold app channel knocks (`/secure`) briefly while the container boots so clients don't burn through exponential
    // backoff and stall 10-18 s after the gateway is already up. Shared-page visitors get the waking page immediately.
    let retryAfter: string | null = null;
    if (k === 'waking' && path === '/secure' && c.KNOCK_HOLD_SECONDS > 0) {
      const ready = await h.waitWake(id, c.KNOCK_HOLD_SECONDS * 1000);
      retryAfter = ready ? '1' : '5';
    } else if (k === 'waking' || k === 'not_ready') {
      retryAfter = isVisitor ? '3' : '5';
    }
    if (retryAfter) ctx.header('retry-after', retryAfter);
    ctx.header('cache-control', 'no-store');
    // a visitor of a shared page reads a page, not JSON (nginx hands this answer on as it is)
    if (isVisitor) {
      for (const [name, value] of Object.entries(VISITOR_HEADERS)) ctx.header(name, value);
      return ctx.body(visitorPage(k === 'waking' || k === 'not_ready'), a.status);
    }
    return ctx.json({ error: { code: k, message: a.message } }, a.status);
  });

  // another host fetches the archive of a computer moving there: no token of this host, but a grant good for one download of
  // that one archive (transfer.ts). It comes in a header, so no log of nginx's has it.
  const downloads = new RateLimit(30, o.now);
  app.get('/transfer', async (ctx) => {
    if (!downloads.hit(ip(ctx))) return ctx.json({ error: { code: 'rate_limited', message: 'Too many requests.' } }, 429);
    const d = await h.download(ctx.req.header(GRANT_HEADER) ?? '');
    if (!d) return ctx.json({ error: { code: 'not_found', message: 'Not found.' } }, 404);
    return new Response(Readable.toWeb(d.stream) as unknown as ReadableStream, {
      // nginx passes it on as it comes, instead of writing gigabytes to its own disk first
      headers: { 'content-type': 'application/octet-stream', 'content-length': String(d.sizeBytes), 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
    });
  });

  app.use('/v1/*', async (ctx, next) => {
    if (!limit.hit(ip(ctx))) return ctx.json({ error: { code: 'rate_limited', message: 'Too many requests.' } }, 429);
    const auth = ctx.req.header('authorization') ?? '';
    if (!auth.startsWith('Bearer ') || !same(auth.slice(7), c.HOSTD_TOKEN)) return ctx.json({ error: { code: 'unauthorized', message: 'Bad token.' } }, 401);
    await next();
  });

  app.get('/v1/info', async (ctx) => ctx.json(await h.info()));
  app.post('/v1/computers', async (ctx) => ctx.json(await h.create(CreateSchema.parse(await ctx.req.json())), 201));
  app.post('/v1/computers/lookup', async (ctx) => {
    const v = await h.lookup(z.object({ idempotencyKey: z.string().min(1).max(200) }).parse(await ctx.req.json()).idempotencyKey);
    return v ? ctx.json(v) : ctx.json({ error: { code: 'not_found', message: 'No computer was made with that key.' } }, 404);
  });
  app.get('/v1/computers/:id', async (ctx) => {
    const v = await h.get(ctx.req.param('id'));
    return v ? ctx.json(v) : ctx.json({ error: { code: 'not_found', message: 'No such computer.' } }, 404);
  });
  app.post('/v1/computers/:id/start', async (ctx) => {
    const b = (await ctx.req.json().catch(() => null)) as { copy?: unknown } | null;
    return ctx.json(await h.start(ctx.req.param('id'), { copy: b?.copy === true }));
  });
  app.post('/v1/computers/:id/pause', async (ctx) => ctx.json(await h.pause(ctx.req.param('id'))));
  app.post('/v1/computers/:id/stop', async (ctx) => ctx.json(await h.stop(ctx.req.param('id'))));
  app.post('/v1/computers/:id/rebuild', async (ctx) => ctx.json(await h.rebuild(ctx.req.param('id'))));
  app.post('/v1/computers/:id/resize', async (ctx) => {
    const b = ResizeSchema.parse(await ctx.req.json());
    return ctx.json(await h.resize(ctx.req.param('id'), b.cpu, b.memoryMb, b.diskGb));
  });
  app.delete('/v1/computers/:id', async (ctx) => { await h.delete(ctx.req.param('id'), { kept: ctx.req.query('kept') === '1' }); return ctx.body(null, 204); });
  app.get('/v1/computers/:id/backups', async (ctx) => ctx.json({ backups: await h.listBackups(ctx.req.param('id')) }));
  app.post('/v1/computers/:id/backups', async (ctx) => ctx.json(await h.createBackup(ctx.req.param('id'), BackupSchema.parse(await ctx.req.json()).kind), 201));
  app.delete('/v1/computers/:id/backups/:bid', async (ctx) => { await h.deleteBackup(ctx.req.param('id'), ctx.req.param('bid')); return ctx.body(null, 204); });
  app.post('/v1/computers/:id/backups/:bid/restore', async (ctx) => { await h.restoreBackup(ctx.req.param('id'), ctx.req.param('bid')); return ctx.body(null, 204); });

  // moving a computer to another host. export, import and fill take minutes: each is asked for with a key and answers at
  // once how it is going (`{state, result?, error?}`); asking again with the same key never does the work twice
  const op = (ctx: Context, x: Op | null) => (x ? ctx.json(x, x.state === 'running' ? 202 : 200) : ctx.json({ error: { code: 'unknown_key', message: 'Nothing was asked for with that key, or hostd started again since.' } }, 404));
  app.post('/v1/computers/:id/export', async (ctx) => op(ctx, await h.exportBackup(ctx.req.param('id'), KeySchema.parse(await ctx.req.json()).key)));
  app.post('/v1/computers/:id/import', async (ctx) => op(ctx, await h.importBackup(ctx.req.param('id'), ImportSchema.parse(await ctx.req.json()))));
  app.post('/v1/computers/:id/fill', async (ctx) => { const b = FillSchema.parse(await ctx.req.json()); return op(ctx, await h.fill(ctx.req.param('id'), b.key, b.backupId, b.arch)); });
  app.get('/v1/computers/:id/work/:what/:key', async (ctx) => op(ctx, await h.op(ctx.req.param('id'), z.enum(['export', 'import', 'fill', 'send', 'check']).parse(ctx.req.param('what')), ctx.req.param('key'))));
  // the same for a copy in a store off this server
  app.post('/v1/computers/:id/offsite/send', async (ctx) => op(ctx, await h.offsiteSend(ctx.req.param('id'), SendSchema.parse(await ctx.req.json()))));
  app.post('/v1/computers/:id/offsite/check', async (ctx) => op(ctx, await h.offsiteCheck(ctx.req.param('id'), CheckSchema.parse(await ctx.req.json()))));
  app.post('/v1/computers/:id/offsite/fetch', async (ctx) => op(ctx, await h.offsiteFetch(ctx.req.param('id'), FetchSchema.parse(await ctx.req.json()))));
  app.post('/v1/computers/:id/backups/:bid/grant', async (ctx) => { ctx.header('cache-control', 'no-store'); return ctx.json(await h.grant(ctx.req.param('id'), ctx.req.param('bid')), 201); });
  app.post('/v1/computers/:id/moved', async (ctx) => { await h.setMoved(ctx.req.param('id'), MovedSchema.parse(await ctx.req.json()).to); return ctx.body(null, 204); });

  app.notFound((ctx) => ctx.json({ error: { code: 'not_found', message: 'Not found.' } }, 404));
  return app;
}
