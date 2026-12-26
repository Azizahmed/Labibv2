/**
 * Contract section 4: configuring Labib is always a card the person accepts, never silent, even in Auto. Nothing changes
 * before "Allow"; "Don't allow", no answer and a stale card change nothing; a bypass mode is never suggestible and a key that
 * is not a plain preference is not a key at all.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EventPayload } from '@appubot/protocol';
import { OFFICE_TOOLS } from '../src';
import { startOffice, until, type Office } from './harness';

let o: Office;
let ada: ReturnType<Office['core']['services']['bots']['create']>;
const providerId = () => o.core.services.settings.get().defaultProviderId;

beforeAll(async () => {
  o = await startOffice();
  ada = o.core.services.bots.create({ name: 'Ada', job: 'Keeps the books', providerId: providerId(), computerUse: false, modeId: 'bypassPermissions' });
});
afterAll(async () => { await o.stop(); });

/** every card raised from now on */
function watchCards(): { cards: EventPayload<'question.asked'>[]; stop(): void } {
  const cards: EventPayload<'question.asked'>[] = [];
  const off = o.core.ctx.bus.on((e) => { if (e.event === 'question.asked') cards.push(e.payload as EventPayload<'question.asked'>); });
  return { cards, stop: off };
}

/** a tool call that waits for a card: its card, and the call's own answer once the person has decided */
async function propose(tool: string, args: Record<string, unknown>) {
  const card = o.nextCard();
  const done = o.core.services.office!.call(o.manager, tool, args);
  return { card: await card, done };
}

const person = (card: EventPayload<'question.asked'>, answer: 'Allow' | "Don't allow") => o.core.services.agentBridge.answer(card.questionId, answer);

describe('settings', () => {
  it('a suggestion is a card, and nothing changes until the person allows it', async () => {
    const { card, done } = await propose('setting_suggest', { key: 'theme', value: 'dark' });
    expect(card.question).toContain('suggests a change to a setting');
    expect(card.question).toContain('theme: dark (now system)');
    expect(card.options).toEqual(['Allow', "Don't allow"]);
    // it is asking: the setting has not moved
    expect(o.core.services.settings.get().theme).toBe('system');
    person(card, 'Allow');
    expect((await done).text).toBe('Done: theme is now dark.');
    expect(o.core.services.settings.get().theme).toBe('dark');
  });

  it('"Don\'t allow", and no answer, change nothing', async () => {
    const a = await propose('setting_suggest', { key: 'chat_view', value: 'everything' });
    person(a.card, "Don't allow");
    expect((await a.done).text).toContain('did not allow');
    const b = await propose('setting_suggest', { key: 'chat_view', value: 'everything' });
    o.core.services.agentBridge.cancelQuestions(o.manager.threadId);
    expect((await b.done).text).toContain('did not answer');
    expect(o.core.services.settings.get().chatView).toBe('answers');
  });

  it('a value that is not one is refused before any card', async () => {
    const w = watchCards();
    for (const args of [{ key: 'theme', value: 'purple' }, { key: 'default_engine', value: 'no-such-engine' }, { key: 'notifications_mobile', value: 'maybe' }]) {
      const r = await o.core.services.office!.call(o.manager, 'setting_suggest', args);
      expect(r.isError).toBe(true);
    }
    w.stop();
    expect(w.cards).toEqual([]);
  });

  it('keys, safety, addresses, power and the phone link are not preferences it may suggest, and raise no card', async () => {
    const w = watchCards();
    const before = JSON.stringify(o.core.services.settings.get());
    for (const key of ['defaultModeId', 'default_mode', 'gateway', 'approvals', 'power', 'power.lidClosed', 'connect', 'cloudOnly', 'globalInstructions', 'launchAtLogin', 'voice_key', 'api_key', 'engine_enabled.codex', 'storage', 'theme.__proto__']) {
      const r = await o.core.services.office!.call(o.manager, 'setting_suggest', { key, value: 'x' });
      expect(r.isError, key).toBe(true);
    }
    w.stop();
    expect(w.cards).toEqual([]);
    expect(JSON.stringify(o.core.services.settings.get())).toBe(before);
  });

  it('lists only the preferences it may suggest', async () => {
    const t = (await o.core.services.office!.call(o.manager, 'setting_list', {})).text;
    const keys = [...t.matchAll(/"key": "([a-z_]+)"/g)].map((m) => m[1]);
    expect(keys).toEqual(['default_engine', 'default_model', 'default_effort', 'theme', 'chat_view', 'notifications_desktop', 'notifications_mobile', 'voice_language']);
    for (const k of keys) expect(k.split('_').filter((w) => ['approval', 'permission', 'mode', 'key', 'token', 'secret', 'vault', 'gateway', 'power', 'connect', 'address', 'phone'].includes(w))).toEqual([]);
  });
});

