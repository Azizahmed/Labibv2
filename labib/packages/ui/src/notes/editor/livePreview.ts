/**
 * Live preview (from the owner's gonote, src/editor/livePreview.ts): the note is Markdown, and its marks are hidden
 * everywhere but the line (or span) being edited, so it reads as a page and stays a plain file. Every line also picks
 * its own direction from its first letter: an Arabic line reads right to left beside an English one. A checklist line
 * offers Send to Tasks at its end, and a sent one shows In Tasks there (send.ts).
 */
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { StateEffect, StateField, RangeSetBuilder, type EditorState, type Range } from '@codemirror/state';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { editorConfig } from './config';
import { blockDir, firstStrongDir } from './dir';
import { TASK_MARK_RE } from '@labib/notes';
import { isSending } from './send';
import { BulletWidget, CalloutLabelWidget, CheckboxWidget, CodeHeaderWidget, FileWidget, HrWidget, ImageWidget, InTasksWidget, MathWidget, SendTaskWidget, TableWidget } from './widgets';

/* ------------------------------------------------------------------ direction (always on) */

function codeLines(state: EditorState, from: number, to: number): Set<number> {
  const lines = new Set<number>();
  syntaxTree(state).iterate({
    from, to,
    enter(node) {
      if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'MathBlock') {
        const a = state.doc.lineAt(node.from).number;
        const b = state.doc.lineAt(node.to).number;
        for (let i = a; i <= b; i++) lines.add(i);
        return false;
      }
      return undefined;
    },
  });
  return lines;
}

function tableRowDir(text: string): 'rtl' | 'ltr' | null {
  if (!/^\s*\|/.test(text)) return null;
  const first = text.trim().replace(/^\|/, '').split('|')[0] ?? '';
  if (/^[\s:-]+$/.test(first)) return null;
  return firstStrongDir(first);
}

const RTL_LINE = Decoration.line({ attributes: { dir: 'rtl' } });
const LTR_LINE = Decoration.line({ attributes: { dir: 'ltr' } });

