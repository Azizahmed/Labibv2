/**
 * The bottom toolbar's and the keyboard's formatting, as changes to the Markdown: wrapping the selection (or the word
 * at the cursor) in `**`, `*`, `~~` or a backtick, and turning lines into a heading, a list, a checklist or a quote (or
 * back). Each one is a function of the editor's state, so the tests run it without a window.
 */
import { EditorSelection, type EditorState, type TransactionSpec } from '@codemirror/state';

export type Wrap = 'bold' | 'italic' | 'strike' | 'code';
export const WRAP_MARK: Record<Wrap, string> = { bold: '**', italic: '*', strike: '~~', code: '`' };

export type LineKind = 'heading' | 'bullet' | 'numbered' | 'checklist' | 'quote';

/** a line's own marks at its start (heading, list, checkbox, quote), after its indent */
const LINE_MARK = /^(\s*)(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX/]\]\s+|[-*+]\s+|\d+[.)]\s+)?/;

const prefixOf = (kind: LineKind, n: number): string =>
  kind === 'heading' ? '## ' : kind === 'bullet' ? '- ' : kind === 'numbered' ? `${n}. ` : kind === 'checklist' ? '- [ ] ' : '> ';

const isKind = (mark: string, kind: LineKind): boolean =>
  kind === 'heading' ? /^#{1,6}\s/.test(mark)
    : kind === 'checklist' ? /^[-*+]\s+\[[ xX/]\]/.test(mark)
      : kind === 'bullet' ? /^[-*+]\s/.test(mark) && !/\[[ xX/]\]/.test(mark)
        : kind === 'numbered' ? /^\d+[.)]\s/.test(mark)
          : /^>/.test(mark);

/** wraps each selection in the mark, or takes it off when it is there already; an empty one takes the word at the cursor */
export function toggleWrap(state: EditorState, kind: Wrap): TransactionSpec {
  const mark = WRAP_MARK[kind];
  const n = mark.length;
  return state.changeByRange((r) => {
    let { from, to } = r;
    if (from === to) {
      const word = state.wordAt(from);
      if (word) ({ from, to } = word);
    }
    const before = state.sliceDoc(Math.max(0, from - n), from);
    const after = state.sliceDoc(to, to + n);
    // `**` must not read `*`'s italic as bold's half: only an exact mark around the text counts
    const exact = before === mark && after === mark && !(kind === 'italic' && (state.sliceDoc(from - 2, from) === '**' || state.sliceDoc(to, to + 2) === '**'));
    if (exact) {
      return { changes: [{ from: from - n, to: from }, { from: to, to: to + n }], range: EditorSelection.range(from - n, to - n) };
    }
    if (from === to) return { changes: { from, insert: mark + mark }, range: EditorSelection.cursor(from + n) };
    return { changes: [{ from, insert: mark }, { from: to, insert: mark }], range: EditorSelection.range(from + n, to + n) };
  });
}

/** makes the selected lines that kind, or plain lines again when every one already is */
export function toggleLines(state: EditorState, kind: LineKind): TransactionSpec {
  const lines = new Map<number, { from: number; text: string }>();
  for (const r of state.selection.ranges) {
    for (let n = state.doc.lineAt(r.from).number; n <= state.doc.lineAt(r.to).number; n++) {
      const l = state.doc.line(n);
      lines.set(n, { from: l.from, text: l.text });
    }
  }
  const all = [...lines.values()];
  const already = all.every((l) => isKind(LINE_MARK.exec(l.text)?.[2] ?? '', kind));
  let count = 0;
  const changes = all.map((l) => {
    const m = LINE_MARK.exec(l.text)!;
    const indent = m[1] ?? '';
    const mark = m[2] ?? '';
    const from = l.from + indent.length;
    return { from, to: from + mark.length, insert: already ? '' : prefixOf(kind, ++count) };
  });
  return { changes, userEvent: 'input.format' };
}

/** a link around the selection (`[text](https://)`), the address selected so it is typed over */
export function insertLink(state: EditorState): TransactionSpec {
  const r = state.selection.main;
  const text = state.sliceDoc(r.from, r.to);
  const insert = `[${text}](https://)`;
  const urlFrom = r.from + text.length + 3;
  return { changes: { from: r.from, to: r.to, insert }, selection: EditorSelection.range(urlFrom, urlFrom + 'https://'.length) };
}

/** Markdown for a file the person added: a picture shows, any other file is a chip that opens it */
export function markdownForFile(f: { url: string; name: string; mimeType: string }): string {
  const name = f.name.replace(/[[\]|]/g, ' ').trim() || 'file';
  return f.mimeType.startsWith('image/') ? `![${name}](${f.url})` : `[📎 ${name}](${f.url})`;
}