describe('safety is always a card, even in Auto', () => {
  it('an approval mode: a card even when every mode of the app is on Auto; accepted, it applies the person’s step', async () => {
    o.core.services.settings.update({ approvals: { policy: 'auto' } as never });
    // the manager's own mode is Auto
    expect(o.core.services.bots.require(o.managerId).modeId).toBe('auto');
    expect(o.core.services.bots.require(ada.id).modeId).toBe('bypassPermissions');
    const { card, done } = await propose('safety_mode', { bot: 'Ada', mode: 'auto' });
    expect(card.question).toContain("Ada's approval mode: Auto (now Full access)");
    expect(o.core.services.bots.require(ada.id).modeId).toBe('bypassPermissions');
    person(card, 'Allow');
    expect((await done).text).toContain('Ada is on Auto');
    expect(o.core.services.bots.require(ada.id).modeId).toBe('auto');
  });

  it('a refusal changes nothing', async () => {
    o.core.services.bots.update(ada.id, { modeId: 'bypassPermissions' });
    const { card, done } = await propose('safety_mode', { bot: 'Ada', mode: 'auto' });
    person(card, "Don't allow");
    expect((await done).text).toContain('did not allow');
    expect(o.core.services.bots.require(ada.id).modeId).toBe('bypassPermissions');
  });

  it('the mode new bots start with is a card too', async () => {
    expect(o.core.services.settings.get().defaultModeId).toBe('auto');
    o.core.services.settings.update({ defaultModeId: 'bypassPermissions' });
    const { card, done } = await propose('safety_mode', { bot: 'default', mode: 'auto' });
    expect(card.question).toContain('New agents start on: Auto');
    person(card, 'Allow');
    await done;
    expect(o.core.services.settings.get().defaultModeId).toBe('auto');
  });

  it('a stale card (the bot is gone) changes nothing', async () => {
    const tmp = o.core.services.bots.create({ name: 'Tmp', providerId: providerId(), computerUse: false, modeId: 'bypassPermissions' });
    const { card, done } = await propose('safety_mode', { bot: 'Tmp', mode: 'auto' });
    await o.core.services.bots.delete(tmp.id, true);
    person(card, 'Allow');
    expect((await done).text).toContain('is gone');
  });

  it('a bot on Ask first or Accept edits is never moved to Auto: only Full access is made safer, with no card', async () => {
    const w = watchCards();
    for (const modeId of ['default', 'acceptEdits']) {
      o.core.services.bots.update(ada.id, { modeId });
      const r = await o.core.services.office!.call(o.manager, 'safety_mode', { bot: 'Ada', mode: 'auto' });
      expect(r.isError).toBeFalsy();
      expect(r.text).toContain('nothing to make safer');
      expect(o.core.services.bots.require(ada.id).modeId).toBe(modeId);
    }
    w.stop();
    expect(w.cards).toEqual([]);
    o.core.services.bots.update(ada.id, { modeId: 'bypassPermissions' });
  });

  it('Full access, bypass, yolo and anything but auto are refused before any card', async () => {
    const w = watchCards();
    o.core.services.bots.update(ada.id, { modeId: 'auto' });
    for (const mode of ['bypassPermissions', 'Full access', 'full-access', 'bypass', 'yolo', 'agent-full-access', 'dangerously-skip-permissions', 'allow all', 'never ask', 'ask', 'edits', '']) {
      const r = await o.core.services.office!.call(o.manager, 'safety_mode', { bot: 'Ada', mode });
      expect(r.isError, mode).toBe(true);
    }
    for (const bot of ['Ada', 'default']) {
      expect((await o.core.services.office!.call(o.manager, 'safety_mode', { bot, mode: 'bypassPermissions' })).isError).toBe(true);
    }
    w.stop();
    expect(w.cards).toEqual([]);
    expect(o.core.services.bots.require(ada.id).modeId).toBe('auto');
    expect(o.core.services.settings.get().defaultModeId).toBe('auto');
  });

  it('opening a page where keys, the vault or backups live is a card; only the person types there', async () => {
    const { card, done } = await propose('safety_open', { area: 'vault' });
    expect(card.question).toContain('asks you to open a settings page');
    expect(card.question).toContain('the Office manager never sees it');
    person(card, 'Allow');
    const t = (await done).text;
    expect(t).toContain('Vault');
    expect(t).toContain('theirs');
    expect((await o.core.services.office!.call(o.manager, 'safety_open', { area: 'keys' })).isError).toBe(true);
  });

  it('every safety tool of the table is marked a card, and every card tool raises one', () => {
    for (const n of ['safety_mode', 'safety_open', 'setting_suggest', 'hire_team', 'office_create_bot', 'office_update_bot', 'office_create_routine'] as const) expect(OFFICE_TOOLS[n].card, n).toBe(true);
    for (const n of ['office_overview', 'office_conversations', 'office_read', 'safety_list', 'setting_list', 'office_present'] as const) expect(OFFICE_TOOLS[n].card, n).toBe(false);
  });

  it('lists every bot’s mode without a card', async () => {
    const w = watchCards();
    const t = (await o.core.services.office!.call(o.manager, 'safety_list', {})).text;
    w.stop();
    expect(w.cards).toEqual([]);
    expect(t).toContain('"approval_mode"');
    expect(t).toContain('new_bots_start_with');
  });
});

