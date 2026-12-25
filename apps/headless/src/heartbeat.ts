/**
 * The computer's heartbeat to the backend: `POST <backend>/v1/computer/heartbeat`, `Authorization: Bearer <backend
 * token>`, every minute while the process runs (protocol `CloudHeartbeatSchema`; labib/server's
 * `ComputersService.heartbeat` answers it). It tells the backend whether the computer is in use (so the idle sweep leaves
 * it alone), when a routine is next due (so the backend wakes it in time), the notices bots raised, and how it came up.
 * The answer carries the state to show (`ok`, `on-hold`, `export-only`), team members to drop, the logins setting and the
 * credit, applied here as `/control/state` would, and how many agents the owner's plan works at the same time
 * (`agentsAtOnce`), which becomes the core's `maxLiveSessions` from then on.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLOUD_NOTICES_KEPT, CloudHeartbeatResponseSchema, CloudWakeReason, type CloudHeartbeat } from '@appubot/protocol';
import type { Core } from '../../desktop/src/main/core/app';
import type { CloudDeps } from '../../desktop/src/main/core/context';
import { writeFileAtomic } from '../../desktop/src/main/core/store';
import { errMsg, type Logger } from '../../desktop/src/main/core/util';
import type { HeadlessConfig } from './config';
import type { LocaleState } from './locale';
import { pulse } from './pulse';

export interface HeartbeatOptions {
  cfg: HeadlessConfig;
  cloud: CloudDeps;
  locale: LocaleState;
  log: Logger;
  core: () => Core | null;
  fetch?: typeof fetch;
  now?: () => number;
  /** the backend answered one, and says this (LABIB: `ok` ends what holds a computer that was just moved) */
  onAnswer?: (state: string) => void;
}

export class Heartbeat {
  private timer: ReturnType<typeof setInterval> | null = null;
  private first = true;
  private startedAt: number;
  private running: Promise<void> | null = null;
  private failing = false;
  /**
   * Notices are numbered from 0 in every run of the core, the backend keeps them by number across runs: this run's
   * numbers start after the last one the backend acknowledged (kept in the system folder), so a restart never reuses one.
   */
  private base = 0;
  /** the highest of this run's own numbers the backend acknowledged, and the highest the request in flight carries */
  private ackedLocal = 0;
  private inFlightLocal = 0;
  private saved = 0;
  private fetchImpl: typeof fetch;
  private now: () => number;
  private file: string;

  constructor(private o: HeartbeatOptions) {
    this.fetchImpl = o.fetch ?? ((i, init) => fetch(i, init));
    this.now = o.now ?? Date.now;
    this.startedAt = this.now();
    this.file = join(o.cfg.systemDir, 'cloud-notices.json');
    try {
      if (existsSync(this.file)) {
        const n = Number((JSON.parse(readFileSync(this.file, 'utf8')) as { acked?: number }).acked);
        if (Number.isInteger(n) && n > 0) this.base = n;
      }
    } catch { /* numbering from 0 */ }
  }

  /** whether there is a backend to talk to (a computer made by hand has none) */
  get enabled(): boolean { return !!this.o.cloud.backendUrl && !!this.o.cloud.backendToken; }

