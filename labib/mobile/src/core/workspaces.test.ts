import { describe, expect, test } from 'vitest';
import { GatewayError } from '@appubot/client';
import { WorkspaceSchema, type Workspace } from '@appubot/protocol';
import type { Computer } from './computers';
import { translate } from './i18n';
import { ar, en } from './strings';
import { workspacesEn } from './workspacesStrings';
import {
  SWITCH_WAIT_MS, emptyWorkspaces, forgetComputer, hostOf, joinInput, listUnavailable, nameList, newProblem, parseLists, pickAction, requestSwitch,
  resynced, shownWorkspace, switchTimedOut, switcherItems, teamComputer, withItem, withList, workspaceName,
} from './workspaces';

const ws = (over: Partial<Workspace>): Workspace => ({ id: 'wstudio123', name: 'Studio', kind: 'local', mark: { colour: 4, pattern: 7 }, state: 'active', current: false, createdAt: 2, muted: false, ...over });
const pc = (over: Partial<Computer>): Computer => ({ id: 'pc_home', name: 'Sara’s PC', hosts: ['192.168.1.20'], port: 8899, deviceId: 'd1', role: 'full', pairedAt: 1, ...over });

const personal = ws({ id: 'personal', name: 'Personal', current: true, createdAt: 1, mark: { colour: 0, pattern: 0 } });
const studio = ws({});
const acme = ws({ id: 'wtacme', name: 'Acme', kind: 'team', team: 'team_a', teamUrl: 'https://acme1.c.labib.bot', createdAt: 3, mark: { colour: 2, pattern: 1 } });
const old = ws({ id: 'wold', name: 'Old', state: 'archived', createdAt: 0 });
const home = pc({});
const acmePc = pc({ id: 'pc_acme', name: 'Acme', hosts: ['acme1.c.labib.bot'], port: 443 });

describe('the switcher’s list and the one on screen', () => {
  test('Personal first, then in the order made; archived ones stay on the computer’s Settings', () => {
    expect(switcherItems([acme, old, studio, personal]).map((w) => w.id)).toEqual(['personal', 'wstudio123', 'wtacme']);
  });

  test('Personal in the phone’s own word until it is renamed', () => {
    expect(workspaceName(personal, 'الشخصية')).toBe('الشخصية');
    expect(workspaceName({ id: 'personal', name: 'Home' }, 'الشخصية')).toBe('Home');
    expect(workspaceName(studio, 'x')).toBe('Studio');
  });

  test('the computer’s own current one; nothing for a computer with none, or one not read yet', () => {
    const m = withList(emptyWorkspaces(), 'pc_home', [personal, studio, acme]);
    const shown = shownWorkspace(m, [home], 'pc_home');
    expect(shown).toMatchObject({ kind: 'local', home: 'pc_home', current: { id: 'personal' } });
    expect(shownWorkspace(emptyWorkspaces(), [home], 'pc_home').kind).toBe('none');
    expect(shownWorkspace(withList(emptyWorkspaces(), 'pc_home', []), [home], 'pc_home').kind).toBe('none');
    expect(shownWorkspace(m, [home], null).kind).toBe('none');
  });

  test('on a team’s computer: that team, known from the person’s own computer’s list', () => {
    let m = withList(emptyWorkspaces(), 'pc_home', [personal, studio, acme]);
    m = withList(m, 'pc_acme', []);
    const shown = shownWorkspace(m, [home, acmePc], 'pc_acme');
    expect(shown).toMatchObject({ kind: 'team', home: 'pc_home', current: { id: 'wtacme' } });
    // unpaired from the home computer: nothing to tell which team it is
    expect(shownWorkspace(m, [acmePc], 'pc_acme').kind).toBe('none');
  });

  test('muting one updates it in place; an unpaired computer’s list goes', () => {
    let m = withList(emptyWorkspaces(), 'pc_home', [personal, studio]);
    m = withItem(m, 'pc_home', { ...personal, muted: true });
    expect(m.lists.pc_home!.find((w) => w.id === 'personal')!.muted).toBe(true);
    expect(forgetComputer(m, 'pc_home').lists).toEqual({});
    expect(forgetComputer(m, 'pc_x')).toBe(m);
  });

  test('a computer that can’t list them (an older one, a view-only phone) shows nothing; a dropped line keeps what was read', () => {
    expect(listUnavailable('unavailable')).toBe(true);
    expect(listUnavailable('forbidden')).toBe(true);
    expect(listUnavailable('unknown_method')).toBe(true);
    expect(listUnavailable('disconnected')).toBe(false);
    expect(listUnavailable('timeout')).toBe(false);
  });
});

