/**
 * What the services keep for themselves on two machines (docs/SYNC-PLAN.md; dataSources.ts), end to end (twoCopies.ts):
 * tasks, notes, group rooms, workflows and their runs, characters, the dashboard, learning and reference files are the
 * same on both, nothing written on both sides is lost, and a workflow's run is carried by one copy at a time.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { newId, type WorkflowEdge, type WorkflowNode } from '@appubot/protocol';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CoreDeps } from '../../desktop/src/main/core/context';
import type { Core } from '../../desktop/src/main/core/app';
import { RpcError } from '../../desktop/src/main/core/util';
import { createTasksHost } from '../../../labib/packages/tasks/src/host';
import { createNotesHost } from '../../../labib/packages/notes/src/host';
import { createLearningHost } from '../../../labib/packages/learning/src/host';
import { createKnowledgeHost } from '../../../labib/packages/knowledge/src/host';
import { digestOf } from '../../desktop/src/main/core/sync/digest';
import { settled, twoCopies, type TwoCopies } from './twoCopies';

let two: TwoCopies;
afterEach(() => two?.stop());

const fail = (code: string, message: string) => new RpcError(code, message);
const me = { role: 'owner' } as const;
/** the calendar, one for both: what each copy did in it */
let calendar: string[] = [];
const hosts = (copy: 'mac' | 'cloud'): Partial<CoreDeps> => ({
  tasks: (ctx) => createTasksHost(ctx as never, {
    fail, now: () => Date.now(), calendars: async () => [{ slug: 'cal', name: 'Calendar' }],
    calendar: (app) => ({
      app, name: 'Calendar',
      create: async (e) => { calendar.push(`${copy} + ${e.title}`); return { eventId: `ev_${e.title}` }; },
      update: async (id, e) => { calendar.push(`${copy} ~ ${id} ${e.title}`); },
      remove: async (id) => { calendar.push(`${copy} - ${id}`); },
    }),
  }) as never,
  notes: (ctx) => createNotesHost(ctx as never, { fail }) as never,
  learning: (ctx) => createLearningHost(ctx as never, { fail, now: () => clock ?? Date.now() }) as never,
  knowledge: (ctx) => createKnowledgeHost(ctx as never, { fail, extractor: copy === 'mac' ? 'desktop' : 'cloud' }) as never,
});
/** the moment learning takes for now, while a test holds it */
let clock: number | null = null;
const start = async (met = true) => { calendar = []; two = await twoCopies(undefined, { met, both: hosts }); return { mac: two.mac.core.services, cloud: two.cloud.core.services }; };
const round = async () => { const r = await two.mac.core.services.cloudSync!.round('test'); await new Promise((x) => setTimeout(x, 30)); return r; };
const until = async (ok: () => boolean, what = '') => { const t0 = Date.now(); while (!ok()) { if (Date.now() - t0 > 10_000) throw new Error(`timed out ${what}`); await new Promise((r) => setTimeout(r, 20)); } };
/** the leases as each copy learns them: the computer's */
const lease = async () => { await two.cloud.core.services.runner!.tick(); await two.mac.core.services.runner!.tick(); await two.cloud.core.services.runner!.tick(); };
const heard = (c: Core) => { const l: string[] = []; c.ctx.bus.on((e) => l.push(e.event)); return l; };

const at = { x: 0, y: 0, retries: 0, onFail: 'stop' as const };
const step = (kind: string, more: object): WorkflowNode => ({ ...at, id: newId('wfn'), kind, ...more }) as WorkflowNode;
const chain = (...nodes: WorkflowNode[]) => ({ nodes, edges: nodes.slice(1).map((n, i): WorkflowEdge => ({ id: newId('wfe'), from: nodes[i]!.id, to: n.id })) });
const agent = (botId: string, task: string) => step('agent', { botId, task });
const byHand = () => step('trigger', { trigger: { type: 'manual' } });

