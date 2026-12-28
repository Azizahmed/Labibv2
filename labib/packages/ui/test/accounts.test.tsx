/**
 * The agent's page in Settings › Agents (contract 4B): its model (the header's line, Add and its limit of 20, each
 * account's name, menu, faces, "Passed over until", limit bars, the sign-in's steps, the API key, the runtime, Claude
 * Code's settings and their Default), its strings in both languages, and the page drawn in English and in Arabic with a
 * stand-in for the app's parts: an owner's, a team member's (read-only, no emails), Codex's (no cache settings), and an
 * agent at 20 accounts (Add off).
 */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { ProviderSchema, type AgentAccount, type AgentTuning, type Bot, type DeviceLogin, type Provider, type ProviderLimits } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import { ACCOUNTS_AR, ACCOUNTS_EN } from '../src/accounts/strings';
import {
  AgentPage, accountMenu, accountName, addState, agentStatus, agentUse, apiKeyMethod, botsElsewhere, clockText, facesOf, isReturnAddress, keySaved, limitBars,
  TeamLogins, openAgentPage, runtimeOf, signInStep, sizeText, skippedText, ttlPatch, tuningPatch, tuningView,
  type AccountsBridge, type AccountsKit, type AccountsList, type Tr,
} from '../src/accounts';

const h = createElement;
const tr: Tr = (k, p) => t(k, p);
const H = 3_600_000;
/** a fixed clock: Tuesday 1 December 2026, 10:00 local time */
const NOW = new Date(2026, 11, 1, 10, 0, 0).getTime();
const arabic = async () => { setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); };

const limits = (id: string, used: number, resetsIn: number, extra?: Partial<ProviderLimits>): ProviderLimits => ({
  providerId: id, status: 'ok', source: 'claude', updatedAt: NOW, plan: 'Max',
  windows: [
    { id: 'five_hour', label: '5-hour', minutes: 300, usedPercent: used, resetsAt: NOW + resetsIn, scope: { kind: 'all' } },
    { id: 'seven_day_opus', label: 'Week · Opus', minutes: 10_080, usedPercent: 30, resetsAt: NOW + 50 * H, scope: { kind: 'family', families: ['opus'] } },
  ],
  ...extra,
});
const acc = (o: Partial<AgentAccount> & Pick<AgentAccount, 'id' | 'n'>): AgentAccount => ({
  providerId: o.id.split('@')[0]!, label: `Account ${o.n}`, isDefault: o.n === 1, signedIn: true, usedBy: [], autoLabel: true, ...o,
});
const ACCOUNTS: AgentAccount[] = [
  acc({ id: 'claude-code', n: 1, label: 's***@example.com', email: 's***@example.com', autoLabel: false, limit: limits('claude-code', 88, 2 * H) }),
  acc({ id: 'claude-code@work', n: 2, label: 'Work', email: 'w***@example.org', autoLabel: false, skippedUntil: NOW + 4.5 * H, limit: limits('claude-code@work', 100, 4.5 * H) }),
  acc({ id: 'claude-code@account-3', n: 3, usedBy: ['bot_appu', 'bot_sara'], limit: limits('claude-code@account-3', 22, 3 * H) }),
];
const list = (o: Partial<AccountsList> = {}): AccountsList => ({ accounts: ACCOUNTS, pool: true, max: 20, ...o });
const bot = (id: string, name: string, providerId: string): Bot => ({ id, name, providerId, color: '#E87031', shape: 'circle' } as Bot);
const BOTS = [bot('bot_appu', 'Appu', 'claude-code'), bot('bot_sara', 'Sara', 'claude-code@account-3'), bot('bot_ledger', 'Ledger', 'codex')];
const claude: Provider = ProviderSchema.parse({
  id: 'claude-code', name: 'Claude Code', command: 'node', builtin: true, installed: true, authStatus: 'authenticated',
  auth: { state: 'logged_in', account: 's***@example.com', checkedAt: NOW }, version: '0.30.0',
  update: { current: '2.1.332', checkedAt: NOW, via: 'npm i -g @anthropic-ai/claude-code', running: false }, latestVersion: '2.1.340', updateAvailable: true,
  authMethods: [
    { id: 'claude-ai-login', name: 'Claude subscription', kind: 'terminal' },
    { id: 'anthropic-api-key', name: 'API key', kind: 'env_var', vars: [{ name: 'ANTHROPIC_API_KEY', label: 'Anthropic API key', secret: true, optional: false }] },
  ],
});
const codex: Provider = ProviderSchema.parse({ id: 'codex', name: 'Codex', command: 'node', builtin: true, installed: true, authStatus: 'needs_auth', authMethods: [] });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  installTranslations();
  addTranslations(TRANSLATIONS);
});
afterAll(() => {
  vi.useRealTimers();
});

