import { randomBytes } from 'node:crypto';
import type { ComputerMover } from '../adapters/compute/types';
import type { S3Store } from '../adapters/store/s3';
import { enqueue, type Ctx } from '../context';
import { UniqueViolation } from '../db/table';
import type { ComputerRow, OffsiteCopy, OffsiteNext, OffsiteRow, OffsiteTrash } from '../db/tables';
import { openSecret, sealSecret } from '../panel/totp';
import { DAY, MINUTE, errMessage, newId } from '../util';

/**
 * The newest nightly copy of every cloud computer, kept a second time in an S3 store away from its server, so that a lost
 * server loses at most a day (labib/hostd README, "Copies off the server"). Off unless OFFSITE_S3_* is set.
 *
 * The computer's server encrypts and sends; this one decides, signs the addresses and keeps the keys: one random key per
 * computer, sealed under SERVER_SECRET like every secret here. Deleting a computer destroys its key first, so what is left
 * in the store can't be read by anybody from that moment, and then the object.
 *
 * One job per computer (`offsite.copy`, its payload says `copyOf`, not `computerId`: it holds up nothing else that is due
 * on the computer, a move least of all), run again and again. Where it is lives in `offsite_copies.next`:
 *
 *   opening    an upload is begun in the store. The object's name is written down before, so nothing is ever left unnamed.
 *   sending    the server encrypts the newest nightly copy and sends it, part by part. Then the store puts it together.
 *   checking   the server reads all of it back, opens it and compares it with what it sent.
 *   (done)     one write: the new copy is the copy, and the older one goes in the trash. Only then is it deleted.
 *
 * Anything that fails leaves the older copy and the server's own backups as they are, and is tried again later.
 */

/** one computer at a time per server; a copy that takes longer than this is given up (80 GB at 2 MB a second is 11 hours) */
export const SEND_LIMIT_MS = 12 * 60 * MINUTE;
/** an address signed for it lasts a little longer */
const URL_SECONDS = 13 * 3600;
const POLL_MS = 20_000;
const TRIES = 4;
/** a server or a store that doesn't answer is asked this often before this try is given up */
const TROUBLES = 6;
const TROUBLE_MS = 5 * MINUTE;
/** a computer whose newest copy off its server is older than this is told of */
export const OFFSITE_LATE_MS = 48 * 60 * MINUTE;
/** something that should have been deleted from the store and is still there after this is told of */
const TRASH_LATE_MS = 2 * DAY;
/** the sweep looks for a newer nightly copy when the one in the store is older than this */
const STALE_MS = 26 * 60 * MINUTE;

const MIB = 1 << 20;
/** what an archive is long in the store (labib/hostd/src/offsite.ts `storedSize`: 40 bytes in front, 16 for every MiB) */
export const storedSize = (n: number): number => 40 + n + 16 * Math.max(1, Math.ceil(n / MIB));
/** parts of 64 MiB, or larger so that there are 500 at most (every address goes in one request, and nginx takes 1 MB) */
export function parts(sizeBytes: number, least = 64 * MIB): { partBytes: number; count: number } {
  const stored = storedSize(sizeBytes);
  const partBytes = Math.max(least, Math.ceil(stored / 500 / MIB) * MIB);
  return { partBytes, count: Math.ceil(stored / partBytes) };
}

/** a computer's own id, the same on every server it lives on */
const ownId = (providerId: string | null): string => (providerId ?? '').slice((providerId ?? '').indexOf(':') + 1);
const trashOf = (x: { store: string; object: string; uploadId?: string | null } | null, at: number): OffsiteTrash[] => (x ? [{ store: x.store, object: x.object, uploadId: x.uploadId ?? null, at }] : []);

export type OffsiteState = { computerId: string; host: string; /** the nightly copy the one in the store was made from */ backupAt: number | null; late: boolean; why: string | null };

export class OffsiteService {
  constructor(private ctx: Ctx, /** (tests send smaller parts) */ public leastPart = 64 * MIB) {}

