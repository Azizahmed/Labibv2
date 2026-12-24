import { describe, expect, it } from 'vitest';
import { HostProvider } from '../src/adapters/compute/host';
import { sealSecret } from '../src/panel/totp';
import { World } from './moveWorld';

const PASSWORD = 'AdminStrongPass#2026';
async function world() {
  const w = await World.make();
  for (const name of ['one', 'two']) await w.h.ctx.repo.computeHosts.insert({ id: name, url: `https://${name}.test`, token: sealSecret(w.h.ctx.config.serverSecret, 't'.repeat(40)), state: 'active', region: 'r', provider: 'p', computerDomain: `${name}.fake.test`, createdAt: 1, createdBy: 'test' });
  const signIn = async (email: string) => {
    const a = await w.h.services.auth.signUpPassword(email, PASSWORD);
    await w.h.ctx.repo.accounts.update(a.id, { emailVerified: true });
    const s = (await w.h.call('POST', '/v1/admin/login', { body: { email, password: PASSWORD } })).json as { token: string; panelToken: string };
    return (method: string, path: string, body?: unknown) => w.h.call(method, path, { token: s.token, headers: { 'x-panel-token': s.panelToken }, body });
  };
  return { w, owner: await signIn('boss@labib.bot'), viewer: await signIn('look@labib.bot') };
}

describe('moves from the admin console', () => {
  it('only an owner starts one, typed out, and it is written down', async () => {
    const { w, owner, viewer } = await world();
    const ask = { computerId: w.id, to: 'two', confirm: 'YOU@example.com ' };
    // nobody, a customer with their own token, a viewer
    expect((await w.h.call('POST', '/v1/admin/moves', { body: ask })).status).toBe(401);
    expect((await w.h.call('POST', '/v1/admin/moves', { token: w.token, body: ask })).status).toBe(401);
    expect((await w.h.call('POST', '/v1/admin/moves', { token: w.token, headers: { 'x-panel-token': 'x'.repeat(40) }, body: ask })).status).toBe(404);
    for (const [path, body] of [['/v1/admin/moves', ask], ['/v1/admin/servers/one/move-all', { to: 'two', confirm: 'one' }]] as const) {
      const r = await viewer('POST', path, body);
      expect([r.status, r.json.error.code], path).toEqual([403, 'readOnly']);
    }
    for (const confirm of ['', 'someone@else.com']) expect((await owner('POST', '/v1/admin/moves', { ...ask, confirm })).json.error.code).toBe('confirmMismatch');
    expect((await owner('POST', '/v1/admin/moves', { ...ask, to: 'nine' })).json.error.code).toBe('noServer');
    expect((await owner('POST', '/v1/admin/moves', { ...ask, to: 'One; rm' })).status).toBe(400);
    expect(await w.h.ctx.repo.moves.count({})).toBe(0);
    expect(await w.h.ctx.repo.panelAudit.count({ action: 'computer.move' })).toBe(0);

    const { id } = (await owner('POST', '/v1/admin/moves', ask)).json;
    expect(await w.h.ctx.repo.panelAudit.one({ action: 'computer.move' })).toMatchObject({ operator: 'boss@labib.bot', targetKind: 'computer', targetId: w.id, detail: { move: id, from: 'one', to: 'two' } });
    expect((await viewer('POST', `/v1/admin/moves/${id}/cancel`, {})).status).toBe(403);
    // removed servers and the ones in use
    expect((await owner('POST', '/v1/admin/servers/two/state', { state: 'removed' })).json.error.message).toMatch(/being moved/);
    let page = (await viewer('GET', '/v1/admin/moves')).json;
    expect(page.moves[0]).toMatchObject({ id, owner: 'you@example.com', from: 'one', to: 'two', step: 'queued', canCancel: true, canGoBack: false });
    expect(page.computers[0]).toMatchObject({ id: w.id, host: 'one', moving: true });
    expect(page.hosts.map((x: { name: string; arch: string; moves: boolean }) => [x.name, x.arch, x.moves])).toEqual([['one', 'arm64', true], ['two', 'arm64', true]]);
    // no address, key, token or archive hash rides along
    expect(JSON.stringify(page)).not.toMatch(/https?:|bk_|sha256|controlKey|providerId/);

    await w.until(w.over(), 'the move');
    page = (await owner('GET', '/v1/admin/moves')).json;
    expect(page.moves[0]).toMatchObject({ step: 'done', copy: 'kept', copyOn: 'one', canCancel: false, canGoBack: true });
    expect((await owner('POST', `/v1/admin/moves/${id}/cancel`, {})).json.error.code).toBe('tooLate');
    for (const what of ['back', 'forget']) expect((await owner('POST', `/v1/admin/moves/${id}/${what}`, { confirm: 'no' })).json.error.code).toBe('confirmMismatch');
    expect((await owner('POST', `/v1/admin/moves/${id}/forget`, { confirm: 'you@example.com' })).json).toEqual({ ok: true });
    await w.h.work();
    expect((await owner('GET', '/v1/admin/moves')).json.moves[0]).toMatchObject({ copy: 'deleted', canGoBack: false });
    expect((await owner('POST', `/v1/admin/moves/${id}/back`, { confirm: 'you@example.com' })).json.error.code).toBe('noCopy');
    expect(await w.wellOn('two')).toBeNull();
  });

  it('empties a server: it takes no new ones, and each of its computers goes', async () => {
    const { w, owner } = await world();
    expect((await owner('POST', '/v1/admin/servers/one/move-all', { to: 'two', confirm: 'two' })).json.error.code).toBe('confirmMismatch');
    expect((await owner('POST', '/v1/admin/servers/one/move-all', { to: null, confirm: 'one' })).json).toEqual({ started: 1, refused: [] });
    expect((await w.h.ctx.repo.computeHosts.get('one'))!.state).toBe('draining');
    expect(await w.h.ctx.repo.panelAudit.one({ action: 'server.move_all' })).toMatchObject({ targetId: 'one' });
    // asked again: said, and nothing doubled
    expect((await owner('POST', '/v1/admin/servers/one/move-all', { to: null, confirm: 'one' })).json).toMatchObject({ started: 0, refused: [{ owner: 'you@example.com', code: 'already' }] });
    await w.until(w.over(), 'the move');
    expect(await w.wellOn('two')).toBeNull();
  });
});

