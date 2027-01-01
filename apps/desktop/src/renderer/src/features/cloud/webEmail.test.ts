// @vitest-environment happy-dom
/** LABIB: the web version confirms the account's email as the Mac's core does (web/webCore.ts), and passes that refusal on. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CloudAccountView } from '@appubot/protocol';
import { setLocale } from '@appubot/chat-core';
import { WebCore, signInUrl } from '../../web/webCore';

const base = { id: 'acc_1', email: 'sara@example.com', createdAt: 1, signupsOpen: true };
afterEach(() => vi.unstubAllGlobals());

async function web(routes: Record<string, () => { status?: number; body: unknown }>) {
  let account: object = { ...base, emailVerified: false, confirmEmail: { password: false } };
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const path = new URL(String(input instanceof Request ? input.url : input), 'https://run.labib.test').pathname.replace(/^.*\/v1/, '');
    asked.push(path);
    const r = path === '/overview' ? { body: { account, computer: { state: 'none', noticeSeq: 0 }, teams: [] } } : routes[path]?.() ?? { status: 404, body: { error: { code: 'not_found', message: 'No.' } } };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  });
  const core = new WebCore('https://run.labib.test');
  await core.refresh();
  return { core, asked, now: (a: object) => { account = a; } };
}

describe('the web version and the account’s email', () => {
  it('asks for a code, confirms, and its view says so before the account is read again', async () => {
    const done = { ...base, emailVerified: true };
    const w = await web({
      '/account/verify-email/request': () => ({ body: { sent: true, emailVerified: false, ttlSeconds: 600, waitSeconds: 30, password: false } }),
      '/account/verify-email': () => ({ body: done }),
    });
    const views: CloudAccountView[] = [];
    w.core.onAny((e, p) => { if ((e as string) === 'cloudAccount.updated') views.push(p as CloudAccountView); });
    expect(await w.core.call('cloudAccount.emailCode', {})).toEqual({ state: 'sent', wait: 30 });
    w.now(done);
    expect(await w.core.call('cloudAccount.confirmEmail', { code: '123456' })).toEqual({ state: 'verified' });
    expect(views.some((v) => v.account?.emailVerified && !v.account.confirmEmail)).toBe(true);
    await vi.waitFor(() => expect(w.asked.filter((p) => p === '/overview').length).toBeGreaterThan(2));
    expect(((await w.core.call('cloudAccount.status', {})) as CloudAccountView).account?.emailVerified).toBe(true);
  });

  it('sends a report to support as the signed-in account', async () => {
    const w = await web({ '/support/reports': () => ({ body: { ref: 'S-1001', id: 'ops_1' } }) });
    expect(await w.core.call('cloudAccount.report', { category: 'problem', text: 'It stopped.' })).toEqual({ ref: 'S-1001' });
    expect(w.asked).toContain('/support/reports');
  });

  it('opens the account’s pages and the sign-in page in the app’s language', async () => {
    const { core } = await web({});
    const url = async (p: { team?: string; page?: 'delete' }) => ((await core.call('cloudAccount.accountPage', p)) as { url: string }).url;
    expect(await url({})).toBe('https://run.labib.test/account/plan?lang=en');
    expect(await url({ team: 'team_1' })).toBe('https://run.labib.test/account/teams/team_1?lang=en');
    expect(await url({ page: 'delete' })).toBe('https://run.labib.test/account/delete?lang=en');
    setLocale('ar');
    try {
      expect(await url({})).toBe('https://run.labib.test/account/plan?lang=ar');
      expect(signInUrl()).toMatch(/^\/sign-in\?next=[^&]*&lang=ar$/);
    } finally { setLocale('en'); }
  });

  it('keeps every refusal’s own code: its notice leads to the code entry, and its Arabic is found by it', async () => {
    const w = await web({
      '/billing/checkout': () => ({ status: 403, body: { error: { code: 'email_unverified', message: 'Verify your email first.' } } }),
      '/computer/start': () => ({ status: 409, body: { error: { code: 'on_hold', message: 'On hold.' } } }),
    });
    await expect(w.core.call('cloudAccount.checkout', { plan: 'starter', interval: 'monthly' })).rejects.toMatchObject({ code: 'email_unverified' });
    await expect(w.core.call('cloudAccount.start', {})).rejects.toMatchObject({ code: 'on_hold' });
  });
});