  get store(): S3Store | null { return this.ctx.store ?? null; }
  get on(): boolean { return !!this.store && !!this.ctx.compute.mover; }
  private get mover(): ComputerMover { return this.ctx.compute.mover!; }
  private now(): number { return this.ctx.clock(); }
  /** the copy that can be brought back with today's settings */
  usable(row: OffsiteRow | undefined): OffsiteCopy | null { return row?.copy && row.copy.store === this.store?.id && !row.forgottenAt ? row.copy : null; }

  /* ------------------------------------------------------------- the queue */

  /** make a copy of this computer's newest nightly copy, if there is a newer one than the store has */
  async queue(computerId: string): Promise<void> {
    if (this.on) await enqueue(this.ctx, 'offsite.copy', { copyOf: computerId }, { key: `offsite:${computerId}` });
  }

  /**
   * Once an hour: what the nightly copies didn't queue (the store was just set up, a job was lost), and what should be gone
   * from the store and isn't yet, also of computers an older version of this server deleted.
   */
  async sweep(): Promise<void> {
    if (!this.on) return;
    const now = this.now();
    const rows = new Map((await this.ctx.repo.offsiteCopies.find({})).map((r) => [r.id, r]));
    const all = new Map((await this.ctx.repo.computers.find({})).map((c) => [c.id, c]));
    for (const r of rows.values()) {
      const c = all.get(r.id);
      const gone = !c || c.state === 'deleted';
      try {
        if (gone && !r.forgottenAt) await this.forget(r.id);
        else if (r.trash.length) await this.empty(r.id);
        if (gone) await this.drop(r.id);
      } catch (e) { this.ctx.log(`copies off the servers: ${r.id}: ${errMessage(e)}`); }
    }
    for (const c of all.values()) {
      if (!this.wanted(c)) continue;
      const row = await this.row(c);
      if (row && (row.next || now - (this.usable(row)?.backupAt ?? 0) > STALE_MS)) await this.queue(c.id);
    }
  }
  private wanted(c: ComputerRow | undefined): c is ComputerRow & { providerId: string } {
    return !!c?.providerId && !c.deletedAt && (c.state === 'running' || c.state === 'asleep') && !!this.mover.hostOf(c.providerId);
  }

  /** its row, made with a key of its own the first time; null: it is being deleted */
  private async row(c: ComputerRow): Promise<OffsiteRow | null> {
    const now = this.now();
    const fresh = () => sealSecret(this.ctx.config.serverSecret, randomBytes(32).toString('base64url'));
    const had = await this.ctx.repo.offsiteCopies.get(c.id);
    if (!had) {
      const row: OffsiteRow = { id: c.id, key: fresh(), copy: null, next: null, live: null, trash: [], trashed: 0, error: null, failedAt: null, fails: 0, forgottenAt: null, forgottenId: null, createdAt: now, updatedAt: now };
      try { await this.ctx.repo.offsiteCopies.insert(row); return row; } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
      return (await this.ctx.repo.offsiteCopies.get(c.id)) ?? null;
    }
    if (!had.forgottenAt) return had;
    // deleted, and a plan was bought again: another computer under the same row, with another key (or its deletion was called off)
    if (ownId(c.providerId) === ownId(had.forgottenId) && now - had.forgottenAt < DAY) return null;
    return (await this.change(c.id, (r) => (r.forgottenAt ? { key: fresh(), forgottenAt: null, forgottenId: null, error: null, failedAt: null, fails: 0, createdAt: now } : null), true)) ?? null;
  }
  /** changed by what it says now, unless the computer was deleted meanwhile; undefined: it wasn't */
  private change(id: string, f: (r: OffsiteRow) => Partial<OffsiteRow> | null, forgottenToo = false): Promise<OffsiteRow | undefined> {
    return this.ctx.repo.changeOffsite(id, (r) => { const p = r.forgottenAt && !forgottenToo ? null : f(r); return p && { ...p, ...(p.trash ? { trashed: p.trash.length } : {}), updatedAt: this.now() }; });
  }
  /** the same for the copy under way, if it still is this one */
  private note(row: OffsiteRow, patch: Partial<OffsiteNext>): Promise<OffsiteRow | undefined> {
    return this.change(row.id, (r) => (r.next?.object === row.next!.object ? { next: { ...r.next, ...patch } } : null));
  }
  private secret(row: OffsiteRow): string | null { return row.key ? openSecret(this.ctx.config.serverSecret, row.key) : null; }

