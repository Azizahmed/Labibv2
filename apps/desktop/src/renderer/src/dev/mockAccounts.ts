/**
 * LABIB, dev-only: shared agent accounts in the mock window (contract 4, Settings › Agents › an agent's page).
 * Claude Code has three accounts with the pool on: the default sign-in near its 5-hour limit, "Work" passed over after
 * a usage-limit error until its window resets, and "Account 3" (named by Labib) that Appu's chat runs on now. Codex has
 * its default sign-in only, Ledger on it. OpenCode has two, the default one signed in to two plans. Claude Code's cache is set to one hour and compacts before it expires.
 * Add account starts the mock's own sign-in (`providers.deviceLogin.*`), and the new account reads as signed in once it
 * is done; rename, remove, the pool and the settings change the in-memory state and say so (`accounts.updated`).
 *   ?accounts=1|claude   opens Settings › Agents on Claude Code's page
 *   ?accounts=codex      …on Codex's
 *   ?accounts=opencode   …on OpenCode's
 *   ?accounts=full       …on Claude Code's with 20 accounts (Add is off)
 * On a team's computer (`?cloud=team-admin&on=cloud` or `team-member`) every account is the viewer's own; an admin also
 * sees which of the other members have signed in (never their logins) and the one-time note of a computer moved off the
 * retired shared logins, until closed.
 * Every email here is an obvious fake, masked the way the computer masks them.
 */
import { ACCOUNTS_MAX, FREE_MODELS_ACCOUNT, FREE_MODELS_NOTE, isPoolAgent, openCodeSignInName, type AccountsMember, type AgentAccount, type AgentTuning, type LimitWindow, type ProviderLimits } from '@appubot/protocol';
import { GatewayError } from '../lib/gateway';
import type { MockGateway } from './MockGateway';
import type { Handlers } from './mockHandlers';
import { IDS } from './mockIds';
import { mockCloudState } from './mockCloud';

export const mockAccountsOption = (): string | null => (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('accounts'));

const H = 3_600_000;
const DAY = 24 * H;

const win = (id: string, label: string, minutes: number, used: number, resetsIn: number): LimitWindow => ({
  id, label, minutes, usedPercent: used, resetsAt: Date.now() + resetsIn, scope: { kind: 'all' },
});
const limits = (providerId: string, session: number, sessionReset: number, week: number, weekReset: number): ProviderLimits => ({
  providerId, plan: 'Max', status: 'ok', source: 'claude', updatedAt: Date.now() - 4 * 60_000,
  windows: [win('five_hour', '5-hour', 300, session, sessionReset), win('seven_day', 'Week', 10_080, week, weekReset)],
});

type Agent = { accounts: AgentAccount[]; pool: boolean; tuning: AgentTuning };

function seed(option: string | null): Record<string, Agent> {
  const claude: AgentAccount[] = [
    { id: 'claude-code', providerId: 'claude-code', label: 's***@example.com', email: 's***@example.com', isDefault: true, signedIn: true, usedBy: [], n: 1, autoLabel: false, limit: limits('claude-code', 88, 2 * H + 10 * 60_000, 41, 3 * DAY) },
    { id: 'claude-code@work', providerId: 'claude-code', label: 'Work', email: 'w***@example.org', isDefault: false, signedIn: true, usedBy: [], n: 2, autoLabel: false, limit: limits('claude-code@work', 100, 47 * 60_000, 63, 5 * DAY), skippedUntil: Date.now() + 47 * 60_000 },
    { id: 'claude-code@account-3', providerId: 'claude-code', label: 'Account 3', email: 'a***@example.net', isDefault: false, signedIn: true, usedBy: [IDS.appu], n: 3, autoLabel: true, limit: limits('claude-code@account-3', 22, 4 * H, 18, 6 * DAY) },
  ];
  if (option === 'full') {
    for (let n = claude.length + 1; n <= ACCOUNTS_MAX; n++) {
      claude.push({ id: `claude-code@account-${n}`, providerId: 'claude-code', label: `Account ${n}`, isDefault: false, signedIn: n % 4 !== 0, usedBy: [], n, autoLabel: true });
    }
  }
  return {
    'claude-code': { accounts: claude, pool: true, tuning: { promptCacheTtl: '1h', compactBeforeExpiry: true } },
    codex: { accounts: [{ id: 'codex', providerId: 'codex', label: 'Account 1', isDefault: true, signedIn: false, usedBy: [IDS.ledger], n: 1, autoLabel: true }], pool: false, tuning: {} },
    opencode: {
      accounts: [
        { id: 'opencode', providerId: 'opencode', label: 's***@example.com', email: 's***@example.com', plans: ['OpenCode', 'GitHub Copilot'], isDefault: true, signedIn: true, usedBy: [], n: 1, autoLabel: false },
        { id: 'opencode@work', providerId: 'opencode', label: 'Work', email: 'w***@example.org', plans: ['OpenCode'], isDefault: false, signedIn: true, usedBy: [], n: 2, autoLabel: false },
      ],
      pool: false, tuning: {},
    },
  };
}

