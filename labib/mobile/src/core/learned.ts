/**
 * What a bot learned from a chat, as its line there says it (`learned` on a `system` part, @labib/learning): the
 * lesson's own words without the computer's English around them, whether it waits for the person, and the line as it
 * stands once they answered here (the computer's own copy of the message says so too, when it sends one). Pure.
 */
import type { LearnedItem, Part } from '@appubot/protocol';

export type LearnedPart = Extract<Part, { type: 'system' }> & { learned: NonNullable<Extract<Part, { type: 'system' }>['learned']> };

export interface LearnedLine {
  id: string;
  skill: boolean;
  /** `waiting`: nothing is written until the person keeps it */
  state: 'learned' | 'waiting' | 'discarded' | 'undone';
  /** the lesson, or the skill's name and what it is for */
  lesson: string;
  /** the person's own words it comes from */
  quote?: string;
}

/** the part's words (`learnedPart` in @labib/learning writes them) */
const WORDS = /^(Learned|Learned a skill|Suggested lesson|Suggested skill): ([\s\S]*?)(?: \((?:undone|discarded)\))?$/;

export function learnedLine(p: LearnedPart): LearnedLine {
  const [, kind = '', lesson = p.text] = WORDS.exec(p.text) ?? [];
  const { id, undone, status, quote } = p.learned;
  return {
    id, lesson, skill: kind.endsWith('skill'),
    state: status ?? (undone ? 'undone' : 'learned'),
    ...(status === 'waiting' && quote ? { quote } : {}),
  };
}

/** what of a lesson its line needs */
export type AnsweredLesson = Pick<LearnedItem, 'kind' | 'text'> & Partial<Pick<LearnedItem, 'status' | 'undoneAt'>>;

/** The line once the person answered: the computer's words for it, from the lesson as it stands. */
export function learnedAs(p: LearnedPart, item: AnsweredLesson): LearnedPart {
  const skill = item.kind === 'skill';
  const words = item.status ? (skill ? 'Suggested skill' : 'Suggested lesson') : skill ? 'Learned a skill' : 'Learned';
  const end = item.status === 'discarded' ? ' (discarded)' : item.undoneAt ? ' (undone)' : '';
  const { status: _s, undone: _u, quote: _q, ...rest } = p.learned;
  return { ...p, text: `${words}: ${item.text}${end}`, learned: { ...rest, ...(item.undoneAt ? { undone: true } : {}), ...(item.status ? { status: item.status } : {}) } };
}
