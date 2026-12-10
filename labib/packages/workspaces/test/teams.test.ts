/**
 * Team workspaces on this computer (contract 2C): the registry follows the Labib account's teams each time the account
 * is read, and `workspaces.invite`, `join`, `requests`, `answer` and `team` (and `delete` and `restore` for a team) go
 * through the account, in a real AppuBot core switched the way the desktop app does it. The account here is a fake with
 * the backend's answers (labib/server's own tests hold the backend to them, and the client to its shapes).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { CloudAccountView, CloudTeam, CloudTeamSummary, Workspace } from '@appubot/protocol';
import { createCore } from '../../../../apps/desktop/src/main/core/app';
import type { CoreDeps, CorePaths } from '../../../../apps/desktop/src/main/core/context';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { pathsFor, planGate, Registry, registryFile, syncTeams, teamItemId, type TeamAccount } from '../src';
import { WorkspaceSwitcher } from '../src/switcher';
import { toWire } from '../src/host';

const summary = (id: string, name: string, more: Partial<CloudTeamSummary> = {}): CloudTeamSummary => ({ id, name, role: 'admin', members: 1, owner: true, plan: 'team', status: 'active', ...more });
const asTeam = (s: CloudTeamSummary): CloudTeam => ({ ...s, used: s.members, minMembers: 2, maxMembers: 5, people: [], canManage: s.role === 'admin' });
const view = (teams: CloudTeamSummary[], more: Partial<CloudAccountView> = {}): CloudAccountView => ({ signedIn: true, paired: false, readAt: Date.now(), teams: teams.map((t) => ({ team: asTeam(t), paired: false })), ...more });

describe('the registry follows the account’s teams', () => {
  let dir: string;
  let reg: Registry;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'labib-ws-teams-')); reg = new Registry(join(dir, 'workspaces.json')); });
  afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

  it('adds a team with its own mark, follows a rename, an archive and a restore, and drops a team left', () => {
    expect(syncTeams(reg, view([summary('team_a', 'Acme', { mark: { colour: 3, pattern: 9 } })]), 1)).toBe(true);
    const id = teamItemId('team_a');
    expect(id).toMatch(/^w[a-z0-9]{6,32}$/);
    expect(reg.get(id)).toMatchObject({ name: 'Acme', kind: 'team', mark: { colour: 3, pattern: 9 }, state: 'active', team: { id: 'team_a', owner: true, role: 'admin' } });
    // nothing new: nothing written
    expect(syncTeams(reg, view([summary('team_a', 'Acme', { mark: { colour: 3, pattern: 9 } })]), 2)).toBe(false);
    // a name chosen on this computer stays until the team itself is renamed
    reg.patch(id, { name: 'Acme (work)' });
    expect(syncTeams(reg, view([summary('team_a', 'Acme')]), 3)).toBe(false);
    expect(reg.get(id)!.name).toBe('Acme (work)');
    syncTeams(reg, view([summary('team_a', 'Acme Co')]), 4);
    expect(reg.get(id)!.name).toBe('Acme Co');
    syncTeams(reg, view([summary('team_a', 'Acme Co', { archivedAt: 500, purgeAt: 900 })]), 5);
    expect(reg.get(id)).toMatchObject({ state: 'archived', archivedAt: 500 });
    syncTeams(reg, view([summary('team_a', 'Acme Co')]), 6);
    expect(reg.get(id)!.state).toBe('active');
    expect(reg.get(id)!.archivedAt).toBeUndefined();
    // a team left, removed or purged goes; local workspaces stay
    syncTeams(reg, view([]), 7);
    expect(reg.get(id)).toBeUndefined();
    expect(reg.items().map((i) => i.id)).toEqual(['personal']);
  });

  it('a team’s mark already worn here gives it a free one; not read yet changes nothing; signed out drops the teams', () => {
    // Personal wears 0/0
    syncTeams(reg, view([summary('team_b', 'Beta', { mark: { colour: 0, pattern: 0 } })]), 1);
    const b = reg.get(teamItemId('team_b'))!;
    expect(b.mark.colour * 12 + b.mark.pattern).not.toBe(0);
    expect(syncTeams(reg, { signedIn: true, paired: false }, 2)).toBe(false);
    expect(syncTeams(reg, null, 2)).toBe(false);
    expect(syncTeams(reg, { signedIn: false, paired: false }, 3)).toBe(true);
    expect(reg.items().map((i) => i.id)).toEqual(['personal']);
  });

  it('keeps the team’s computer address once the account reads it, and the wire item carries it for the phone (2D)', () => {
    const computer = (publicUrl: string) => ({ state: 'running' as const, computer: { id: 'cmp_1', region: 'sa' as const, publicUrl, hostName: 'Acme', recentWakes: [] } });
    const withComputer = (url: string | null): CloudAccountView => ({
      signedIn: true, paired: false, readAt: Date.now(),
      teams: [{ team: asTeam(summary('team_c', 'Acme')), ...(url ? { computer: computer(url) } : {}), paired: false }],
    });
    const id = teamItemId('team_c');
    syncTeams(reg, withComputer(null), 1);
    expect(toWire(reg.get(id)!, 'personal').teamUrl).toBeUndefined();
    expect(syncTeams(reg, withComputer('https://acme1.c.labib.bot'), 2)).toBe(true);
    expect(reg.get(id)!.team).toMatchObject({ id: 'team_c', url: 'https://acme1.c.labib.bot' });
    expect(toWire(reg.get(id)!, 'personal')).toMatchObject({ team: 'team_c', teamUrl: 'https://acme1.c.labib.bot' });
    // a read without the computer (a team that failed to read) keeps the address it had
    expect(syncTeams(reg, withComputer(null), 3)).toBe(false);
    expect(reg.get(id)!.team).toMatchObject({ url: 'https://acme1.c.labib.bot' });
  });
});

describe('the plan gate reads the real account', () => {
  it('a running plan of one’s own or a team’s; an archived team’s doesn’t count; unreadable: allowed', () => {
    const at = Date.now();
    expect(planGate({ signedIn: true, readAt: at, account: { plan: 'starter', status: 'active' } })).toEqual({ allowed: true, basis: 'paid' });
    expect(planGate({ signedIn: true, readAt: at, account: { plan: 'starter', status: 'past_due' } })).toEqual({ allowed: true, basis: 'paid' });
    expect(planGate({ signedIn: true, readAt: at, account: { plan: 'starter', status: 'ended' } })).toEqual({ allowed: false });
    expect(planGate({ signedIn: true, readAt: at, account: {}, teams: [{ team: { plan: 'team', status: 'active' } }] })).toEqual({ allowed: true, basis: 'paid' });
    expect(planGate({ signedIn: true, readAt: at, account: {}, teams: [{ team: { plan: 'team', status: 'active', archivedAt: at } }] })).toEqual({ allowed: false });
    expect(planGate({ signedIn: true, readAt: at, account: {}, error: 'offline' })).toEqual({ allowed: true, basis: 'unknown' });
    expect(planGate(null)).toEqual({ allowed: true, basis: 'unknown' });
  });
});

/** the backend's answers, kept in memory; `calls` records what the host asked */
class FakeAccount implements TeamAccount {
  signedIn = true;
  teams: CloudTeamSummary[] = [];
  calls: string[] = [];
  requests = [{ id: 'jr_1', email: 'sara@example.com', name: 'Sara', at: 1000, expiresAt: 9000 }];
  joinAnswer: 'pending' | 'joined' | 'invalid_code' | 'offline' = 'pending';
  createAnswer: 'created' | 'checkout' = 'checkout';
  isSignedIn() { return this.signedIn; }
  async status() { return view(this.teams); }
  async joinCode(team: string) { this.calls.push(`joinCode ${team}`); return { code: 'K7QF-M2XR', link: 'https://labib.bot/j/K7QF-M2XR', expiresAt: 9000 }; }
  async join(code: string) {
    this.calls.push(`join ${code}`);
    if (this.joinAnswer === 'invalid_code') throw new RpcError('invalid_code', 'That code isn’t a Labib workspace’s.');
    if (this.joinAnswer === 'offline') throw new RpcError('cloud_unreachable', 'fetch failed');
    if (this.joinAnswer === 'joined') this.teams.push(summary('team_j', 'Joined', { role: 'member', owner: false, mark: { colour: 2, pattern: 2 } }));
    // the backend names the team only once the person is in
    return this.joinAnswer === 'joined' ? { status: this.joinAnswer, team: { id: 'team_j', name: 'Joined' } } : { status: this.joinAnswer };
  }
  async joinRequests(team: string) { this.calls.push(`joinRequests ${team}`); return { requests: this.requests }; }
  async answerJoin(team: string, rid: string, approve: boolean) { this.calls.push(`answerJoin ${team} ${rid} ${approve}`); return { ok: true as const }; }
  /** the members panel: the team's people as the backend lists them for the person asking */
  plan: CloudTeam['plan'] = 'business';
  canManage = true;
  people: CloudTeam['people'] = [
    { id: 'acc_me', email: 'me@example.com', role: 'admin', status: 'active', since: 1, you: true, owner: true, lastActiveAt: 900 },
    { id: 'acc_sara', email: 'sara@example.com', role: 'member', status: 'active', since: 2, lastActiveAt: 800 },
    { id: 'inv_1', email: 'omar@example.com', role: 'member', status: 'invited', since: 3, expiresAt: 9000 },
  ];
  private asked(team: string): CloudTeam { return { ...asTeam(summary(team, 'Acme', { plan: this.plan })), people: this.people, canManage: this.canManage }; }
  async team(team: string) { this.calls.push(`team ${team}`); return this.asked(team); }
  async suspendMember(team: string, memberId: string, suspended: boolean) {
    this.calls.push(`suspendMember ${team} ${memberId} ${suspended}`);
    if (!this.canManage) throw new RpcError('not_admin', 'Only an admin of this team can do that.');
    this.people = this.people.map((p) => (p.id === memberId ? { ...p, suspendedAt: suspended ? 5000 : undefined } : p));
    return this.asked(team);
  }
  async teamWorkspace(req: { name: string; mark: { colour: number; pattern: number } }) {
    this.calls.push(`teamWorkspace ${req.name} ${req.mark.colour}/${req.mark.pattern}`);
    if (this.createAnswer === 'checkout') return { status: 'checkout' as const, checkoutUrl: 'https://pay.example/c/1', sessionId: 'ord_1' };
    const t = summary('team_new', req.name, { mark: req.mark });
    this.teams.push(t);
    return { status: 'created' as const, team: t };
  }
  async archiveTeam(team: string) { this.calls.push(`archiveTeam ${team}`); this.teams = this.teams.map((t) => (t.id === team ? { ...t, archivedAt: 5000, purgeAt: 9000 } : t)); return { archivedAt: 5000, purgeAt: 9000 }; }
  async restoreTeam(team: string) { this.calls.push(`restoreTeam ${team}`); return { status: 'checkout' as const, checkoutUrl: 'https://pay.example/c/2', sessionId: 'ord_2' }; }
}

