import { Methods, type MethodName } from '@appubot/protocol';
import { beforeAll, describe, expect, it } from 'vitest';
import { HireFailed, initialHire, pickStarter, setName, setFolder, setProvider, setApproval, starterCards, type GatewayCall } from '@labib/catalogue';
import { installTranslations } from '../src/i18n';
import { bundledCatalogue } from '../src/catalogueData';
import { NoEngine, failureText, hireAgent, hireTeam } from '../src/hireActions';
import { closeHire, defaultEngine, getHireUi, openHire, showHirePage, subscribeHire, usableProviders, type HireBridge } from '../src/hireStore';

const catalogue = bundledCatalogue();
beforeAll(() => installTranslations());

/** a gateway in memory that reads every call by the protocol's own schema, keeps what exists and can be told to fail */
function fakeGateway(fail?: (method: string, params: Record<string, unknown>) => boolean) {
  const bots = new Map<string, { name: string; params: Record<string, unknown>; skills: string[] }>();
  const groups = new Map<string, Record<string, unknown>>();
  const calls: string[] = [];
  const call = (async (method: string, params: unknown) => {
    const parsed = Methods[method as MethodName].params.parse(params) as Record<string, unknown>;
    if (fail?.(method, parsed)) throw new Error(`${method} refused`);
    calls.push(method);
    switch (method) {
      case 'bots.create': { const id = `bot-${bots.size + 1}`; bots.set(id, { name: parsed['name'] as string, params: parsed, skills: [] }); return { id }; }
      case 'skills.save': { bots.get(parsed['botId'] as string)!.skills.push(parsed['name'] as string); return { name: parsed['name'] }; }
      case 'groups.create': { const id = `grp-${groups.size + 1}`; groups.set(id, parsed); return { id }; }
      case 'groups.delete': { groups.delete(parsed['id'] as string); return { ok: true }; }
      case 'bots.delete': { bots.delete(parsed['id'] as string); return { ok: true }; }
      // a ready agent's knowledge and routines (the Creator studio's members have both)
      case 'bots.memory.get': return { memory: '', path: '/MEMORY.md' };
      case 'bots.memory.set': return { ok: true };
      case 'routines.create': return { id: `rtn-${calls.length}` };
      default: throw new Error(`unexpected ${method}`);
    }
  }) as unknown as GatewayCall;
  return { call, bots, groups, calls };
}

const bridge = (call: GatewayCall, over: Partial<HireBridge> = {}): HireBridge => ({
  call,
  providers: [{ id: 'claude-code', name: 'Claude Code', installed: true, enabled: true }, { id: 'codex', name: 'Codex', installed: false, enabled: true }],
  defaultProviderId: 'claude-code',
  ...over,
});

describe('which engine a hire runs on', () => {
  it('is the default when it can run, else the first that can, else none', () => {
    const call = fakeGateway().call;
    expect(defaultEngine(bridge(call))).toBe('claude-code');
    expect(defaultEngine(bridge(call, { defaultProviderId: 'codex' }))).toBe('claude-code');
    expect(defaultEngine(bridge(call, { providers: [] }))).toBeUndefined();
    expect(usableProviders(bridge(call)).map((p) => p.id)).toEqual(['claude-code']);
  });
});

