/**
 * LABIB: one synced Labib (docs/SYNC-PLAN.md). On once the account has it (switch.ts).
 *
 * Phase 1: every write to synced data becomes operations in this copy's log, `<dataDir>/sync/ops.jsonl`, and
 * replaying the log rebuilds the same data (`snapshot`).
 *
 * Phase 2: another copy's operations come in (`receive`) and are written into the store, the agents' memory and their
 * folders; the bytes of files come by content hash (`wanted`, `blobRead`, `blobWrite`); the log is compacted when it
 * has grown past twice what it holds. Swapping with the other copy is peer.ts.
 *
 * What syncs: the settings and records below, less the fields that belong to one machine (`SYNCED`); every thread's
 * messages; each agent's memory, line by line; the files of each agent's folder and the files of the chats, by content
 * hash. What doesn't: devices and pairings, the agents' own sign-ins, and everything §4 of the plan names.
 *
 * Phase 4: the person's secrets (`SEALED`: the Vault, agents' keys, channels, connectors, apps' sign-ins) are operations
 * too, each value sealed with the copies' own key (keyring.ts) before it reaches the log, so no secret is ever in it,
 * nor in a backup of it, in the clear. Where each lives is its service's business (secretSources.ts). `peek` takes in the
 * newest of them ahead of the log, from the sealed shelf (shelf.ts).
 *
 * What services keep for themselves (tasks, notes, workflows and their runs, rooms' messages…) syncs too, each through a
 * `DataSpec` (dataSource.ts, dataSources.ts), attached with the secrets once those services stand.
 *
 * Phase 5: the first merge (firstMerge.ts). `replaceWith` makes this copy the other one's: its agents, chats and the rest
 * go and the other's come, without a word of it in the log, so nothing is deleted there. `overrule` is the other way round.
 */
import { createHash } from 'node:crypto';
import {
  closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, renameSync, rmSync,
  statSync, statfsSync, writeFileSync, writeSync,
} from 'node:fs';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import type { Bot, Message, Routine, Thread } from '@appubot/protocol';
import { MEMORY_FILE } from '@appubot/chat-core';
import { builtInSkillFile } from '@labib/doc-output/design-skills';
import { writeFileAtomic, type FileRecord, type JsonFile, type Store, type StoredRoutineRun } from '../store';
import type { EventBus } from '../events';
import type { Logger } from '../util';
import { EXCLUDED_BOT_DIRS, walk } from '../services/cloudExport';
import { Hlc, hlcNode, newNodeId } from './hlc';
import { IS, OpLog, OpState, type Op, type OpDraft } from './ops';
import { isSealed, type Keyring } from './keyring';
import { isMarked, type DataRecord, type DataSpec, type Marked } from './dataSource';
import type { SecretRecord, SecretSpec } from './secretSource';
import { LOCKED, MapTracker, MessageTracker, POS, RecordTracker, hashOf, keyed, memoryLines, memoryText } from './trackers';

export const SYNC_DIR = 'sync';

/** A collection that syncs: which store file, how its records are keyed, and which fields stay on this machine. */
interface Synced {
  c: string;
  file: (s: Store) => JsonFile<unknown>;
  /** the collection as records by key (one record for a file that is a single object) */
  records: (v: unknown) => Map<string, Record<string, unknown>>;
  /** the key of a file that is a single object */
  single?: string;
  local?: readonly string[];
}

const byId = (v: unknown) => keyed((Array.isArray(v) ? v : []) as { id: string }[], (x) => x.id);
const single = (k: string) => (v: unknown) => new Map([[k, (v && typeof v === 'object' ? v : {}) as Record<string, unknown>]]);

export const SYNCED: readonly Synced[] = [
  {
    c: 'settings', file: (s) => s.settings as JsonFile<unknown>, records: single('settings'), single: 'settings',
    // this machine's: its pairing and connection, computer use, start at login, power, the cloud switch, where
    // things are kept, the folders lent to agents on this disk, and its voice models
    local: ['gateway', 'connect', 'computer', 'launchAtLogin', 'power', 'cloudOnly', 'storage', 'fileAccess', 'voice'],
  },
  // an agent's folder is a path on this disk, its lent folder and computer use are this machine's
  { c: 'bots', file: (s) => s.bots as JsonFile<unknown>, records: byId, local: ['workspace', 'folder', 'computerUse'] },
  { c: 'routines', file: (s) => s.routines as JsonFile<unknown>, records: byId },
  {
    c: 'routineRuns', file: (s) => s.routineRuns as JsonFile<unknown>,
    records: (v) => keyed((Array.isArray(v) ? v : []) as { routineId: string; at: number }[], (r) => `${r.routineId}:${r.at}`),
  },
  // who is working in a room is this run's
  { c: 'groups', file: (s) => s.groups as JsonFile<unknown>, records: byId, local: ['working'] },
  // where a file is kept is a path on this disk
  { c: 'files', file: (s) => s.files as JsonFile<unknown>, records: byId, local: ['storedPath', 'path'] },
  { c: 'libraryFolders', file: (s) => s.libraryFolders as JsonFile<unknown>, records: single('library'), single: 'library' },
];

/** The collections whose values are sealed in the log: one that comes unsealed is refused. */
export const SEALED: ReadonlySet<string> = new Set(['vault', 'channels', 'messengers', 'chatChannels', 'connectors', 'passwordManagers', 'agentKeys', 'endpoints', 'apps']);
const about = (c: string, k: string, f: string): string => `${c}\0${k}\0${f}`;

/**
 * What the cloud computer has to know soon, asleep or not: a routine a person made, changed or removed (not what a run
 * writes on it), a goal begun or ended, a chat channel connected or taken off.
 */
const URGENT_ROUTINE: ReadonlySet<string> = new Set(['name', 'prompt', 'schedule', 'enabled', 'once', 'timeZone', 'botId', 'deliverTo', 'onLimit', 'onMissed', 'newThread']);
const CHANNELS: ReadonlySet<string> = new Set(['channels', 'messengers', 'chatChannels']);

/** A thread's record with what none can do without. */
const wholeThread = (rec: { get?: unknown } & Record<string, unknown> | ReadonlyMap<string, unknown>): boolean => (rec instanceof Map ? rec.has('providerId') : 'providerId' in rec);

/** A thread's fields that are this machine's: the agent session, its folder, whether it is running now. */
export const THREAD_LOCAL: readonly string[] = ['acpSessionId', 'cwd', 'status', 'held', 'place', 'fallback'];
/** A chat has no place of its own (the apps list chats by date): told, two copies would overrule each other's for ever. */
const THREAD_UNSYNCED: ReadonlySet<string> = new Set([...THREAD_LOCAL, POS]);

/**
 * A file of an agent's folder as it syncs: its content hash and size, when it last changed, and the last content of
 * another copy's it was made from (`prev`: edited again, it stays), so a copy can tell an edit made after its own from
 * one made at the same time (it keeps both then).
 */
export interface FolderFile { sha256?: string; size: number; mtime: number; prev?: string }
/** Files bigger than this are listed by size and time only: not moved, and told (`tooBig`). */
const HASH_MAX = 256 * 1024 * 1024;
/** Below this much free disk nothing is taken from another copy: enough for the store's files to be written whole. */
const ROOM_MIN = 64 * 1024 * 1024;
const INSTRUCTION_FILES = new Set(['CLAUDE.md', 'AGENTS.md']);
const GENERATED_MARK = '<!-- Generated by Labib.';
const BUNDLE_SUFFIX = '.appubot-bot.zip';
const DESIGN_RECORD = '.claude/skills/.labib-design-skills.json';
/** A log this long and more than twice what its state holds is compacted when Labib starts. */
const COMPACT_MIN = 1_000;

/** What the copies agree on about themselves: which agent is Labib's own (the Office manager). Only the core writes it. */
const SHARED = 'labib';
/** Labib's own agent (the Office manager), as the copies agree on it: undefined while none said, or it is gone */
export function officeManagerOf(state: OpState): string | undefined {
  const id = state.live(SHARED, 'shared')?.get('officeManager');
  return typeof id === 'string' && state.live('bots', id) ? id : undefined;
}

/** How `replaceWith` goes about it, kept in `joining.json` until it is done: a restart in the middle finishes it. */
export interface Replacing {
  /** an agent of this computer's that stays, with its chats (Labib's own, when the other copy has none) */
  keepBot?: string;
  /** this computer's own secrets, tasks, notes and workflows: the ones the other copy lacks stay, or all of them go (they are another account's) */
  secrets: 'merge' | 'replace';
  /** the agents, chats and the rest are the other's already: only what services keep for themselves is left */
  stored?: true;
  /** this computer's records that stay, noted before the first of them is touched: done again, it can't lose them */
  kept?: { bots: Bot[]; routines: Routine[]; routineRuns: StoredRoutineRun[]; files: FileRecord[] };
}

/** Where a file's bytes go once they come: a path in an agent's folder, or a chat file's place in the files folder. */
interface BlobTarget {
  abs: string; bot?: string; path?: string; file?: string;
  /** the content on disk the coming one takes the place of: anything else there by then was changed here meanwhile */
  over?: string;
}
/**
 * What a register said before another copy's operations: its value, and the copy that wrote it; `from`: what the values
 * that came were made from, one after another (an edit of an edit of this copy's has seen this copy's).
 */
interface Before { v: unknown; by: string | undefined; from: Set<string> }

/** This copy's value of a `both` field that another copy's may write over, and what the ones that came were made from. */
interface Lost { spec: DataSpec; k: string; v: unknown; from: Set<string> }

/** One thing the other copy changed, for telling the windows (app.ts). */
export interface SyncChange { c: string; k: string; f?: string; gone?: boolean; isNew?: boolean }

export interface SyncOpsOptions {
  now?: () => number;
  random?: () => number;
  /** where a new agent's folder is made (default `<dataDir>/bots`) */
  botsRoot?: string;
  /** where chat files are kept (default `<dataDir>/files`) */
  filesDir?: string;
  /** the key secrets are sealed with (Phase 4); without it they don't sync */
  keyring?: Keyring;
  /** `HASH_MAX`, smaller in tests */
  hashMax?: number;
  /** bytes free on this copy's disk */
  free?: () => number;
}