  /* --------------------------------------------------------------- the job */

  /** goes on until it has to wait (answers when to look again) or there is nothing more to do (null) */
  async run(computerId: string): Promise<number | null> {
    if (!this.on) return null;
    for (let i = 0; i < 12; i++) {
      let at: number | null | 'on';
      try { at = await this.step(computerId); } catch (e) { at = await this.trouble(computerId, e); }
      if (at !== 'on') return at;
    }
    return this.now() + POLL_MS;
  }

  private async step(id: string): Promise<number | null | 'on'> {
    const c = await this.ctx.repo.computers.get(id);
    const had = await this.ctx.repo.offsiteCopies.get(id);
    // stopped by its plan meanwhile: what was begun is finished, nothing new is
    if (!had?.next) return this.wanted(c) ? this.begin(c) : null;
    if (!c || c.state === 'deleted' || had.forgottenAt) return null;
    const row = had as OffsiteRow & { next: OffsiteNext };
    switch (row.next.step) {
      case 'opening': return this.open(row);
      case 'sending': return this.send(row);
      case 'checking': return this.check(row);
    }
  }

  private async begin(c: ComputerRow & { providerId: string }): Promise<number | null | 'on'> {
    const now = this.now();
    if (c.moving) return now + 10 * MINUTE;
    const row = await this.row(c);
    if (!row) return null;
    if (!this.secret(row)) { await this.failed(row, KEY_LOST); return null; }
    const newest = (await this.ctx.compute.listBackups(c.providerId)).filter((b) => b.kind === 'nightly').sort((a, b) => b.createdAt - a.createdAt)[0];
    // (a computer that was moved or restored may have none on its server yet: what the store has stays until then)
    if (!newest?.sizeBytes || newest.createdAt <= (this.usable(row)?.backupAt ?? 0)) return null;
    const host = this.mover.hostOf(c.providerId);
    // one at a time per server
    if ((await this.ctx.repo.offsiteCopies.find({ live: host })).some((r) => r.id !== c.id)) return now + 2 * MINUTE;
    const room = (await this.mover.hosts()).find((h) => h.name === host)?.room;
    if (!room) throw new Error(`${host} isn't answering`);
    if (!room.offsite) { await this.failed(row, `${host}'s labib-hostd can't make copies off the server yet: update it`); return null; }
    const next: OffsiteNext = {
      step: 'opening', store: this.store!.id, object: `computers/${c.id}/${newest.id}-${randomBytes(6).toString('hex')}`, uploadId: null, work: newId('off'), providerId: c.providerId, backupId: newest.id, backupAt: newest.createdAt,
      sizeBytes: newest.sizeBytes, arch: room.arch, sent: null, tries: 0, troubles: 0, startedAt: now, stepAt: now,
    };
    return (await this.change(c.id, (r) => (r.next ? null : { next, live: host }))) ? 'on' : now + MINUTE;
  }

  private async open(row: Going): Promise<'on'> {
    const uploadId = await this.store!.create(row.next.object);
    // deleted while the store answered: nobody else knows of this upload
    if (!(await this.note(row, { uploadId, step: 'sending', stepAt: this.now(), troubles: 0 }))) await this.store!.abort(row.next.object, uploadId);
    return 'on';
  }

