import type { ComputerMover, ControlTarget, HostRoom, HostWork, MoveArchive } from '../adapters/compute/types';
import { computerEnv, controlTokenFor, enqueue, type Ctx } from '../context';
import { UniqueViolation } from '../db/table';
import type { ComputerRow, MoveRow, MoveStep, OffsiteCopy } from '../db/tables';
import { isRefusal } from '../errors';
import { DAY, MINUTE, errMessage, newId, sha256hex } from '../util';
import type { ComputerService } from './computers';
import { SEND_LIMIT_MS, type OffsiteService } from './offsite';

/**
 * Moving a person's computer from one host of ours to another (labib/hostd README, "Moving computers").
 *
 * One job per move (`computer.move`), run again and again; where it is lives in `computer_moves`, so a crash anywhere is
 * taken up by the next run. In order:
 *
 *   queued     its turn (one move at a time per host), and the checks: the target takes computers, has the image, room,
 *              memory, disk and the size, and both hosts can move at all. Nothing is touched before they pass.
 *   reserving  the computer is made on the target, empty and not started, until its new address answers.
 *   waiting    a working agent finishes (WAIT_BUSY_MS at most).
 *   closing    from here the person waits. The row is marked `moving`, the computer is told to finish and is stopped.
 *   saving     a fresh copy on the old host, with its SHA-256.
 *   copying    the target fetches it from the old host with a grant good for one download, and checks it.
 *   filling    it is put in the new computer and every file compared with the copy.
 *   checking   the new computer starts, held (it may not run anything), and must be the same one: its key, its version,
 *              its devices, and this server hears from it.
 *   switching  one database write: the row points at the new computer and its token, the old one's token stops counting.
 *   opening    it may work. The person has it back.
 *   retiring   the old host is told it moved: it never starts its copy, and sends visitors on.
 *   done       the old copy stays, stopped, for KEEP_COPY_MS, then goes (`computer.move-clean`).
 *
 * A computer whose server is lost comes back the same way (`restore`, `fromCopy` in the row): its files come from its copy
 * in the store off the servers (services/offsite.ts), so nothing is waited for, saved or asked on the old server, and what
 * can't be told it isn't waited for.
 *
 * Before the switch every failure ends in `returning`: the new computer is stopped and deleted, and the old one starts
 * again as it was. After the switch nothing goes back by itself; it only goes on.
 *
 * Never in both places: the old one is stopped before the new one exists as more than an empty folder; the new one starts
 * held, and `standing` and `heartbeat` answer `ok` only to the token the row names, so of two copies of a computer only
 * the row's can work, whatever a host does.
 */

/** said to the apps while a computer is down for its move (the Arabic: labib/packages/ui serverWords) */
export const MOVING_LINE = 'Your computer is being moved to another server. It comes back by itself in a few minutes, with everything on it.';

/** the same while it is brought back from its copy off the servers: up to a day of its work is lost, so "with everything on it" would be wrong */
export const RESTORING_LINE = 'Your computer’s server stopped working. We’re bringing your computer back on another server, from its last nightly copy. This can take an hour.';
export const movingLine = (c: Pick<ComputerRow, 'progress'>): string => (c.progress === RESTORING_LINE ? RESTORING_LINE : MOVING_LINE);

/** a server whose computer called this one within this time isn't lost */
const HEARD_MS = 10 * MINUTE;
const WAIT_BUSY_MS = 30 * MINUTE;
export const KEEP_COPY_MS = 7 * DAY;
/** a copy, a transfer or a restore is tried this often before the move is given up */
const TRIES = 4;
/** the computers a move waits for at most this long in each step before it is given up (from `stepAt`) */
const LIMIT: Partial<Record<MoveStep, number>> = {
  queued: 10 * MINUTE, reserving: 20 * MINUTE, waiting: 60 * MINUTE, closing: 20 * MINUTE, saving: 60 * MINUTE, copying: 120 * MINUTE, filling: 60 * MINUTE, checking: 12 * MINUTE, switching: 10 * MINUTE,
  returning: 15 * MINUTE, backing: 5 * MINUTE,
};
/** the person waits from `closing` on: a server that hasn't answered at all for this long ends the move, whatever the step's limit */
const QUIET_MS = 10 * MINUTE;
/** the steps before the switch: a failure or the owner's cancel takes the computer back */
const BEFORE: readonly MoveStep[] = ['queued', 'reserving', 'waiting', 'closing', 'saving', 'copying', 'filling', 'checking', 'switching'];
/** the states a computer is moved in, and those of them that count as stopped by its plan */
const MOVABLE: readonly ComputerRow['state'][] = ['running', 'asleep', 'stopped', 'on-hold', 'export-only'];
const isEnded = (s: ComputerRow['state'] | null): boolean => s === 'on-hold' || s === 'export-only';

export type MoveErrorCode =
  | 'cantMove' | 'noComputer' | 'notMovable' | 'already' | 'sameServer' | 'noServer' | 'draining' | 'serverDown' | 'oldServer' | 'noImage' | 'full' | 'tooBig' | 'noMemory' | 'noDisk' | 'sameAddress' | 'idTaken'
  | 'leaving' | 'noAnswer' | 'busy' | 'changed' | 'stopFailed' | 'saveFailed' | 'copyFailed' | 'fillFailed' | 'unhealthy' | 'notSame' | 'oldImage' | 'sourceRan' | 'cancelled' | 'batchStopped' | 'noMove' | 'tooLate' | 'noCopy' | 'newDown' | 'failed';
export class MoveRefusal extends Error {
  constructor(public code: MoveErrorCode, message: string) { super(message); this.name = 'MoveRefusal'; }
}
const no = (code: MoveErrorCode, message: string): MoveRefusal => new MoveRefusal(code, message);

/** why this host can't take this computer now; null: it can. `copyMb`: the size of its newest saved copy */
export function targetRefusal(r: HostRoom, c: Pick<ComputerRow, 'shape' | 'state'>, copyMb: number): MoveRefusal | null {
  const { cpu, memory, disk } = c.shape, memoryMb = memory * 1024;
  if (r.state !== 'active') return no('draining', `${r.name} isn't taking computers. Activate it first, or pick another server.`);
  if (!r.transfers) return no('oldServer', `${r.name}'s labib-hostd can't move computers yet. Update it first.`);
  if (!r.imagePresent) return no('noImage', `${r.name} doesn't have the Labib computer's image yet.`);
  if (r.computers >= r.maxComputers) return no('full', `${r.name} is full (${r.computers} of ${r.maxComputers}).`);
  if (cpu > (r.maxCpus ?? Infinity) || memoryMb > (r.maxMemoryMb ?? Infinity) || disk > (r.maxDiskGb ?? Infinity)) return no('tooBig', `${r.name} doesn't give a computer this large (${cpu} CPU, ${memory} GB memory, ${disk} GB disk).`);
  // it has to start there; one stopped by its plan starts only for the check, small
  if (!isEnded(c.state) && r.memAvailableMb !== null && r.memAvailableMb - memoryMb < r.minAvailableMb) return no('noMemory', `${r.name} has ${r.memAvailableMb} MB of memory free; this computer needs ${memoryMb} MB, and ${r.minAvailableMb} MB must stay free.`);
  // the archive and what it holds, side by side (about three times its size, for text and code); the host counts exactly before it takes it
  if (r.diskFreeMb !== null && r.diskFreeMb < 1024 + copyMb * 4) return no('noDisk', `${r.name} has ${r.diskFreeMb} MB of disk free, too little for this computer.`);
  return null;
}