function buildDirections(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const { state } = view;
  for (const { from, to } of view.visibleRanges) {
    const code = codeLines(state, from, to);
    let pos = from;
    while (pos <= to) {
      const line = state.doc.lineAt(pos);
      if (code.has(line.number)) builder.add(line.from, line.from, LTR_LINE);
      else {
        const dir = tableRowDir(line.text) ?? blockDir(line.text);
        if (dir === 'rtl') builder.add(line.from, line.from, RTL_LINE);
        else if (dir === 'ltr') builder.add(line.from, line.from, LTR_LINE);
      }
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

export const directionPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = buildDirections(view); }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.state) !== syntaxTree(u.startState)) this.decorations = buildDirections(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

/* ------------------------------------------------------------------ marks hidden in the lines */

const hide = Decoration.replace({});
const cls = (c: string) => Decoration.mark({ class: c });
const lineCls = (c: string) => Decoration.line({ class: c });

type Span = { from: number; to: number };
const activeRanges = (view: EditorView): Span[] => (view.hasFocus ? view.state.selection.ranges.map((r) => ({ from: r.from, to: r.to })) : []);
const touches = (ranges: Span[], from: number, to: number): boolean => ranges.some((r) => r.from <= to && r.to >= from);
function lineActive(view: EditorView, ranges: Span[], pos: number): boolean {
  const line = view.state.doc.lineAt(pos);
  return touches(ranges, line.from, line.to);
}
function listDepth(node: SyntaxNode): number {
  let d = 0;
  for (let p = node.parent; p; p = p.parent) if (p.name === 'BulletList' || p.name === 'OrderedList') d++;
  return Math.max(0, d - 1);
}

/** a link to one of the computer's files: the gateway's `/files/<id>` */
const FILE_HREF = /^\/files\/[^/?#\s]+/;

function buildPreview(view: EditorView): DecorationSet {
  const { state } = view;
  const ranges = activeRanges(view);
  const decos: Range<Decoration>[] = [];
  const { t } = state.facet(editorConfig);
  const doc = state.doc;

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from, to,
      enter(nodeRef) {
        const node = nodeRef.node;
        const name = node.name;
        switch (name) {
          case 'Table':
          case 'MathBlock':
            return false; // drawn by the block field
          case 'ATXHeading1': case 'ATXHeading2': case 'ATXHeading3': case 'ATXHeading4': case 'ATXHeading5': case 'ATXHeading6': {
            decos.push(lineCls(`cm-h cm-h${name.slice(-1)}`).range(doc.lineAt(node.from).from));
            if (!lineActive(view, ranges, node.from)) {
              const mark = node.getChild('HeaderMark');
              if (mark) decos.push(hide.range(mark.from, Math.min(mark.to + 1, node.to)));
            }
            return undefined;
          }
          case 'SetextHeading1': case 'SetextHeading2':
            decos.push(lineCls(`cm-h cm-h${name.slice(-1)}`).range(doc.lineAt(node.from).from));
            return undefined;
          case 'StrongEmphasis': case 'Emphasis': case 'Strikethrough': {
            decos.push(cls(name === 'StrongEmphasis' ? 'cm-strong' : name === 'Emphasis' ? 'cm-em' : 'cm-strike').range(node.from, node.to));
            if (!touches(ranges, node.from, node.to)) {
              for (let c = node.firstChild; c; c = c.nextSibling) if (c.name === 'EmphasisMark' || c.name === 'StrikethroughMark') decos.push(hide.range(c.from, c.to));
            }
            return undefined;
          }
          case 'InlineCode': {
            decos.push(cls('cm-inline-code').range(node.from, node.to));
            if (!touches(ranges, node.from, node.to)) {
              for (let c = node.firstChild; c; c = c.nextSibling) if (c.name === 'CodeMark') decos.push(hide.range(c.from, c.to));
            }
            return false;
          }
          case 'InlineMath': {
            if (!touches(ranges, node.from, node.to)) decos.push(Decoration.replace({ widget: new MathWidget(doc.sliceString(node.from + 1, node.to - 1), false, node.from) }).range(node.from, node.to));
            else decos.push(cls('cm-inline-code').range(node.from, node.to));
            return false;
          }
          case 'Link': {
            const url = node.getChild('URL');
            const marks = node.getChildren('LinkMark');
            const href = url ? doc.sliceString(url.from, url.to) : '';
            const textEnd = marks[1]?.from ?? node.to;
            if (FILE_HREF.test(href) && !touches(ranges, node.from, node.to)) {
              const label = doc.sliceString(node.from + 1, textEnd).replace(/^📎\s*/u, '');
              decos.push(Decoration.replace({ widget: new FileWidget(href, label) }).range(node.from, node.to));
              return false;
            }
            decos.push(Decoration.mark({ class: 'cm-link', attributes: { 'data-url': href } }).range(node.from + 1, textEnd));
            if (!touches(ranges, node.from, node.to) && marks.length >= 2) {
              decos.push(hide.range(node.from, node.from + 1));
              decos.push(hide.range(textEnd, node.to));
            }
            return false;
          }
          case 'Image': {
            if (!touches(ranges, node.from, node.to)) {
              const url = node.getChild('URL');
              const marks = node.getChildren('LinkMark');
              const alt = marks.length >= 2 ? doc.sliceString(marks[0]!.to, marks[1]!.from) : '';
              if (url) decos.push(Decoration.replace({ widget: new ImageWidget(doc.sliceString(url.from, url.to), alt, node.from) }).range(node.from, node.to));
            }
            return false;
          }
          case 'ListItem': {
            const mark = node.getChild('ListMark');
            const task = node.getChild('Task');
            const lineStart = doc.lineAt(node.from).from;
            if (mark && task) {
              const marker = task.getChild('TaskMarker');
              if (marker) {
                const ch = doc.sliceString(marker.from + 1, marker.from + 2);
                const done = ch !== ' ';
                if (/[-*+]/.test(doc.sliceString(mark.from, mark.to))) decos.push(hide.range(mark.from, Math.min(marker.from, mark.to + 1)));
                decos.push(Decoration.replace({ widget: new CheckboxWidget(done, marker.from) }).range(marker.from, marker.to));
                if (done) decos.push(lineCls('cm-task-done').range(lineStart));
                decos.push(lineCls('cm-task-line').range(lineStart));
                // Send to Tasks: a sent line's mark drawn as In Tasks (always: it is never typed by hand); an unsent one's button
                const line = doc.lineAt(marker.from);
                const sent = TASK_MARK_RE.exec(line.text);
                if (sent) decos.push(Decoration.replace({ widget: new InTasksWidget(sent[1]!) }).range(line.from + sent.index, line.from + sent.index + sent[0].length));
                else if (line.text.slice(marker.to - line.from).trim() && !isSending(state, line.from, line.to)) {
                  decos.push(Decoration.widget({ widget: new SendTaskWidget(line.number), side: 1 }).range(line.to));
                }
              }
            } else if (mark && /[-*+]/.test(doc.sliceString(mark.from, mark.to))) {
              decos.push(Decoration.replace({ widget: new BulletWidget(listDepth(node)) }).range(mark.from, mark.to));
            } else if (mark) {
              decos.push(cls('cm-list-number').range(mark.from, mark.to));
            }
            if (mark) decos.push(lineCls('cm-list-line').range(lineStart));
            return undefined;
          }
          case 'Blockquote': {
            const firstLine = doc.lineAt(node.from);
            const callout = /^\s*>\s*\[!([\w-]+)\]([+-]?)\s*(.*)$/.exec(firstLine.text);
            const kind = callout ? callout[1]!.toLowerCase() : null;
            const endLine = doc.lineAt(node.to).number;
            for (let n = firstLine.number; n <= endLine; n++) {
              const l = doc.line(n);
              decos.push(lineCls(kind ? `cm-callout cm-callout-${kind}${n === firstLine.number ? ' cm-callout-first' : ''}${n === endLine ? ' cm-callout-last' : ''}` : 'cm-quote').range(l.from));
            }
            if (callout && kind && !lineActive(view, ranges, firstLine.from)) {
              const at = firstLine.text.indexOf('[!');
              const end = firstLine.text.indexOf(']', at) + 1 + callout[2]!.length;
              const named = t(`labib.notes.callout.${kind}`);
              const label = callout[3] ? '' : named.startsWith('labib.') ? kind : named;
              decos.push(Decoration.replace({ widget: new CalloutLabelWidget(kind, label) }).range(firstLine.from + at, firstLine.from + end));
            }
            return undefined;
          }
          case 'QuoteMark': {
            if (!lineActive(view, ranges, node.from)) {
              const next = doc.sliceString(node.to, node.to + 1);
              decos.push(hide.range(node.from, node.to + (next === ' ' ? 1 : 0)));
            }
            return undefined;
          }
          case 'HorizontalRule': {
            if (!lineActive(view, ranges, node.from)) decos.push(Decoration.replace({ widget: new HrWidget() }).range(node.from, node.to));
            return undefined;
          }
          case 'FencedCode': {
            const info = node.getChild('CodeInfo');
            const lang = info ? doc.sliceString(info.from, info.to).trim().toLowerCase() : '';
            if (lang === 'math' && !touches(ranges, node.from, node.to)) return false;
            const first = doc.lineAt(node.from);
            const last = doc.lineAt(node.to);
            for (let n = first.number; n <= last.number; n++) {
              decos.push(lineCls(`cm-codeblock${n === first.number ? ' cm-codeblock-first' : ''}${n === last.number ? ' cm-codeblock-last' : ''}`).range(doc.line(n).from));
            }
            if (!touches(ranges, node.from, node.to)) {
              const textNode = node.getChild('CodeText');
              const code = textNode ? doc.sliceString(textNode.from, textNode.to) : '';
              decos.push(Decoration.replace({ widget: new CodeHeaderWidget(lang, code) }).range(first.from, first.to));
              if (last.number !== first.number && /^\s*(`{3,}|~{3,})\s*$/.test(last.text)) decos.push(hide.range(last.from, last.to));
            }
            return false;
          }
        }
        return undefined;
      },
    });
  }
  return Decoration.set(decos, true);
}

export const livePreviewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = buildPreview(view); }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || syntaxTree(u.state) !== syntaxTree(u.startState)) this.decorations = buildPreview(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

/* ------------------------------------------------------------------ blocks drawn whole (tables, math) */

const refreshBlocks = StateEffect.define<null>();
const focusEffect = StateEffect.define<boolean>();

function buildBlocks(state: EditorState, focused: boolean): DecorationSet {
  const tree = ensureSyntaxTree(state, state.doc.length, 150) ?? syntaxTree(state);
  const sel = focused ? state.selection.ranges : [];
  const inside = (from: number, to: number) => sel.some((r) => r.from <= to && r.to >= from);
  const decos: Range<Decoration>[] = [];
  const doc = state.doc;
  for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
    if (node.name === 'Table') {
      const from = doc.lineAt(node.from).from;
      const to = doc.lineAt(node.to).to;
      if (!inside(from, to)) decos.push(Decoration.replace({ widget: new TableWidget(doc.sliceString(from, to), from), block: true }).range(from, to));
    } else if (node.name === 'MathBlock') {
      if (!inside(node.from, node.to)) {
        const src = doc.sliceString(node.from, node.to).replace(/^\s*\$\$\s*\n?/, '').replace(/\n?\s*\$\$\s*$/, '');
        decos.push(Decoration.replace({ widget: new MathWidget(src, true, node.from), block: true }).range(node.from, node.to));
      }
    } else if (node.name === 'FencedCode') {
      const info = node.getChild('CodeInfo');
      const lang = info ? doc.sliceString(info.from, info.to).trim().toLowerCase() : '';
      if (lang === 'math' && !inside(node.from, node.to)) {
        const text = node.getChild('CodeText');
        decos.push(Decoration.replace({ widget: new MathWidget(text ? doc.sliceString(text.from, text.to) : '', true, node.from), block: true }).range(doc.lineAt(node.from).from, doc.lineAt(node.to).to));
      }
    }
  }
  return Decoration.set(decos, true);
}

export const blockField = StateField.define<{ decos: DecorationSet; focused: boolean }>({
  create: (state) => ({ decos: buildBlocks(state, false), focused: false }),
  update(value, tr) {
    let focused = value.focused;
    for (const e of tr.effects) if (e.is(focusEffect)) focused = e.value;
    if (tr.docChanged || tr.selection || focused !== value.focused || tr.effects.some((e) => e.is(refreshBlocks))) return { decos: buildBlocks(tr.state, focused), focused };
    return value;
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
});

/** tells the block field about focus: a drawn block shows its Markdown only while it is being edited */
export const focusTracker = EditorView.focusChangeEffect.of((_state, focusing) => focusEffect.of(focusing));

/** draws the blocks again once the parser finishes in the background */
export const blockRefresher = ViewPlugin.fromClass(
  class {
    update(u: ViewUpdate) {
      if (!u.docChanged && syntaxTree(u.state) !== syntaxTree(u.startState)) {
        const view = u.view;
        queueMicrotask(() => view.dispatch({ effects: refreshBlocks.of(null) }));
      }
    }
  },
);
