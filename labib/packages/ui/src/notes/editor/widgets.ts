/**
 * What the editor draws in place of Markdown's marks while the cursor is elsewhere (from the owner's gonote,
 * src/editor/widgets.ts and imageWidget.ts): checkboxes that tick, bullets, rules, callout labels, a code block's
 * language and Copy, math (KaTeX, loaded on first use), pictures, attached files and tables. Plain DOM, outside React.
 */
import { WidgetType, type EditorView } from '@codemirror/view';
import { editorConfig } from './config';
import { CALLOUT_ICON, iconSvg } from './icons';
import { firstStrongDir } from './dir';
import { inlineHtml, parseTable } from './table';

/** a click on a drawn block puts the cursor inside it, so its Markdown can be edited */
function editOnClick(el: HTMLElement, view: EditorView, pos: number): void {
  el.addEventListener('mousedown', (e) => {
    if ((e.target as HTMLElement).closest('a,button,input')) return;
    e.preventDefault();
    view.dispatch({ selection: { anchor: pos }, scrollIntoView: false });
    view.focus();
  });
}

export class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean, readonly pos: number) { super(); }
  eq(o: CheckboxWidget): boolean { return o.checked === this.checked && o.pos === this.pos; }
  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('span');
    box.className = `cm-checkbox${this.checked ? ' cm-checkbox-done' : ''}`;
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-checked', String(this.checked));
    if (this.checked) box.innerHTML = iconSvg('check', 11);
    box.addEventListener('mousedown', (e) => {
      e.preventDefault();
      // `[ ]` ⇄ `[x]`, at the marker's own place in the text
      view.dispatch({ changes: { from: this.pos + 1, to: this.pos + 2, insert: this.checked ? ' ' : 'x' }, userEvent: 'input.toggle' });
    });
    return box;
  }
  ignoreEvent(): boolean { return true; }
}

/**
 * Send to Tasks at a checklist line's end: a small button the line shows while the pointer is over it (or the cursor is
 * in it). It sends that line, or every checklist line of the selection when the line is part of one.
 */
export class SendTaskWidget extends WidgetType {
  constructor(readonly line: number) { super(); }
  eq(o: SendTaskWidget): boolean { return o.line === this.line; }
  toDOM(view: EditorView): HTMLElement {
    const cfg = view.state.facet(editorConfig);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm-send-task';
    const label = cfg.t('labib.notes.sendToTasks');
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = `${iconSvg('listPlus', 13)}<span>${escapeHtml(label)}</span>`;
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => {
      e.preventDefault();
      const line = view.state.doc.line(Math.min(this.line, view.state.doc.lines));
      const sel = view.state.selection.main;
      // a selection over several lines that takes this one in: each of its lines
      const lines = !sel.empty && sel.from <= line.to && sel.to >= line.from ? rangeLines(view, sel.from, sel.to) : [this.line];
      cfg.sendToTasks(view, lines);
    });
    return b;
  }
  ignoreEvent(): boolean { return true; }
}

const rangeLines = (view: EditorView, from: number, to: number): number[] => {
  const a = view.state.doc.lineAt(from).number;
  const b = view.state.doc.lineAt(to).number;
  return Array.from({ length: b - a + 1 }, (_x, i) => a + i);
};

/** a sent line's mark (`<!-- task:<id> -->`, drawn): In Tasks, which opens the task */
export class InTasksWidget extends WidgetType {
  constructor(readonly taskId: string) { super(); }
  eq(o: InTasksWidget): boolean { return o.taskId === this.taskId; }
  toDOM(view: EditorView): HTMLElement {
    const cfg = view.state.facet(editorConfig);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm-in-tasks';
    b.dataset.task = this.taskId;
    b.innerHTML = `${iconSvg('listChecks', 12)}<span>${escapeHtml(cfg.t('labib.notes.inTasks'))}</span>`;
    b.title = cfg.t('labib.notes.openTask');
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => { e.preventDefault(); cfg.openTask(this.taskId); });
    return b;
  }
  ignoreEvent(): boolean { return true; }
}

const escapeHtml = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class BulletWidget extends WidgetType {
  constructor(readonly depth: number) { super(); }
  eq(o: BulletWidget): boolean { return o.depth === this.depth; }
  toDOM(): HTMLElement {
    const s = document.createElement('span');
    s.className = 'cm-bullet';
    s.textContent = this.depth % 3 === 0 ? '•' : this.depth % 3 === 1 ? '◦' : '▪';
    return s;
  }
}

export class HrWidget extends WidgetType {
  eq(): boolean { return true; }
  toDOM(): HTMLElement {
    const s = document.createElement('span');
    s.className = 'cm-hr';
    return s;
  }
}

export class CalloutLabelWidget extends WidgetType {
  constructor(readonly kind: string, readonly label: string) { super(); }
  eq(o: CalloutLabelWidget): boolean { return o.kind === this.kind && o.label === this.label; }
  toDOM(): HTMLElement {
    const s = document.createElement('span');
    s.className = 'cm-callout-label';
    s.innerHTML = `<span class="cm-callout-icon">${iconSvg(CALLOUT_ICON[this.kind] ?? 'pencil', 15)}</span>`;
    if (this.label) {
      const t = document.createElement('span');
      t.textContent = this.label;
      s.appendChild(t);
    }
    return s;
  }
}

