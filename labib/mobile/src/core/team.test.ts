import { describe, expect, test } from 'vitest';
import { loadCatalogueFromDir } from '@labib/catalogue/node';
import type { Bot, Message, Routine, Skill, Thread } from '@appubot/protocol';
import {
  LEVELS, NoEngine, agoParts, appWords, roleLine, appsOffWith, engineFor, hireEngineOf, hireStarter, hireables, levelOf, ownLevelWarning, marketplace, modeFor, pluginsOf, requestFor,
  routineRows, routineSlug, scheduleWords, shelves, teachDraft, teachPrompt, teamPinned, threadRows, whenWords,
} from './team';
import { translate, translatePlural, type MessageKey } from './i18n';
import { teamAr, teamEn } from './teamStrings';

const catalogue = loadCatalogueFromDir();

const bot = (id: string, o: Partial<Bot> = {}): Bot => ({
  id, slug: id, name: id, emoji: '🤖', color: '#ee7944', shape: 'circle', job: '', instructions: '', providerId: 'claude-code', effort: 'medium', fast: false,
  workspace: `/w/${id}`, computerUse: true, autoApprove: 'safe', appsOff: [], pinned: false, chief: false, createdAt: 1, updatedAt: 1, ...o,
} as Bot);

const thread = (id: string, botId: string, o: Partial<Thread> = {}): Thread => ({
  id, botId, title: 'New thread', providerId: 'claude-code', cwd: '/', status: 'idle', modes: [], models: [], efforts: [], fastAvailable: false, fast: false, commands: [],
  source: 'desktop', lastMessagePreview: '', createdAt: 1, updatedAt: 1, ...o,
} as Thread);

const msg = (id: string, role: 'user' | 'agent', text: string, o: Partial<Message> = {}): Message => ({
  id, threadId: 't', role, parts: [{ type: 'text', text }], status: 'complete', via: 'mobile', createdAt: 1, updatedAt: 1, ...o,
} as Message);

describe('the Threads list', () => {
  const bots = [bot('nova', { name: 'Nova' }), bot('mira', { name: 'Mira' })];
  test('every bot’s threads with something in them, the latest first; rooms and empty ones left out', () => {
    const rows = threadRows([
      thread('a', 'nova', { lastMessagePreview: 'Weekly plan ready', updatedAt: 10, title: 'Weekly plan' }),
      thread('b', 'mira', { lastMessagePreview: '**Two** emails to answer', updatedAt: 30 }),
      thread('c', 'nova', { updatedAt: 50 }),
      thread('d', 'nova', { lastMessagePreview: 'room talk', updatedAt: 60, source: 'group' }),
      thread('e', 'ghost', { lastMessagePreview: 'gone', updatedAt: 70 }),
    ], bots, { unread: { b: true }, waiting: new Set() });
    expect(rows.map((r) => r.thread.id)).toEqual(['b', 'a']);
    expect(rows[0]).toMatchObject({ preview: 'Two emails to answer', unread: true, title: '', current: true });
    expect(rows[1]).toMatchObject({ title: 'Weekly plan', current: false });
  });
  test('a thread waiting on the person, or working, shows even before it has words', () => {
    const rows = threadRows([thread('a', 'nova', { status: 'running' }), thread('b', 'mira')], bots, { unread: {}, waiting: new Set(['b']) });
    expect(rows.map((r) => [r.thread.id, r.presence])).toEqual([['a', 'working'], ['b', 'needs-you']]);
  });
  test('how long ago', () => {
    const now = 10_000_000;
    expect(agoParts(now - 5_000, now)).toEqual({ unit: 'now', n: 0 });
    expect(agoParts(now - 5 * 60_000, now)).toEqual({ unit: 'min', n: 5 });
    expect(agoParts(now - 3 * 3_600_000, now)).toEqual({ unit: 'h', n: 3 });
    expect(agoParts(now - 2 * 86_400_000, now)).toEqual({ unit: 'd', n: 2 });
    expect(agoParts(now - 9 * 86_400_000, now).unit).toBe('date');
  });
});

