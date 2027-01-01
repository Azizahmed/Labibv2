/**
 * Starts Labib's core without Electron: the gateway (the one port the sandbox publishes), the `/control/*` API for the
 * backend on that same port, the heartbeat to the backend, and the services AppuBot's core runs on a cloud computer
 * (routines, Telegram webhooks, agents installed on demand). What it needs from outside: the config (`config.ts`).
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createCore, type Core } from '../../desktop/src/main/core/app';
import type { CloudDeps, CoreDeps, GatewayEdge } from '../../desktop/src/main/core/context';
import type { ShareHostApi } from '@labib/share/host';
import { setWindowLanguage } from '../../../labib/packages/ui/src/chatWords/core';
import { errMsg, type Logger } from '../../desktop/src/main/core/util';
import { CloudStandingSchema, type CloudStanding } from '@appubot/protocol';
import type { HeadlessConfig } from './config';
import { ControlApi, controlEdge } from './control';
import { buildDeps } from './deps';
import { Heartbeat } from './heartbeat';
import { LocaleState } from './locale';

/** how long a start waits for the backend's word (`standing`) once the core is built */
const STANDING_WAIT_MS = 3_000;
/** LABIB: in the data folder of a computer that was just moved to another host; gone once the backend has said it may work */
export const HOLD_FILE = 'hold-until-told';

export interface StartOptions {
  log?: Logger;
  /** replaces any `CoreDeps` entry (tests) */
  deps?: Partial<CoreDeps>;
  /** the environment the owner's locale is applied to (default `process.env`) */
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
}

export interface Headless {
  core: Core;
  control: ControlApi;
  heartbeat: Heartbeat;
  locale: LocaleState;
  cloud: CloudDeps;
  /** the port the gateway (and with it `/control`) listens on */
  port: number;
  stop(): Promise<void>;
}

/** A log with the time on each line (the start script appends stdout to /var/log/labib/headless.log). */
export function stdLogger(debug = false): Logger {
  const line = (level: string, m: string, meta?: unknown): string => `${new Date().toISOString()} ${level} ${m}${meta === undefined || meta === '' ? '' : ` ${typeof meta === 'string' ? meta : JSON.stringify(meta)}`}`;
  return {
    debug: debug ? (m, meta) => console.log(line('debug', m, meta)) : () => undefined,
    info: (m, meta) => console.log(line('info', m, meta)),
    warn: (m, meta) => console.warn(line('warn', m, meta)),
    error: (m, meta) => console.error(line('error', m, meta)),
  };
}

/**
 * Whether the backend lets this computer work, asked while it starts. Null when it can't say in time (it is down, or
 * older): the state kept from last time holds, and the first heartbeat brings the answer.
 */
async function standing(cloud: CloudDeps, get: typeof fetch, log: Logger, signal: AbortSignal): Promise<CloudStanding | null> {
  if (!cloud.backendUrl || !cloud.backendToken) return null;
  try {
    const res = await get(`${cloud.backendUrl.replace(/\/+$/, '')}/v1/computer/standing`, { headers: { authorization: `Bearer ${cloud.backendToken}` }, signal });
    if (!res.ok) throw new Error(`the backend answered ${res.status}`);
    return CloudStandingSchema.parse(await res.json());
  } catch (e) {
    log.warn('the backend didn’t say whether this computer may work; going by what it said last', errMsg(e));
    return null;
  }
}

export async function startHeadless(cfg: HeadlessConfig, o: StartOptions = {}): Promise<Headless> {
  const log = o.log ?? stdLogger(process.env.LABIB_DEBUG === '1');
  mkdirSync(cfg.systemDir, { recursive: true, mode: 0o700 });
  const locale = new LocaleState(cfg.systemDir, o.env ?? process.env);
  locale.apply();
  // LABIB: what this computer says by itself (a notification, a refusal), and its agents' instructions, are in the person's language
  const speak = () => { setWindowLanguage(locale.get().locale.startsWith('ar') ? 'ar' : 'en'); };
  speak();
  locale.onLanguage = () => {
    speak();
    try { core?.ctx.s.bots.rescaffold(); } catch (e) { log.warn('language: the agents’ instructions could not follow', errMsg(e)); }
  };
  const cloud: CloudDeps = { publicUrl: cfg.publicUrl, controlToken: cfg.controlToken, backendUrl: cfg.backendUrl, backendToken: cfg.backendToken, maxLiveSessions: cfg.maxLiveSessions };
  let core: Core | null = null;
  const control = new ControlApi({ cfg, cloud, locale, log, core: () => core });
  // the share links' public route first (`/p/<key>`, @labib/share), then the control API and the screen
  let shares: ShareHostApi | undefined;
  const controlRoutes = controlEdge(control, { vncPort: cfg.vncPort, vncSocket: cfg.vncSocket, voxlPort: cfg.voxlPort, screenKeyFile: cfg.screenKeyFile, log });
  const edge: GatewayEdge = {
    request: (req, res) => !!shares?.request(req, res) || !!controlRoutes.request?.(req, res),
    upgrade: (req, socket, head) => !!controlRoutes.upgrade?.(req, socket, head),
  };
  const deps = buildDeps(cfg, { cloud, edge, onShare: (h) => { shares = h; }, locale, log, ...(o.deps || o.fetch ? { override: { ...(o.fetch ? { fetch: o.fetch, cloudFetch: o.fetch } : {}), ...o.deps } } : {}) });
  // Asked before the core is built, timed only after: building it keeps a small computer's one processor busy for
  // seconds, in which no answer can be read (seen on the first real one: it always ran out).
  const asked = new AbortController();
  const said = standing(cloud, o.fetch ?? fetch, log, asked.signal);
  core = createCore(deps);
  const late = setTimeout(() => asked.abort(new Error(`no answer in ${STANDING_WAIT_MS} ms`)), STANDING_WAIT_MS);
  // before anything starts: a plan that ended while this computer slept, and it is up for a copy only
  const now = await said;
  clearTimeout(late);
  const system = core.ctx.s.system;
  // LABIB: it was just moved here from another host (labib/hostd `HOLD_FILE`): its old copy may not be out of the way yet,
  // so without the backend's word it starts nothing by itself, whatever it was told before the move
  const holdFile = join(cfg.dataDir, HOLD_FILE);
  const told = (state: string) => { if (state !== 'ok') return; try { rmSync(holdFile, { force: true }); } catch (e) { log.warn('the hold after a move could not be cleared', errMsg(e)); } };
  if (now) {
    if (now.state !== system.cloudState()) system.setCloudState(now);
    told(now.state);
  } else if (existsSync(holdFile)) {
    log.warn('just moved here: held until the backend answers');
    system.setCloudState({ state: 'on-hold' });
  }
  await core.start();
  const heartbeat = new Heartbeat({ cfg, cloud, locale, log, core: () => core, onAnswer: told, ...(o.fetch ? { fetch: o.fetch } : {}) });
  heartbeat.start();
  log.info(`labib-headless: gateway on port ${core.gateway.port}, ${cloud.publicUrl ? `public address ${cloud.publicUrl}` : 'waiting for the backend to bootstrap it'}`);
  const running = core;
  return {
    core: running, control, heartbeat, locale, cloud, port: running.gateway.port,
    async stop() {
      heartbeat.stop();
      try { await running.stop(); } catch (e) { log.warn('stopping the core failed', errMsg(e)); }
      core = null;
    },
  };
}

