import { describe, expect, test } from 'vitest';
import type { Workspace, WorkspaceMember } from '@appubot/protocol';
import { memberAction, searchMembers, sortMembers, statusKey, teamWorkspaces } from './members';
import { ar, en } from './strings';

const m = (id: string, more: Partial<WorkspaceMember> = {}): WorkspaceMember => ({ id, email: `${id}@acme.test`, role: 'member', status: 'active', since: 1, ...more });
const people = [m('omar', { status: 'invited' }), m('sara', { status: 'suspended' }), m('dev'), m('priya', { role: 'admin', owner: true }), m('me', { role: 'admin', you: true })];

describe('the members panel on the phone', () => {
  test('lists admins, then members, then invites, and searches by email', () => {
    expect(sortMembers(people).map((x) => x.id)).toEqual(['me', 'priya', 'dev', 'sara', 'omar']);
    expect(searchMembers(people, ' SAR ').map((x) => x.id)).toEqual(['sara']);
    expect(searchMembers(people, '').length).toBe(5);
    expect(searchMembers(people, 'nobody')).toEqual([]);
  });

  test('an admin with the panel suspends an active member, never themselves, the owner or an invite', () => {
    const full = { panel: true, canManage: true };
    expect(people.map((x) => [x.id, memberAction(full, x)])).toEqual([['omar', null], ['sara', 'unsuspend'], ['dev', 'suspend'], ['priya', null], ['me', null]]);
  });

  test('Team keeps the simple list: no suspending, but someone suspended can still be let back in; a member does nothing', () => {
    const simple = { panel: false, canManage: true };
    expect(people.map((x) => memberAction(simple, x))).toEqual([null, 'unsuspend', null, null, null]);
    expect(people.map((x) => memberAction({ panel: false, canManage: false }, x))).toEqual([null, null, null, null, null]);
  });

  test('only the team workspaces open for use get a Members row', () => {
    const w = (id: string, more: Partial<Workspace>): Workspace => ({ id, name: id, kind: 'local', mark: { colour: 0, pattern: 0 }, state: 'active', current: false, createdAt: 1, muted: false, ...more });
    expect(teamWorkspaces([w('personal', {}), w('acme', { kind: 'team' }), w('old', { kind: 'team', state: 'archived' })]).map((x) => x.id)).toEqual(['acme']);
    expect(teamWorkspaces(undefined)).toEqual([]);
  });

  test('every status has its word in both languages', () => {
    for (const x of people) {
      expect(en[statusKey(x)]).toBeTruthy();
      expect(ar[statusKey(x)]).toBeTruthy();
    }
    expect(ar['members.status.suspended']).toBe('موقوف');
  });
});
