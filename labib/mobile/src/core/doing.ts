/**
 * What an agent is doing while it answers, as its face and the word beside it show it: thinking, working (a tool or an
 * app), writing, or waiting for the person. No time is ever shown (the owner, 2027-01-02). Pure: ui/doing.tsx draws it.
 */
import { isMemoryTool, stepLabel, type BotPresence } from '@appubot/chat-core';
import type { Group, Message, Part, PermissionRequest, Thread } from '@appubot/protocol';
import type { Activity } from '@labib/avatar';
import { translate, type Lang } from './i18n';

export type Doing = 'thinking' | 'working' | 'writing' | 'waiting';

export interface Now {
  doing: Doing;
  /** the step it is on, in plain words ("Searching the web"), while it works and the step has words */
  step?: string;
  /** the reply being written, when it is here: the chat draws the face and the word beside it */
  replyId?: string;
}

const runningTool = (p: Part) => p.type === 'tool_call' && (p.status === 'pending' || p.status === 'in_progress') && !isMemoryTool(p);
const asks = (p: Part) => p.type === 'question' && p.answer === undefined && !p.declined;

/** What a reply still being written is doing, from its parts: the newest thing in it says, but a tool still running wins. */
export function replyNow(parts: readonly Part[]): Now {
  if (parts.some(asks)) return { doing: 'waiting' };
  const tool = [...parts].reverse().find(runningTool);
  if (tool?.type === 'tool_call') {
    const step = stepLabel(tool);
    return { doing: 'working', ...(step ? { step } : {}) };
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]!;
    // a message it sent on its own (`said`) is a bubble along the way, not its reply
    if (p.type === 'text' && !p.said && p.text.trim()) return { doing: 'writing' };
    // its memory works quietly: what came before stands
    if (p.type === 'thought' || (p.type === 'tool_call' && !isMemoryTool(p))) break;
  }
  return { doing: 'thinking' };
}

/**
 * What a chat's turn is doing, or null when none runs. `approval`: a request waits for the person on this chat, which
 * comes before anything else (it holds the turn up).
 */
export function chatNow(messages: readonly Message[], approval = false): Now | null {
  const live = messages.filter((m) => m.role === 'agent' && m.status === 'streaming');
  // a prompt sent while it works has an empty reply waiting under it: the one with something in it is the turn
  const reply = [...live].reverse().find((m) => m.parts.length) ?? live.at(-1);
  if (!reply) return approval ? { doing: 'waiting' } : null;
  return { ...(approval ? { doing: 'waiting' as const } : replyNow(reply.parts)), replyId: reply.id };
}

export interface Held {
  threads: readonly Thread[];
  messages: Readonly<Record<string, readonly Message[]>>;
  pending: readonly Pick<PermissionRequest, 'threadId'>[];
}

/** What an agent is doing, for a list of agents: `presence` is the roster's word for it (chat-core roster.ts). */
export function botNow(d: Pick<Held, 'threads' | 'messages'>, botId: string, presence: BotPresence): Now | null {
  if (presence === 'needs-you') return { doing: 'waiting' };
  if (presence !== 'working') return null;
  // a chat waiting for a free place on the cloud computer isn't being worked on yet (core/places.ts says so instead)
  const running = d.threads
    .filter((t) => t.botId === botId && t.source !== 'group' && t.status === 'running' && !t.place)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return running ? chatNow(d.messages[running.id] ?? []) ?? { doing: 'thinking' } : null;
}

/**
 * What one member of a team is doing in a room's chat (`chatId`; not given: whichever it works in), or null. Each member
 * answers in a hidden thread of its own, which is where its steps and its questions are.
 */
export function memberNow(d: Held, group: Pick<Group, 'id' | 'working' | 'workingIn'>, botId: string, chatId?: string): Now | null {
  const at = group.workingIn?.[botId];
  if (!group.working.includes(botId) || (chatId && at && at !== chatId)) return null;
  const chat = at ?? chatId ?? group.id;
  const thread = d.threads.find((t) => t.source === 'group' && t.groupId === group.id && t.botId === botId && (t.groupChatId ?? group.id) === chat);
  if (!thread) return { doing: 'thinking' };
  const approval = thread.status === 'waiting' || d.pending.some((p) => p.threadId === thread.id);
  if (thread.place && !approval) return null;
  return chatNow(d.messages[thread.id] ?? [], approval) ?? { doing: 'thinking' };
}

/** What each working member of a team is doing in a room's chat, by the member's id (see {@link memberNow}). */
export function membersNow(d: Held, group: Pick<Group, 'id' | 'working' | 'workingIn'>, chatId?: string): Record<string, Now> {
  return Object.fromEntries(group.working.flatMap((b) => { const now = memberNow(d, group, b, chatId); return now ? [[b, now]] : []; }));
}

/** A list of agents and teams at once: agents by their id, a team's member by `team:member`. */
export function listNows(d: Held, rows: readonly { bot: { id: string }; presence: BotPresence }[], groups: readonly Pick<Group, 'id' | 'working' | 'workingIn'>[]): Record<string, Now> {
  return Object.fromEntries([
    ...rows.flatMap((r) => { const now = botNow(d, r.bot.id, r.presence); return now ? [[r.bot.id, now] as const] : []; }),
    ...groups.flatMap((g) => Object.entries(membersNow(d, g)).map(([b, now]) => [`${g.id}:${b}`, now] as const)),
  ]);
}

/** What the face is told (@labib/avatar `live`). */
export const activityOf = (doing: Doing | undefined): Activity => (!doing ? {} : doing === 'waiting' ? { waiting: true } : { turn: doing });

/** The short word beside the face, or the step it is on where there is one. */
export const doingWords = (now: Pick<Now, 'doing' | 'step'>, lang: Lang): string => now.step ?? translate(lang, `state.${now.doing}`);

/** A state stays on screen at least this long, so a tool that takes a blink doesn't make the face flash. */
export const MIN_SHOWN_MS = 700;

/** What is on screen, by whom (an agent, a team's member), and since when each one's state has been. */
export type Shown = Readonly<Record<string, { now: Now; since: number }>>;

/**
 * What to draw when the agents are doing `nows`: a state that just came on stays for {@link MIN_SHOWN_MS} before another
 * takes its place, and `wake` is how long until it may (0: nothing waits). Waiting for the person, the end of a turn and
 * the start of one show at once.
 */
export function holdNows(shown: Shown, nows: Readonly<Record<string, Now>>, at: number): { shown: Shown; wake: number } {
  const next: Record<string, { now: Now; since: number }> = {};
  let wake = 0;
  for (const [who, now] of Object.entries(nows)) {
    const was = shown[who];
    const same = was?.now.doing === now.doing;
    const left = !was || same || now.doing === 'waiting' || was.now.doing === 'waiting' ? 0 : was.since + MIN_SHOWN_MS - at;
    if (was && left > 0) {
      // the reply may have been given its real id meanwhile (a send confirmed): the held state goes with it
      next[who] = { now: { ...was.now, ...(now.replyId ? { replyId: now.replyId } : {}) }, since: was.since };
      wake = wake ? Math.min(wake, left) : left;
    } else {
      next[who] = { now, since: same ? was!.since : at };
    }
  }
  return { shown: next, wake };
}

/** The lines that weren't there before: what a screen reader is told, each change once. */
export const newLines = (before: readonly string[], after: readonly string[]): string => after.filter((l) => !before.includes(l)).join('. ');
