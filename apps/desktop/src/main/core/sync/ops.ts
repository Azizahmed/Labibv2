/**
 * LABIB: operations, the unit a synced Labib is made of (docs/SYNC-PLAN.md §2), and the state they build.
 *
 * Every change to synced data is an operation on one register: collection `c`, record `k`, and, for a field (or a
 * message of a thread, an entry of a memory, a file of an agent's folder), `f`. An operation sets the register's value
 * `v` or, with `d`, deletes it; one without `f` and with `d` deletes the whole record (a tombstone: a register of that
 * record stamped no later than the tombstone is gone, whichever copy it came from). On each register the latest stamp
 * (`h`, hlc.ts) wins, so applying the same operations in any order gives the same state.
 *
 * The log (`OpLog`) is append-only JSON lines beside the store; reading it back and applying every line rebuilds the
 * state (`OpState`).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { hlcNode } from './hlc';

export interface Op {
  /** the stamp (hlc.ts) */
  h: string;
  /** collection: `bots`, `threads`, `messages`, `memory`, … */
  c: string;
  /** record: an id (a bot's, a thread's), or the collection's one record (`settings`) */
  k: string;
  /** register in the record: a field name, a message id, a memory line's key, a file's path */
  f?: string;
  /** the value set (absent on a delete) */
  v?: unknown;
  /** a delete: of the register (`f`), or of the whole record */
  d?: 1;
}

/** An operation before it is stamped. */
export type OpDraft = Omit<Op, 'h'>;

export interface Register { h: string; v?: unknown; d?: 1 }
export interface RecordState { del?: string; regs: Map<string, Register> }

/** Set on a record when it is made, never changed: a record of a collection that has no field of its own for that. */
export const IS = '#is';
/** Collections whose records have a field that is there from the start; the others' have `#is`, but for the ones below. */
const FIRST: Readonly<Record<string, string>> = { bots: 'id', threads: 'id', routines: 'id', groups: 'id', files: 'id', routineRuns: 'at' };
/** Collections that are a set of entries, or one record that is never deleted. */
const ENTRIES: ReadonlySet<string> = new Set(['messages', 'memory', 'folder', 'rooms', 'settings', 'libraryFolders', 'labib']);
const firstOf = (c: string): string | undefined => (ENTRIES.has(c) ? undefined : FIRST[c] ?? IS);

/** The state operations build: per collection, per record, its tombstone and its registers. */
export class OpState {
  readonly colls = new Map<string, Map<string, RecordState>>();

  apply(op: Op): boolean {
    let recs = this.colls.get(op.c);
    if (!recs) { recs = new Map(); this.colls.set(op.c, recs); }
    let rec = recs.get(op.k);
    if (!rec) { rec = { regs: new Map() }; recs.set(op.k, rec); }
    if (op.f === undefined) {
      if (!op.d) return false;
      if (rec.del && rec.del >= op.h) return false;
      rec.del = op.h;
      return true;
    }
    const cur = rec.regs.get(op.f);
    if (cur && cur.h >= op.h) return false;
    rec.regs.set(op.f, op.d ? { h: op.h, d: 1 } : { h: op.h, v: op.v });
    return true;
  }

  /**
   * A record one copy deleted, and another, which hadn't heard, changed later: it stays deleted (its other fields are gone
   * with it, and half of one is worse than none) until it is made again whole.
   */
  private isGone(c: string, rec: RecordState): boolean {
    const f = rec.del ? firstOf(c) : undefined;
    if (!f) return false;
    const r = rec.regs.get(f);
    return !r || !!r.d || r.h <= rec.del!;
  }

  /** A record's live registers (set after its tombstone, not deleted), or undefined when it has none or was deleted. */
  live(c: string, k: string): Map<string, unknown> | undefined {
    const rec = this.colls.get(c)?.get(k);
    if (!rec || this.isGone(c, rec)) return undefined;
    const out = new Map<string, unknown>();
    for (const [f, r] of rec.regs) if (!r.d && (!rec.del || r.h > rec.del)) out.set(f, r.v);
    return out.size ? out : undefined;
  }

  /** The copy that wrote a register's latest value, or undefined when it has none. */
  writer(c: string, k: string, f: string): string | undefined {
    const r = this.colls.get(c)?.get(k)?.regs.get(f);
    return r && hlcNode(r.h);
  }

  /** The keys of a collection's records that have live registers. */
  keys(c: string): string[] {
    return [...(this.colls.get(c)?.keys() ?? [])].filter((k) => this.live(c, k));
  }

  /** The record as an object of its live fields (`#`-prefixed registers, such as `#pos`, left out). */
  record(c: string, k: string): Record<string, unknown> | undefined {
    const live = this.live(c, k);
    if (!live) return undefined;
    const out: Record<string, unknown> = {};
    for (const [f, v] of live) if (!f.startsWith('#')) out[f] = v;
    return out;
  }

  /** The collection's records in order: by their `#pos` register, then by id. */
  records(c: string): Record<string, unknown>[] {
    return this.entries(c).map(([, rec]) => rec);
  }

