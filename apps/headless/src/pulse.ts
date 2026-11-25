/**
 * What keeps the cloud computer awake, read from the core: the heartbeat sends it every minute and `GET /control/status`
 * answers it. The backend pauses a computer that has been idle for a while (`CloudHeartbeat`, protocol cloud.ts): a turn
 * running or queued, computer use, a person holding the screen or watching it, an agent being set up, and a routine about
 * to run all count; so does any connected device, which the backend counts from `clients`.
 */
import type { Core } from '../../desktop/src/main/core/app';

/** a routine due this soon keeps the computer up: sleeping now would only wake it again */
export const ROUTINE_SOON_MS = 2 * 60_000;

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
  const turns = s.chat.busyThreads();
  const computer = s.computer.status();
  const viewers = s.liveView.watcherCount();
  const takeover = !!computer.control;
  const clients = core.ctx.gateway.onlineDevices().size;
  const nextWakeAt = s.routines.nextRunAt() ?? null;
  const settingUp = s.agentSetup.status()?.state === 'installing';
  const why: string[] = [];
  if (turns) why.push(`${turns} turn${turns === 1 ? '' : 's'}`);
  if (computer.busy) why.push('computer use');
  if (takeover) why.push('a person has the screen');
  if (viewers) why.push(`${viewers} watching the screen`);
  if (settingUp || s.freeAgent.busy()) why.push('setting up an agent');
  if (nextWakeAt !== null && nextWakeAt - now <= ROUTINE_SOON_MS) why.push('routine due');
  return { busy: why.length > 0, busyWhy: why, nextWakeAt, clients, takeover, viewers, liveSessions: s.chat.liveSessionCount() };
}