export class SyncOps {
  readonly state = new OpState();
  readonly oplog: OpLog;
  readonly clock: Hlc;
  readonly node: string;
  readonly messages = new MessageTracker();
  readonly memory = new MapTracker('memory');
  readonly folders = new MapTracker('folder');
  /** told what another copy changed once it is in the store */
  onApplied: ((changes: SyncChange[]) => void) | null = null;
  /** told when two copies swapped their keys: each has the other's now (the shelf can be read) */
  onKeys: (() => void) | null = null;
  /** told when a secret changed on this copy (the shelf gets it) */
  onSecrets: (() => void) | null = null;
  /** told when something changed here the cloud computer has to know soon (`URGENT_ROUTINE`) */
  onUrgent: (() => void) | null = null;
  readonly keyring: Keyring | undefined;
  private secrets = new Map<string, { spec: SecretSpec; tracker: RecordTracker }>();
  private data = new Map<string, { spec: DataSpec; tracker: RecordTracker }>();
  /** operations taken from the shelf that the log doesn't have yet (`ahead.json`) */
  private ahead: Op[] = [];
  /** secrets another copy changed that this one couldn't seal and keep yet (`unwritten.json`): never taken for deleted here */
  private unwritten: Record<string, string[]> = {};
  private records = new Map<string, RecordTracker>();
  private store: Store | null = null;
  /** sha256 by path, size and time: a file not touched since is not read again */
  private hashes = new Map<string, { size: number; mtime: number; sha256: string }>();
  /** the bytes this copy waits for, by hash (kept in `pending.json`, so a restart doesn't take a missing file for a deleted one) */
  private pending = new Map<string, BlobTarget[]>();
  /** hashes waited for that the other copy says it doesn't have (`lost.json`): asked again each round, waited for by nothing */
  private lost = new Set<string>();
  /** by agent: what of its folder couldn't be read when last looked at */
  private unseen = new Map<string, number>();
  /** what is on this disk where the other copy has a file too big to come (`held.json`): never taken for newer than it */
  private held = new Map<string, string>();
  private readonly hashMax: number;
  private readonly free: () => number;
  /** this copy is being made the other one's (`replaceWith`) */
  private replacing: Replacing | null = null;
  /** files whose bytes just came */
  private arrived: string[] = [];
  /** writes make no operations now (the store is being filled from the state) */
  private quiet = false;
  private readonly dir: string;
  private readonly botsRoot: string;
  private readonly filesDir: string;

  constructor(readonly dataDir: string, private log: Logger, o: SyncOpsOptions = {}) {
    this.dir = join(dataDir, SYNC_DIR);
    mkdirSync(this.dir, { recursive: true });
    this.botsRoot = o.botsRoot ?? join(dataDir, 'bots');
    this.filesDir = o.filesDir ?? join(dataDir, 'files');
    this.hashMax = o.hashMax ?? HASH_MAX;
    this.free = o.free ?? (() => { try { const st = statfsSync(dataDir); return st.bavail * st.bsize; } catch { return Infinity; } });
    this.keyring = o.keyring;
    this.node = readNode(join(this.dir, 'node.json'), o.random);
    this.clock = new Hlc(this.node, o.now);
    this.oplog = new OpLog(join(this.dir, 'ops.jsonl'));
    this.readReplacing();
    for (const op of this.oplog.read()) { this.state.apply(op); this.clock.see(op.h); }
    if (this.oplog.size > COMPACT_MIN && this.oplog.size > 2 * this.state.size) this.compact();
    this.readPending();
    try { this.unwritten = JSON.parse(readFileSync(join(this.dir, 'unwritten.json'), 'utf8')) as Record<string, string[]>; } catch { /* none */ }
    this.readAhead(); // after compacting: the log must never say it holds what only the shelf brought
  }

  /** The log rewritten as the fewest operations that build the same state. */
  compact(): void {
    const before = this.oplog.size;
    try {
      this.oplog.rewrite(this.state.toOps());
      this.log.info(`sync: log compacted from ${before} operations to ${this.oplog.size}`);
    } catch (e) { this.log.warn('sync: could not compact the log', String(e)); }
  }

  /** What this copy's log holds, per copy: the newest stamp from each. */
  vector(): Record<string, string> { return Object.fromEntries(this.oplog.vector); }

  /** Stamps, applies and logs operations; returns them stamped. */
  emit(drafts: readonly OpDraft[]): Op[] {
    if (!drafts.length || this.quiet) return [];
    const urgent = !!this.onUrgent && this.urgent(drafts);
    const ops = drafts.map((d) => ({ h: this.clock.tick(), ...d, ...(SEALED.has(d.c) && d.f !== undefined && d.v !== undefined && !d.f.startsWith('#') ? { v: this.keyring!.seal(JSON.stringify(d.v), about(d.c, d.k, d.f)) } : {}) }) as Op);
    for (const op of ops) this.state.apply(op);
    try { this.oplog.append(ops); } catch (e) { this.log.error('sync: could not write operations', String(e)); }
    if (this.onSecrets && ops.some((o) => SEALED.has(o.c))) this.onSecrets();
    if (urgent) this.onUrgent?.();
    return ops;
  }

  /** Whether these changes, not yet in the state, are ones the cloud computer has to know soon. */
  private urgent(drafts: readonly OpDraft[]): boolean {
    // what a run writes: its time comes with it (a one-off's switching itself off too)
    const ran = new Set(drafts.filter((d) => d.c === 'routines' && d.f === 'lastRunAt').map((d) => d.k));
    return drafts.some((d) => {
      const spec = this.data.get(d.c)?.spec;
      if (spec) return !!spec.urgent?.(d.k, d.f, isMarked(d.v) && spec.both?.f === d.f ? d.v.v : d.v, this.state.live(d.c, d.k));
      if (d.c === 'routines') return d.f === undefined || (URGENT_ROUTINE.has(d.f) && !ran.has(d.k));
      if (CHANNELS.has(d.c)) return d.f === undefined || d.f === 'enabled' || d.f === 'botId' || d.f === 'token' || d.f === 'credentials';
      if (d.c !== 'threads' || d.f !== 'goal') return false;
      const was = this.state.live('threads', d.k)?.get('goal') as { status?: string; startedAt?: number } | undefined;
      const now = d.v as { status?: string; startedAt?: number } | undefined;
      return was?.status !== now?.status || was?.startedAt !== now?.startedAt;
    });
  }

  /* ------------------------------------------------------------------------------------------ secrets (Phase 4) */

  /** A sealed value as this copy uses it, or `LOCKED` when the key that sealed it isn't here. */
  private openValue(c: string, k: string, f: string, v: unknown): unknown {
    if (f.startsWith('#')) return v;
    try { return JSON.parse(this.keyring!.open(String(v), about(c, k, f))) as unknown; } catch { return LOCKED; }
  }

  /**
   * The services that keep the person's secrets, and those that keep records of their own, once they stand and before
   * another copy can connect: what they hold syncs from now, the secrets sealed. A secret this computer can no longer
   * open is brought back from the log where that has it.
   */
  attachServices(secrets: readonly SecretSpec[], data: readonly DataSpec[] = []): void {
    if (!this.store) return;
    try {
      for (const spec of data) {
        try { this.attachData(spec); } catch (e) { this.data.delete(spec.c); this.log.error(`sync: ${spec.c} could not be made ready to sync`, String(e)); }
      }
      if (this.keyring) for (const spec of secrets) this.attachSecret(spec);
    } finally { if (this.replacing) this.replaced(); }
  }

  /* --------------------------------------------------------------------------- records services keep for themselves */

  /** What the log says of a field of a service's record, as the service has it. */
  private plain(spec: DataSpec, f: string, v: unknown): unknown {
    return spec.both?.f === f && isMarked(v) ? v.v : v;
  }

  private dataRecord(spec: DataSpec, k: string): DataRecord | undefined {
    const live = this.state.live(spec.c, k);
    if (!live) return undefined;
    const out: DataRecord = {};
    for (const [f, v] of live) if (f !== IS) out[f] = this.plain(spec, f, v);
    return out;
  }

  private attachData(spec: DataSpec): void {
    const { c, source } = spec;
    const tracker = new RecordTracker(c, new Set(spec.local ?? []), (_k, f, v) => this.plain(spec, f, v));
    tracker.seed(this.state);
    this.data.set(c, { spec, tracker });
    if (this.replacing) this.replaceData(c, this.replacing); // a restart in the middle of it
    const all = source.read();
    const known = this.state.keys(c);
    // nothing here while the log has some: the service's file was lost, not every record deleted. They come back
    const back = !all.size && known.length ? known : [...(source.unreadable?.() ?? [])].filter((k) => this.state.live(c, k));
    if (back.length) { this.log.warn(`sync: ${back.length} of ${c} brought back from the log`); this.writeData(c, new Set(back)); }
    const run = (k?: string) => {
      const waiting = this.unwritten[c];
      if (waiting?.length) this.writeData(c, new Set(waiting));
      if (this.unwritten[c]) return;
      this.emit(this.marked(spec, k === undefined ? tracker.diff(new Map([...source.read()].map(([id, r]) => [id, made(spec, r)!]))) : tracker.diffOne(k, made(spec, source.get(k)))));
    };
    run();
    source.onWrite = (k) => {
      if (this.quiet) return;
      try { run(k); } catch (e) { this.log.error(`sync: a change to ${c} could not be logged`, String(e)); }
    };
  }

  /** The `both` field's new values with the mark of the other copy's value they were made from (kept while this copy goes on editing). */
  private marked(spec: DataSpec, drafts: OpDraft[]): OpDraft[] {
    const f = spec.both?.f;
    if (!f) return drafts;
    return drafts.map((d) => {
      if (d.f !== f || d.d) return d;
      const was = this.state.live(d.c, d.k)?.get(f);
      const prev = this.state.writer(d.c, d.k, f) === this.node ? (isMarked(was) ? was.prev : undefined) : was === undefined ? undefined : hashOf(this.plain(spec, f, was));
      return { ...d, v: { v: d.v, ...(prev ? { prev } : {}) } satisfies Marked };
    });
  }

