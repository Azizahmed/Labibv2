/** Send to Tasks' checklist lines: what a line sends, the mark it keeps once sent, and that it is never sent twice. */
import { describe, expect, it } from 'vitest';
import { checklistLines, formatNote, markSent, parseNote, previewOf, readChecklistLine, taskTitle, withTaskMark } from '../src/index';

describe('a checklist line', () => {
  it('reads its tick, its words as a title, and the task it was sent as', () => {
    expect(readChecklistLine('- [ ] Call the **bank** about [the card](https://x.test)')).toEqual({ index: 0, done: false, title: 'Call the bank about the card' });
    expect(readChecklistLine('  * [x] اتصل بالبنك <!-- task:task_abc1 -->', 4)).toEqual({ index: 4, done: true, title: 'اتصل بالبنك', taskId: 'task_abc1' });
    expect(readChecklistLine('1. [ ] numbered')?.title).toBe('numbered');
    expect(readChecklistLine('- [ ] ')?.title).toBe('');
    expect(readChecklistLine('- plain bullet')).toBeNull();
    expect(readChecklistLine('Not a list [ ]')).toBeNull();
  });

  it('a long line is cut to a task title of 300 characters', () => {
    expect(taskTitle('a'.repeat(400))).toHaveLength(300);
  });

  it('skips lines inside a code block', () => {
    const body = '- [ ] one\n```\n- [ ] not a task\n```\n- [x] two';
    expect(checklistLines(body).map((c) => [c.index, c.title])).toEqual([[0, 'one'], [4, 'two']]);
  });
});

describe('the mark a sent line keeps', () => {
  it('is an HTML comment at the line\'s end, added once', () => {
    const once = withTaskMark('- [ ] Buy milk  ', 'task_1');
    expect(once).toBe('- [ ] Buy milk <!-- task:task_1 -->');
    expect(withTaskMark(once, 'task_2')).toBe(once);
    expect(readChecklistLine(once)?.taskId).toBe('task_1');
    // words typed after the mark: still sent, the words are the line's
    expect(readChecklistLine(`${once} later`)).toMatchObject({ taskId: 'task_1', title: 'Buy milk later' });
  });

  it('is kept in the note\'s file as it is written', () => {
    const body = '- [ ] Buy milk <!-- task:task_1 -->\n- [ ] Bread';
    const note = { id: 'note_1', title: 'Shop', body, tags: [], shared: false, pinned: false, source: { kind: 'person' as const }, createdAt: 1, updatedAt: 2 };
    expect(parseNote(formatNote(note), 'note_1', 2)?.body).toBe(body);
  });

  it('is invisible in the list\'s preview', () => {
    expect(previewOf('- [ ] Buy milk <!-- task:task_1 -->')).toBe('Buy milk');
  });

  it('marks the line sent, or the same item where it moved; never a line already sent', () => {
    const body = '# Shop\n- [ ] Buy milk\n- [ ] Bread';
    const sent = markSent(body, 1, 'Buy milk', 'task_1')!;
    expect(sent).toBe('# Shop\n- [ ] Buy milk <!-- task:task_1 -->\n- [ ] Bread');
    // another screen added a line above it: the item is found by its words
    expect(markSent(`intro\n${body}`, 1, 'Buy milk', 'task_1')).toBe(`intro\n${sent}`);
    // already sent: nothing to mark
    expect(markSent(sent, 1, 'Buy milk', 'task_2')).toBeNull();
    // gone
    expect(markSent('- [ ] Other', 0, 'Buy milk', 'task_1')).toBeNull();
  });
});