  private async send(row: Going): Promise<number | 'on'> {
    const n = row.next;
    if (n.store !== this.store!.id) return this.giveUp(row, 'the store was changed meanwhile');
    if (!n.sent) {
      const key = `${n.work}-${n.tries}`;
      const w = await this.mover.work(n.providerId, 'send', key);
      if (w?.state === 'done' && w.sent) { await this.note(row, { sent: w.sent }); return 'on'; }
      if (w?.state === 'failed') return this.again(row, w.error);
      if (this.now() - n.stepAt > SEND_LIMIT_MS + 60 * MINUTE) return this.giveUp(row, 'it took too long');
      if (!w) {
        const secret = this.secret(row);
        if (!secret) return this.giveUp(row, KEY_LOST);
        const { partBytes, count } = parts(n.sizeBytes, this.leastPart);
        const urls = Array.from({ length: count }, (_, i) => this.store!.presign('PUT', n.object, URL_SECONDS, { partNumber: String(i + 1), uploadId: n.uploadId! }));
        await this.mover.offsiteSend(n.providerId, { key, about: row.id, secret, limitMs: SEND_LIMIT_MS, backupId: n.backupId, partBytes, urls });
      }
      return this.now() + POLL_MS;
    }
    // (put together already, and the answer was lost or this process ended)
    if ((await this.store!.size(n.object)) !== n.sent.storedBytes) {
      await this.store!.complete(n.object, n.uploadId!, n.sent.etags);
      if ((await this.store!.size(n.object)) !== n.sent.storedBytes) return this.giveUp(row, 'the store has another size than what was sent');
    }
    // deleted while the store put it together: its upload can't be given up any more, so the object itself goes
    if (!(await this.note(row, { step: 'checking', stepAt: this.now(), tries: 0, troubles: 0, uploadId: null }))) await this.store!.delete(n.object);
    return 'on';
  }

  private async check(row: Going): Promise<number | null | 'on'> {
    const n = row.next;
    if (n.store !== this.store!.id) return this.giveUp(row, 'the store was changed meanwhile');
    const key = `${n.work}-${n.tries}`;
    const w = await this.mover.work(n.providerId, 'check', key);
    if (w?.state === 'failed') return this.again(row, w.error);
    const copy: OffsiteCopy = { store: n.store, object: n.object, backupId: n.backupId, backupAt: n.backupAt, arch: n.arch, sizeBytes: n.sent!.sizeBytes, storedBytes: n.sent!.storedBytes, sha256: n.sent!.sha256, doneAt: this.now() };
    if (w?.state === 'done') {
      const done = await this.change(row.id, (r) => (r.next?.object === n.object ? { copy, next: null, live: null, error: null, failedAt: null, fails: 0, trash: [...r.trash, ...trashOf(r.copy, this.now())] } : null));
      if (done) this.ctx.log(`computer ${row.id}: its copy of ${new Date(n.backupAt).toISOString()} is off the server too (${copy.storedBytes} bytes)`);
      await this.empty(row.id).catch((e) => this.ctx.log(`copies off the servers: deleting the older copy of ${row.id}: ${errMessage(e)}; tried again within the hour`));
      return 'on'; // (a newer nightly copy may have come meanwhile)
    }
    if (this.now() - n.stepAt > SEND_LIMIT_MS + 60 * MINUTE) return this.giveUp(row, 'reading it back took too long');
    if (!w) {
      const read = this.reading(row, copy);
      if (!read) return this.giveUp(row, KEY_LOST);
      await this.mover.offsiteCheck(n.providerId, { ...read, key });
    }
    return this.now() + POLL_MS;
  }
  private reading(row: OffsiteRow, x: OffsiteCopy): Omit<Parameters<ComputerMover['offsiteCheck']>[1], 'key'> | null {
    const secret = this.secret(row);
    if (!secret) return null;
    return { about: row.id, secret, limitMs: SEND_LIMIT_MS, url: this.store!.presign('GET', x.object, URL_SECONDS), storedBytes: x.storedBytes, sizeBytes: x.sizeBytes, sha256: x.sha256 };
  }

  /* ----------------------------------------------------- when it goes wrong */