  /** The state's records `ks` of one service written where it keeps them; `fields`: the entries that changed (`DataSpec.entries`). */
  private writeData(c: string, ks: ReadonlySet<string>, fields?: ReadonlyMap<string, ReadonlySet<string>>): SyncChange[] {
    const d = this.data.get(c);
    if (!d || !ks.size) return [];
    const { spec: { source, local = [], entries, single }, spec, tracker } = d;
    const changes: SyncChange[] = [];
    const next = new Map<string, DataRecord | undefined>();
    for (const k of ks) {
      const had = source.get(k);
      const rec = this.dataRecord(spec, k);
      next.set(k, rec && { ...pick(had ?? {}, local), ...rec });
      tracker.seedOne(k, this.state);
      if (!entries) { changes.push({ c, k, ...(single ? {} : { gone: !rec, isNew: !had && !!rec }) }); continue; }
      for (const f of fields?.get(k) ?? []) {
        const now = !!rec && f in rec;
        const was = !!had && f in had;
        if (now || was) changes.push({ c, k, f, gone: !now, isNew: now && !was });
      }
      if (!rec && had) changes.push({ c, k, gone: true });
    }
    const wasWrite = source.onWrite;
    source.onWrite = null;
    try {
      source.write(next);
      this.keepUnwritten(c, undefined);
    } catch (e) {
      this.log.error(`sync: ${c} from the other copy could not be kept here; trying again with the next change`, String(e));
      this.keepUnwritten(c, [...new Set([...(this.unwritten[c] ?? []), ...ks])]);
      return [];
    } finally { source.onWrite = wasWrite; }
    return changes;
  }

  /** One service's records when this copy becomes the other one's (`replaceWith`): the other's, and those of this computer's that join them. */
  private replaceData(c: string, how: Replacing): SyncChange[] {
    const { spec, tracker } = this.data.get(c)!;
    const { source } = spec;
    const bots = new Set(this.store!.bots.get().map((b) => b.id));
    const joined = new Map<string, DataRecord | undefined>();
    const gone = new Set<string>();
    for (const [k, r] of source.read()) {
      if (this.state.live(c, k)) continue;
      const stays = how.secrets === 'replace' ? undefined : spec.joins?.(k, r, { ...(how.keepBot ? { keepBot: how.keepBot } : {}), hasBot: (id) => bots.has(id) });
      if (stays) joined.set(k, stays); else gone.add(k);
    }
    const changes = this.writeData(c, new Set([...this.state.keys(c), ...gone]));
    if (joined.size) {
      const wasWrite = source.onWrite;
      source.onWrite = null;
      try { source.write(joined); } finally { source.onWrite = wasWrite; }
      for (const [k, r] of joined) {
        tracker.seedOne(k, this.state); // the log is another one now: all of it is new there
        this.emit(this.marked(spec, tracker.diffOne(k, made(spec, r))));
      }
      for (const k of joined.keys()) changes.push({ c, k, isNew: true });
    }
    return changes;
  }

  /** The services whose records sync, as attached (the first merge changes what they keep, as they would themselves). */
  specs(): { secrets: SecretSpec[]; data: DataSpec[] } {
    return { secrets: [...this.secrets.values()].map((x) => x.spec), data: [...this.data.values()].map((x) => x.spec) };
  }

  /** A record of a state (another copy's, or this one's) as a service would have it: secrets opened, marks taken off. */
  read(state: OpState, c: string, k: string): Record<string, unknown> | undefined {
    const live = state.live(c, k);
    if (!live) return undefined;
    const spec = this.data.get(c)?.spec;
    const out: Record<string, unknown> = {};
    for (const [f, v] of live) {
      if (f.startsWith('#')) continue;
      const plain = SEALED.has(c) ? this.openValue(c, k, f, v) : spec ? this.plain(spec, f, v) : v;
      if (plain !== LOCKED) out[f] = plain;
    }
    return out;
  }

  /** Everything the log has of a service's records, as the service has them. */
  kept(c: string): Map<string, DataRecord> {
    const spec = this.data.get(c)?.spec;
    return new Map(this.state.keys(c).map((k) => [k, spec ? this.dataRecord(spec, k)! : this.state.record(c, k)!]));
  }

  /** The same of every service, by collection (the first merge's backup). */
  keptAll(): Record<string, Record<string, DataRecord>> {
    return Object.fromEntries([...this.data.keys()].map((c) => [c, Object.fromEntries(this.kept(c))]));
  }

  /** Records put into a service (from a backup, or by the first merge), as if made here now; `undefined`: gone. */
  bring(c: string, records: ReadonlyMap<string, DataRecord | undefined>): void {
    const d = this.data.get(c);
    if (!d || !records.size) return;
    const { source } = d.spec;
    const wasWrite = source.onWrite;
    source.onWrite = null;
    try { source.write(records); } finally { source.onWrite = wasWrite; }
    for (const k of records.keys()) wasWrite?.(k);
  }

  /* ------------------------------------------------------------------------------------------ secrets, attached */

  private attachSecret(spec: SecretSpec): void {
    const tracker = new RecordTracker(spec.c, new Set(spec.local ?? []), (k, f, v) => this.openValue(spec.c, k, f, v));
    tracker.seed(this.state);
    this.secrets.set(spec.c, { spec, tracker });
    if (this.replacing) this.replaceSecrets(spec.c, this.replacing); // a restart in the middle of it
    const run = () => {
      const waiting = this.unwritten[spec.c];
      if (waiting?.length) this.writeSecrets(spec.c, new Set(waiting));
      if (this.unwritten[spec.c]) return [];
      const recs = spec.source.read();
      const mine = recs.filter((r) => !spec.mine?.(r));
      this.emit(tracker.diff(new Map(mine.map((r, i) => [r.id, { [IS]: 1, ...r.fields, ...Object.fromEntries((r.locked ?? []).map((f) => [f, LOCKED])), [POS]: i }]))));
      return mine;
    };
    const healed = run().filter((r) => (r.locked ?? []).some((f) => {
      const v = this.state.live(spec.c, r.id)?.get(f);
      return v !== undefined && this.openValue(spec.c, r.id, f, v) !== LOCKED;
    })).map((r) => r.id);
    if (healed.length) this.writeSecrets(spec.c, new Set(healed));
    spec.source.onWrite = () => { try { run(); } catch (e) { this.log.error(`sync: ${spec.c} could not be sealed`, String(e)); } };
  }

  /**
   * The state's secrets of one collection written where their service keeps them; `ks`: the records that changed;
   * `also`: this computer's own to keep beside them, which sync from now.
   */
  private writeSecrets(c: string, ks: ReadonlySet<string>, also: readonly SecretRecord[] = []): SyncChange[] {
    const s = this.secrets.get(c);
    if (!s) return [];
    const { spec, tracker } = s;
    const all = spec.source.read();
    const current = new Map(all.map((r) => [r.id, r]));
    const local = spec.local ?? [];
    const next: SecretRecord[] = [];
    const kept: [string, string, unknown][] = [];
    for (const k of this.state.entries(c).map(([id]) => id)) {
      const had = current.get(k);
      if (had && spec.mine?.(had)) continue; // one of this machine's own under the same name stays
      const fields: Record<string, unknown> = { ...(spec.defaults ?? {}), ...pick(had?.fields ?? {}, local) };
      const locked: string[] = [];
      for (const [f, sealed] of this.state.live(c, k) ?? []) {
        if (f.startsWith('#')) continue;
        const v = this.openValue(c, k, f, sealed);
        if (v !== LOCKED) fields[f] = v;
        else if (had && f in had.fields) { fields[f] = had.fields[f]; kept.push([k, f, had.fields[f]]); }
        else locked.push(f);
      }
      // one new here that can't be opened yet waits for its key
      if (locked.length && !had) continue;
      next.push({ id: k, fields, ...(locked.length ? { locked } : {}) });
    }
    if (spec.mine) for (const r of all) if (spec.mine(r)) next.push(r);
    next.push(...also);
    tracker.seed(this.state);
    for (const [k, f, v] of kept) tracker.note(k, f, v);
    const wasWrite = spec.source.onWrite;
    spec.source.onWrite = null;
    try {
      spec.source.write(next, ks);
      this.keepUnwritten(c, undefined);
    } catch (e) {
      this.log.error(`sync: ${c} from the other copy could not be kept here; trying again with the next change`, String(e));
      this.keepUnwritten(c, [...new Set([...(this.unwritten[c] ?? []), ...ks])]);
      return [];
    } finally { spec.source.onWrite = wasWrite; }
    if (also.length) wasWrite?.();
    const there = new Set(next.map((r) => r.id));
    return [...ks].map((k) => ({ c, k, gone: !there.has(k), isNew: !current.has(k) && there.has(k) }));
  }

  private keepUnwritten(c: string, ks: string[] | undefined): void {
    if (!ks && !this.unwritten[c]) return;
    if (ks) this.unwritten[c] = ks; else delete this.unwritten[c];
    try { writeFileAtomic(join(this.dir, 'unwritten.json'), JSON.stringify(this.unwritten)); } catch (e) { this.log.warn('sync: could not note what is still to be kept', String(e)); }
  }

  /** Another copy's keys: what they open is written into the services now. This copy's keys back. */
  swapKeys(theirs: readonly { id: string; key: string; at: number }[]): { id: string; key: string; at: number }[] {
    if (!this.keyring) return [];
    if (this.keyring.add(theirs)) {
      const changes: SyncChange[] = [];
      for (const c of this.secrets.keys()) {
        const ks = this.state.keys(c);
        if (ks.length) changes.push(...this.writeSecrets(c, new Set(ks)));
      }
      this.told(changes);
    }
    this.onKeys?.();
    return this.keyring.all();
  }

  private told(changes: SyncChange[]): void {
    if (!changes.length) return;
    try { this.onApplied?.(changes); } catch (e) { this.log.warn('sync: telling the windows failed', String(e)); }
  }

  /** The newest secrets this copy knows, sealed, for the shelf. */
  sealedOps(): Op[] {
    this.settle();
    return this.state.toOps(SEALED);
  }

  /**
   * Secrets from the shelf, newer than the log's: used at once. They aren't put in the log (it would then say it has
   * everything the other copy did before them); they are kept beside it until the log brings them.
   */
  peek(incoming: readonly Op[]): number {
    this.settle();
    const won: Op[] = [];
    for (const op of incoming) {
      if (!validOp(op) || !SEALED.has(op.c)) continue;
      this.clock.see(op.h);
      if (this.state.apply(op)) won.push(op);
    }
    if (!won.length) return 0;
    let changes: SyncChange[] = [];
    if (this.store) {
      try { changes = this.materialize(won, new Map()); } catch (e) { this.log.error('sync: could not write the shelf\'s changes', String(e)); }
    }
    this.ahead = [...this.ahead.filter((op) => !this.oplog.has(op.h)), ...won];
    try { writeFileAtomic(join(this.dir, 'ahead.json'), JSON.stringify(this.ahead)); } catch (e) { this.log.warn('sync: could not keep the shelf\'s changes', String(e)); }
    this.told(changes);
    return won.length;
  }