describe('the strings', () => {
  it('have Arabic for every English key with the same parameters, and English for every Arabic one but its extra plural forms', () => {
    const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [k, v] of Object.entries(ACCOUNTS_EN)) {
      expect(k.startsWith('labib.accounts.')).toBe(true);
      expect(ACCOUNTS_AR[k], k).toBeTruthy();
      if (!/_(zero|one|two)$/.test(k)) expect(params(ACCOUNTS_AR[k]!), k).toEqual(params(v));
    }
    for (const k of Object.keys(ACCOUNTS_AR)) if (!/_(zero|two|few|many)$/.test(k)) expect(ACCOUNTS_EN[k], k).toBeTruthy();
  });
});

describe('the page’s model', () => {
  it('says whether new bots start on the agent and how many bots use it, on any of its accounts', () => {
    expect(agentUse('claude-code', BOTS, 'claude-code')).toEqual({ isDefault: true, bots: 2 });
    expect(agentUse('codex', BOTS, 'claude-code')).toEqual({ isDefault: false, bots: 1 });
    expect(agentStatus(claude)).toEqual({ key: 'labib.accounts.status.connected', tone: 'success' });
    expect(agentStatus(codex).key).toBe('labib.accounts.status.signedOut');
  });

  it('offers Add to those who may change, off at 20, and never to a team’s member', () => {
    expect(addState(list(), false)).toBe('on');
    expect(addState(list({ accounts: Array.from({ length: 20 }, (_, i) => acc({ id: `claude-code@a${i}`, n: i + 1 })) }), false)).toBe('full');
    expect(addState(list(), true)).toBe('hidden');
  });

  it('names an account as it was named, or "Account N" in the window’s language', async () => {
    setLocale('en');
    expect(accountName(tr, ACCOUNTS[1]!)).toBe('Work');
    expect(accountName(tr, ACCOUNTS[2]!)).toBe('Account 3');
    await arabic();
    expect(accountName(tr, ACCOUNTS[2]!)).toBe('الحساب 3');
    setLocale('en');
  });

  it('gives each account a menu: rename, sign out where signed in, remove unless it is the default sign-in; a member gets none', () => {
    expect(accountMenu(ACCOUNTS[0]!, false)).toEqual(['rename', 'signOut']);
    expect(accountMenu(ACCOUNTS[1]!, false)).toEqual(['rename', 'signOut', 'remove']);
    expect(accountMenu({ isDefault: false, signedIn: false }, false)).toEqual(['rename', 'remove']);
    expect(accountMenu(ACCOUNTS[1]!, true)).toEqual([]);
  });

  it('offers to move every bot to an account while others hold some, but not while the pool picks', () => {
    expect(accountMenu(ACCOUNTS[0]!, false, true)).toEqual(['rename', 'useForAll', 'signOut']);
    expect(botsElsewhere(list({ pool: false }), 'claude-code')).toEqual(['bot_appu', 'bot_sara']);
    expect(botsElsewhere(list({ pool: false }), 'claude-code@account-3')).toEqual([]);
    expect(botsElsewhere(list({ pool: true }), 'claude-code')).toEqual([]);
  });

  it('draws the faces of the bots on an account, the rest as a count, every name in its tooltip', () => {
    expect(facesOf(ACCOUNTS[2]!, BOTS)).toMatchObject({ faces: [{ id: 'bot_appu' }, { id: 'bot_sara' }], more: 0 });
    const many = acc({ id: 'x', n: 4, usedBy: ['bot_appu', 'bot_sara', 'bot_ledger', 'bot_appu', 'bot_sara', 'gone'] });
    expect(facesOf(many, BOTS)).toMatchObject({ more: 1 });
  });

  it('says until when an account is passed over, in Latin digits in Arabic too, and nothing once that has passed', async () => {
    setLocale('en');
    expect(clockText(NOW + 4.5 * H, NOW, 'en')).toBe('14:30');
    expect(skippedText(tr, ACCOUNTS[1]!, NOW, 'en')).toBe('Passed over until 14:30');
    expect(clockText(NOW + 30 * H, NOW, 'en')).toMatch(/^Wed 16:00$/);
    await arabic();
    expect(skippedText(tr, ACCOUNTS[1]!, NOW, 'ar')).toBe('مُتخطّى حتى 14:30');
    setLocale('en');
    expect(skippedText(tr, ACCOUNTS[1]!, NOW + 5 * H, 'en')).toBeUndefined();
    expect(skippedText(tr, ACCOUNTS[0]!, NOW, 'en')).toBeUndefined();
  });

  it('turns an account’s limits into bars: named windows, the share used, the tone and the reset; none without plan limits', () => {
    setLocale('en');
    const bars = limitBars(tr, ACCOUNTS[1]!.limit, NOW, 'en');
    expect(bars).toEqual([
      { id: 'five_hour', label: '5 hours', used: 100, tone: 'out', resets: 'resets 14:30' },
      { id: 'seven_day_opus', label: 'Week · Opus', used: 30, tone: 'ok', resets: 'resets Thu 12:00' },
    ]);
    expect(limitBars(tr, ACCOUNTS[0]!.limit, NOW, 'en')[0]).toMatchObject({ used: 88, tone: 'low' });
    expect(limitBars(tr, { ...ACCOUNTS[0]!.limit!, status: 'unavailable' }, NOW, 'en')).toEqual([]);
    expect(limitBars(tr, undefined, NOW, 'en')).toEqual([]);
  });

  it('follows a sign-in: starting, waiting with its link and code or a field to paste back, done, failed', () => {
    const base: DeviceLogin = { id: 'claude-code@account-4', state: 'starting', startedAt: NOW };
    expect(signInStep(undefined, true)).toEqual({ kind: 'starting' });
    expect(signInStep(base, true)).toEqual({ kind: 'starting' });
    expect(signInStep({ ...base, state: 'waiting', url: 'https://auth.example.test/device', code: 'K7QM-4XWP' }, true))
      .toEqual({ kind: 'waiting', url: 'https://auth.example.test/device', code: 'K7QM-4XWP', browser: false });
    expect(signInStep({ ...base, state: 'waiting', url: 'https://claude.example.test/oauth', prompt: 'Paste code here' }, true))
      .toEqual({ kind: 'waiting', url: 'https://claude.example.test/oauth', paste: 'code', browser: true });
    const relay = { url: 'https://claude.example.test/oauth?redirect=x', port: 53111, path: '/callback' };
    expect(signInStep({ ...base, state: 'waiting', relay }, false)).toEqual({ kind: 'waiting', url: relay.url, paste: 'address', browser: false });
    expect(signInStep({ ...base, state: 'done' }, true)).toEqual({ kind: 'done' });
    expect(signInStep({ ...base, state: 'failed', message: 'It timed out.' }, true)).toEqual({ kind: 'failed', message: 'It timed out.' });
    expect(isReturnAddress('http://localhost:53111/callback?code=x')).toBe(true);
    expect(isReturnAddress('abc-123#state')).toBe(false);
  });

  it('finds the agent’s own key setting and whether a key is saved, and its version and update', () => {
    const m = apiKeyMethod(claude)!;
    expect(m.id).toBe('anthropic-api-key');
    expect(keySaved(claude, m)).toBe(false);
    expect(keySaved({ keysSaved: ['ANTHROPIC_API_KEY'] }, m)).toBe(true);
    expect(apiKeyMethod(codex)).toBeUndefined();
    expect(runtimeOf(claude)).toEqual({ version: '2.1.332', newer: '2.1.340', canUpdate: true, updating: false });
    expect(runtimeOf(codex)).toEqual({ canUpdate: false, updating: false });
  });

  it('reads Claude Code’s settings as the page shows them, and sends one at a time, null for its default', () => {
    expect(tuningView({})).toMatchObject({ ttl: 'default', compactBeforeExpiry: false, compactBlocked: false, autoCompact: true, windowBlocked: false });
    const v = tuningView({ promptCacheTtl: '5m', compactBeforeExpiry: true, autoCompact: false, autoCompactWindow: 400_000 });
    expect(v).toMatchObject({ ttl: '5m', compactBlocked: true, autoCompact: false, window: 400_000, windowBlocked: true });
    expect(v.set).toEqual({ promptCacheTtl: true, compactBeforeExpiry: true, autoCompact: true, autoCompactWindow: true });
    expect(ttlPatch('default')).toEqual({ promptCacheTtl: null });
    expect(ttlPatch('1h')).toEqual({ promptCacheTtl: '1h' });
    expect(tuningPatch('autoCompactWindow', 750_000)).toEqual({ autoCompactWindow: 750_000 });
    expect(tuningPatch('compactBeforeExpiry', null)).toEqual({ compactBeforeExpiry: null });
    setLocale('en');
    expect(sizeText(tr, 200_000)).toBe('200K tokens');
    expect(sizeText(tr, 1_000_000)).toBe('1M tokens');
  });

  it('keeps which agent’s page is open in one place, for Settings and the preview', () => {
    openAgentPage('codex');
    openAgentPage(null);
  });
});

