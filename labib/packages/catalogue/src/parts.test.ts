/**
 * A ready agent's four parts: skills (already there), knowledge, routines and apps. What the format reads and refuses,
 * the schedules they become, what hiring makes of them, the library's shelves, the creator agents, and the builder's draft.
 */
import { describe, expect, it } from 'vitest';
import { builderInstructions, draftFromBuilt, readBuilt } from './builder';
import { loadCatalogueFromDir } from './node';
import {
  CATEGORIES, addApp, categoriesOf, categoryCounts, categoryOf, hireDraft, initialHire, openInterview, openLibrary, pickStarter, searchCards,
  skillChips, starterCards, whenOfKind,
} from './hire';
import { memoryWithKnowledge, planStarter, planTeam, routineCreateParams } from './mapping';
import { parseEntry } from './parse';
import { cronOf, lastDue, parseApp, parseWhen, whenOfCron, writeWhen } from './plan';
import { runHire, HireFailed, type GatewayCall } from './run';
import { isStarter, type StarterEntry, type TeamEntry } from './types';

const catalogue = loadCatalogueFromDir();
const starter = (id: string) => catalogue.byId.get(id) as StarterEntry;
const team = (id: string) => catalogue.byId.get(id) as TeamEntry;

const head = (kind: string) => `@@@ labib-catalogue-entry 1\nkind: ${kind}\nid: t\nversion: 1\nlanguages: en\n\n`;
const STARTER = (more: string, agent = '') => `${head('starter')}@@@ agent\nengine: any\n${agent}
@@@ en\nname: Ana\nrole: Does things

@@@ en work\n- Works.

@@@ en first words\nHello.
${more}`;
const refuses = (text: string, line: number, why: RegExp) => {
  try {
    parseEntry(text);
  } catch (e) {
    expect((e as Error).message).toMatch(why);
    expect((e as { line?: number }).line).toBe(line);
    return;
  }
  throw new Error('it was read');
};