describe('hiring the operations office', () => {
  it('makes five bots with their Arabic names and faces, their skills, and a room led by Lamia with its hop limit', async () => {
    const gw = fakeGateway();
    const hired = await hireTeam(bridge(gw.call), catalogue, 'operations-office', 'ar');
    expect([...gw.bots.values()].map((b) => b.name)).toEqual(['لمياء', 'مراد', 'أسماء', 'حمزة', 'ندى']);
    // the parsed face goes as avatarStyle, and the protocol keeps it
    expect([...gw.bots.values()].map((b) => b.params['avatarStyle'])).toEqual([
      { character: 'woman-4', shape: null, colour: null, expression: 'own', eyeSize: 1 },
      { character: 'man-6', shape: null, colour: null, expression: 'own', eyeSize: 1 },
      { character: 'woman-1', shape: null, colour: 19, expression: 'own', eyeSize: 1 },
      { character: 'man-11', shape: null, colour: null, expression: 'own', eyeSize: 1 },
      { character: 'woman-2', shape: null, colour: null, expression: 'own', eyeSize: 1 },
    ]);
    expect([...gw.bots.values()].map((b) => b.skills.length)).toEqual([2, 2, 1, 2, 2]);
    const [group] = [...gw.groups.values()];
    expect(group).toMatchObject({ name: 'مكتب العمليات', leadId: hired.botIds['operations-office:1'] });
    expect(group).not.toHaveProperty('hopsMax'); // the room keeps its default, 3 per member
    expect(group!['botIds']).toEqual(Object.values(hired.botIds));
    expect(hired.groupId).toBe('grp-1');
  });

  it('works in English too, and leaves every room on the default hop limit (3 per member)', async () => {
    for (const team of catalogue.teams) {
      const gw = fakeGateway();
      await hireTeam(bridge(gw.call), catalogue, team.id, 'en');
      expect([...gw.groups.values()][0]!['hopsMax'], team.id).toBeUndefined();
      expect(gw.bots.size, team.id).toBe(team.body.team.agents.length);
    }
  });

  it('makes nothing when it fails halfway, and says what went wrong', async () => {
    const gw = fakeGateway((m, p) => m === 'skills.save' && p['name'] === 'monthly-budget');
    const err = await hireTeam(bridge(gw.call), catalogue, 'operations-office', 'ar').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HireFailed);
    expect(gw.bots.size).toBe(0);
    expect(gw.groups.size).toBe(0);
    const text = failureText(err);
    expect(text).toContain('monthly-budget');
    expect(text).toContain('Nothing was created.');
  });

  it('makes nothing when the room is refused', async () => {
    const gw = fakeGateway((m) => m === 'groups.create');
    await expect(hireTeam(bridge(gw.call), catalogue, 'operations-office', 'en')).rejects.toThrow(HireFailed);
    expect(gw.bots.size).toBe(0);
  });

  it('refuses a team the catalogue does not have, and a computer with no agent to run on', async () => {
    const gw = fakeGateway();
    await expect(hireTeam(bridge(gw.call), catalogue, 'no-such-team', 'en')).rejects.toThrow(/no team/);
    await expect(hireTeam(bridge(gw.call, { providers: [] }), catalogue, 'operations-office', 'en')).rejects.toBeInstanceOf(NoEngine);
    expect(gw.calls).toEqual([]);
  });
});

describe('hiring one agent from the new-agent page', () => {
  const cards = starterCards(catalogue, 'en');

  it('makes the starter\'s bot with its face, its skills and the approvals chosen', async () => {
    const gw = fakeGateway();
    const card = cards.find((c) => c.id === 'translator')!;
    let page = pickStarter(initialHire('en'), card, ['claude-code']);
    page = setFolder(setApproval(setProvider(page, 'claude-code'), 'full'), '/Users/sara/Clients');
    const hired = await hireAgent(bridge(gw.call), catalogue, page);
    const [bot] = [...gw.bots.values()];
    expect(bot!.name).toBe(card.name);
    expect(bot!.params['avatarStyle']).toMatchObject({ expression: card.face.expression });
    expect(bot!.params['modeId']).toBe('bypassPermissions');
    expect(bot!.params['providerId']).toBe('claude-code');
    expect(bot!.params['folder']).toBe('/Users/sara/Clients');
    expect(bot!.skills.length).toBe(card.skills.length);
    expect(hired.groupId).toBeUndefined();
    expect(gw.groups.size).toBe(0);
  });

  it('wants a name', async () => {
    const gw = fakeGateway();
    await expect(hireAgent(bridge(gw.call), catalogue, initialHire('en'))).rejects.toThrow(/name/);
    const named = setName(initialHire('en'), '  Sami  ');
    await hireAgent(bridge(gw.call), catalogue, named);
    expect([...gw.bots.values()][0]!.name).toBe('Sami');
  });
});

describe('the open pages', () => {
  it('open on a page with the bridge, switch, and close; and tell listeners', () => {
    const b = bridge(fakeGateway().call);
    let told = 0;
    const off = subscribeHire(() => { told += 1; });
    expect(getHireUi()).toEqual({ page: null, bridge: null });
    openHire(b);
    expect(getHireUi()).toEqual({ page: 'gallery', bridge: b });
    showHirePage('agent');
    expect(getHireUi().page).toBe('agent');
    closeHire();
    expect(getHireUi()).toEqual({ page: null, bridge: null });
    showHirePage('agent'); // nothing is open: nothing happens
    expect(getHireUi().page).toBeNull();
    off();
    openHire(b, 'agent');
    expect(told).toBe(3);
    expect(getHireUi().page).toBe('agent');
    closeHire();
  });
});