  /** The collection's records with their keys, in the order `records` gives. */
  entries(c: string): [string, Record<string, unknown>][] {
    return this.keys(c)
      .map((k) => ({ k, pos: Number(this.live(c, k)?.get('#pos') ?? Infinity), rec: this.record(c, k)! }))
      .sort((a, b) => a.pos - b.pos || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
      .map((x) => [x.k, x.rec] as [string, Record<string, unknown>]);
  }

  /** The state as the fewest operations that build it: each tombstone and each register's latest, oldest first. */
  toOps(only?: ReadonlySet<string>): Op[] {
    const out: Op[] = [];
    for (const [c, recs] of this.colls) {
      if (only && !only.has(c)) continue;
      for (const [k, rec] of recs) {
        if (rec.del) out.push({ h: rec.del, c, k, d: 1 });
        for (const [f, r] of rec.regs) {
          // a register its record's tombstone already hides is dropped (the tombstone keeps it hidden)
          if (rec.del && r.h <= rec.del) continue;
          out.push(r.d ? { h: r.h, c, k, f, d: 1 } : { h: r.h, c, k, f, v: r.v });
        }
      }
    }
    return out.sort((a, b) => (a.h < b.h ? -1 : a.h > b.h ? 1 : 0));
  }

  /** How many registers and tombstones the state holds (what a compacted log is as long as). */
  get size(): number {
    let n = 0;
    for (const recs of this.colls.values()) for (const rec of recs.values()) n += rec.regs.size + (rec.del ? 1 : 0);
    return n;
  }
}

/** A page goes on past its size to the end of a record, this far (what one `receive` may carry). */
const PAGE_WHOLE = 2_000;

/** Append-only operations on disk, one JSON line each; the version vector of what it holds. */
export class OpLog {
  /** per copy (node), the latest stamp of it this log holds */
  readonly vector = new Map<string, string>();
  private count = 0;

  constructor(readonly path: string) {
    mkdirSync(dirname(path), { recursive: true });
  }

  get size(): number { return this.count; }

  /**
   * Every operation in the log, in order. A last line cut short (the app stopped mid-write) is dropped and the
   * file is rewritten without it, so the next append starts on a line of its own.
   */
  read(): Op[] {
    if (!existsSync(this.path)) return [];
    const text = readFileSync(this.path, 'utf8');
    const lines = text.split('\n');
    const ops: Op[] = [];
    let bad = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (!line) continue;
      try {
        const op = JSON.parse(line) as Op;
        if (typeof op.h !== 'string' || typeof op.c !== 'string' || typeof op.k !== 'string') throw new Error('not an op');
        ops.push(op);
      } catch {
        bad = true;
      }
    }
    if (bad || (text && !text.endsWith('\n'))) writeFileSync(this.path, ops.map((o) => `${JSON.stringify(o)}\n`).join(''));
    for (const op of ops) this.note(op);
    this.count = ops.length;
    return ops;
  }

  /** Whether the log holds an operation as new as `h` from its copy (one at or before it came already). */
  has(h: string): boolean {
    const cur = this.vector.get(hlcNode(h));
    return !!cur && cur >= h;
  }

  /**
   * The operations a copy that has `vector` lacks, in log order: at most `limit` of them and, past the first, about
   * `maxBytes` of JSON (a page has to fit one message of the channel). A record's operations that lie together stay in
   * one page: the copy that takes a page writes what it has of each record, and half of one (an agent with no folder name
   * yet) would stay as written if the next page never came.
   */
  missing(vector: Readonly<Record<string, string>>, limit: number, maxBytes = 4 * 1024 * 1024): { ops: Op[]; more: boolean } {
    const ops: Op[] = [];
    let bytes = 0;
    if (!existsSync(this.path)) return { ops, more: false };
    for (const line of readFileSync(this.path, 'utf8').split('\n')) {
      if (!line) continue;
      let op: Op;
      try { op = JSON.parse(line) as Op; } catch { continue; }
      const seen = vector[hlcNode(op.h)];
      if (seen && seen >= op.h) continue;
      if (ops.length >= limit || (ops.length && bytes + line.length > maxBytes)) {
        const last = ops[ops.length - 1]!;
        if (op.c !== last.c || op.k !== last.k || !firstOf(op.c) || ops.length >= PAGE_WHOLE) return { ops, more: true };
      }
      bytes += line.length;
      ops.push(op);
    }
    return { ops, more: false };
  }

  /** Replaces the whole log (compaction), through a file beside it so a crash leaves one or the other. */
  rewrite(ops: readonly Op[]): void {
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, ops.map((o) => `${JSON.stringify(o)}\n`).join(''));
    renameSync(tmp, this.path);
    this.vector.clear();
    for (const op of ops) this.note(op);
    this.count = ops.length;
  }

  append(ops: readonly Op[]): void {
    if (!ops.length) return;
    appendFileSync(this.path, ops.map((o) => `${JSON.stringify(o)}\n`).join(''));
    for (const op of ops) this.note(op);
    this.count += ops.length;
  }

  private note(op: Op): void {
    const node = hlcNode(op.h);
    const cur = this.vector.get(node);
    if (!cur || op.h > cur) this.vector.set(node, op.h);
  }
}