describe('what the services keep', () => {
  it('is on both copies, changed and removed on either', async () => {
    const { mac, cloud } = await start();
    const bot = mac.bots.list()[0]!;
    const task = mac.tasks!.add({ title: 'Call Sam' } as never, me);
    const note = mac.notes!.add({ title: 'Plan', body: 'first words', tags: ['work'] }, me);
    const face = mac.characters.save({ name: 'Fox', body: 'M10 50A40 40 0 1 1 90 50A40 40 0 1 1 10 50Z', source: 'imported' });
    mac.dashboard.agentSet({ botId: bot.id, threadId: 'thr_1' } as never, { id: 'stars', title: 'Stars', kind: 'number', data: { value: 7 } } as never);
    mac.learning!.update({ botId: bot.id, learn: false });
    const group = mac.groups.create({ name: 'Room', botIds: [bot.id] });
    mac.groups.send({ id: group.id, attachments: [], text: 'nobody asked' });
    const w = mac.workflows.create({ name: 'Brief', ...chain(byHand(), agent(bot.id, 'News')) });
    mac.workflows.folderAction({ type: 'create', id: 'wff_1', name: 'Daily', workflowIds: [w.id] });
    const events = heard(two.cloud.core);
    await round();

    expect(cloud.tasks!.list({ dismissed: false }, me).items).toMatchObject([{ id: task.id, title: 'Call Sam' }]);
    expect(cloud.notes!.get({ id: note.id }, me)).toMatchObject({ title: 'Plan', body: 'first words', tags: ['work'] });
    expect(cloud.characters.list()).toEqual([face]);
    expect(cloud.dashboard.get().cards).toMatchObject([{ id: 'stars', title: 'Stars', data: { value: 7 } }]);
    clock = Date.now(); // its weeks are counted back from now: both are asked at the same moment
    expect(cloud.learning!.get({ botId: bot.id })).toEqual(mac.learning!.get({ botId: bot.id }));
    clock = null;
    expect(cloud.groups.history(group.id).messages.map((m) => m.text)).toContain('nobody asked');
    expect(cloud.workflows.list()).toMatchObject([{ id: w.id, name: 'Brief', nodes: w.nodes, edges: w.edges }]);
    expect(cloud.workflows.folders()).toEqual(mac.workflows.folders());
    for (const e of ['tasks.changed', 'notes.changed', 'group.updated', 'group.message', 'dashboard.updated']) expect(events).toContain(e);

    // changed there, here too
    cloud.tasks!.update({ id: task.id, patch: { status: 'done' } }, me);
    cloud.notes!.update({ id: note.id, patch: { body: 'second words' } }, me);
    cloud.characters.rename(face.id, 'Red fox');
    cloud.workflows.update(w.id, { name: 'Evening brief' });
    cloud.dashboard.agentSet({ botId: bot.id, threadId: 'thr_1' } as never, { id: 'stars', title: 'Stars', kind: 'number', data: { value: 9 } } as never);
    await round();
    expect(mac.tasks!.list({ dismissed: false }, me).items).toMatchObject([{ status: 'done', title: 'Call Sam' }]);
    expect(mac.notes!.get({ id: note.id }, me).body).toBe('second words');
    expect(mac.characters.list()[0]!.name).toBe('Red fox');
    expect(mac.workflows.list()[0]).toMatchObject({ name: 'Evening brief', nodes: w.nodes });
    expect(mac.dashboard.get().cards).toMatchObject([{ data: { value: 9 } }]);

    // and removed here, there too; a second round brings nothing back
    mac.tasks!.remove({ id: task.id }, me);
    mac.notes!.remove({ id: note.id }, me);
    mac.characters.delete(face.id);
    mac.workflows.delete(w.id);
    mac.dashboard.remove('stars');
    await mac.groups.delete(group.id);
    await round();
    await round();
    for (const s of [mac, cloud]) {
      expect(s.tasks!.list({ dismissed: false }, me).items).toEqual([]);
      expect(s.notes!.list({}, me).items).toEqual([]);
      expect(s.characters.list()).toEqual([]);
      expect(s.workflows.list()).toEqual([]);
      expect(s.dashboard.get().cards).toEqual([]);
      expect(s.groups.list()).toEqual([]);
    }
  }, 60_000);

  it('changed on both sides at once: a room has what each said, a note and a board keep the words that lost', async () => {
    const { mac, cloud } = await start();
    const bot = mac.bots.list()[0]!;
    const note = mac.notes!.add({ title: 'Plan', body: 'one' }, me);
    const group = mac.groups.create({ name: 'Room', botIds: [bot.id] });
    const w = mac.workflows.create({ name: 'Brief', ...chain(byHand(), agent(bot.id, 'News')) });
    await round();
    mac.notes!.update({ id: note.id, patch: { body: 'from the computer' } }, me);
    mac.groups.send({ id: group.id, attachments: [], text: 'said here' });
    mac.workflows.update(w.id, chain(byHand(), agent(bot.id, 'From the computer')));
    await new Promise((r) => setTimeout(r, 5));
    cloud.notes!.update({ id: note.id, patch: { body: 'from the cloud' } }, me);
    cloud.groups.send({ id: group.id, attachments: [], text: 'said there' });
    cloud.workflows.update(w.id, chain(byHand(), agent(bot.id, 'From the cloud')));
    await round();
    await round();
    for (const s of [mac, cloud]) {
      const bodies = s.notes!.list({}, me).items.map((n) => s.notes!.get({ id: n.id }, me).body).sort();
      expect(bodies).toEqual(['from the cloud', 'from the computer']);
      expect(s.notes!.get({ id: note.id }, me).body).toBe('from the cloud');
      const said = s.groups.history(group.id).messages.map((m) => m.text);
      expect(said).toEqual(expect.arrayContaining(['said here', 'said there']));
      expect(JSON.stringify(s.workflows.list()[0]!.nodes)).toContain('From the cloud');
      const versions = s.workflows.versions(w.id).map((v) => JSON.stringify(s.workflows.version(w.id, v.id)));
      expect(versions.some((v) => v.includes('From the computer'))).toBe(true);
    }
  }, 60_000);

  it('a reference file added on one is read and found on the other', async () => {
    const { mac, cloud } = await start();
    const bot = mac.bots.list()[0]!;
    const f = mac.files.upload(Buffer.from('# Prices\n\nThe saffron costs forty riyals.\n'), 'prices.md', 'text/markdown');
    await mac.knowledge!.add({ botId: bot.id, fileIds: [f.id] });
    await until(() => mac.knowledge!.list({ botId: bot.id }).items[0]?.status === 'ready');
    await round();
    await until(() => cloud.knowledge!.list({ botId: bot.id }).items[0]?.status === 'ready', JSON.stringify(cloud.knowledge!.list({ botId: bot.id })));
    expect(JSON.stringify(cloud.knowledge!.search(bot.id, { query: 'saffron' } as never))).toContain('forty riyals');
    cloud.knowledge!.remove({ botId: bot.id, fileId: f.id });
    await round();
    expect(mac.knowledge!.list({ botId: bot.id }).items).toEqual([]);
  }, 60_000);

  it('one copy writes the calendar', async () => {
    const { mac, cloud } = await start();
    await lease();
    await mac.tasks!.syncSet({ app: 'cal' }, me);
    await round();
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const task = cloud.tasks!.add({ title: 'Dentist', due: day, time: '10:00' } as never, me);
    await new Promise((r) => setTimeout(r, 50));
    expect(calendar).toEqual([]);
    await round();
    await until(() => calendar.length > 0);
    await round();
    mac.tasks!.update({ id: task.id, patch: { title: 'Dentist 2' } }, me);
    await until(() => calendar.length > 1);
    await round();
    cloud.tasks!.remove({ id: task.id }, me);
    await until(() => calendar.length > 2);
    await round();
    await new Promise((r) => setTimeout(r, 50));
    expect(calendar).toEqual(['mac + Dentist', 'mac ~ ev_Dentist Dentist 2', 'cloud - ev_Dentist']);
  }, 60_000);
});

