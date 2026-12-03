/**
 * What the editor's widgets take from the window, as one CodeMirror facet: the words they show (in the window's
 * language), where a note's picture or file is fetched from (the computer's `/files/<id>`, through the app's own
 * tokened address), and what a click on a link, Ask AI, Attach, Send to Tasks or an In Tasks mark does.
 */
import { Facet } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

export interface NotesEditorConfig {
  /** a word of the window's language (`t()`) */
  t: (key: string, params?: Record<string, string | number>) => string;
  /** the address a picture in the note is drawn from ('' when it can't be) */
  fileUrl: (src: string) => string;
  /** opens a link of the note: a web address in the browser, a file of the computer in its own app */
  openLink: (href: string) => void;
  /** Ask AI, from the slash menu or Ctrl+J: the selection's text (or none) */
  askAi: (view: EditorView, selection: string) => void;
  /** a picture (`image`) or any file (`file`) to add where the cursor is */
  attach: (view: EditorView, kind: 'image' | 'file') => void;
  /** Send to Tasks: these checklist lines (numbers from 1) each made into a task of the person's (send.ts) */
  sendToTasks: (view: EditorView, lines: number[]) => void;
  /** a sent line's In Tasks mark: the task, on the Tasks tab */
  openTask: (taskId: string) => void;
}

export const editorConfig = Facet.define<NotesEditorConfig, NotesEditorConfig>({
  combine: (v) => v[0] ?? { t: (k) => k, fileUrl: () => '', openLink: () => undefined, askAi: () => undefined, attach: () => undefined, sendToTasks: () => undefined, openTask: () => undefined },
});
