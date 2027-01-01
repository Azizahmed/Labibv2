import {
  CLOUD_DESKTOP_LINK_TTL_S, CLOUD_NOTICES_KEPT, PAIRED_DEVICES_MAX, buildPairUrl,
  type CloudAccessLog, type CloudBackupList, type CloudComputer, type CloudDesktopLink, type CloudHeartbeat, type CloudHeartbeatResponse, type CloudNotices, type CloudPairResponse,
  type CloudPairedDevice, type CloudPairedDevices, type CloudRepair, type CloudRepairRequest, type CloudRepairResponse, type CloudRepairState, type ControlDevicesSnapshot,
} from '@appubot/protocol';
import { ConnectTicketResponseSchema, fromBase64Url, makeConnectTicket, roomIdForPublicKey, CONNECT_TICKET_TTL_MS } from '@appubot/protocol';
import type { ControlTarget } from '../adapters/compute/types';
import { computerEnv, computerFromBackendToken, controlTokenFor, enqueue, readBackendToken, type Ctx } from '../context';
import type { AccountRow, ComputerRow, NoticeRow, PairingRow, PaymentRow, SubscriptionRow, TeamRow } from '../db/tables';
import { E, isNoRoom, isRefusal } from '../errors';
import { PLANS } from '../plans';
import { DAY, MINUTE, errMessage, newId } from '../util';

/** a computer gets its first nightly copy only once it is this old (and was made before today), and a nightly copy is not repeated within this gap */
const NIGHTLY_MIN_AGE = 6 * 60 * MINUTE;
const NIGHTLY_MIN_GAP = 12 * 60 * MINUTE;
/** a nightly copy its server had no room for is tried again this much later, the same day; the next day has its own */
export const NO_ROOM_RETRY_MS = 3 * 60 * MINUTE;
/** and it is over when no copy was skipped for two tries and a bit */
const NO_ROOM_QUIET_MS = 7 * 60 * MINUTE;
/** what the customer reads when a fix began without a fresh copy, because its server had no room for one */
export const NO_ROOM_NOTE = {
  en: 'There wasn’t enough room to save a fresh copy first. Your files stay as they are.',
  ar: 'لا توجد مساحة كافية لحفظ نسخة جديدة. الملفات باقية كما هي.',
};
import { actingAdmins, refundGoesTo } from './leaving';
import { movingLine, type MoveService } from './moves';
import type { OffsiteService } from './offsite';
import { syncOn } from './oneLabib';
import { computerRuns } from './runner';
import { FIRST, dueReminder, keptMail } from './keptMail';
import { canOpen, computerOf, computerView, subOf, teamLogins, teamOwnerId, type Owner } from './views';

/** how long a pairing may wait for a sleeping computer (the client waits CLOUD_PAIR_WAIT_MS = 240 s for the answer) */
const WAKE_WAIT_MS = 200_000;
const MAX_NOTICES = CLOUD_NOTICES_KEPT;
/** the notices the backend itself makes; every other comes from the computer */
type OwnNotice = 'credit_low' | 'out_of_memory';
const isOwn = (kind: NoticeRow['kind']): kind is OwnNotice => kind === 'credit_low' || kind === 'out_of_memory';
/** a computer that runs out of memory again and again tells its owner once in this long */
const OUT_OF_MEMORY_EVERY_MS = 60 * MINUTE;
/** a computer opened for a copy closes after this long, however busy, unless its owner asks again */
const OPEN_MS = 6 * 60 * MINUTE;
/** a reminder's email that was refused for good is asked for again after this long */
const REMIND_AGAIN_MS = 6 * 60 * MINUTE;
/** a plan that ends while an agent works: its stop waits this long at most for it to finish */
const STOP_WAIT_MS = 30 * MINUTE;
/**
 * An agent is at work, as far as a heartbeat says: not only something that keeps the computer up, like a screen watched
 * a question nobody has answered, or a channel left connected (the words are apps/headless pulse.ts's). One from before it said why counts when busy.
 */
const agentWorks = (hb: CloudHeartbeat): boolean => hb.busy && (hb.busyWhy?.some((w) => /^(\d+ turns?|computer use)$/.test(w)) ?? true);
const OPEN_FAILED = 'Your cloud computer couldn’t be opened this time. Nothing was lost; try again in a moment.';
/** stopped by its plan: kept, and opened only for a copy */
const isEnded = (c: ComputerRow): boolean => c.state === 'export-only' || c.state === 'on-hold';

/**
 * What the apps show when a size didn't happen (English here; the apps say it in Arabic by these exact words,
 * labib/packages/ui serverWords): a resize given up keeps the computer as it was, a new computer the host refused stops.
 */
const RESIZE_NOT_APPLIED = { message: 'Your computer couldn’t change to your new plan’s size, so it keeps the size it had. Write to support@labib.bot and we’ll sort it out.' } as const;
const CREATE_REFUSED = { message: 'Your computer couldn’t be set up at your plan’s size. Write to support@labib.bot and we’ll sort it out.' } as const;
/** the resize line stays until a resize works or the plan is bought again: a wake doesn't clear it */
const keptLine = (c: ComputerRow): string | null => (c.message === RESIZE_NOT_APPLIED.message ? c.message : null);

/** who is asking, and as what, about which computer */
export interface Target { owner: Owner; role: 'owner' | 'admin' | 'member'; team?: TeamRow }

/**
 * How long a pairing row may go unreported by the computer before it is dropped as one that never completed. A pairing
 * code lives 5 minutes (the core's default for `startPairing`); the rest is room for the phone to finish pairing and for
 * the next heartbeat (every minute) to carry it.
 */
export const PENDING_PAIRING_GRACE_MS = 15 * MINUTE;
/** a pairing nobody has completed: never seen since it was made (`pair` stores both times alike) */
const isPending = (d: PairingRow): boolean => d.lastSeenAt <= d.pairedAt;

/** a removed device or member, or a member's change, that a computer has to be told of */
interface Revoke { deviceId?: string; /** the person removed it, nobody made room */ person?: boolean; memberId?: string; role?: 'owner' | 'full'; suspend?: boolean }

export class ComputerService {
  /** moves between servers (services/moves.ts); set by `createServices` */
  moves?: MoveService;
  /** and the copies off the servers */
  offsite?: OffsiteService;
  constructor(private ctx: Ctx) {}

  /* --------------------------------------------------------------- helpers */

  private target(c: ComputerRow): ControlTarget {
    if (!c.publicUrl) throw E.notReady();
    return { computerId: c.id, publicUrl: c.publicUrl, controlToken: controlTokenFor(this.ctx, c.id) };
  }

  /** the last time written per computer: two entries in one millisecond still list newest first (`at` strictly grows) */
  private lastLogAt = new Map<string, number>();

  async log(computerId: string, action: string, actor: 'system' | 'user' | 'support', reason?: string): Promise<void> {
    const at = Math.max(this.ctx.clock(), (this.lastLogAt.get(computerId) ?? 0) + 1);
    this.lastLogAt.set(computerId, at);
    await this.ctx.repo.accessLog.insert({ id: newId('log'), computerId, at, action, actor, reason: reason ?? null });
  }

  /** the computer, or the refusal its state calls for (`requireMode` of the apps' fake: no plan, still setting up, on hold, ended, suspended) */
  async usable(o: Owner): Promise<{ c: ComputerRow; sub: SubscriptionRow | undefined }> {
    const c = await computerOf(this.ctx, o);
    const sub = await subOf(this.ctx, o);
    if (!c) throw E.noSubscription();
    switch (c.state) {
      case 'deleted': throw E.noSubscription();
      case 'provisioning': throw E.notReady();
      case 'failed': throw E.notReady('Setting up didn’t finish; support is on it.');
      case 'on-hold': throw E.onHold();
      case 'export-only': throw E.exportOnly();
      case 'suspended': throw E.suspended();
      default:
        if (c.moving) throw E.notReady(movingLine(c));
        return { c, sub };
    }
  }

  view(o: Owner): Promise<CloudComputer> { return computerView(this.ctx, o); }

  /* -------------------------------------------------- waking and waiting */

  /** mark a sleeping computer as waking and queue the wake (once) */
  async wake(c: ComputerRow, reason: string): Promise<ComputerRow> {
    if ((c.state !== 'asleep' && c.state !== 'stopped') || c.moving) return c;
    const next = (await this.ctx.repo.computers.update(c.id, { state: 'waking', lastActiveAt: this.ctx.clock() }))!;
    await enqueue(this.ctx, 'computer.wake', { computerId: c.id, reason }, { key: `wake:${c.id}` });
    return next;
  }

  /** wake it if need be and wait until it runs (the worker does the waking) */
  async awake(o: Owner, reason: string, timeoutMs = WAKE_WAIT_MS): Promise<ComputerRow> {
    let { c } = await this.usable(o);
    c = await this.wake(c, reason);
    const t0 = this.ctx.clock();
    while (c.state === 'waking') {
      if (c.moving) throw E.notReady(movingLine(c));
      if (this.ctx.clock() - t0 > timeoutMs) throw E.notReady('Your cloud computer is taking a while to wake up. Try again in a moment.');
      await this.ctx.sleep(250);
      c = (await this.ctx.repo.computers.get(c.id)) ?? c;
    }
    if (c.state !== 'running') return (await this.usable(o)).c;
    await this.ctx.repo.computers.update(c.id, { lastActiveAt: this.ctx.clock() });
    return c;
  }

