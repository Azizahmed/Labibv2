import { Methods, type MethodName } from '@appubot/protocol';
import { beforeAll, describe, expect, it } from 'vitest';
import { HireFailed, type GatewayCall } from '@labib/catalogue';
import { installTranslations } from '../src/i18n';
import { bundledCatalogue } from '../src/catalogueData';
import { hireWizard, teamWizard } from '../src/hireActions';
import { closeHire, getHireUi, openHire, openTeamWizard, showHirePage, type HireBridge } from '../src/hireStore';
import {
  TEAM_MEMBERS_MAX, addExisting, blockedAt, canHireWizard, defaultTeamFolder, folderName, goNextStep, goPrevStep, goToStep, hirePlanOf,
  isFullPath, joinable, leadName, putBack, removeMember, removedAgents, restoreMember, setFolder, setLead, swapMember, wizardHops, type ExistingAgent,
} from '../src/teamWizard';

const catalogue = bundledCatalogue();
beforeAll(() => installTranslations());

const mine = (id: string, name: string, job = 'Helps'): ExistingAgent => ({ id, name, job, shape: 'circle', color: '#f60' });
const nour = mine('bot-nour', 'Nour', 'Writes the weekly report');
const sami = mine('bot-sami', 'Sami', 'Checks the numbers');

/** a gateway in memory that reads every call by the protocol's own schema and can be told to fail */
function fakeGateway(fail?: (method: string, params: Record<string, unknown>) => boolean) {
  const bots = new Map<string, { name: string; skills: string[] }>([[nour.id, { name: 'Nour', skills: [] }], [sami.id, { name: 'Sami', skills: [] }]]);
  const groups = new Map<string, Record<string, unknown>>();
  const calls: string[] = [];
  let n = 0;
  const call = (async (method: string, params: unknown) => {
    const parsed = Methods[method as MethodName].params.parse(params) as Record<string, unknown>;
    if (fail?.(method, parsed)) throw new Error(`${method} refused`);
    calls.push(`${method} ${String(parsed['name'] ?? parsed['id'] ?? '')}`.trim());
    switch (method) {
      case 'bots.create': { const id = `bot-${++n}`; bots.set(id, { name: parsed['name'] as string, skills: [] }); return { id }; }
      case 'skills.save': { bots.get(parsed['botId'] as string)!.skills.push(parsed['name'] as string); return { name: parsed['name'] }; }
      case 'groups.create': { const id = `grp-${groups.size + 1}`; groups.set(id, parsed); return { id }; }
      case 'groups.delete': { groups.delete(parsed['id'] as string); return { ok: true }; }
      case 'bots.delete': { bots.delete(parsed['id'] as string); return { ok: true }; }
      // the parts a ready agent brings: what it starts knowing, and its routines
      case 'bots.memory.get': return { memory: '# Memory\n', path: '/x/MEMORY.md' };
      case 'bots.memory.set': return { ok: true };
      case 'routines.create': return { id: `rtn-${n}` };
      default: throw new Error(`unexpected ${method}`);
    }
  }) as unknown as GatewayCall;
  return { call, bots, groups, calls };
}

const bridge = (call: GatewayCall, over: Partial<HireBridge> = {}): HireBridge => ({
  call, providers: [{ id: 'claude-code', name: 'Claude Code', installed: true, enabled: true }], defaultProviderId: 'claude-code',
  bots: [nour, sami], homeDir: '/home/sara', ...over,
});

const start = (lang: 'en' | 'ar' = 'en', over: Partial<HireBridge> = {}) => teamWizard(bridge(fakeGateway().call, over), catalogue, 'operations-office', lang);