describe('bots, routines and teams are cards', () => {
  it('update_bot shows what it was and what it becomes, and changes it only when allowed', async () => {
    const { card, done } = await propose('office_update_bot', { bot: 'Ada', job: 'Keeps the books and chases invoices', pinned: true });
    expect(card.question).toContain('wants to change Ada');
    expect(card.question).toContain('Job: Keeps the books and chases invoices (was Keeps the books)');
    expect(o.core.services.bots.require(ada.id).job).toBe('Keeps the books');
    person(card, 'Allow');
    await done;
    expect(o.core.services.bots.require(ada.id)).toMatchObject({ job: 'Keeps the books and chases invoices', pinned: true });
  });

  it('update_bot with nothing new asks nothing; it cannot move a bot’s engine, mode or power', async () => {
    const w = watchCards();
    expect((await o.core.services.office!.call(o.manager, 'office_update_bot', { bot: 'Ada', job: 'Keeps the books and chases invoices' })).text).toContain('Nothing to change');
    const before = o.core.services.bots.require(ada.id);
    await o.core.services.office!.call(o.manager, 'office_update_bot', { bot: 'Ada', mode_id: 'bypassPermissions', modeId: 'bypassPermissions', computer_use: true, chief: true, provider_id: 'codex' });
    w.stop();
    expect(w.cards).toEqual([]);
    expect(o.core.services.bots.require(ada.id)).toEqual(before);
  });

  it('create_bot raises AppuBot’s own bot card, and makes the bot once allowed', async () => {
    const { card, done } = await propose('office_create_bot', { name: 'Zed', job: 'Books travel' });
    expect(card.form?.kind).toBe('bot');
    expect(o.core.services.bots.list().some((b) => b.name === 'Zed')).toBe(false);
    person(card, 'Allow');
    expect((await done).text).toContain('Made Zed');
    expect(o.core.services.bots.list().some((b) => b.name === 'Zed')).toBe(true);
  });

  it('create_routine raises the routine card for any bot, and makes it once allowed', async () => {
    const { card, done } = await propose('office_create_routine', { bot: 'Ada', name: 'Morning books', prompt: 'Check the invoices', schedule: '0 9 * * 1-5' });
    expect(card.form?.kind).toBe('routine');
    expect(o.core.services.routines.list().some((r) => r.name === 'Morning books')).toBe(false);
    person(card, 'Allow');
    expect((await done).text).toContain('Made the routine');
    expect(o.core.services.routines.list().find((r) => r.name === 'Morning books')?.botId).toBe(ada.id);
  });

  it('hire_team: the card names who joins; declined makes nothing; allowed makes the bots and the room, all or nothing', async () => {
    const teams = (await o.core.services.office!.call(o.manager, 'catalogue_teams', {})).text;
    expect(teams).toContain('operations-office');
    const botsBefore = o.core.services.bots.list().length;
    const groupsBefore = o.core.services.groups.list().length;
    const no = await propose('hire_team', { team: 'operations-office', lang: 'en' });
    expect(no.card.question).toContain('wants to add a team');
    person(no.card, "Don't allow");
    expect((await no.done).text).toContain('did not allow');
    expect(o.core.services.bots.list()).toHaveLength(botsBefore);
    const yes = await propose('hire_team', { team: 'operations-office', lang: 'en' });
    person(yes.card, 'Allow');
    const text = (await yes.done).text;
    expect(text).toContain('Hired');
    // the lead's routine and what she starts knowing came with her
    const lamia = o.core.services.bots.list().find((b) => b.name === 'Lamia')!;
    expect(o.core.services.routines.list().find((r) => r.name === 'Morning roll-up')?.botId).toBe(lamia.id);
    expect(o.core.services.bots.list().length).toBeGreaterThan(botsBefore + 1);
    expect(o.core.services.groups.list()).toHaveLength(groupsBefore + 1);
    // none of the new bots is the Office manager
    expect(o.core.services.bots.list().filter((b) => b.name === 'Labib')).toHaveLength(1);
    expect((await o.core.services.office!.call(o.manager, 'hire_team', { team: 'no-such-team' })).isError).toBe(true);
  });

  it('a card tool never answers for the person: asked twice there are two cards', async () => {
    const w = watchCards();
    const a = o.core.services.office!.call(o.manager, 'setting_suggest', { key: 'theme', value: 'light' });
    const b = o.core.services.office!.call(o.manager, 'setting_suggest', { key: 'theme', value: 'system' });
    await until(() => w.cards.length === 2);
    w.stop();
    for (const c of w.cards) person(c, "Don't allow");
    await Promise.all([a, b]);
    expect(o.core.services.settings.get().theme).toBe('dark');
  });
});