describe('the approval level', () => {
  test('the four choices, on each agent’s own ids', () => {
    expect(levelOf({ providerId: 'claude-code', modeId: 'default' })).toBe('default');
    expect(levelOf({ providerId: 'claude-code', modeId: 'acceptEdits' })).toBe('acceptEdits');
    expect(levelOf({ providerId: 'claude-code', modeId: 'auto' })).toBe('auto');
    expect(levelOf({ providerId: 'claude-code', modeId: 'bypassPermissions' })).toBe('bypassPermissions');
    expect(levelOf({ providerId: 'codex', modeId: 'read-only' })).toBe('default');
    expect(levelOf({ providerId: 'codex', modeId: 'workspace-write' })).toBe('acceptEdits');
    expect(levelOf({ providerId: 'codex', modeId: 'agent' })).toBe('auto');
    expect(levelOf({ providerId: 'codex@work', modeId: 'agent-full-access' })).toBe('bypassPermissions');
    expect(levelOf({ providerId: 'cursor', modeId: 'acceptEdits' })).toBe('acceptEdits');
    expect(modeFor('bypassPermissions', 'codex@work')).toBe('agent-full-access');
    expect(modeFor('default', 'codex')).toBe('read-only');
    expect(modeFor('acceptEdits', 'codex')).toBe('workspace-write');
    expect(modeFor('auto', 'codex')).toBe('agent');
    expect(modeFor('bypassPermissions', 'claude-code')).toBe('bypassPermissions');
    expect(modeFor('default', 'gemini')).toBe('default');
    expect(LEVELS).toEqual(['default', 'acceptEdits', 'auto', 'bypassPermissions']);
  });
  test('no mode: Claude Code starts on default, Codex and other agents default to Auto', () => {
    expect(levelOf({ providerId: 'claude-code', modeId: undefined })).toBe('default');
    expect(levelOf({ providerId: 'codex', modeId: undefined })).toBe('auto');
    expect(levelOf({ providerId: 'gemini', modeId: undefined })).toBe('auto');
    expect(levelOf({ providerId: 'claude-code', modeId: 'plan' })).toBe('auto');
  });
});

describe('running on its own with an engine whose commands skip the countdown', () => {
  const engines = [
    { id: 'claude-code', installed: true, enabled: true, name: 'Claude Code' },
    { id: 'codex', installed: true, enabled: true, name: 'Codex' },
    { id: 'my-agent', installed: true, enabled: true, name: 'My agent' },
  ];
  test('warns for Codex, Cursor, Grok, Copilot and an added agent on its own, with the computer’s name for it', () => {
    expect(ownLevelWarning('bypassPermissions', 'codex', engines)).toEqual({ engine: 'Codex' });
    expect(ownLevelWarning('bypassPermissions', 'my-agent', engines)).toEqual({ engine: 'My agent' });
    expect(ownLevelWarning('bypassPermissions', 'grok')).toEqual({ engine: 'Grok' });
    expect(ownLevelWarning('bypassPermissions', 'someone-elses')).toEqual({});
  });
  test('says nothing when it asks, for Claude Code and OpenCode, or before the engine is known', () => {
    expect(ownLevelWarning('auto', 'codex', engines)).toBeNull();
    expect(ownLevelWarning('bypassPermissions', 'claude-code', engines)).toBeNull();
    expect(ownLevelWarning('bypassPermissions', 'opencode@x')).toBeNull();
    expect(ownLevelWarning('bypassPermissions', undefined)).toBeNull();
  });
  test('the hire sheet warns about the engine hiring uses: the starter’s own, else the computer’s default', async () => {
    const reviewer = hireables(catalogue, 'en', []).find((h) => h.card.id === 'code-reviewer')!.card;
    const researcher = hireables(catalogue, 'en', []).find((h) => h.card.id === 'researcher')!.card;
    expect(hireEngineOf(reviewer, engines, 'codex')).toBe('claude-code');
    expect(hireEngineOf(researcher, engines, 'codex')).toBe('codex');
    expect(hireEngineOf(researcher, [{ id: 'codex', installed: false, enabled: true }], 'codex')).toBeUndefined();
    // the same engine hireStarter makes the bot on
    const made: Record<string, unknown>[] = [];
    const call = (async (method: string, params: Record<string, unknown>) => {
      if (method === 'bots.create') { made.push(params); return bot('b9', { name: String(params.name) }); }
      return method === 'bots.memory.get' ? { memory: '', path: '/x' } : { ok: true };
    }) as never;
    await hireStarter({ catalogue, starterId: 'researcher', lang: 'en', level: 'bypassPermissions', call, providers: engines, defaultProviderId: 'codex' });
    expect(made[0]).toMatchObject({ providerId: hireEngineOf(researcher, engines, 'codex') });
  });
  test('its words, in English and Arabic: what can happen, and what keeps the countdown', () => {
    expect(teamEn['level.own.warn']).toContain('terminal commands and scripts without asking, so one could send, post, pay or delete with no countdown');
    expect(teamEn['level.own.warn']).toContain('Claude Code and OpenCode hold them with Undo');
    expect(teamAr['level.own.warn']).toContain('أوامر الطرفية والسكربتات دون سؤال');
    expect(teamAr['level.own.warn.title']).toBe('أوامر {engine} لا تنتظر العدّ التنازلي');
  });
});