describe('the wizard’s first step: the team', () => {
  it('starts on the team, with its agents, its lead, its room and message limit, and a folder of its own', () => {
    const w = start();
    expect(w.step).toBe('team');
    expect(w.members.map((m) => m.kind)).toEqual(['new', 'new', 'new', 'new', 'new']);
    expect(leadName(w)).toBe('Lamia');
    expect(w.leadAnswers).toBe(true);
    expect(wizardHops(w)).toBe(15); // five agents, 3 each
    expect(wizardHops(removeMember(w, w.members[0]!.key))).toBe(12); // it follows the members
    expect(w.room).toBeTruthy();
    expect(w.folder).toBe('/home/sara/Labib Teams/Operations office');
    expect(w.folder).toBe(w.defaultFolder);
  });

  it('is in Arabic for the Arabic interface, the folder named after the Arabic title', () => {
    const w = start('ar');
    expect(leadName(w)).toBe('لمياء');
    expect(w.folder).toBe('/home/sara/Labib Teams/مكتب العمليات');
  });
});

describe('the agents: remove, swap, add, lead', () => {
  it('removes one (the lead passes to the first left when the lead goes)', () => {
    let w = start();
    const lead = w.leadKey!;
    w = removeMember(w, lead);
    expect(w.members).toHaveLength(4);
    expect(w.leadKey).toBe(w.members[0]!.key);
    expect(leadName(w)).not.toBe('Lamia');
  });

  it('puts a removed one back in its place', () => {
    let w = start();
    const third = w.members[2]!.key;
    w = removeMember(removeMember(w, third), w.members[0]!.key);
    expect(removedAgents(w).map((b) => b.key)).toEqual([w.plan.bots[0]!.key, third]);
    w = putBack(w, third);
    expect(w.members[1]!.key).toBe(third);
    w = putBack(w, w.plan.bots[0]!.key);
    expect(w.members.map((m) => m.key)).toEqual(w.plan.bots.map((b) => b.key));
    expect(removedAgents(w)).toEqual([]);
  });

  it('swaps one for an agent the person has, in the same place, and puts it back', () => {
    let w = start();
    const second = w.members[1]!;
    w = swapMember(w, second.key, nour);
    expect(w.members[1]).toMatchObject({ kind: 'existing', agent: { id: 'bot-nour' } });
    expect(w.members).toHaveLength(5);
    // the person's agent can't be in twice
    expect(swapMember(w, w.members[2]!.key, nour)).toBe(w);
    expect(joinable(w, [nour, sami]).map((a) => a.id)).toEqual(['bot-sami']);
    w = restoreMember(w, w.members[1]!.key);
    expect(w.members[1]!.key).toBe(second.key);
  });

  it('makes the swapped-in agent the lead when it takes the lead’s place', () => {
    let w = start();
    w = swapMember(w, w.leadKey!, sami);
    expect(leadName(w)).toBe('Sami');
  });

  it('adds the person’s agents at the end, once each, up to the most a room takes', () => {
    let w = start();
    w = addExisting(addExisting(w, sami), sami);
    expect(w.members).toHaveLength(6);
    expect(w.members[5]).toMatchObject({ kind: 'existing', agent: { name: 'Sami' } });
    let big = w;
    for (let i = 0; i < 30; i++) big = addExisting(big, mine(`b${i}`, `B${i}`));
    expect(big.members).toHaveLength(TEAM_MEMBERS_MAX);
  });

  it('lets any member lead', () => {
    let w = addExisting(start(), nour);
    w = setLead(w, 'existing:bot-nour');
    expect(leadName(w)).toBe('Nour');
    expect(setLead(w, 'nobody')).toBe(w);
  });

  it('can’t go on with no agents left', () => {
    let w = goToStep(start(), 'agents');
    for (const m of [...w.members]) w = removeMember(w, m.key);
    expect(blockedAt(w, 'agents')).toBe('noMembers');
    expect(goNextStep(w).step).toBe('agents');
    expect(goToStep(w, 'review').step).toBe('agents');
    expect(canHireWizard(w)).toBe(false);
    expect(() => hirePlanOf(w)).toThrow();
  });
});

