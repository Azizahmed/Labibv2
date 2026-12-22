/**
 * The wake plan: what must wake Labib while it rests, written as JSON (0600) for labib-sleeper
 * (labib/vmd/crates/labib-sleeper/src/plan.rs reads the same shape). `buildWakePlan` is pure; `gatherWake` reads it off
 * the core just before Labib quits.
 */
import { CONNECT_RELAY_URL, readConnectTicket, toBase64Url } from '@appubot/protocol';
import type { RestCore } from './signals';

export const PLAN_VERSION = 1;
/** a routine wakes Labib this long before its time, so it is up when croner's minute comes */
export const ROUTINE_LEAD_MS = 60_000;
/** a relay pass running out wakes Labib this long before, to fetch a new one */
export const PASS_LEAD_MS = 60 * 60_000;
/** Telegram's own bots API (`LABIB_TELEGRAM_API` points the sleeper elsewhere, for tests) */
export const TELEGRAM_API = 'https://api.telegram.org';
/** Labib's message when a Telegram bot's token has a webhook on another Labib computer (telegramShared.ts `TOKEN_ELSEWHERE`) */
const ELSEWHERE = /connected to another Labib computer/i;

export interface WakePlan {
  version: number;
  stateDir: string;
  controlSocket: string;
  logFile?: string;
  launch: { command: string; args: string[]; cwd?: string };
  wakeAt?: number;
  wakeAtReason?: string;
  gateway?: { port: number; allow: string; allowLan: boolean };
  telegram?: { apiBase: string; bots: { id: string; token: string }[] };
  relay?: { url: string; seed: string; ticket?: string; userAgent?: string };
  tray?: { title: string; tooltip: string; openLabel: string; quitLabel: string; icon?: { path: string; width: number; height: number }; iconName?: string };
}

/** What the plan is made of (`gatherWake` reads it off the core). */
export interface WakeInput {
  now: number;
  /** the next routine run (`RoutinesService.nextRunAt`), none while "Only in the cloud" holds or Labib works elsewhere */
  nextRoutineAt?: number;
  gateway?: { port: number; bind: string; allowLan: boolean };
  telegram: { id: string; token: string }[];
  relay?: { url: string; seed: string; ticket?: string; userAgent?: string };
}

export interface PlanPlaces {
  stateDir: string;
  controlSocket: string;
  logFile?: string;
  launch: WakePlan['launch'];
  telegramApi?: string;
  tray?: WakePlan['tray'];
}

/** The plan for this input. `wakeAt` is the earliest of a routine's time (less a minute) and the relay pass's end (less an hour). */
export function buildWakePlan(w: WakeInput, p: PlanPlaces): WakePlan {
  const times: { at: number; why: string }[] = [];
  if (w.nextRoutineAt !== undefined) times.push({ at: w.nextRoutineAt - ROUTINE_LEAD_MS, why: 'a routine is due' });
  const pass = w.relay?.ticket ? readConnectTicket(w.relay.ticket) : null;
  if (pass) times.push({ at: pass.expiresAt - PASS_LEAD_MS, why: 'the Labib Connect pass needs renewing' });
  const first = times.sort((a, b) => a.at - b.at)[0];
  return {
    version: PLAN_VERSION,
    stateDir: p.stateDir,
    controlSocket: p.controlSocket,
    ...(p.logFile ? { logFile: p.logFile } : {}),
    launch: p.launch,
    ...(first ? { wakeAt: Math.max(w.now, first.at), wakeAtReason: first.why } : {}),
    ...(w.gateway && w.gateway.port > 0 ? { gateway: { port: w.gateway.port, allow: w.gateway.bind, allowLan: w.gateway.allowLan } } : {}),
    ...(w.telegram.length ? { telegram: { apiBase: p.telegramApi ?? TELEGRAM_API, bots: w.telegram } } : {}),
    ...(w.relay ? { relay: w.relay } : {}),
    ...(p.tray ? { tray: p.tray } : {}),
  };
}

/** The relay Connect dials (connect.ts `relayUrl`). */
export function relayUrlOf(c: RestCore, env: Record<string, string | undefined> = process.env): string {
  return (c.deps.connect?.relayUrl ?? env.APPUBOT_CONNECT_URL ?? CONNECT_RELAY_URL).replace(/\/$/, '');
}

/** Reads what must wake Labib off the core (the relay pass is fetched fresh when it is close to running out). */
export async function gatherWake(c: RestCore, o: { now?: number; env?: Record<string, string | undefined> } = {}): Promise<WakeInput> {
  const s = c.s;
  const settings = s.settings.get();
  const cloudOnly = !!s.cloudAccount?.cloudOnly();
  // the Telegram bots that listen here: on, with a token, not paused for "Only in the cloud", not someone else's webhook
  const telegram = s.channels.paused() ? [] : s.channels.all()
    .filter((ch) => ch.enabled && !!ch.token && !(ch.error && ELSEWHERE.test(ch.error)))
    .map((ch) => ({ id: ch.id, token: ch.token! }));
  let relay: WakeInput['relay'];
  if (s.connect.active()) {
    const ticket = await s.connect.relayPass().catch(() => null);
    relay = { url: relayUrlOf(c, o.env), seed: toBase64Url(s.connect.keys.edSecret), ...(ticket ? { ticket } : {}), userAgent: `Labib/${c.deps.version}` };
  }
  const next = cloudOnly || s.home?.quiet ? undefined : s.routines.nextRunAt();
  return {
    now: o.now ?? Date.now(),
    ...(next !== undefined ? { nextRoutineAt: next } : {}),
    gateway: { port: c.gateway.port, bind: settings.gateway.bind, allowLan: settings.gateway.allowLan },
    telegram,
    ...(relay ? { relay } : {}),
  };
}
