/** What the phone takes from the account's pages: the plan cards and their words, and nothing of pages it doesn't have. */
import type { CloudAccountView } from '@appubot/protocol';
import { describe, expect, it } from 'vitest';
import { PLAN_WORDS, webScreen } from '../src/accountPages/planPages';

describe('the plan cards’ words', () => {
  it('are the same keys in both languages, and only the plans’, the prices’ and the account’s', () => {
    // (Arabic counts in more forms)
    const keys = (t: Record<string, string>) => [...new Set(Object.keys(t).map((k) => k.replace(/_(zero|one|two|few|many|other)$/, '')))].sort();
    expect(keys(PLAN_WORDS.ar)).toEqual(keys(PLAN_WORDS.en));
    expect(Object.keys(PLAN_WORDS.en).length).toBeGreaterThan(100);
    for (const k of Object.keys(PLAN_WORDS.en)) expect(k).toMatch(/^labib\.(pw|plan|acct)\./);
  });
});

describe('webScreen', () => {
  const view = (o: object): CloudAccountView => ({ signedIn: true, paired: false, account: { id: 'a', email: 'a@b.co', createdAt: 0, signupsOpen: true }, teams: [], ...o }) as unknown as CloudAccountView;
  const team = (state: string) => ({ team: { id: 't', name: 'T', role: 'admin', members: 1, used: 1, minMembers: 2, maxMembers: 5, people: [], canManage: true, subscription: { status: 'active', plan: 'team' } }, paired: false, computer: { state, noticeSeq: 0 } });
  it('a company plan just bought: its computer is being set up, not missing', () => {
    expect(webScreen(view({ teams: [team('provisioning')] }), { computer: 'local' })).toEqual({ kind: 'setting-up' });
    expect(webScreen(view({}), { computer: 'local' }).kind).toBe('plans');
  });
});
