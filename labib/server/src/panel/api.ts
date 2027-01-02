import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { ApiError, E } from '../errors';
import type { Services } from '../services';
import { MoveRefusal } from '../services/moves';
import { PanelMoves } from './moves';
import { mountOpsApi } from '../ops/api';
import { isKind, KINDS, kindOf, mayRead, mayWrite } from '../ops/kinds';
import { allowed, can, CUSTOMER_SHOWS, FreeRefusal, PanelRefusal, type Operator, type PlanCell } from './service';

const KIND_NAMES = Object.keys(KINDS).filter(isKind);

const bearer = (c: Context): string | null => {
  const h = c.req.header('authorization');
  const m = h ? /^Bearer\s+(.+)$/i.exec(h) : null;
  return m ? m[1]!.trim() : null;
};

export interface AdminApiMount {
  clientIp(c: Context): string;
  passwordGate(c: Context, email: unknown): void;
  signInLimit(key: string): { ok: true } | { ok: false; retryAfter: number };
}

/**
 * JSON API for the operators' panel, which is on the website (`/v1/admin/*`), plus one-command VPS enrollment
 * (`GET /enrol.sh` and `POST /v1/hosts/enrol`).
 *
 * Every `/v1/admin/*` route checks:
 *   1. `PANEL_OPERATORS` is non-empty;
 *   2. Valid `Authorization: Bearer <account token>` belonging to an operator in `PANEL_OPERATORS`, or to staff an owner added;
 *   3. Valid `X-Panel-Token: <panel session token>` bound to that account & session, opened with an authenticator's code.
 * Non-operators never receive hints that the console exists.
 */
