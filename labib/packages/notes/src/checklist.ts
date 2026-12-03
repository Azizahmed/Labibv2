/**
 * Send to Tasks: a checklist line of a note (`- [ ] call the bank`) made into a task of the person's, once. The line
 * then carries the task's id at its end as an HTML comment, `<!-- task:<id> -->`:
 *
 * - it is part of the note's Markdown, so it survives a reload, the phone, a copy to another Markdown app and a bot's
 *   read and write of the note;
 * - Markdown readers (GitHub, Obsidian, gonote's preview, the list's preview here) draw nothing for it, so a note read
 *   anywhere else shows the line as the person wrote it, in any language, with no stray link text;
 * - it sits after the words, so editing the words keeps it, and a line that has one is never sent again.
 *
 * One way only: the task is made from the line's words and tick at that moment; ticking either side later changes only
 * that side. Pure: the window's editor and the phone's note screen both read lines with it.
 */
import { plainLine } from './text';

/** the mark a sent line carries (at its end, unless words were typed after it), and the task id in it */
export const TASK_MARK_RE = /[ \t]*<!--\s*task:([A-Za-z0-9_-]{1,200})\s*-->/;
/** a checklist line: its list mark and box (`- [ ] `, `1. [x] `), the tick, and the rest */
const CHECK_RE = /^(\s*(?:[-*+]|\d+[.)])\s+\[([ xX/])\](?:\s+|$))(.*)$/;
const FENCE = /^\s*(```|~~~|\$\$)/;
/** the longest title a task takes */
export const TASK_TITLE_MAX = 300;

export interface ChecklistLine {
  /** the line's index in the note (0 is the first line) */
  index: number;
  /** ticked (`[x]`) */
  done: boolean;
  /** the task's title: the line's words without Markdown's marks ('' when there are none) */
  title: string;
  /** the task it was sent as, when it was */
  taskId?: string;
}

/** a line read as a checklist item, or null when it isn't one */
export function readChecklistLine(line: string, index = 0): ChecklistLine | null {
  const m = CHECK_RE.exec(line);
  if (!m) return null;
  const mark = TASK_MARK_RE.exec(m[3]!);
  const words = mark ? `${m[3]!.slice(0, mark.index)} ${m[3]!.slice(mark.index + mark[0].length)}` : m[3]!;
  return { index, done: m[2] !== ' ', title: taskTitle(words), ...(mark ? { taskId: mark[1]! } : {}) };
}

/** a line's words as a task's title: no Markdown marks, one line, at most 300 characters */
export function taskTitle(words: string): string {
  const plain = plainLine(words).replace(/\s+/g, ' ').trim();
  return plain.length > TASK_TITLE_MAX ? `${plain.slice(0, TASK_TITLE_MAX - 1).trimEnd()}…` : plain;
}

/** the note's checklist lines, outside code blocks and math */
export function checklistLines(body: string): ChecklistLine[] {
  const out: ChecklistLine[] = [];
  let fence = false;
  body.split('\n').forEach((raw, i) => {
    if (FENCE.test(raw)) { fence = !fence; return; }
    if (fence) return;
    const c = readChecklistLine(raw, i);
    if (c) out.push(c);
  });
  return out;
}

/** what is added to a line's end once it was sent */
export const taskMark = (taskId: string): string => ` <!-- task:${taskId} -->`;

/** the line with the task's mark at its end (as it was when it already has one) */
export function withTaskMark(line: string, taskId: string): string {
  if (TASK_MARK_RE.test(line)) return line;
  return `${line.replace(/[ \t]+$/, '')}${taskMark(taskId)}`;
}

/**
 * The note with line `index` marked as sent. When the note changed since it was read (another screen) and that line
 * is no longer the same checklist item, the first unsent checklist line with the same title is marked instead; null
 * when there is none.
 */
export function markSent(body: string, index: number, title: string, taskId: string): string | null {
  const lines = body.split('\n');
  const at = lines[index] !== undefined ? readChecklistLine(lines[index]!, index) : null;
  const target = at && !at.taskId && at.title === title ? index : checklistLines(body).find((c) => !c.taskId && c.title === title)?.index;
  if (target === undefined) return null;
  lines[target] = withTaskMark(lines[target]!, taskId);
  return lines.join('\n');
}