describe('team workspaces through the gateway', () => {
  let root: string;
  let personal: CorePaths;
  let registry: Registry;
  let sw: WorkspaceSwitcher;
  const acc = new FakeAccount();
  const clients: GatewayClient[] = [];

  async function owner(): Promise<GatewayClient> {
    const c = new GatewayClient({
      baseUrl: `http://127.0.0.1:${sw.core.gateway.port}`, token: sw.core.ownerToken, device: { id: 'owner-window', name: 'owner', platform: 'cli' },
      WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 10_000,
    });
    clients.push(c);
    await new Promise<void>((resolve, reject) => {
      const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(String(err))); } });
      c.connect();
    });
    return c;
  }
  const list = async (c: GatewayClient) => (await c.call('workspaces.list', {})).items as Workspace[];

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'labib-ws-team-core-'));
    personal = { dataDir: join(root, 'data'), botsRoot: join(root, 'home', 'Labib'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' };
    registry = new Registry(registryFile(personal));
    acc.teams = [summary('team_a', 'Acme', { mark: { colour: 5, pattern: 5 } }), summary('team_m', 'Partners', { role: 'member', owner: false, mark: { colour: 1, pattern: 1 } })];
    const deps: CoreDeps = {
      paths: pathsFor(personal, { id: 'personal' }),
      runtime: (hooks) => new FakeRuntime(hooks),
      openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
      version: '0.0.0-test', hostName: 'test-computer', log: silentLogger, validate: true, port: 0, quiet: true,
      computerBackends: () => [], helperTransport: () => null,
    };
    sw = new WorkspaceSwitcher({ personal, registry, make: createCore, deps, delayMs: 20, host: { planView: async () => null, account: () => acc } });
    await sw.core.start();
  });
  afterAll(async () => {
    for (const c of clients) c.close();
    await sw.stop();
    rmSync(root, { recursive: true, force: true });
  });

  it('the account’s teams are in the list once it is read, with their team; switching to one is the window’s', async () => {
    const c = await owner();
    // the host read the account when it started
    const items = await list(c);
    expect(items.map((i) => [i.name, i.kind, i.team])).toEqual([['Personal', 'local', undefined], ['Acme', 'team', 'team_a'], ['Partners', 'team', 'team_m']]);
    expect(items[1]!.mark).toEqual({ colour: 5, pattern: 5 });
    await expect(c.call('workspaces.switch', { id: teamItemId('team_a') })).rejects.toMatchObject({ code: 'unavailable' });
    // a later read (the account's own event) brings a renamed team
    acc.teams[1] = { ...acc.teams[1]!, name: 'Partners Co' };
    const updated = new Promise<Workspace[]>((r) => { const off = c.on('workspaces.updated', (p: { items: Workspace[] }) => { off(); r(p.items); }); });
    sw.core.ctx.bus.emit('cloudAccount.updated', view(acc.teams));
    expect((await updated).find((i) => i.team === 'team_m')?.name).toBe('Partners Co');
  });

  it('invite, requests and answer reach the team; a workspace on this computer has none', async () => {
    const c = await owner();
    const acme = teamItemId('team_a');
    expect(await c.call('workspaces.invite', { id: acme })).toEqual({ code: 'K7QF-M2XR', link: 'https://labib.bot/j/K7QF-M2XR', expiresAt: 9000 });
    expect(await c.call('workspaces.requests', { id: acme })).toEqual({ requests: [{ id: 'jr_1', email: 'sara@example.com', name: 'Sara', at: 1000 }] });
    expect(await c.call('workspaces.answer', { id: acme, requestId: 'jr_1', approve: true })).toEqual({ ok: true });
    expect(acc.calls).toEqual(expect.arrayContaining(['joinCode team_a', 'joinRequests team_a', 'answerJoin team_a jr_1 true']));
    await expect(c.call('workspaces.invite', { id: 'personal' })).rejects.toMatchObject({ code: 'invalid' });
  });

  it('the members panel: a team’s people with status and last activity, suspending by id, and the backend’s refusal as it is', async () => {
    const c = await owner();
    const acme = teamItemId('team_a');
    const list = await c.call('workspaces.members', { id: acme });
    expect(list).toEqual({ panel: true, canManage: true, members: [
      { id: 'acc_me', email: 'me@example.com', role: 'admin', status: 'active', since: 1, lastActiveAt: 900, you: true, owner: true },
      { id: 'acc_sara', email: 'sara@example.com', role: 'member', status: 'active', since: 2, lastActiveAt: 800 },
      { id: 'inv_1', email: 'omar@example.com', role: 'member', status: 'invited', since: 3 },
    ] });
    const after = await c.call('workspaces.suspendMember', { id: acme, memberId: 'acc_sara', suspended: true });
    expect(after.members.find((m) => m.id === 'acc_sara')!.status).toBe('suspended');
    expect((await c.call('workspaces.suspendMember', { id: acme, memberId: 'acc_sara', suspended: false })).members.find((m) => m.id === 'acc_sara')!.status).toBe('active');
    expect(acc.calls).toEqual(expect.arrayContaining(['team team_a', 'suspendMember team_a acc_sara true', 'suspendMember team_a acc_sara false']));
    // the Team plan keeps the simple list (the panel follows the plan's id); a member sees no open invites and can't suspend
    acc.plan = 'team';
    expect((await c.call('workspaces.members', { id: acme })).panel).toBe(false);
    acc.plan = 'scale'; acc.canManage = false;
    expect(await c.call('workspaces.members', { id: acme })).toMatchObject({ panel: false, canManage: false, members: [{ id: 'acc_me' }, { id: 'acc_sara' }] });
    await expect(c.call('workspaces.suspendMember', { id: acme, memberId: 'acc_sara', suspended: true })).rejects.toMatchObject({ code: 'not_admin' });
    // a workspace on this computer has no members
    await expect(c.call('workspaces.members', { id: 'personal' })).rejects.toMatchObject({ code: 'invalid' });
  });

  it('asking to join: pending, joined (the team appears), and the backend’s refusals as they are', async () => {
    const c = await owner();
    expect(await c.call('workspaces.join', { code: 'K7QF-M2XR' })).toEqual({ status: 'pending' });
    acc.joinAnswer = 'joined';
    const r = await c.call('workspaces.join', { code: 'https://labib.bot/j/K7QF-M2XR' });
    expect(r).toMatchObject({ status: 'joined', team: 'Joined', workspace: { kind: 'team', team: 'team_j', name: 'Joined' } });
    acc.joinAnswer = 'invalid_code';
    await expect(c.call('workspaces.join', { code: 'ZZZZ-ZZZZ' })).rejects.toMatchObject({ code: 'invalid_code' });
    acc.joinAnswer = 'offline';
    await expect(c.call('workspaces.join', { code: 'ZZZZ-ZZZZ' })).rejects.toMatchObject({ code: 'offline' });
    acc.signedIn = false;
    await expect(c.call('workspaces.join', { code: 'ZZZZ-ZZZZ' })).rejects.toMatchObject({ code: 'offline' });
    acc.signedIn = true;
  });

  it('a new team workspace: its mark must be free here; checkout answers its URL, created adds it at once', async () => {
    const c = await owner();
    await expect(c.call('workspaces.team', { name: 'Studio', mark: { colour: 5, pattern: 5 } })).rejects.toMatchObject({ code: 'mark_taken' });
    expect(await c.call('workspaces.team', { name: 'Studio', mark: { colour: 6, pattern: 1 } })).toEqual({ status: 'checkout', checkoutUrl: 'https://pay.example/c/1' });
    expect((await list(c)).some((i) => i.name === 'Studio')).toBe(false);
    acc.createAnswer = 'created';
    const r = await c.call('workspaces.team', { name: 'Studio', mark: { colour: 6, pattern: 1 } });
    expect(r).toMatchObject({ status: 'created', workspace: { name: 'Studio', kind: 'team', mark: { colour: 6, pattern: 1 }, team: 'team_new' } });
    expect(acc.calls.filter((x) => x.startsWith('teamWorkspace'))).toEqual(['teamWorkspace Studio 6/1', 'teamWorkspace Studio 6/1']);
  });

  it('a paired phone joins, gets invite codes and declines; buying a seat or a team, or archiving one, is the computer’s', async () => {
    const c = await owner();
    // pair a phone (`full`) as the desktop's QR does
    const info = await c.call('pairing.start', {});
    const res = await fetch(`http://127.0.0.1:${sw.core.gateway.port}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: info.code, device: { id: 'phone-dk', name: 'phone-dk', platform: 'ios' } }) });
    const phone = new GatewayClient({
      baseUrl: `http://127.0.0.1:${sw.core.gateway.port}`, token: ((await res.json()) as { token: string }).token, device: { id: 'phone-dk', name: 'phone-dk', platform: 'ios' },
      WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 10_000,
    });
    clients.push(phone);
    await new Promise<void>((resolve, reject) => {
      const off = phone.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(String(err))); } });
      phone.connect();
    });
    expect(phone.role).toBe('full');
    const acme = teamItemId('team_a');
    const before = acc.calls.length;
    // open to the phone
    expect(await phone.call('workspaces.invite', { id: acme })).toMatchObject({ code: 'K7QF-M2XR' });
    expect(await phone.call('workspaces.answer', { id: acme, requestId: 'jr_1', approve: false })).toEqual({ ok: true });
    acc.joinAnswer = 'pending';
    expect(await phone.call('workspaces.join', { code: 'K7QF-M2XR' })).toMatchObject({ status: 'pending' });
    // the computer's own window only, and nothing reaches the backend
    const n = acc.calls.length;
    await expect(phone.call('workspaces.answer', { id: acme, requestId: 'jr_1', approve: true })).rejects.toMatchObject({ code: 'desktop_only' });
    await expect(phone.call('workspaces.team', { name: 'Studio 2', mark: { colour: 7, pattern: 2 } })).rejects.toMatchObject({ code: 'desktop_only' });
    await expect(phone.call('workspaces.delete', { id: acme })).rejects.toMatchObject({ code: 'desktop_only', message: 'Do this from Labib on your computer.' });
    await expect(phone.call('workspaces.restore', { id: acme })).rejects.toMatchObject({ code: 'desktop_only', message: 'Do this from Labib on your computer.' });
    expect(acc.calls.length).toBe(n);
    expect(acc.calls.slice(before)).toEqual(['joinCode team_a', 'answerJoin team_a jr_1 false', expect.stringMatching(/^join/)]);
  });

  it('deleting a team: only its owner, archived on the backend; restoring it is a checkout', async () => {
    const c = await owner();
    await expect(c.call('workspaces.delete', { id: teamItemId('team_m') })).rejects.toMatchObject({ code: 'not_admin' });
    expect(await c.call('workspaces.delete', { id: teamItemId('team_a') })).toEqual({ outcome: 'archived' });
    expect((await list(c)).find((i) => i.team === 'team_a')).toMatchObject({ state: 'archived', archivedAt: 5000 });
    const back = await c.call('workspaces.restore', { id: teamItemId('team_a') });
    // still archived until the plan is paid; the account's next read brings it back
    expect(back).toMatchObject({ team: 'team_a', state: 'archived' });
    expect(acc.calls).toEqual(expect.arrayContaining(['archiveTeam team_a', 'restoreTeam team_a']));
    // the team archive is the backend's to purge: this computer's daily purge leaves it alone
    expect(registry.get(teamItemId('team_a'))).toBeDefined();
  });
});