  private readAhead(): void {
    try {
      const raw = JSON.parse(readFileSync(join(this.dir, 'ahead.json'), 'utf8')) as unknown;
      this.ahead = (Array.isArray(raw) ? raw : []).filter((op): op is Op => validOp(op) && SEALED.has(op.c) && !this.oplog.has(op.h));
      for (const op of this.ahead) { this.state.apply(op); this.clock.see(op.h); }
    } catch { /* none */ }
  }

  /**
   * Starts making operations from the store's writes. What changed since the log last saw it (everything, the first
   * time) is logged right away: the collections, the messages of threads that are new or changed, every agent's
   * memory and folder.
   */
  attach(store: Store): void {
    this.store = store;
    for (const spec of SYNCED) this.records.set(spec.c, new RecordTracker(spec.c, new Set(spec.local ?? [])));
    this.records.set('threads', new RecordTracker('threads', THREAD_UNSYNCED, undefined, wholeThread));
    if (this.replacing && !this.replacing.stored) { // a restart in the middle of it
      this.replaceStore(this.replacing);
      this.catchUp();
      this.markStored();
    } else this.catchUp();
    if (this.replacing && !this.keyring) this.replaced();
    for (const spec of SYNCED) spec.file(store).onWrite = (v) => { if (!this.quiet) this.recordsWritten(spec, v); };
    store.threads.onIndexWrite((list) => { if (!this.quiet) this.threadsWritten(list); });
    store.threads.observer = {
      messages: (id, list) => { this.emit(this.messages.seen(id, list)); },
      removed: (id, messageId) => { this.emit(this.messages.removed(id, messageId)); },
      replaced: (id, list) => { this.emit(this.messages.replaced(id, list)); },
    };
  }

  private recordsWritten(spec: Synced, v: unknown): void {
    const ops = this.emit(this.records.get(spec.c)!.diff(spec.records(v)));
    if (spec.c === 'bots') for (const op of ops) if (op.f === undefined && op.d) this.emit([...this.memory.gone(op.k), ...this.folders.gone(op.k)]);
  }

  /** the threads that are new or changed */
  private threadsWritten(list: unknown): Set<string> {
    const changed = new Set<string>();
    for (const op of this.emit(this.records.get('threads')!.diff(byId(list)))) {
      if (op.f === undefined && op.d) this.emit(this.messages.threadGone(op.k));
      else changed.add(op.k);
    }
    return changed;
  }

  /** What the store has and the state doesn't say, logged. */
  private catchUp(): void {
    const store = this.store!;
    // seeded first: deleting an agent below ends its memory and folder too
    this.messages.seed(this.state);
    this.memory.seed(this.state);
    this.folders.seed(this.state);
    for (const spec of SYNCED) {
      this.records.get(spec.c)!.seed(this.state);
      this.recordsWritten(spec, spec.file(store).get());
    }
    this.records.get('threads')!.seed(this.state);
    const changed = this.threadsWritten(store.threads.list());
    for (const t of store.threads.list()) {
      if (this.messages.known(t.id) && !changed.has(t.id)) continue;
      this.emit(this.messages.seen(t.id, store.threads.readAllMessages(t.id)));
    }
    for (const bot of store.bots.get()) this.scanAgent(bot);
  }

  /* ------------------------------------------------------------------------------------ the first merge (Phase 5) */

  officeManager(): string | undefined { return officeManagerOf(this.state); }

  setOfficeManager(id: string): void {
    if (this.officeManager() !== id) this.emit([{ c: SHARED, k: 'shared', f: 'officeManager', v: id }]);
  }

  /**
   * This copy becomes the other one's: `ops` is all the other's log builds, and what this computer had of agents, chats,
   * routines and groups goes from the store. Nothing of it was ever sent, and nothing is said about it: no delete reaches
   * the other copy. What is this machine's own stays (its pairing, lent folders…), and so do files that belong to no chat.
   * Noted on disk first, so a restart in the middle finishes it. The caller made the backup.
   */
  replaceWith(ops: readonly Op[], how: Replacing): SyncChange[] {
    if (!this.store) return [];
    new OpLog(join(this.dir, 'joining.jsonl')).rewrite(ops);
    writeFileAtomic(join(this.dir, 'joining.json'), JSON.stringify(how));
    this.replacing = how;
    return this.finishReplacing();
  }

  /** What `replaceWith` began, done (or done again, when the disk failed on it). */
  finishReplacing(): SyncChange[] {
    const how = this.replacing;
    if (!this.store || !how) return [];
    const changes: SyncChange[] = [];
    if (!how.stored) {
      this.readReplacing();
      this.state.colls.clear();
      for (const op of this.oplog.read()) { this.state.apply(op); this.clock.see(op.h); }
      changes.push(...this.replaceStore(how));
      this.catchUp();
      this.markStored();
    }
    try {
      for (const c of this.data.keys()) changes.push(...this.replaceData(c, how));
      for (const c of this.secrets.keys()) changes.push(...this.replaceSecrets(c, how));
    } finally { this.replaced(); }
    return changes;
  }

  /** The other copy's log in place of this one's, when a replacement was begun (now, or before Labib stopped). */
  private readReplacing(): void {
    const mark = join(this.dir, 'joining.json');
    if (!existsSync(mark)) return;
    this.replacing = JSON.parse(readFileSync(mark, 'utf8')) as Replacing;
    if (this.replacing.stored) return;
    // copied, not moved: until the mark goes this can be done again from the start
    copyInto(join(this.dir, 'joining.jsonl'), this.oplog.path);
    for (const f of ['ahead.json', 'unwritten.json', 'pending.json', 'lost.json', 'held.json', 'round.json']) rmSync(join(this.dir, f), { force: true });
    this.oplog.vector.clear();
    this.pending.clear();
    this.lost.clear();
    this.held.clear();
    this.ahead = [];
    this.unwritten = {};
  }

  /** from here on a restart must not start it over: what is written next is the person's */
  private markStored(): void {
    this.store!.flush();
    this.replacing = { ...this.replacing!, stored: true };
    writeFileAtomic(join(this.dir, 'joining.json'), JSON.stringify(this.replacing));
  }

  /** the replacement is whole: the next start is an ordinary one */
  private replaced(): void {
    this.store!.flush();
    this.replacing = null;
    rmSync(join(this.dir, 'joining.json'), { force: true });
    rmSync(join(this.dir, 'joining.jsonl'), { force: true });
  }

  private replaceStore(how: Replacing): SyncChange[] {
    const store = this.store!;
    this.quiet = true;
    try {
      store.flush();
      const stays = (botId: unknown): boolean => how.keepBot !== undefined && botId === how.keepBot;
      const theirs = (c: string) => new Set(this.state.keys(c));
      const changes: SyncChange[] = [];
      const gone = (c: string, k: string) => { if (!this.state.live(c, k)) changes.push({ c, k, gone: true }); };

      const bots = theirs('bots');
      const routines = theirs('routines');
      const threads = theirs('threads');
      const dropped = store.threads.list().filter((t) => !threads.has(t.id) && !(stays(t.botId) && t.source !== 'group'));
      const droppedIds = new Set(dropped.map((t) => t.id));
      const files = theirs('files');
      let kept = how.kept;
      if (!kept) {
        const keptRoutines = store.routines.get().filter((r) => stays(r.botId) && !routines.has(r.id));
        kept = {
          bots: store.bots.get().filter((b) => stays(b.id) && !bots.has(b.id)),
          routines: keptRoutines,
          routineRuns: store.routineRuns.get().filter((r) => keptRoutines.some((k) => k.id === r.routineId)),
          files: store.files.get().filter((f) => !files.has(f.id) && !(f.threadId && droppedIds.has(f.threadId))),
        };
        this.replacing = { ...how, kept };
        writeFileAtomic(join(this.dir, 'joining.json'), JSON.stringify(this.replacing));
      }

      for (const b of store.bots.get()) if (!stays(b.id)) gone('bots', b.id);
      for (const r of store.routines.get()) if (!stays(r.botId)) gone('routines', r.id);
      for (const g of store.groups.get()) gone('groups', g.id);
      for (const t of dropped) { store.threads.delete(t.id); gone('threads', t.id); }
      // only what both copies have is left for the state to be written over: its folders and places stay as they are here
      store.bots.set(store.bots.get().filter((b) => bots.has(b.id)));
      store.routines.set(store.routines.get().filter((r) => routines.has(r.id)));
      store.routineRuns.set([]);
      const groups = theirs('groups');
      store.groups.set(store.groups.get().filter((g) => groups.has(g.id)));
      store.files.set(store.files.get().filter((f) => files.has(f.id)));

      // (the secrets are replaceSecrets's and the services' records replaceData's: written here, this computer's own would
      // be gone before those read them)
      changes.push(...this.materialize(this.state.toOps().filter((op) => !SEALED.has(op.c) && !this.data.has(op.c)), new Map()));

      store.bots.set([...store.bots.get(), ...kept.bots]);
      store.routines.set([...store.routines.get(), ...kept.routines]);
      store.routineRuns.set([...store.routineRuns.get(), ...kept.routineRuns]);
      store.files.set([...store.files.get(), ...kept.files]);
      store.flush();
      return changes;
    } finally { this.quiet = false; }
  }

  /** One service's secrets when this copy becomes the other one's: the other's, and this computer's that it lacks. */
  private replaceSecrets(c: string, how: Replacing): SyncChange[] {
    const { spec } = this.secrets.get(c)!;
    const all = spec.source.read();
    // a chat channel answers as one of the agents that go: it goes with them
    const kept = how.secrets === 'replace' || CHANNELS.has(c) ? [] : all.filter((r) => {
      if (spec.mine?.(r) || this.state.live(c, r.id)) return false;
      const mine = spec.twin?.(r);
      return !mine || !this.state.keys(c).some((k) => spec.twin!({ id: k, fields: this.read(this.state, c, k) ?? {} }) === mine);
    });
    return this.writeSecrets(c, new Set([...this.state.keys(c), ...all.filter((r) => !spec.mine?.(r)).map((r) => r.id)]), kept);
  }