/* ---------- drawn ---------- */

type Props = Record<string, unknown>;
const pass = (tag: string) => ({ children, loading: _l, icon: _i, variant: _v, size: _s, fit: _f, ...rest }: Props) => h(tag, rest, children as ReactNode);
const kit: AccountsKit = {
  SettingsGroup: ({ title, description, action, children }: Props) => h('section', null, h('h2', null, title as string), h('p', null, description as ReactNode), action as ReactNode, children as ReactNode),
  SettingsCard: ({ children }: Props) => h('div', { className: 'card' }, children as ReactNode),
  SettingRow: ({ title, description, children }: Props) => h('div', { className: 'setting' }, h('h3', null, title as ReactNode), h('p', null, description as ReactNode), children as ReactNode),
  Segmented: ({ value, options, label }: Props) => h('div', { role: 'radiogroup', 'aria-label': label as string }, (options as { value: string; label: string }[]).map((o) => h('span', { key: o.value, 'aria-checked': o.value === value }, o.label))),
  Button: pass('button'), Input: (p: Props) => h('input', p), Select: pass('select'),
  Switch: ({ checked, disabled, label }) => h('input', { type: 'checkbox', role: 'switch', checked, disabled, 'aria-label': label, readOnly: true }),
  Badge: ({ children }) => h('em', null, children),
  Menu: ({ items }: Props) => h('menu', null, (items as { label: string }[]).map((i) => h('li', { key: i.label }, i.label))),
  Spinner: () => h('i', null, '…'),
  Icon: () => null,
  ProviderMark: ({ provider }) => h('b', null, provider.id),
  KeysDialog: () => h('dialog', null),
  icons: { plus: 0, more: 0, back: 0, copy: 0, check: 0, external: 0, update: 0, download: 0, pencil: 0, trash: 0, login: 0, logout: 0, agents: 0 },
  row: 'row', rowTitle: 'title', rowDescription: 'desc',
};
const bridge: AccountsBridge = {
  call: async () => { throw new Error('not called while rendering'); }, confirm: () => undefined, onEvent: () => () => undefined,
  openExternal: () => undefined, copy: () => undefined, checkUpdates: async () => undefined, update: async () => undefined,
};
const TUNING: AgentTuning = { promptCacheTtl: '1h', compactBeforeExpiry: true };
const render = (o: { provider?: Provider; readOnly?: boolean; list?: AccountsList; tuning?: AgentTuning; signing?: { id: string; login?: DeviceLogin } } = {}) =>
  renderToStaticMarkup(h(AgentPage, {
    kit, bridge, provider: o.provider ?? claude, bots: BOTS, defaultProviderId: 'claude-code', readOnly: !!o.readOnly, here: true, onBack: () => undefined,
    initial: { list: o.list ?? list(), ...(o.tuning !== undefined ? { tuning: o.tuning } : (o.provider ?? claude).id === 'claude-code' ? { tuning: TUNING } : {}), ...(o.signing ? { signing: o.signing } : {}) },
  }));