describe('the format reads the new parts', () => {
  it('reads a starter with knowledge, routines and apps', () => {
    const e = parseEntry(STARTER(`
@@@ routine 1\nwhen: daily 07:00

@@@ routine 2\nwhen: request

@@@ en knowledge\n- SPA (spa.gov.sa) is the official source.\n\n* Saudi time is UTC+3.

@@@ en routine 1\nname: Morning\nwhat: Look at the news.

@@@ en routine 2\nname: Ask me\nwhat: Write ten hooks.
`, 'apps: site:www.X.com, gmail, site:tiktok.com\n'));
    if (!isStarter(e)) throw new Error('not a starter');
    const s = e.body.starter;
    expect(s.agent.apps).toEqual(['site:x.com', 'gmail', 'site:tiktok.com']);
    expect(s.agent.routines).toEqual([{ kind: 'daily', time: '07:00' }, { kind: 'request' }]);
    expect(s.faces.en!.knowledge).toEqual(['SPA (spa.gov.sa) is the official source.', 'Saudi time is UTC+3.']);
    expect(s.faces.en!.routines).toEqual([{ name: 'Morning', what: 'Look at the news.' }, { name: 'Ask me', what: 'Write ten hooks.' }]);
  });

  it('still reads entries without them: none of each', () => {
    const e = parseEntry(STARTER(''));
    if (!isStarter(e)) throw new Error('not a starter');
    const s = e.body.starter;
    expect(s.agent.apps).toEqual([]);
    expect(s.agent.routines).toEqual([]);
    expect(s.faces.en!.knowledge).toEqual([]);
    expect(s.faces.en!.routines).toEqual([]);
    // a team member with none of them, beside members with some (the operations office's data tidier)
    const nada = team('operations-office').body.team;
    expect(nada.agents[4]!.routines).toEqual([]);
    for (const f of Object.values(nada.faces)) expect(f!.agents[4]!.knowledge).toEqual([]);
  });

  it('reads a team member\'s routines and knowledge', () => {
    const t = team('creator-studio').body.team;
    expect(t.agents).toHaveLength(8);
    expect(t.agents[0]!.routines).toEqual([{ kind: 'daily', time: '07:00' }]);
    expect(t.faces.ar!.agents[0]!.routines[0]!.name).toBe('بحث الصباح');
    expect(t.faces.en!.agents[6]!.knowledge.join(' ')).toContain('Mawthooq');
  });

  it('refuses what does not fit, with the line', () => {
    refuses(STARTER('\n@@@ routine 1\nwhen: sometimes\n'), 21, /not a schedule/);
    refuses(STARTER('\n@@@ routine 1\nwhen: daily 25:00\n'), 21, /not a time/);
    refuses(STARTER('\n@@@ routine 1\nwhen: monthly 31 09:00\n'), 21, /1 to 28/);
    refuses(STARTER('\n@@@ routine 1\nwhen: every 24h\n'), 21, /1h to 12h/);
    refuses(STARTER('\n@@@ routine 1\nwhen: weekly someday 09:00\n'), 21, /not a day/);
    refuses(STARTER('\n@@@ routine 7\nwhen: daily 09:00\n'), 20, /routine's number is 1 to 6/);
    refuses(STARTER('\n@@@ routine 1\nwhen: daily 09:00\n'), 1, /routine 1 has no \[en routine 1\]/);
    refuses(STARTER('\n@@@ en routine 1\nname: A\nwhat: B\n'), 1, /no \[routine N\] schedule/);
    refuses(STARTER('\n@@@ routine 2\nwhen: daily 09:00\n'), 1, /without gaps/);
    refuses(STARTER('', 'apps: gmail, not an app\n'), 9, /not an app/);
    refuses(STARTER('', 'apps: a, b, c, d, e, f, g, h, i\n'), 9, /at most 8 apps/);
    refuses(STARTER('', 'apps: gmail, GMAIL\n'), 9, /given twice/);
    refuses(STARTER(`\n@@@ en knowledge\n- ${'x'.repeat(301)}\n`), 21, /at most 300 characters/);
    refuses(STARTER(`\n@@@ en knowledge\n${Array.from({ length: 21 }, (_, i) => `- line ${i}`).join('\n')}\n`), 20, /at most 20 lines/);
    refuses(STARTER('\n@@@ en knowledge\n- the key is ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n'), 10, /looks like a key/);
  });
});

describe('schedules', () => {
  it('reads and writes every kind, and makes the cron AppuBot runs', () => {
    const cases: [string, string | undefined][] = [
      ['daily 07:00', '0 7 * * *'], ['workdays 12:30', '30 12 * * 0-4'], ['weekly sun 09:00', '0 9 * * 0'],
      ['monthly 1 10:00', '0 10 1 * *'], ['every 2h', '0 */2 * * *'], ['request', undefined],
    ];
    for (const [line, cron] of cases) {
      const w = parseWhen(line);
      expect(writeWhen(w)).toBe(line);
      expect(cronOf(w)).toBe(cron);
      if (cron) expect(whenOfCron(cron)).toEqual(w);
    }
    expect(whenOfCron('*/5 * * * *')).toBeUndefined();
  });

  it('knows when a routine was last due', () => {
    const at = (s: string) => new Date(s).getTime();
    // a Monday 06:00 local: a 07:00 daily routine was last due on Sunday at 07:00
    expect(lastDue('0 7 * * *', at('2026-12-07T06:00:00'))).toBe(at('2026-12-06T07:00:00'));
    expect(lastDue('0 7 * * *', at('2026-12-07T08:00:00'))).toBe(at('2026-12-07T07:00:00'));
    // Saudi workdays (Sunday to Thursday): on a Saturday the last was Thursday
    expect(lastDue('30 12 * * 0-4', at('2026-12-05T13:00:00'))).toBe(at('2026-12-03T12:30:00'));
    expect(lastDue('0 9 * * 0', at('2026-12-05T13:00:00'))).toBe(at('2026-11-29T09:00:00'));
    expect(lastDue('0 10 1 * *', at('2026-12-04T13:00:00'))).toBe(at('2026-12-01T10:00:00'));
    expect(lastDue('0 */2 * * *', at('2026-12-04T13:15:00'))).toBe(at('2026-12-04T12:00:00'));
    expect(lastDue('*/5 * * * *', at('2026-12-04T13:15:00'))).toBeUndefined();
  });

  it('reads apps and sites', () => {
    expect(parseApp('Gmail')).toEqual({ kind: 'app', slug: 'gmail' });
    expect(parseApp('site:www.instagram.com')).toEqual({ kind: 'site', domain: 'instagram.com' });
    expect(parseApp('site:not a site')).toBeUndefined();
    expect(parseApp('two words')).toBeUndefined();
  });
});

describe('hiring a ready agent', () => {
  const fake = (fail?: string) => {
    const calls: [string, unknown][] = [];
    let n = 0;
    const call = (async (method: string, params: unknown) => {
      calls.push([method, params]);
      if (method === fail) throw new Error('refused');
      if (method === 'bots.create') return { id: `bot-${++n}` };
      if (method === 'bots.memory.get') return { memory: '# Memory\n\nNothing yet.\n', path: '/x/MEMORY.md' };
      if (method === 'routines.create') return { id: `rtn-${++n}` };
      return { ok: true };
    }) as unknown as GatewayCall;
    return { calls, call };
  };

  it('writes its knowledge into memory, makes its scheduled routines and records where it came from', async () => {
    const draft = planStarter(catalogue, starter('creator-researcher'), 'ar');
    const { calls, call } = fake();
    await runHire({ bots: [draft], group: undefined }, call, 'claude-code');
    const create = calls.find(([m]) => m === 'bots.create')![1] as { template: unknown };
    expect(create.template).toEqual({ id: 'creator-researcher', apps: ['site:snapchat.com', 'site:x.com', 'site:tiktok.com', 'site:instagram.com', 'site:linkedin.com'] });
    const memory = calls.find(([m]) => m === 'bots.memory.set')![1] as { memory: string };
    expect(memory.memory).toContain('# Memory\n\nNothing yet.\n\n## ما أبدأ به\n\n- عطلة نهاية الأسبوع');
    const routine = calls.find(([m]) => m === 'routines.create')![1];
    expect(routine).toEqual({ botId: 'bot-1', name: 'بحث الصباح', prompt: expect.stringContaining('3 أفكار'), schedule: '0 7 * * *', enabled: true, deliverTo: 'notify' });
  });

  it('makes no routine for an "on request" one, and adds no memory when there is no knowledge', async () => {
    const hooks = planStarter(catalogue, starter('creator-hook-lab'), 'en');
    expect(hooks.routines.map((r) => r.when.kind)).toEqual(['request']);
    expect(routineCreateParams('b', hooks.routines[0]!)).toBeUndefined();
    const { calls, call } = fake();
    const bare = planStarter(catalogue, starter('translator'), 'en');
    await runHire({ bots: [{ ...bare, knowledge: [] }], group: undefined }, call, 'claude-code');
    // the translator's one routine is on request: no routine is made, and with no knowledge no memory is written
    expect(calls.map(([m]) => m)).toEqual(['bots.create', 'skills.save', 'skills.save', 'skills.save']);
    expect(memoryWithKnowledge('# M\n', [], 'en')).toBe('# M\n');
  });

  it('takes the bot back when a routine cannot be made', async () => {
    const { calls, call } = fake('routines.create');
    const err = await runHire({ bots: [planStarter(catalogue, starter('creator-news-radar'), 'en')], group: undefined }, call, 'claude-code').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HireFailed);
    expect((err as HireFailed).step).toMatch(/^routines.create News check/);
    expect(calls.at(-1)).toEqual(['bots.delete', { id: 'bot-1', deleteWorkspace: true }]);
  });

  it('hires the Creator studio as eight agents in one room led by the researcher, each with its parts', () => {
    const p = planTeam(catalogue, team('creator-studio'), 'ar');
    expect(p.title).toBe('استوديو صانع المحتوى');
    expect(p.bots).toHaveLength(8);
    expect(p.group!.leadKey).toBe('creator-studio:1');
    expect(p.bots.map((b) => b.routines[0]!.when.kind)).toEqual(['daily', 'every', 'request', 'daily', 'daily', 'daily', 'weekly', 'monthly']);
    expect(p.bots[7]!.create.template).toEqual({ id: 'creator-studio:8', apps: ['gmail', 'jadawel'] });
  });
});

