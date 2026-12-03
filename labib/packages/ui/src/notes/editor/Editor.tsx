/**
 * The note's editor (from the owner's gonote, src/editor/Editor.tsx, without its live sync): CodeMirror 6 on the
 * note's Markdown, with live preview, a direction for every line, the slash menu, lists that continue on Enter, and
 * pictures or files added by paste or drop. It owns its text while it is open: `doc` is read when a note opens, and
 * again only when `docKey` changes (the note changed on another device while nothing was typed here).
 */
import { useEffect, useRef } from 'react';
import { EditorView, keymap, drawSelection, dropCursor, placeholder as placeholderExt } from '@codemirror/view';
import { EditorState, type Extension } from '@codemirror/state';
import { markdown, markdownLanguage, markdownKeymap } from '@codemirror/lang-markdown';
import { syntaxHighlighting, HighlightStyle, indentOnInput } from '@codemirror/language';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { tags as tg } from '@lezer/highlight';
import { markdownExtensions } from './markdown';
import { blockField, blockRefresher, directionPlugin, focusTracker, livePreviewPlugin } from './livePreview';
import { slashCompletion, slashOptionRender, slashTooltipClass } from './slash';
import { editorConfig, type NotesEditorConfig } from './config';
import { insertLink, toggleWrap } from './commands';
import { selectedLines, sendingField, sendLifecycle, taskMarkAtoms } from './send';

const highlight = HighlightStyle.define([
  { tag: tg.heading, fontWeight: '650' },
  { tag: tg.strong, fontWeight: '650' },
  { tag: tg.emphasis, fontStyle: 'italic' },
  { tag: tg.strikethrough, textDecoration: 'line-through' },
  { tag: tg.link, color: 'var(--ab-accent)' },
  { tag: tg.url, color: 'var(--ab-muted)' },
  { tag: [tg.processingInstruction, tg.meta, tg.contentSeparator], color: 'var(--ab-muted)' },
  { tag: tg.monospace, fontFamily: 'var(--ab-font-mono, ui-monospace, monospace)' },
  { tag: tg.quote, color: 'var(--ab-fg-2, var(--ab-fg))' },
]);

export interface NoteEditorProps {
  /** the note's text when it opens (and when `docKey` changes) */
  doc: string;
  /** changes when the text must be read again from `doc` */
  docKey: string;
  config: NotesEditorConfig;
  placeholder: string;
  label: string;
  onChange: (text: string) => void;
  /** the view, for the toolbar (null when it closes) */
  onView?: (view: EditorView | null) => void;
}

/** files dropped or pasted into the note: each uploaded and written where the cursor was */
function fileHandlers(cfg: () => NotesEditorConfig & { addFiles: (view: EditorView, files: File[], at: number) => void }): Extension {
  return EditorView.domEventHandlers({
    paste(e, view) {
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return false;
      e.preventDefault();
      cfg().addFiles(view, files, view.state.selection.main.from);
      return true;
    },
    drop(e, view) {
      const files = [...(e.dataTransfer?.files ?? [])];
      if (!files.length) return false;
      e.preventDefault();
      const at = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.from;
      cfg().addFiles(view, files, at);
      return true;
    },
    mousedown(e, view) {
      // a link opens with Ctrl/⌘, or at once while the note isn't being edited
      const link = (e.target as HTMLElement).closest('.cm-link') as HTMLElement | null;
      if (link?.dataset.url && (e.metaKey || e.ctrlKey || !view.hasFocus)) {
        e.preventDefault();
        cfg().openLink(link.dataset.url);
        return true;
      }
      return false;
    },
  });
}

export function NoteEditor(props: NoteEditorProps & { addFiles: (view: EditorView, files: File[], at: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    if (!host.current) return;
    const cfg: NotesEditorConfig = {
      t: (k, p) => latest.current.config.t(k, p),
      fileUrl: (s) => latest.current.config.fileUrl(s),
      openLink: (h) => latest.current.config.openLink(h),
      askAi: (v, sel) => latest.current.config.askAi(v, sel),
      attach: (v, kind) => latest.current.config.attach(v, kind),
      sendToTasks: (v, lines) => latest.current.config.sendToTasks(v, lines),
      openTask: (id) => latest.current.config.openTask(id),
    };
    const askAi = (view: EditorView) => {
      const r = view.state.selection.main;
      cfg.askAi(view, view.state.sliceDoc(r.from, r.to));
      return true;
    };
    const extensions: Extension[] = [
      editorConfig.of(cfg),
      markdown({ base: markdownLanguage, extensions: markdownExtensions, addKeymap: true }),
      syntaxHighlighting(highlight),
      history(),
      drawSelection(),
      dropCursor(),
      highlightSelectionMatches(),
      indentOnInput(),
      closeBrackets(),
      EditorView.lineWrapping,
      EditorView.perLineTextDirection.of(true),
      EditorView.contentAttributes.of({ spellcheck: 'true', 'aria-label': latest.current.label, dir: 'auto' }),
      placeholderExt(latest.current.placeholder),
      directionPlugin,
      livePreviewPlugin,
      blockField,
      blockRefresher,
      focusTracker,
      sendingField,
      sendLifecycle,
      taskMarkAtoms,
      autocompletion({ override: [slashCompletion], icons: false, addToOptions: slashOptionRender, tooltipClass: slashTooltipClass, closeOnBlur: true }),
      fileHandlers(() => ({ ...cfg, addFiles: (v, f, at) => latest.current.addFiles(v, f, at) })),
      keymap.of([
        { key: 'Mod-b', run: (v) => { v.dispatch(toggleWrap(v.state, 'bold')); return true; } },
        { key: 'Mod-i', run: (v) => { v.dispatch(toggleWrap(v.state, 'italic')); return true; } },
        { key: 'Mod-e', run: (v) => { v.dispatch(toggleWrap(v.state, 'code')); return true; } },
        { key: 'Mod-Shift-x', run: (v) => { v.dispatch(toggleWrap(v.state, 'strike')); return true; } },
        { key: 'Mod-k', run: (v) => { v.dispatch(insertLink(v.state)); return true; } },
        { key: 'Mod-j', run: askAi },
        // Send to Tasks: the checklist lines the cursor or the selection is on
        { key: 'Mod-Shift-Enter', run: (v) => { cfg.sendToTasks(v, selectedLines(v.state)); return true; } },
        ...closeBracketsKeymap, ...markdownKeymap, ...completionKeymap, ...searchKeymap, ...historyKeymap, indentWithTab, ...defaultKeymap,
      ]),
      // what the person (or a toolbar button) changed; text read again from the computer isn't a change to save
      EditorView.updateListener.of((u) => {
        if (u.docChanged && !u.transactions.some((tr) => tr.isUserEvent('remote'))) latest.current.onChange(u.state.doc.toString());
      }),
    ];
    const view = new EditorView({ state: EditorState.create({ doc: latest.current.doc, extensions }), parent: host.current });
    viewRef.current = view;
    latest.current.onView?.(view);
    return () => {
      latest.current.onView?.(null);
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // the note's text read again: the same note changed on another device while nothing was typed here
  const firstKey = useRef(props.docKey);
  useEffect(() => {
    if (props.docKey === firstKey.current) return;
    firstKey.current = props.docKey;
    const view = viewRef.current;
    if (!view || view.state.doc.toString() === props.doc) return;
    const head = Math.min(view.state.selection.main.head, props.doc.length);
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: props.doc }, selection: { anchor: head }, userEvent: 'remote' });
  }, [props.docKey, props.doc]);

  return <div ref={host} className="lb-notes-editor" />;
}