  /** the server said that a piece of work failed: again in a while, a few times */
  private async again(row: Going, error?: { code: string; message: string }): Promise<number | 'on'> {
    const why = error?.message ?? 'it failed';
    this.ctx.log(`the copy off the server of computer ${row.id}: ${row.next.step}: ${error?.code}: ${why}`);
    // its backup went meanwhile, or what came back isn't what was sent: from the start, with the newest one
    if (row.next.tries + 1 >= TRIES || ['no_backup', 'offsite_damaged', 'deleted'].includes(error?.code ?? '')) return this.giveUp(row, why);
    await this.note(row, { tries: row.next.tries + 1 });
    await this.change(row.id, () => ({ error: why }));
    return this.now() + TROUBLE_MS;
  }
  /** something didn't answer */
  private async trouble(id: string, e: unknown): Promise<number | null> {
    const why = errMessage(e).slice(0, 200);
    this.ctx.log(`the copy off the server of computer ${id}: ${why}`);
    const row = await this.ctx.repo.offsiteCopies.get(id);
    if (!row || row.forgottenAt) return null;
    if (!row.next) return this.failed(row, why);
    const c = await this.ctx.repo.computers.get(id);
    if (row.next.troubles + 1 >= TROUBLES || c?.providerId !== row.next.providerId) return this.giveUp(row as Going, why);
    await this.note(row, { troubles: row.next.troubles + 1 });
    await this.change(id, () => ({ error: why }));
    return this.now() + TROUBLE_MS;
  }
  /** this try is over; the copy before it stays. When to begin again, from the newest nightly copy */
  private async giveUp(row: Going, why: string): Promise<number> {
    const n = row.next;
    await this.change(row.id, (r) => (r.next?.object === n.object ? { next: null, live: null, trash: [...r.trash, ...trashOf(n, this.now())] } : null));
    await this.empty(row.id).catch((e) => this.ctx.log(`copies off the servers: clearing up after ${row.id}: ${errMessage(e)}`));
    return this.failed(row, why);
  }
  private async failed(row: OffsiteRow, why: string): Promise<number> {
    const r = await this.change(row.id, (x) => ({ error: why, failedAt: this.now(), fails: x.fails + 1 }));
    return this.now() + Math.min(180, 30 * 2 ** Math.min(5, (r?.fails ?? 1) - 1)) * MINUTE;
  }

  /* --------------------------------------------------------------- deleting */

  /**
   * A computer is being deleted: its key goes at once, so its copies can never be read again, and they are deleted from the
   * store, now or, when it doesn't answer, by the hourly sweep. It works the same with the store switched off.
   */
  async forget(computerId: string): Promise<void> {
    const c = await this.ctx.repo.computers.get(computerId);
    await this.change(computerId, (r) => ({ key: null, copy: null, next: null, live: null, forgottenAt: this.now(), forgottenId: c?.providerId ?? null, trash: [...r.trash, ...trashOf(r.copy, this.now()), ...trashOf(r.next, this.now())] }));
    await this.ctx.repo.jobs.deleteWhere({ key: `offsite:${computerId}`, status: 'queued' });
    await this.empty(computerId).catch((e) => this.ctx.log(`copies off the servers: deleting those of ${computerId}: ${errMessage(e)}; its key is gone, and it is tried again every hour`));
  }
  /** the row of a computer that is gone goes with its last object */
  async drop(computerId: string): Promise<void> { await this.ctx.repo.offsiteCopies.deleteWhere({ id: computerId, forgottenAt: { ne: null }, trashed: 0 }); }

  /** delete what is in the trash from the store */
  private async empty(id: string): Promise<void> {
    const row = await this.ctx.repo.offsiteCopies.get(id);
    const store = this.store;
    for (const t of row?.trash ?? []) {
      if (store && t.store === store.id) {
        // twice: a part that was still on its way may have come after the first
        if (t.uploadId) { await store.abort(t.object, t.uploadId); await store.abort(t.object, t.uploadId); }
        await store.delete(t.object);
      } else {
        this.ctx.log(`copies off the servers: ${t.object} is in ${t.store}, which this server no longer uses; it can't be deleted from here`);
        void this.ctx.alerts.event('offsite:old-store', 'Copies are left in a store that is no longer used', { key: t.store, text: `${t.store} still holds copies of cloud computers this server can no longer delete` }, 7 * DAY);
      }
      await this.change(id, (r) => ({ trash: r.trash.filter((x) => x.object !== t.object) }), true);
    }
  }

