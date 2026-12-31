import { describe, expect, it } from 'vitest';
import { OutwardRecord, RECORD_MAX, createOutwardGate, type OutwardEntry } from '../src/index';

const who = { threadId: 't1', botId: 'b1' };
function setup(saved: unknown = null) {
  let kept: unknown = saved, at = 1000, n = 0;
  const record = new OutwardRecord({ load: () => kept, save: (items) => { kept = JSON.parse(JSON.stringify(items)); }, botName: (id) => (id === 'b1' ? 'Ada' : undefined), now: () => at++ });
  const gate = createOutwardGate({ delayMs: () => 0, pending: (h) => record.pending(h), settled: (s) => record.settled(s), newId: () => `o${++n}` });
  return { record, gate, kept: () => kept as OutwardEntry[] };
}

describe('the record of outward actions', () => {
  it('keeps each with what became of it, the newest first, and nothing that only looked', async () => {
    const { record, gate, kept } = setup();
    await gate.hold(who, ['GMAIL_LIST_EMAILS'], async () => 'ok', () => 'no');
    await gate.hold(who, ['GMAIL_SEND_EMAIL'], async () => 'ok', () => 'no');
    await gate.hold(who, ['GOOGLEDRIVE_DELETE_FILE'], async () => ({ bad: true }), () => ({ bad: false }), (r) => r.bad);
    const undone = gate.hold({ ...who, botId: 'gone' }, ['SLACK_CHAT_POST_MESSAGE'], async () => 'ok', () => 'no');
    gate.undo(gate.list()[0]!.id);
    await undone;
    const p = gate.hold(who, ['STRIPE_CREATE_REFUND'], async () => 'ok', () => 'no');
    gate.stopThread('t1');
    await p;
    expect(record.list().map((e) => [e.kind, e.outcome, e.bot])).toEqual([['pay', 'stopped', 'Ada'], ['post', 'undone', undefined], ['delete', 'failed', 'Ada'], ['send', 'done', 'Ada']]);
    expect(record.list()[3]).toMatchObject({ threadId: 't1', labels: ['Gmail · send email'], actions: [{ app: 'Gmail', verb: 'send', object: 'email' }] });
    expect(kept()).toHaveLength(4);
  });

  it('is read back after a restart, with what isn’t an entry left out', async () => {
    const a = setup();
    await a.gate.hold(who, ['GMAIL_SEND_EMAIL'], async () => 'ok', () => 'no');
    expect(setup([...a.kept(), null, { id: 'x' }, 'junk']).record.list()).toEqual(a.record.list());
    expect(setup({ not: 'a list' }).record.list()).toEqual([]);
  });

  it('lets the oldest go past its limit', async () => {
    const e = (i: number): OutwardEntry => ({ id: `e${i}`, at: i, threadId: 't1', botId: 'b1', kind: 'send', labels: [], actions: [], outcome: 'done' });
    const { record, gate } = setup(Array.from({ length: RECORD_MAX }, (_, i) => e(i)));
    await gate.hold(who, ['GMAIL_SEND_EMAIL'], async () => 'ok', () => 'no');
    expect([record.list().length, record.list()[0]!.id, record.list().at(-1)!.id]).toEqual([RECORD_MAX, 'o1', 'e1']);
  });
});
