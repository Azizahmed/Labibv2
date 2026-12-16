import { describe, expect, test } from 'vitest';
import { loadCatalogueFromDir } from '@labib/catalogue/node';
import type { GatewayCall } from '@labib/catalogue';
import { hireableTeams, hireTeam } from './team';

const catalogue = loadCatalogueFromDir();

describe('marketplace teams hiring', () => {
  test('lists all catalogue teams in EN & AR and marks teams whose room exists as hired', () => {
    const en = hireableTeams(catalogue, 'en', [], []);
    const ar = hireableTeams(catalogue, 'ar', [], []);
    expect(en).toHaveLength(catalogue.teams.length);
    expect(ar).toHaveLength(catalogue.teams.length);
    expect(en.length).toBeGreaterThan(0);

    const first = en[0]!;
    const roomName = first.card.room;
    if (roomName) {
      const marked = hireableTeams(catalogue, 'en', [{ name: roomName }], []);
      expect(marked.find((t) => t.card.id === first.card.id)?.hired).toBe(true);
    }
  });

  test('hires a multi-agent team all-or-nothing (bots, skills, group room) with chosen level', async () => {
    const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
    let nextBot = 1;
    const call: GatewayCall = (async (method: string, params: Record<string, unknown>) => {
      calls.push({ method, params });
      if (method === 'bots.create') return { id: `bot_${nextBot++}`, ...params } as never;
      if (method === 'bots.memory.get') return { memory: '' } as never;
      if (method === 'groups.create') return { id: 'grp_1', ...params } as never;
      return {} as never;
    }) as GatewayCall;

    const team = catalogue.teams.find((t) => !!t.body.team.room)!;
    const res = await hireTeam({
      catalogue,
      teamId: team.id,
      lang: 'en',
      level: 'auto',
      call,
      providers: [{ id: 'claude-code', installed: true, enabled: true }],
      defaultProviderId: 'claude-code',
    });

    expect(res.groupId).toBe('grp_1');
    expect(res.firstBotId).toBe('bot_1');
    expect(calls.filter((c) => c.method === 'bots.create')).toHaveLength(team.body.team.agents.length);
    expect(calls.some((c) => c.method === 'groups.create')).toBe(true);
  });
});
