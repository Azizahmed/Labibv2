/**
 * Who sees, starts, appends to, changes and removes which meeting. Pure: the core builds the viewer from the
 * caller's role, team member id, bot id and turn origin (host.ts `viewerOf`), never from anything a bot sends.
 *
 * - Owner / team admin sees and manages all meetings.
 * - A team member sees their own meetings and shared ones; manages only their own.
 * - A bot sees the meetings of the member it runs for (`Bot.memberId`; on a solo computer, all of them) and shared ones.
 *   It may start ONLY a finished `composio` import (`mode === 'composio' && ended === true`), update ONLY
 *   `title`, `summary`, `noteId`, `taskIds` in a turn started by the person, and NEVER append live turns, finish a live
 *   meeting, or remove a meeting.
 */
import type { Meeting, MeetingStartInput, MeetingUpdatePatch } from '@appubot/protocol';

export type MeetingViewer =
  | {
    kind: 'person';
    member?: string;
    admin: boolean;
  }
  | {
    kind: 'bot';
    botId: string;
    member?: string;
    askedByPerson?: () => boolean;
  };

export class MeetingError extends Error {
  constructor(public code: 'forbidden' | 'not_found' | 'invalid_params' | 'conflict', message: string) {
    super(message);
    this.name = 'MeetingError';
  }
}

const forbidden = (why: string): MeetingError => new MeetingError('forbidden', why);

export const PERSON_VIAS: ReadonlySet<string> = new Set(['desktop', 'mobile', 'channel']);

export function canSee(m: Pick<Meeting, 'owner' | 'shared'>, v: MeetingViewer): boolean {
  if (v.kind === 'bot') return m.shared || m.owner === v.member;
  return v.admin || m.shared || m.owner === v.member;
}

export function canManage(m: Pick<Meeting, 'owner'>, v: MeetingViewer): boolean {
  if (v.kind !== 'person') return false;
  return v.admin || m.owner === v.member;
}

export function checkStart(input: MeetingStartInput, v: MeetingViewer): void {
  if (v.kind === 'bot') {
    if (input.mode !== 'composio' || input.ended !== true) {
      throw forbidden('A bot can only import finished external transcripts (mode "composio", ended true).');
    }
  }
}

export function checkAppend(m: Meeting, v: MeetingViewer): void {
  if (!canSee(m, v)) throw new MeetingError('not_found', `No meeting ${m.id}.`);
  if (v.kind === 'bot') throw forbidden('Only the person’s window appends live meeting segments.');
  if (!canManage(m, v)) throw forbidden('Only the person whose meeting this is, or an admin, can add to it.');
}

export function checkFinish(m: Meeting, v: MeetingViewer): void {
  if (!canSee(m, v)) throw new MeetingError('not_found', `No meeting ${m.id}.`);
  if (v.kind === 'bot') throw forbidden('Only the person can end a live meeting.');
  if (!canManage(m, v)) throw forbidden('Only the person whose meeting this is, or an admin, can end it.');
}

const BOT_FIELDS: ReadonlySet<keyof MeetingUpdatePatch> = new Set(['title', 'summary', 'noteId', 'taskIds']);

export const BOT_NOT_ASKED =
  'A bot updates a meeting only when the person asked for it in this chat, not on a routine’s run or another bot’s message.';

export function checkChange(m: Meeting, patch: MeetingUpdatePatch, v: MeetingViewer): void {
  if (!canSee(m, v)) throw new MeetingError('not_found', `No meeting ${m.id}.`);
  if (v.kind === 'bot') {
    const disallowed = (Object.keys(patch) as (keyof MeetingUpdatePatch)[])
      .filter((k) => patch[k] !== undefined && !BOT_FIELDS.has(k));
    if (disallowed.length) throw forbidden(`A bot can’t change ${disallowed.join(', ')}: only the person can.`);
    if (!v.askedByPerson?.()) throw forbidden(BOT_NOT_ASKED);
    return;
  }
  if (patch.shared !== undefined && patch.shared !== m.shared && !canManage(m, v)) {
    throw forbidden('Only the person whose meeting this is, or an admin, can change who sees it.');
  }
  if (!canManage(m, v)) throw forbidden('Only the person whose meeting this is, or an admin, can change it.');
}

export function checkRemove(m: Meeting, v: MeetingViewer): void {
  if (!canSee(m, v)) throw new MeetingError('not_found', `No meeting ${m.id}.`);
  if (v.kind === 'bot') throw forbidden('Only the person removes a meeting.');
  if (!canManage(m, v)) throw forbidden('Only the person whose meeting this is, or an admin, can remove it.');
}
