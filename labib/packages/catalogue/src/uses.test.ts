import { describe, expect, it } from 'vitest';
import { loadCatalogueFromDir } from './node';
import { skillUsers } from './uses';

const c = loadCatalogueFromDir();

describe('which teams and ready agents come with a skill', () => {
  it('names each team a member of which has it, then each ready agent, in the language asked', () => {
    const en = skillUsers(c, 'decision-memo', 'en');
    const kinds = en.map((u) => u.kind);
    expect(kinds.indexOf('agent')).toBeGreaterThan(kinds.lastIndexOf('team'));
    expect(en.find((u) => u.id === 'software-crew')).toMatchObject({ kind: 'team', lang: 'en' });
    expect(en.find((u) => u.id === 'researcher')).toMatchObject({ kind: 'agent', lang: 'en', faces: [expect.any(Object)] });
    const ar = skillUsers(c, 'decision-memo', 'ar');
    expect(ar.map((u) => u.id)).toEqual(en.map((u) => u.id));
    expect(ar.find((u) => u.id === 'researcher')!.name).not.toBe(en.find((u) => u.id === 'researcher')!.name);
  });

  it('gives a team every member\'s face', () => {
    const crew = skillUsers(c, 'unit-tests', 'en').find((u) => u.id === 'software-crew')!;
    expect(crew.faces).toHaveLength(c.teams.find((e) => e.id === 'software-crew')!.body.team.agents.length);
  });

  it('finds nothing for a skill nobody comes with, or one that is not there', () => {
    const used = new Set([...c.teams.flatMap((e) => e.body.team.agents.flatMap((a) => a.skills)), ...c.starters.flatMap((e) => e.body.starter.agent.skills)]);
    for (const s of c.skills) expect(skillUsers(c, s.id, 'en').length > 0).toBe(used.has(s.id));
    expect(skillUsers(c, 'no-such-skill', 'en')).toEqual([]);
  });
});