  /**
   * The other way round: the other copy has only what Labib makes by itself, so this computer's is the one that stays.
   * What `theirs` holds and this copy doesn't is deleted there, and this copy's settings are the latest.
   */
  overrule(theirs: OpState): void {
    this.settle();
    for (const op of theirs.toOps()) this.clock.see(op.h);
    const out: OpDraft[] = [];
    for (const c of ['bots', 'threads', MessageTracker.C, 'memory', 'folder', 'routines', 'routineRuns', 'groups']) {
      for (const k of theirs.keys(c)) if (!this.state.live(c, k)) out.push({ c, k, d: 1 });
    }
    for (const { c, single: k } of [...SYNCED, ...[...this.data.values()].map((d) => d.spec)]) {
      if (k) for (const [f, v] of this.state.live(c, k) ?? []) out.push({ c, k, f, v });
    }
    this.emit(out);
  }

  /**
   * The first merge when both sets stay (bothSets.ts): before the cloud computer's log is taken in, this one lets go of
   * what would overrule it. Its deletes: the two never met, so nothing it deleted was the cloud's, though an id may be
   * the same on both. And what it says of anything the cloud's log says something of. The store isn't touched.
   */
  yieldTo(theirs: OpState): void {
    this.settle();
    for (const op of theirs.toOps()) this.clock.see(op.h);
    const ops: Op[] = [];
    for (const op of this.state.toOps()) {
      if (hlcNode(op.h) !== this.node) { ops.push(op); continue; }
      if (op.d) continue;
      const rec = theirs.colls.get(op.c)?.get(op.k);
      // deleted there and in use here (a sign-in: its id is the same on both): made again, after the delete
      if (rec?.del && !theirs.live(op.c, op.k)) ops.push({ ...op, h: this.clock.tick() });
      else if (!rec?.regs.has(op.f!)) ops.push(op);
    }
    // in order: a page of the log must never leave an older stamp behind a newer one
    ops.sort((a, b) => (a.h < b.h ? -1 : a.h > b.h ? 1 : 0));
    this.oplog.rewrite(ops);
    this.state.colls.clear();
    for (const op of ops) this.state.apply(op);
  }

  /** What the trackers last saw is what the state says. */
  private reseed(): void {
    for (const t of this.records.values()) t.seed(this.state);
    for (const t of [this.messages, this.memory, this.folders]) t.seed(this.state);
    for (const { tracker } of [...this.secrets.values(), ...this.data.values()]) tracker.seed(this.state);
  }

  /** After a turn, an agent's memory and folder are looked at again (it may have written to them). */
  attachBus(bus: EventBus, delayMs = 2_000): () => void {
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const off = bus.on((e) => {
      if (e.event !== 'message.completed' || !this.store) return;
      const threadId = (e.payload as { threadId?: string }).threadId;
      const botId = threadId ? this.store.threads.get(threadId)?.botId : undefined;
      if (!botId || timers.has(botId)) return;
      const t = setTimeout(() => {
        timers.delete(botId);
        const bot = this.store?.bots.get().find((b) => b.id === botId);
        if (bot) this.scanAgent(bot);
      }, delayMs);
      t.unref?.();
      timers.set(botId, t);
    });
    return () => { off(); for (const t of timers.values()) clearTimeout(t); timers.clear(); };
  }

  /** Writes still waiting in the store become operations now (before another copy's are taken in, or sent). */
  settle(): void {
    this.store?.flush();
    for (const { spec } of [...this.secrets.values(), ...this.data.values()]) spec.source.flush?.();
  }

  /** An agent's memory as the file now says it. */
  memoryChanged(botId: string, text: string): Op[] {
    return this.emit(this.memory.diff(botId, memoryLines(text)));
  }

  /** An agent's memory and the files of its folder, as they are on disk now. */
  scanAgent(bot: Pick<Bot, 'id' | 'workspace'>): void {
    let missed = 0;
    try {
      const memPath = join(bot.workspace, MEMORY_FILE);
      this.memoryChanged(bot.id, existsSync(memPath) ? readFileSync(memPath, 'utf8') : '');
      const files = this.folderFiles(bot.workspace, this.state.live('folder', bot.id), (rel) => this.state.writer('folder', bot.id, rel) === this.node, () => { missed++; });
      // a file still coming from the other copy isn't gone, nor changed here: it is as the state says until its bytes are here
      for (const targets of this.pending.values()) {
        for (const t of targets) {
          if (t.bot !== bot.id || !t.path) continue;
          const here = files.get(t.path);
          if (here && (!t.over || here.sha256 !== t.over)) continue;
          const v = this.state.live('folder', bot.id)?.get(t.path);
          if (v) files.set(t.path, v as FolderFile);
        }
      }
      // nor is one too big to come: its bytes never will, and what was here before it stays as it is
      for (const [rel, v] of this.state.live('folder', bot.id) ?? []) {
        if ((v as FolderFile).sha256 || this.state.writer('folder', bot.id, rel) === this.node) continue;
        const here = files.get(rel);
        if (!here || (!here.sha256 && here.size === (v as FolderFile).size) || this.held.get(`${bot.id}\0${rel}`) === markOf(here)) files.set(rel, v as FolderFile);
      }
      this.emit(this.folders.diff(bot.id, files));
    } catch (e) { missed++; this.log.warn(`sync: could not look at ${bot.id}'s folder`, String(e)); }
    this.unseen.set(bot.id, missed);
  }

  /** how much of the agents' folders couldn't be read when last looked at: a move waits for it (digest.ts) */
  unread(): number { return (this.store?.bots.get() ?? []).reduce((n, b) => n + (this.unseen.get(b.id) ?? 0), 0); }

  /**
   * The files of an agent's folder that sync, by path: not its memory (synced line by line), the CLAUDE.md and
   * AGENTS.md Labib writes on each machine, Labib's own design skills while unchanged, bundles, or tool scratch.
   * A file whose content is what `known` says keeps that entry (a new time alone changes nothing). `own`: this copy wrote
   * what `known` says of a file, so the other copy may still have what that one was made from.
   *
   * What can't be looked at just now (held shut by another program, a folder with other rights) is as `known` says it,
   * never gone, which would delete it from the other copy; `unread` is told of what `known` doesn't cover.
   */
  folderFiles(workspace: string, known?: ReadonlyMap<string, unknown>, own: (rel: string) => boolean = () => false, unread: (rel: string) => void = () => undefined): Map<string, FolderFile> {
    const out = new Map<string, FolderFile>();
    const shut = (rel: string, e: unknown) => {
      if (isGone(e)) return;
      for (const [k, v] of known ?? []) if (!rel || k === rel || k.startsWith(`${rel}/`)) out.set(k, v as FolderFile);
      unread(rel);
    };
    try { statSync(workspace); } catch (e) { shut('', e); return out; }
    const inSkills = builtInSkillFile(join(workspace, '.claude', 'skills'));
    const builtIn = (rel: string) => rel.startsWith('.claude/skills/') && inSkills(rel.slice('.claude/skills/'.length));
    for (const f of walk(workspace, (abs, rel, isDir) => {
      if (isDir) return !EXCLUDED_BOT_DIRS.has(basename(abs));
      if (rel === MEMORY_FILE || rel === DESIGN_RECORD || rel.endsWith(BUNDLE_SUFFIX)) return false;
      if (INSTRUCTION_FILES.has(rel) && startsWith(abs, GENERATED_MARK)) return false;
      return !builtIn(rel);
    }, shut)) {
      const mtime = Math.floor(f.st.mtimeMs);
      const before = known?.get(f.rel) as FolderFile | undefined;
      let sha256: string | undefined;
      if (f.st.size <= this.hashMax) {
        try { sha256 = this.hashFile(f.abs, f.st.size, mtime); } catch (e) {
          if (before && before.size === f.st.size && before.mtime === mtime) out.set(f.rel, before);
          else shut(f.rel, e);
          continue;
        }
      }
      if (before && sha256 && before.sha256 === sha256) { out.set(f.rel, before); continue; }
      const entry: FolderFile = { size: f.st.size, mtime };
      if (sha256) entry.sha256 = sha256;
      const prev = own(f.rel) ? before?.prev : before?.sha256;
      if (prev) entry.prev = prev;
      out.set(f.rel, entry);
    }
    return out;
  }

  private hashFile(abs: string, size: number, mtime: number): string {
    const cached = this.hashes.get(abs);
    if (cached && cached.size === size && cached.mtime === mtime) return cached.sha256;
    const sha256 = createHash('sha256').update(readFileSync(abs)).digest('hex');
    this.hashes.set(abs, { size, mtime, sha256 });
    return sha256;
  }

  /** A file's hash as it is on disk now, or undefined when it isn't there or can't be read. */
  private diskHash(abs: string): string | undefined {
    try { return this.hashThere(abs); } catch { return undefined; }
  }

  /** As `diskHash`, but throws for one that is there and can't be read now. */
  private hashThere(abs: string): string | undefined {
    try {
      const st = statSync(abs);
      if (!st.isFile() || st.size > this.hashMax) return undefined;
      return this.hashFile(abs, st.size, Math.floor(st.mtimeMs));
    } catch (e) {
      if (isGone(e)) return undefined;
      throw e;
    }
  }

  /** The mark (`markOf`) of a file on this disk that is too big to hash, else undefined. */
  private largeMark(abs: string): string | undefined {
    try {
      const st = statSync(abs);
      return st.isFile() && st.size > this.hashMax ? markOf({ size: st.size, mtime: Math.floor(st.mtimeMs) }) : undefined;
    } catch { return undefined; }
  }

  private hold(key: string, mark: string | undefined): void {
    if (this.held.get(key) === mark) return;
    if (mark === undefined) this.held.delete(key); else this.held.set(key, mark);
    try { writeFileAtomic(join(this.dir, 'held.json'), JSON.stringify(Object.fromEntries(this.held))); }
    catch (e) { this.log.warn('sync: could not note the files that stay as they are', String(e)); }
  }

  /* ----------------------------------------------------------------------------------- the other copy's changes */