  /* ----------------------------------------------- what the apps ask for */

  async start(o: Owner): Promise<CloudComputer> {
    const { c } = await this.usable(o);
    if (c.state === 'asleep' || c.state === 'stopped') await this.wake(c, 'client');
    else await this.ctx.repo.computers.update(c.id, { lastActiveAt: this.ctx.clock() });
    return this.view(o);
  }

  /**
   * "Download my agents and files": the computer runs, woken if it sleeps. On hold or after the plan ended it is opened
   * for the copy only: its owner can connect to it and take what is there, but no agent, routine or channel runs.
   */
  async exportStart(t: Target): Promise<CloudComputer> {
    const o = t.owner;
    const kept = await computerOf(this.ctx, o);
    if (kept?.moving) throw E.notReady(movingLine(kept));
    if (kept && canOpen(kept, this.ctx.clock()) && t.role !== 'member') return this.open(kept, o);
    const { c } = await this.usable(o);
    if (c.state === 'asleep' || c.state === 'stopped') await this.wake(c, 'export');
    await this.log(c.id, 'instance.export', 'user', 'download my bots');
    return this.view(o);
  }

  private async open(c: ComputerRow, o: Owner): Promise<CloudComputer> {
    const now = this.ctx.clock();
    await this.ctx.repo.computers.update(c.id, { openState: c.openState ?? 'starting', openUntil: now + OPEN_MS, lastActiveAt: now, message: null });
    if (!c.openState) await this.log(c.id, 'instance.export', 'user', 'opened for a copy');
    if (c.openState !== 'ready') await enqueue(this.ctx, 'computer.open', { computerId: c.id }, { key: `open:${c.id}` });
    return this.view(o);
  }

  /** the computer to connect a device to: one that works, or one its owner had opened for a copy (waited for) */
  private async reachable(t: Target, reason: string): Promise<ComputerRow> {
    let c = await computerOf(this.ctx, t.owner);
    if (!c || !isEnded(c) || !c.openState || t.role === 'member') return this.awake(t.owner, reason);
    const t0 = this.ctx.clock();
    while (c && isEnded(c) && c.openState === 'starting') {
      if (this.ctx.clock() - t0 > WAKE_WAIT_MS) throw E.notReady('Your cloud computer is taking a while to open. Try again in a moment.');
      await this.ctx.sleep(250);
      c = await this.ctx.repo.computers.get(c.id);
    }
    if (!c || !isEnded(c)) return this.awake(t.owner, reason);
    if (c.openState !== 'ready') throw E.notReady(OPEN_FAILED);
    return (await this.ctx.repo.computers.update(c.id, { lastActiveAt: this.ctx.clock() }))!;
  }

  /** `POST /v1/computer/delete`: a computer kept after its plan ended goes now, not at the end of its 60 days. */
  async deleteNow(o: Owner): Promise<CloudComputer> {
    const c = await computerOf(this.ctx, o);
    if (!c || c.state === 'deleted') throw E.noSubscription();
    if (!isEnded(c)) throw E.conflict('Your plan is still going. Cancel it first; what’s in the cloud can be deleted once it ends.');
    await this.ctx.repo.computers.update(c.id, { exportUntil: this.ctx.clock(), openState: null, openUntil: null });
    await this.ctx.repo.jobs.deleteWhere({ key: `delete:${c.id}`, status: 'queued' });
    await enqueue(this.ctx, 'computer.delete', { computerId: c.id }, { key: `delete:${c.id}` });
    await this.log(c.id, 'instance.delete_asked', 'user');
    return this.view(o);
  }

  async desktop(o: Owner): Promise<CloudDesktopLink> {
    const c = await this.awake(o, 'client');
    const link = await this.ctx.control.desktop(this.target(c), CLOUD_DESKTOP_LINK_TTL_S);
    await this.log(c.id, 'instance.signed_url', 'user', 'open desktop');
    return { websocketUrl: link.websocketUrl, expiresAt: this.ctx.clock() + CLOUD_DESKTOP_LINK_TTL_S * 1000, ...(link.pageUrl ? { pageUrl: link.pageUrl } : {}) };
  }

  /**
   * A notice from the backend itself on the computers of Labib's operator accounts (`ALERT_ACCOUNTS`): today only
   * `credit_low`, the compute provider's prepaid credit (docs/PLAN.md, 5.5). At most one a day per computer; customers'
   * computers never get one. Returns how many computers were told.
   */
  async operatorNotice(kind: 'credit_low'): Promise<number> {
    const now = this.ctx.clock();
    let told = 0;
    for (const email of this.ctx.config.alertAccounts) {
      const account = await this.ctx.repo.accounts.one({ email });
      if (!account?.emailVerified || account.deletedAt) continue;
      const c = await this.ctx.repo.computers.one({ ownerKind: 'account', ownerId: account.id, deletedAt: null });
      if (!c) continue;
      if ((await this.ctx.repo.notices.count({ computerId: c.id, kind, at: { gt: now - DAY } })) > 0) continue;
      await this.ownNotice(c, kind, now);
      told += 1;
    }
    return told;
  }

  /**
   * The computer on this machine ran out of memory at `at` and its server started it again (hostd's `memoryRestarts`, which
   * names it for a day, so this is called every minute with the same time): one notice a restart, and one an hour at most
   * for a computer that goes on running out.
   */
  async ranOutOfMemory(providerId: string, at: number): Promise<boolean> {
    const c = await this.ctx.repo.computers.one({ providerId, deletedAt: null });
    if (!c || !(await this.ctx.repo.beat(`memory:${c.id}`, at, OUT_OF_MEMORY_EVERY_MS))) return false;
    await this.ownNotice(c, 'out_of_memory', Math.min(at, this.ctx.clock()));
    await this.log(c.id, 'instance.out_of_memory', 'system', 'it ran out of memory and started again');
    return true;
  }
  /** a notice of the backend's own, after the computer's last one */
  private async ownNotice(c: ComputerRow, kind: OwnNotice, at: number): Promise<void> {
    const row = await this.ctx.repo.changeComputer(c.id, (r) => ({ noticeSeq: r.noticeSeq + 1 }));
    if (!row) return;
    await this.ctx.repo.notices.insert({ id: `${c.id}:${row.noticeSeq}`, computerId: c.id, seq: row.noticeSeq, at, bot: 'Labib', kind, threadId: null });
  }

  /** `knows`: the kinds an app says it can read beyond the first ones; an app that says nothing gets no other, because it refuses the whole answer over one */
  async notices(o: Owner, after: number, knows: readonly string[] = []): Promise<CloudNotices> {
    const c = await computerOf(this.ctx, o);
    if (!c) return { seq: 0, items: [] };
    const rows = await this.ctx.repo.notices.find({ computerId: c.id, seq: { gt: after } }, { orderBy: ['seq', 'asc'], limit: MAX_NOTICES });
    return { seq: c.noticeSeq, items: rows.filter((n) => n.kind !== 'out_of_memory' || knows.includes(n.kind)).map((n) => ({ seq: n.seq, at: n.at, bot: n.bot, kind: n.kind, ...(n.threadId ? { threadId: n.threadId } : {}) })) };
  }

  async accessLog(o: Owner): Promise<CloudAccessLog> {
    const c = await computerOf(this.ctx, o);
    if (!c) return { items: [] };
    const rows = await this.ctx.repo.accessLog.find({ computerId: c.id }, { orderBy: ['at', 'desc'], limit: 100 });
    return { items: rows.map((r) => ({ at: r.at, action: r.action, actor: r.actor, ...(r.reason ? { reason: r.reason } : {}) })) };
  }

  /* -------------------------------------------------------------- pairing */

  private async deviceList(c: ComputerRow, scopeAccount: string | null): Promise<PairingRow[]> {
    return this.ctx.repo.pairings.find({ computerId: c.id, ...(scopeAccount ? { accountId: scopeAccount } : {}) }, { orderBy: ['lastSeenAt', 'asc'] });
  }

