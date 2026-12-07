// LABIB: the chat's sides in Arabic (owner, wave 2 #2). A chat keeps English's sides in either language: your own
// messages on the right, the agents' replies (with their names and pictures) on the left, as a messaging app shows
// them whatever its language. Only the sides stay: the words in each bubble, its lines and its buttons still read
// right to left.
//
// The rows are written with logical classes (start, end), like the rest of the app, so English is exactly AppuBot's.
// In Arabic those would mirror the sides, so each class below (all `rtl:`) turns its row back to the physical side.
// Used by the chat (UserMessage, AgentTurn, Answered, MessageActions) and a team's room (GroupView); the Messages
// theme's tails and corners follow in themes/messages.css. The phone does the same (labib/mobile `chatSides`).

/** A row that puts your message at its end (`justify-end`): the right in Arabic too. */
export const SENT_SIDE = 'rtl:justify-start';
/** A column that hugs its end (`items-end`) with your message and what sits under it: the right in Arabic too. */
export const SENT_SIDE_COLUMN = 'rtl:items-start';
/** A line under your bubble (`justify-end pe-0.5`: sending, Not sent with its actions, the reaction): on the bubble's
 *  side, its words and buttons still in Arabic's order. */
export const SENT_SIDE_LINE = 'rtl:justify-start rtl:pe-0 rtl:ps-0.5';
/** A row laid out in English's order: a bubble and its hover actions, an agent's picture and its bubble. */
export const SIDE_ROW = 'rtl:flex-row-reverse';
/** A block of the agent's that is as wide as its content (a working row, a question asked in words): the left. */
export const AGENT_SIDE_BLOCK = 'rtl:ms-auto';
/** A part of the agent's reply that keeps its own width (a voice message): the left. */
export const AGENT_SIDE_SELF = 'rtl:self-end';
/** A row holding a part of the agent's reply that keeps its own width (its pictures, a file): the part on the left. */
export const AGENT_SIDE_BOX = 'flex rtl:justify-end';
/** An agent's name over its bubble: at the bubble's left edge, beside its picture. */
export const AGENT_SIDE_NAME = 'rtl:text-end rtl:ps-0 rtl:pe-1';
/** A column of the agent's (`items-start`): the left in Arabic too. */
export const AGENT_SIDE_COLUMN = 'rtl:items-end';

/**
 * Which way a menu opened from a message's ⋯ unfolds (Menu's `align`, which mirrors in Arabic): away from the bubble,
 * into the middle of the chat. `side` is the physical side of the bubble the button sits on.
 */
export function detailsAlign(side: 'left' | 'right', rtl: boolean): 'start' | 'end' {
  return (side === 'right') !== rtl ? 'start' : 'end';
}
