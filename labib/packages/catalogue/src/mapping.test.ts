import { Methods, groupHopsDefault, slugify, type MethodName, type MethodParams } from '@appubot/protocol';
import { describe, expect, it } from 'vitest';
import {
  botCreateParams, groupCreateParams, interimLook, MAPPING_NOTES, modeFor, planStarter, planTeam, providerFor, skillDraft, skillSaveParams,
  type BotDraft,
} from './mapping';
import { faceToStyle } from './face';
import { loadCatalogueFromDir } from './node';
import { HireFailed, runHire, type GatewayCall } from './run';
import { LANGS, type Lang } from './types';

const catalogue = loadCatalogueFromDir();
const team = (id: string) => catalogue.teams.find((t) => t.id === id)!;
const starter = (id: string) => catalogue.starters.find((s) => s.id === id)!;

/** the gateway's own check of a call's params (what `Methods` says the wire carries) */
const validates = <M extends MethodName>(method: M, params: MethodParams<M>): void => {
  Methods[method].params.parse(params);
};

describe('every team and starter maps to params the gateway accepts', () => {
  for (const lang of LANGS) {
    it(`teams in ${lang}`, () => {
      for (const entry of catalogue.teams) {
        const plan = planTeam(catalogue, entry, lang);
        expect(plan.bots, entry.id).toHaveLength(entry.body.team.agents.length);
        const ids: Record<string, string> = {};
        plan.bots.forEach((b, i) => {
          validates('bots.create', botCreateParams(b, 'claude-code'));
          ids[b.key] = `bot-${i}`;
          for (const skill of b.skills) {
            validates('skills.save', skillSaveParams('bot-0', skill));
            // AppuBot takes a skill folder named a-z, 0-9 and -
            expect(slugify(skill.id), `${entry.id}: ${skill.id}`).toBe(skill.id);
            expect(skill.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
          }
        });
        if (plan.group) {
          validates('groups.create', groupCreateParams(plan.group, ids));
          expect(plan.group.hops).toBe(groupHopsDefault(entry.body.team.agents.length));
        } else {
          expect(entry.body.team.room, entry.id).toBeUndefined();
        }
        expect(plan.group !== undefined, entry.id).toBe(entry.body.team.agents.length >= 2);
      }
    });

    it(`starters in ${lang}`, () => {
      for (const entry of catalogue.starters) {
        const draft = planStarter(catalogue, entry, lang);
        validates('bots.create', botCreateParams(draft, 'claude-code'));
        for (const skill of draft.skills) validates('skills.save', skillSaveParams('bot-0', skill));
        expect(draft.name).toBe(entry.body.starter.faces[lang]!.name);
        expect(draft.role).toBe(entry.body.starter.faces[lang]!.role);
        expect(draft.firstWords).not.toBe('');
        expect(draft.question?.choices.length).toBeGreaterThanOrEqual(2);
        expect(draft.create.instructions).toContain(entry.body.starter.faces[lang]!.work);
        expect(draft.create.instructions).toContain(`# ${draft.name}`);
      }
    });
  }

  it('writes the soul in the language asked for', () => {
    const arabic = /[؀-ۿ]/;
    for (const entry of catalogue.teams) {
      for (const lang of LANGS) {
        for (const b of planTeam(catalogue, entry, lang).bots) {
          expect(arabic.test(b.create.instructions!), `${entry.id} ${lang}`).toBe(lang === 'ar');
        }
      }
    }
  });
});

describe('the operations office, in Arabic', () => {
  const plan = planTeam(catalogue, team('operations-office'), 'ar');

  it('is five bots led by Lamia in a room of hops 4', () => {
    expect(plan.title).toBe('مكتب العمليات');
    expect(plan.bots.map((b) => [b.key, b.name, b.role])).toEqual([
      ['operations-office:1', 'لمياء', 'قائدة العمليات'],
      ['operations-office:2', 'مراد', 'منظّم المواعيد'],
      ['operations-office:3', 'أسماء', 'كاتبة المحاضر'],
      ['operations-office:4', 'حمزة', 'حارس الميزانية'],
      ['operations-office:5', 'ندى', 'مرتّبة البيانات'],
    ]);
    expect(plan.group).toEqual({
      name: 'مكتب العمليات',
      memberKeys: plan.bots.map((b) => b.key),
      leadKey: 'operations-office:1',
      answers: 'lead',
      leadApplied: true,
      hops: 15, // five members, 3 each
    });
  });

  it('keeps each bot’s face, skills, engine and approvals', () => {
    expect(plan.bots.map((b) => ({ face: b.face, skills: b.skills.map((s) => s.id), engine: b.engine, asks: b.asks, providerId: b.providerId, modeId: b.create.modeId }))).toEqual([
      { face: { character: 'woman-4', expression: 'own', eyes: 1 }, skills: ['decision-memo', 'day-ahead'], engine: 'any', asks: ['write'], providerId: undefined, modeId: 'auto' },
      { face: { character: 'man-6', expression: 'own', eyes: 1 }, skills: ['day-ahead', 'travel-itinerary'], engine: 'any', asks: ['write'], providerId: undefined, modeId: 'auto' },
      { face: { character: 'woman-1', colour: 19, expression: 'own', eyes: 1 }, skills: ['minutes-from-notes'], engine: 'any', asks: ['write'], providerId: undefined, modeId: 'auto' },
      { face: { character: 'man-11', expression: 'own', eyes: 1 }, skills: ['monthly-budget', 'sheet-check'], engine: 'any', asks: ['write'], providerId: undefined, modeId: 'auto' },
      { face: { character: 'woman-2', expression: 'own', eyes: 1 }, skills: ['tidy-data', 'sql-query'], engine: 'any', asks: ['write', 'edit'], providerId: undefined, modeId: 'auto' },
    ]);
  });

  it('gives the lead the gateway calls: bots.create, skills.save, groups.create', () => {
    const lamia = plan.bots[0]!;
    expect(botCreateParams(lamia, 'claude-code')).toEqual({
      name: 'لمياء',
      job: 'قائدة العمليات',
      role: 'قائدة العمليات',
      instructions: lamia.create.instructions,
      color: '#5a8f7b',
      shape: 'squircle',
      avatarStyle: { character: 'woman-4', shape: null, colour: null, expression: 'own', eyeSize: 1 },
      modeId: 'auto',
      // hired from the catalogue: the health check knows it by its template, with the apps it needs
      template: { id: 'operations-office:1', apps: ['googlecalendar', 'gmail'] },
      providerId: 'claude-code',
    });
    expect(lamia.create.instructions!.startsWith('# لمياء\n\n## من أنت\n\nأنت لمياء، قائدة العمليات. تعمل لدى الشخص الذي أنشأك في لبيب.')).toBe(true);
    expect(lamia.create.instructions).toContain('## كيف تعمل');
    expect(lamia.create.instructions).toContain('أنتِ تديرين مكتب عمليات يضمّ منظّم مواعيد');
    const ids = Object.fromEntries(plan.bots.map((b, i) => [b.key, `bot-${i + 1}`]));
    expect(groupCreateParams(plan.group!, ids)).toEqual({
      name: 'مكتب العمليات',
      botIds: ['bot-1', 'bot-2', 'bot-3', 'bot-4', 'bot-5'],
      leadId: 'bot-1',
    });
    const memo = lamia.skills[0]!;
    expect(skillSaveParams('bot-1', memo)).toEqual({ botId: 'bot-1', name: 'decision-memo', description: memo.description, body: memo.body });
    expect(memo.description).toMatch(/[؀-ۿ]/);
  });
});

describe('the pieces of the mapping', () => {
  it('leaves the provider to AppuBot for `any`, and uses a named engine only when it is installed', () => {
    expect(providerFor('any', ['claude-code', 'codex'])).toBeUndefined();
    expect(providerFor('claude-code', undefined)).toBeUndefined();
    expect(providerFor('claude-code', ['codex'])).toBeUndefined();
    expect(providerFor('claude-code', ['claude-code'])).toBe('claude-code');
    expect(providerFor('codex', ['claude-code', 'codex'])).toBe('codex');
    expect(providerFor('openai-compatible', ['openai-compatible'])).toBeUndefined();
    const reviewer = planStarter(catalogue, starter('code-reviewer'), 'en', { availableProviders: ['claude-code'] });
    expect(reviewer.providerId).toBe('claude-code');
    expect(botCreateParams(reviewer, 'codex').providerId).toBe('claude-code');
    expect(planStarter(catalogue, starter('code-reviewer'), 'en').providerId).toBeUndefined();
    const lamia = planTeam(catalogue, team('operations-office'), 'en').bots[0]!;
    expect('providerId' in lamia.create).toBe(false);
    expect(botCreateParams(lamia, 'opencode').providerId).toBe('opencode');
  });

  it('maps any ask to Auto, and no ask to the default', () => {
    expect(modeFor(['write'])).toBe('auto');
    expect(modeFor(['network', 'delete'])).toBe('auto');
    expect(modeFor([])).toBeUndefined();
    for (const e of [...catalogue.teams, ...catalogue.starters]) {
      for (const lang of LANGS) {
        const bots: BotDraft[] = e.body.kind === 'team' ? planTeam(catalogue, e as never, lang).bots : [planStarter(catalogue, e as never, lang)];
        for (const b of bots) expect(b.create.modeId, e.id).toBe(b.asks.length > 0 ? 'auto' : undefined);
      }
    }
  });

  it('gives a look from the face where one fits AppuBot’s shapes, and the colour always', () => {
    expect(interimLook({ shape: 'cloud', colour: 7, expression: 'happy', eyes: 1 })).toEqual({ shape: 'cloud', color: '#3b7be8' });
    expect(interimLook({ shape: 'droplet', colour: 1, expression: 'own', eyes: 1 })).toEqual({ shape: 'drop', color: '#9a6440' });
    expect(interimLook({ shape: 'hexagon', expression: 'own', eyes: 1 })).toEqual({ shape: 'hex', color: '#4a4a55' });
    expect(interimLook({ shape: 'pentagon', colour: 3, expression: 'own', eyes: 1 })).toEqual({ color: '#f2682a' });
    expect(interimLook({ character: 'nexo', expression: 'own', eyes: 1 })).toEqual({ shape: 'squircle', color: '#f25a24' });
  });

  it('sets lead only when the room answers through its lead', () => {
    const answers = new Map(catalogue.teams.map((t) => [t.id, t.body.team.room!.answers]));
    expect([...answers.values()].filter((a) => a === 'everyone')).toHaveLength(1);
    expect([...answers.values()].filter((a) => a === 'auto')).toHaveLength(1);
    for (const t of catalogue.teams) {
      const g = planTeam(catalogue, t, 'en').group!;
      const ids = Object.fromEntries(g.memberKeys.map((k, i) => [k, `b${i}`]));
      const p = groupCreateParams(g, ids);
      expect('leadId' in p, t.id).toBe(answers.get(t.id) !== 'everyone');
      expect(g.leadKey, t.id).toBe(`${t.id}:${t.body.team.room!.lead + 1}`);
    }
  });

  it('adds a skill’s supporting files to its body, and keeps them apart too', () => {
    const en = skillDraft(catalogue, 'sheet-check', 'en');
    expect(Object.keys(en.files)).toEqual(['checklists/sheet-audit.md']);
    expect(en.body).toContain('## Reference file: checklists/sheet-audit.md');
    expect(en.body).toContain(en.files['checklists/sheet-audit.md']!);
    const ar = skillDraft(catalogue, 'sheet-check', 'ar');
    expect(ar.body).toContain('## ملف مرجعي: قوائم/تدقيق-الجدول.md');
    expect(ar.id).toBe('sheet-check');
    expect(skillDraft(catalogue, 'day-ahead', 'en').body).not.toContain('Reference file');
    expect(() => skillDraft(catalogue, 'operations-office', 'en')).toThrow(/no skill/);
  });

  it('refuses a language the entry does not have words in', () => {
    expect(() => planTeam(catalogue, team('household'), 'fr' as Lang)).toThrow(/no fr words/);
    expect(() => groupCreateParams(planTeam(catalogue, team('household'), 'en').group!, {})).toThrow(/no bot was made/);
  });

  it('says what it does not carry over', () => {
    expect(Object.keys(MAPPING_NOTES).sort()).toEqual(['answers', 'apps', 'asks', 'engine', 'face', 'hops', 'knowledge', 'routines', 'skills', 'starter']);
    // groups.create takes a hop limit of its own (Labib's `hopsMax`), but a hired team leaves it out and keeps the
    // default, 3 per member; and the folder the room works in (`folder`), which the hire-a-team wizard chooses
    // (`noSection` is for a restore or a transfer: a hired team's members do get their sidebar section)
    const shape = Methods['groups.create'].params.shape as Record<string, unknown>;
    expect(Object.keys(shape).sort()).toEqual(['botIds', 'folder', 'hopsMax', 'leadId', 'name', 'noSection']);
    for (const entry of catalogue.teams) {
      const p = planTeam(catalogue, entry, entry.languages[0]!);
      if (!p.group) continue;
      const ids = Object.fromEntries(p.bots.map((b, i) => [b.key, `bot-${i}`]));
      expect(groupCreateParams(p.group, ids).hopsMax).toBeUndefined();
    }
  });
});

/** a gateway in memory: checks every call's params against `Methods`, keeps what exists, can be told to fail a call */
function fakeGateway(failOn?: (method: string, params: unknown, n: number) => boolean) {
  const bots = new Map<string, { name: string; skills: string[] }>();
  const groups = new Map<string, unknown>();
  const calls: string[] = [];
  let n = 0;
  const call = (async (method: string, params: unknown) => {
    n += 1;
    if (failOn?.(method, params, n)) throw new Error(`${method} refused`);
    calls.push(method);
    const m = method as MethodName;
    const parsed = Methods[m].params.parse(params) as Record<string, unknown>;
    switch (method) {
      case 'bots.create': { const id = `bot-${bots.size + 1}-${n}`; bots.set(id, { name: parsed['name'] as string, skills: [] }); return { id }; }
      case 'skills.save': { bots.get(parsed['botId'] as string)!.skills.push(parsed['name'] as string); return { name: parsed['name'] }; }
      case 'groups.create': { const id = `grp-${n}`; groups.set(id, parsed); return { id }; }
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

describe('hiring through the gateway, all or nothing', () => {
  const plan = planTeam(catalogue, team('operations-office'), 'ar');

  it('makes five bots, their skills and the group', async () => {
    const gw = fakeGateway();
    const hired = await runHire(plan, gw.call, 'claude-code');
    expect(Object.keys(hired.botIds)).toEqual(plan.bots.map((b) => b.key));
    expect(hired.groupId).toBeDefined();
    expect([...gw.bots.values()].map((b) => b.name)).toEqual(['لمياء', 'مراد', 'أسماء', 'حمزة', 'ندى']);
    expect([...gw.bots.values()].map((b) => b.skills)).toEqual([
      ['decision-memo', 'day-ahead'], ['day-ahead', 'travel-itinerary'], ['minutes-from-notes'], ['monthly-budget', 'sheet-check'], ['tidy-data', 'sql-query'],
    ]);
    const group = [...gw.groups.values()][0] as { name: string; botIds: string[]; leadId: string };
    expect(group.botIds).toEqual(Object.values(hired.botIds));
    expect(group.leadId).toBe(hired.botIds['operations-office:1']);
    expect((group as unknown as { hopsMax?: number }).hopsMax).toBeUndefined(); // the room keeps its default, 3 per member
  });

  it('sends every bot its face as avatarStyle, and the protocol reads it back', async () => {
    const seen: unknown[] = [];
    const gw = fakeGateway((m, p) => { if (m === 'bots.create') seen.push((p as { avatarStyle?: unknown }).avatarStyle); return false; });
    await runHire(plan, gw.call, 'claude-code');
    expect(seen).toEqual(plan.bots.map((b) => faceToStyle(b.face)));
    const parsed = Methods['bots.create'].params.parse({ name: 'x', providerId: 'claude-code', avatarStyle: seen[1] }) as { avatarStyle?: unknown };
    expect(parsed.avatarStyle).toEqual(seen[1]);
  });

  it('takes everything back when the group is refused', async () => {
    const gw = fakeGateway((m) => m === 'groups.create');
    await expect(runHire(plan, gw.call, 'claude-code')).rejects.toThrow(HireFailed);
    expect(gw.bots.size).toBe(0);
    expect(gw.groups.size).toBe(0);
  });

  it('takes everything back when a skill is refused halfway, and says which step failed', async () => {
    const gw = fakeGateway((m, p) => m === 'skills.save' && (p as { name: string }).name === 'monthly-budget');
    const err = await runHire(plan, gw.call, 'claude-code').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HireFailed);
    expect((err as HireFailed).step).toBe('skills.save monthly-budget for حمزة');
    expect((err as HireFailed).leftover).toEqual([]);
    expect(gw.bots.size).toBe(0);
    expect(gw.calls.filter((c) => c === 'bots.delete')).toHaveLength(4);
  });

  it('reports what it could not take back', async () => {
    const gw = fakeGateway((m, _p, n) => m === 'groups.create' || (m === 'bots.delete' && n % 2 === 0));
    const err = (await runHire(plan, gw.call, 'claude-code').catch((e: unknown) => e)) as HireFailed;
    expect(err).toBeInstanceOf(HireFailed);
    expect(err.leftover.length).toBeGreaterThan(0);
    expect(gw.bots.size).toBe(err.leftover.length);
  });

  it('hires one starter as one bot with no group', async () => {
    const gw = fakeGateway();
    const draft = planStarter(catalogue, starter('translator'), 'ar');
    const hired = await runHire({ bots: [draft], group: undefined }, gw.call, 'codex');
    expect(hired.groupId).toBeUndefined();
    expect(gw.bots.size).toBe(1);
    expect(gw.calls[0]).toBe('bots.create');
  });

  it('sends the room’s folder when the plan has one, and nothing when it has none', () => {
    const p = planTeam(catalogue, team('household'), 'en');
    const ids = Object.fromEntries(p.bots.map((b, i) => [b.key, `bot-${i}`]));
    expect('folder' in groupCreateParams(p.group!, ids)).toBe(false);
    expect(groupCreateParams({ ...p.group!, folder: '/work/home' }, ids).folder).toBe('/work/home');
  });
});
