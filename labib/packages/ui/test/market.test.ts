import { describe, expect, it, vi } from 'vitest';
import { checkStyle } from '@labib/avatar';
import { SKILL_NAME_RE } from '../src/botWizard/model';
import { closeHire, getHireUi, openTeamHire, showHirePage, type HireBridge } from '../src/hireStore';
import {
  agentBrief, agentPreset, agentRows, bundledCatalogue, catalogueNames, catalogueSkillText, featured, fetchSkillText, holders, linkFolderName, onShelves,
  ownedSkills, parseGitHubLink, passes, rawUrls, saudiBusinessAgents, SAUDI_BUSINESS_IDS, search, shelfOf, skillBrief, skillRows, SHELVES,
} from '../src/market';

const c = bundledCatalogue();

describe('the Marketplace\'s shelves', () => {
  it('put an entry on the shelf of its first tag that names one ("hire" names none)', () => {
    expect(shelfOf(['hire', 'operations', 'admin'])).toBe('productivity');
    expect(shelfOf(['language', 'writing', 'work'])).toBe('writing');
    expect(shelfOf(['data', 'code'])).toBe('research');
    expect(shelfOf(['hire'])).toBe('other');
  });

  it('give every catalogue agent, team and skill a shelf of the six', () => {
    for (const r of [...agentRows(c, 'en'), ...skillRows(c, 'en')]) expect(SHELVES).toContain(r.shelf);
  });

  it('list the rows shelf by shelf, in the shelves\' order, leaving empty shelves out', () => {
    const shelves = onShelves(skillRows(c, 'en'));
    expect(shelves.map((s) => s.shelf)).toEqual(SHELVES.filter((s) => shelves.some((x) => x.shelf === s)));
    expect(shelves.reduce((n, s) => n + s.rows.length, 0)).toBe(56);
  });
});

describe('the Agents section', () => {
  it('lists the fifteen teams, then the twenty-four single agents, in the interface\'s language', () => {
    const ar = agentRows(c, 'ar');
    expect(ar).toHaveLength(39);
    expect(ar.slice(0, 15).every((r) => r.kind === 'team')).toBe(true);
    const ops = ar.find((r) => r.id === 'operations-office')!;
    expect(ops.name).toBe('مكتب العمليات');
    expect(ops.members).toEqual(['لمياء', 'مراد', 'أسماء', 'حمزة', 'ندى']);
    expect(ops.faces).toHaveLength(5);
    const fahim = ar.find((r) => r.id === 'researcher')!;
    expect(fahim).toMatchObject({ kind: 'agent', name: 'فهيم', skills: 3, by: 'labib' });
  });

  it('finds a row by words in either language', () => {
    const rows = agentRows(c, 'en');
    expect(search(rows, 'فهيم').map((r) => r.id)).toEqual(['researcher']);
    expect(search(rows, 'فَهِيم').map((r) => r.id)).toEqual(['researcher']);
    expect(search(rows, 'نضيء').map((r) => r.id)).toEqual(['ndi-team']);
    // words built outside the catalogue (the person's own skills) are folded too
    expect(search([{ id: 'x', hay: 'مُسَوَّدة' }], 'مسودة')).toHaveLength(1);
    expect(search(rows, 'operations').map((r) => r.id)).toContain('operations-office');
    expect(search(rows, '  ')).toHaveLength(39);
    expect(search(rows, 'zzzz')).toEqual([]);
  });

  it('features Saudi Business Agents first (NDI team, the Founding team, Raed, and every team or solo agent serving the Saudi business market)', () => {
    const rows = agentRows(c, 'en');
    const saudi = saudiBusinessAgents(rows);
    expect(saudi.map((r) => r.id)).toEqual([...SAUDI_BUSINESS_IDS]);
    expect(saudi.slice(0, 4).map((r) => r.id)).toEqual(['ndi-team', 'founding-team', 'entrepreneurship-expert', 'zatca-books']);
    expect(featured(rows).map((r) => r.id)).toEqual([...SAUDI_BUSINESS_IDS]);
    expect(featured(rows, 3).map((r) => r.id)).toEqual(['ndi-team', 'founding-team', 'entrepreneurship-expert']);
  });

  it('knows the catalogue agents\' names in both languages', () => {
    const names = catalogueNames(c);
    expect(names.has('Fahim')).toBe(true);
    expect(names.has('فهيم')).toBe(true);
    expect(names.has('لمياء')).toBe(true);
  });

  it('fills the bot wizard from a catalogue agent: its name, face, soul, job and skills, as the wizard takes them', () => {
    const p = agentPreset(c, 'researcher', 'ar');
    expect(p.name).toBe('فهيم');
    expect(p.job).toBe('يقرأ المصادر، والبيانات الرسمية السعودية أولا، ويكتب ملاحظات بحثية متوازنة بالعربية أو الإنجليزية');
    expect(p.instructions).toContain('فهيم');
    expect(checkStyle(p.face)).toBeNull();
    expect(p.skills.map((s) => s.name)).toEqual(['research-notes', 'clear-writing', 'decision-memo']);
    for (const s of p.skills) {
      expect(s.name).toMatch(SKILL_NAME_RE);
      expect(s.body.length).toBeGreaterThan(100);
      expect(s.title).toBeTruthy();
    }
    expect(() => agentPreset(c, 'nobody', 'en')).toThrow();
  });
});