  /**
   * Takes in operations from another copy: the ones this log hasn't seen are applied, written into the store, the
   * agents' memory and folders, and then logged (in that order: a crash in between leaves the store ahead of the log,
   * and the other copy sends the same operations again). Where the disk refused a write, nothing of them is logged and it
   * throws: noted as here without being here, they would be sent back as this copy's own changes, over the other copy's.
   * Returns how many were new.
   */
  receive(incoming: readonly Op[], o: { strict?: boolean } = {}): number {
    const seen = new Map(this.oplog.vector);
    const fresh: Op[] = [];
    for (const op of [...incoming].sort((a, b) => (a.h < b.h ? -1 : a.h > b.h ? 1 : 0))) {
      if (!validOp(op)) continue;
      const node = op.h.slice(op.h.lastIndexOf('-') + 1);
      const last = seen.get(node);
      if (last && last >= op.h) continue;
      seen.set(node, op.h);
      fresh.push(op);
    }
    if (!fresh.length) return 0;
    // logged but not in the store (its write failed, and Labib stopped before the next try), it would look deleted here at
    // the next start, and be deleted on the other copy: with a full disk nothing is taken
    if (this.store && this.free() < ROOM_MIN) throw Object.assign(new Error('ENOSPC: too little space on the disk to take the other copy’s changes'), { code: 'ENOSPC' });
    // this copy's own writes still waiting go first, so the latest change wins against them fairly
    this.settle();
    const before = new Map<string, Before>();
    const note = (k: string, f: string, v: unknown, prev?: string) => {
      const key = `${k}\0${f}`;
      let b = before.get(key);
      if (!b) before.set(key, b = { v, by: this.state.writer('folder', k, f), from: new Set() });
      if (prev) b.from.add(prev);
    };
    for (const op of fresh) {
      if (op.c !== 'folder') continue;
      if (op.f !== undefined) note(op.k, op.f, this.state.live('folder', op.k)?.get(op.f), (op.v as FolderFile | undefined)?.prev);
      else for (const [f, v] of this.state.live('folder', op.k) ?? []) note(op.k, f, v);
    }
    const mine = this.mayLose(fresh);
    const won: Op[] = [];
    for (const op of fresh) {
      this.clock.see(op.h);
      if (this.state.apply(op)) won.push(op);
    }
    let changes: SyncChange[] = [];
    if (this.store) {
      try { changes = this.materialize(won, before); } catch (e) {
        this.log.error('sync: could not write the other copy\'s changes', String(e));
        // the disk refused (in use, full, not allowed), or this is the first merge: nothing is said to be here that isn't,
        // and all of it comes again. Anything else would fail the same way for ever: the rest goes on
        if (o.strict || /^E[A-Z]+$/.test(String((e as { code?: unknown }).code ?? ''))) {
          this.state.colls.clear();
          for (const op of this.oplog.read()) this.state.apply(op);
          this.reseed();
          throw e;
        }
      }
    }
    this.oplog.append(fresh);
    this.told(changes);
    this.keepLost(mine);
    return fresh.length;
  }

  /** This copy's own values of the `both` fields that `fresh` may write over. */
  private mayLose(fresh: readonly Op[]): Lost[] {
    const out = new Map<string, Lost>();
    for (const op of fresh) {
      const spec = this.data.get(op.c)?.spec;
      if (!spec?.both || op.f !== spec.both.f || this.state.writer(op.c, op.k, op.f) !== this.node) continue;
      const key = `${op.c}\0${op.k}`;
      const v = this.state.live(op.c, op.k)?.get(op.f);
      if (v !== undefined && !out.has(key)) out.set(key, { spec, k: op.k, v: this.plain(spec, op.f, v), from: new Set() });
      if (isMarked(op.v) && op.v.prev) out.get(key)?.from.add(op.v.prev);
    }
    return [...out.values()];
  }

  /** What this copy wrote and the other one, which hadn't seen it, wrote over: its service keeps it beside. */
  private keepLost(mine: readonly Lost[]): void {
    for (const { spec, k, v, from } of mine) {
      const now = this.state.live(spec.c, k)?.get(spec.both!.f);
      if (now === undefined || this.state.writer(spec.c, k, spec.both!.f) === this.node) continue;
      const was = hashOf(v);
      if (hashOf(this.plain(spec, spec.both!.f, now)) === was || from.has(was)) continue;
      try { spec.both!.keep(k, v); } catch (e) { this.log.warn(`sync: what ${spec.c} ${k} was here could not be kept beside`, String(e)); }
    }
  }

  /** Writes what `ops` changed in the state into the store and the agents' folders. */
  private materialize(ops: readonly Op[], before: ReadonlyMap<string, Before>): SyncChange[] {
    const store = this.store!;
    const changes: SyncChange[] = [];
    const touched = new Map<string, Set<string>>();
    for (const op of ops) {
      let ks = touched.get(op.c);
      if (!ks) { ks = new Set(); touched.set(op.c, ks); }
      ks.add(op.k);
    }

    for (const spec of SYNCED) {
      const ks = touched.get(spec.c);
      if (!ks) continue;
      this.records.get(spec.c)?.seed(this.state);
      const file = spec.file(store);
      const local = spec.local ?? [];
      if (spec.single) {
        const next = { ...pick(file.get() as Record<string, unknown>, local), ...(this.state.record(spec.c, spec.single) ?? {}) };
        file.set(next);
        changes.push({ c: spec.c, k: spec.single });
      } else {
        const current = spec.records(file.get());
        const next = this.state.entries(spec.c).map(([k, rec]) => {
          const had = current.get(k);
          return { ...pick(had ?? this.localFor(spec.c, k, rec), local), ...rec };
        });
        file.set(next);
        const now = new Set(this.state.keys(spec.c));
        for (const k of ks) changes.push({ c: spec.c, k, gone: !now.has(k), isNew: !current.has(k) && now.has(k) });
      }
      file.flush();
    }
    for (const c of this.secrets.keys()) {
      const ks = touched.get(c);
      if (ks) changes.push(...this.writeSecrets(c, ks));
    }
    for (const [c, d] of this.data) {
      const ks = touched.get(c);
      if (!ks) continue;
      const fields = new Map<string, Set<string>>();
      if (d.spec.entries) for (const op of ops) if (op.c === c && op.f !== undefined) { const set = fields.get(op.k); if (set) set.add(op.f); else fields.set(op.k, new Set([op.f])); }
      changes.push(...this.writeData(c, ks, fields));
    }
    // a chat file that is new here waits for its bytes
    for (const k of touched.get('files') ?? []) {
      const rec = store.files.get().find((f) => f.id === k);
      if (rec?.sha256 && rec.size <= this.hashMax && !existsSync(rec.storedPath)) this.want(rec.sha256, { abs: rec.storedPath, file: rec.id });
    }

    if (touched.has(SHARED)) changes.push({ c: SHARED, k: 'shared' });

    const newThreads = new Set<string>();
    const threadKs = touched.get('threads');
    if (threadKs) {
      this.records.get('threads')?.seed(this.state);
      for (const k of threadKs) {
        const rec = this.state.record('threads', k);
        const had = store.threads.get(k);
        if (!rec) {
          if (had) { store.threads.delete(k); changes.push({ c: 'threads', k, gone: true }); }
          continue;
        }
        // a page of changes may end inside a new chat's record: it is written once the rest is here
        if (!had && !wholeThread(rec)) continue;
        const base = had ? pick(had as unknown as Record<string, unknown>, THREAD_LOCAL) : this.localFor('threads', k, rec);
        store.threads.put({ ...base, ...rec } as unknown as Thread);
        if (!had) newThreads.add(k);
        changes.push({ c: 'threads', k, isNew: !had });
      }
    }

    // messages: changed ones put in place, deleted ones taken out; a new thread gets all of its own
    const msgKs = new Set([...(touched.get(MessageTracker.C) ?? []), ...newThreads]);
    for (const k of msgKs) {
      if (!store.threads.get(k)) continue;
      const live = this.state.live(MessageTracker.C, k) ?? new Map<string, unknown>();
      const ids = newThreads.has(k)
        ? new Set(live.keys())
        : new Set(ops.filter((o) => o.c === MessageTracker.C && o.k === k).flatMap((o) => (o.f === undefined ? store.threads.getMessages(k).map((m) => m.id) : [o.f])));
      const hot = store.threads.getMessages(k);
      const archived = store.threads.archiveRefs(k).length > 0;
      for (const id of ids) {
        const m = live.get(id) as Message | undefined;
        const at = hot.findIndex((x) => x.id === id);
        if (m) {
          if (at >= 0) hot[at] = m;
          // an older message that moved to this thread's archive here is left there
          else if (archived && hot.length && m.createdAt < hot[0]!.createdAt) continue;
          else {
            let i = hot.length;
            while (i > 0 && hot[i - 1]!.createdAt > m.createdAt) i--;
            hot.splice(i, 0, m);
          }
          changes.push({ c: MessageTracker.C, k, f: id, isNew: at < 0 });
        } else if (at >= 0) {
          hot.splice(at, 1);
          changes.push({ c: MessageTracker.C, k, f: id, gone: true });
        }
      }
      this.messages.seedThread(k, this.state);
      store.threads.flushThread(k);
    }
    store.threads.flush();

    // an agent new here brings its memory and folder, whenever their operations came
    const newBots = new Set(changes.filter((x) => x.c === 'bots' && x.isNew).map((x) => x.k));

    // memory: the file as the merged lines make it
    for (const k of new Set([...(touched.get('memory') ?? []), ...newBots])) {
      const bot = store.bots.get().find((b) => b.id === k);
      const live = this.state.live('memory', k);
      this.memory.seedOne(k, this.state);
      if (!bot || !live) continue;
      const text = memoryText(live);
      const path = join(bot.workspace, MEMORY_FILE);
      if (existsSync(path) && readFileSync(path, 'utf8') === text) continue;
      mkdirSync(bot.workspace, { recursive: true });
      writeFileAtomic(path, text);
      changes.push({ c: 'memory', k });
    }

    // an agent's folder: a deleted file goes (unless it changed here since), a new or changed one waits for its bytes;
    // a file changed here and there at the same time is kept here as "(other copy)"
    const folderPaths = new Map<string, Set<string>>();
    const addPath = (k: string, rel: string) => { let set = folderPaths.get(k); if (!set) { set = new Set(); folderPaths.set(k, set); } set.add(rel); };
    for (const op of ops) {
      if (op.c !== 'folder') continue;
      if (op.f !== undefined) addPath(op.k, op.f);
      else for (const key of before.keys()) if (key.startsWith(`${op.k}\0`)) addPath(op.k, key.slice(op.k.length + 1));
    }
    for (const k of newBots) for (const rel of this.state.live('folder', k)?.keys() ?? []) addPath(k, rel);
    for (const [k, paths] of folderPaths) {
      const op = { k };
      const bot = store.bots.get().find((b) => b.id === op.k);
      if (!bot) continue;
      for (const rel of paths) {
        if (!safeRel(rel)) { this.log.warn(`sync: left out a file with an unsafe path for ${op.k}: ${JSON.stringify(rel)}`); continue; }
        const abs = join(bot.workspace, ...rel.split('/'));
        if (!inside(bot.workspace, abs)) continue;
        const v = this.state.live('folder', op.k)?.get(rel) as FolderFile | undefined;
        const wasSaid = before.get(`${op.k}\0${rel}`);
        const was = wasSaid?.v as FolderFile | undefined;
        const disk = this.diskHash(abs);
        const large = this.largeMark(abs);
        const key = `${op.k}\0${rel}`;
        const kept = !!disk && this.held.get(key) === disk;
        if (!v) {
          // gone there: removed here too, unless this copy changed it since what the other copy last knew. (A file too
          // big to hash is never removed for the other's sake.)
          if (disk && (kept || (was?.sha256 && disk === was.sha256))) { rmSync(abs, { force: true }); changes.push({ c: 'folder', k: op.k, f: rel, gone: true }); }
          this.hold(key, undefined);
          continue;
        }
        if (!v.sha256) {
          // too big to come: what is here stays, and unless it changed here since, it isn't sent over that one
          const awaited = [...this.pending.values()].flat().find((t) => t.abs === abs)?.over;
          const unchanged = !!disk && (kept || disk === was?.sha256 || disk === v.prev || disk === awaited || !!wasSaid?.from.has(disk));
          this.hold(key, large ?? (unchanged ? disk : undefined));
          continue;
        }
        this.hold(key, undefined);
        if (disk === v.sha256) continue;
        // the copy that wrote what is here changed it again: nothing of this copy's is in it
        const theirsAgain = !!disk && was?.sha256 === disk && !!wasSaid?.by && wasSaid.by === this.state.writer('folder', op.k, rel);
        let over = disk;
        if (large || (disk && !kept && disk !== v.prev && !theirsAgain && !wasSaid?.from.has(disk))) {
          const copy = otherCopyPath(abs);
          renameSync(abs, copy);
          over = undefined;
          this.log.info(`sync: ${rel} changed on both copies; this copy's is kept as ${basename(copy)}`);
        }
        this.want(v.sha256, { abs, bot: op.k, path: rel, ...(over ? { over } : {}) });
        changes.push({ c: 'folder', k: op.k, f: rel });
      }
      this.folders.seedOne(op.k, this.state);
    }
    // (not noted, these would be forgotten by a restart and deleted there: nothing is taken in then, see `receive`)
    this.savePending(true);
    return changes;
  }

