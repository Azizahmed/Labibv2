/** LABIB: whose an agent is on a team's computer (teamAgents.ts). */
import { describe, expect, it } from 'vitest';
import { standingOf, type TeamPeople } from './teamAgents';

const team: TeamPeople = { me: 'acc_me', admin: true, people: [{ id: 'acc_me', email: 'me@acme.com' }, { id: 'acc_sara', email: 'sara@acme.com' }], here: [] };

describe('standingOf', () => {
  it('is the person\'s own on their own computer, when they made it, and when nobody owns it', () => {
    expect(standingOf({ memberId: 'acc_sara' }, null)).toEqual({ kind: 'mine' });
    expect(standingOf({ memberId: 'acc_me', shared: true }, team)).toEqual({ kind: 'mine' });
    expect(standingOf({}, team)).toEqual({ kind: 'mine' });
  });
  it('names the colleague who shares it', () => {
    expect(standingOf({ memberId: 'acc_sara', shared: true }, team)).toEqual({ kind: 'shared', by: 'sara@acme.com' });
  });
  it('says one left by someone gone, shared or not', () => {
    expect(standingOf({ memberId: 'acc_gone' }, team)).toEqual({ kind: 'left', by: '' });
    expect(standingOf({ memberId: 'acc_gone', shared: true }, team)).toEqual({ kind: 'left', by: '' });
  });
});
