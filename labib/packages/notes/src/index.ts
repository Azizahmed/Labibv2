/**
 * Notes («الملاحظات»): the person's Markdown notes, brought over from the owner's gonote, kept on the computer as one
 * `.md` file per note in each workspace's data folder, never on the backend.
 * `.`: the pure parts (the rules, the book, the file format, search, Send to Tasks' checklist lines); `./host`: the
 * core's side (the folder, the callers); `./bridge`: the bots' note tools on AppuBot's MCP bridge.
 */
export { NoteBook, summaryOf, type NoteBookOptions, type NoteFrom } from './book';
export { canSee, checkChange, checkRemove, madeBy, NoteError, PERSON_VIAS, BOT_NOT_ASKED, type NoteViewer } from './rules';
export { fold, terms, plainLine, previewOf, firstImage, titleFrom, matches, cleanTags } from './text';
export { formatNote, parseNote, NOTE_ID_RE } from './format';
export { NOTE_TOOLS, NOTE_TOOL_NAMES, type NoteToolName } from './spec';
export { checklistLines, markSent, readChecklistLine, taskMark, taskTitle, withTaskMark, TASK_MARK_RE, TASK_TITLE_MAX, type ChecklistLine } from './checklist';
