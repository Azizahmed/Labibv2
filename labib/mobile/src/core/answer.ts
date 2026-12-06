/**
 * LABIB: words sent as the answer to a bot's question (`chat.answer`), and what became of them. `gone`: the computer
 * no longer has the question (Labib restarted since it was asked, or its turn ended), so nothing waits for the answer
 * and the words go to the bot as a message instead: the person is never stuck on it (Jadawel 1171 #85).
 */
import { errorCode } from './conn';

export type AnswerOutcome = 'answered' | 'gone' | 'failed';

/** The computer said it has no such question (`not_found`). */
export const questionGone = (e: unknown): boolean => errorCode(e) === 'not_found';

export async function answerInWords(call: (questionId: string, answer: string) => Promise<unknown>, questionId: string, answer: string): Promise<AnswerOutcome> {
  try {
    await call(questionId, answer);
    return 'answered';
  } catch (e) {
    return questionGone(e) ? 'gone' : 'failed';
  }
}
