/**
 * What the backend looks at by itself every minute (README "Alerts"), beside the job queue so a long backup doesn't hold
 * it up: the servers cloud computers run on, the relay, and whether the nightly copies are made. What it finds goes to
 * `ctx.alerts`. And the readiness check behind `GET /health/ready`.
 */
import { openSecret } from '../panel/totp';
import type { AlertRow } from '../db/tables';
import { PLANS } from '../plans';
import { DAY, MINUTE, errMessage } from '../util';
import type { AlertWhat } from './alerts';
import type { Services } from './index';

const HOUR = 60 * MINUTE;
const WATCH_MS = MINUTE;
/** a server or the relay is told of when it has been away this long: a restart or an update takes less */
const DOWN_CONFIRM_MS = 2 * MINUTE;
const ROOM_CONFIRM_MS = 10 * MINUTE;
/** a server is nearly full with this share of its computers taken */
export const FULL_SHARE = 0.9;
/** or with less memory free than one more of the smallest computers and what the server keeps for itself (hostd MIN_AVAILABLE_MB, 800) */
export const LOW_MEMORY_MB = PLANS.starter.shape.memory * 1024 + 800;
/**
 * A server's computers and their nightly copies share one disk of about 150 GB, and when it is full none of them can write.
 * Low at 30 GB: a fifth of it, and three nights of ten testers' copies (seven nights take about 70 GB), so there are days to
 * act in. Urgent at 12 GB: one Starter computer filling its own disk takes that. Either is over only with `DISK_BACK_MB`
 * more than its limit free, so that a copy written and an old one deleted don't open and close it.
 */
export const DISK_LOW_MB = 30 * 1024;
export const DISK_URGENT_MB = PLANS.starter.shape.disk * 1024;
export const DISK_BACK_MB = 8 * 1024;
/** a computer's newest nightly copy is late when it is older than this */
export const BACKUP_LATE_MS = 36 * HOUR;
/** a new computer's first copy comes with its first night: up to a day and a bit after it was made */
const FIRST_BACKUP_MS = 12 * HOUR;
const BACKUPS_EVERY_MS = HOUR;
const OFFSITE_EVERY_MS = HOUR;
/** a computer that works again after weeks has an old copy off its server until its next one is made: that isn't told */
const OFFSITE_CONFIRM_MS = 90 * MINUTE;
const RELAY_TIMEOUT_MS = 10_000;

export class Watch {
  private timer: ReturnType<typeof setInterval> | null = null;
  private looking = false;
  private counting = false;
  private away = false;
  private lookedAway = 0;
  constructor(private s: Services) {}

  start(everyMs = WATCH_MS): void {
    if (this.timer) return;
    const go = (): void => { void this.tick(); void this.backups(); void this.offsite(); };
    this.timer = setInterval(go, everyMs);
    this.timer.unref?.();
    go();
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }

  /** one look at the servers and the relay, then what is due to be told; of several processes one does it each minute */
  async tick(): Promise<void> {
    if (this.looking) return;
    this.looking = true;
    const { ctx } = this.s;
    try {
      if (!(await ctx.repo.beat('watch', ctx.clock(), WATCH_MS - 10_000))) return;
      const run = (what: string, f: () => Promise<void>) => f().catch((e) => ctx.log(`watch: looking at ${what} failed: ${errMessage(e)}`));
      await Promise.all([run('the servers', () => this.hosts()), run('the relay', () => this.relay()), run('the payment service’s list', () => this.s.billing.tryList())]);
      await ctx.alerts.flushAll();
    } catch (e) { ctx.log(`watch failed: ${errMessage(e)}`); } finally { this.looking = false; }
  }

