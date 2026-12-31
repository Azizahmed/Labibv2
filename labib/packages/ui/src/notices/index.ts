/** The window's notices: where a new one goes, a bot's outward action counting down with Undo, and its setting. */
export { placeNotice, isQuick, sourceOf, announcement, NOTICES_MAX, type NoticeLike } from './place';
export { createOutwardNotices, heldNow, pendingNotice, settledNotice, outwardNoticeId, secondsLeft, type OutwardNotice, type OutwardNotices, type OutwardNoticesHost } from './outward';
export { Countdown } from './Countdown';
export { UndoSettingRow, undoChoices, undoLabel } from './UndoSetting';
export { RecordList, outcomeLabel, type RecordEntry } from './RecordList';
export { BrakeRows, dailyChoices, dailyLabel } from './BrakeSetting';
export { closesOnOpen, deckFocus, type DeckFocusEvent } from './deck';
export { FullAccessNote, fullAccessEngine } from './FullAccessNote';
export { setNetHold, netHoldOn, useNetHold } from './netHold';

/** Alt+T, whatever the keyboard's layout (Arabic's T key types ف): moves to the newest notice. */
export function isNoticeShortcut(e: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'code'>): boolean {
  return e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyT';
}