describe('hiring a bot', () => {
  const providers = [{ id: 'claude-code', installed: true, enabled: true }, { id: 'codex', installed: true, enabled: false }];
  test('the engine: the computer’s default when it runs, else the first that does', () => {
    expect(engineFor(providers, 'claude-code')).toBe('claude-code');
    expect(engineFor(providers, 'codex')).toBe('claude-code');
    expect(engineFor([{ id: 'x', installed: false, enabled: true }], 'x')).toBeUndefined();
  });
  test('the starters, in the language asked, marked when a bot of that name is on the team (either language)', () => {
    const en = hireables(catalogue, 'en', [{ name: 'فهيم' }]);
    expect(en.length).toBe(catalogue.starters.length);
    const fahim = en.find((h) => h.card.id === 'researcher')!;
    expect(fahim.card.name).toBe('Fahim');
    expect(fahim.hired).toBe(true);
    expect(hireables(catalogue, 'ar', []).find((h) => h.card.id === 'researcher')!.card.name).toBe('فهيم');
  });
  test('the desktop’s hire: the bot with its face, soul and level, then each of its skills', async () => {
    const calls: { method: string; params: Record<string, unknown> }[] = [];
    const call = (async (method: string, params: Record<string, unknown>) => {
      calls.push({ method, params });
      if (method === 'bots.memory.get') return { memory: '# Memory\n', path: '/x/MEMORY.md' };
      return method === 'bots.create' ? bot('b1', { name: String(params.name) }) : { ok: true };
    }) as never;
    const hired = await hireStarter({ catalogue, starterId: 'researcher', lang: 'ar', level: 'bypassPermissions', call, providers, defaultProviderId: 'claude-code' });
    expect(hired.botId).toBe('b1');
    const create = calls[0]!;
    expect(create.method).toBe('bots.create');
    expect(create.params).toMatchObject({ name: 'فهيم', providerId: 'claude-code', modeId: 'bypassPermissions' });
    expect(create.params.avatarStyle).toBeTruthy();
    expect(String(create.params.instructions)).toContain('فهيم');
    expect(calls.slice(1, 4).map((c) => [c.method, c.params.name])).toEqual([['skills.save', 'research-notes'], ['skills.save', 'clear-writing'], ['skills.save', 'decision-memo']]);
    // then what it starts knowing, in its memory, and its weekly routine
    expect(calls.slice(4).map((c) => c.method)).toEqual(['bots.memory.get', 'bots.memory.set', 'routines.create']);
    expect(String(calls[5]!.params.memory)).toContain('stats.gov.sa');
  });
  test('asking first is Approve for me; nothing to run on is said before any call', async () => {
    const calls: string[] = [];
    const call = (async (method: string, params: Record<string, unknown>) => {
      calls.push(method);
      if (method === 'bots.memory.get') return { memory: '# Memory\n', path: '/x/MEMORY.md' };
      return method === 'bots.create' ? bot('b2', { name: String(params.name) }) : { ok: true };
    }) as never;
    await hireStarter({ catalogue, starterId: 'translator', lang: 'en', level: 'auto', call, providers, defaultProviderId: undefined });
    expect(calls[0]).toBe('bots.create');
    await expect(hireStarter({ catalogue, starterId: 'translator', lang: 'en', level: 'auto', call, providers: [], defaultProviderId: undefined })).rejects.toBeInstanceOf(NoEngine);
  });
  test('a failed skill takes the bot back (all or nothing)', async () => {
    const calls: string[] = [];
    const call = (async (method: string) => {
      calls.push(method);
      if (method === 'skills.save') throw new Error('disk full');
      return method === 'bots.create' ? bot('b3') : { ok: true };
    }) as never;
    await expect(hireStarter({ catalogue, starterId: 'researcher', lang: 'en', level: 'auto', call, providers, defaultProviderId: 'claude-code' })).rejects.toThrow(/disk full/);
    expect(calls).toEqual(['bots.create', 'skills.save', 'bots.delete']);
  });
});