describe('the creator agents', () => {
  const ids = ['researcher', 'news-radar', 'hook-lab', 'reply-radar', 'analytics-coach', 'post-mortem', 'sponsorship-hunter', 'invoice-chaser'].map((x) => `creator-${x}`);
  const SITES = ['site:snapchat.com', 'site:x.com', 'site:tiktok.com', 'site:instagram.com', 'site:linkedin.com'];

  it('are eight, each with an Arabic and an English name, on the Creators shelf', () => {
    for (const id of ids) {
      const s = starter(id).body.starter;
      expect(s.faces.ar!.name, id).toMatch(/^[؀-ۿ]+$/);
      expect(s.faces.en!.name, id).toMatch(/^[A-Z][a-z]+$/);
      expect(categoryOf(starter(id).tags)).toBe('creators');
    }
    const names = ids.map((id) => starter(id).body.starter.faces.en!.name);
    expect(new Set(names).size).toBe(8);
  });

  it('run on the schedules they were asked for', () => {
    const when = ids.map((id) => writeWhen(starter(id).body.starter.agent.routines[0]!));
    expect(when).toEqual(['daily 07:00', 'every 2h', 'request', 'daily 12:30', 'daily 22:00', 'daily 08:00', 'weekly sun 09:00', 'monthly 1 10:00']);
  });

  it('read the platforms through the person\'s own browser, and only the invoice chaser keeps to email and a table', () => {
    for (const id of ids.slice(0, 7)) for (const a of starter(id).body.starter.agent.apps) if (a.startsWith('site:')) expect(SITES).toContain(a);
    expect(starter('creator-researcher').body.starter.agent.apps).toEqual(SITES);
    expect(starter('creator-invoice-chaser').body.starter.agent.apps).toEqual(['gmail', 'jadawel']);
  });

  it('research and draft, and never post, send or reply on their own, in both languages', () => {
    for (const id of ids) {
      const f = starter(id).body.starter.faces;
      expect(f.en!.work, id).toMatch(/the person decides and posts\. Never post, send, reply/);
      expect(f.ar!.work, id).toMatch(/والشخص يقرر وينشر\. لا تنشر ولا ترسل ولا ترد/);
    }
    for (const lang of ['en', 'ar'] as const) {
      for (const a of team('creator-studio').body.team.faces[lang]!.agents) expect(a.soul).toMatch(lang === 'en' ? /Never post, send, reply/ : /لا تنشر ولا ترسل ولا ترد/);
    }
  });

  it('keep Saudi rules: the Mawthooq licence, and riyals with 15% VAT', () => {
    expect(starter('creator-sponsorship-hunter').body.starter.faces.en!.work).toContain('Mawthooq');
    expect(starter('creator-sponsorship-hunter').body.starter.faces.ar!.work).toContain('موثوق');
    const inv = starter('creator-invoice-chaser').body.starter.faces;
    expect(inv.en!.knowledge.join(' ')).toMatch(/SAR.*15%/s);
    expect(inv.ar!.knowledge.join(' ')).toMatch(/بالريال.*15%/s);
  });

  it('are the same agents in the Creator studio', () => {
    const t = team('creator-studio').body.team;
    ids.forEach((id, i) => {
      const s = starter(id).body.starter;
      expect(t.agents[i]!.apps).toEqual(s.agent.apps);
      expect(t.agents[i]!.routines).toEqual(s.agent.routines);
      expect(t.agents[i]!.skills).toEqual(s.agent.skills);
      expect(t.faces.ar!.agents[i]!.name).toBe(s.faces.ar!.name);
      expect(t.faces.en!.agents[i]!.knowledge).toEqual(s.faces.en!.knowledge);
    });
  });
});