it('never sends one computer’s files into another’s, and hands a grant to nobody but the target', async () => {
  const seen: { url: string; body: string }[] = [];
  const f = (async (u: string, init?: RequestInit) => { seen.push({ url: u, body: String(init?.body ?? '') }); return Response.json(u.endsWith('/grant') ? { grant: 'g'.repeat(43), expiresAt: 1 } : { state: 'running' }); }) as typeof fetch;
  const p = new HostProvider([{ name: 'a', url: 'https://a.test', token: 'a'.repeat(32) }, { name: 'b', url: 'https://b.test', token: 'b'.repeat(32) }], { fetch: f });
  const archive = { backupId: 'bk1', sizeBytes: 1, sha256: 'a'.repeat(64), contentBytes: 2 };
  await expect(p.mover.send('a:c1', 'b:c2', 'k', archive)).rejects.toMatchObject({ refused: true });
  await expect(p.mover.send('a:c1', 'a:c1', 'k', archive)).rejects.toMatchObject({ refused: true });
  expect(seen).toEqual([]);
  await p.mover.send('a:c1', 'b:c1', 'k', archive);
  expect(seen.map((x) => x.url)).toEqual(['https://a.test/v1/computers/c1/backups/bk1/grant', 'https://b.test/v1/computers/c1/import']);
  // in a body, never in an address a proxy would log
  expect(JSON.parse(seen[1]!.body)).toMatchObject({ from: 'https://a.test', grant: 'g'.repeat(43), backupId: 'bk1' });
});
