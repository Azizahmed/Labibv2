/**
 * The chat's sides on the phone, as on the computer (owner, wave 2 #2; apps/desktop/.../chat/chatSides.ts): your own
 * messages on the right and the agents' replies, with their faces and names, on the left, in Arabic as in English.
 * Only the sides stay; the words in each bubble still read right to left. A screen lays itself out in its language's
 * direction (ui/kit.tsx `Screen`), where start is the right in Arabic, so each value here names the start or end that
 * lands on the wanted side.
 */
export interface ChatSides {
  /** your messages' column (`alignItems`): the right */
  mine: 'flex-start' | 'flex-end';
  /** an agent's column (`alignItems`): the left */
  agent: 'flex-start' | 'flex-end';
  /** a face beside its bubble or its working line (`flexDirection`): the face on the left */
  row: 'row' | 'row-reverse';
  /** the side of an agent's bubble whose corners join in a run: its left */
  corner: 'start' | 'end';
}

export function chatSides(rtl: boolean): ChatSides {
  return rtl
    ? { mine: 'flex-start', agent: 'flex-end', row: 'row-reverse', corner: 'end' }
    : { mine: 'flex-end', agent: 'flex-start', row: 'row', corner: 'start' };
}