  /**
   * `POST /v1/computer/pair`: wake the computer and wait for it, ask its control API for a pairing, and answer with the
   * code and the key to pin. A computer that already keeps the most devices makes room for a new one (`replaced`),
   * unless this is a device coming back (same `identity`). Who goes: first a pairing nobody has completed (never seen
   * since it was made), then the one unused longest; never `keep`, the device that is asking (the desktop making a code
   * for a phone must not cut its own link to make room for the phone).
   */
  async pair(account: AccountRow, t: Target, req: { device: { name: string; platform: string }; role?: 'owner' | 'full'; identity?: string; keep?: string }): Promise<CloudPairResponse> {
    const c = await this.reachable(t, 'client');
    const isTeam = t.owner.kind === 'team';
    const role: 'owner' | 'full' = isTeam ? (t.role === 'admin' ? 'owner' : 'full') : (req.role ?? 'owner');
    const deviceId = req.identity ?? newId('dev');
    // a team's computer: each person keeps their own devices (the limit counts theirs); a personal one counts them all
    const mine = await this.deviceList(c, isTeam ? account.id : null);
    const replaced: CloudPairedDevice[] = [];
    if (!mine.some((d) => d.deviceId === deviceId)) {
      // `mine` is oldest `lastSeenAt` first; a stable sort then puts the never-seen pairings in front of the real ones
      const order = mine.filter((d) => d.deviceId !== req.keep).sort((a, b) => Number(isPending(b)) - Number(isPending(a)));
      for (const d of order.slice(0, Math.max(0, mine.length - (PAIRED_DEVICES_MAX - 1)))) {
        await this.ctx.repo.pairings.delete(d.id);
        await this.revokeDevice(c, d.deviceId);
        replaced.push(this.deviceView(d));
      }
    }
    const info = await this.ctx.control.pairing(this.target(c), {
      role, device: { name: req.device.name, platform: req.device.platform },
      ...(isTeam ? { member: { id: account.id, email: account.email } } : {}),
    });
    const now = this.ctx.clock();
    const row: PairingRow = {
      id: `${c.id}:${deviceId}`, computerId: c.id, accountId: account.id, deviceId, name: req.device.name, platform: req.device.platform, role, memberId: isTeam ? account.id : null, pairedAt: now, lastSeenAt: now,
    };
    const had = await this.ctx.repo.pairings.get(row.id);
    if (had) await this.ctx.repo.pairings.update(row.id, { name: row.name, platform: row.platform, role, pairedAt: now, lastSeenAt: now, accountId: account.id });
    else await this.ctx.repo.pairings.insert(row);
    await this.log(c.id, 'control.pairing', 'user', isTeam ? account.email : `${req.device.platform} ${role}`);
    return {
      code: info.code, hosts: info.hosts, port: info.port, hostName: info.hostName, key: info.key, role, expiresAt: info.expiresAt,
      url: buildPairUrl({ hosts: info.hosts, port: info.port, code: info.code, hostName: info.hostName, connectKey: info.key }),
      ...(replaced.length ? { replaced } : {}),
    };
  }

  private deviceView(d: PairingRow): CloudPairedDevice { return { id: d.deviceId, name: d.name, platform: d.platform, pairedAt: d.pairedAt, lastSeenAt: d.lastSeenAt }; }

  /** the paired devices (a team's computer: only this person's own). Read from the backend's own record: never wakes it. */
  async devices(account: AccountRow, o: Owner): Promise<CloudPairedDevices> {
    const c = await computerOf(this.ctx, o);
    if (!c) return { devices: [], max: PAIRED_DEVICES_MAX };
    return { devices: (await this.deviceList(c, o.kind === 'team' ? account.id : null)).map((d) => this.deviceView(d)), max: PAIRED_DEVICES_MAX };
  }

  async removeDevice(account: AccountRow, o: Owner, deviceId: string): Promise<CloudPairedDevices> {
    const c = await computerOf(this.ctx, o);
    if (c) {
      const d = await this.ctx.repo.pairings.get(`${c.id}:${deviceId}`);
      if (d && (o.kind === 'account' || d.accountId === account.id)) {
        await this.ctx.repo.pairings.delete(d.id);
        await this.revokeDevice(c, deviceId, true);
        await this.log(c.id, 'control.device_removed', 'user', d.name);
      }
    }
    return this.devices(account, o);
  }

  /** tell the computer to drop a device now, or when it next runs (a stopped computer can't be asked) */
  private async revokeDevice(c: ComputerRow, deviceId: string, person = false): Promise<void> {
    await enqueue(this.ctx, 'computer.revoke', { computerId: c.id, deviceId, ...(person ? { person } : {}) }, { key: `revoke:${c.id}:device:${deviceId}` });
  }
  async revokeMember(computerId: string, memberId: string): Promise<void> {
    await this.ctx.repo.pairings.deleteWhere({ computerId, memberId });
    await enqueue(this.ctx, 'computer.revoke', { computerId, memberId }, { key: `revoke:${computerId}:member:${memberId}` });
  }
  /**
   * The members panel: a member was suspended or let back in. Suspended, their pairings go as a removed member's do. The
   * computer is told what the team's record says when the job runs (not what was asked when it was queued), so a suspend
   * and its undo made while the computer slept land as the last of the two.
   */
  async memberSuspended(computerId: string, memberId: string, suspended: boolean): Promise<void> {
    if (suspended) await this.ctx.repo.pairings.deleteWhere({ computerId, memberId });
    await enqueue(this.ctx, 'computer.revoke', { computerId, memberId, suspend: true }, { key: `suspend:${computerId}:${memberId}` });
  }
  /** when a device of this member last used the computer (0: none paired) */
  async memberLastSeen(computerId: string, memberId: string): Promise<number> {
    return Math.max(0, ...(await this.ctx.repo.pairings.find({ computerId, memberId })).map((p) => p.lastSeenAt));
  }
  async memberRole(computerId: string, memberId: string, role: 'owner' | 'full'): Promise<void> {
    for (const p of await this.ctx.repo.pairings.find({ computerId, memberId })) await this.ctx.repo.pairings.update(p.id, { role });
    await enqueue(this.ctx, 'computer.revoke', { computerId, memberId, role }, { key: `role:${computerId}:${memberId}` });
  }

  /* -------------------------------------------------------- fix the computer */

  async backups(o: Owner): Promise<CloudBackupList> {
    const { c } = await this.usable(o);
    if (!c.providerId) throw E.notReady();
    return { backups: await this.ctx.compute.listBackups(c.providerId), asOf: this.ctx.clock() };
  }

  /**
   * `POST /v1/computer/repair`: Update, Recover or Reset. It runs on the worker (`computer.repair`) and its progress rides
   * `computer().repair`. The same `requestId` is the same repair.
   */
  async repair(o: Owner, req: CloudRepairRequest): Promise<CloudRepairResponse> {
    const { c } = await this.usable(o);
    const now = this.ctx.clock();
    const id = req.requestId ? `rep_${req.requestId}` : newId('rep');
    if (c.repair && !['done', 'failed'].includes(c.repair.state)) {
      if (c.repair.id === id || c.repair.kind === req.kind) return { repair: c.repair };
      throw E.repairRunning();
    }
    if (c.repair && c.repair.id === id) return { repair: c.repair };
    if (req.kind === 'update' && (c.version ?? 0) >= this.ctx.config.COMPUTER_IMAGE_REVISION) {
      return { repair: null, message: `Your cloud computer is already on the newest version (${this.ctx.config.COMPUTER_IMAGE_REVISION}). If it isn’t working, try Recover.` };
    }
    if (req.kind === 'reset' && req.confirm !== 'reset') throw E.invalid('Reset needs confirming: type reset.');
    let backup;
    if (req.kind === 'reset') {
      const list = await this.ctx.compute.listBackups(c.providerId!);
      backup = list.find((b) => b.id === req.backupId) ?? list.find((b) => b.kind === 'nightly');
      if (!backup) throw E.conflict('There is no saved copy to go back to yet.');
    }
    const repair: CloudRepair = {
      id, kind: req.kind, state: 'queued', startedAt: now, updatedAt: now, ...(backup ? { backup } : {}),
      ...(c.version !== null ? { fromVersion: c.version } : {}), toVersion: this.ctx.config.COMPUTER_IMAGE_REVISION, notes: [],
    };
    await this.ctx.repo.computers.update(c.id, { repair });
    await enqueue(this.ctx, 'computer.repair', { computerId: c.id, repairId: id }, { key: `repair:${id}` });
    await this.log(c.id, `instance.repair.${req.kind}`, 'user');
    return { repair };
  }

  private async step(c: ComputerRow, state: CloudRepairState, patch: Partial<CloudRepair> = {}): Promise<ComputerRow> {
    const now = this.ctx.clock();
    const repair = { ...c.repair!, state, updatedAt: now, ...(state === 'done' || state === 'failed' ? { finishedAt: now } : {}), ...patch };
    return (await this.ctx.repo.computers.update(c.id, { repair }))!;
  }

  /** in the owner's language; in both while it isn't known */
  private async noRoomNotes(c: ComputerRow): Promise<string[]> {
    const id = c.ownerKind === 'account' ? c.ownerId : await teamOwnerId(this.ctx, c.ownerId);
    const locale = id ? (await this.ctx.repo.accounts.get(id))?.locale : null;
    return locale?.startsWith('ar') ? [NO_ROOM_NOTE.ar] : locale?.startsWith('en') ? [NO_ROOM_NOTE.en] : [NO_ROOM_NOTE.ar, NO_ROOM_NOTE.en];
  }