const TOLD = { failed: 'Moving a cloud computer to another server failed', stuck: 'Moving a cloud computer to another server is stuck', copy: 'A copy a moved cloud computer left behind needs a look' };
const GOING = 'Its account is being deleted, and the computer with it.';
/** an end nobody has to hear of: it was asked for, or the computer goes anyway */
const QUIET: readonly string[] = ['cancelled', 'batchStopped', 'leaving'] satisfies MoveErrorCode[];

export class MoveService {
  offsite?: OffsiteService;
  constructor(private ctx: Ctx, private computers: ComputerService) {}

  private get mover(): ComputerMover {
    const m = this.ctx.compute.mover;
    if (!m) throw no('cantMove', 'These computers aren\'t on servers of ours, so they can\'t be moved.');
    return m;
  }
  private now(): number { return this.ctx.clock(); }

  /* -------------------------------------------------- what the owner asks */

  /** move this computer; `toHost` null: to the server with the most room when its turn comes */
  async ask(o: { computerId: string; toHost: string | null; by: string; batch?: string | null }): Promise<MoveRow> {
    const c = await this.ctx.repo.computers.get(o.computerId);
    if (!c || c.state === 'deleted') throw no('noComputer', 'There is no such computer.');
    const from = c.providerId ? this.mover.hostOf(c.providerId) : '';
    if (!c.providerId || !c.publicUrl || !from) throw no('notMovable', 'This computer isn\'t set up yet, or isn\'t on a server of ours.');
    if (!MOVABLE.includes(c.state) && c.state !== 'waking') throw no('notMovable', `This computer can't be moved while it is ${c.state}.`);
    if (o.toHost === from) throw no('sameServer', `It is on ${from} already.`);
    if (o.toHost) {
      // said at once where it is plain; checked again when its turn comes
      const h = (await this.mover.hosts()).find((x) => x.name === o.toHost);
      if (!h) throw no('noServer', `There is no server called ${o.toHost}.`);
      if (!h.room) throw no('serverDown', `${o.toHost} isn't answering.`);
      const bad = targetRefusal(h.room, c, 0);
      if (bad) throw bad;
    }
    if (await this.leaving(c)) throw no('leaving', GOING);
    return this.add(c, from, o);
  }

  /**
   * Bring a computer back on another server from its copy off the servers, because its own is lost (`admin/offsite.ts`).
   * What it did since that copy is gone, so it is refused while its server still has it: then it is moved instead.
   */
  async restore(o: { computerId: string; toHost: string; by: string }): Promise<MoveRow> {
    const { c, from, copy } = await this.restorable(o.computerId, o.toHost);
    return this.add(c, from, { ...o, fromCopy: copy });
  }
  /** whether that can be done now; refused (`MoveRefusal`) with why not */
  async restorable(computerId: string, toHost: string): Promise<{ c: ComputerRow; from: string; copy: OffsiteCopy }> {
    const c = await this.ctx.repo.computers.get(computerId);
    if (!c || c.state === 'deleted') throw no('noComputer', 'There is no such computer.');
    const from = c.providerId ? this.mover.hostOf(c.providerId) : '';
    if (!c.providerId || !c.publicUrl || !from) throw no('notMovable', 'This computer isn\'t set up yet, or isn\'t on a server of ours.');
    if (!MOVABLE.includes(c.state) && c.state !== 'waking') throw no('notMovable', `This computer can't be brought back while it is ${c.state}.`);
    if (toHost === from) throw no('sameServer', `${from} is the name of the server that is lost. Give the new one another name.`);
    if (await this.leaving(c)) throw no('leaving', GOING);
    if (await this.ctx.repo.moves.one({ live: c.id })) throw no('already', 'This computer is being moved or brought back already.');
    await this.lost(c);
    const h = (await this.mover.hosts()).find((x) => x.name === toHost);
    if (!h) throw no('noServer', `There is no server called ${toHost}.`);
    if (!h.room) throw no('serverDown', `${toHost} isn't answering.`);
    if (!h.room.offsite) throw no('oldServer', `${toHost}'s labib-hostd can't bring copies back yet. Update it first.`);
    const src = (await this.offsite?.source(c.id)) ?? { why: 'There are no copies off the servers.' };
    if (!('copy' in src)) throw no('noCopy', src.why);
    const bad = targetRefusal(h.room, c, Math.ceil(src.copy.sizeBytes / 1048576));
    if (bad) throw bad;
    return { c, from, copy: src.copy };
  }
  /** refuses when the server still has the computer: of two copies the newer is there */
  private async lost(c: ComputerRow): Promise<void> {
    const from = this.mover.hostOf(c.providerId!);
    if (this.now() - (c.lastHeartbeatAt ?? 0) < HEARD_MS) throw no('sourceRan', `This computer called this server within the last ${HEARD_MS / MINUTE} minutes, so ${from} isn't lost. Move it instead.`);
    const there = await this.briefly(this.ctx.compute.get(c.providerId!)).catch(() => null);
    if (there) throw no('sourceRan', `${from} answers and still has this computer. Move it instead: nothing is lost then.`);
  }

  private async add(c: ComputerRow, from: string, o: { toHost: string | null; by: string; batch?: string | null; fromCopy?: OffsiteCopy }): Promise<MoveRow> {
    const now = this.now();
    const x = o.fromCopy;
    const before = await this.ctx.repo.moves.find({ computerId: c.id });
    const row: MoveRow = {
      id: newId('mv'), computerId: c.id, live: c.id, fromHost: from, toHost: o.toHost, fromProviderId: c.providerId!, fromUrl: c.publicUrl!, toProviderId: null, toUrl: null, step: 'queued', was: null, askedBy: o.by,
      batch: o.batch ?? null, error: null, cancel: false, force: false, gen: Math.max(c.tokenGen ?? 0, ...before.map((m) => m.gen)) + 1, fromGen: c.tokenGen ?? 0,
      archive: x ? { backupId: x.backupId, sizeBytes: x.sizeBytes, sha256: x.sha256, contentBytes: null } : null, fromArch: x?.arch ?? null, fromCopy: x ?? null, print: null, seenAt: null,
      tries: 0, quietAt: null, createdAt: now, stepAt: now, startedAt: null, closedAt: null, backAt: null, finishedAt: null, copy: null, keepUntil: null, leftId: null,
    };
    try { await this.ctx.repo.moves.insert(row); } catch (e) {
      if (e instanceof UniqueViolation) throw no('already', 'This computer is being moved already.');
      throw e;
    }
    await this.queue(row.id);
    return row;
  }