describe('Verified and Public', () => {
  it('let Labib\'s own through All and Verified; Public is what others published (nothing yet)', () => {
    expect(passes('all', 'labib')).toBe(true);
    expect(passes('verified', 'labib')).toBe(true);
    expect(passes('public', 'labib')).toBe(false);
    expect(passes('public', 'public')).toBe(true);
  });
});

describe('the Skills section', () => {
  const bots = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('shows each of the person\'s skills once, on the agents that have it, the last changed first', () => {
    const rows = ownedSkills([
      { name: 'research-notes', description: '', botId: 'b', updatedAt: 5, source: 'user' },
      { name: 'research-notes', description: '', botId: 'a', updatedAt: 1, source: 'user' },
      { name: 'jadawel', description: 'Tables', botId: 'c', updatedAt: 9, source: 'user' },
      { name: 'routine-x', description: '', botId: 'a', updatedAt: 2, source: 'taught' },
      { name: 'gone', description: '', botId: 'deleted', updatedAt: 99 },
    ], bots, c, 'en');
    expect(rows.map((r) => r.name)).toEqual(['jadawel', 'research-notes', 'routine-x']);
    expect(rows[0]).toMatchObject({ title: 'jadawel', description: 'Tables', origin: 'made', botIds: ['c'] });
    expect(rows[1]).toMatchObject({ origin: 'catalogue', botIds: ['a', 'b'] });
    expect(rows[1]!.title).not.toBe('research-notes');
    expect(rows[2]!.origin).toBe('taught');
  });

  it('says which agents have a skill', () => {
    expect([...holders([{ name: 'x', description: '', botId: 'a' }, { name: 'y', description: '', botId: 'b' }, { name: 'x', description: '', botId: 'c' }], 'x')]).toEqual(['a', 'c']);
  });

  it('writes a catalogue skill the way hiring does', () => {
    const s = catalogueSkillText(c, 'email-draft', 'ar');
    expect(s.name).toBe('email-draft');
    expect(s.body.length).toBeGreaterThan(100);
    expect(s.description).toBeTruthy();
  });
});

describe('a skill from a GitHub link', () => {
  it('reads a repository, a folder, a SKILL.md and a raw link, with or without https', () => {
    expect(parseGitHubLink('https://github.com/anthropics/skills')).toEqual({ owner: 'anthropics', repo: 'skills', ref: undefined, path: '', file: false });
    expect(parseGitHubLink('github.com/anthropics/skills/tree/main/document-skills/docx')).toEqual({ owner: 'anthropics', repo: 'skills', ref: 'main', path: 'document-skills/docx', file: false });
    expect(parseGitHubLink('https://github.com/o/r/blob/v2/a/SKILL.md')).toEqual({ owner: 'o', repo: 'r', ref: 'v2', path: 'a/SKILL.md', file: true });
    expect(parseGitHubLink('https://raw.githubusercontent.com/o/r/main/x/SKILL.md')).toEqual({ owner: 'o', repo: 'r', ref: 'main', path: 'x/SKILL.md', file: true });
    expect(parseGitHubLink('https://github.com/o/r.git')!.repo).toBe('r');
  });

  it('is not anything else: a search, another site, a path that climbs out', () => {
    for (const s of ['email', 'research notes', 'https://gitlab.com/o/r', 'https://github.com/o', 'https://github.com/o/r/issues/3', 'github.com/o/r/tree/main/../x']) {
      expect(parseGitHubLink(s), s).toBeNull();
    }
  });

  it('reads the folder\'s SKILL.md from GitHub\'s raw files, on the default branch when the link names none', () => {
    expect(rawUrls(parseGitHubLink('github.com/o/r/tree/main/skills/my-skill')!)).toEqual([
      'https://raw.githubusercontent.com/o/r/main/skills/my-skill/SKILL.md',
      'https://raw.githubusercontent.com/o/r/main/skills/my-skill/skill.md',
    ]);
    expect(rawUrls(parseGitHubLink('github.com/o/r')!)[0]).toBe('https://raw.githubusercontent.com/o/r/HEAD/SKILL.md');
    expect(rawUrls(parseGitHubLink('github.com/o/r/blob/main/a%20b/SKILL.md')!)).toEqual(['https://raw.githubusercontent.com/o/r/main/a%20b/SKILL.md']);
  });

  it('names a skill after its folder when its text names nothing', () => {
    expect(linkFolderName(parseGitHubLink('github.com/o/r/tree/main/skills/my-skill')!)).toBe('my-skill');
    expect(linkFolderName(parseGitHubLink('github.com/o/r/blob/main/skills/pdf/SKILL.md')!)).toBe('pdf');
    expect(linkFolderName(parseGitHubLink('github.com/o/r')!)).toBe('r');
  });

  it('tries SKILL.md, then skill.md, and says when there is neither', async () => {
    const link = parseGitHubLink('github.com/o/r/tree/main/s')!;
    const get = vi.fn(async (url: string) => (url.endsWith('/skill.md') ? new Response('---\nname: s\n---\nHi') : new Response('', { status: 404 })));
    await expect(fetchSkillText(link, get)).resolves.toContain('name: s');
    expect(get).toHaveBeenCalledTimes(2);
    await expect(fetchSkillText(link, async () => new Response('', { status: 404 }))).rejects.toThrow('notFound');
    await expect(fetchSkillText(link, async () => new Response('x'.repeat(200_000)))).rejects.toThrow('tooBig');
  });
});