describe('plugins', () => {
  const skill = (name: string, o: Partial<Skill> = {}): Skill => ({ name, description: `${name} words`, path: `/s/${name}`, source: 'user', updatedAt: 1, ...o } as Skill);
  test('the marketplace is the catalogue’s skills, marked when the bot has them, on shelves by tag', () => {
    const all = marketplace(catalogue, 'ar', [skill('clear-writing')]);
    expect(all.length).toBe(catalogue.skills.length);
    expect(all.find((p) => p.id === 'clear-writing')!.added).toBe(true);
    expect(all.find((p) => p.id === 'sql-query')!.added).toBe(false);
    expect(/[؀-ۿ]/.test(all.find((p) => p.id === 'clear-writing')!.title)).toBe(true);
    expect(shelves(all).length).toBeGreaterThan(1);
  });
  test('a bot’s plugins: the catalogue’s by title, its own skills by name, routines apart', () => {
    const p = pluginsOf(catalogue, 'en', [skill('clear-writing'), skill('my-own-thing'), skill('routine-weekly-report'), skill('taught-one', { source: 'taught' })]);
    expect(p.map((x) => [x.id, x.catalogue])).toEqual([['clear-writing', true], ['my-own-thing', false]]);
    expect(p[0]!.title).not.toBe('clear-writing');
    expect(p[1]!.title).toBe('my own thing');
  });
  test('an app switched off joins the bot’s list; on, it leaves it', () => {
    expect(appsOffWith(['gmail'], 'slack', false)).toEqual(['gmail', 'slack']);
    expect(appsOffWith(['gmail', 'slack'], 'gmail', true)).toEqual(['slack']);
  });
});

describe('a brief in the marketplace', () => {
  const words = (lang: 'en' | 'ar') => ({
    t: (key: string, p?: Record<string, string | number>) => translate(lang, key as MessageKey, p),
    tn: (key: string, n: number) => translatePlural(lang, key, n),
  });
  test('a routine’s schedule in either language, the Saudi week and Latin digits kept', () => {
    const en = words('en'), ar = words('ar');
    expect(whenWords({ kind: 'weekly', day: 'sun', time: '09:00' }, en.t, en.tn)).toBe('Every Sunday at 09:00');
    expect(whenWords({ kind: 'weekly', day: 'thu', time: '12:00' }, ar.t, ar.tn)).toBe('كل يوم الخميس الساعة 12:00');
    expect(whenWords({ kind: 'workdays', time: '07:00' }, en.t, en.tn)).toBe('Sunday to Thursday at 07:00');
    expect(whenWords({ kind: 'monthly', day: 1, time: '09:00' }, ar.t, ar.tn)).toBe('في اليوم 1 من كل شهر الساعة 09:00');
    expect(whenWords({ kind: 'every', hours: 2 }, ar.t, ar.tn)).toBe('كل ساعتين');
    expect(whenWords({ kind: 'every', hours: 1 }, en.t, en.tn)).toBe('Every hour');
    expect(whenWords({ kind: 'request' }, en.t, en.tn)).toBe('When you ask');
  });
  test('an app or a site by its name, an unknown one by its slug', () => {
    const en = words('en'), ar = words('ar');
    expect(appWords('googlecalendar', en.t)).toBe('Google Calendar');
    expect(appWords('googlecalendar', ar.t)).toBe('تقويم Google');
    expect(appWords('site:x.com', en.t)).toBe('X in your browser');
    expect(appWords('site:tiktok.com', ar.t)).toBe('تيك توك في متصفحك');
    expect(appWords('notion', en.t)).toBe('Notion');
    expect(appWords('site:example.org', en.t)).toBe('example.org in your browser');
  });
  test('every app and site the catalogue’s agents need has its name in both languages', () => {
    const apps = new Set([...catalogue.starters.flatMap((e) => e.body.starter.agent.apps), ...catalogue.teams.flatMap((e) => e.body.team.agents.flatMap((a) => a.apps))]);
    for (const app of apps) {
      const key = app.startsWith('site:') ? `app.site.${app.slice(5)}` : `app.name.${app}`;
      for (const lang of ['en', 'ar'] as const) expect(translate(lang, key as MessageKey), `${lang} ${app}`).not.toBe(key);
    }
  });
});