  private async hosts(): Promise<void> {
    const { ctx, panel } = this.s;
    const rows = await ctx.repo.computeHosts.find({ state: { in: ['active', 'draining'] } });
    const names = new Set(rows.map((r) => r.id));
    const open = new Map((await ctx.alerts.open('host:')).map((a) => [a.id, a]));
    await Promise.all(rows.map(async (h) => {
      const token = openSecret(ctx.config.serverSecret, h.token);
      const p = token ? await panel.probeHost(h.url, token) : null;
      const say = (what: string, title: string, text: string | null, confirmMs: number) =>
        ctx.alerts.state(`host:${h.id}:${what}`, title, text === null ? [] : [{ key: h.id, text }], confirmMs);
      await say('down', `The server ${h.id} doesn’t answer`, p?.reachable ? null : `${h.id}: ${p ? p.error ?? 'no answer' : 'its token can’t be read (was SERVER_SECRET changed?): add the server again'}. Its computers can’t be reached, made or woken`, DOWN_CONFIRM_MS);
      if (!p?.reachable) return; // how full it is isn't known: what was said of it stays
      const active = h.state === 'active';
      const full = active && p.computers !== null && p.maxComputers !== null && p.computers >= Math.max(1, Math.ceil(p.maxComputers * FULL_SHARE));
      await say('full', `The server ${h.id} is nearly full`, full ? `${h.id}: ${p.computers} of ${p.maxComputers} computers. Add a server, or raise its MAX_COMPUTERS if it has the memory` : null, ROOM_CONFIRM_MS);
      const low = p.memAvailableMb !== null && p.memAvailableMb < LOW_MEMORY_MB;
      await say('memory', `The server ${h.id} is short of memory`, low ? `${h.id}: ${p.memAvailableMb} MB free. Computers there may not wake, and under its own limit it stops them all` : null, ROOM_CONFIRM_MS);
      const disk = p.diskFreeMb;
      const disks = { urgent: open.get(`host:${h.id}:disk-urgent`), low: open.get(`host:${h.id}:disk`) };
      const under = (limit: number, was: boolean) => disk !== null && disk < limit + (was ? DISK_BACK_MB : 0);
      const urgent = under(DISK_URGENT_MB, !!disks.urgent);
      // found almost full, it is told as that alone; low before that, it stays low
      const lowDisk = under(DISK_LOW_MB, !!disks.low) && (!urgent || !!disks.low);
      const free = `${h.id}: ${Math.floor((disk ?? 0) / 1024)} GB of disk free`;
      // one that doesn't say (an older hostd) raises nothing, and what was told of it stays: that there is room again isn't known
      const known = (a: AlertRow | undefined, said: unknown = disk) => said !== null || !a?.items.some((i) => i.told);
      if (known(disks.urgent)) await say('disk-urgent', `The disk of the server ${h.id} is almost full`, urgent ? `${free}. When it is full, no computer there can save anything and no nightly copy is made` : null, DOWN_CONFIRM_MS);
      if (known(disks.low)) await say('disk', `The server ${h.id} is low on disk space`, lowDisk ? `${free}. Its computers and their nightly copies share this disk` : null, ROOM_CONFIRM_MS);
      // Ubuntu and Debian say when an update works only after a restart (labib/hostd README, "Updates that need a restart"). Nothing restarts by itself
      if (known(open.get(`host:${h.id}:reboot`), p.rebootRequired)) await say('reboot', `The server ${h.id} needs a restart`, p.rebootRequired ? `${h.id}: a system update is installed and works only after a restart. Nothing is broken, and everything goes on working meanwhile` : null, ROOM_CONFIRM_MS);
      for (const r of p.memoryRestarts) await this.s.computers.ranOutOfMemory(`${h.id}:${r.id}`, r.at).catch((e) => ctx.log(`watch: telling computer ${h.id}:${r.id} about its memory failed: ${errMessage(e)}`));
      await say('image', `The server ${h.id} can’t make computers`, active && p.imagePresent === false ? `${h.id}: the computers’ image isn’t on it` : null, ROOM_CONFIRM_MS);
    }));
    // a server that was removed has no problems
    for (const a of await ctx.alerts.open('host:')) if (!names.has(a.id.split(':')[1]!)) await ctx.alerts.state(a.id, a.title, []);
  }

  private async relay(): Promise<void> {
    const { ctx } = this.s;
    const url = ctx.config.relayHealthUrl;
    if (!url) return;
    let wrong: string | null = null;
    try {
      const res = await (ctx.hostFetch ?? ((i, init) => fetch(i, init)))(url, { signal: AbortSignal.timeout(RELAY_TIMEOUT_MS) });
      if (!res.ok) wrong = `HTTP ${res.status}`;
      await res.body?.cancel().catch(() => undefined);
    } catch (e) { wrong = errMessage(e); }
    await ctx.alerts.state('relay:down', 'The relay doesn’t answer', wrong === null ? [] : [{ key: 'relay', text: `${wrong}. Phones can’t reach the computers through it` }], DOWN_CONFIRM_MS);
  }