  start(): void {
    if (this.timer || !this.enabled) {
      if (!this.enabled) this.o.log.warn('heartbeat: no backend address or token, none will be sent');
      return;
    }
    // soon after the start: the backend learns the computer is up without waiting a whole minute
    setTimeout(() => { void this.tick(); }, 500).unref?.();
    this.timer = setInterval(() => { void this.tick(); }, this.o.cfg.heartbeatMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** the body of a heartbeat now (exported for tests) */
  payload(core: Core): CloudHeartbeat {
    const p = pulse(core, this.now());
    const s = core.ctx.s;
    const info = s.system.cloudInfo();
    const local = s.notifications.noticeSeq();
    this.inFlightLocal = local;
    const notices = s.notifications.noticesSince(this.ackedLocal).slice(-CLOUD_NOTICES_KEPT).map((n) => ({
      seq: this.base + n.seq, at: n.at, bot: n.botName.slice(0, 80), kind: n.kind, ...(n.threadId ? { threadId: n.threadId } : {}),
    }));
    const reason = CloudWakeReason.safeParse(this.o.cfg.wakeReason);
    return {
      busy: p.busy, nextWakeAt: p.nextWakeAt, clients: p.clients, takeover: p.takeover, liveSessions: p.liveSessions, viewers: p.viewers,
      noticeSeq: this.base + local,
      ...(notices.length ? { notices } : {}),
      ...(this.first ? { wake: { at: this.startedAt, reason: reason.success ? reason.data : 'unknown', cold: true } } : {}),
      version: core.ctx.deps.version, revision: this.o.cfg.revision, bootId: core.ctx.bus.bootId, startedAt: this.startedAt,
      ...(p.busyWhy.length ? { busyWhy: p.busyWhy } : {}),
      state: s.system.cloudState(), ...(info?.resetsAt !== undefined ? { resetsAt: info.resetsAt } : {}),
      ...(info?.logins ? { logins: info.logins } : {}), creditKey: s.credit.key(),
      // the devices really paired here, by identity (no tokens): the backend keeps its pairing rows by this
      devices: s.devices.reportedToBackend(this.now()),
    };
  }

  /** one heartbeat; never overlaps another, never throws */
  tick(): Promise<void> {
    this.running ??= this.send().catch(() => undefined).finally(() => { this.running = null; });
    return this.running;
  }

  private async send(): Promise<void> {
    const core = this.o.core();
    if (!core || !this.enabled) return;
    const { backendUrl, backendToken } = this.o.cloud;
    try {
      const res = await this.fetchImpl(`${backendUrl.replace(/\/+$/, '')}/v1/computer/heartbeat`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${backendToken}` },
        body: JSON.stringify(this.payload(core)), signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`the backend answered ${res.status}`);
      const answer = CloudHeartbeatResponseSchema.parse(await res.json());
      this.first = false;
      if (this.failing) this.o.log.info('heartbeat: the backend answers again');
      this.failing = false;
      this.apply(core, answer);
      this.o.onAnswer?.(answer.state);
    } catch (e) {
      // said once per outage, not every minute
      if (!this.failing) this.o.log.warn('heartbeat failed', errMsg(e));
      this.failing = true;
    }
  }

  private apply(core: Core, a: ReturnType<typeof CloudHeartbeatResponseSchema.parse>): void {
    const s = core.ctx.s;
    // what this request carried is the backend's now; and a backend that holds numbers this run hasn't reached (a computer
    // whose files were reset, or a first start) puts this run's numbers after them
    this.ackedLocal = Math.max(this.ackedLocal, this.inFlightLocal);
    const local = s.notifications.noticeSeq();
    if (a.noticeSeq > this.base + local) this.base = a.noticeSeq - local;
    const acked = Math.max(a.noticeSeq, this.base + this.ackedLocal);
    if (acked !== this.saved) {
      this.saved = acked;
      try { writeFileAtomic(this.file, JSON.stringify({ acked }), 0o600); } catch { /* the next answer saves it */ }
    }
    const info = s.system.cloudInfo();
    if (a.state !== s.system.cloudState() || a.resetsAt !== info?.resetsAt || (a.logins && a.logins !== info?.logins)) {
      s.system.setCloudState({ state: a.state, ...(a.resetsAt !== undefined ? { resetsAt: a.resetsAt } : {}), ...(a.logins ? { logins: a.logins } : {}), ...(a.credit ? { credit: a.credit } : {}) });
    } else if (a.credit) {
      s.credit.apply(a.credit);
    }
    for (const m of a.revokedMembers ?? []) s.devices.revokeMember(m);
    // the plan's agents at the same time: the backend's word, by the owner's plan. The core reads the number at every
    // turn (ChatService `takePlace`), so a plan change holds from the next turn; agents already at work finish
    if (a.agentsAtOnce !== undefined && a.agentsAtOnce !== this.o.cloud.maxLiveSessions) {
      this.o.log.info(`heartbeat: the plan works ${a.agentsAtOnce} agents at the same time (was ${this.o.cloud.maxLiveSessions})`);
      this.o.cloud.maxLiveSessions = a.agentsAtOnce;
      s.chat.fillPlaces(); // a larger plan: what waits for a free place starts now
    }
    // LABIB: the owner's time zone and language: a change made while this computer slept
    const here = this.o.locale.get();
    const moved = { ...(a.timeZone && a.timeZone !== here.timeZone ? { timeZone: a.timeZone } : {}), ...(a.locale && a.locale !== here.locale ? { locale: a.locale } : {}) };
    if (Object.keys(moved).length) {
      try { this.o.locale.set(moved); } catch (e) { this.o.log.warn('heartbeat: the time zone or language could not be set', errMsg(e)); }
    }
    s.syncSwitch?.said(a.sync); // LABIB: the owner has one synced Labib (sync/switch.ts)
    // LABIB: the members panel: the backend's whole list of who is suspended now
    if (a.suspendedMembers) s.devices.syncSuspendedMembers(a.suspendedMembers);
  }
}
