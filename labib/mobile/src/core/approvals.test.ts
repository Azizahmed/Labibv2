import { describe, expect, test } from 'vitest';
import type { PermissionRequest } from '@appubot/protocol';
import { cards, choices, describe as describeRequest, details } from './approvals';

const req = (over: Partial<PermissionRequest> = {}): PermissionRequest => ({
  id: 'r1', threadId: 't1', botId: 'b1', title: 'Run npm test', kind: 'execute', content: [], createdAt: 10,
  options: [
    { optionId: 'a', name: 'Allow', kind: 'allow_once' },
    { optionId: 'b', name: 'Always Allow', kind: 'allow_always' },
    { optionId: 'c', name: 'Reject', kind: 'reject_once' },
  ],
  ...over,
});

describe('what a request says', () => {
  test('commands and files', () => {
    expect(describeRequest(req())).toMatchObject({ key: 'approvals.what.execute' });
    expect(describeRequest(req({ kind: 'edit', rawInput: { file_path: '/Users/a/b/invoice.ts' }, content: [{ type: 'diff', path: '/Users/a/b/invoice.ts', oldText: 'a', newText: 'b' }] })))
      .toMatchObject({ key: 'approvals.what.edit', params: { file: 'invoice.ts' } });
    expect(describeRequest(req({ kind: 'edit', content: [{ type: 'diff', path: '/x/new.txt', oldText: null, newText: 'b' }] })))
      .toMatchObject({ key: 'approvals.what.create', params: { file: 'new.txt' } });
    expect(describeRequest(req({ kind: 'delete' }))).toMatchObject({ key: 'approvals.what.deleteFile' });
  });
  test('using the screen quotes what the bot says it does; a kind we don’t know shows its own title', () => {
    expect(describeRequest(req({ kind: 'computer', title: 'Click Save' }))).toMatchObject({ key: 'approvals.what.computer', params: { what: 'click Save' } });
    expect(describeRequest(req({ kind: 'other', title: 'Save skill' }))).toEqual({ key: null, params: {}, title: 'Save skill' });
  });
});

describe('the facts under it', () => {
  test('a command shows as itself', () => {
    expect(details(req({ rawInput: { command: 'npm test' } }))).toEqual([{ name: 'command', value: 'npm test' }]);
  });
  test('arguments as rows, long values cut', () => {
    const rows = details(req({ rawInput: { file_path: '/a', content: 'x'.repeat(1000) } }), 6, 50);
    expect(rows[0]).toEqual({ name: 'file path', value: '/a' });
    expect(rows[1]!.value).toHaveLength(50);
    expect(rows[1]!.value.endsWith('…')).toBe(true);
  });
});

describe('the answers', () => {
  test('the three the card offers', () => {
    expect(choices(req())).toEqual({ allowOnce: { optionId: 'a', kind: 'allow_once' }, allowAlways: { optionId: 'b', kind: 'allow_always' }, reject: { optionId: 'c', kind: 'reject_once' } });
  });
  test('an agent that offers less is shown less; a reject-always stands in for reject', () => {
    const c = choices(req({ options: [{ optionId: 'x', name: 'Yes', kind: 'allow_once' }, { optionId: 'y', name: 'Never', kind: 'reject_always' }] }));
    expect(c.allowAlways).toBeUndefined();
    expect(c.reject).toEqual({ optionId: 'y', kind: 'reject_always' });
  });
});

describe('cards', () => {
  test('oldest first, named by their bot, resolved ones left out', () => {
    const list = cards([req({ id: 'late', createdAt: 20 }), req({ id: 'early', createdAt: 5, botId: 'b2' }), req({ id: 'done', resolvedAt: 30 })], [{ id: 'b1', name: 'Scout' }, { id: 'b2', name: 'Writer' }]);
    expect(list.map((c) => [c.id, c.botName])).toEqual([['early', 'Writer'], ['late', 'Scout']]);
  });
});