  /** the repair, step by step (a job): save a copy, rebuild on the latest image, put the files back, start Labib */
  async runRepair(computerId: string, repairId: string): Promise<void> {
    let c = await this.ctx.repo.computers.get(computerId);
    if (!c?.repair || c.repair.id !== repairId || ['done', 'failed'].includes(c.repair.state) || !c.providerId) return;
    const kind = c.repair.kind;
    const notes = [...c.repair.notes];
    try {
      c = await this.step(c, 'backing-up');
      let saved = c.repair!.backup;
      let asTheyAre = false;
      if (kind !== 'reset') {
        try { saved = await this.ctx.compute.createBackup(c.providerId!, 'manual'); } catch (e) {
          // no room: the files on the computer are fine and newer than any copy, so an older copy is not put over them
          if (isNoRoom(e)) { asTheyAre = true; notes.push(...(await this.noRoomNotes(c))); this.ctx.log(`repair ${repairId}: no fresh copy first (${errMessage(e)})`); }
          else notes.push(`Couldn’t save a fresh copy first, so the newest nightly copy is used (${errMessage(e).slice(0, 80)}).`);
        }
        if (!saved && !asTheyAre && kind === 'recover') saved = (await this.ctx.compute.listBackups(c.providerId!))[0];
      }
      // the phones and Macs paired now, read before the rebuild and the copy put back, and merged in after: a computer
      // put back to an older copy keeps every device paired since (protocol `ControlDevicesSnapshotSchema`). Held only in
      // this run (a computer that doesn't answer is repaired anyway, with a note).
      let devices: ControlDevicesSnapshot | null = null;
      try { devices = await this.ctx.control.saveDevices(this.target(c)); } catch (e) { notes.push(`Couldn’t read the paired devices first, so a device paired after the copy may need pairing again (${errMessage(e).slice(0, 80)}).`); }
      c = await this.step(c, 'rebuilding', { notes, ...(saved ? { backup: saved } : {}) });
      await this.ctx.compute.rebuild(c.providerId!);
      if (saved && kind !== 'update') {
        c = await this.step(c, 'restoring');
        await this.ctx.compute.restoreBackup(c.providerId!, saved.id);
      }
      c = await this.step(c, 'starting');
      await this.bootstrap(c);
      if (devices) {
        c = (await this.ctx.repo.computers.get(c.id))!;
        try { await this.ctx.control.restoreDevices(this.target(c), devices); } catch (e) { notes.push(`Couldn’t put the paired devices back, so some may need pairing again (${errMessage(e).slice(0, 80)}).`); await this.step(c, 'starting', { notes }); }
      }
      await this.ctx.repo.computers.update(c.id, { version: this.ctx.config.COMPUTER_IMAGE_REVISION, state: 'running', lastActiveAt: this.ctx.clock() });
      c = (await this.ctx.repo.computers.get(c.id))!;
      await this.step(c, 'done', { toVersion: this.ctx.config.COMPUTER_IMAGE_REVISION, message: kind === 'update' ? 'Your computer is on the newest version.' : 'Done.' });
    } catch (e) {
      const cur = await this.ctx.repo.computers.get(computerId);
      if (cur?.repair) await this.step(cur, 'failed', { notes, message: `It didn’t finish: ${errMessage(e).slice(0, 160)}. Nothing was deleted; try again or write to support.` });
    }
  }

  /* ------------------------------------------------------ the computer calls */

  /** whether this computer may work, and until when it is kept: what it shows, and what holds its agents back */
  private stateFor(c: ComputerRow): { state: 'ok' | 'on-hold' | 'export-only'; resetsAt?: number } {
    if (c.state !== 'on-hold' && c.state !== 'export-only') return { state: 'ok' };
    return { state: c.state, ...(c.exportUntil ? { resetsAt: c.exportUntil } : {}) };
  }

  /** `GET /v1/computer/standing`: a computer that is starting asks before it starts anything (it may have been asleep when its plan ended) */
  async standing(bearer: string | null): Promise<{ state: 'ok' | 'on-hold' | 'export-only'; resetsAt?: number }> {
    const { c, own } = await this.caller(bearer);
    return own ? this.stateFor(c) : { state: 'on-hold' };
  }
  /**
   * The computer behind a backend token. `own` false: a copy of it that isn't the one the row names, either the one a move
   * is making (it says so to the move) or the one a move left behind. Such a copy is always told `on-hold`, so it never
   * works, even if its host starts it by mistake.
   */
  private async caller(bearer: string | null): Promise<{ c: ComputerRow; own: boolean }> {
    const t = readBackendToken(this.ctx, bearer);
    const c = t ? await this.ctx.repo.computers.get(t.id) : undefined;
    if (!t || !c || c.state === 'deleted') throw E.unauthorized('Unknown computer.');
    const own = t.gen === (c.tokenGen ?? 0);
    if (!own) await this.moves?.heard(c.id, t.gen);
    return { c, own };
  }

  /** the computer's own call: it is alive (and busy or not); the answer says what state to show and when we'd sleep it */
  async heartbeat(bearer: string | null, hb: CloudHeartbeat): Promise<CloudHeartbeatResponse> {
    const { c, own } = await this.caller(bearer);
    const now = this.ctx.clock();
    if (!own) return { state: 'on-hold', idleSleepSeconds: this.ctx.config.IDLE_MINUTES * 60, noticeSeq: c.noticeSeq };
    const inUse = hb.busy || hb.clients > 0 || hb.takeover || (hb.viewers ?? 0) > 0;
    // the computer says it is awake, so a "waking"/"asleep" row is brought right (it was woken by something other than us:
    // a knock of the apps or Telegram on its address). Woken, it gets a whole idle window: its first heartbeat can come
    // before the app that knocked has connected, and the old lastActiveAt would have the next sweep pause it again at once.
    // while it is being moved its state is the move's: one last heartbeat changes nothing about it
    const woke = !c.moving && (c.state === 'asleep' || c.state === 'waking');
    const state = woke ? 'running' : c.state;
    // (on the row as it is now: a notice of the backend's own may take the next number meanwhile)
    const row = await this.ctx.repo.changeComputer(c.id, (r) => ({
      lastHeartbeatAt: now, nextWakeAt: hb.nextWakeAt ?? null, state, ...(inUse || woke ? { lastActiveAt: now } : {}), agentBusy: agentWorks(hb),
      ...(hb.revision !== undefined ? { version: hb.revision } : {}), noticeSeq: Math.max(r.noticeSeq, hb.noticeSeq),
    }));
    const counted = Math.max(row?.noticeSeq ?? c.noticeSeq, hb.noticeSeq);
    if (hb.devices) await this.syncDevices(c, hb.devices, now);
    let top = counted;
    for (const n of hb.notices ?? []) {
      const rowId = `${c.id}:${n.seq}`;
      const there = await this.ctx.repo.notices.get(rowId);
      if (!there) await this.ctx.repo.notices.insert({ id: rowId, computerId: c.id, seq: n.seq, at: n.at, bot: n.bot, kind: n.kind, threadId: n.threadId ?? null });
      else if (isOwn(there.kind) && !isOwn(n.kind)) {
        // LABIB: the backend's own notice (`ownNotice`) took this number before the computer learned of it: the
        // computer's goes after, and the answer's higher noticeSeq moves the computer's numbering past it
        top += 1;
        await this.ctx.repo.notices.insert({ id: `${c.id}:${top}`, computerId: c.id, seq: top, at: n.at, bot: n.bot, kind: n.kind, threadId: n.threadId ?? null });
      }
    }
    if (top > counted) await this.ctx.repo.computers.update(c.id, { noticeSeq: top });
    await this.ctx.repo.notices.deleteWhere({ computerId: c.id, seq: { lte: top - MAX_NOTICES } });
    // the plan's agents at the same time, by the computer's owner (never by anything the computer says): the core
    // refuses a turn past it. No plan on record (a computer being kept after its plan ended): nothing is said
    const sub = await subOf(this.ctx, { kind: c.ownerKind, id: c.ownerId });
    const agentsAtOnce = sub ? PLANS[sub.plan]?.agentsAtOnce : undefined;
    // a team's computer: who is suspended now, whole (it catches a computer that slept through the call, or was restored)
    const suspendedMembers = c.ownerKind === 'team' ? (await this.ctx.repo.teamMemberStates.find({ teamId: c.ownerId })).filter((r) => r.suspendedAt).map((r) => r.accountId).slice(0, 500) : undefined;
    // one person's computer: whether it is a copy of their one synced Labib
    const owner = c.ownerKind === 'account' ? await this.ctx.repo.accounts.get(c.ownerId) : undefined;
    const sync = !!owner && (await syncOn(this.ctx, owner));
    return { ...this.stateFor(c), idleSleepSeconds: this.ctx.config.IDLE_MINUTES * 60, noticeSeq: top, ...(agentsAtOnce ? { agentsAtOnce } : {}), ...(suspendedMembers ? { suspendedMembers } : {}), ...(sync ? { sync } : {}), ...(owner?.timeZone ? { timeZone: owner.timeZone } : {}), ...(owner?.locale ? { locale: owner.locale } : {}) };
  }

  /**
   * The computer says which devices it really has paired (by identity) and when each was last seen. A row the computer
   * reports takes that time as its `lastSeenAt` (so "unused longest" means unused, not "paired longest ago", and the
   * desktop in daily use is never the one made room from). A row it does not report, made longer ago than a pairing code
   * lives, is a pairing that never completed (a code nobody used) or a device the computer no longer has: it goes, with
   * no revoke queued, since the computer has nothing to revoke.
   */
  private async syncDevices(c: ComputerRow, reported: { id: string; lastSeenAt: number }[], now: number): Promise<void> {
    const seen = new Map(reported.map((d) => [d.id, d.lastSeenAt]));
    for (const row of await this.ctx.repo.pairings.find({ computerId: c.id })) {
      const at = seen.get(row.deviceId);
      if (at !== undefined) {
        // at least one ms after `pairedAt`: the computer's clock is not ours, and a reported device is never "pending"
        const lastSeenAt = Math.max(row.lastSeenAt, at, row.pairedAt + 1);
        if (lastSeenAt !== row.lastSeenAt) await this.ctx.repo.pairings.update(row.id, { lastSeenAt });
      } else if (row.pairedAt < now - PENDING_PAIRING_GRACE_MS) {
        await this.ctx.repo.pairings.delete(row.id);
      }
    }
  }

