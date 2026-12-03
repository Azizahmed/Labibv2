/**
 * Send to Tasks, in the editor: checklist lines made into tasks of the person's (`tasks.add`, with the note's id so the
 * task opens it again), each line then ending in `<!-- task:<id> -->` (@labib/notes `checklist.ts` says why that form),
 * which the live preview draws as an In Tasks mark. A line that has the mark, or is being sent, is never sent again.
 *
 * While a task is being made its line shows "Sending…" (a widget that follows the line as the person keeps typing),
 * and the mark is written where the line is when the task comes back. One way only: ticking either side afterwards
 * changes only that side.
 */
import { RangeSetBuilder, StateEffect, StateField, type EditorState, type SelectionRange } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { checklistLines, readChecklistLine, taskMark, TASK_MARK_RE } from '@labib/notes';

class SendingWidget extends WidgetType {
  constructor(readonly token: string, readonly label: string) { super(); }
  eq(o: SendingWidget): boolean { return o.token === this.token; }
  toDOM(): HTMLElement {
    const s = document.createElement('span');
    s.className = 'cm-task-sending';
    s.setAttribute('aria-live', 'polite');
    s.textContent = this.label;
    return s;
  }
}

const startSending = StateEffect.define<{ token: string; pos: number; label: string }>();
const stopSending = StateEffect.define<string>();

/** the lines being sent now, as "Sending…" at their ends (moved with the text as it changes) */
export const sendingField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    let next = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(startSending)) next = next.update({ add: [Decoration.widget({ widget: new SendingWidget(e.value.token, e.value.label), side: 2 }).range(e.value.pos)] });
      else if (e.is(stopSending)) next = next.update({ filter: (_a, _b, d) => (d.spec.widget as SendingWidget).token !== e.value });
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** a line (from, to) being sent now */
export function isSending(state: EditorState, from: number, to: number): boolean {
  let found = false;
  state.field(sendingField, false)?.between(from, to, () => { found = true; return false; });
  return found;
}

function positionOf(state: EditorState, token: string): number | null {
  let at: number | null = null;
  state.field(sendingField, false)?.between(0, state.doc.length, (from, _to, d) => {
    if ((d.spec.widget as SendingWidget).token === token) { at = from; return false; }
    return undefined;
  });
  return at;
}

/** every line (numbers from 1) the selection touches, in order: what the bar's Send to Tasks and Ctrl+Shift+Enter hand
 * to `sendLinesToTasks`, which sends the ones it can and counts the ones already in Tasks */
export function selectedLines(state: EditorState, ranges: readonly SelectionRange[] = state.selection.ranges): number[] {
  const out = new Set<number>();
  for (const r of ranges) {
    const b = state.doc.lineAt(r.to).number;
    for (let n = state.doc.lineAt(r.from).number; n <= b; n++) out.add(n);
  }
  return [...out].sort((x, y) => x - y);
}

/** the checklist lines (numbers from 1) the selection touches that can be sent: with words, not sent, not being sent */
export function sendableLines(state: EditorState, ranges: readonly SelectionRange[] = state.selection.ranges): number[] {
  const open = new Set(checklistLines(state.doc.toString()).filter((c) => !c.taskId && c.title).map((c) => c.index + 1));
  const out = new Set<number>();
  for (const r of ranges) {
    const a = state.doc.lineAt(r.from).number;
    const b = state.doc.lineAt(r.to).number;
    for (let n = a; n <= b; n++) {
      const l = state.doc.line(n);
      if (open.has(n) && !isSending(state, l.from, l.to)) out.add(n);
    }
  }
  return [...out].sort((x, y) => x - y);
}

/** a sent line's mark is one piece: the cursor steps over its In Tasks, and Backspace takes it whole */
function markAtoms(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const atom = Decoration.mark({});
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = view.state.doc.lineAt(pos);
      const m = readChecklistLine(line.text)?.taskId ? TASK_MARK_RE.exec(line.text) : null;
      if (m) b.add(line.from + m.index, line.from + m.index + m[0].length, atom);
      pos = line.to + 1;
    }
  }
  return b.finish();
}
export const taskMarkAtoms = ViewPlugin.fromClass(
  class {
    atoms: DecorationSet;
    constructor(view: EditorView) { this.atoms = markAtoms(view); }
    update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged) this.atoms = markAtoms(u.view); }
  },
  { provide: (p) => EditorView.atomicRanges.of((v) => v.plugin(p)?.atoms ?? Decoration.none) },
);

/** editors that closed (the person left the note) while a task was still being made */
const closed = new WeakSet<EditorView>();
export const sendLifecycle = ViewPlugin.fromClass(class {
  constructor(readonly view: EditorView) {}
  destroy() { closed.add(this.view); }
});

export interface SendDeps {
  /** makes the task (the line's words, and whether it was ticked); throws the computer's refusal */
  add(title: string, done: boolean): Promise<{ id: string }>;
  /** the editor closed before the task came back: the mark is written into the saved note instead */
  markLater(index: number, title: string, taskId: string): Promise<void>;
  /** "Sending…" in the window's language */
  sendingLabel: string;
}

/** how many went and failed, and the tasks of the lines asked for that were already in Tasks (one per line, in order) */
export interface SendResult { sent: number; failed: number; already: string[] }

let seq = 0;

/**
 * sends these lines (numbers from 1), one task each, in the note's order; other lines are left. Answers how many went
 * and how many failed, and which of the lines were already in Tasks (so the window can say so rather than nothing).
 */
export async function sendLinesToTasks(view: EditorView, lines: readonly number[], deps: SendDeps): Promise<SendResult> {
  const { doc } = view.state;
  const already: string[] = [];
  const items = [...new Set(lines)].sort((x, y) => x - y).flatMap((n) => {
    if (n < 1 || n > doc.lines) return [];
    const l = doc.line(n);
    const c = readChecklistLine(l.text, n - 1);
    if (c?.taskId) { already.push(c.taskId); return []; }
    return c && c.title && !isSending(view.state, l.from, l.to) ? [{ c, token: `send${++seq}`, pos: l.to }] : [];
  });
  if (!items.length) return { sent: 0, failed: 0, already };
  view.dispatch({ effects: items.map((it) => startSending.of({ token: it.token, pos: it.pos, label: deps.sendingLabel })) });
  let sent = 0;
  let failed = 0;
  for (const it of items) {
    let task: { id: string };
    try {
      task = await deps.add(it.c.title, it.c.done);
    } catch {
      failed++;
      if (!closed.has(view)) view.dispatch({ effects: stopSending.of(it.token) });
      continue;
    }
    sent++;
    if (closed.has(view)) { await deps.markLater(it.c.index, it.c.title, task.id).catch(() => undefined); continue; }
    const { state } = view;
    // the line where it is now (the person may have typed above it); its words changed or it went: the same item by its words
    const pos = positionOf(state, it.token);
    const here = pos === null ? null : state.doc.lineAt(pos);
    const same = here ? readChecklistLine(here.text) : null;
    const line = here && same && !same.taskId && same.title === it.c.title
      ? here
      : (() => { const c = checklistLines(state.doc.toString()).find((x) => !x.taskId && x.title === it.c.title); return c ? state.doc.line(c.index + 1) : null; })();
    if (!line) { view.dispatch({ effects: stopSending.of(it.token) }); continue; }
    const end = line.from + line.text.replace(/[ \t]+$/, '').length;
    view.dispatch({ changes: { from: end, to: line.to, insert: taskMark(task.id) }, effects: stopSending.of(it.token), userEvent: 'input.task' });
  }
  return { sent, failed, already };
}
