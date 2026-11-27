import { createHash, timingSafeEqual } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { HostdConfig } from './config';
import { DockerError } from './docker';
import { HostdError, type Hostd } from './hostd';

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
  port: z.number().int().min(1).max(65535),
  env: z.record(z.string(), z.string()),
});
const ResizeSchema = z.object({ cpu: z.number().positive().max(64), memoryMb: z.number().int().positive().max(1_048_576) });
const BackupSchema = z.object({ kind: z.enum(['nightly', 'manual']) });

/**
 * The API the backend calls (labib/server/src/adapters/compute/host.ts). Every route but `/health` needs
 * `Authorization: Bearer <HOSTD_TOKEN>`. Errors are `{ error: { code, message } }`.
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
  app.post('/v1/computers/:id/start', async (ctx) => ctx.json(await h.start(ctx.req.param('id'))));
  app.post('/v1/computers/:id/pause', async (ctx) => ctx.json(await h.pause(ctx.req.param('id'))));
  app.post('/v1/computers/:id/stop', async (ctx) => ctx.json(await h.stop(ctx.req.param('id'))));
  app.post('/v1/computers/:id/rebuild', async (ctx) => ctx.json(await h.rebuild(ctx.req.param('id'))));
  app.post('/v1/computers/:id/resize', async (ctx) => {
    const b = ResizeSchema.parse(await ctx.req.json());
    return ctx.json(await h.resize(ctx.req.param('id'), b.cpu, b.memoryMb));
  });
  app.delete('/v1/computers/:id', async (ctx) => { await h.delete(ctx.req.param('id')); return ctx.body(null, 204); });
  app.get('/v1/computers/:id/backups', async (ctx) => ctx.json({ backups: await h.listBackups(ctx.req.param('id')) }));
  app.post('/v1/computers/:id/backups', async (ctx) => ctx.json(await h.createBackup(ctx.req.param('id'), BackupSchema.parse(await ctx.req.json()).kind), 201));
  app.delete('/v1/computers/:id/backups/:bid', async (ctx) => { await h.deleteBackup(ctx.req.param('id'), ctx.req.param('bid')); return ctx.body(null, 204); });
  app.post('/v1/computers/:id/backups/:bid/restore', async (ctx) => { await h.restoreBackup(ctx.req.param('id'), ctx.req.param('bid')); return ctx.body(null, 204); });

  app.notFound((ctx) => ctx.json({ error: { code: 'not_found', message: 'Not found.' } }, 404));
  return app;
}
