/**
 * What keeps the cloud computer awake, read from the core: the heartbeat sends it every minute and `GET /control/status`
 * answers it. The backend pauses a computer that has been idle for a while (`CloudHeartbeat`, protocol cloud.ts): a turn
 * running or queued, computer use, a person holding the screen or watching it, an agent being set up, a lesson about to be
 * drawn from a chat, and a routine about to run all count; so does any connected device, which the backend counts from `clients`. A Slack or Discord channel that
 * is connected counts too: those platforms reach the computer over a socket it holds open, so asleep it would hear nothing
 * (WhatsApp and Teams deliver to `/hooks/…`, which wakes it: labib/hostd `wakesFor`).
 */
import type { Core } from '../../desktop/src/main/core/app';

/** a routine due this soon keeps the computer up: sleeping now would only wake it again */
export const ROUTINE_SOON_MS = 2 * 60_000;

/** a reflection due this soon keeps the computer up: what it waits for is only in memory */
const LESSON_SOON_MS = 5 * 60_000;

/** the chat platforms that hold a socket open to their service instead of delivering to a webhook */
export const SOCKET_PLATFORMS: readonly string[] = ['slack', 'discord'];

export interface Pulse {
  busy: boolean;
  busyWhy: string[];
  nextWakeAt: number | null;
  clients: number;
  takeover: boolean;
  viewers: number;
  liveSessions: number;
}

export function pulse(core: Core, now = Date.now()): Pulse {
  const s = core.ctx.s;
  // one that only waits for the person's answer keeps the computer up too, but it is no agent at work: a plan that ends
  // doesn't wait for it (the backend's `agentWorks` reads these words)
  const asking = s.chat.askingThreads();
  const turns = s.chat.busyThreads() - asking;
  const computer = s.computer.status();
  const viewers = s.liveView.watcherCount();
  const takeover = !!computer.control;
  const clients = core.ctx.gateway.onlineDevices().size;
  // LABIB: a workflow's schedule, or the end of a wait in one of its runs, needs the computer awake as a routine does
  const due = [s.routines.nextRunAt(), s.workflows.nextWakeAt(now)].filter((x): x is number => x !== undefined);
  const nextWakeAt = due.length ? Math.min(...due) : null;
  const settingUp = s.agentSetup.status()?.state === 'installing';
  const sockets = (s.chatChannels?.list().channels ?? []).filter((c) => c.status === 'running' && SOCKET_PLATFORMS.includes(c.platform)).length;
  const why: string[] = [];
  if (turns) why.push(`${turns} turn${turns === 1 ? '' : 's'}`);
  if (asking) why.push(`${asking} waiting for an answer`);
  if (computer.busy) why.push('computer use');
  if (takeover) why.push('a person has the screen');
  if (viewers) why.push(`${viewers} watching the screen`);
  if (settingUp || s.freeAgent.busy()) why.push('setting up an agent');
  // LABIB: not one that runs on the person's own computer (sync/runner.ts)
  if (nextWakeAt !== null && nextWakeAt - now <= ROUTINE_SOON_MS && s.runner?.mine !== false) why.push('routine due');
  const lesson = s.learning?.activity?.();
  if (lesson && (lesson.running || (lesson.nextAt !== undefined && lesson.nextAt - now <= LESSON_SOON_MS))) why.push('learning from a chat');
  if (sockets) why.push(`${sockets} chat channel${sockets === 1 ? '' : 's'} connected`);
  return { busy: why.length > 0, busyWhy: why, nextWakeAt, clients, takeover, viewers, liveSessions: s.chat.liveSessionCount() };
}