describe('Settings › Agents › Claude Code', () => {
  it('draws the header, the three accounts, the pool, the key, the runtime, the cache and the context in English', () => {
    setLocale('en');
    const out = render();
    for (const s of [
      'Claude Code', 'Connected', 'Default for new agents · 2 agents use it', '3 of 20. Each agent uses one account.', 'Add account',
      's***@example.com', 'Work', 'w***@example.org', 'Account 3', 'Passed over until', 'Signed in', 'Used by \u2068Appu\u2069، \u2068Sara\u2069', '5 hours', 'Week · Opus',
      'Pool accounts', 'An engine uses one account until it nears its usage limit, then moves to the account whose limit resets first.',
      'No key. Or paste a Claude API key.', 'Paste key', 'v2.1.332', 'Update available: v2.1.340', 'Check for updates',
      'Prompt cache', '5 minutes', '1 hour', 'Compact before the cache expires', 'Auto-compact', 'Compact chats at', '1M tokens',
    ]) expect(out, s).toContain(s);
    // the default sign-in has Rename only; the others Rename and Remove
    expect(out.match(/<li>Remove<\/li>/g)).toHaveLength(2);
    expect(out.match(/<li>Rename<\/li>/g)).toHaveLength(3);
    // the default's email is its name, not said twice
    expect(out).not.toContain('<bdi dir="ltr" class="selectable">s***@example.com');
    expect(out).toContain('<bdi dir="ltr" class="selectable">w***@example.org');
    // set settings have their Default; the pool is on
    expect(out).toContain('Back to Claude Code’s default');
    expect(out).toMatch(/<input[^>]*aria-label="Pool accounts"[^>]*checked=""/);
    expect(out).not.toContain('labib.accounts.');
  });

  it('draws the same page in Arabic, with no English left of its own and the numbers in Latin digits', async () => {
    await arabic();
    const out = render();
    for (const s of [
      'متصل', 'الافتراضي للوكلاء الجدد', 'يستخدمه وكيلان', '3 من 20. يستخدم كل وكيل حسابا واحدا.', 'إضافة حساب', 'الحساب 3', 'مُتخطّى حتى',
      'تجميع الحسابات', 'لا يوجد مفتاح. يمكن لصق مفتاح API من Claude.', 'التحقق من التحديثات', 'التخزين المؤقت للطلب', 'ساعة', 'الضغط التلقائي',
      'ضغط المحادثات عند', 'مليون رمز', '5 ساعات', 'استُخدم 88%',
    ]) expect(out, s).toContain(s);
    for (const s of ['Add account', 'Pool accounts', 'Passed over', 'Check for updates', 'Prompt cache']) expect(out).not.toContain(s);
    expect(out).not.toContain('labib.accounts.');
    setLocale('en');
  });

  it('shows a new account’s sign-in under it: its link and code, then done', async () => {
    setLocale('en');
    const login: DeviceLogin = { id: 'claude-code@account-3', state: 'waiting', startedAt: NOW, url: 'https://auth.example.test/device', code: 'K7QM-4XWP' };
    let out = render({ signing: { id: login.id, login } });
    expect(out).toContain('Signing in Account 3');
    expect(out).toContain('Open the link');
    expect(out).toContain('K7QM-4XWP');
    expect(out).toContain('Copy code');
    expect(out).toContain('Waiting for you to approve it…');
    out = render({ signing: { id: login.id } });
    expect(out).toContain('Starting the sign-in…');
    out = render({ signing: { id: login.id, login: { ...login, state: 'done' } } });
    expect(out).toContain('Signed in. Agents can use this account now.');
    await arabic();
    out = render({ signing: { id: login.id, login: { ...login, state: 'waiting', code: undefined, prompt: 'Paste code' } } });
    expect(out).toContain('سجّل الدخول بالحساب المطلوب في الصفحة المفتوحة في المتصفح.');
    expect(out).toContain('الرمز من الصفحة');
    setLocale('en');
  });

  it('turns Add off at 20 accounts and says why', () => {
    setLocale('en');
    const full = list({ accounts: Array.from({ length: 20 }, (_, i) => acc({ id: i ? `claude-code@a${i}` : 'claude-code', n: i + 1 })) });
    const out = render({ list: full });
    expect(out).toContain('20 of 20. Each agent uses one account. 20 accounts is the most an engine can have.');
    expect(out).toMatch(/<button disabled="" title="20 accounts is the most an engine can have. Remove one to add another.">Add account<\/button>/);
  });

  it('lets a team’s member manage their own accounts and pool, and shows the computer’s settings as words (no key or update buttons)', async () => {
    setLocale('en');
    const out = render({ readOnly: true, tuning: { promptCacheTtl: '1h', autoCompactWindow: 300_000 } });
    expect(out).toContain('These accounts are yours: only your agents use them, and nobody else on the team sees them.');
    // their own accounts: Add, each one's menu, its email (it is theirs) and the pool's switch
    for (const s of ['Add account', '<menu>', 'w***@example.org']) expect(out, s).toContain(s);
    expect(out).toMatch(/<input[^>]*role="switch"[^>]*aria-label="Pool accounts"[^>]*checked=""/);
    expect(out).not.toMatch(/<input[^>]*role="switch" disabled=""[^>]*aria-label="Pool accounts"/);
    // the computer's own settings: shown, not changed
    for (const s of ['Paste key', 'Check for updates', '>Update<', 'radiogroup', '<select']) expect(out, s).not.toContain(s);
    expect(out).toContain('300K tokens');
    await arabic();
    expect(render({ readOnly: true })).toContain('حسابات خاصة بك، يستخدمها وكلاؤك فقط ولا يراها بقية الفريق.');
    setLocale('en');
  });

  const MEMBERS = [
    { memberId: 'acc_priya', email: 'priya@acme.test', signedIn: true, accounts: 2 },
    { memberId: 'acc_dev', email: 'dev@acme.test', signedIn: false, accounts: 1 },
  ];

  it('shows a team’s admin the one-time note of a computer moved off shared logins, in English and in Arabic', async () => {
    setLocale('en');
    let out = render({ list: list({ members: MEMBERS, notice: 'movedToOwn' }) });
    expect(out).toContain('data-notice="movedToOwn"');
    expect(out).toContain('Separate AI accounts for each member');
    expect(out).toContain('each member’s agents use only that member’s own Claude, ChatGPT and other accounts');
    expect(out).toContain('Got it');
    await arabic();
    out = render({ list: list({ members: MEMBERS, notice: 'movedToOwn' }) });
    expect(out).toContain('حسابات ذكاء اصطناعي مستقلة لكل عضو');
    expect(out).toContain('يستخدم وكلاء كل عضو الآن حساباته في Claude وChatGPT وغيرهما فقط');
    expect(out).toContain('فهمت');
    expect(out).not.toContain('labib.accounts.');
    setLocale('en');
    // closed (or never there): no note
    expect(render({ list: list({ members: MEMBERS }) })).not.toContain('data-notice');
  });

  it('shows a team’s admin which members have signed in and how many accounts they have, never a login, in both languages', async () => {
    setLocale('en');
    let out = render({ list: list({ members: MEMBERS }) });
    expect(out).toContain('Team members');
    expect(out).toContain('You see who has signed in, never their logins.');
    expect(out).toMatch(/data-member="acc_priya".*priya@acme\.test.*2 accounts.*Signed in/);
    expect(out).toMatch(/data-member="acc_dev".*dev@acme\.test.*1 account<.*Not signed in/);
    // no members list for anyone else (a member, or off a team's computer)
    expect(render()).not.toContain('Team members');
    await arabic();
    out = render({ list: list({ members: MEMBERS }) });
    expect(out).toContain('أعضاء الفريق');
    expect(out).toContain('حسابان');
    expect(out).toContain('حساب واحد');
    expect(out).not.toContain('labib.accounts.');
    setLocale('en');
  });
});

