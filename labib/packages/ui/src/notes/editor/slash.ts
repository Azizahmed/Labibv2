/**
 * The slash menu (from the owner's gonote, src/editor/complete.ts): `/` at the start of a line (or after a space) lists
 * the blocks a note can hold, in three sections, filtered as the person types in English or Arabic. Ask AI, a picture
 * and a file run the window's own action; the rest write their Markdown where the `/` was.
 */
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { currentCompletions } from '@codemirror/autocomplete';
import type { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { editorConfig } from './config';
import { iconSvg, type IconName } from './icons';
import { newTableMarkdown } from './table';

type Section = 'ai' | 'text' | 'insert';

export interface SlashItem {
  key: string;
  section: Section;
  icon: IconName;
  /** what it is in Markdown (or its shortcut), shown at the row's end */
  hint?: string;
  /** words it is found by besides its name, in both languages */
  keywords: string;
  insert?: string;
  /** the cursor's place from the start of the inserted text; the end without it */
  cursor?: number;
  run?: 'ai' | 'table' | 'image' | 'file';
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export const SLASH_ITEMS: readonly SlashItem[] = [
  { key: 'askAi', section: 'ai', icon: 'sparkles', hint: isMac ? '⌘J' : 'Ctrl+J', keywords: 'ai ask write summarize rewrite bot ذكاء اسأل اكتب لخص وكيل', run: 'ai' },
  { key: 'heading1', section: 'text', icon: 'heading', hint: '#', keywords: 'h1 title heading عنوان', insert: '# ' },
  { key: 'heading2', section: 'text', icon: 'heading', hint: '##', keywords: 'h2 heading عنوان', insert: '## ' },
  { key: 'heading3', section: 'text', icon: 'heading', hint: '###', keywords: 'h3 heading عنوان', insert: '### ' },
  { key: 'bulletList', section: 'text', icon: 'list', hint: '-', keywords: 'list bullet ul قائمة نقطية', insert: '- ' },
  { key: 'numberedList', section: 'text', icon: 'listOrdered', hint: '1.', keywords: 'list ordered ol numbered قائمة مرقمة', insert: '1. ' },
  { key: 'checklist', section: 'text', icon: 'checklist', hint: '[ ]', keywords: 'todo task checkbox checklist مهمة مهام', insert: '- [ ] ' },
  { key: 'quote', section: 'text', icon: 'quote', hint: '>', keywords: 'quote blockquote اقتباس', insert: '> ' },
  { key: 'callout', section: 'text', icon: 'bulb', hint: '[!note]', keywords: 'callout note tip warning danger تنبيه ملاحظة', insert: '> [!note] ' },
  { key: 'table', section: 'insert', icon: 'table', keywords: 'table grid جدول', run: 'table' },
  { key: 'image', section: 'insert', icon: 'image', keywords: 'image photo picture صورة', run: 'image' },
  { key: 'attach', section: 'insert', icon: 'paperclip', keywords: 'attach file upload pdf ملف إرفاق ارفاق', run: 'file' },
  { key: 'codeBlock', section: 'insert', icon: 'code', hint: '```', keywords: 'code fence شيفرة كود', insert: '```\n\n```', cursor: 4 },
  { key: 'math', section: 'insert', icon: 'sigma', hint: '$$', keywords: 'math latex katex equation formula معادلة رياضيات', insert: '$$\n\n$$', cursor: 3 },
  { key: 'divider', section: 'insert', icon: 'minus', hint: '---', keywords: 'hr divider rule line فاصل خط', insert: '---\n' },
];

const SECTION_RANK: Record<Section, number> = { ai: 0, text: 1, insert: 2 };

/** the items a query keeps: by the name in the window's language, or by any keyword's start */
export function filterSlash(query: string, name: (it: SlashItem) => string): SlashItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...SLASH_ITEMS];
  return SLASH_ITEMS.filter((it) => name(it).toLowerCase().includes(q) || it.keywords.split(' ').some((k) => k.startsWith(q)));
}

/** what a slash-menu row carries for drawing: its icon and hint */
interface SlashCompletion extends Completion { slashIcon: IconName; slashHint?: string }

export function slashCompletion(ctx: CompletionContext): CompletionResult | null {
  const m = ctx.matchBefore(/(?:^|\s)\/[\p{L}\p{N}]*$/u);
  if (!m) return null;
  const slash = m.from + m.text.indexOf('/');
  const line = ctx.state.doc.lineAt(ctx.pos);
  // only at the start of a block, unless asked for
  if (!ctx.explicit && line.text.slice(0, slash - line.from).trim() !== '') return null;
  const cfg = ctx.state.facet(editorConfig);
  const name = (it: SlashItem) => cfg.t(`labib.notes.slash.${it.key}`);
  const sections = Object.fromEntries((['ai', 'text', 'insert'] as Section[]).map((k) => [k, { name: cfg.t(`labib.notes.slash.${k}`), rank: SECTION_RANK[k] }]));
  const q = m.text.slice(m.text.indexOf('/') + 1);
  const options: SlashCompletion[] = filterSlash(q, name).map((it) => ({
    label: name(it),
    type: 'slash',
    section: sections[it.section]!,
    slashIcon: it.icon,
    ...(it.hint ? { slashHint: it.hint } : {}),
    apply: (view: EditorView, _c: Completion, _from: number, to: number) => applySlash(view, it, slash, to),
  }));
  return { from: slash, options, filter: false };
}

/** writes (or runs) one item where the `/…` was */
export function applySlash(view: EditorView, it: SlashItem, slash: number, to: number): void {
  const cfg = view.state.facet(editorConfig);
  if (it.run === 'ai' || it.run === 'image' || it.run === 'file') {
    view.dispatch({ changes: { from: slash, to, insert: '' } });
    if (it.run === 'ai') cfg.askAi(view, '');
    else cfg.attach(view, it.run);
    return;
  }
  if (it.run === 'table') {
    const doc = view.state.doc;
    const line = doc.lineAt(slash);
    const before = doc.sliceString(line.from, slash).trim() ? '\n\n' : line.number > 1 && doc.line(line.number - 1).text.trim() ? '\n' : '';
    const table = before + newTableMarkdown((n) => cfg.t('labib.notes.table.col', { n }));
    const after = to < doc.length && doc.sliceString(to, to + 1) === '\n' ? '' : '\n';
    // the cursor in the first empty cell: the person types into it, and the table is drawn once they leave it
    const firstCell = table.indexOf('|   ') + 2;
    view.dispatch({ changes: { from: slash, to, insert: table + after }, selection: { anchor: slash + firstCell }, userEvent: 'input.table' });
    return;
  }
  const insert = it.insert ?? '';
  view.dispatch({ changes: { from: slash, to, insert }, selection: { anchor: slash + (it.cursor ?? insert.length) } });
}

/** the icon and the hint on each row of the menu */
export const slashOptionRender = [
  {
    position: 20,
    render: (c: Completion) => {
      const icon = (c as SlashCompletion).slashIcon;
      if (!icon) return null;
      return Object.assign(document.createElement('span'), { className: 'cm-slash-icon', innerHTML: iconSvg(icon, 17) });
    },
  },
  {
    position: 90,
    render: (c: Completion) => {
      const hint = (c as SlashCompletion).slashHint;
      if (!hint) return null;
      return Object.assign(document.createElement('span'), { className: 'cm-slash-hint', textContent: hint, dir: 'ltr' });
    },
  },
];

/** the slash menu has its own larger look */
export function slashTooltipClass(state: EditorState): string {
  return currentCompletions(state)[0]?.type === 'slash' ? 'cm-slash-menu' : '';
}