  /**
   * A relay pass (protocol connectTicket.ts) for a computer's Ed25519 key. `accountId` is the account, or for a cloud
   * computer calling with its backend token, the owner it belongs to.
   */
  makeTicket(publicKey: string, accountId: string): { ticket: string; expiresAt: number } {
    const secret = this.ctx.connectTicketSecret;
    if (!secret) throw E.notReady('The relay isn’t set up on this server yet.');
    const pub = fromBase64Url(publicKey);
    if (!pub || pub.length !== 32) throw E.invalid('That isn’t an Ed25519 public key.');
    const expiresAt = this.ctx.clock() + CONNECT_TICKET_TTL_MS;
    const r = { ticket: makeConnectTicket(secret, { room: roomIdForPublicKey(pub), account: accountId, expiresAt }), expiresAt };
    return ConnectTicketResponseSchema.parse(r);
  }

  async ticketForComputer(bearer: string, publicKey: string): Promise<{ ticket: string; expiresAt: number }> {
    const c = await computerFromBackendToken(this.ctx, bearer);
    if (!c || ['deleted', 'suspended'].includes(c.state) || (isEnded(c) && !c.openState)) throw E.unauthorized('Unknown computer.');
    const ticket = this.makeTicket(publicKey, c.ownerId);
    // the one moment this server learns which room is this computer's: kept, so the relay can ask to wake it (`wakeForRoom`)
    const room = roomIdForPublicKey(fromBase64Url(publicKey)!);
    const now = this.ctx.clock();
    const known = await this.ctx.repo.relayRooms.get(room);
    if (known) await this.ctx.repo.relayRooms.update(room, { computerId: c.id, accountId: c.ownerId, updatedAt: now });
    else await this.ctx.repo.relayRooms.insert({ id: room, computerId: c.id, accountId: c.ownerId, updatedAt: now });
    // a computer that changed its key leaves its old room behind: forget it
    await this.ctx.repo.relayRooms.deleteWhere({ computerId: c.id, id: { ne: room } });
    return ticket;
  }

  /**
   * The relay says a phone joined `room` and no computer is there (`POST /v1/relay/wake`). A paused cloud computer of that
   * room is woken (once: `wake` queues one job); a running or waking one is left alone; one that may not run (on hold,
   * ended, suspended, still being made) is refused with the state's own error. A room this server never gave a pass for
   * is `not_found`: the relay remembers that and stops asking.
   */
  async wakeForRoom(room: string): Promise<{ ok: true; state: string; woke: boolean }> {
    const r = await this.ctx.repo.relayRooms.get(room);
    const c = r ? await this.ctx.repo.computers.get(r.computerId) : undefined;
    if (!r || !c || c.state === 'deleted') throw E.notFound('No computer has that room.');
    if (isEnded(c) && c.openState) return { ok: true, state: c.state, woke: false }; // opened for a copy: it is on its way
    const { c: usable } = await this.usable({ kind: c.ownerKind, id: c.ownerId });
    if (usable.state !== 'asleep' && usable.state !== 'stopped') return { ok: true, state: usable.state, woke: false };
    const woken = await this.wake(usable, 'relay');
    await this.log(usable.id, 'instance.wake', 'system', 'a phone joined the relay');
    return { ok: true, state: woken.state, woke: true };
  }