  /**
   * The computers whose newest nightly copy is older than `BACKUP_LATE_MS`, once an hour. When a copy was made is asked of
   * the computer's own server only once the time kept here (`pulses`) is too old, so most looks ask nobody anything.
   */
  async backups(): Promise<void> {
    if (this.counting) return;
    this.counting = true;
    const { ctx } = this.s;
    try {
      const now = ctx.clock();
      if (!(await ctx.repo.beat('watch:backups', now, BACKUPS_EVERY_MS - MINUTE))) return;
      const late: AlertWhat[] = [];
      for (const c of await ctx.repo.computers.find({ state: { in: ['running', 'asleep'] }, deletedAt: null })) {
        if (!c.providerId) continue;
        const pulse = `backup:${c.id}`;
        const since = c.createdAt + FIRST_BACKUP_MS;
        let last = (await ctx.repo.pulses.get(pulse))?.at ?? null;
        if (now - Math.max(last ?? 0, since) <= BACKUP_LATE_MS) continue;
        try {
          const newest = Math.max(0, ...(await ctx.compute.listBackups(c.providerId)).filter((b) => b.kind === 'nightly').map((b) => b.createdAt));
          if (newest > (last ?? 0)) { await ctx.repo.beat(pulse, newest, 0); last = newest; }
        } catch { if (last === null) continue; } // its server doesn't answer: that is told by itself
        if (now - Math.max(last ?? 0, since) <= BACKUP_LATE_MS) continue;
        // one is being made (a computer that ran again after weeks): not late yet
        const job = await ctx.repo.jobs.one({ key: `backup:${c.id}:${Math.floor(now / DAY)}`, status: { in: ['queued', 'running'] } });
        if (job && now - job.createdAt < 3 * HOUR) continue;
        late.push({ key: c.id, text: last ? `computer ${c.id}: the last one is ${Math.floor((now - last) / HOUR)} hours old` : `computer ${c.id}: none yet, ${Math.floor((now - c.createdAt) / HOUR)} hours after it was made` });
      }
      await ctx.alerts.state('backups:late', 'Nightly copies are not being made', late);
    } catch (e) { ctx.log(`watch: looking at the nightly copies failed: ${errMessage(e)}`); } finally { this.counting = false; }
  }

  /** once an hour: the computers whose copy off their server is too old, and what should be gone from the store and isn't (services/offsite.ts) */
  async offsite(): Promise<void> {
    if (this.away) return;
    this.away = true;
    const { ctx, offsite } = this.s;
    try {
      const now = ctx.clock();
      // no store: nothing to say, but what was said while there was one is over
      if (!offsite.on && now - this.lookedAway < OFFSITE_EVERY_MS - MINUTE) return;
      this.lookedAway = now;
      if (!offsite.on) { for (const a of await ctx.alerts.open('offsite:')) await ctx.alerts.state(a.id, a.title, []); return; }
      if (!(await ctx.repo.beat('watch:offsite', now, OFFSITE_EVERY_MS - MINUTE))) return;
      const late = (await offsite.states()).filter((x) => x.late);
      await ctx.alerts.state('offsite:late', 'Copies off the servers are not being made', late.map((x) => ({
        key: x.computerId, text: `computer ${x.computerId} on ${x.host}: ${x.backupAt === null ? 'no copy off its server' : `the last one is ${Math.floor((now - x.backupAt) / HOUR)} hours old`}${x.why ? `: ${x.why}` : ''}`,
      })), OFFSITE_CONFIRM_MS);
      const left = await offsite.undeleted();
      await ctx.alerts.state('offsite:delete', 'Copies of deleted or older data are still in the store', left.map((x) => ({ key: x.computerId, text: `computer ${x.computerId}: ${x.objects} object(s) the store hasn’t deleted in two days` })));
    } catch (e) { ctx.log(`watch: looking at the copies off the servers failed: ${errMessage(e)}`); } finally { this.away = false; }
  }
}

/* ---------------------------------------------------------------- readiness */



/** the worker says it is alive this often, and is late (not ready) after `WORKER_LATE_MS` */
export const WORKER_PULSE_MS = 30_000;
export const WORKER_LATE_MS = 3 * MINUTE;
const DB_LIMIT_MS = 2_000;
const READY_CACHE_MS = 5_000;

export interface Readiness { ok: boolean; database: 'ok' | 'down'; worker: 'ok' | 'late' | 'unknown' }

/**
 * Can this backend do its work: the database answers within two seconds, and a worker (this process's or another's) was
 * alive lately. The answer is kept some seconds and one question is asked at a time, so it can be asked as often as anyone likes.
 */
export function readiness(s: Services, limitMs = DB_LIMIT_MS): () => Promise<Readiness> {
  const { ctx } = s;
  let asking: Promise<number | null> | null = null;
  let kept: { at: number; is: Readiness } | null = null;
  const ask = (): Promise<number | null> => (asking ??= ctx.repo.pulses.get('worker').then((r) => r?.at ?? null).finally(() => { asking = null; }));
  return async () => {
    const now = ctx.clock();
    if (kept && now - kept.at < READY_CACHE_MS && now >= kept.at) return kept.is;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let is: Readiness;
    try {
      const at = await Promise.race([ask(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('timeout')), limitMs); })]);
      const alive = at !== null && now - at <= WORKER_LATE_MS;
      is = { ok: alive, database: 'ok', worker: alive ? 'ok' : 'late' };
    } catch { is = { ok: false, database: 'down', worker: 'unknown' }; } finally { clearTimeout(timer); }
    kept = { at: now, is };
    return is;
  };
}
