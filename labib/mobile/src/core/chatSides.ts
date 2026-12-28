/**
 * The chat's sides on the phone, as on the computer (owner, 2026-12-28, in place of wave 2 #2): the agents' replies, with
 * their faces and names, where reading starts (the right in Arabic), and your own messages opposite them. A screen lays
 * itself out in its language's direction (ui/kit.tsx `Screen`), where start is the right in Arabic, so the sides are the
 * same words in either language.
 */
export interface ChatSides {
  /** your messages' column (`alignItems`) */
  mine: 'flex-end';
  /** an agent's column (`alignItems`) */
  agent: 'flex-start';
  /** a face beside its bubble or its working line (`flexDirection`) */
  row: 'row';
  /** the side of an agent's bubble whose corners join in a run */
  corner: 'start';
}

export const CHAT_SIDES: ChatSides = { mine: 'flex-end', agent: 'flex-start', row: 'row', corner: 'start' };