export class CodeHeaderWidget extends WidgetType {
  constructor(readonly lang: string, readonly code: string) { super(); }
  eq(o: CodeHeaderWidget): boolean { return o.lang === this.lang && o.code === this.code; }
  toDOM(view: EditorView): HTMLElement {
    const { t } = view.state.facet(editorConfig);
    const s = document.createElement('span');
    s.className = 'cm-code-header';
    const l = document.createElement('span');
    l.textContent = this.lang || 'text';
    const b = document.createElement('button');
    b.className = 'cm-code-copy';
    b.type = 'button';
    b.textContent = t('labib.notes.copy');
    b.onmousedown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      void navigator.clipboard?.writeText(this.code);
      b.textContent = t('labib.notes.copied');
      setTimeout(() => { b.textContent = t('labib.notes.copy'); }, 1200);
    };
    s.append(l, b);
    return s;
  }
  ignoreEvent(): boolean { return true; }
}

let katexLoad: Promise<typeof import('katex')> | null = null;
function loadKatex(): Promise<typeof import('katex')> {
  if (!katexLoad) {
    katexLoad = import('katex');
    void import('katex/dist/katex.min.css').catch(() => undefined);
  }
  return katexLoad;
}

export class MathWidget extends WidgetType {
  constructor(readonly tex: string, readonly display: boolean, readonly from: number) { super(); }
  eq(o: MathWidget): boolean { return o.tex === this.tex && o.display === this.display && o.from === this.from; }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement(this.display ? 'div' : 'span');
    el.className = this.display ? 'cm-math-block' : 'cm-math-inline';
    el.dir = 'ltr';
    el.textContent = this.tex;
    void loadKatex().then((k) => {
      try { k.default.render(this.tex, el, { displayMode: this.display, throwOnError: false }); } catch { /* left as text */ }
    }, () => undefined);
    if (this.display) editOnClick(el, view, this.from);
    return el;
  }
  ignoreEvent(): boolean { return !this.display; }
}

/** a picture's width and side, kept in its alt text as gonote (and Obsidian) keep it: `![Board|320|center](…)` */
export function parseImageAlt(alt: string): { text: string; width: number | null; align: 'left' | 'center' | 'right' | null } {
  const [text, ...rest] = alt.split('|');
  let width: number | null = null;
  let align: 'left' | 'center' | 'right' | null = null;
  for (const raw of rest) {
    const tok = raw.trim();
    const size = /^(\d{1,5})(?:x\d{1,5})?$/.exec(tok);
    if (size && width === null) width = Number(size[1]);
    else if ((tok === 'left' || tok === 'center' || tok === 'right') && align === null) align = tok;
  }
  return { text: text ?? '', width, align };
}

export class ImageWidget extends WidgetType {
  constructor(readonly src: string, readonly alt: string, readonly from: number) { super(); }
  eq(o: ImageWidget): boolean { return o.src === this.src && o.alt === this.alt && o.from === this.from; }
  toDOM(view: EditorView): HTMLElement {
    const { fileUrl } = view.state.facet(editorConfig);
    const a = parseImageAlt(this.alt);
    const wrap = document.createElement('span');
    wrap.className = `cm-image${a.align ? ` cm-image-${a.align}` : ''}`;
    const img = document.createElement('img');
    img.alt = a.text;
    img.draggable = false;
    img.loading = 'lazy';
    if (a.width) img.style.width = `${a.width}px`;
    const url = fileUrl(this.src);
    if (url) img.src = url;
    wrap.appendChild(img);
    editOnClick(wrap, view, this.from);
    return wrap;
  }
  ignoreEvent(): boolean { return false; }
}

/** a file attached to the note (`[📎 name](/files/<id>)`): a chip that opens it */
export class FileWidget extends WidgetType {
  constructor(readonly href: string, readonly name: string) { super(); }
  eq(o: FileWidget): boolean { return o.href === this.href && o.name === this.name; }
  toDOM(view: EditorView): HTMLElement {
    const { openLink, t } = view.state.facet(editorConfig);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm-file';
    b.title = t('labib.notes.openFile');
    b.innerHTML = iconSvg('paperclip', 14);
    const n = document.createElement('span');
    n.textContent = this.name;
    n.dir = 'auto';
    b.appendChild(n);
    b.onmousedown = (e) => { e.preventDefault(); openLink(this.href); };
    return b;
  }
  ignoreEvent(): boolean { return true; }
}

export class TableWidget extends WidgetType {
  constructor(readonly source: string, readonly from: number) { super(); }
  eq(o: TableWidget): boolean { return o.source === this.source && o.from === this.from; }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-table-wrap';
    const data = parseTable(this.source);
    if (!data) { wrap.textContent = this.source; return wrap; }
    const table = document.createElement('table');
    table.className = 'cm-table';
    // the table reads in the direction of its first header cell with words
    const dir = firstStrongDir(data.head.join(' ')) ?? firstStrongDir(data.rows.flat().join(' '));
    if (dir) table.dir = dir;
    const cell = (tag: 'th' | 'td', text: string, i: number) => {
      const c = document.createElement(tag);
      c.innerHTML = inlineHtml(text);
      c.dir = 'auto';
      const al = data.align[i];
      if (al) c.style.textAlign = al === 'center' ? 'center' : al === 'right' ? 'end' : 'start';
      return c;
    };
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    data.head.forEach((h, i) => hr.appendChild(cell('th', h, i)));
    thead.appendChild(hr);
    const tbody = document.createElement('tbody');
    for (const row of data.rows) {
      const tr = document.createElement('tr');
      row.forEach((c, i) => tr.appendChild(cell('td', c, i)));
      tbody.appendChild(tr);
    }
    table.append(thead, tbody);
    wrap.appendChild(table);
    editOnClick(wrap, view, this.from);
    return wrap;
  }
  ignoreEvent(): boolean { return false; }
}