describe('routines', () => {
  test('taught ones (skills) then scheduled ones (this bot’s)', () => {
    const skills = [{ name: 'routine-weekly-report', description: 'Routine: when I ask for the weekly report', path: '', source: 'user', updatedAt: 1 } as Skill];
    const routines = [
      { id: 'r1', botId: 'nova', name: 'Morning brief', prompt: 'Brief me', schedule: '0 8 * * 1-5', enabled: true, deliverTo: 'notify', createdAt: 1, updatedAt: 1 } as Routine,
      { id: 'r2', botId: 'mira', name: 'Not hers', prompt: 'x', schedule: '0 8 * * *', enabled: true, deliverTo: 'notify', createdAt: 1, updatedAt: 1 } as Routine,
    ];
    const rows = routineRows('nova', skills, routines);
    expect(rows.map((r) => [r.kind, r.name, r.detail])).toEqual([['taught', 'Weekly report', 'when I ask for the weekly report'], ['scheduled', 'Morning brief', 'Brief me']]);
  });
  test('a schedule in a few words', () => {
    const w = { hourly: 'Every hour at {time}', daily: 'Every day at {time}', weekdays: 'Sunday to Thursday at {time}', days: '{days} at {time}', monthly: 'Day {day} at {time}', custom: '{cron}' };
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    expect(scheduleWords('0 8 * * 0-4', w, days)).toBe('Sunday to Thursday at 08:00');
    expect(scheduleWords('0 8 * * 1-5', w, days)).toBe('Mon، Tue، Wed، Thu، Fri at 08:00');
    expect(scheduleWords('30 17 * * 4', w, days)).toBe('Thu at 17:30');
    expect(scheduleWords('0 9 * * *', w, days)).toBe('Every day at 09:00');
  });
});

describe('teach as a routine', () => {
  const list = [
    msg('u1', 'user', 'Summarise my unread email and draft replies'),
    msg('a1', 'agent', 'Here are three drafts…'),
    msg('r', 'user', 'routine prompt', { via: 'routine' }),
    msg('a2', 'agent', 'Routine done'),
  ];
  test('the request a message belongs to: the person’s own, else the last of theirs before it (a routine’s prompt is not theirs)', () => {
    expect(requestFor(list, 'a1')!.id).toBe('u1');
    expect(requestFor(list, 'u1')!.id).toBe('u1');
    expect(requestFor(list, 'a2')!.id).toBe('u1');
    expect(requestFor(list, 'nope')).toBeUndefined();
  });
  test('the sheet starts from that request', () => {
    expect(teachDraft(list, 'a1')).toEqual({ name: 'Summarise my unread email and draft…', trigger: 'Summarise my unread email and draft replies' });
  });
  test('a skill name the bot’s save_skill takes', () => {
    const re = /^[a-z0-9][a-z0-9-]{1,40}$/;
    expect(routineSlug('Inbox triage!')).toBe('routine-inbox-triage');
    expect(routineSlug('فرز البريد', 1_700_000_000_000)).toBe(`routine-${(1_700_000_000_000).toString(36)}`);
    expect(routineSlug('x'.repeat(80))).toMatch(re);
    expect(routineSlug('Inbox triage')).toMatch(re);
  });
  test('the words sent ask for a trigger, ordered steps and save_skill, in the app’s language', () => {
    const en = teachPrompt('en', { name: 'Inbox triage', trigger: 'Summarise my unread email', skill: 'routine-inbox-triage', upTo: 'Here are three drafts…' });
    expect(en).toContain('save_skill');
    expect(en).toContain('routine-inbox-triage');
    expect(en).toContain('Trigger: Summarise my unread email');
    const ar = teachPrompt('ar', { name: 'فرز البريد', trigger: 'لخّص بريدي', skill: 'routine-abc', upTo: '…' });
    expect(ar).toContain('save_skill');
    expect(ar).toContain('routine-abc');
    expect(ar).toContain('روتين: ');
  });
});

