import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { E } from '../errors';
import { PANEL_ROLES } from '../config';
import { can, type Operator } from '../panel/service';
import type { Services } from '../services';
import type { AccountRow } from '../db/tables';
import { claimCode } from './codes';
import { nowList } from './now';

/**
 * The routes of the panel's records and of what an owner does with them (`/v1/admin/ops…`), and the few that belong to
 * people themselves (`/v1/support/*`) and to everybody (`/v1/public/*`). Rules: service.ts, acts.ts, reports.ts.
 */
interface AdminMount {
  wrapRefusal<T>(fn: (c: Context, a: { op: Operator; token: string; panelToken: string }) => Promise<T>): (c: Context) => Promise<Response>;
  parseJson<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>>;
  clientIp(c: Context): string;
}
const Code = z.string().trim().min(1).max(12);
const Sure = z.object({ reason: z.string().max(500), confirm: z.string().max(254), code: Code });
const Record_ = z.object({
  status: z.string().max(40).optional(), title: z.string().max(400).optional(), accountId: z.string().max(80).nullish(), email: z.string().max(254).optional(), assignee: z.string().max(254).nullish(),
  dueAt: z.number().nullish(), amount: z.number().nullish(), data: z.record(z.string().max(40), z.unknown()).optional(),
});
const Staff = z.enum(PANEL_ROLES).exclude(['owner']);

export function mountOpsApi(app: Hono<any>, s: Services, { wrapRefusal, parseJson, clientIp }: AdminMount): void {
  const { ops, acts, reports, panel } = s;
  const id = (c: Context, name = 'id'): string => c.req.param(name) ?? '';

  /* the records */
  app.get('/v1/admin/ops', wrapRefusal(async (_c, { op }) => {
    const [summary, now, ready] = await Promise.all([ops.summary(op), nowList(s, op), reports.readiness(op)]);
    return { ...summary, now, ready };
  }));
  app.get('/v1/admin/ops/kind/:kind', wrapRefusal(async (c, { op }) => {
    const show = z.enum(['open', 'over', 'all']).catch('open').parse(c.req.query('show'));
    return ops.list(op, id(c, 'kind'), { show, q: c.req.query('q') ?? '', ...(c.req.query('account') ? { accountId: c.req.query('account')! } : {}) });
  }));
  app.post('/v1/admin/ops/kind/:kind', wrapRefusal(async (c, { op }) => ops.get(op, (await ops.create(op, id(c, 'kind'), await parseJson(c, Record_), clientIp(c))).id)));
  app.post('/v1/admin/ops/policies', wrapRefusal(async (c, { op }) => ops.addPolicies(op, (await parseJson(c, z.object({ lang: z.enum(['ar', 'en']) }))).lang, clientIp(c))));
  app.get('/v1/admin/ops/record/:id', wrapRefusal(async (c, { op }) => ops.get(op, id(c))));
  app.post('/v1/admin/ops/record/:id', wrapRefusal(async (c, { op }) => { await ops.update(op, id(c), await parseJson(c, Record_), clientIp(c)); return ops.get(op, id(c)); }));
  app.post('/v1/admin/ops/record/:id/note', wrapRefusal(async (c, { op }) => { await ops.note(op, id(c), await parseJson(c, z.object({ kind: z.enum(['note', 'in']), text: z.string().max(20_000) }))); return ops.get(op, id(c)); }));
  app.post('/v1/admin/ops/record/:id/reply', wrapRefusal(async (c, { op }) => { await ops.reply(op, id(c), await parseJson(c, z.object({ text: z.string().max(20_000), solved: z.boolean().optional() }))); return ops.get(op, id(c)); }));
  app.post('/v1/admin/ops/record/:id/renewed', wrapRefusal(async (c, { op }) => { await ops.renewed(op, id(c), clientIp(c)); return ops.get(op, id(c)); }));
  app.get('/v1/admin/ops/record/:id/readers', wrapRefusal(async (c, { op }) => ops.noticeReaders(op, id(c))));
  app.post('/v1/admin/ops/record/:id/send', wrapRefusal(async (c, { op }) => ops.sendNotice(op, id(c), { ...(await parseJson(c, z.object({ confirm: z.string().max(40), code: Code }))), ip: clientIp(c) })));
  app.get('/v1/admin/ops/record/:id/evidence', wrapRefusal(async (c, { op }) => acts.evidence(op, id(c))));

  /* reports and invoices */
  app.get('/v1/admin/reports', wrapRefusal(async (_c, { op }) => reports.money(op)));
  app.get('/v1/admin/invoices/missing', wrapRefusal(async (_c, { op }) => ({ items: await reports.uninvoiced(op) })));
  app.get('/v1/admin/payments/suspects', wrapRefusal(async (_c, { op }) => ({ items: await acts.suspects(op) })));

  /* what an owner does for one customer */
  app.get('/v1/admin/payments/:id/refund', wrapRefusal(async (c, { op }) => {
    const n = Number(c.req.query('amount'));
    return { ...(await acts.refundMeans(op, id(c), c.req.query('amount') ? n : undefined)), mayRefund: can(op.role, 'refund') };
  }));
  app.post('/v1/admin/payments/:id/refund', wrapRefusal(async (c, { op }) => acts.refund(op, id(c), { ...(await parseJson(c, Sure.extend({ halalas: z.number().optional(), once: z.boolean().optional() }))), ip: clientIp(c) })));
  app.post('/v1/admin/payments/:id/settled', wrapRefusal(async (c, { op }) => {
    await acts.settle(op, id(c), { ...(await parseJson(c, z.object({ reason: z.string().max(500) }))), ip: clientIp(c) });
    return { ok: true };
  }));
  app.post('/v1/admin/customers/:id/days', wrapRefusal(async (c, { op }) => acts.compensate(op, id(c), { ...(await parseJson(c, Sure.extend({ days: z.number() }))), ip: clientIp(c) })));
  app.post('/v1/admin/customers/:id/email', wrapRefusal(async (c, { op }) => acts.changeEmail(op, id(c), { ...(await parseJson(c, Sure.extend({ email: z.string().max(254) }))), ip: clientIp(c) })));
  app.post('/v1/admin/teams/:id/admin', wrapRefusal(async (c, { op }) => {
    await acts.teamAdmin(op, id(c), { ...(await parseJson(c, Sure.extend({ memberId: z.string().max(80), instead: z.string().max(80).nullish() }))), ip: clientIp(c) });
    return { ok: true };
  }));

  /* who is on the panel: names for whom a record is given to, and for an owner the whole list */
  app.get('/v1/admin/staff', wrapRefusal(async (_c, { op }) => {
    const all = await panel.staff();
    return can(op.role, 'staff') ? { items: all } : { items: all.map(({ email, role, writes }) => ({ email, role, writes })) };
  }));
  app.post('/v1/admin/staff', wrapRefusal(async (c, { op }) => panel.addStaff(op, { ...(await parseJson(c, z.object({ email: z.string().max(254), role: Staff, code: Code }))), ip: clientIp(c) })));
  app.post('/v1/admin/staff/:email/remove', wrapRefusal(async (c, { op }) => { await panel.removeStaff(op, id(c, 'email'), { ...(await parseJson(c, z.object({ code: Code }))), ip: clientIp(c) }); return { ok: true }; }));
  app.post('/v1/admin/staff/:email/authenticator', wrapRefusal(async (c, { op }) => panel.renewStaff(op, id(c, 'email'), { ...(await parseJson(c, z.object({ code: Code }))), ip: clientIp(c) })));

}

