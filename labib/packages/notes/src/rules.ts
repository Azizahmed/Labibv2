/**
 * Who sees and changes which note (the owner's decision of 2026-12-03). Pure: the core builds the viewer from the
 * caller's role, team member id, bot id and the turn's origin (host.ts `viewerOf`), never from anything a bot or a
 * message says.
 *
 * - A person on a team's computer sees their own notes and the shared ones, an admin too: a colleague's private note is
 *   nobody else's (the owner, 2027-01-01). On a person's own computer there is one person, who sees all of them.
 * - A bot sees the notes of the member it runs for (`Bot.memberId`; on a person's own computer, all of them) and the
 *   shared ones. It makes notes freely, marked as its own. It changes an existing note only in a turn the person
 *   started (typed in the window, on the phone or through a chat channel), never on a routine's run or another bot's
 *   message, and never whether a note is shared or pinned. No bot removes a note.
 * - Only the person whose note it is (or an admin) removes it or changes whether it is shared.
 */
import type { Note, NotePatch } from '@appubot/protocol';

export type NoteViewer =
  | {
    kind: 'person';
    /** the team member (a team's computer); absent: the computer's own person */
    member?: string;
    /** changes and removes every note they see: the computer's owner, a team's admin */
    admin: boolean;
    /** the account's own device on a team's computer: one more person there, who sees no one else's */
    account?: boolean;
  }
  | {
    kind: 'bot';
    botId: string;
    /** the team member whose logins the bot runs on (`Bot.memberId`): whose notes it sees and makes */
    member?: string;
    /** the turn the bot is in came from the person (not a routine, not another bot): checked only when it is needed */
    askedByPerson?: () => boolean;
  };

export class NoteError extends Error {
  constructor(public code: 'forbidden' | 'not_found' | 'invalid_params' | 'conflict', message: string) {
    super(message);
    this.name = 'NoteError';
  }
}

const forbidden = (why: string): NoteError => new NoteError('forbidden', why);

/** a note this bot made */
export const madeBy = (n: Pick<Note, 'source'>, botId: string): boolean => n.source.kind === 'bot' && n.source.id === botId;

export function canSee(n: Pick<Note, 'owner' | 'shared'>, v: NoteViewer): boolean {
  if (n.shared || n.owner === v.member) return true;
  return v.kind === 'person' && v.admin && !v.member && !v.account;
}

/** what a bot may change on a note: its words and tags; never who sees it or where it sits */
const BOT_FIELDS: ReadonlySet<keyof NotePatch> = new Set(['title', 'body', 'tags']);

export const BOT_NOT_ASKED =
  'A bot changes an existing note only when the person asked for it in this chat, not on a routine’s run or another bot’s message. Make a new note with note_create instead, or tell the person in your reply.';

/** Throws unless `v` may make this change to `n`. */
export function checkChange(n: Note, patch: NotePatch, v: NoteViewer): void {
  if (!canSee(n, v)) throw new NoteError('not_found', `No note ${n.id}.`);
  if (v.kind === 'bot') {
    const other = (Object.keys(patch) as (keyof NotePatch)[]).filter((k) => patch[k] !== undefined && !BOT_FIELDS.has(k));
    if (other.length) throw forbidden(`A bot can’t change ${other.join(', ')}: only the person can.`);
    if (!v.askedByPerson?.()) throw forbidden(BOT_NOT_ASKED);
    return;
  }
  if (patch.shared !== undefined && patch.shared !== n.shared && !v.admin && n.owner !== v.member) {
    throw forbidden('Only the person whose note this is, or an admin, can change who sees it.');
  }
}

/** Throws unless `v` may remove `n`: a person only, the one whose note it is or an admin */
export function checkRemove(n: Note, v: NoteViewer): void {
  if (!canSee(n, v)) throw new NoteError('not_found', `No note ${n.id}.`);
  if (v.kind === 'bot') throw forbidden('Only the person removes a note.');
  if (!v.admin && n.owner !== v.member) throw forbidden('Only the person whose note this is, or an admin, can remove it.');
}

/** the turn's message came from the person: typed in the window or on the phone, or through a chat channel */
export const PERSON_VIAS: ReadonlySet<string> = new Set(['desktop', 'mobile', 'channel']);
