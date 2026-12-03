import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { registerTaskTools, runTaskTool } from '../src/bridge';
import { readTasks } from '../src/host';
import { TASK_TOOLS, TASK_TOOL_NAMES } from '../src';

describe('the bots\' task tools', () => {
  it('registers task_capture, task_list and task_update, each one tasks.* call', async () => {
    const tools = new Map<string, (a: Record<string, unknown>) => Promise<{ content: { text: string }[]; isError?: boolean }>>();
    const calls: [string, Record<string, unknown>][] = [];
    registerTaskTools((name, _def, run) => { tools.set(name, run); }, async (m, p) => {
      calls.push([m, p]);
      if (m === 'tasks.update') throw Object.assign(new Error('A bot changes only tasks assigned to itself.'), { code: 'forbidden' });
      return { id: 'task_1', title: 'Sign', status: 'todo', assignee: { kind: 'person' }, review: 'pending', blockedBy: [], suggested: [] };
    });
    expect([...tools.keys()]).toEqual(TASK_TOOL_NAMES);
    const r = await tools.get('task_capture')!({ title: 'Sign', due: '2026-12-04' });
    expect(r.content[0]!.text).toMatch(/captured by you \(task_1\)/);
    expect(calls[0]).toEqual(['tasks.add', { title: 'Sign', due: '2026-12-04' }]);
    // what the core refuses comes back as the tool's error, in its words
    const refused = await tools.get('task_update')!({ id: 'task_1', status: 'done' });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]!.text).toMatch(/assigned to itself/);
    expect(calls[1]).toEqual(['tasks.update', { id: 'task_1', patch: { status: 'done' } }]);
    // bad arguments never reach the gateway
    expect((await tools.get('task_capture')!({ title: '' })).isError).toBe(true);
    expect(calls).toHaveLength(2);
  });
});

describe('the file', () => {
  it('keeps every task that still reads when one entry is damaged, and reads nothing from a broken file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'labib-tasks-file-'));
    const f = join(dir, 'labib-tasks.json');
    const good = { id: 't1', title: 'Good', status: 'todo', priority: 'normal', assignee: { kind: 'person' }, source: { kind: 'person' }, createdAt: 1, updatedAt: 1 };
    writeFileSync(f, JSON.stringify({ version: 1, items: [good, { id: 't2', title: '' }] }));
    expect(readTasks(f).map((t) => t.id)).toEqual(['t1']);
    writeFileSync(f, '{ not json');
    expect(readTasks(f)).toEqual([]);
    expect(readTasks(join(dir, 'none.json'))).toEqual([]);
    rmSync(dir, { recursive: true, force: true });
  });

  it('reads each kept task in its state (To do, In progress, Done), and one with no state it knows as To do or Done', () => {
    const dir = mkdtempSync(join(tmpdir(), 'labib-tasks-file-'));
    const f = join(dir, 'labib-tasks.json');
    const t = (id: string, o: Record<string, unknown>) => ({ id, title: id, priority: 'normal', assignee: { kind: 'person' }, source: { kind: 'person' }, createdAt: 1, updatedAt: 1, ...o });
    writeFileSync(f, JSON.stringify({
      version: 2,
      items: [
        t('a', { status: 'todo' }), t('b', { status: 'in_progress' }), t('c', { status: 'done', doneAt: 5 }),
        t('d', {}), t('e', { doneAt: 9 }), t('f', { status: 'waiting' }),
      ],
    }));
    expect(readTasks(f).map((x) => [x.id, x.status])).toEqual([['a', 'todo'], ['b', 'in_progress'], ['c', 'done'], ['d', 'todo'], ['e', 'done'], ['f', 'todo']]);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('task_update sets In progress', () => {
  it('passes the state to tasks.update and says it back', async () => {
    const calls: [string, Record<string, unknown>][] = [];
    const text = await runTaskTool('task_update', { id: 'task_9', status: 'in_progress' }, async (m, p) => {
      calls.push([m, p]);
      return { id: 'task_9', title: 'Draft', status: 'in_progress', assignee: { kind: 'bot', id: 'b1' }, blockedBy: [], suggested: [] };
    });
    expect(calls).toEqual([['tasks.update', { id: 'task_9', patch: { status: 'in_progress' } }]]);
    expect(text).toMatch(/task_9: Draft \(in_progress, for you\)/);
    expect(TASK_TOOLS.task_update.input.parse({ id: 'x', status: 'in_progress' }).status).toBe('in_progress');
  });
});