/** what anybody may read, with no account (http/app.ts lets these paths by) */
export const PUBLIC_OPS = ['/v1/public/status', '/v1/public/help'];

interface PeopleMount {
  account(c: Context<any>): AccountRow;
  body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>>;
  /** a code from inside an account is tried a few times only */
  codeGate(c: Context, email: string): void;
  mailGate(c: Context): void;
  locale(c: Context): 'ar' | 'en' | undefined;
}
export function mountPeopleOps(v1: Hono<any>, s: Services, m: PeopleMount): void {
  const { ops, emails, auth } = s;
  const shared = { 'cache-control': 'public, max-age=60' };
  v1.get('/public/status', async (c) => { c.set('ownHeaders', true); return c.json(await ops.publicStatus(), 200, shared); });
  v1.get('/public/help', async (c) => { c.set('ownHeaders', true); return c.json(await ops.publicHelp(), 200, shared); });

  /* a problem, told from the app or the account page */
  v1.get('/support/reports', async (c) => c.json({ items: await ops.reportsOf(m.account(c).id) }));
  v1.post('/support/reports', async (c) => {
    const b = await m.body(c, z.object({ category: z.enum(['complaint', 'problem', 'billing', 'account', 'suggestion', 'abuse']), text: z.string().min(1).max(5_000), app: z.string().max(20_000).optional(), channel: z.enum(['app', 'website']).default('app') }));
    return c.json(await ops.report(m.account(c), b));
  });
  v1.post('/support/reports/:id/reply', async (c) => {
    await ops.answer(m.account(c), c.req.param('id') ?? '', (await m.body(c, z.object({ text: z.string().min(1).max(5_000) }))).text);
    return c.json({ items: await ops.reportsOf(m.account(c).id) });
  });

  /* another email for the account: a code to the address it has now, then a link to the new one */
  v1.post('/account/email/code', async (c) => {
    const a = m.account(c);
    if (!a.emailVerified) throw E.emailUnverified();
    if (!s.ctx.config.otpSignIn) throw E.notFound('This server can’t send a code. Write to support.');
    m.mailGate(c);
    return c.json(await auth.requestOtp(a.email, m.locale(c)));
  });
  v1.post('/account/email', async (c) => {
    const a = m.account(c);
    m.codeGate(c, a.email);
    m.mailGate(c);
    const b = await m.body(c, z.object({ email: z.string().max(254), code: z.string().trim().length(6) }));
    const to = emails.address(b.email), no = await emails.refusal(a, to);
    if (no === 'same') throw E.invalid('That is your email already.');
    if (no === 'operator') throw E.conflict('This account runs Labib’s admin panel, so its email isn’t changed here.');
    await s.deletion.prove(a, b.code);
    // (said only to someone who proved who they are: that an address has an account tells about somebody else)
    if (no === 'taken') throw E.conflict('That email belongs to another account.');
    await emails.start(a, to, 'person');
    return c.json({ sent: true });
  });

  v1.post('/billing/code', async (c) => {
    const a = m.account(c);
    m.codeGate(c, `code:${a.id}`);
    return c.json(await claimCode(s.ctx, a, (await m.body(c, z.object({ code: z.string().min(1).max(60) }))).code));
  });
}