describe('the folder', () => {
  it('needs a full path', () => {
    let w = goToStep(start(), 'folder');
    expect(blockedAt(w, 'folder')).toBeUndefined();
    w = setFolder(w, '');
    expect(blockedAt(w, 'folder')).toBe('noFolder');
    w = setFolder(w, 'Teams/sales');
    expect(blockedAt(w, 'folder')).toBe('folderNotFull');
    expect(goNextStep(w).step).toBe('folder');
    expect(isFullPath('C:\\Users\\sara\\Team')).toBe(true);
    expect(isFullPath('/Users/sara')).toBe(true);
  });

  it('is empty when the computer’s home folder isn’t known, and the wizard waits for one', () => {
    const w = start('en', { homeDir: undefined });
    expect(w.folder).toBe('');
    expect(goToStep(w, 'review').step).toBe('folder');
  });

  it('is a folder of its own when a room already works in the default one, and names keep to what a disk takes', () => {
    expect(defaultTeamFolder('/home/sara', 'Sales floor', ['/home/sara/Labib Teams/Sales floor'])).toBe('/home/sara/Labib Teams/Sales floor 2');
    expect(defaultTeamFolder('C:\\Users\\sara', 'R&D: lab?')).toBe('C:\\Users\\sara\\Labib Teams\\R&D lab');
    expect(folderName('..')).toBe('Team');
  });

  it('steps back and forth', () => {
    let w = start();
    w = goNextStep(goNextStep(goNextStep(w)));
    expect(w.step).toBe('review');
    expect(goPrevStep(w).step).toBe('folder');
  });
});

describe('hiring from the wizard', () => {
  it('makes only the agents kept, takes in the person’s agents, and makes the room in the chosen folder', async () => {
    const gw = fakeGateway();
    let w = teamWizard(bridge(gw.call), catalogue, 'operations-office', 'en');
    const [, second, third] = w.members;
    w = removeMember(w, third!.key);
    w = swapMember(w, second!.key, nour);
    w = addExisting(w, sami);
    w = setFolder(w, '/work/ops');
    const hired = await hireWizard(bridge(gw.call), w);
    const made = gw.calls.filter((c) => c.startsWith('bots.create'));
    expect(made).toHaveLength(3);
    expect(gw.calls).not.toContain(`bots.create ${second!.kind === 'new' ? second!.bot.name : ''}`);
    const room = gw.groups.get(hired.groupId!)!;
    expect(room['folder']).toBe('/work/ops');
    expect(room['hopsMax']).toBeUndefined(); // the room keeps its default, 3 per member
    const ids = room['botIds'] as string[];
    expect(ids).toHaveLength(5);
    expect(ids[1]).toBe('bot-nour');
    expect(ids[4]).toBe('bot-sami');
    expect(room['leadId']).toBe(hired.botIds[w.leadKey!]);
    // their own agents get no new skills
    expect(gw.bots.get('bot-nour')!.skills).toEqual([]);
  });

  it('takes back what it made, and never the person’s own agents, when the room can’t be made', async () => {
    const gw = fakeGateway((m) => m === 'groups.create');
    const w = addExisting(start(), nour);
    await expect(hireWizard(bridge(gw.call), w)).rejects.toBeInstanceOf(HireFailed);
    expect([...gw.bots.keys()].sort()).toEqual(['bot-nour', 'bot-sami']);
    expect(gw.calls.filter((c) => c.startsWith('bots.delete'))).toHaveLength(5);
    expect(gw.calls).not.toContain('bots.delete bot-nour');
  });

  it('makes nothing until Hire: cancelling is going back to the gallery', () => {
    const gw = fakeGateway();
    openHire(bridge(gw.call));
    openTeamWizard('operations-office');
    expect(getHireUi()).toMatchObject({ page: 'team', teamId: 'operations-office' });
    showHirePage('gallery');
    expect(getHireUi().page).toBe('gallery');
    closeHire();
    expect(gw.calls).toEqual([]);
  });
});