  /** every computer of a server, one after another; those that can't be moved are said, with why */
  async drain(o: { fromHost: string; toHost: string | null; by: string }): Promise<{ batch: string; moves: MoveRow[]; refused: { computerId: string; code: MoveErrorCode; message: string }[] }> {
    const batch = newId('drain');
    const out: MoveRow[] = [], refused: { computerId: string; code: MoveErrorCode; message: string }[] = [];
    for (const c of await this.on(o.fromHost)) {
      try { out.push(await this.ask({ computerId: c.id, toHost: o.toHost, by: o.by, batch })); } catch (e) {
        if (!(e instanceof MoveRefusal)) throw e;
        refused.push({ computerId: c.id, code: e.code, message: e.message });
      }
    }
    return { batch, moves: out, refused };
  }
  /** the computers a server has now, by this database */
  async on(host: string): Promise<ComputerRow[]> {
    return (await this.ctx.repo.computers.find({ deletedAt: null }, { orderBy: ['createdAt', 'asc'] })).filter((c) => c.state !== 'deleted' && !!c.providerId && c.providerId.startsWith(`${host}:`));
  }

  /** stop a move that hasn't reached the switch: the computer goes on where it was */
  async cancel(id: string): Promise<MoveRow> {
    const m = await this.ctx.repo.changeMove(id, (r) => (r.live && BEFORE.includes(r.step) ? { cancel: true } : null));
    if (!m) throw (await this.ctx.repo.moves.get(id)) ? no('tooLate', 'It is too late to cancel this move.') : no('noMove', 'There is no such move.');
    await this.queue(id);
    return m;
  }

  /**
   * Back to the copy the old server kept: for a new computer that turns out broken, or whose server is gone. What changed
   * since the move is lost, so the ordinary way back is another move. `force`: although the new one can't be stopped.
   */
  async goBack(id: string, force: boolean): Promise<MoveRow> {
    const m = await this.ctx.repo.moves.get(id);
    if (!m) throw no('noMove', 'There is no such move.');
    const c = await this.ctx.repo.computers.get(m.computerId);
    if (m.step !== 'done' || m.copy !== 'kept' || m.leftId !== m.fromProviderId || !c || c.providerId !== m.toProviderId) throw no('noCopy', 'The old copy is gone, or the computer has moved again since.');
    if (!MOVABLE.includes(c.state) && c.state !== 'waking') throw no('notMovable', `This computer can't be moved while it is ${c.state}.`);
    if (await this.leaving(c)) throw no('leaving', GOING);
    let next: MoveRow | undefined;
    try { next = await this.ctx.repo.changeMove(id, (r) => (r.step === 'done' && !r.live ? { live: r.computerId, step: 'backing', stepAt: this.now(), was: null, force, error: null, tries: 0 } : null)); } catch (e) {
      if (!(e instanceof UniqueViolation)) throw e;
    }
    if (!next) throw no('already', 'This computer is being moved already.');
    await this.queue(id);
    return next;
  }

  /** delete the kept copy now instead of on its day */
  async dropCopy(id: string): Promise<void> {
    const m = await this.ctx.repo.changeMove(id, (r) => (r.copy === 'kept' && !r.live ? { keepUntil: this.now() } : null));
    if (!m) throw no('noCopy', 'There is no old copy to delete.');
    await this.queueClean(id, this.now());
  }
  /** a computer that is deleted leaves no copy behind (`ComputerService.runDelete`) */
  async dropCopiesOf(computerId: string): Promise<void> {
    for (const m of await this.ctx.repo.moves.find({ computerId, copy: 'kept' })) {
      // being deleted already: asked again and again, its job would never get to give up on a server that is gone
      if ((m.keepUntil ?? 0) <= this.now() && (await this.ctx.repo.jobs.find({ key: `move-clean:${m.id}`, status: { in: ['queued', 'running'] } })).some((j) => j.status === 'running' || j.runAt <= this.now() + 60 * MINUTE)) continue;
      await this.dropCopy(m.id).catch((e) => this.ctx.log(`move ${m.id}: ${errMessage(e)}`));
    }
  }

  /** the new computer of a move called this server (`standing`, `heartbeat`): it is up, and holds the token made for it */
  async heard(computerId: string, gen: number): Promise<void> {
    const m = await this.ctx.repo.moves.one({ live: computerId });
    if (m && m.gen === gen && m.step === 'checking' && !m.seenAt) await this.ctx.repo.changeMove(m.id, (r) => (r.seenAt ? null : { seenAt: this.now() }));
  }

  /* ------------------------------------------------------------ the queue */

  private async queue(id: string): Promise<void> {
    if (await enqueue(this.ctx, 'computer.move', { moveId: id }, { key: `move:${id}` })) return;
    const j = await this.ctx.repo.jobs.one({ key: `move:${id}`, status: 'queued' });
    if (j) { await this.ctx.repo.jobs.update(j.id, { runAt: this.now() }); this.ctx.onEnqueue?.('computer.move'); }
  }
  private async queueClean(id: string, runAt: number): Promise<void> {
    await this.ctx.repo.jobs.deleteWhere({ key: `move-clean:${id}`, status: { in: ['queued', 'done', 'failed'] } });
    await enqueue(this.ctx, 'computer.move-clean', { moveId: id }, { key: `move-clean:${id}`, runAt });
  }

  /** the job: goes on until it has to wait (answers when to look again) or the move is over (null) */
  async run(id: string): Promise<number | null> {
    for (let i = 0; i < 30; i++) {
      const m = await this.ctx.repo.moves.get(id);
      if (!m || !m.live) return null;
      let at: number | null;
      try {
        at = await this.step(m);
        if (m.quietAt) await this.ctx.repo.changeMove(m.id, (r) => (r.quietAt === m.quietAt ? { quietAt: null } : null));
      } catch (e) { at = await this.trouble(m, e); }
      if (at !== null) return at;
    }
    return this.now() + 5_000;
  }

  private async step(m: MoveRow): Promise<number | null> {
    if (BEFORE.includes(m.step)) {
      if (m.cancel) return this.fail(m, no('cancelled', 'Cancelled.'));
      // the deletion waits for the move to be over (services/deletion.ts), so it ends here and nothing more is copied
      const c = await this.ctx.repo.computers.get(m.computerId);
      if (c && c.providerId === m.fromProviderId && (await this.leaving(c))) return this.fail(m, no('leaving', GOING));
    }
    switch (m.step) {
      case 'queued': return this.begin(m);
      case 'reserving': return this.reserve(m);
      case 'waiting': return this.wait(m);
      case 'closing': return this.close(m);
      case 'saving': return this.save(m);
      case 'copying': return this.copy(m);
      case 'filling': return this.fill(m);
      case 'checking': return this.check(m);
      case 'switching': return this.switch(m);
      case 'opening': return this.open(m);
      case 'retiring': return this.retire(m);
      case 'returning': return this.goHome(m);
      case 'backing': return this.back(m);
      default: return Promise.resolve(this.now() + DAY); // over: `live` is null, so it never comes here
    }
  }

