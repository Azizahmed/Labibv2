import { describe, expect, it } from 'vitest';
import { build } from '../src/build';
import { loadConfig } from '../src/config';
import { panelEnrolCommand } from '../src/admin/panelEnrol';
import { totpAt, TOTP_STEP_MS } from '../src/panel/totp';

const BASE_ENV = {
  MEMORY_DB: '1',
  SERVER_SECRET: 's'.repeat(40),
  COMPUTE_PROVIDER: 'host',
  COMPUTE_HOSTS: JSON.stringify([{ name: 'host1', url: 'https://host1.test', token: 'a'.repeat(40) }]),
  PANEL_OPERATORS: 'admin@labib.bot=owner',
};

describe('web customer portal & technical admin API', () => {
  it('supports CORS, profile update, password change, billing history, and dynamic VPS management', async () => {
    const probed: string[] = [];
    const hostFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      probed.push(url);
      if (url.startsWith('https://host1.test') || url.startsWith('https://host2.test') || url.startsWith('https://host3.test')) {
        return new Response(JSON.stringify({ computers: 1, running: 1, maxComputers: 4, memAvailableMb: 6144, image: 'labib-computer:latest', imagePresent: true }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('down', { status: 502 });
    }) as typeof fetch;

    let ahead = 0;
    const b = await build(loadConfig(BASE_ENV), { hostFetch, clock: () => Date.now() + ahead });
    const req = (path: string, init: RequestInit = {}) => b.app.request(path, init);

    // 1. CORS preflight from CranL preview URL
    const pre = await req('/v1/overview', { method: 'OPTIONS', headers: { origin: 'https://labib-site-abc123.cranl.net' } });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('https://labib-site-abc123.cranl.net');

    // 2. Sign up customer & update profile + password + view billing history
    const signUp = await req('/v1/auth/password/sign-up', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'user@example.com', password: 'StrongPassword#2026', name: 'Aziz', device: { name: 'Web', platform: 'web' } }),
    });
    expect(signUp.status).toBe(200);
    const { token } = (await signUp.json()) as { token: string };

    const prof = await req('/v1/account/profile', {
      method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Aziz Al-Saud', phone: '0551234567' }),
    });
    expect(prof.status).toBe(200);
    const profJson = (await prof.json()) as { name: string };
    expect(profJson.name).toBe('Aziz Al-Saud');

    const pwRes = await req('/v1/account/password', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'StrongPassword#2026', newPassword: 'NewerStrongPassword#2026' }),
    });
    expect(pwRes.status).toBe(200);

    const pays = await req('/v1/billing/payments', { headers: { authorization: `Bearer ${token}` } });
    expect(pays.status).toBe(200);
    expect(((await pays.json()) as { items: unknown[] }).items).toEqual([]);

    // 3. Technical admin login & server management
    const adminAccount = await b.services.auth.signUpPassword('admin@labib.bot', 'AdminStrongPass#2026', 'Admin');
    await b.ctx.repo.accounts.update(adminAccount.id, { emailVerified: true });
    const secret = /secret: ([A-Z2-7]+)/.exec(await panelEnrolCommand(b.services, ['admin@labib.bot']))![1]!;
    const login = await req('/v1/admin/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@labib.bot', password: 'AdminStrongPass#2026', code: totpAt(secret, Math.floor(Date.now() / TOTP_STEP_MS)) }),
    });
    expect(login.status).toBe(200);
    const admin = (await login.json()) as { token: string; panelToken: string; operator: { email: string; role: string } };
    expect(admin.operator.role).toBe('owner');
    const adminHeaders = { authorization: `Bearer ${admin.token}`, 'x-panel-token': admin.panelToken, 'content-type': 'application/json' };

    // each code works once, so the clock goes on by one before the next
    const code = () => { ahead += TOTP_STEP_MS; return totpAt(secret, Math.floor((Date.now() + ahead) / TOTP_STEP_MS)); };

    // Add host2 directly from website API
    const add = await req('/v1/admin/servers', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ name: 'host2', url: 'https://host2.test', token: 'b'.repeat(40), region: 'riyadh-1', provider: 'hostinger', computerDomain: 'host2.c.labib.bot', code: code() }),
    });
    expect(add.status).toBe(200);
    const added = (await add.json()) as { host: { name: string; reachable: boolean } };
    expect(added.host).toMatchObject({ name: 'host2', reachable: true });

    // Verify host2 appears in GET /v1/admin/servers and never leaks token
    const listRes = await req('/v1/admin/servers', { headers: adminHeaders });
    const listText = await listRes.text();
    expect(listText).not.toContain('b'.repeat(40));
    const list = JSON.parse(listText) as { items: { name: string }[] };
    expect(list.items.map((x) => x.name)).toEqual(['host1', 'host2']);

    // One-command VPS enrollment flow for host3
    const enr = await req('/v1/admin/servers/enrol-token', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ name: 'host3', region: 'riyadh-1', provider: 'contabo', code: code() }),
    });
    expect(enr.status).toBe(200);
    const enrData = (await enr.json()) as { token: string; command: string };
    expect(enrData.command).toContain('/enrol.sh');

    const complete = await req('/v1/hosts/enrol', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enrolToken: enrData.token, url: 'https://host3.test', token: 'c'.repeat(40) }),
    });
    expect(complete.status).toBe(200);

    // Drain & remove host3
    const drain = await req('/v1/admin/servers/host3/state', { method: 'POST', headers: adminHeaders, body: JSON.stringify({ state: 'draining', confirm: 'host3' }) });
    expect(drain.status).toBe(200);
    const rem = await req('/v1/admin/servers/host3/state', { method: 'POST', headers: adminHeaders, body: JSON.stringify({ state: 'removed', confirm: 'host3', reason: 'A test server', code: code() }) });
    expect(rem.status).toBe(200);

    // The link an operator passes on to a customer: where they sign in, with a code
    const cust = await b.ctx.repo.accounts.one({ email: 'user@example.com' });
    const resetLink = await req(`/v1/admin/customers/${cust!.id}/reset-link`, { method: 'POST', headers: adminHeaders });
    expect(resetLink.status).toBe(200);
    expect(((await resetLink.json()) as { url: string }).url).toMatch(/\/sign-in$/);
    expect(probed.some((u) => u.includes('host2.test/v1/info'))).toBe(true);

    await b.close();
  });
});