describe('a workflow’s runs', () => {
  const statuses = (c: Core, id: string) => { const r = c.services.workflows.runs(id)[0]; return r && { status: r.status, steps: r.stepRuns.map((s) => s.status) }; };

  it('start once at their time, and are on both', async () => {
    const { mac, cloud } = await start();
    const bot = mac.bots.list()[0]!;
    const t = step('trigger', { trigger: { type: 'schedule', cron: '0 0 1 1 *' } });
    const w = mac.workflows.create({ name: 'Brief', enabled: true, ...chain(t, agent(bot.id, 'News')) } as never);
    await lease();
    await round();
    const due = async () => { const now = Date.now(); mac.workflows.due(w.id, t.id, now); cloud.workflows.due(w.id, t.id, now); await settled(two); };
    await due();
    expect([two.mac.runtime.prompts.length, two.cloud.runtime.prompts.length]).toEqual([1, 0]);
    expect([mac.workflows.runs(w.id).length, cloud.workflows.runs(w.id).length]).toEqual([1, 0]);
    await until(() => statuses(two.mac.core, w.id)?.status === 'done');
    await round();
    expect(statuses(two.cloud.core, w.id)).toEqual({ status: 'done', steps: ['done', 'done'] });
    expect(cloud.workflows.runs(w.id)[0]!.stepRuns[1]!.output).toBe('done on mac');
    two.net.online = false;
    await two.lapse();
    await due();
    expect([two.mac.runtime.prompts.length, two.cloud.runtime.prompts.length]).toEqual([1, 1]);
    two.net.online = true;
    await mac.runner!.tick();
    await round();
    for (const s of [mac, cloud]) expect(s.workflows.runs(w.id).map((r) => r.status)).toEqual(['done', 'done']);
  }, 60_000);

  it('an approval is answered on either, and the run goes on there; one going is stopped from the other', async () => {
    const { mac, cloud } = await start();
    const bot = mac.bots.list()[0]!;
    await lease();
    const w = mac.workflows.create({ name: 'Ask', ...chain(byHand(), step('approval', { question: 'Go?', onDecline: 'stop' }), agent(bot.id, 'Send it')) });
    const r = mac.workflows.run(w.id, {});
    await until(() => statuses(two.mac.core, w.id)?.status === 'waiting');
    await round();
    cloud.workflows.answer({ runId: r.id, approve: true });
    expect(cloud.workflows.runs(w.id)[0]!.on).toBe(cloud.sync!.node);
    await until(() => statuses(two.cloud.core, w.id)?.status === 'done');
    await round();
    expect(statuses(two.mac.core, w.id)).toEqual({ status: 'done', steps: ['done', 'done', 'done'] });
    expect([two.mac.runtime.prompts.length, two.cloud.runtime.prompts.length]).toEqual([0, 1]);

    const slow = mac.workflows.create({ name: 'Slow', ...chain(byHand(), agent(bot.id, 'slow work'), agent(bot.id, 'Then this')) });
    const going = mac.workflows.run(slow.id, {});
    await until(() => two.mac.runtime.prompts.length === 1);
    await round();
    expect(statuses(two.cloud.core, slow.id)?.status).toBe('running');
    cloud.workflows.cancelRun(going.id);
    await round();
    // the agent at work on it here is stopped, not only its answer ignored
    await until(() => mac.threads.list({ limit: 100 }).every((t) => t.status === 'idle'), 'the turn to stop');
    expect(statuses(two.mac.core, slow.id)).toMatchObject({ status: 'stopped' });
    await round();
    expect(statuses(two.cloud.core, slow.id)).toEqual(statuses(two.mac.core, slow.id));
    expect(two.mac.runtime.prompts.length).toBe(1);
  }, 60_000);

  it('one under way as the computer quits goes on in the cloud, its step begun again', async () => {
    const { mac, cloud } = await start();
    const bot = mac.bots.list()[0]!;
    await lease();
    two.mac.runtime.reply = () => new Promise(() => undefined);
    const w = mac.workflows.create({ name: 'Long', ...chain(byHand(), agent(bot.id, 'First'), agent(bot.id, 'Second')) });
    mac.workflows.run(w.id, {});
    await until(() => two.mac.runtime.prompts.length === 1);
    await two.mac.core.stop();
    await cloud.runner!.tick();
    await until(() => statuses(two.cloud.core, w.id)?.status === 'done', JSON.stringify(statuses(two.cloud.core, w.id)));
    expect(two.cloud.runtime.prompts.length).toBe(2);
    expect(cloud.workflows.runs(w.id)[0]!.stepRuns.map((s) => s.attempts.length)).toEqual([1, 1, 1]);
  }, 60_000);

  it('one that waits goes on where the lease is once the wait ends', async () => {
    const { mac, cloud } = await start();
    const bot = mac.bots.list()[0]!;
    await lease();
    const w = mac.workflows.create({ name: 'Wait', ...chain(byHand(), step('wait', { minutes: 1 }), agent(bot.id, 'After')) });
    const run = mac.workflows.run(w.id, {});
    await until(() => statuses(two.mac.core, w.id)?.status === 'waiting');
    await round();
    expect(cloud.workflows.nextWakeAt()).toBe(run.stepRuns[1]?.wakeAt ?? mac.workflows.runs(w.id)[0]!.stepRuns[1]!.wakeAt);
    two.net.online = false;
    await two.lapse();
    await cloud.runner!.tick();
    expect(cloud.runner!.mine).toBe(true);
    // the wait's end, a minute early for the test
    const wake = cloud.workflows as unknown as { wakeUp(id: string, i: number): void };
    wake.wakeUp(run.id, 1);
    (mac.workflows as unknown as { wakeUp(id: string, i: number): void }).wakeUp(run.id, 1);
    await until(() => statuses(two.cloud.core, w.id)?.status === 'done');
    expect([two.mac.runtime.prompts.length, two.cloud.runtime.prompts.length]).toEqual([0, 1]);
    two.net.online = true;
    await mac.runner!.tick();
    await round();
    expect(statuses(two.mac.core, w.id)).toEqual({ status: 'done', steps: ['done', 'done', 'done'] });
    expect(two.mac.runtime.prompts.length).toBe(0);
  }, 60_000);
});