  /**
   * A machine event from CranL's webhook (`sandbox.sleeping`, `sandbox.running`, `sandbox.failed`, `credit.low`…): CranL
   * puts a persistent sandbox to sleep by itself when idle, so the row follows it. ASSUMPTION: the sandbox id is in
   * `data.sandbox_id`, `data.id` or `data.sandbox.id` (the docs name the event types and `id/type/created_at/data`, not `data`'s fields).
   */
  async providerEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (type.startsWith('credit.') || type === 'budget.threshold') {
      this.ctx.log(`ALERT CranL says ${type}: ${JSON.stringify(data).slice(0, 200)}`);
      void this.ctx.alerts.event('provider.cranl', 'CranL warns about the credit or the budget', { key: type, text: `${type}: ${JSON.stringify(data).slice(0, 200)}` });
      await this.operatorNotice('credit_low');
      return;
    }
    const id = String(data.sandbox_id ?? data.id ?? (data.sandbox as { id?: string } | undefined)?.id ?? '');
    const c = id ? await this.ctx.repo.computers.one({ providerId: id }) : undefined;
    if (!c) return;
    if ((type === 'sandbox.sleeping' || type === 'sandbox.paused') && c.state === 'running') await this.ctx.repo.computers.update(c.id, { state: 'asleep' });
    else if (type === 'sandbox.running' && (c.state === 'asleep' || c.state === 'waking')) await this.ctx.repo.computers.update(c.id, { state: 'running', lastActiveAt: this.ctx.clock() });
    else if (type === 'sandbox.failed') await this.log(c.id, 'instance.provider_failed', 'system', type);
    else if (type === 'sandbox.deleted' && c.state !== 'deleted') await this.log(c.id, 'instance.provider_deleted', 'system', 'deleted at the provider');
  }

  /** the owner's time zone and language, as their apps say them. A computer asleep now hears of it from its next heartbeat */
  async noteLocale(account: AccountRow, said: { timeZone?: string; locale?: string }): Promise<void> {
    const changed = {
      ...(said.timeZone && said.timeZone !== account.timeZone ? { timeZone: said.timeZone } : {}),
      ...(said.locale && said.locale !== account.locale ? { locale: said.locale } : {}),
    };
    if (!Object.keys(changed).length) return;
    await this.ctx.repo.accounts.update(account.id, changed);
    const c = await computerOf(this.ctx, { kind: 'account', id: account.id });
    if (c?.state === 'running' && c.publicUrl) {
      void this.ctx.control.locale(this.target(c), changed).catch((e) => this.ctx.log(`locale push failed: ${errMessage(e)}`));
    }
  }

  /* ------------------------------------------------ plan-driven lifecycle */

  /**
   * A plan is paid for this owner: make sure a computer is on its way. A new one is created; a stopped one (on hold, plan
   * ended) comes back, and its deletion is called off; a deleted one is made again. `wantHost`: the server a new one must be
   * made on (a free plan); one already made stays where it is.
   */
  async ensure(o: Owner, sub: SubscriptionRow, hostName: string, wantHost: string | null = null): Promise<ComputerRow> {
    const now = this.ctx.clock();
    const shape = { ...PLANS[sub.plan].shape };
    let c = await computerOf(this.ctx, o);
    if (!c) {
      c = await this.ctx.repo.computers.insert({
        id: newId('cmp'), ownerKind: o.kind, ownerId: o.id, providerId: null, state: 'provisioning', region: sub.region, shape, publicUrl: null, hostName, version: null, noticeSeq: 0, lastHeartbeatAt: null,
        nextWakeAt: null, lastActiveAt: now, progress: 'Creating your computer', message: null, exportUntil: null, controlKey: null, repair: null, resizing: false, suspended: false, createdAt: now, deletedAt: null, wantHost,
      });
      await enqueue(this.ctx, 'computer.create', { computerId: c.id }, { key: `create:${c.id}` });
      await this.log(c.id, 'instance.requested', 'system', `plan ${sub.plan}`);
      return c;
    }
    await this.ctx.repo.jobs.deleteWhere({ key: `delete:${c.id}` });
    // (its plan may also have ended before it was ever made: there is nothing to start then)
    if (c.state === 'deleted' || (!c.providerId && (c.state === 'failed' || isEnded(c)))) {
      c = (await this.ctx.repo.computers.update(c.id, { state: 'provisioning', providerId: null, publicUrl: null, shape, progress: 'Creating your computer', message: null, exportUntil: null, deletedAt: null, hostName, controlKey: null, openState: null, openUntil: null, reminded: null, wantHost, moving: null, movedFrom: null }))!;
      await enqueue(this.ctx, 'computer.create', { computerId: c.id }, { key: `create:${c.id}` });
    } else if (c.state === 'on-hold' || c.state === 'export-only' || c.state === 'stopped') {
      c = (await this.ctx.repo.computers.update(c.id, { state: 'waking', exportUntil: null, message: null, lastActiveAt: now, openState: null, openUntil: null, reminded: null }))!;
      await enqueue(this.ctx, 'computer.wake', { computerId: c.id, reason: 'plan', fromStopped: true }, { key: `wake:${c.id}` });
      await this.log(c.id, 'instance.resume', 'system', 'plan active again');
    }
    return c;
  }

  /**
   * The plan's shape changed (an upgrade): the machine is resized, the row says so meanwhile. `orderId`: the payment that
   * paid for it (a plan change, a renewal, a returning checkout), so a resize that never happens is marked on it.
   */
  async resize(o: Owner, shape: { cpu: number; memory: number; disk: number }, orderId?: string): Promise<void> {
    const c = await computerOf(this.ctx, o);
    if (!c) return;
    // the disk never shrinks
    const next = { cpu: shape.cpu, memory: shape.memory, disk: Math.max(shape.disk, c.shape.disk) };
    await this.ctx.repo.computers.update(c.id, { resizing: true, ...(keptLine(c) ? { message: null } : {}) });
    const orders = orderId ? [orderId] : [];
    if (await enqueue(this.ctx, 'computer.resize', { computerId: c.id, shape: next, orders }, { key: `resize:${c.id}` })) return;
    // one is queued already (a change made while it waits or retries): it takes this size and this payment too
    const live = await this.ctx.repo.jobs.one({ key: `resize:${c.id}` });
    if (live) await this.ctx.repo.jobs.update(live.id, { payload: { ...live.payload, shape: next, orders: [...new Set([...((live.payload.orders as string[] | undefined) ?? []), ...orders])] } });
  }

  /**
   * The plan ended or went on hold: stop it (a job), keep it 60 days (KEEP_DAYS_AFTER_END), then delete it. On hold
   * first, the days count again from the plan's end. A team
   * workspace its owner deleted is kept until its archive is purged instead (`keepUntil`, six months).
   */
  async stopFor(o: Owner, to: 'on-hold' | 'export-only', keepUntil?: number): Promise<void> {
    const c = await computerOf(this.ctx, o);
    if (!c || c.state === 'deleted' || (c.state === to && keepUntil === undefined)) return;
    const exportUntil = keepUntil ?? this.ctx.clock() + this.ctx.config.KEEP_DAYS_AFTER_END * DAY;
    // a longer keep replaces the deletion already queued for when a plan ended
    if (keepUntil !== undefined) await this.ctx.repo.jobs.deleteWhere({ key: `delete:${c.id}`, status: 'queued' });
    await this.ctx.repo.computers.update(c.id, { exportUntil, reminded: null });
    // the deletion first: a server that stops between the two leaves a computer without a stop, which the billing's round finds (`stopLeft`)
    await enqueue(this.ctx, 'computer.delete', { computerId: c.id }, { key: `delete:${c.id}`, runAt: exportUntil });
    await enqueue(this.ctx, 'computer.stop', { computerId: c.id, to }, { key: `stop:${c.id}:${to}` });
  }

  /* ---------------------------------------------------------- job bodies */

  /** what a computer is told as it starts for the first time, somewhere new or rebuilt: its address, its owner's zone and language */
  async bootstrapRequest(c: ComputerRow, publicUrl: string): Promise<Parameters<Ctx['control']['bootstrap']>[1]> {
    const owner = c.ownerKind === 'account' ? await this.ctx.repo.accounts.get(c.ownerId) : null;
    const team = c.ownerKind === 'team' ? await this.ctx.repo.teams.get(c.ownerId) : null;
    return {
      publicUrl, backendUrl: this.ctx.config.publicUrl, hostName: team?.name ?? c.hostName,
      ...(owner?.timeZone ? { timeZone: owner.timeZone } : {}), ...(owner?.locale ? { locale: owner.locale } : {}), ...(team ? { logins: teamLogins(team) } : {}),
    };
  }
  private async bootstrap(c: ComputerRow): Promise<void> {
    const res = await this.ctx.control.bootstrap(this.target(c), await this.bootstrapRequest(c, c.publicUrl!));
    await this.ctx.repo.computers.update(c.id, { controlKey: res.key, ...(res.revision !== undefined ? { version: res.revision } : {}) });
    await this.ctx.control.state(this.target(c), { state: 'ok' }).catch((e) => this.ctx.log(`state push failed: ${errMessage(e)}`));
  }

  /**
   * The machine's real CPUs, memory and disk into the row's shape when the provider says them: the app shows the row, so
   * it shows what the computer really has. A disk with no limit (a development host) keeps the plan's number.
   */
  private sizeOf(c: { shape: { cpu: number; memory: number; disk: number } }, box: { size?: { cpu: number; memory: number; disk?: number | null } } | void): { shape?: { cpu: number; memory: number; disk: number } } {
    if (!box?.size) return {};
    const disk = typeof box.size.disk === 'number' && box.size.disk > 0 ? box.size.disk : c.shape.disk;
    return { shape: { ...c.shape, cpu: box.size.cpu, memory: box.size.memory, disk } };
  }

  async runCreate(computerId: string): Promise<void> {
    let c = await this.ctx.repo.computers.get(computerId);
    if (!c || c.state !== 'provisioning') return;
    if (!c.providerId) {
      const box = await this.ctx.compute.create({
        name: `labib-${c.id}`.slice(0, 60), image: this.ctx.config.CRANL_IMAGE, shape: c.shape, port: this.ctx.config.COMPUTER_PORT,
        labels: { app: 'labib', computer: c.id, owner: c.ownerKind }, ...(c.wantHost ? { host: c.wantHost } : {}),
        env: computerEnv(this.ctx, c.id, c.tokenGen ?? 0),
        idempotencyKey: `create-${c.id}-${c.createdAt}-${c.deletedAt ?? 0}`,
      });
      c = (await this.ctx.repo.computers.update(c.id, { providerId: box.id, publicUrl: box.publicUrl, progress: 'Starting Labib', ...this.sizeOf(c, box) }))!;
      await this.log(c.id, 'instance.create', 'system', this.ctx.compute.name);
    }
    await this.bootstrap(c);
    await this.ctx.repo.computers.update(c.id, { state: 'running', progress: null, message: null, lastActiveAt: this.ctx.clock() });
    await this.log(c.id, 'instance.ready', 'system');
  }

  /**
   * A new computer that never came up (eight tries), or that the host refused for good (`refused`: a size above its caps):
   * failed, with a line saying so. The checkout that paid for it is marked, and the operator's log says which.
   */
  async giveUpCreate(computerId: string, why: string, refused = false): Promise<void> {
    const c = await this.ctx.repo.computers.get(computerId);
    if (!c || c.state !== 'provisioning') return;
    if (refused) await this.ctx.repo.computers.update(c.id, { state: 'failed', progress: null, ...CREATE_REFUSED });
    else await this.ctx.repo.computers.update(c.id, { state: 'failed', progress: null, message: 'Setting up didn’t finish. We’re on it; write to support if it takes more than a day.' });
    await this.log(c.id, 'instance.failed', 'system', refused ? 'the host doesn’t give a computer this size' : why.slice(0, 200));
    // a free plan was paid for by nobody: a payment from an older plan of theirs didn't buy this computer
    const free = !!(await subOf(this.ctx, { kind: c.ownerKind, id: c.ownerId }))?.free;
    const paid = free ? undefined : (await this.ctx.repo.payments.find({ ownerKind: c.ownerKind, ownerId: c.ownerId, purpose: 'checkout', status: 'approved' }, { orderBy: ['createdAt', 'desc'], limit: 1 }))[0];
    const marked = paid ? await this.markNotApplied([paid.id], { what: 'create', computerId: c.id, why: refused ? 'refused' : 'failed', shape: c.shape }) : [];
    this.alert(`computer ${c.id} was not set up at ${c.shape.cpu} vCPU / ${c.shape.memory} GB / ${c.shape.disk} GB (${refused ? 'the host refused the size' : `gave up after its tries${/no compute host has room|low_memory|host_full/.test(why) ? ', no server had room for it' : ''}`})`, marked);
  }

  /**
   * A resize that the host refused for good (`refused`) or that failed its last try: the computer stays as it was (its
   * size, its state; only `resizing` ends), and says the change didn't happen. Each payment that paid for it is marked
   * not applied, and the operator's log says which, to refund or resize by hand. The subscription stays as it was bought.
   */
  async giveUpResize(computerId: string, shape: { cpu: number; memory: number; disk: number }, refused: boolean, orders: string[]): Promise<void> {
    const c = await this.ctx.repo.computers.get(computerId);
    if (!c) return;
    // a resize that did happen though its answer was lost (the machine has the size asked for): it's done, not given up
    const box = !refused && c.providerId ? await this.ctx.compute.get(c.providerId).catch(() => null) : null;
    if (box?.size && box.size.cpu === shape.cpu && box.size.memory === shape.memory) {
      const now = this.sizeOf({ shape }, box).shape ?? shape;
      await this.ctx.repo.computers.update(c.id, { shape: now, resizing: false, ...(keptLine(c) ? { message: null } : {}) });
      await this.log(c.id, 'instance.resize', 'system', `${now.cpu} vCPU / ${now.memory} GB / ${now.disk} GB`);
      return;
    }
    await this.ctx.repo.computers.update(c.id, { resizing: false, ...RESIZE_NOT_APPLIED });
    await this.log(c.id, 'instance.resize_failed', 'system', refused ? 'plan change not applied: the host doesn’t give a computer this size' : 'plan change not applied: resizing didn’t work');
    const marked = await this.markNotApplied(orders, { what: 'resize', computerId: c.id, why: refused ? 'refused' : 'failed', shape });
    this.alert(`computer ${c.id} was not resized to ${shape.cpu} vCPU / ${shape.memory} GB / ${shape.disk} GB (${refused ? 'the host refused the size' : 'gave up after its tries'}); it keeps ${c.shape.cpu} vCPU / ${c.shape.memory} GB / ${c.shape.disk} GB`, marked);
  }

  /** mark the approved payments among `ids` as paid for something that didn't happen; returns them */
  private async markNotApplied(ids: string[], what: Omit<NonNullable<PaymentRow['meta']['notApplied']>, 'at'>): Promise<PaymentRow[]> {
    const out: PaymentRow[] = [];
    for (const id of ids) {
      const now = this.ctx.clock();
      const p = await this.ctx.repo.changePayment(id, (x) => (x.status !== 'approved' || x.meta.notApplied ? null : { meta: { ...x.meta, notApplied: { ...what, at: now } }, updatedAt: now }));
      if (p) out.push(p);
    }
    return out;
  }

  /** the operator's line: ids and amounts only (no names, no emails), with what to do about each payment */
  private alert(what: string, paid: PaymentRow[]): void {
    const pay = paid.length
      ? paid.map((p) => `order ${p.id} (${p.purpose}, ${p.amount} halalas) paid for it: refund it (pnpm --filter @labib/server refund ${p.id}) or apply it by hand`).join('; ')
      : 'no payment was charged for it';
    this.ctx.log(`ALERT ${what}. ${pay}.`);
    void this.ctx.alerts.event('computer.not_applied', 'A cloud computer was not set up or resized', { key: `${what}:${paid.map((p) => p.id).join()}`, text: `${what}. ${pay}` });
  }

  async runWake(computerId: string, reason: string, fromStopped: boolean): Promise<void> {
    const c = await this.ctx.repo.computers.get(computerId);
    if (!c || c.state !== 'waking' || !c.providerId) return;
    const box = await this.ctx.compute.start(c.providerId);
    if (fromStopped || !c.controlKey) await this.ctx.control.state(this.target(c), { state: 'ok' });
    await this.ctx.repo.computers.update(c.id, { state: 'running', lastActiveAt: this.ctx.clock(), message: keptLine(c), ...this.sizeOf(c, box) });
    await this.log(c.id, 'instance.start', 'system', reason);
  }

  /** a wake that never worked leaves the computer asleep (not failed): the next ask tries again */
  async giveUpWake(computerId: string): Promise<void> {
    const c = await this.ctx.repo.computers.get(computerId);
    if (c?.state === 'waking') await this.ctx.repo.computers.update(c.id, { state: 'asleep', message: 'Waking your computer didn’t work this time. Try again in a moment.' });
  }

  async runPause(computerId: string): Promise<void> {
    const c = await this.ctx.repo.computers.get(computerId);
    if (!c || c.state !== 'running' || !c.providerId) return;
    // seen in use meanwhile: leave it
    if (this.ctx.clock() - c.lastActiveAt < this.ctx.config.IDLE_MINUTES * MINUTE) return;
    await this.ctx.compute.pause(c.providerId);
    await this.ctx.repo.computers.update(c.id, { state: 'asleep' });
    await this.log(c.id, 'instance.sleep', 'system', `idle ${this.ctx.config.IDLE_MINUTES} min`);
  }

  /**
   * `askedAt`: when the plan's end queued this. With the home in the cloud and an agent at work, the stop waits for it,
   * STOP_WAIT_MS at most (nothing new starts meanwhile: the runner lease); answers when to look again, else null.
   */
  async runStop(computerId: string, to: 'on-hold' | 'export-only', askedAt = this.ctx.clock()): Promise<number | null> {
    const c = await this.ctx.repo.computers.get(computerId);
    if (!c || c.state === 'deleted') return null;
    // the plan came back before this ran
    const sub = await subOf(this.ctx, { kind: c.ownerKind, id: c.ownerId });
    if (sub && sub.status === 'active') return null;
    const now = this.ctx.clock();
    const latest = askedAt + STOP_WAIT_MS;
    if (now < latest && (await this.finishing(c))) return Math.min(latest, now + MINUTE);
    if ((c.state === 'running' || c.openState === 'ready') && c.publicUrl) {
      await this.ctx.control.prepare(this.target(c), { reason: 'stop', graceMs: 60_000 }).catch((e) => this.ctx.log(`prepare failed: ${errMessage(e)}`));
      await this.ctx.control.state(this.target(c), { state: to, ...(c.exportUntil ? { resetsAt: c.exportUntil } : {}) }).catch((e) => this.ctx.log(`state push failed: ${errMessage(e)}`));
    }
    if (c.providerId) await this.ctx.compute.stop(c.providerId);
    await this.ctx.repo.computers.update(c.id, { state: to, openState: null, openUntil: null });
    await this.log(c.id, 'instance.stop', 'system', to);
    return null;
  }

  /** the cloud is this account's home, and its last heartbeat said an agent works there */
  private async finishing(c: ComputerRow): Promise<boolean> {
    return c.state === 'running' && !!c.agentBusy && c.ownerKind === 'account' && (await this.ctx.repo.runners.get(c.ownerId))?.home === 'cloud';
  }

  /** opened for a copy: started, told it may not work, and only then said to be ready */
  async runOpen(computerId: string): Promise<void> {
    let c = await this.ctx.repo.computers.get(computerId);
    if (!c || !c.openState || !canOpen(c, this.ctx.clock())) return;
    await this.ctx.compute.start(c.providerId!, { copy: true });
    await this.ctx.control.state(this.target(c), this.stateFor(c));
    // devices removed while it was stopped lose it before anyone connects
    for (const j of await this.ctx.repo.jobs.find({ kind: 'computer.revoke', status: 'queued' })) {
      if (j.payload.computerId !== c.id) continue;
      await this.revokeNow(c, j.payload as unknown as Revoke);
      await this.ctx.repo.jobs.delete(j.id);
    }
    c = (await this.ctx.repo.computers.get(c.id))!;
    // the plan came back, or its owner deleted it, meanwhile
    if (!c.openState || !isEnded(c)) return;
    const now = this.ctx.clock();
    await this.ctx.repo.computers.update(c.id, { openState: 'ready', openUntil: now + OPEN_MS, lastActiveAt: now });
    await this.log(c.id, 'instance.open', 'system', 'for a copy');
  }

  /** it couldn't be opened: stopped again (it may have started without answering), with a line saying so */
  async giveUpOpen(computerId: string): Promise<void> {
    const c = await this.ctx.repo.computers.get(computerId);
    if (!c || !isEnded(c) || !c.openState) return;
    await this.ctx.repo.computers.update(c.id, { openState: null, openUntil: null, message: OPEN_FAILED });
    if (c.providerId) await this.ctx.compute.stop(c.providerId);
  }

  /** the copy is done with (nobody connected for a while), or it was open its longest */
  async runClose(computerId: string): Promise<void> {
    const c = await this.ctx.repo.computers.get(computerId);
    if (!c || !this.toClose(c, this.ctx.clock()) || !c.providerId) return;
    await this.ctx.repo.computers.update(c.id, { openState: null, openUntil: null });
    await this.ctx.compute.stop(c.providerId);
    await this.log(c.id, 'instance.close', 'system', 'the copy ended');
  }
  private toClose(c: ComputerRow, now: number): boolean {
    return isEnded(c) && c.openState === 'ready' && ((c.openUntil ?? 0) <= now || c.lastActiveAt < now - this.ctx.config.IDLE_MINUTES * MINUTE);
  }

  /**
   * The email due now about a computer that will be deleted (keptMail.ts): marked once it is sent. One the email service
   * refuses for good (the month's emails used up, an address that bounced) answers when to look again: hours later, not
   * with every sweep.
   */
  async runRemind(computerId: string): Promise<number | null> {
    const c = await this.ctx.repo.computers.get(computerId);
    const now = this.ctx.clock();
    if (!c || !this.toRemind(c, now)) return null;
    const team = c.ownerKind === 'team' ? await this.ctx.repo.teams.get(c.ownerId) : undefined;
    // a workspace its owner deleted: they were told then, and it isn't a plan that ended
    if (team && (await this.ctx.repo.teamSpaces.get(team.id))?.archivedAt) return null;
    const who = c.ownerKind === 'account' ? c.ownerId : await teamOwnerId(this.ctx, c.ownerId);
    const account = who ? await this.ctx.repo.accounts.get(who) : undefined;
    if (!account?.email || account.deletedAt) return null;
    const reminder = dueReminder(c.exportUntil! - now);
    // a refund ended the plan: the email about that says until when everything is kept
    if (reminder === FIRST && account.emailVerified && (await this.refundSaysSo(c, account.id))) { await this.ctx.repo.computers.update(c.id, { reminded: FIRST }); return null; }
    // everything is back on their computer: what is deleted is only the cloud's copy, and a warning would frighten for nothing
    const home = team ? undefined : (await this.ctx.repo.runners.get(c.ownerId))?.home;
    if (home === 'computer') { await this.ctx.repo.computers.update(c.id, { reminded: reminder }); return null; }
    const movesBack = !team && c.ownerKind === 'account' && (await syncOn(this.ctx, account));
    const locale = account.locale?.startsWith('ar') ? 'ar' : account.locale?.startsWith('en') ? 'en' : null;
    const mail = keptMail({ computerId: c.id, to: account.email, locale, reminder, deleteAt: c.exportUntil!, now, onHold: c.state === 'on-hold', ...(team ? { team: team.name } : {}), ...(movesBack ? { movesBack } : {}), link: `${this.ctx.config.publicUrl}/account` });
    try { await this.ctx.keptMailer.sendKept(mail); } catch (e) {
      if (!isRefusal(e)) throw e;
      this.ctx.log(`computer ${c.id}: its reminder waits: ${errMessage(e)}`);
      return now + REMIND_AGAIN_MS;
    }
    await this.ctx.repo.computers.update(c.id, { reminded: reminder });
    return null;
  }
  /** did a refund end this computer's plan, and is this person who is written to about it, with what is kept (services/planNews.ts) */
  private async refundSaysSo(c: ComputerRow, accountId: string): Promise<boolean> {
    const sub = await subOf(this.ctx, { kind: c.ownerKind, id: c.ownerId });
    if (sub?.status !== 'expired' || sub.endedAt === null) return false;
    const p = (await this.ctx.repo.payments.find({ subscriptionId: sub.id, status: 'approved' })).find((x) => x.meta.ended === sub.endedAt);
    return !!p && (await refundGoesTo(this.ctx, p)) === accountId && (c.ownerKind === 'account' || (await actingAdmins(this.ctx, c.ownerId)).includes(accountId));
  }
  private toRemind(c: ComputerRow, now: number): boolean {
    return this.ctx.keptMailer.configured && isEnded(c) && (c.exportUntil ?? 0) > now && dueReminder(c.exportUntil! - now) < (c.reminded ?? FIRST + 1);
  }

  /** answers when to look again, if it is kept longer than when this was queued (on hold first, then ended) */
  async runDelete(computerId: string): Promise<number | null> {
    const c = await this.ctx.repo.computers.get(computerId);
    if (!c || c.state === 'deleted') return null;
    const sub = await subOf(this.ctx, { kind: c.ownerKind, id: c.ownerId });
    // paid again meanwhile
    if (sub && sub.status === 'active') return null;
    if (c.exportUntil && c.exportUntil > this.ctx.clock()) return c.exportUntil;
    // its copy off the server first: that needs nobody but this server, and its own server may be the one that is lost
    await this.offsite?.forget(c.id);
    if (c.providerId) await this.ctx.compute.delete(c.providerId);
    // and the copy a move may have left on the server it was on before
    await this.moves?.dropCopiesOf(c.id);
    await this.ctx.repo.pairings.deleteWhere({ computerId: c.id });
    // what this server kept of it goes too: its agents' notices, and the sealed secrets its owner's copies shared
    await this.ctx.repo.notices.deleteWhere({ computerId: c.id });
    if (c.ownerKind === 'account') await this.ctx.repo.sealed.delete(c.ownerId);
    await this.ctx.repo.computers.update(c.id, { state: 'deleted', providerId: null, publicUrl: null, controlKey: null, deletedAt: this.ctx.clock(), progress: null, message: null, exportUntil: null, openState: null, openUntil: null, reminded: null, moving: null, movedFrom: null });
    // once more: a move that ended meanwhile kept one
    await this.moves?.dropCopiesOf(c.id);
    await this.offsite?.drop(c.id);
    await this.log(c.id, 'instance.delete', 'system', 'kept its days after the plan ended, or deleted by its owner');
    return null;
  }

  async runResize(computerId: string, shape: { cpu: number; memory: number; disk: number }): Promise<void> {
    const c = await this.ctx.repo.computers.get(computerId);
    if (!c?.providerId || c.state === 'deleted') { if (c) await this.ctx.repo.computers.update(c.id, { resizing: false }); return; }
    const box = await this.ctx.compute.resize(c.providerId, shape);
    // what the machine has now (a disk that can't grow on the host stays its size, and the app says so)
    const now = this.sizeOf({ shape }, box).shape ?? shape;
    await this.ctx.repo.computers.update(c.id, { shape: now, resizing: false, ...(keptLine(c) ? { message: null } : {}) });
    await this.log(c.id, 'instance.resize', 'system', `${now.cpu} vCPU / ${now.memory} GB / ${now.disk} GB`);
  }

  /** tell the computer about a removed device or member; a computer that isn't running is asked later */
  async runRevoke(p: Revoke & { computerId: string }): Promise<'done' | 'later'> {
    const c = await this.ctx.repo.computers.get(p.computerId);
    if (!c || !c.publicUrl || c.state === 'deleted') return 'done';
    // one stopped by its plan is told as it opens for a copy, or once it works again
    if (c.state !== 'running' && !(isEnded(c) && c.openState === 'ready')) return 'later';
    await this.revokeNow(c, p);
    return 'done';
  }
  private async revokeNow(c: ComputerRow, p: Revoke): Promise<void> {
    if (p.suspend && p.memberId) {
      const st = c.ownerKind === 'team' ? await this.ctx.repo.teamMemberStates.get(`${c.ownerId}:${p.memberId}`) : undefined;
      await this.ctx.control.suspendMember(this.target(c), p.memberId, !!st?.suspendedAt);
    }
    else if (p.deviceId) await this.ctx.control.revokeDevice(this.target(c), p.deviceId, p.person);
    else if (p.memberId && p.role) await this.ctx.control.memberRole(this.target(c), p.memberId, p.role);
    else if (p.memberId) await this.ctx.control.revokeMember(this.target(c), p.memberId);
  }

  /** every minute: idle computers go to sleep, sleeping ones with a routine due wake up, nightly copies are taken */
  async sweep(): Promise<void> {
    const now = this.ctx.clock();
    const idleMs = this.ctx.config.IDLE_MINUTES * MINUTE;
    for (const c of await this.ctx.repo.computers.find({ state: 'running', lastActiveAt: { lt: now - idleMs } })) {
      await enqueue(this.ctx, 'computer.pause', { computerId: c.id }, { key: `pause:${c.id}` });
    }
    for (const c of await this.ctx.repo.computers.find({ state: 'asleep', nextWakeAt: { lte: now + 60_000 } })) {
      // LABIB: the person's own computer runs the routines now (the runner lease): this one sleeps through them
      if (c.nextWakeAt !== null && !(await computerRuns(this.ctx, c, now))) await this.wake(c, 'routine');
    }
    for (const c of await this.ctx.repo.computers.find({ state: { in: ['on-hold', 'export-only'] } })) {
      if (this.toClose(c, now)) await enqueue(this.ctx, 'computer.close', { computerId: c.id }, { key: `close:${c.id}` });
      if (this.toRemind(c, now)) await enqueue(this.ctx, 'computer.remind', { computerId: c.id }, { key: `remind:${c.id}` });
    }
    const day = new Date(now).toISOString().slice(0, 10);
    for (const c of await this.ctx.repo.computers.find({ state: { in: ['running', 'asleep'] } })) {
      // a computer that was just made is still installing its agents: its first nightly copy comes with the next night's, not minutes after it was created
      if (!this.dueForNightly(c, now)) continue;
      await enqueue(this.ctx, 'computer.backup', { computerId: c.id }, { key: `backup:${c.id}:${day}`, replaceDone: false });
    }
    await this.ctx.repo.jobs.deleteWhere({ status: 'done', createdAt: { lt: now - 3 * DAY } });
  }

  /** the first nightly copy waits for a night: the computer was made before today (UTC) and is at least NIGHTLY_MIN_AGE old */
  private dueForNightly(c: ComputerRow, now: number): boolean {
    return c.createdAt < now - (now % DAY) && now - c.createdAt >= NIGHTLY_MIN_AGE;
  }

  /** the nightly copy (a job); when its server has no room for it, when to try again (null: nothing more to do today) */
  async runBackup(computerId: string): Promise<number | null> {
    const c = await this.ctx.repo.computers.get(computerId);
    if (!c?.providerId || !['running', 'asleep'].includes(c.state)) return null;
    // a retry after a call that timed out while the host went on and finished: that copy counts, no second one
    const newest = (await this.ctx.compute.listBackups(c.providerId)).filter((b) => b.kind === 'nightly').sort((a, b) => b.createdAt - a.createdAt)[0];
    if (newest && this.ctx.clock() - newest.createdAt < NIGHTLY_MIN_GAP) return this.toStore(c.id);
    try { await this.ctx.compute.createBackup(c.providerId, 'nightly'); } catch (e) {
      if (!isNoRoom(e)) throw e;
      this.ctx.log(`nightly copy of ${c.id} skipped: ${errMessage(e)}`);
      void this.ctx.alerts.event('backups:no-room', 'Nightly copies are skipped for lack of disk space', { key: c.id, text: `computer ${c.id} has no copy from tonight. ${errMessage(e)}` }, NO_ROOM_QUIET_MS);
      const now = this.ctx.clock(), again = now + NO_ROOM_RETRY_MS;
      return Math.floor(again / DAY) === Math.floor(now / DAY) ? again : null;
    }
    const nightly = (await this.ctx.compute.listBackups(c.providerId)).filter((b) => b.kind === 'nightly');
    for (const old of nightly.slice(7)) await this.ctx.compute.deleteBackup(c.providerId, old.id);
    return this.toStore(c.id);
  }
  /** the copy that was just made goes off the server too, in its own time (services/offsite.ts); the nightly copy is done either way */
  private async toStore(id: string): Promise<null> {
    await this.offsite?.queue(id).catch((e) => this.ctx.log(`queueing the copy off the server of ${id} failed: ${errMessage(e)}`));
    return null;
  }
}