describe('the library', () => {
  it('puts every starter on a shelf, the older ones by their tags', () => {
    const cards = starterCards(catalogue, 'en');
    const counts = categoryCounts(cards);
    expect(Object.keys(counts)).toEqual([...CATEGORIES]);
    expect(counts.creators).toBe(8);
    expect(cards.find((c) => c.id === 'home-budget')!.category).toBe('home');
    expect(cards.find((c) => c.id === 'study-partner')!.category).toBe('study');
    expect(cards.find((c) => c.id === 'code-reviewer')!.category).toBe('work');
    expect(categoryOf(['personal', 'work'])).toBe('work');
    expect(categoryOf(['sales'])).toBe('business');
    expect(categoryOf([])).toBe('work');
    // the Saudi business agents: tax comes before money, so ZATCA bookkeeping is business, not home
    for (const id of ['zatca-books', 'saudi-sales', 'entrepreneurship-expert']) expect(cards.find((c) => c.id === id)!.category, id).toBe('business');
  });

  it('shows a card on every shelf its tags name, its own first', () => {
    expect(categoriesOf(['creators', 'business', 'money', 'saudi'])).toEqual(['creators', 'business']);
    expect(categoriesOf(['personal', 'money'])).toEqual(['home']);
    expect(categoriesOf(['work', 'study', 'writing'])).toEqual(['work', 'study']);
    expect(categoriesOf([])).toEqual(['work']);
    const cards = starterCards(catalogue, 'en');
    const business = searchCards(cards, '', 'business').map((i) => cards[i]!.id);
    expect(business).toEqual(expect.arrayContaining(['creator-sponsorship-hunter', 'creator-invoice-chaser']));
    expect(categoryCounts(cards).business).toBe(business.length);
  });

  it('searches within a shelf, in either language', () => {
    const cards = starterCards(catalogue, 'ar');
    expect(searchCards(cards, '', 'creators')).toHaveLength(8);
    expect(searchCards(cards, 'invoice', 'creators').map((i) => cards[i]!.id)).toEqual(['creator-invoice-chaser']);
    expect(searchCards(cards, 'فواتير', 'creators').map((i) => cards[i]!.id)).toEqual(['creator-invoice-chaser']);
    expect(searchCards(cards, 'invoice', 'study')).toEqual([]);
  });

  it('opens on the two ways in, and a pick fills every part, still open to change', () => {
    let s = initialHire('en');
    expect(s.opening).toBe('choose');
    expect(openInterview(s).opening).toBe('interview');
    s = openLibrary(s);
    expect([s.opening, s.step]).toEqual([null, 'job']);
    const card = starterCards(catalogue, 'en').find((c) => c.id === 'creator-sponsorship-hunter')!;
    s = pickStarter(s, card);
    expect(s.draft.apps).toContain('gmail');
    expect(s.draft.routines[0]!.when).toEqual({ kind: 'weekly', day: 'sun', time: '09:00' });
    expect(s.draft.knowledge[0]).toContain('Mawthooq');
    // the person drops an app, adds a site and moves the routine to Mondays before hiring
    const d = addApp({ ...s.draft, apps: s.draft.apps.filter((a) => a !== 'gmail') }, 'snapchat.com');
    const moved = { ...d, routines: [{ ...d.routines[0]!, when: whenOfKind(d.routines[0]!.when, 'workdays') }] };
    const { bot } = hireDraft({ ...s, draft: moved }, catalogue);
    expect(bot.create.template).toEqual({ id: 'creator-sponsorship-hunter', apps: ['site:instagram.com', 'site:tiktok.com', 'site:snapchat.com', 'site:linkedin.com'] });
    expect(bot.routines[0]!.when).toEqual({ kind: 'workdays', time: '09:00' });
    expect(bot.knowledge).toEqual(card.knowledge);
  });
});

