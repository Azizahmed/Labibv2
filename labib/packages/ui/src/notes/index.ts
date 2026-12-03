/**
 * Notes («الملاحظات») in the window: the store and the bridge (`./host`, light: the window and `lib/events.ts` import
 * it at start) and the preview's handlers. The view itself (CodeMirror and all) is `./View`, loaded by the My tasks
 * page only when the Notes tab first opens.
 */
export * from './host';
export { previewNoteHandlers, longNoteBody } from './preview';
