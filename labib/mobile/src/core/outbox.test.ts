import { describe, expect, test } from 'vitest';
import {
  CLOUD_SEND_WAIT_MS,
  LOCAL_SEND_WAIT_MS,
  QUEUED_MAX_AGE_MS,
  addOutboxItem,
  dropOutboxForComputer,
  dueOutboxItems,
  emptyOutbox,
  expireOutboxItems,
  failOutboxForComputer,
  hasPendingOutbox,
  isLocalThreadId,
  localThreadIdFor,
  mergeOutboxItems,
  normalizeRestoredOutbox,
  patchOutboxItem,
  removeOutboxItem,
  rethreadOutbox,
  type OutboxItem,
} from './outbox';

const botItem = (localId: string, sentAt: number, over: Partial<Extract<OutboxItem, { kind: 'bot' }>> = {}): OutboxItem => ({
  kind: 'bot',
  localId,
  computerId: 'pc1',
  botId: 'b1',
  threadId: 't1',
  text: 'hello',
  sentAt,
  state: 'queued',
  ...over,
});

describe('mobile outbox', () => {
  test('orders due sends oldest first per computer and skips sending/failed items', () => {
    let box = emptyOutbox();
    box = addOutboxItem(box, botItem('local:2', 200));
    box = addOutboxItem(box, botItem('local:1', 100));
    box = addOutboxItem(box, botItem('local:3', 50, { state: 'failed' }));
    box = addOutboxItem(box, botItem('local:4', 60, { state: 'sending' }));
    box = addOutboxItem(box, botItem('local:5', 70, { computerId: 'pc2' }));

    expect(dueOutboxItems(box, 'pc1').map((x) => x.localId)).toEqual(['local:1', 'local:2']);
    expect(dueOutboxItems(box, 'pc2').map((x) => x.localId)).toEqual(['local:5']);
    expect(hasPendingOutbox(box, 'pc1')).toBe(true);
    expect(hasPendingOutbox(box, 'pc3')).toBe(false);
  });

  test('rethreads queued sends for a brand-new bot once a real thread id arrives', () => {
    const temp = localThreadIdFor('b9');
    expect(isLocalThreadId(temp)).toBe(true);
    expect(isLocalThreadId('thr_123')).toBe(false);

    let box = addOutboxItem(emptyOutbox(), botItem('local:a', 10, { botId: 'b9', threadId: temp }));
    box = addOutboxItem(box, botItem('local:b', 20, { botId: 'b1', threadId: 't1' }));
    const next = rethreadOutbox(box, 'pc1', temp, 'thr_real');
    expect((next.items[0] as Extract<OutboxItem, { kind: 'bot' }>).threadId).toBe('thr_real');
    expect((next.items[1] as Extract<OutboxItem, { kind: 'bot' }>).threadId).toBe('t1');
  });

  test('expires queued items past waitMs and computes nextCheckMs for remaining items', () => {
    let box = emptyOutbox();
    box = addOutboxItem(box, botItem('local:old', 1000));
    box = addOutboxItem(box, botItem('local:new', 50_000));

    const res = expireOutboxItems(box, 'pc1', LOCAL_SEND_WAIT_MS, 70_000);
    expect(res.expired.map((x) => x.localId)).toEqual(['local:old']);
    expect(res.nextCheckMs).toBe(40_000);
    expect(res.box.items.find((x) => x.localId === 'local:old')?.state).toBe('failed');
    expect(res.box.items.find((x) => x.localId === 'local:new')?.state).toBe('queued');
    expect(CLOUD_SEND_WAIT_MS).toBeGreaterThan(LOCAL_SEND_WAIT_MS);
  });

  test('failOutboxForComputer fails all pending items for that computer only', () => {
    let box = addOutboxItem(emptyOutbox(), botItem('local:1', 10));
    box = addOutboxItem(box, botItem('local:2', 20, { computerId: 'pc2' }));
    const res = failOutboxForComputer(box, 'pc1');
    expect(res.failed.map((x) => x.localId)).toEqual(['local:1']);
    expect(res.box.items.find((x) => x.localId === 'local:2')?.state).toBe('queued');
  });

  test('normalizeRestoredOutbox resumes interrupted sends and fails stale ones past 12 h', () => {
    const now = 1_000_000_000;
    const restored = normalizeRestoredOutbox([
      { kind: 'bot', localId: 'local:fresh', computerId: 'pc1', botId: 'b1', threadId: 't1', text: 'hi', sentAt: now - 5000, state: 'sending' },
      { kind: 'group', localId: 'local:stale', computerId: 'pc1', groupId: 'g1', text: 'old', sentAt: now - QUEUED_MAX_AGE_MS - 1, state: 'queued' },
      { kind: 'task_add', localId: 'local:task', computerId: 'pc1', title: 'Buy milk', status: 'todo', sentAt: now - 1000, state: 'queued' },
      { kind: 'bot', localId: 'not-local', computerId: 'pc1', botId: 'b1', threadId: 't1', text: 'skip', sentAt: now, state: 'queued' },
    ], 'pc1', now);

    expect(restored).toHaveLength(3);
    expect(restored[0]).toMatchObject({ localId: 'local:fresh', state: 'queued' });
    expect(restored[1]).toMatchObject({ localId: 'local:stale', state: 'failed' });
    expect(restored[2]).toMatchObject({ localId: 'local:task', state: 'queued' });
  });

  test('patch, remove, drop and merge maintain immutability and avoid duplicates', () => {
    let box = addOutboxItem(emptyOutbox(), botItem('local:1', 10));
    box = patchOutboxItem(box, 'local:1', { state: 'sending' });
    expect(box.items[0]!.state).toBe('sending');
    box = mergeOutboxItems(box, [botItem('local:1', 10), botItem('local:2', 20)]);
    expect(box.items.map((x) => x.localId)).toEqual(['local:2', 'local:1']);
    box = removeOutboxItem(box, 'local:2');
    expect(box.items.map((x) => x.localId)).toEqual(['local:1']);
    box = dropOutboxForComputer(box, 'pc1');
    expect(box.items).toEqual([]);
  });
});