  /**
   * The deletion of its account has begun, and can't be called off any more (while one only waits for its day, the computer
   * works and moves as any other). A team's: of someone still on it; whoever leaves a team that stays is off it first.
   */
  private async leaving(c: ComputerRow): Promise<boolean> {
    const people = c.ownerKind === 'account' ? [c.ownerId] : (await this.ctx.repo.teamMembers.find({ teamId: c.ownerId })).map((x) => x.accountId);
    return people.length > 0 && !!(await this.ctx.repo.accountDeletions.one({ id: { in: people }, status: 'running' }));
  }

  /** in the log, and to the operators (services/alerts.ts): once per move and trouble (its first words), over when nothing of it happened for `quietMs` */
  private tell(kind: 'failed' | 'stuck' | 'copy', m: MoveRow, text: string, quietMs?: number): void {
    const line = `move ${m.id} of computer ${m.computerId}: ${text}`;
    this.ctx.log(`ALERT ${line}`);
    void this.ctx.alerts.event(`move:${kind}`, TOLD[kind], { key: `${m.id} ${text.slice(0, 24)}`, text: line }, quietMs);
  }

  /** something didn't answer: again in a moment, until the step has taken its longest; a plain no ends it at once */
  private async trouble(m: MoveRow, e: unknown): Promise<number | null> {
    const late = this.over(m) || (!!m.quietAt && this.now() - m.quietAt >= QUIET_MS);
    this.ctx.log(`move ${m.id} (${m.computerId}, ${m.fromHost} to ${m.toHost ?? '?'}): ${m.step}: ${errMessage(e).slice(0, 300)}`);
    if (BEFORE.includes(m.step)) {
      if (e instanceof MoveRefusal || isRefusal(e) || late) return this.fail(m, e instanceof MoveRefusal ? e : no(CODE_OF[m.step] ?? 'failed', errMessage(e).slice(0, 300)));
      if (!m.quietAt) await this.ctx.repo.changeMove(m.id, (r) => (r.step === m.step && r.live ? { quietAt: this.now() } : null));
      return this.now() + 15_000;
    }
    if (m.step === 'backing' && (e instanceof MoveRefusal || late)) return this.stay(m, e);
    if (m.step === 'returning' && late) return this.end(m, { copy: 'kept', leftId: m.toProviderId, keepUntil: this.now() + 60 * MINUTE });
    // after the switch it only goes on; the operator hears of it once it has gone on for a while
    if (late || this.now() - m.stepAt > 30 * MINUTE) this.tell('stuck', m, `stuck at ${m.step}, from ${m.fromHost} to ${m.toHost}: ${errMessage(e).slice(0, 160)}. It keeps trying`, 60 * MINUTE);
    return this.now() + (this.now() - m.stepAt > 30 * MINUTE ? 10 * MINUTE : 30_000);
  }
  private over(m: MoveRow): boolean { return this.now() - m.stepAt >= (m.fromCopy && m.step === 'copying' ? SEND_LIMIT_MS : LIMIT[m.step] ?? Infinity); }

  /** to the next step, unless another run went there first (then this one just looks again) */
  private async go(m: MoveRow, step: MoveStep, patch: Partial<MoveRow> = {}): Promise<null> {
    await this.ctx.repo.changeMove(m.id, (r) => (r.step === m.step && r.live ? { ...patch, step, stepAt: this.now(), tries: 0, quietAt: null } : null));
    return null;
  }
  private async note(m: MoveRow, patch: Partial<MoveRow>): Promise<void> {
    if (!(await this.ctx.repo.changeMove(m.id, (r) => (r.step === m.step && r.live ? patch : null)))) throw new Error('another run took this step over');
    Object.assign(m, patch);
  }

  /** it didn't work out: everything goes back to how it was (nothing was touched yet: it is simply over) */
  private async fail(m: MoveRow, e: MoveRefusal): Promise<number | null> {
    const error = { code: e.code, message: e.message.slice(0, 400) };
    if (m.step === 'queued') { await this.end({ ...m, error }, { error }); return null; }
    return this.go(m, 'returning', { error });
  }
  private async end(m: MoveRow, patch: Partial<MoveRow> = {}): Promise<null> {
    const c = await this.ctx.repo.computers.get(m.computerId);
    const gone = !c || c.state === 'deleted', quiet = QUIET.includes(m.error?.code ?? '');
    await this.ctx.repo.changeMove(m.id, (r) => (r.live ? { ...patch, live: null, step: quiet ? 'cancelled' : 'failed', finishedAt: this.now() } : null));
    if (patch.copy === 'kept') {
      this.tell('copy', m, `what was made on ${m.toHost} couldn't be deleted yet; it is tried again every hour`);
      await this.queueClean(m.id, patch.keepUntil!);
    }
    await this.computers.log(m.computerId, 'instance.move_failed', 'system', m.error?.code ?? 'failed');
    const why = `from ${m.fromHost} to ${m.toHost ?? 'another server'} ended (${m.error?.code}: ${m.error?.message})`;
    if (gone || quiet) this.ctx.log(`move ${m.id} of computer ${m.computerId} ${why}`);
    else this.tell('failed', m, m.fromCopy ? `bringing it back ${why}. Its copy off the servers is as it was: try again, or on another server` : `${why}. It is still on ${m.fromHost}`);
    // of a server being emptied: one that failed after its computer was closed would take the next ones down for nothing too
    if (m.batch && m.closedAt && !quiet && !gone) {
      for (const x of await this.ctx.repo.moves.find({ batch: m.batch, step: 'queued', live: { ne: null } })) {
        await this.ctx.repo.changeMove(x.id, (r) => (r.step === 'queued' && r.live ? { live: null, step: 'cancelled', finishedAt: this.now(), error: { code: 'batchStopped', message: 'Not started, because the move before it failed.' } } : null));
      }
    }
    return null;
  }

  /* ------------------------------------------------------------ the steps */

  /** the row, while it still is the computer this move began with */
  private async mine(m: MoveRow): Promise<ComputerRow> {
    const c = await this.ctx.repo.computers.get(m.computerId);
    if (!c || c.state === 'deleted' || c.providerId !== m.fromProviderId) throw no('changed', 'The computer was deleted or changed meanwhile.');
    return c;
  }
  private target(c: Pick<ComputerRow, 'id'>, publicUrl: string): ControlTarget { return { computerId: c.id, publicUrl, controlToken: controlTokenFor(this.ctx, c.id) }; }