  /** The fields a record new here gets on this machine: an agent's folder, a thread's, a chat file's place. */
  private localFor(c: string, k: string, rec: Record<string, unknown>): Record<string, unknown> {
    if (c === 'groups') return { working: [] }; // LABIB: who is working there is this run's; a room without the list can't be asked
    if (c === 'bots') {
      const taken = new Set((this.store?.bots.get() ?? []).map((b) => resolve(b.workspace)));
      const slug = safeName(String(rec.slug ?? k)) || safeName(k) || 'agent';
      let ws = join(this.botsRoot, slug);
      for (let i = 2; taken.has(resolve(ws)) || existsSync(ws); i++) ws = join(this.botsRoot, `${slug}-${i}`);
      mkdirSync(ws, { recursive: true });
      return { workspace: ws };
    }
    if (c === 'threads') {
      const bot = this.store?.bots.get().find((b) => b.id === rec.botId);
      return { cwd: bot?.workspace ?? '', status: 'idle' };
    }
    if (c === 'files') {
      const id = safeName(k) || 'file';
      return { storedPath: join(this.filesDir, id, safeName(String(rec.name ?? '')) || 'file') };
    }
    return {};
  }

  /* --------------------------------------------------------------------------------------------- files' bytes */

  /** The hashes of the files this copy waits for from the other one: those it may still get. */
  wanted(): string[] {
    return this.awaited().filter((sha) => !this.lost.has(sha));
  }

  /** Those, and the ones the other copy didn't have when asked: they are asked for too, in case they are back. */
  awaited(): string[] {
    this.dropStale();
    return [...this.pending.keys()];
  }

  /** The other copy says it doesn't have these bytes. (One that only can't be reached says nothing.) */
  lose(sha: string): void {
    if (!this.pending.has(sha) || this.lost.has(sha)) return;
    this.lost.add(sha);
    this.saveLost();
  }

  private saveLost(): void {
    try { writeFileAtomic(join(this.dir, 'lost.json'), JSON.stringify([...this.lost])); }
    catch (e) { this.log.warn('sync: could not note the files that are gone', String(e)); }
  }

  /** The files too big to copy, which stay on the computer they are on: how many, some of their names, and the limit. */
  tooBig(): { count: number; names: string[]; limit: number; away?: { count: number; names: string[] } } {
    const names: string[] = [];
    // those that aren't on this disk: only the other copy has them
    const away: string[] = [];
    const folders = new Map(this.store?.bots.get().map((b) => [b.id, b.workspace]));
    const kept = new Map(this.store?.files.get().map((f) => [f.id, f.storedPath]));
    for (const bot of this.state.keys('bots')) {
      for (const [rel, v] of this.state.live('folder', bot) ?? []) {
        if ((v as FolderFile).sha256 || (v as FolderFile).size <= this.hashMax) continue;
        names.push(rel);
        const dir = folders.get(bot);
        const mark = dir ? this.largeMark(join(dir, rel)) : undefined;
        if (!mark || this.held.get(`${bot}\0${rel}`) === mark) away.push(rel);
      }
    }
    for (const k of this.state.keys('files')) {
      const f = this.state.live('files', k)!;
      if (!(Number(f.get('size')) > this.hashMax)) continue;
      const name = String(f.get('name') ?? k);
      names.push(name);
      const at = kept.get(k);
      if (!at || !existsSync(at)) away.push(name);
    }
    const list = (all: string[]) => ({ count: all.length, names: all.sort().slice(0, 20) });
    return { ...list(names), limit: this.hashMax, ...(away.length ? { away: list(away) } : {}) };
  }

  /**
   * A place waiting for bytes it no longer needs (the file changed again, or went, before they came) is forgotten: the
   * other copy may not have them any more, and this one would wait for ever.
   */
  private dropStale(): void {
    if (!this.store) return;
    let dropped = false;
    for (const [sha, targets] of this.pending) {
      const still = targets.filter((t) => {
        if (t.file) return this.state.live('files', t.file)?.get('sha256') === sha && !(Number(this.state.live('files', t.file)!.get('size')) > this.hashMax);
        return !!t.bot && !!t.path && !!this.state.live('bots', t.bot) && (this.state.live('folder', t.bot)?.get(t.path) as FolderFile | undefined)?.sha256 === sha;
      });
      if (still.length === targets.length) continue;
      dropped = true;
      if (still.length) this.pending.set(sha, still); else this.pending.delete(sha);
    }
    if (!dropped) return;
    this.savePending();
    for (const sha of this.lost) if (!this.pending.has(sha)) this.lost.delete(sha);
    this.saveLost();
  }

  private want(sha: string, t: BlobTarget): void {
    const list = this.pending.get(sha) ?? [];
    this.pending.set(sha, [...list.filter((x) => x.abs !== t.abs), t]);
  }

  /**
   * A piece of a file this copy has, by hash: `len` bytes from `at`, base64, and the file's size; null if it has none.
   * One that is here and can't be read just now throws: null would have the other copy stop waiting for it.
   */
  blobRead(sha: string, at: number, len: number): { data: string; total: number } | null {
    const src = this.sourceOf(sha);
    if (!src) return null;
    const fd = openSync(src, 'r');
    try {
      const total = statSync(src).size;
      const n = Math.max(0, Math.min(len, total - at));
      const buf = Buffer.alloc(n);
      if (n) readSync(fd, buf, 0, n, at);
      return { data: buf.toString('base64'), total };
    } finally { closeSync(fd); }
  }

  private sourceOf(sha: string): string | undefined {
    if (!/^[0-9a-f]{64}$/.test(sha)) return undefined;
    let shut: unknown;
    const holds = (abs: string) => { try { return this.hashThere(abs) === sha; } catch (e) { shut = e; return false; } };
    for (const [abs, h] of this.hashes) if (h.sha256 === sha && holds(abs)) return abs;
    const blob = join(this.filesDir, '_blobs', sha);
    if (existsSync(blob)) return blob;
    for (const f of this.store?.files.get() ?? []) if (f.sha256 === sha && existsSync(f.storedPath)) return f.storedPath;
    // a folder file not looked at this run
    for (const bot of this.store?.bots.get() ?? []) {
      for (const [rel, v] of this.state.live('folder', bot.id) ?? []) {
        if ((v as FolderFile).sha256 !== sha || !safeRel(rel)) continue;
        const abs = join(bot.workspace, ...rel.split('/'));
        if (holds(abs)) return abs;
      }
    }
    if (shut) throw shut;
    return undefined;
  }