  /** throw the computer's key and its copies away and begin with a new key: when SERVER_SECRET was changed, or a key may be known to somebody */
  async newKey(computerId: string): Promise<boolean> {
    const done = await this.change(computerId, (r) => ({ key: sealSecret(this.ctx.config.serverSecret, randomBytes(32).toString('base64url')), copy: null, next: null, live: null, error: null, failedAt: null, fails: 0, createdAt: this.now(), trash: [...r.trash, ...trashOf(r.copy, this.now()), ...trashOf(r.next, this.now())] }));
    if (!done) return false;
    await this.empty(computerId).catch((e) => this.ctx.log(`copies off the servers: deleting the older ones of ${computerId}: ${errMessage(e)}`));
    await this.queue(computerId);
    return true;
  }

  /* -------------------------------------------------------- bringing it back */

  /** the copy a computer can be brought back from, or why there is none */
  async source(computerId: string): Promise<{ copy: OffsiteCopy } | { why: string }> {
    if (!this.on) return { why: 'No store for copies off the servers is set up (OFFSITE_S3_ENDPOINT and the others).' };
    const row = await this.ctx.repo.offsiteCopies.get(computerId);
    const copy = this.usable(row);
    if (!copy) return { why: row?.copy ? `Its copy is in ${row.copy.store}, and this server is set to use ${this.store!.id}.` : 'This computer has no copy off its server.' };
    if (!this.secret(row!)) return { why: `${KEY_LOST[0]!.toUpperCase()}${KEY_LOST.slice(1)}.` };
    const size = await this.store!.size(copy.object);
    if (size !== copy.storedBytes) return { why: size === null ? 'The store no longer has its copy.' : 'The copy in the store has another size than it had.' };
    return { copy };
  }
  /** a server fetches a computer's copy from the store into the computer made for it there */
  async fetchTo(computerId: string, providerId: string, key: string, copy: OffsiteCopy): Promise<void> {
    const row = await this.ctx.repo.offsiteCopies.get(computerId);
    const read = row && !row.forgottenAt ? this.reading(row, copy) : null;
    if (!read) throw new Error('the key of this copy is gone');
    await this.mover.offsiteFetch(providerId, { ...read, key, backupId: copy.backupId });
  }

  /* ----------------------------------------------------- what is said of them */

  /** every computer that should have a copy off its server, and how old it is */
  async states(): Promise<OffsiteState[]> {
    if (!this.on) return [];
    const now = this.now();
    const rows = new Map((await this.ctx.repo.offsiteCopies.find({})).map((r) => [r.id, r]));
    return (await this.ctx.repo.computers.find({ deletedAt: null }, { orderBy: ['createdAt', 'asc'] })).filter((c) => this.wanted(c)).map((c) => {
      const row = rows.get(c.id);
      const at = this.usable(row)?.backupAt ?? null;
      // the first one has two days from when the computer was first looked at (made, or the store set up)
      const late = !!row && !row.forgottenAt && (now - Math.max(at ?? 0, row.createdAt) > OFFSITE_LATE_MS || (!!row.key && !this.secret(row)));
      return { computerId: c.id, host: this.mover.hostOf(c.providerId!), backupAt: at, late, why: row && !this.secret(row) && !row.forgottenAt ? KEY_LOST : row?.error ?? null };
    });
  }
  /** what should have gone from the store and hasn't */
  async undeleted(): Promise<{ computerId: string; objects: number }[]> {
    const now = this.now();
    return (await this.ctx.repo.offsiteCopies.find({ trashed: { gt: 0 } })).map((r) => ({ computerId: r.id, objects: r.trash.filter((t) => now - t.at > TRASH_LATE_MS).length })).filter((x) => x.objects);
  }
}
type Going = OffsiteRow & { next: OffsiteNext };
const KEY_LOST = 'its key can’t be opened (was SERVER_SECRET changed?), so its copy off the server can’t be read and no new one is made';