describe('the first merge', () => {
  it('takes nothing of one account’s to another’s, and gives it back when asked', async () => {
    const { mac, cloud } = await start();
    mac.tasks!.add({ title: 'First account’s' } as never, me);
    mac.workflows.create({ name: 'First brief', ...chain(byHand(), step('output', { target: 'notify', title: '', message: 'x' })) });
    // this computer was one with another account's cloud computer until now
    const rec = { ...JSON.parse(readFileSync(join(two.mac.dataDir, 'sync', 'merged.json'), 'utf8')), account: 'acc_other', cloud: 'othernode0' };
    (mac.firstMerge as unknown as { rec: object }).rec = rec;
    expect(await round()).not.toBeNull();
    for (const s of [mac, cloud]) { expect(s.tasks!.list({ dismissed: false }, me).items).toEqual([]); expect(s.workflows.list()).toEqual([]); }
    expect(readFileSync(join(two.cloud.dataDir, 'sync', 'ops.jsonl'), 'utf8')).not.toContain('First');
    expect(mac.firstMerge!.status()).toMatchObject({ kept: 'cloud', backup: {} });
    expect(await mac.firstMerge!.bringBack()).toMatchObject({ failed: [] });
    expect(mac.tasks!.list({ dismissed: false }, me).items.map((t) => t.title)).toEqual(['First account’s']);
    expect(mac.workflows.list().map((w) => w.name)).toEqual(['First brief']);
  }, 60_000);

  it('keeps the computer’s tasks, notes, workflows and characters of both, on both, and every workflow goes on working', async () => {
    const { mac, cloud } = await start(false);
    const bot = mac.bots.create({ name: 'Local', providerId: 'claude-code' });
    const other = cloud.bots.create({ name: 'Cloudy', providerId: 'claude-code' });
    mac.tasks!.add({ title: 'Mine' } as never, me);
    cloud.tasks!.add({ title: 'Theirs' } as never, me);
    mac.notes!.add({ title: 'My note', body: 'x' }, me);
    mac.characters.save({ name: 'Fox', body: 'M10 50A40 40 0 1 1 90 50A40 40 0 1 1 10 50Z', source: 'imported' });
    const cron = () => step('trigger', { trigger: { type: 'schedule', cron: '0 0 1 1 *' } });
    const w = mac.workflows.create({ name: 'Local brief', enabled: true, ...chain(cron(), agent(bot.id, 'News')) } as never);
    const plain = mac.workflows.create({ name: 'Reminder', enabled: true, ...chain(cron(), step('output', { target: 'notify', title: '', message: 'Stretch' })) } as never);
    const theirs = cloud.workflows.create({ name: 'Cloud brief', enabled: true, ...chain(cron(), agent(other.id, 'News')) } as never);
    for (const [s, b, id] of [[mac, bot, 'local'], [cloud, other, 'cloud']] as const) s.dashboard.agentSet({ botId: b.id, threadId: 'thr_1' } as never, { id, title: id, kind: 'number', data: { value: 1 } } as never);
    expect(await round()).not.toBeNull();
    await round();
    const on = (s: typeof mac) => Object.fromEntries(s.workflows.list().map((x) => [x.name, x.enabled]));
    for (const s of [mac, cloud]) {
      expect(s.tasks!.list({ dismissed: false }, me).items.map((t) => t.title).sort()).toEqual(['Mine', 'Theirs']);
      expect(s.notes!.list({}, me).items.map((n) => n.title)).toEqual(['My note']);
      expect(s.characters.list().map((c) => c.name)).toEqual(['Fox']);
      expect(on(s)).toEqual({ 'Local brief': true, Reminder: true, 'Cloud brief': true });
      expect(s.dashboard.get().cards.map((c) => c.id).sort()).toEqual(['cloud', 'local']);
      expect(s.workflows.list().find((x) => x.id === w.id)!.nodes[1]).toMatchObject({ botId: bot.id });
    }
    expect(mac.workflows.list().map((x) => x.id).sort()).toEqual([w.id, plain.id, theirs.id].sort());

    expect(digestOf(two.mac.core.services.sync!)).toEqual(digestOf(two.cloud.core.services.sync!));
  }, 60_000);
});