describe('the builder\'s draft', () => {
  const ids = catalogue.skills.map((s) => s.id);
  const reply = (o: unknown) => `Here it is.\n\n\`\`\`labib-agent\n${JSON.stringify(o)}\n\`\`\`\n`;

  it('reads the last draft block, keeping only what fits', () => {
    const b = readBuilt(reply({
      name: 'Maha', role: 'Watches café openings in Riyadh', instructions: ['Find new cafés.', '- Never post.'],
      skills: ['trend-scan', 'made-up', 'trend-scan'], knowledge: ['Riyadh Season runs in winter.', 42],
      routines: [{ when: 'daily 08:00', name: 'Morning', what: 'Find new cafés.' }, { when: 'whenever', what: 'Ask me.' }, { when: 'daily 09:00', what: '' }],
      apps: ['site:instagram.com', 'gmail', 'bad app', 'GMAIL'],
    }), ids)!;
    expect(b.name).toBe('Maha');
    expect(b.work).toBe('- Find new cafés.\n- Never post.');
    expect(b.skills).toEqual(['trend-scan']);
    expect(b.knowledge).toEqual(['Riyadh Season runs in winter.']);
    expect(b.routines).toEqual([{ when: { kind: 'daily', time: '08:00' }, name: 'Morning', what: 'Find new cafés.' }, { when: { kind: 'request' }, name: '', what: 'Ask me.' }]);
    expect(b.apps).toEqual(['site:instagram.com', 'gmail']);
    const d = draftFromBuilt(b, skillChips(catalogue, 'en'));
    expect(d.skills.map((s) => s.id)).toEqual(['trend-scan']);
    expect(d.starterId).toBeUndefined();
  });

  it('has no draft while it is still asking, or when the block is broken or names Labib', () => {
    expect(readBuilt('What should it do?', ids)).toBeUndefined();
    expect(readBuilt('```labib-agent\n{not json\n```', ids)).toBeUndefined();
    expect(readBuilt(reply({ name: 'Labib' }), ids)).toBeUndefined();
    expect(readBuilt(reply({ role: 'no name' }), ids)).toBeUndefined();
  });

  it('is told to interview in the interface\'s language, to make nothing itself, and which skills exist', () => {
    const ar = builderInstructions('ar', skillChips(catalogue, 'ar'));
    expect(ar).toContain('Speak Arabic');
    expect(ar).toContain('- trend-scan:');
    expect(ar).toMatch(/Never use a tool/);
    expect(builderInstructions('en', [])).toContain('Speak English');
  });
});