describe('the Team grid’s pinned row', () => {
  // rows as the grid has them: every bot in the order it was made (the manager made after the first two)
  const rowsOf = (pinned: string[], all = ['appu', 'ledger', 'manager', 'inbox', 'notes']) =>
    all.map((id) => ({ bot: bot(id, { pinned: pinned.includes(id) }) }));
  const shape = (r: { pinned: { tiles: { bot: Bot }[]; centred: boolean }[]; rest: { bot: Bot }[] }) => ({
    pinned: r.pinned.map((row) => `${row.tiles.map((x) => x.bot.id).join(',')}${row.centred ? ' (centred)' : ''}`),
    rest: r.rest.map((x) => x.bot.id),
  });

  test('1 pinned: the manager alone, centred', () => {
    expect(shape(teamPinned(rowsOf(['manager']), 'manager'))).toEqual({ pinned: ['manager (centred)'], rest: ['appu', 'ledger', 'inbox', 'notes'] });
  });
  test('2 pinned: the manager first, a full row of two', () => {
    expect(shape(teamPinned(rowsOf(['appu', 'manager']), 'manager')).pinned).toEqual(['manager,appu']);
  });
  test('3 pinned: the manager first, then the third alone and centred', () => {
    expect(shape(teamPinned(rowsOf(['appu', 'ledger', 'manager']), 'manager')).pinned).toEqual(['manager,appu', 'ledger (centred)']);
  });
  test('4 pinned: the manager first, two full rows', () => {
    expect(shape(teamPinned(rowsOf(['appu', 'ledger', 'manager', 'inbox']), 'manager'))).toEqual({ pinned: ['manager,appu', 'ledger,inbox'], rest: ['notes'] });
  });
  test('without the manager (unpinned, or a computer without one): the order they were made', () => {
    expect(shape(teamPinned(rowsOf(['appu']), 'manager')).pinned).toEqual(['appu (centred)']);
    expect(shape(teamPinned(rowsOf(['appu', 'ledger']), undefined)).pinned).toEqual(['appu,ledger']);
    expect(shape(teamPinned(rowsOf(['appu', 'ledger', 'inbox']), undefined)).pinned).toEqual(['appu,ledger', 'inbox (centred)']);
    expect(shape(teamPinned(rowsOf(['appu', 'ledger', 'inbox', 'notes']), 'manager')).pinned).toEqual(['appu,ledger', 'inbox,notes']);
    // the manager there but unpinned stays in the grid below, in its place
    expect(shape(teamPinned(rowsOf(['appu']), 'manager')).rest).toEqual(['ledger', 'manager', 'inbox', 'notes']);
  });
  test('nothing pinned: the grid as before', () => {
    expect(shape(teamPinned(rowsOf([]), 'manager'))).toEqual({ pinned: [], rest: ['appu', 'ledger', 'manager', 'inbox', 'notes'] });
  });
});

describe('the role line (wave 2 item 3)', () => {
  test('is the role, else the first five words of the job, else nothing, as the computer\'s agents list has it', () => {
    expect(roleLine({ role: '  SEO   writer ', job: 'Writes the blog' })).toBe('SEO writer');
    expect(roleLine({ role: 'جامع وثائق المؤشر', job: '' })).toBe('جامع وثائق المؤشر');
    expect(roleLine({ job: 'Collects the NDI documents for every domain' })).toBe('Collects the NDI documents for…');
    expect(roleLine({ job: '' })).toBe('');
    expect(roleLine({ role: 'Answers customers' })).toBe('Answers customers');
  });
});