describe('picking one', () => {
  const m = withList(emptyWorkspaces(), 'pc_home', [personal, studio, acme]);

  test('another local one switches the computer; the one on screen does nothing', () => {
    const shown = shownWorkspace(m, [home], 'pc_home');
    expect(pickAction(studio, shown, [home])).toEqual({ kind: 'switch', id: 'wstudio123' });
    expect(pickAction(personal, shown, [home])).toEqual({ kind: 'none' });
  });

  test('a team’s opens its computer when the phone is paired with it, else says how to reach it', () => {
    expect(pickAction(acme, shownWorkspace(m, [home, acmePc], 'pc_home'), [home, acmePc])).toEqual({ kind: 'computer', computerId: 'pc_acme' });
    expect(pickAction(acme, shownWorkspace(m, [home], 'pc_home'), [home])).toEqual({ kind: 'unpaired' });
    // a team item the account hasn't read a computer for yet
    expect(pickAction({ ...acme, teamUrl: undefined }, shownWorkspace(m, [home, acmePc], 'pc_home'), [home, acmePc])).toEqual({ kind: 'unpaired' });
  });

  test('from a team’s computer: back to the person’s own computer, and the switch there when it serves another', () => {
    const onTeam = shownWorkspace(withList(m, 'pc_acme', []), [home, acmePc], 'pc_acme');
    expect(pickAction(personal, onTeam, [home, acmePc])).toEqual({ kind: 'computer', computerId: 'pc_home' });
    expect(pickAction(studio, onTeam, [home, acmePc])).toEqual({ kind: 'computer', computerId: 'pc_home', thenSwitch: 'wstudio123' });
    expect(pickAction(acme, onTeam, [home, acmePc])).toEqual({ kind: 'none' });
  });

  test('a team’s computer is matched by its public address’s host, in any case', () => {
    expect(hostOf('https://Acme1.C.labib.bot/')).toBe('acme1.c.labib.bot');
    expect(hostOf('https://acme1.c.labib.bot:8443/x')).toBe('acme1.c.labib.bot');
    expect(hostOf('not a url')).toBeNull();
    expect(teamComputer(acme, [home, pc({ id: 'pc_b', hosts: ['ACME1.c.labib.bot'] })])?.id).toBe('pc_b');
    expect(teamComputer(studio, [home, acmePc])).toBeNull();
  });
});

describe('switching: busy, then Switch anyway, then the resync', () => {
  test('a bot mid-turn names itself; Switch anyway sends force; the computer’s new run ends the wait', async () => {
    const calls: { id: string; force: boolean }[] = [];
    const busyOnce = async (_m: 'workspaces.switch', p: { id: string; force: boolean }) => {
      calls.push(p);
      if (!p.force) throw new GatewayError('busy', 'Bots are working', { botIds: ['b1', 'b2'], names: ['Ada', 'راسخ'] });
      return { ok: true };
    };
    const first = await requestSwitch(busyOnce, studio, { bootId: 'run-1', now: 1000, personal: 'Personal' });
    expect(first).toEqual({ kind: 'busy', names: ['Ada', 'راسخ'] });
    const again = await requestSwitch(busyOnce, studio, { force: true, bootId: 'run-1', now: 2000, personal: 'Personal' });
    expect(again).toEqual({ kind: 'switching', switching: { id: 'wstudio123', name: 'Studio', fromBoot: 'run-1', at: 2000 } });
    expect(calls).toEqual([{ id: 'wstudio123', force: false }, { id: 'wstudio123', force: true }]);

    const s = again.kind === 'switching' ? again.switching : null;
    // the line coming back to the same run (a blip before the core stops) is not the new workspace
    expect(resynced(s, { bootId: 'run-1', resumed: true })).toBe(false);
    expect(resynced(s, { bootId: 'run-2', resumed: false })).toBe(true);
    expect(resynced(null, { bootId: 'run-2', resumed: false })).toBe(false);
    // a computer that names no run: a stream that couldn't be continued is the restart
    expect(resynced({ ...s!, fromBoot: null }, { bootId: null, resumed: true })).toBe(false);
    expect(resynced({ ...s!, fromBoot: null }, { bootId: null, resumed: false })).toBe(true);
    // it lets go when the computer doesn't come back in time
    expect(switchTimedOut(s, 2000 + SWITCH_WAIT_MS - 1)).toBe(false);
    expect(switchTimedOut(s, 2000 + SWITCH_WAIT_MS + 1)).toBe(true);
  });

  test('Switching names Personal in the phone’s word; a line dropped as it answers still counts as switching; a refusal keeps its code', async () => {
    const dropped = async () => { throw new GatewayError('disconnected', 'Disconnected from Labib'); };
    expect(await requestSwitch(dropped, personal, { bootId: 'run-1', now: 1, personal: 'الشخصية' })).toMatchObject({ kind: 'switching', switching: { name: 'الشخصية' } });
    const archived = async () => { throw new GatewayError('archived', 'It is archived'); };
    expect(await requestSwitch(archived, studio, { bootId: null, now: 1, personal: 'x' })).toEqual({ kind: 'refused', code: 'archived', message: 'It is archived' });
  });

  test('the busy bots’ names, each set apart, in the language’s own list', () => {
    expect(nameList(['Ada', 'Omar'], 'en')).toBe('\u2068Ada\u2069, \u2068Omar\u2069');
    expect(nameList(['Ada', 'Omar'], 'ar')).toBe('\u2068Ada\u2069، \u2068Omar\u2069');
  });
});