/** signs one of the mock's accounts out (`providers.logout`); false for an id that is none */
export let mockSignOut: (id: string) => boolean = () => false;

export function createAccountsHandlers(g: MockGateway): Pick<Handlers,
  'accounts.list' | 'accounts.dismissNotice' | 'accounts.add' | 'accounts.remove' | 'accounts.rename' | 'accounts.pool' | 'agents.tuning.get' | 'agents.tuning.set'> {
  const option = mockAccountsOption();
  const db = seed(option);
  // nobody signed in to OpenCode (`?opencode=free`)
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('opencode') === 'free') {
    db.opencode!.accounts = [{ id: 'opencode', providerId: 'opencode', label: 'Account 1', isDefault: true, signedIn: false, usedBy: [], n: 1, autoLabel: true }];
  }
  // the real Claude Code takes an API key as well as its subscription (agent-runtime `builtinKeyLogins`): its page's key row
  if (option) {
    g.db.providers = g.db.providers.map((p) => (p.id === 'claude-code' && !p.authMethods.some((m) => m.id === 'anthropic-api-key')
      ? { ...p, authMethods: [...p.authMethods, { id: 'anthropic-api-key', name: 'API key', description: 'An Anthropic Console key (API usage billing).', kind: 'env_var', vars: [{ name: 'ANTHROPIC_API_KEY', label: 'Anthropic API key', secret: true, optional: false }], link: 'https://console.anthropic.com/settings/keys' }] }
      : p));
  }
  const agent = (providerId: string): Agent => {
    const a = db[providerId];
    if (!a) throw new GatewayError('invalid_params', 'Only Claude Code, Codex and OpenCode have accounts here');
    return a;
  };
  const changed = (providerId: string) => g.emit('accounts.updated', { providerId });
  const find = (id: string): { a: Agent; acc: AgentAccount } => {
    const a = agent(id.split('@')[0]!);
    const acc = a.accounts.find((x) => x.id === id);
    if (!acc) throw new GatewayError('not_found', `Account not found: ${id}`);
    return { a, acc };
  };
  const put = (acc: AgentAccount) => {
    const a = agent(acc.providerId);
    a.accounts = a.accounts.map((x) => (x.id === acc.id ? acc : x));
    changed(acc.providerId);
  };
  /** the window's own row of OpenCode follows its default account */
  const openCodeRow = (acc: AgentAccount) => {
    const p = g.db.providers.find((x) => x.id === acc.id);
    if (!p || acc.id !== 'opencode') return;
    const auth = acc.signedIn
      ? { state: 'logged_in' as const, account: acc.email, plan: acc.plans?.join(', '), plans: acc.plans, checkedAt: Date.now() }
      : { state: 'logged_in' as const, account: FREE_MODELS_ACCOUNT, plan: FREE_MODELS_NOTE, checkedAt: Date.now() };
    const next = { ...p, authStatus: 'authenticated' as const, auth, canLogOut: acc.signedIn };
    g.db.providers = g.db.providers.map((x) => (x.id === p.id ? next : x));
    g.emit('provider.updated', next);
  };
  mockSignOut = (id) => {
    const acc = db[id.split('@')[0]!]?.accounts.find((x) => x.id === id);
    if (!acc) return false;
    const next: AgentAccount = { ...acc, signedIn: false, plans: undefined, email: undefined, ...(acc.label === acc.email ? { label: `Account ${acc.n}`, autoLabel: true } : {}) };
    put(next);
    openCodeRow(next);
    return true;
  };
  // a new account's sign-in done: it reads as signed in, with its (fake) email
  g.onAny((event, payload) => {
    if (event !== 'provider.login') return;
    const l = payload as { id: string; state: string; methodId?: string };
    const base = l.id.split('@')[0]!;
    const acc = l.state === 'done' ? db[base]?.accounts.find((x) => x.id === l.id) : undefined;
    if (acc && base === 'opencode') {
      const plans = [...new Set([...acc.plans ?? [], openCodeSignInName(l.methodId) ?? 'OpenCode'])];
      const next = { ...acc, signedIn: true, email: acc.email ?? `n${acc.n}***@example.com`, plans };
      put(next);
      openCodeRow(next);
    } else if (acc && !acc.signedIn) put({ ...acc, signedIn: true, email: `n${acc.n}***@example.com` });
  });
  // a team's admin, on the team's computer: the other members' sign-ins (yes or no, never the login), and the note
  let noticeOpen = true;
  const members = (providerId: string): AccountsMember[] => [
    { memberId: 'acc_priya', email: 'priya@acme.com', signedIn: true, accounts: providerId === 'codex' ? 1 : 2 },
    { memberId: 'acc_dev', email: 'dev@acme.com', signedIn: false, accounts: 1 },
  ];
  return {
    'accounts.list': (p) => {
      const a = agent(p.providerId);
      const admin = g.cloud && mockCloudState() === 'team-admin';
      return {
        accounts: structuredClone(a.accounts), pool: a.pool, max: ACCOUNTS_MAX,
        ...(admin ? { members: members(p.providerId), ...(noticeOpen ? { notice: 'movedToOwn' as const } : {}) } : {}),
      };
    },
    'accounts.dismissNotice': () => {
      noticeOpen = false;
      changed('claude-code');
      return { ok: true };
    },
    'accounts.add': async (p) => {
      const a = agent(p.providerId);
      if (a.accounts.length >= ACCOUNTS_MAX) throw new GatewayError('limit', `${ACCOUNTS_MAX} accounts is the most an agent can have. Remove one first.`);
      const n = a.accounts.length + 1;
      const label = p.label?.trim();
      const account: AgentAccount = { id: `${p.providerId}@account-${Date.now().toString(36)}`, providerId: p.providerId, label: label || `Account ${n}`, isDefault: false, signedIn: false, usedBy: [], n, autoLabel: !label };
      a.accounts = [...a.accounts, account];
      changed(p.providerId);
      const login = await g.call('providers.deviceLogin.start', { id: account.id, here: true });
      return { account, login };
    },
    'accounts.remove': (p) => {
      const { a, acc } = find(p.id);
      if (acc.isDefault) throw new GatewayError('invalid_params', 'The default sign-in can’t be removed. Sign it out instead.');
      a.accounts = a.accounts.filter((x) => x.id !== p.id).map((x, i) => ({ ...x, n: i + 1, ...(x.autoLabel ? { label: `Account ${i + 1}` } : {}) }));
      changed(acc.providerId);
      return { ok: true };
    },
    'accounts.rename': (p) => {
      const { acc } = find(p.id);
      const next = { ...acc, label: p.label.trim(), autoLabel: false };
      put(next);
      return next;
    },
    'accounts.pool': (p) => {
      if (!isPoolAgent(p.providerId)) throw new GatewayError('invalid_params', 'OpenCode’s accounts can’t be pooled.');
      agent(p.providerId).pool = p.on;
      changed(p.providerId);
      return { pool: p.on };
    },
    'agents.tuning.get': (p) => ({ ...agent(p.providerId).tuning }),
    'agents.tuning.set': (p) => {
      const a = agent(p.providerId);
      if (p.providerId !== 'claude-code') throw new GatewayError('invalid_params', 'Only Claude Code has cache and context settings Labib can set.');
      const next: Record<string, unknown> = { ...a.tuning };
      for (const [k, v] of Object.entries(p.tuning)) {
        if (v === null) delete next[k];
        else if (v !== undefined) next[k] = v;
      }
      a.tuning = next as AgentTuning;
      changed(p.providerId);
      return { ...a.tuning };
    },
  };
}