  /**
   * A piece of a file this copy waits for. When the last piece is in and the bytes hash to `sha`, the file is put
   * where it goes (each place that waits for it). Pieces come in order; one out of order starts the file again.
   */
  blobWrite(sha: string, at: number, total: number, data: string): { done: boolean; next: number } {
    const targets = this.pending.get(sha);
    if (!targets) return { done: true, next: total };
    const dir = join(this.dir, 'incoming');
    mkdirSync(dir, { recursive: true });
    const part = join(dir, `${sha}.part`);
    const have = existsSync(part) ? statSync(part).size : 0;
    if (at !== have) {
      if (at !== 0) return { done: false, next: have };
      rmSync(part, { force: true });
    }
    const bytes = Buffer.from(data, 'base64');
    const fd = openSync(part, at === 0 ? 'w' : 'a');
    try { if (bytes.length) writeSync(fd, bytes); } finally { closeSync(fd); }
    const size = at + bytes.length;
    if (size < total) return { done: false, next: size };
    const got = createHash('sha256').update(readFileSync(part)).digest('hex');
    if (got !== sha) {
      rmSync(part, { force: true });
      this.log.warn(`sync: a file came damaged (${sha.slice(0, 12)}…); it will be asked for again`);
      return { done: false, next: 0 };
    }
    // what couldn't be put in place is waited for still: taken for come, it would be missed here and, at the next look at
    // the folder, deleted there
    const left: BlobTarget[] = [];
    let full: unknown;
    for (const t of targets) {
      try { this.place(part, t, sha); } catch (e) {
        left.push(t);
        if ((e as { code?: string }).code === 'ENOSPC') full = e;
        this.log.warn(`sync: could not put ${t.path ?? t.abs} in place`, String(e));
      }
    }
    rmSync(part, { force: true });
    if (left.length) this.pending.set(sha, left); else this.pending.delete(sha);
    this.savePending();
    if (!left.length && this.lost.delete(sha)) this.saveLost();
    // a chat's or an agent's file whose bytes are here now
    this.told(this.arrived.splice(0).map((k) => ({ c: 'files', k, f: 'bytes' })));
    if (full) throw full;
    return left.length ? { done: false, next: 0 } : { done: true, next: size };
  }

  private place(part: string, t: BlobTarget, sha: string): void {
    if (t.file) {
      const blobs = join(this.filesDir, '_blobs');
      mkdirSync(blobs, { recursive: true });
      const blob = join(blobs, sha);
      if (!existsSync(blob)) copyInto(part, blob);
      mkdirSync(dirname(t.abs), { recursive: true });
      copyInto(blob, t.abs);
      this.arrived.push(t.file);
      return;
    }
    const bot = this.store?.bots.get().find((b) => b.id === t.bot);
    if (!bot || !t.path || !safeRel(t.path)) return;
    const abs = join(bot.workspace, ...t.path.split('/'));
    if (!inside(bot.workspace, abs)) return;
    mkdirSync(dirname(abs), { recursive: true });
    // the file may have changed here while its bytes came: then this copy's stays, beside as "(other copy)"
    const v = this.state.live('folder', bot.id)?.get(t.path) as FolderFile | undefined;
    if (v?.sha256 !== sha) return;
    // (one that can't be read now may be this copy's own change: not written over unseen)
    const disk = this.hashThere(abs);
    if (this.largeMark(abs) || (disk && disk !== sha && disk !== (t.over ?? v.prev))) renameSync(abs, otherCopyPath(abs));
    copyInto(part, abs);
    const st = statSync(abs);
    this.hashes.set(abs, { size: st.size, mtime: Math.floor(st.mtimeMs), sha256: sha });
  }

  private readPending(): void {
    try {
      const raw = JSON.parse(readFileSync(join(this.dir, 'pending.json'), 'utf8')) as Record<string, BlobTarget[]>;
      for (const [sha, list] of Object.entries(raw)) if (/^[0-9a-f]{64}$/.test(sha) && Array.isArray(list)) this.pending.set(sha, list);
    } catch { /* none yet */ }
    try { for (const sha of JSON.parse(readFileSync(join(this.dir, 'lost.json'), 'utf8')) as string[]) if (this.pending.has(sha)) this.lost.add(sha); } catch { /* none */ }
    try { this.held = new Map(Object.entries(JSON.parse(readFileSync(join(this.dir, 'held.json'), 'utf8')) as Record<string, string>)); } catch { /* none */ }
  }

  private savePending(strict = false): void {
    try { writeFileAtomic(join(this.dir, 'pending.json'), JSON.stringify(Object.fromEntries(this.pending))); }
    catch (e) {
      if (strict) throw e;
      this.log.warn('sync: could not save the files still to come', String(e));
    }
  }

  /* ---------------------------------------------------------------------------------------------- the state */

  /** The fields of a collection's records that are each copy's own: they don't sync, though an older log may have some. */
  ownFields(c: string): ReadonlySet<string> {
    if (c === 'threads') return THREAD_UNSYNCED;
    return new Set(SYNCED.find((s) => s.c === c)?.local ?? this.data.get(c)?.spec.local ?? this.secrets.get(c)?.spec.local ?? []);
  }

  /** Whether this copy has a record of its log for real: not one it couldn't keep, nor a secret it has no key for. */
  holds(c: string, k: string): boolean {
    if (this.unwritten[c]?.includes(k)) return false;
    if (!SEALED.has(c) || !this.keyring) return true;
    return [...(this.state.live(c, k) ?? [])].every(([f, v]) => this.openValue(c, k, f, v) !== LOCKED);
  }

  /** What the log holds, as the store's data: what replaying it rebuilds. */
  snapshot(): SyncSnapshot {
    const s = this.state;
    const one = (c: string, k: string) => s.record(c, k);
    const messages: Record<string, Message[]> = {};
    for (const k of s.keys(MessageTracker.C)) {
      messages[k] = [...s.live(MessageTracker.C, k)!.values()]
        .map((v) => v as Message)
        .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }
    const memory: Record<string, string> = {};
    for (const k of s.keys('memory')) memory[k] = memoryText(s.live('memory', k)!);
    const folder: Record<string, Record<string, FolderFile>> = {};
    for (const k of s.keys('folder')) folder[k] = Object.fromEntries(s.live('folder', k)!) as Record<string, FolderFile>;
    return {
      settings: one('settings', 'settings'),
      bots: s.records('bots'), routines: s.records('routines'), routineRuns: s.records('routineRuns'),
      groups: s.records('groups'), files: s.records('files'), libraryFolders: one('libraryFolders', 'library'),
      threads: s.records('threads'), messages, memory, folder,
    };
  }
}

export interface SyncSnapshot {
  settings?: Record<string, unknown>;
  bots: Record<string, unknown>[];
  routines: Record<string, unknown>[];
  routineRuns: Record<string, unknown>[];
  groups: Record<string, unknown>[];
  files: Record<string, unknown>[];
  libraryFolders?: Record<string, unknown>;
  threads: Record<string, unknown>[];
  messages: Record<string, Message[]>;
  memory: Record<string, string>;
  folder: Record<string, Record<string, FolderFile>>;
}

/** A service's record as it goes into the log. */
const made = (spec: DataSpec, r: DataRecord | undefined): DataRecord | undefined => r && (spec.entries || spec.single ? r : { [IS]: 1, ...r });

/** The named fields of a record (the ones that stay on this machine). */
function pick(rec: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) if (rec[f] !== undefined) out[f] = rec[f];
  return out;
}

/** An operation as another copy may send it: the right shapes, a stamp that parses. */
function validOp(op: unknown): op is Op {
  if (!op || typeof op !== 'object') return false;
  const o = op as Partial<Op>;
  return typeof o.h === 'string' && /^[0-9a-z]{9}-[0-9a-z]{4}-[0-9a-z]+$/.test(o.h)
    && typeof o.c === 'string' && typeof o.k === 'string' && (o.f === undefined || typeof o.f === 'string')
    && (o.d === undefined || o.d === 1)
    // a secret in the clear never enters the log, whoever sent it
    && (!SEALED.has(o.c) || o.v === undefined || (o.f?.startsWith('#') ? typeof o.v === 'number' : isSealed(o.v)));
}

/** A path in an agent's folder as another copy may name it: relative, `/` between parts, no `..`, no drive. */
export function safeRel(rel: string): boolean {
  if (!rel || rel.length > 1024 || rel.includes('\\') || rel.includes('\0') || rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) return false;
  return rel.split('/').every((p) => p && p !== '.' && p !== '..' && !/[<>:"|?*]/.test(p)) && rel !== MEMORY_FILE;
}

/** What says a file on this disk is the same one as before: its content, or size and time where it is too big for that. */
const markOf = (f: FolderFile): string => f.sha256 ?? `${f.size}:${f.mtime}`;

/** A name for one folder or file: no separators or dots at the ends. */
function safeName(s: string): string {
  return s.replace(/[\\/:*?"<>|\0]/g, '_').replace(/^\.+/, '').trim().slice(0, 120);
}

/**
 * Whether `abs` is inside `root` once links are followed: the nearest folder above it that exists is, so neither a
 * folder that is a link out of the root nor one made on the way to the file can lead outside it.
 */
function inside(root: string, abs: string): boolean {
  const realOr = (p: string): string => { try { return realpathSync(p); } catch { return resolve(p); } };
  let r = realOr(root);
  let near = dirname(resolve(abs));
  while (!existsSync(near) && dirname(near) !== near) near = dirname(near);
  let parent = realOr(near);
  if (process.platform === 'win32') { r = r.toLowerCase(); parent = parent.toLowerCase(); }
  return parent === r || parent.startsWith(r.endsWith(sep) ? r : r + sep);
}

/** `name (other copy).ext` beside the file, numbered when that is taken too. */
function otherCopyPath(abs: string): string {
  const ext = extname(abs);
  const stem = abs.slice(0, abs.length - ext.length);
  let p = `${stem} (other copy)${ext}`;
  for (let i = 2; existsSync(p); i++) p = `${stem} (other copy ${i})${ext}`;
  return p;
}

/** Copies through a file beside the target, so the target is never half written. */
function copyInto(from: string, to: string): void {
  const tmp = `${to}.sync-${process.pid}.tmp`;
  try {
    copyFileSync(from, tmp);
    renameSync(tmp, to);
  } catch (e) {
    // left behind in an agent's folder it would sync as a file of its own
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** nothing is there (rather than: there, and not to be read) */
function isGone(e: unknown): boolean {
  const code = (e as { code?: string }).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/** This copy's node id, made the first time and kept. */
function readNode(path: string, random?: () => number): string {
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as { node?: unknown };
    if (typeof raw.node === 'string' && /^[0-9a-z]{10}$/.test(raw.node)) return raw.node;
  } catch { /* made below */ }
  const node = newNodeId(random);
  writeFileSync(path, JSON.stringify({ node }));
  return node;
}

/** Whether a file starts with `prefix`, reading only that much of it. */
function startsWith(abs: string, prefix: string): boolean {
  let fd: number | undefined;
  try {
    if (statSync(abs).size < prefix.length) return false;
    fd = openSync(abs, 'r');
    const buf = Buffer.alloc(Buffer.byteLength(prefix));
    readSync(fd, buf, 0, buf.length, 0);
    return buf.toString('utf8') === prefix;
  } catch { return false; } finally { if (fd !== undefined) closeSync(fd); }
}