describe('Settings › Team › AI sign-ins', () => {
  const Group = ({ title, description, children }: { title?: string; description?: ReactNode; children: ReactNode }) => h('section', null, h('h3', null, title), h('p', null, description), children);
  it('states each person’s own logins with no choice to make, in English and in Arabic', async () => {
    setLocale('en');
    let out = renderToStaticMarkup(h(TeamLogins, { SettingsGroup: Group }));
    expect(out).toContain('AI sign-ins');
    expect(out).toContain('Each person uses their own');
    expect(out).toContain('Logins are never shared across a team');
    for (const s of ['Shared', 'radio']) expect(out, s).not.toContain(s);
    await arabic();
    out = renderToStaticMarkup(h(TeamLogins, { SettingsGroup: Group }));
    expect(out).toContain('كل شخص يستخدم حساباته');
    expect(out).toContain('لا تُشارك حسابات الدخول بين الأعضاء');
    expect(out).not.toContain('labib.accounts.');
    setLocale('en');
  });
});

describe('Settings › Agents › OpenCode', () => {
  const login = (id: string) => ({ id, name: id, kind: 'terminal' as const });
  const openCode: Provider = ProviderSchema.parse({
    id: 'opencode', name: 'OpenCode', command: 'opencode', builtin: true, installed: true, authStatus: 'authenticated',
    auth: { state: 'logged_in', account: 's***@example.com', plans: ['OpenCode', 'GitHub Copilot'], checkedAt: NOW },
    authMethods: ['opencode-account', 'opencode-chatgpt', 'opencode-copilot', 'opencode-grok'].map(login),
  });
  const two = (first: Partial<AgentAccount> = {}) => list({ pool: false, accounts: [
    acc({ id: 'opencode', n: 1, label: 's***@example.com', autoLabel: false, plans: ['OpenCode', 'GitHub Copilot'], usedBy: ['bot_appu'], ...first }),
    acc({ id: 'opencode@work', n: 2, label: 'Work', autoLabel: false, signedIn: false }),
  ] });
  const count = (out: string, s: string) => out.split(s).length - 1;

  it('lists the plans of each account, offers the ones it lacks, sign out and moving every agent, and no pool', async () => {
    setLocale('en');
    let out = render({ provider: openCode, list: two() });
    expect(out).toContain('Plans: \u2068OpenCode\u2069, \u2068GitHub Copilot\u2069');
    expect(out).toContain('One account can hold several plans.');
    expect(count(out, '<li>Sign out</li>')).toBe(1);
    expect(count(out, '<li>Remove</li>')).toBe(1);
    // the second account takes the first one's agents
    expect(count(out, '<li>Use for all my agents</li>')).toBe(1);
    // two plans left for the first account, all four for the one not signed in
    expect(count(out, '<li>Log in with')).toBe(6);
    expect(out).not.toContain('Pool accounts');
    expect(out).not.toContain('labib.');
    await arabic();
    out = render({ provider: openCode, list: two() });
    for (const s of ['الباقات: \u2068OpenCode\u2069، \u2068GitHub Copilot\u2069', 'يتسع الحساب الواحد لأكثر من باقة.', '<li>تسجيل الخروج</li>', '<li>استخدامه لكل وكلائي</li>']) expect(out, s).toContain(s);
    expect(out).not.toContain('labib.');
    setLocale('en');
  });

  it('says the default account is on the free models when nobody is signed in, and that another empty one is not signed in', async () => {
    setLocale('en');
    const free = two({ label: 'Account 1', autoLabel: true, plans: undefined, signedIn: false });
    let out = render({ provider: openCode, list: free });
    expect(count(out, '<em>Free models</em>')).toBe(1);
    expect(out).toContain('No account. Its agents use the free models.');
    expect(count(out, '<em>Not signed in</em>')).toBe(1);
    expect(out).not.toContain('<li>Sign out</li>');
    await arabic();
    out = render({ provider: openCode, list: free });
    expect(out).toContain('بلا حساب. يعمل وكلاؤه بالنماذج المجانية.');
    setLocale('en');
  });
});

describe('Settings › Agents › Codex', () => {
  it('has accounts, the pool and the runtime, and no cache or context settings (Claude Code’s only)', () => {
    setLocale('en');
    const one = list({ accounts: [acc({ id: 'codex', n: 1, signedIn: false, usedBy: ['bot_ledger'] })], pool: false });
    const out = render({ provider: codex, list: one });
    expect(out).toContain('Codex');
    expect(out).toContain('Not signed in');
    expect(out).toContain('1 agent uses it');
    expect(out).not.toContain('Default for new agents');
    expect(out).toContain('>Sign in<');
    expect(out).toContain('Pool accounts');
    expect(out).not.toContain('Prompt cache');
    expect(out).not.toContain('API key');
    expect(out).toContain('Not read yet');
  });
});
