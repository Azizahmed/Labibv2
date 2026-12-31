/**
 * LABIB: what waits for a free place on the cloud computer, as kept over a restart. A plan runs a number of agents there
 * at the same time (`CloudDeps.maxLiveSessions`); a turn that comes while all of them are taken waits in its chat's own
 * queue, and its chat waits in one line with the others (chat.ts `takePlace`, `fillPlaces`). The line is written here
 * before anything else happens, and a turn is taken off it before its agent hears of it: a restart loses none and runs
 * none twice. A reply's id is kept with its message, so whoever waits for that reply (a routine's run, a team, a hand-off,
 * a Telegram chat) still gets it.
 */
import { readFileSync } from 'node:fs';
import type { Message } from '@appubot/protocol';
import { writeFileAtomic } from '../store';
import { errMsg, type Logger } from '../util';
import type { HandoffPending } from './handoffs';

/** The answer another agent owes this chat: it asked, and ended its turn so that one could start (`agentBridge`). */
export interface LaterReply {
  /** the chat that asked, and the name of the agent that owes the answer */
  threadId: string;
  name: string;
  /** how deep the exchange between agents is (`Job.hop`) */
  hop: number;
  /** the chat channel the asking turn answers to, when one does */
  route?: TurnRoute;
}

/** Where a turn's reply goes back to outside the app: each service's own record of it, plain data. */
export interface TurnRoute { service: 'telegram' | 'messenger' | 'chat'; turn: Record<string, unknown> }

/** One turn that waits. A person's message is read from its chat again; a turn of Labib's own keeps its words here. */
export interface WaitingJob {
  messageId?: string;
  replyId: string;
  via: Message['via'];
  text?: string;
  after?: number;
  preface?: string;
  hop?: number;
  quiet?: boolean;
  spoken?: boolean;
  pages?: { title?: string };
  madeApp?: { name?: string; url?: string };
  stay?: boolean;
  fresh?: boolean;
  opener?: boolean;
  intro?: boolean;
  told?: boolean;
  handoff?: HandoffPending;
  later?: LaterReply;
  route?: TurnRoute;
}

/** A chat in the line. Without `since` it has its place already: these are the messages behind its running turn. */
export interface WaitingChat { threadId: string; since?: number; at: number; jobs: WaitingJob[] }

/** What waited longer than this while the computer was off isn't started any more: it reads as not read, to send again. */
export const PLACE_KEPT_MS = 24 * 60 * 60_000;
/** The line is looked at again this often, for whatever freed a place without saying so. */
export const PLACE_LOOK_MS = 15_000;
/** A chat channel (Telegram) is told of the wait only after this long: most waits it would hear of are longer. */
export const PLACE_TELL_MS = 1500;

export class PlacesFile {
  private last = '';
  constructor(private file: string, private log: Logger) {}

  read(): WaitingChat[] {
    let raw: string;
    try { raw = readFileSync(this.file, 'utf8'); } catch { return []; }
    try {
      const chats = (JSON.parse(raw) as { chats?: WaitingChat[] }).chats;
      return (Array.isArray(chats) ? chats : []).filter((c) => typeof c?.threadId === 'string' && Array.isArray(c.jobs))
        .map((c) => ({ ...c, at: Number(c.at) || 0, jobs: c.jobs.filter((j) => typeof j?.replyId === 'string') }));
    } catch (e) {
      this.log.warn('reading the messages that wait for a place failed', errMsg(e));
      return [];
    }
  }

  /** Written at once, and only when it changed. */
  write(chats: WaitingChat[]): void {
    const json = JSON.stringify({ chats });
    if (json === this.last || (!this.last && !chats.length)) return;
    try { writeFileAtomic(this.file, json, 0o600); this.last = json; }
    catch (e) { this.log.warn('saving the messages that wait for a place failed', errMsg(e)); }
  }
}
