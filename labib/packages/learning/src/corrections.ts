/**
 * How often a bot is corrected: of the person's requests in its chats, how many had an answer they then corrected,
 * asked for again, or gave a 👎. Read from the chats themselves and kept nowhere, so old chats count too and one Labib
 * on two computers never counts a chat twice. No model, no text: only when a request was made and whether it was
 * corrected. The strict reading of a correction (`isCorrection`): "don't send it yet" is a request. Pure.
 */
import { isCorrection, sameRequest, type MessageView } from './signals';

export interface CountedMessage extends MessageView {
  /** the person gave the reply a 👎 (or another unhappy face) */
  disliked?: boolean;
  /** only a note from the app (a learned line): neither a request nor an answer */
  note?: boolean;
}

/** One request the bot answered. */
export interface CountedRequest { at: number; corrected: boolean }

export interface CorrectionWeek {
  /** the seven days start here */
  start: number;
  requests: number;
  corrected: number;
}

const DAY = 24 * 60 * 60_000;
export const WEEK_MS = 7 * DAY;
/** the weeks counted: the last seven days, and the seven before them */
export const WEEKS = 8;
/** the same request sent again within this long is a rewording; later it is a job they ask for often */
export const REPHRASE_MS = 60 * 60_000;

const endsAsking = (text: string): boolean => /[?؟]["'”»)*_\s]*$/.test(text.trim());

/**
 * The requests of one chat (its messages in order, oldest first), each once: a request is a person's message that got
 * a reply. It was corrected when their next message says so, or sends the same again within the hour (after a reply
 * that failed that is only a retry), or when the reply got a 👎.
 */
export function countRequests(messages: readonly CountedMessage[]): CountedRequest[] {
  const out: CountedRequest[] = [];
  let user: CountedMessage | undefined;
  let reply: CountedMessage | undefined;
  let disliked = false;
  const close = (next?: CountedMessage) => {
    if (user?.byPerson && reply) {
      const said = next?.byPerson && next.text ? next.text : undefined;
      const corrected = disliked || (said !== undefined && (
        isCorrection(said, { asked: endsAsking(reply.text) }) ||
        (!reply.failed && next!.createdAt - reply.createdAt <= REPHRASE_MS && sameRequest(said, user.text))
      ));
      out.push({ at: user.createdAt, corrected });
    }
    reply = undefined;
    disliked = false;
  };
  for (const m of messages) {
    if (m.note) continue;
    if (m.role === 'user') { close(m); user = m; continue; }
    reply = m;
    disliked ||= !!m.disliked;
  }
  close();
  return out;
}

/** The requests by week, oldest week first: `WEEKS` runs of seven days, the last one ending now. */
export function byWeek(requests: readonly CountedRequest[], now: number): CorrectionWeek[] {
  const weeks = Array.from({ length: WEEKS }, (_, i): CorrectionWeek => ({ start: now - (WEEKS - i) * WEEK_MS, requests: 0, corrected: 0 }));
  for (const r of requests) {
    const back = Math.floor((now - r.at) / WEEK_MS);
    const week = r.at > now ? weeks[WEEKS - 1] : weeks[WEEKS - 1 - back];
    if (!week) continue;
    week.requests++;
    if (r.corrected) week.corrected++;
  }
  return weeks;
}