  private async begin(m: MoveRow): Promise<number | null> {
    const hosts = [m.fromHost, m.toHost];
    const others = await this.ctx.repo.moves.find({ live: { ne: null }, step: { ne: 'queued' } });
    if (others.some((x) => x.id !== m.id && (hosts.includes(x.fromHost) || (x.toHost && hosts.includes(x.toHost))))) return this.now() + 20_000;
    if (!m.startedAt) await this.note(m, { startedAt: this.now(), stepAt: this.now() });
    const c = await this.mine(m);
    const rooms = await this.mover.hosts();
    let fromArch = m.fromArch, copyBytes = m.fromCopy?.sizeBytes ?? 0;
    if (m.fromCopy) await this.lost(c);
    else {
      const from = rooms.find((h) => h.name === m.fromHost)?.room;
      if (!from) throw new Error(`${m.fromHost} isn't answering`);
      if (!from.transfers) throw no('oldServer', `${m.fromHost}'s labib-hostd can't move computers yet. Update it first.`);
      fromArch = from.arch;
      copyBytes = Math.max(0, ...(await this.ctx.compute.listBackups(m.fromProviderId)).map((b) => b.sizeBytes ?? 0));
    }
    const copyMb = Math.ceil(copyBytes / 1048576);
    let to: HostRoom;
    if (m.toHost) {
      const h = rooms.find((x) => x.name === m.toHost);
      if (!h) throw no('noServer', `There is no server called ${m.toHost}.`);
      if (!h.room) throw new Error(`${m.toHost} isn't answering`);
      const bad = targetRefusal(h.room, c, copyMb);
      if (bad) throw bad;
      to = h.room;
    } else {
      const all = rooms.filter((h) => h.name !== m.fromHost);
      const good = all.flatMap((h) => (h.room && !targetRefusal(h.room, c, copyMb) ? [h.room] : [])).sort((a, b) => (b.maxComputers - b.computers) - (a.maxComputers - a.computers));
      if (!good[0]) throw no('noServer', `No other server can take it. ${all.map((h) => (h.room ? targetRefusal(h.room, c, copyMb)?.message : `${h.name} isn't answering.`)).join(' ')}`.trim());
      to = good[0];
    }
    const toProviderId = this.mover.idOn(to.name, m.fromProviderId);
    if (await this.ctx.repo.computers.one({ providerId: toProviderId })) throw no('idTaken', `${to.name} has another computer by this id.`);
    return this.go(m, 'reserving', { toHost: to.name, toProviderId, fromArch });
  }

  private async reserve(m: MoveRow): Promise<number | null> {
    const c = await this.mine(m);
    if (!m.toUrl) {
      // what an earlier move of this computer left on that server (a copy still kept, or one that couldn't be deleted)
      const left = (await this.ctx.repo.moves.find({ computerId: c.id })).filter((x) => x.id !== m.id && (x.fromProviderId === m.toProviderId || x.toProviderId === m.toProviderId));
      if (left.length) {
        await this.ctx.compute.delete(m.toProviderId!);
        for (const x of left) await this.ctx.repo.changeMove(x.id, (r) => (r.leftId === m.toProviderId && r.copy === 'kept' ? { copy: 'deleted' } : null));
      }
      const names = [...new Set([m.fromUrl, ...(c.movedFrom ?? [])].map((u) => new URL(u).hostname))];
      const box = await this.mover.reserve({
        name: `labib-${c.id}`.slice(0, 60), image: this.ctx.config.CRANL_IMAGE, shape: c.shape, port: this.ctx.config.COMPUTER_PORT, labels: { app: 'labib', computer: c.id, owner: c.ownerKind }, host: m.toHost!,
        env: computerEnv(this.ctx, c.id, m.gen), idempotencyKey: `move-${m.id}`, from: m.fromProviderId, aliases: names,
      });
      await this.note(m, { toUrl: box.publicUrl });
      if (box.publicUrl === m.fromUrl) throw no('sameAddress', `${m.fromHost} and ${m.toHost} give computers the same address (COMPUTER_DOMAIN).`);
    }
    if (!(await this.mover.answers(m.toUrl!))) {
      if (this.over(m)) throw no('noAnswer', `${new URL(m.toUrl!).hostname} doesn't answer: check ${m.toHost}'s DNS name, certificate and nginx.`);
      return this.now() + 15_000;
    }
    return this.go(m, m.fromCopy ? 'closing' : 'waiting');
  }

  private async wait(m: MoveRow): Promise<number | null> {
    const c = await this.mine(m);
    const now = this.now();
    if (!this.ready(c)) {
      if (this.over(m)) throw no('busy', 'The computer was being changed, repaired or started all the while.');
      return now + 15_000;
    }
    // an agent at work, or a copy its owner is taking: waited for, a while
    if (((c.state === 'running' && c.agentBusy) || c.openState) && now < m.stepAt + WAIT_BUSY_MS) return now + 20_000;
    return this.go(m, 'closing');
  }
  /** nothing of ours is at work on it */
  private ready(c: ComputerRow): boolean {
    return MOVABLE.includes(c.state) && !c.resizing && !(c.repair && !['done', 'failed'].includes(c.repair.state)) && (!c.moving);
  }

  /** its server is lost: the row is taken as it is, whatever was going on there, and nothing is asked of that server but to stop it, should it still be there */
  private async closeLost(m: MoveRow): Promise<number | null> {
    const c = await this.mine(m);
    if (c.moving !== m.id) {
      await this.note(m, { was: c.state === 'waking' ? 'running' : c.state, closedAt: this.now() });
      const next = await this.ctx.repo.changeComputer(c.id, (r) => (r.providerId === m.fromProviderId && r.state === c.state && !r.moving ? {
        moving: m.id, openState: null, openUntil: null, resizing: false, ...(r.repair && !['done', 'failed'].includes(r.repair.state) ? { repair: { ...r.repair, state: 'failed' as const, updatedAt: this.now() } } : {}),
        ...(isEnded(r.state) ? {} : { state: 'waking' as const, progress: RESTORING_LINE }),
      } : null));
      if (!next) return this.now() + 5_000;
      await this.computers.log(c.id, 'instance.restore', 'system', `from its copy off the server, ${m.fromHost} to ${m.toHost}`);
    }
    if (await this.jobsAtWork(c.id)) return this.now() + 5_000;
    await this.briefly(this.ctx.compute.stop(m.fromProviderId)).catch(() => undefined);
    return this.go(m, 'copying');
  }

  private async close(m: MoveRow): Promise<number | null> {
    if (m.fromCopy) return this.closeLost(m);
    let c = await this.mine(m);
    if (c.moving !== m.id) {
      if (!this.ready(c)) return this.over(m) ? this.fail(m, no('busy', 'The computer was being changed, repaired or started all the while.')) : this.now() + 10_000;
      const was = c.state;
      await this.note(m, { was, closedAt: this.now() });
      const next = await this.take(c.id, m.id, m.fromProviderId, was);
      if (!next) return this.now() + 5_000;
      c = next;
      await this.computers.log(c.id, 'instance.move', 'system', `${m.fromHost} to ${m.toHost}`);
    }
    if (await this.jobsAtWork(c.id)) return this.now() + 5_000;
    if (m.was === 'running') {
      const at = this.target(c, m.fromUrl);
      if (!m.print) {
        // it may be stopped already (a run before this one): then the files alone say it is the same one
        const print = await this.print(at).catch((e) => { this.ctx.log(`move ${m.id}: reading the paired devices failed: ${errMessage(e)}`); return null; });
        if (print) await this.note(m, { print });
      }
      await this.ctx.control.prepare(at, { reason: 'stop', graceMs: 60_000 }).catch((e) => this.ctx.log(`move ${m.id}: prepare failed: ${errMessage(e)}`));
    }
    await this.ctx.compute.stop(m.fromProviderId);
    if ((await this.ctx.compute.get(m.fromProviderId))?.status === 'running') throw new Error('the computer still runs after it was stopped');
    return this.go(m, 'saving');
  }
  /** mark the row as moving, if it still is as it was read; one that works or sleeps says so to its apps */
  private take(id: string, moveId: string, providerId: string, was: ComputerRow['state']): Promise<ComputerRow | undefined> {
    return this.ctx.repo.changeComputer(id, (r) => (r.providerId === providerId && r.state === was && this.ready(r)
      ? { moving: moveId, openState: null, openUntil: null, ...(isEnded(was) ? {} : { state: 'waking', progress: MOVING_LINE }) } : null));
  }
  /** a job that began on this computer before the row was marked (from then on they wait: worker.ts) */
  private async jobsAtWork(computerId: string): Promise<boolean> {
    return (await this.ctx.repo.jobs.find({ status: 'running', lockedUntil: { gt: this.now() } })).some((j) => j.payload.computerId === computerId);
  }
  private async print(at: ControlTarget): Promise<string> {
    const s = await this.ctx.control.saveDevices(at);
    return sha256hex(s.devices.map((d) => `${d.id} ${d.role} ${d.tokenHash}`).sort().join('\n'));
  }

  /** a long piece of work on a host: asked for, then asked about; tried again under a new key when it failed */
  private async work(m: MoveRow, where: string, what: 'export' | 'import' | 'fill', code: MoveErrorCode, begin: (key: string) => Promise<void>): Promise<HostWork | number> {
    const key = `${m.id}-${m.tries}`;
    const w = await this.mover.work(where, what, key);
    if (w?.state === 'done') return w;
    if (this.over(m)) throw no(code, 'It took too long.');
    if (w?.state === 'failed') {
      this.ctx.log(`move ${m.id}: ${what} failed: ${w.error?.code}: ${w.error?.message}`);
      if (w.error?.code === 'no_room' || w.error?.code === 'too_big') throw no('noDisk', w.error.message);
      if (m.tries + 1 >= TRIES) throw no(code, `${w.error?.message ?? 'It failed'} (tried ${TRIES} times)`);
      await this.note(m, { tries: m.tries + 1 });
      return this.now() + 5_000;
    }
    if (!w) await begin(key);
    return this.now() + 5_000;
  }

  private async save(m: MoveRow): Promise<number | null> {
    const w = await this.work(m, m.fromProviderId, 'export', 'saveFailed', (key) => this.mover.export(m.fromProviderId, key));
    if (typeof w === 'number') return w;
    if (!w.archive) throw no('saveFailed', `${m.fromHost} said nothing about the copy it made.`);
    return this.go(m, 'copying', { archive: w.archive });
  }
  private async copy(m: MoveRow): Promise<number | null> {
    const w = await this.work(m, m.toProviderId!, 'import', 'copyFailed', (key) => (m.fromCopy
      ? this.offsite!.fetchTo(m.computerId, m.toProviderId!, key, m.fromCopy) : this.mover.send(m.fromProviderId, m.toProviderId!, key, m.archive as MoveArchive)));
    return typeof w === 'number' ? w : this.go(m, 'filling');
  }
  private async fill(m: MoveRow): Promise<number | null> {
    const w = await this.work(m, m.toProviderId!, 'fill', 'fillFailed', (key) => this.mover.fill(m.toProviderId!, key, m.archive!.backupId, m.fromArch ?? 'unknown'));
    return typeof w === 'number' ? w : this.go(m, 'checking');
  }

  private async check(m: MoveRow): Promise<number | null> {
    const c = await this.mine(m);
    if (!m.tries) {
      await this.same(m, c);
      await this.note(m, { tries: 1 });
    }
    // read again: it called while this ran
    if (!(await this.ctx.repo.moves.get(m.id))?.seenAt) {
      if (this.over(m)) throw no('unhealthy', 'The computer on the new server started but never called this server.');
      return this.now() + 5_000;
    }
    return this.go(m, 'switching');
  }
  /** start the new computer, held, and compare it with the one it stands for */
  private async same(m: MoveRow, c: ComputerRow): Promise<void> {
    // a server it lived on before keeps a mark that it moved away: not any more
    await this.mover.moved(m.toProviderId!, null);
    try { await this.ctx.compute.start(m.toProviderId!, { copy: isEnded(m.was) }); } catch (e) {
      // the memory went to others since the check: the person waits, so this one isn't waited out
      if (/low_memory/.test(errMessage(e))) throw no('noMemory', `${m.toHost} no longer has the memory free to start it.`);
      throw e;
    }
    const at = this.target(c, m.toUrl!);
    const said = await this.ctx.control.bootstrap(at, await this.computers.bootstrapRequest(c, m.toUrl!));
    if (c.controlKey && said.key !== c.controlKey) throw no('notSame', 'The computer on the new server has another key: it isn\'t the same one.');
    if (said.revision !== undefined && said.revision < (c.version ?? 0)) throw no('oldImage', `${m.toHost} has an older computer image (${said.revision}) than this computer (${c.version}). Update it first.`);
    if (m.print && (await this.print(at)) !== m.print) throw no('notSame', 'The computer on the new server has other devices paired: it isn\'t the same one.');
  }

  private async switch(m: MoveRow): Promise<number | null> {
    const cur = await this.ctx.repo.computers.get(m.computerId);
    if (cur?.providerId !== m.toProviderId) {
      const c = await this.mine(m);
      // started by hand meanwhile: what it wrote since isn't in the copy. A server that doesn't answer now is no reason to stay on it
      const old = await this.briefly(this.ctx.compute.get(m.fromProviderId)).catch(() => null);
      if (old?.status === 'running') throw no('sourceRan', `The computer was started on ${m.fromHost} during the move.`);
      if ((await this.ctx.compute.get(m.toProviderId!))?.status !== 'running') throw no('unhealthy', 'The computer on the new server stopped by itself.');
      const done = await this.ctx.repo.changeComputer(c.id, (r) => (r.moving === m.id && r.providerId === m.fromProviderId ? this.at(r, m.toProviderId!, m.toUrl!, m.gen, m.toHost!) : null));
      if (!done) throw no('changed', 'The computer changed meanwhile.');
    }
    return this.go(m, 'opening');
  }
  /** what changes in the row when the computer lives elsewhere */
  private at(r: ComputerRow, providerId: string, publicUrl: string, tokenGen: number, host: string): Partial<ComputerRow> {
    return {
      providerId, publicUrl, tokenGen, ...(r.wantHost ? { wantHost: host } : {}),
      movedFrom: [r.publicUrl!, ...(r.movedFrom ?? [])].filter((u, i, all) => u !== publicUrl && all.indexOf(u) === i).slice(0, 8),
    };
  }

  private async open(m: MoveRow): Promise<number | null> {
    const c = await this.ctx.repo.computers.get(m.computerId);
    if (!c || c.state === 'deleted') return this.goneWith(m);
    if (c.moving === m.id) {
      // as its plan says now (it may have been paid again meanwhile, which queued a wake)
      if (isEnded(c.state)) { await this.ctx.compute.stop(m.toProviderId!); await this.release(m, () => ({})); } else {
        const ok = await this.ctx.control.state(this.target(c, m.toUrl!), { state: 'ok' }).then(() => true, (e) => { this.ctx.log(`move ${m.id}: letting it work failed: ${errMessage(e)}`); return false; });
        if (ok) await this.release(m, () => ({ state: 'running', lastActiveAt: this.now() }));
        else if (this.now() - m.stepAt < 2 * MINUTE) return this.now() + 5_000;
        else await this.wake(m); // it stopped answering since the check: the ordinary wake goes on with it
      }
      await this.computers.log(m.computerId, 'instance.moved', 'system', `${m.fromHost} to ${m.toHost}`);
    }
    return this.go(m, 'retiring', { backAt: this.now() });
  }
  /** the row is nobody's any more: what was held up goes on */
  private release(m: MoveRow, patch: (r: ComputerRow) => Partial<ComputerRow>): Promise<ComputerRow | undefined> {
    return this.ctx.repo.changeComputer(m.computerId, (r) => (r.moving === m.id ? { moving: null, progress: null, ...patch(r) } : null));
  }
  private async wake(m: MoveRow): Promise<void> {
    // queued first: a crash between the two leaves a wake that waits for the row, not a row that waits for a wake
    await enqueue(this.ctx, 'computer.wake', { computerId: m.computerId, reason: 'move', fromStopped: true }, { key: `wake:${m.computerId}` });
    await this.release(m, () => ({ state: 'waking', lastActiveAt: this.now() }));
  }

  private async retire(m: MoveRow): Promise<number | null> {
    const c = await this.ctx.repo.computers.get(m.computerId);
    if (!c || c.state === 'deleted') return this.goneWith(m);
    try {
      await this.briefly(this.ctx.compute.stop(m.fromProviderId));
      await this.briefly(this.mover.moved(m.fromProviderId, m.toUrl));
    } catch (e) {
      // (a lost one isn't waited for: should it come back, its copy is told and deleted by `clean`)
      if (m.fromCopy) { this.ctx.log(`move ${m.id}: ${m.fromHost} can't be told that the computer lives on ${m.toHost} now: ${errMessage(e).slice(0, 160)}`); return this.retired(m); }
      // a server that is gone for good can't be told; its copy has a token that no longer counts
      if (this.now() - m.stepAt < DAY) throw e;
      this.tell('copy', m, `${m.fromHost} was never told that it moved: ${errMessage(e).slice(0, 160)}`);
    }
    return this.retired(m);
  }
  private async retired(m: MoveRow): Promise<null> {
    const keepUntil = this.now() + KEEP_COPY_MS;
    await this.queueClean(m.id, keepUntil);
    await this.ctx.repo.changeMove(m.id, (r) => (r.step === 'retiring' && r.live ? { live: null, step: 'done', finishedAt: this.now(), copy: 'kept', leftId: m.fromProviderId, keepUntil } : null));
    // deleted just now: whoever deleted it couldn't see this copy yet
    const after = await this.ctx.repo.computers.get(m.computerId);
    if (!after || after.state === 'deleted') await this.dropCopy(m.id);
    this.ctx.log(`move ${m.id}: computer ${m.computerId} moved from ${m.fromHost} to ${m.toHost}`);
    return null;
  }

  /** deleted while it moved, by its owner or with its account: nothing of it stays on either server, and no copy is kept */
  private async goneWith(m: MoveRow): Promise<null> {
    await this.ctx.compute.delete(m.toProviderId!);
    let left = false;
    try { await this.ctx.compute.delete(m.fromProviderId); } catch (e) { if (!m.fromCopy) throw e; left = true; }
    // on a server that is lost: deleted there should it come back within a week, as any copy left behind
    if (left) await this.queueClean(m.id, this.now());
    await this.ctx.repo.changeMove(m.id, (r) => (r.step === m.step && r.live ? { live: null, step: 'failed', finishedAt: this.now(), ...(left ? { copy: 'kept', leftId: m.fromProviderId, keepUntil: this.now() } : { copy: 'deleted', leftId: null, keepUntil: null }), error: { code: 'changed', message: 'The computer was deleted meanwhile.' } } : null));
    return null;
  }

  /** a move that failed before the switch: the old computer goes on first, then what was made on the target goes */
  private async goHome(m: MoveRow): Promise<number | null> {
    const c = await this.ctx.repo.computers.get(m.computerId);
    if (c?.moving === m.id && c.providerId === m.fromProviderId) {
      // stopped before the old one starts; if its server doesn't answer, it is held all the same (its token never counted)
      await this.briefly(this.ctx.compute.stop(m.toProviderId!)).catch((e) => this.ctx.log(`move ${m.id}: stopping the new computer failed: ${errMessage(e)}`));
      if (isEnded(c.state)) await this.release(m, () => ({}));
      // its account closed: it isn't started again, the deletion takes it from here
      else if (m.error?.code === 'leaving') await this.release(m, () => ({ state: 'stopped' }));
      // its server is lost: waking it there can't work. It sleeps until it is brought back again, or its server is
      else if (m.fromCopy) await this.release(m, () => ({ state: 'asleep' }));
      else if (m.was === 'running' || isEnded(m.was)) await this.wake(m);
      else {
        await this.briefly(this.ctx.compute.pause(m.fromProviderId)).catch((e) => this.ctx.log(`move ${m.id}: letting it sleep again failed: ${errMessage(e)}`));
        await this.release(m, () => ({ state: 'asleep' }));
      }
      await this.note(m, { backAt: this.now() });
    }
    if (m.toProviderId && c?.providerId !== m.toProviderId) {
      await this.ctx.compute.delete(m.toProviderId);
      // it lived there before: that server goes on sending its old address on
      if (c?.publicUrl && m.toUrl && c.movedFrom?.includes(m.toUrl)) await this.mover.moved(m.toProviderId, c.publicUrl);
    }
    return this.end(m);
  }
  private briefly<T>(p: Promise<T>): Promise<T> {
    let t: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([p, new Promise<never>((_, rej) => { t = setTimeout(() => rej(new Error('no answer in 45 s')), 45_000); t.unref?.(); })]).finally(() => clearTimeout(t));
  }

  /* ------------------------------------------------- back to the old copy */

  private async back(m: MoveRow): Promise<number | null> {
    let c = await this.ctx.repo.computers.get(m.computerId);
    if (!c || c.state === 'deleted') throw no('changed', 'The computer was deleted meanwhile.');
    if (c.providerId !== m.fromProviderId) {
      if (c.providerId !== m.toProviderId) throw no('changed', 'The computer has moved again since.');
      if (c.moving !== m.id) {
        const was = c.state;
        // a computer whose server is gone hangs in a wake that can't work: taken all the same when forced
        const stuck = m.force && was === 'waking' && !c.moving;
        if (!this.ready(c) && !stuck) return this.over(m) ? this.stay(m, no('busy', 'The computer was being changed, repaired or started.')) : this.now() + 10_000;
        await this.note(m, { was: stuck ? 'running' : was });
        const next = stuck ? await this.ctx.repo.changeComputer(c.id, (r) => (r.state === 'waking' && !r.moving && r.providerId === m.toProviderId ? { moving: m.id, progress: MOVING_LINE } : null)) : await this.take(c.id, m.id, m.toProviderId!, was);
        if (!next) return this.now() + 5_000;
        c = next;
      }
      if (await this.jobsAtWork(c.id)) return this.now() + 5_000;
      if (m.was === 'running' && !m.force) await this.ctx.control.prepare(this.target(c, m.toUrl!), { reason: 'stop', graceMs: 60_000 }).catch(() => undefined);
      try { await this.briefly(this.ctx.compute.stop(m.toProviderId!)); } catch (e) {
        if (!m.force) throw this.over(m) ? no('newDown', `${m.toHost} doesn't answer, so the computer there can't be stopped: ${errMessage(e)}`) : e;
        this.ctx.log(`move ${m.id}: going back although ${m.toHost} doesn't answer`);
      }
      await this.mover.moved(m.fromProviderId, null);
      if (!(await this.ctx.repo.changeComputer(c.id, (r) => (r.moving === m.id && r.providerId === m.toProviderId ? this.at(r, m.fromProviderId, m.fromUrl, m.fromGen, m.fromHost) : null)))) throw no('changed', 'The computer changed meanwhile.');
      c = (await this.ctx.repo.computers.get(c.id))!;
    }
    if (c.moving === m.id) {
      if (isEnded(c.state)) await this.release(m, () => ({}));
      else await this.wake(m);
      await this.computers.log(c.id, 'instance.move_undone', 'system', `back to the copy on ${m.fromHost}`);
    }
    await this.briefly(this.mover.moved(m.toProviderId!, m.fromUrl)).catch((e) => this.tell('copy', m, `${m.toHost} couldn't be told that it went back: ${errMessage(e).slice(0, 160)}`));
    const keepUntil = this.now() + KEEP_COPY_MS;
    await this.queueClean(m.id, keepUntil);
    await this.ctx.repo.changeMove(m.id, (r) => (r.step === 'backing' && r.live ? { live: null, step: 'undone', finishedAt: this.now(), copy: 'kept', leftId: m.toProviderId, keepUntil } : null));
    return null;
  }
  /** going back didn't work: it stays where it is, and starts there again */
  private async stay(m: MoveRow, e: unknown): Promise<null> {
    const c = await this.ctx.repo.computers.get(m.computerId);
    if (!c || c.state === 'deleted') return this.goneWith(m);
    if (c?.moving === m.id) {
      await this.briefly(this.mover.moved(m.fromProviderId, m.toUrl)).catch(() => undefined);
      if (isEnded(c.state)) await this.release(m, () => ({}));
      else await this.wake(m);
    }
    const error = { code: e instanceof MoveRefusal ? e.code : 'failed', message: errMessage(e).slice(0, 400) };
    await this.ctx.repo.changeMove(m.id, (r) => (r.step === 'backing' && r.live ? { live: null, step: 'done', error } : null));
    return null;
  }

  /* ---------------------------------------------------- the copy left behind */

  /** the job that deletes it; answers when to look again. Never the one the row names, whatever else is wrong */
  async clean(id: string): Promise<number | null> {
    const m = await this.ctx.repo.moves.get(id);
    if (!m || m.copy !== 'kept' || !m.leftId) return null;
    const now = this.now();
    if ((m.keepUntil ?? 0) > now) return m.keepUntil!;
    if (await this.ctx.repo.moves.one({ live: m.computerId })) return now + 60 * MINUTE;
    if (await this.ctx.repo.computers.one({ providerId: m.leftId })) {
      this.tell('copy', m, `the copy to delete (${m.leftId}) is where the computer lives; left alone`);
      await this.ctx.repo.moves.update(m.id, { copy: null });
      return null;
    }
    const c = await this.ctx.repo.computers.get(m.computerId);
    // the one that took over has never been heard of since: the old copy may be all there is
    if (c && c.state !== 'deleted' && !isEnded(c.state) && m.step !== 'failed' && m.step !== 'cancelled' && (c.lastHeartbeatAt ?? 0) < (m.backAt ?? m.finishedAt ?? 0)) {
      this.tell('copy', m, `the computer hasn't been heard from since it moved to ${m.toHost}; its old copy is kept another day`);
      await this.ctx.repo.moves.update(m.id, { keepUntil: now + DAY });
      return now + DAY;
    }
    if (m.step === 'done' || m.step === 'undone') {
      try { await this.mover.deleteKept(m.leftId); } catch (e) {
        // that host was never told it moved (it was away then): told now, then deleted
        if (!/not_moved/.test(errMessage(e))) throw e;
        await this.ctx.compute.stop(m.leftId);
        await this.mover.moved(m.leftId, c?.publicUrl ?? m.toUrl);
        await this.mover.deleteKept(m.leftId);
      }
    } else await this.ctx.compute.delete(m.leftId);
    await this.ctx.repo.moves.update(m.id, { copy: 'deleted' });
    if (c) await this.computers.log(m.computerId, 'instance.move_copy_deleted', 'system', this.mover.hostOf(m.leftId));
    return null;
  }
  /** its server hasn't answered for days */
  async giveUpClean(id: string): Promise<void> {
    const m = await this.ctx.repo.changeMove(id, (r) => (r.copy === 'kept' ? { copy: 'lost' } : null));
    if (m) this.tell('copy', m, `the copy ${m.leftId} couldn't be deleted for a week. If that server still exists, delete it there by hand`);
  }
}

/** what a step that ran out of time is called */
const CODE_OF: Partial<Record<MoveStep, MoveErrorCode>> = {
  queued: 'serverDown', reserving: 'serverDown', closing: 'stopFailed', saving: 'saveFailed', copying: 'copyFailed', filling: 'fillFailed', checking: 'unhealthy',
};