describe('a team hired from the Marketplace', () => {
  it('opens its wizard straight away, and Back closes it and returns to the Marketplace', () => {
    const bridge = { call: vi.fn(), providers: [], defaultProviderId: 'claude-code' } as unknown as HireBridge;
    const back = vi.fn();
    openTeamHire(bridge, 'operations-office', back);
    expect(getHireUi()).toMatchObject({ page: 'team', teamId: 'operations-office' });
    showHirePage('gallery');
    expect(getHireUi().page).toBeNull();
    expect(back).toHaveBeenCalledOnce();
    closeHire();
  });
});

describe('a brief (pressing an agent, a team or a skill)', () => {
  it('gives a team what it does, its agents, its skills once each, its apps once each and every member\'s routines', () => {
    const b = agentBrief(c, 'team', 'operations-office', 'ar')!;
    expect(b).toMatchObject({ kind: 'team', lang: 'ar', name: 'مكتب العمليات' });
    expect(b.members.map((m) => m.name)).toEqual(['لمياء', 'مراد', 'أسماء', 'حمزة', 'ندى']);
    expect(b.members.every((m) => m.role.length > 0)).toBe(true);
    expect(b.skills.map((s) => s.id)).toEqual(['decision-memo', 'day-ahead', 'travel-itinerary', 'minutes-from-notes', 'monthly-budget', 'sheet-check', 'tidy-data', 'sql-query']);
    expect(b.skills.every((s) => s.title && s.description)).toBe(true);
    expect(b.apps).toEqual(['googlecalendar', 'gmail', 'googledocs', 'googlesheets']);
    expect(b.routines.map((r) => [r.by, r.when])).toEqual([
      ['لمياء', { kind: 'workdays', time: '08:00' }],
      ['أسماء', { kind: 'workdays', time: '08:30' }],
      ['حمزة', { kind: 'weekly', day: 'thu', time: '12:00' }],
    ]);
    expect(b.routines.every((r) => r.name && r.what)).toBe(true);
  });

  it('gives a single agent what it does, its skills, apps and routines, and no members', () => {
    const b = agentBrief(c, 'agent', 'day-planner', 'en')!;
    expect(b).toMatchObject({ kind: 'agent', lang: 'en', members: [], apps: ['googlecalendar', 'gmail'] });
    expect(b.faces).toHaveLength(1);
    expect(b.skills.map((s) => s.id)).toEqual(['day-ahead', 'travel-itinerary', 'email-draft']);
    expect(b.routines.map((r) => r.when.kind)).toEqual(['workdays', 'weekly', 'monthly']);
    expect(b.routines.every((r) => r.by === undefined)).toBe(true);
  });

  it('is in the language asked, and says nothing for an id of the other kind or none', () => {
    expect(agentBrief(c, 'agent', 'day-planner', 'ar')!.name).not.toBe(agentBrief(c, 'agent', 'day-planner', 'en')!.name);
    expect(agentBrief(c, 'team', 'day-planner', 'en')).toBeUndefined();
    expect(agentBrief(c, 'agent', 'operations-office', 'en')).toBeUndefined();
    expect(agentBrief(c, 'agent', 'nobody', 'en')).toBeUndefined();
  });

  it('gives a skill what it does and the teams and agents that come with it', () => {
    const b = skillBrief(c, 'decision-memo', 'ar')!;
    const row = skillRows(c, 'ar').find((r) => r.id === 'decision-memo')!;
    expect(b).toMatchObject({ id: 'decision-memo', lang: 'ar', title: row.title, description: row.description, shelf: row.shelf });
    expect(b.usedBy.map((u) => u.id)).toEqual(expect.arrayContaining(['operations-office', 'software-crew', 'researcher']));
    expect(skillBrief(c, 'day-planner', 'en')).toBeUndefined();
  });

  it('opens for every row the Marketplace lists', () => {
    for (const lang of ['en', 'ar'] as const) {
      for (const r of agentRows(c, lang)) expect(agentBrief(c, r.kind, r.id, lang)?.name).toBe(r.name);
      for (const r of skillRows(c, lang)) expect(skillBrief(c, r.id, lang)?.title).toBe(r.title);
    }
  });
});