describe('joining and making', () => {
  test('a code with or without its dash, any case, or the invite link', () => {
    expect(joinInput(' k7qf m2xr ')).toBe('K7QF-M2XR');
    expect(joinInput('K7QF-M2XR')).toBe('K7QF-M2XR');
    expect(joinInput('labib.bot/j/K7QF-M2XR')).toBe('https://labib.bot/j/K7QF-M2XR');
    expect(joinInput('https://labib.bot/j/K7QFM2XR')).toBe('https://labib.bot/j/K7QFM2XR');
    expect(joinInput('hello')).toBeNull();
    expect(joinInput('')).toBeNull();
  });

  test('New workspace needs a name and a mark nobody here wears', () => {
    const items = [personal, studio];
    expect(newProblem('  ', { colour: 1, pattern: 1 }, items)).toBe('name');
    expect(newProblem('x'.repeat(61), { colour: 1, pattern: 1 }, items)).toBe('name');
    expect(newProblem('Clients', { colour: 4, pattern: 7 }, items)).toBe('mark');
    expect(newProblem('Clients', { colour: 1, pattern: 1 }, items)).toBeNull();
  });
});

describe('kept on the phone', () => {
  const valid = (w: unknown) => { const r = WorkspaceSchema.safeParse(w); return r.success ? r.data : null; };
  test('read back as saved; a list that doesn’t hold together is dropped', () => {
    const saved = JSON.stringify({ pc_home: [personal, acme], pc_bad: [{ id: 1 }], pc_x: 'no' });
    expect(parseLists(saved, valid)).toEqual({ pc_home: [personal, acme] });
    expect(parseLists('{', valid)).toEqual({});
    expect(parseLists(null, valid)).toEqual({});
  });
});

describe('the words', () => {
  test('every workspace string in both languages, with the same {parameters}', () => {
    const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort().join(',');
    for (const k of Object.keys(workspacesEn)) {
      expect(ar[k], k).toBeTypeOf('string');
      expect(params(ar[k]!), k).toBe(params((en as Record<string, string>)[k]!));
    }
  });

  test('the lines the contract asks for', () => {
    expect(translate('en', 'ws.switching', { name: 'Studio' })).toBe('Switching to Studio…');
    expect(translate('ar', 'ws.switching', { name: 'Studio' })).toBe('جارٍ الانتقال إلى Studio…');
    expect(translate('en', 'ws.unpaired', { name: 'Acme' })).toMatch(/Open it from your computer, or pair this phone with the team’s computer/);
    expect(translate('ar', 'ws.unpaired', { name: 'Acme' })).toMatch(/افتحها من كمبيوترك/);
    expect(translate('en', 'ws.who.teamLine')).toMatch(/paid for/);
    expect(translate('ar', 'ws.who.teamLine')).toMatch(/مدفوعة/);
    expect(translate('en', 'ws.join.pending')).toBe('Asked. You’ll get in once an admin accepts.');
  });
});
