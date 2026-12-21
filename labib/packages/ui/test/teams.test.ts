import { describe, expect, it } from 'vitest';
import { checkStyle } from '@labib/avatar';
import { bundledCatalogue, bundledFiles } from '../src/catalogueData';
import { searchTeams, styleOfFace, teamCards } from '../src/teams';

describe('the bundled catalogue', () => {
  it('is the whole catalogue, read from text embedded by the bundler (no Node files)', () => {
    const files = bundledFiles();
    expect(Object.keys(files)).toHaveLength(88); // the index and 87 entries
    expect(files['index.md']).toContain('labib-catalogue-index');
    const c = bundledCatalogue();
    expect(c.teams).toHaveLength(14);
    expect(c.starters).toHaveLength(23);
    expect(c.skills).toHaveLength(50);
    expect(bundledCatalogue()).toBe(c); // read once
  });
});

describe('the gallery\'s cards', () => {
  const c = bundledCatalogue();

  it('are the fourteen teams, in the interface\'s language', () => {
    const en = teamCards(c, 'en');
    const ar = teamCards(c, 'ar');
    expect(en).toHaveLength(14);
    expect(ar.map((t) => t.id)).toEqual(en.map((t) => t.id));
    const ops = ar.find((t) => t.id === 'operations-office')!;
    expect(ops.title).toBe('مكتب العمليات');
    expect(ops.lang).toBe('ar');
    expect(ops.members.map((m) => m.name)).toEqual(['لمياء', 'مراد', 'أسماء', 'حمزة', 'ندى']);
    expect(ops.lead).toBe('لمياء');
    expect(ops.hops).toBe(15); // five agents, 3 each
    const opsEn = en.find((t) => t.id === 'operations-office')!;
    expect(opsEn.lang).toBe('en');
    expect(opsEn.title).not.toBe(ops.title);
    expect(opsEn.description).toMatch(/[A-Za-z]/);
  });

  it('have a description, a lead and a hop limit, and faces that draw', () => {
    for (const card of teamCards(c, 'en')) {
      expect(card.title.length, card.id).toBeGreaterThan(0);
      expect(card.description.length, card.id).toBeGreaterThan(0);
      expect(card.members.length, card.id).toBeGreaterThan(1);
      expect(card.lead, card.id).toBeTruthy();
      expect(card.hops, card.id).toBeGreaterThanOrEqual(1);
      for (const m of card.members) expect(checkStyle(styleOfFace(m.face)), `${card.id} ${m.name}`).toBeNull();
    }
  });
});

describe('searching the teams', () => {
  const cards = teamCards(bundledCatalogue(), 'en');

  it('lets everything through for an empty search', () => {
    expect(searchTeams(cards, '')).toHaveLength(14);
    expect(searchTeams(cards, '   ')).toHaveLength(14);
  });

  it('finds a team by its title, in either language', () => {
    expect(searchTeams(cards, 'operations').map((t) => t.id)).toContain('operations-office');
    expect(searchTeams(cards, 'مكتب العمليات').map((t) => t.id)).toContain('operations-office');
    expect(searchTeams(cards, 'مكتب العمليات').length).toBeLessThan(12);
  });

  it('finds a team by an agent\'s name', () => {
    expect(searchTeams(cards, 'لمياء').map((t) => t.id)).toContain('operations-office');
    // the NDI team's title is written «نُضيء»: found with the damma or without it, and diacritics typed are ignored
    expect(searchTeams(cards, 'نضيء').map((t) => t.id)).toEqual(['ndi-team']);
    expect(searchTeams(cards, 'نُضيء').map((t) => t.id)).toEqual(['ndi-team']);
    expect(searchTeams(cards, 'لَمْيَاء').map((t) => t.id)).toContain('operations-office');
  });

  it('wants every word, in any order, and says nothing for a word nobody has', () => {
    const one = searchTeams(cards, 'office operations');
    expect(one.map((t) => t.id)).toContain('operations-office');
    expect(searchTeams(cards, 'operations zzzzqq')).toEqual([]);
    expect(searchTeams(cards, 'OPERATIONS').map((t) => t.id)).toContain('operations-office');
  });
});