export function mountAdminApi(app: Hono<any>, s: Services, m: AdminApiMount): void {
  const { ctx, panel } = s;

  const parseJson = async <T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> => {
    let raw: unknown = {};
    const text = await c.req.text();
    if (text) {
      try { raw = JSON.parse(text); } catch { throw E.invalid('Invalid JSON body.'); }
    }
    const r = schema.safeParse(raw);
    if (!r.success) throw E.invalid(`${r.error.issues[0]?.path.join('.') || 'body'}: ${r.error.issues[0]?.message ?? 'invalid'}`);
    return r.data;
  };

  const requireAdmin = async (c: Context): Promise<{ op: Operator; token: string; panelToken: string }> => {
    if (!panel.enabled) throw E.notFound();
    const token = bearer(c);
    const panelToken = c.req.header('x-panel-token')?.trim();
    if (!token || !panelToken) throw E.unauthorized('Admin authentication required.');
    const { account, session } = await s.auth.authenticate(token);
    const op = await panel.operatorOf(account, session);
    if (!op) throw E.notFound();
    const ps = await panel.session(op, panelToken);
    if (!ps) throw E.unauthorized('Admin session expired. Sign in again.');
    return { op, token, panelToken };
  };

  const refused = (c: Context, e: PanelRefusal): Response => c.json({ error: { code: e.key, message: e.message } }, e.status);
  const wrapRefusal = <T>(fn: (c: Context, a: { op: Operator; token: string; panelToken: string }) => Promise<T>) => async (c: Context) => {
    const a = await requireAdmin(c);
    try {
      return c.json(await fn(c, a));
    } catch (e) {
      if (e instanceof PanelRefusal) return refused(c, e);
      if (e instanceof MoveRefusal) return c.json({ error: { code: e.code, message: e.message } }, 409);
      if (e instanceof FreeRefusal) return c.json({ error: { code: e.code, message: e.message } }, e.status);
      if (e instanceof Error && !('status' in e)) return c.json({ error: { code: 'bad_request', message: e.message } }, 400);
      throw e;
    }
  };

  /* ------------------------------------------------------------- admin login */

  app.post('/v1/admin/login', async (c) => {
    if (!panel.enabled) throw E.notFound();
    const b = await parseJson(c, z.object({
      email: z.string().min(3).max(254),
      password: z.string().min(1).max(1024),
      code: z.string().trim().max(12).optional(),
    }));
    m.passwordGate(c, b.email);
    // a wrong password, an unknown email, a customer and a closed account all get one answer
    const account = await s.auth.signInPassword(b.email, b.password).catch((e) => { throw e instanceof ApiError ? E.badCredentials() : e; });
    const who = await panel.mayEnter(account);
    if (!who) throw E.badCredentials();
    // no way in on a password alone: whoever reads an operator's email can set a new one. The authenticator comes first,
    // and only the server's own command makes an owner's (admin/panelEnrol.ts); staff get theirs from an owner
    if (!(await panel.enrolled(who.email))) {
      await panel.audit(who.email, 'sign_in.refused', { targetKind: 'operator', targetId: who.email, detail: { reason: 'no authenticator' }, ip: m.clientIp(c) });
      return refused(c, new PanelRefusal('notEnrolled', 403, { email: who.email }));
    }
    if (!b.code) return c.json({ step: 'totp', email: who.email, role: who.role });
    const web = await s.auth.createSession(account, { name: 'Admin Web Console', platform: 'web' });
    try {
      const ps = await panel.verify({ ...who, account, webSession: web.session }, b.code, m.clientIp(c));
      return c.json({ token: web.token, panelToken: ps.token, operator: { email: who.email, role: who.role, totpEnrolled: true } });
    } catch (e) {
      await s.auth.signOut(web.token);
      if (e instanceof PanelRefusal) return refused(c, e);
      throw e;
    }
  });

  app.get('/v1/admin/me', wrapRefusal(async (_c, { op }) => ({
    email: op.email, role: op.role, totpEnrolled: await panel.enrolled(op.email),
    // what this role may do, for the page to show no button that is refused
    can: allowed(op.role), reads: KIND_NAMES.filter((k) => mayRead(op.role, k)), writes: KIND_NAMES.filter((k) => mayWrite(op.role, k)),
    // and what each record it reads is made of, so the page's forms are the server's own list
    kinds: Object.fromEntries(KIND_NAMES.filter((k) => mayRead(op.role, k)).map((k) => [k, kindOf(k)])),
    computeProvider: ctx.config.COMPUTE_PROVIDER,
    publicUrl: ctx.config.publicUrl,
  })));

  app.post('/v1/admin/logout', wrapRefusal(async (c, { op, token, panelToken }) => {
    const ps = await panel.session(op, panelToken);
    if (ps) await panel.signOut(op, ps, m.clientIp(c));
    await s.auth.signOut(token);
    return { ok: true };
  }));

  /** without `money` a plan is its name, its status and its date: no amount, on any route */
  const noAmounts = <T extends { plan: PlanCell | null }>(op: Operator, x: T) => (can(op.role, 'money') || !x.plan ? x : { ...x, plan: { ...x.plan, monthlyHalalas: null, offer: null } });

  /* ------------------------------------------------------ overview & records */

  app.get('/v1/admin/overview', wrapRefusal(async (_c, { op }) => {
    const [all, hosts] = await Promise.all([panel.overview(), panel.hosts()]);
    // what Labib brings in is for who works with its money
    const overview = can(op.role, 'money') ? all : { ...all, monthlyHalalas: null, monthlyNetHalalas: null, received30Halalas: null };
    return { overview, hostsCount: hosts.length, hostsReachable: hosts.filter((h) => h.reachable).length };
  }));

  app.get('/v1/admin/customers', wrapRefusal(async (c, { op }) => {
    const show = z.enum(CUSTOMER_SHOWS).catch('all').parse(c.req.query('show'));
    const page = await panel.customers(c.req.query('q') ?? '', { show, before: c.req.query('before') });
    return { ...page, rows: page.rows.map((r) => noAmounts(op, r)) };
  }));
  app.get('/v1/admin/customers/:id', wrapRefusal(async (c, { op }) => {
    const d = await panel.customer(c.req.param('id') ?? '');
    if (!d) throw new PanelRefusal('noCustomer', 404);
    const del = await ctx.repo.accountDeletions.get(c.req.param('id') ?? '');
    const deletion = del && (del.status === 'waiting' || del.status === 'running') ? { askedAt: del.askedAt, deleteAt: del.deleteAt, by: del.by, started: del.status === 'running' } : null;
    return {
      ...d, line: noAmounts(op, d.line), payments: can(op.role, 'money') ? d.payments : null,
      canSuspend: can(op.role, 'suspend'), canFree: can(op.role, 'free'), canEmail: can(op.role, 'email'), canCompensate: can(op.role, 'compensate'),
      // an account that runs the panel is never deleted from it
      canDelete: can(op.role, 'delete') && !d.line.deleted && (!d.isOperator || !!deletion), deletion,
    };
  }));

  app.post('/v1/admin/customers/:id/suspend', wrapRefusal(async (c, { op }) => {
    const b = await parseJson(c, z.object({ reason: z.string().min(3).max(500), confirm: z.string().min(1).max(254) }));
    await panel.setSuspended(op, c.req.param('id') ?? '', true, { reason: b.reason, confirm: b.confirm, ip: m.clientIp(c) });
    return { ok: true };
  }));

  app.post('/v1/admin/customers/:id/unsuspend', wrapRefusal(async (c, { op }) => {
    const b = await parseJson(c, z.object({ reason: z.string().min(3).max(500), confirm: z.string().min(1).max(254) }));
    await panel.setSuspended(op, c.req.param('id') ?? '', false, { reason: b.reason, confirm: b.confirm, ip: m.clientIp(c) });
    return { ok: true };
  }));

  /**
   * Delete an account for someone who wrote to support (services/deletion.ts): the same wait and the same rules as their
   * own request. The operator types the customer's email and says in `reason` how they made sure it is them; the
   * authenticator's code comes last, after everything `deletion.ask` would refuse, as a code works once.
   */
  const Reason = z.string().max(500).default('');
  const reasonOf = (typed: string): string => {
    const reason = typed.trim();
    if (reason.length < 3) throw new PanelRefusal('reasonNeeded');
    return reason;
  };
  app.post('/v1/admin/customers/:id/delete', wrapRefusal(async (c, { op }) => {
    if (!can(op.role, 'delete')) throw new PanelRefusal('readOnly', 403);
    const id = c.req.param('id') ?? '';
    const b = await parseJson(c, z.object({ reason: Reason, confirm: z.string().max(254).default(''), code: z.string().trim().max(12).default('') }));
    const account = await ctx.repo.accounts.get(id);
    if (!account || account.deletedAt) throw new PanelRefusal('noCustomer', 404);
    if (await panel.isOperator(account)) throw E.conflict('This account runs Labib’s admin panel. Take it off the panel first.');
    if ((await s.deletion.info(account)).blockedBy.length) throw E.lastAdmin();
    const reason = reasonOf(b.reason);
    if (b.confirm.trim().toLowerCase() !== account.email.toLowerCase()) throw new PanelRefusal('confirmMismatch');
    await panel.takeCode(op, b.code, m.clientIp(c));
    const deletion = await s.deletion.ask(id, b.confirm, 'operator');
    await panel.audit(op.email, 'customer.delete', { targetKind: 'account', targetId: id, detail: { reason, deleteAt: deletion.deleteAt }, ip: m.clientIp(c) });
    return { deletion };
  }));
  app.post('/v1/admin/customers/:id/delete/undo', wrapRefusal(async (c, { op }) => {
    if (!can(op.role, 'delete')) throw new PanelRefusal('readOnly', 403);
    const id = c.req.param('id') ?? '';
    const reason = reasonOf((await parseJson(c, z.object({ reason: Reason }))).reason);
    await s.deletion.undo(id);
    await panel.audit(op.email, 'customer.delete_undo', { targetKind: 'account', targetId: id, detail: { reason }, ip: m.clientIp(c) });
    return { ok: true };
  }));

  app.post('/v1/admin/customers/:id/reset-link', wrapRefusal(async (c, { op }) => {
    if (!can(op.role, 'suspend')) throw new PanelRefusal('readOnly', 403);
    const id = c.req.param('id') ?? '';
    const account = await ctx.repo.accounts.get(id);
    if (!account || account.deletedAt) throw E.notFound('Account not found.');
    await panel.audit(op.email, 'customer.reset_link', { targetKind: 'account', targetId: id, ip: m.clientIp(c) });
    // customers have no password to reset: they sign in with a code sent to their email, and this is where
    return { url: `${ctx.config.publicUrl}/sign-in` };
  }));

  /** a free computer: for a customer (`accountId`) or an email that may have no account yet; `until` null: no end date */
  app.post('/v1/admin/free', wrapRefusal(async (c, { op }) => {
    const b = await parseJson(c, z.object({
      accountId: z.string().min(1).max(80).optional(),
      email: z.string().trim().min(3).max(254).optional(),
      name: z.string().max(120).optional(),
      plan: z.string().max(20),
      server: z.string().max(30).optional(),
      until: z.number().int().positive().nullable().optional(),
      replacePaid: z.boolean().optional(),
    }).refine((x) => !!x.accountId !== !!x.email, 'give either accountId or email'));
    return panel.giveFree(op, { ...b, ip: m.clientIp(c) });
  }));
  app.post('/v1/admin/customers/:id/free/end', wrapRefusal(async (c, { op }) => ({ ok: true, ...(await panel.endFree(op, c.req.param('id') ?? '', m.clientIp(c))) })));

  app.get('/v1/admin/teams', wrapRefusal(async (_c, { op }) => ({ items: (await panel.teams()).map((t) => noAmounts(op, t)) })));
  app.get('/v1/admin/teams/:id', wrapRefusal(async (c, { op }) => {
    const d = await panel.team(c.req.param('id') ?? '');
    if (!d) throw E.notFound('Team not found.');
    return { ...d, team: noAmounts(op, d.team) };
  }));

  app.get('/v1/admin/payments', wrapRefusal(async (c, { op }) => {
    if (!can(op.role, 'money')) throw new PanelRefusal('readOnly', 403);
    const before = Number(c.req.query('before'));
    return panel.payments(Number.isSafeInteger(before) && before > 0 ? before : undefined);
  }));

  app.get('/v1/admin/audit', wrapRefusal(async (_c, { op }) => {
    if (!can(op.role, 'audit')) throw new PanelRefusal('readOnly', 403);
    return { items: await panel.auditLog() };
  }));

  mountOpsApi(app, s, { wrapRefusal, parseJson, clientIp: m.clientIp });

  /* ------------------------------------ the free model agents start on (OpenCode) */

  app.get('/v1/admin/models', wrapRefusal(async () => s.freeModels.page()));
  app.post('/v1/admin/models', wrapRefusal(async (c, { op }) => {
    if (!can(op.role, 'models')) throw new PanelRefusal('readOnly', 403);
    const b = await parseJson(c, z.object({ first: z.string().max(100), second: z.string().max(100).nullable() }));
    if (b.first === b.second) throw new PanelRefusal('modelTwice');
    // checked against what OpenCode offers for nothing now, never against what the page says
    const offered = await s.freeModels.offered();
    if (!offered) throw new PanelRefusal('modelListDown', 502);
    for (const id of [b.first, b.second]) if (id !== null && !offered.some((x) => x.id === id)) throw new PanelRefusal('modelNotFree');
    const was = await s.freeModels.choice();
    await s.freeModels.save({ ...b, by: op.email });
    await panel.audit(op.email, 'models.free_default', { targetId: [b.first, b.second].filter(Boolean).join(', '), detail: { first: b.first, second: b.second, was }, ip: m.clientIp(c) });
    ctx.log(`panel: ${op.email} chose ${b.first}${b.second ? `, then ${b.second},` : ''} as the free model agents start on`);
    return s.freeModels.page();
  }));

  /* --------------------------------------------------- servers (VPS / hostd) */

  app.get('/v1/admin/servers', wrapRefusal(async () => ({
    computeProvider: ctx.config.COMPUTE_PROVIDER,
    items: await panel.hostDetails(),
  })));

  // (what a field must be is said by service.ts, in the refusal's own words; here only how long it may be)
  const Field = (max: number) => z.string().max(max).default('');
  const AuthCode = z.string().trim().max(12).default('');
  const where = { region: z.string().max(40).optional(), provider: z.string().max(40).optional(), computerDomain: z.string().max(120).optional() };
  app.post('/v1/admin/servers', wrapRefusal(async (c, { op }) => {
    const b = await parseJson(c, z.object({ name: Field(100), url: Field(200), token: Field(256), ...where, skipProbe: z.boolean().optional(), code: AuthCode }));
    return panel.addServer(op, { ...b, ip: m.clientIp(c) });
  }));

  app.post('/v1/admin/servers/:name/state', wrapRefusal(async (c, { op }) => {
    const b = await parseJson(c, z.object({ state: z.enum(['active', 'draining', 'removed']), confirm: Field(254), reason: z.string().max(500).optional(), code: AuthCode }));
    await panel.setServerState(op, c.req.param('name') ?? '', b.state, { confirm: b.confirm, reason: b.reason, code: b.code, ip: m.clientIp(c) });
    return { ok: true };
  }));

  /* ------------------------------------------ moving computers between servers */

  const moves = new PanelMoves(s);
  const Host = z.string().trim().toLowerCase().regex(/^[a-z0-9-]{1,30}$/);
  app.get('/v1/admin/moves', wrapRefusal(async () => moves.page()));
  app.post('/v1/admin/moves', wrapRefusal(async (c, { op }) => {
    const b = await parseJson(c, z.object({ computerId: z.string().min(1).max(80), to: Host.nullish(), confirm: z.string().max(254) }));
    return moves.start(op, { computerId: b.computerId, to: b.to ?? null, confirm: b.confirm, ip: m.clientIp(c) });
  }));
  app.post('/v1/admin/servers/:name/move-all', wrapRefusal(async (c, { op }) => {
    const b = await parseJson(c, z.object({ to: Host.nullish(), confirm: z.string().max(30) }));
    return moves.drain(op, { from: Host.parse(c.req.param('name') ?? ''), to: b.to ?? null, confirm: b.confirm, ip: m.clientIp(c) });
  }));
  app.post('/v1/admin/moves/:id/:what', wrapRefusal(async (c, { op }) => {
    const what = z.enum(['cancel', 'back', 'forget']).safeParse(c.req.param('what'));
    if (!what.success) throw E.notFound();
    const b = await parseJson(c, z.object({ confirm: z.string().max(254).optional(), force: z.boolean().optional() }));
    await moves.act(op, c.req.param('id') ?? '', { what: what.data, ...b, ip: m.clientIp(c) });
    return { ok: true };
  }));

  app.post('/v1/admin/servers/:name/test', wrapRefusal(async (c, { op }) => panel.testServer(op, c.req.param('name') ?? '')));

  app.post('/v1/admin/servers/enrol-token', wrapRefusal(async (c, { op }) => {
    const b = await parseJson(c, z.object({ name: Field(100), ...where, code: AuthCode }));
    return panel.createEnrolToken(op, { ...b, ip: m.clientIp(c) });
  }));

  /* -------------------------------------------- one-command VPS enrollment */

  app.post('/v1/hosts/enrol', async (c) => {
    const gate = m.signInLimit(`enrol:${m.clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const b = await parseJson(c, z.object({
      enrolToken: z.string().min(16).max(200),
      url: z.string().url().max(200),
      token: z.string().min(32).max(256),
    }));
    try {
      return c.json(await panel.completeEnrol({ ...b, ip: m.clientIp(c) }));
    } catch (e) {
      return c.json({ error: { code: 'enrol_failed', message: e instanceof Error ? e.message : String(e) } }, 400);
    }
  });

  app.get('/enrol.sh', (c) => {
    const api = ctx.config.publicUrl;
    const script = `#!/usr/bin/env bash
set -euo pipefail
# Labib VPS Host Enrolment Script (served by ${api}/enrol.sh)
# Required env: LABIB_ENROL, LABIB_HOST_NAME (e.g. host2)
# Optional env: LABIB_HOST_URL (default https://\${LABIB_HOST_NAME}.labib.bot), LABIB_COMPUTER_DOMAIN (default \${LABIB_HOST_NAME}.c.labib.bot), LABIB_MAX_COMPUTERS (default 2)

: "\${LABIB_ENROL:?Set LABIB_ENROL from Labib Admin Console -> Servers -> Add Server}"
: "\${LABIB_HOST_NAME:?Set LABIB_HOST_NAME (e.g. host2)}"
LABIB_HOST_URL="\${LABIB_HOST_URL:-https://\${LABIB_HOST_NAME}.labib.bot}"
LABIB_COMPUTER_DOMAIN="\${LABIB_COMPUTER_DOMAIN:-"\${LABIB_HOST_NAME}.c.labib.bot"}"
LABIB_MAX_COMPUTERS="\${LABIB_MAX_COMPUTERS:-2}"

echo "==> Enrolling Labib compute host '\${LABIB_HOST_NAME}' (\${LABIB_HOST_URL})..."
mkdir -p /srv/labib/backups /etc/nginx/labib/certs /etc/nginx/labib/map /var/lib/labib-acme
chown 1000:1000 /etc/nginx/labib/map /srv/labib/backups
touch /etc/nginx/labib/map/computers.map && chown 1000:1000 /etc/nginx/labib/map/computers.map

rnd() { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \\n'; }
HOSTD_TOKEN="\$(rnd)"
KNOCK_TOKEN="\$(rnd)"
(
  umask 077
  printf 'HOSTD_TOKEN=%s\\nKNOCK_TOKEN=%s\\nMAX_COMPUTERS=%s\\nCOMPUTER_DOMAIN=%s\\n' \\
    "\$HOSTD_TOKEN" "\$KNOCK_TOKEN" "\$LABIB_MAX_COMPUTERS" "\$LABIB_COMPUTER_DOMAIN" > /srv/labib/hostd.env
  printf 'proxy_set_header X-Labib-Knock "%s";\\n' "\$KNOCK_TOKEN" > /etc/nginx/labib/knock-token.conf
)

if [ ! -d /srv/labib/src ]; then
  git clone https://github.com/Azizahmed/Labibv2 /srv/labib/src
else
  git -C /srv/labib/src pull --ff-only
fi

rm -rf /srv/labib/ctx && mkdir -p /srv/labib/ctx
git -C /srv/labib/src archive HEAD | tar -x -C /srv/labib/ctx
cd /srv/labib/ctx
docker build -f Dockerfile.hostd -t labib-hostd:latest .
docker build -f labib/images/computer/Dockerfile -t labib-computer:latest .

cd /srv/labib/ctx/labib/hostd/deploy
docker compose -p labib-hostd up -d

echo "==> Registering \${LABIB_HOST_NAME} with ${api}..."
curl -fsS -X POST "${api}/v1/hosts/enrol" \\
  -H 'content-type: application/json' \\
  -d "{\\"enrolToken\\":\\"\${LABIB_ENROL}\\",\\"url\\":\\"\${LABIB_HOST_URL}\\",\\"token\\":\\"\${HOSTD_TOKEN}\\"}"
echo ""
echo "==> Done! \${LABIB_HOST_NAME} is now active in Labib."
`;
    c.header('content-type', 'text/plain; charset=utf-8');
    return c.body(script);
  });
}
