/**
 * JSON persistence. Every collection is a small JSON file written atomically (tmp + rename),
 * debounced so bursts of updates coalesce into one write. Threads keep an index (threads.json)
 * plus one file per thread (threads/<id>.json = {thread, messages, archive}) loaded lazily.
 *
 * A thread can run for a long time (older versions kept one per bot for good). To keep each save small, a thread file only
 * holds its recent messages: once it passes `hotMax` messages or `hotMaxBytes`, the oldest settled ones move into an
 * immutable chunk (threads/<id>.archive/<n>.json, listed in `archive` with its time range), read back lazily and
 * only for the pages that need it (`page`). Files from older versions simply have no archive yet.
 */
import { closeSync, copyFileSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Bot, Channel, ChannelRequest, FileAttachment, Group, LibraryFolder, Message, Messenger, Part, Routine, Settings, Thread, Device, PushRegistration, ToolContent } from '@appubot/protocol';
import { APPUBOT_AI_PROVIDER_ID, BotSchema, GroupSchema, LibraryFolderSchema, SettingsSchema, ThreadSchema, MessageSchema, creditModelAllowed, lightByDefault, tidyVoiceSettings } from '@appubot/protocol';
import { savedFace } from '@labib/avatar/core'; // LABIB: a bot's face from before the characters
import { providerModes, toOfferedMode } from '@appubot/agent-runtime';
import { compareMessages, diffStat, historyPage, type HistoryPageOptions } from '@appubot/chat-core';
import type { ProviderSpec } from '@appubot/agent-runtime';
import type { Logger } from './util';
import { silentLogger } from './util';

let tmpCounter = 0;
/**
 * Windows: replacing a file fails for a moment while another program has it open (an antivirus scan, the indexer, an
 * editor): try again shortly before giving up.
 */
function renameRetrying(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try { renameSync(from, to); return; } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (process.platform !== 'win32' || attempt >= 8 || (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')) {
        try { rmSync(from, { force: true }); } catch { /* left behind */ }
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15 * (attempt + 1));
    }
  }
}

/**
 * Folders whose files are written only while `check()` says the folder is the right one (AppuBot Cloud's system
 * folder, `CorePaths.systemDir`: made by root at boot, so a write never makes it again, and never writes into
 * something else put in its place). A write there while `check()` is false throws (a `JsonFile` tries again later).
 */
const writeGuards: { dir: string; check: () => boolean }[] = [];
export function guardWrites(dir: string, check: () => boolean): () => void {
  const g = { dir: dir.replace(/\/+$/, ''), check };
  writeGuards.push(g);
  return () => { const i = writeGuards.indexOf(g); if (i >= 0) writeGuards.splice(i, 1); };
}
function guardOf(path: string): { dir: string; check: () => boolean } | undefined {
  return writeGuards.find((g) => path.startsWith(`${g.dir}/`));
}

/** the folder's entries are on disk (a rename lasts through a power cut); Windows has no such flush for a folder */
function syncDir(dir: string): void {
  if (process.platform === 'win32') return;
  let fd: number | undefined;
  try { fd = openSync(dir, 'r'); fsyncSync(fd); } catch { /* a file system that can't: the file itself is on disk */ } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** `path` as it is now becomes `<path>.bak` too (a second name for the same file where the disk allows, else a copy) */
function keepBackup(path: string): void {
  if (!existsSync(path)) return;
  const bak = `${path}.bak`;
  try {
    rmSync(bak, { force: true });
    linkSync(path, bak);
  } catch {
    try { copyFileSync(path, bak); } catch { /* the write matters more than its backup */ }
  }
}

/**
 * Writes `path` so that a crash or power cut at any moment leaves the old file or the new one whole, never part of one:
 * the data goes to a temporary file flushed to disk, which is renamed over `path`, and the folder is flushed so the
 * rename lasts too. `backup` keeps the version it replaces as `<path>.bak`, which `readJson` reads when `path` turns
 * out torn or corrupt. `mode` applies to the new file (0o600 keeps secrets readable by the user only).
 */
export function writeFileAtomic(path: string, data: string | Uint8Array, mode?: number, backup = false): void {
  const guard = guardOf(path);
  if (guard) {
    if (!guard.check()) throw new Error(`${guard.dir} is not available for writing`);
  } else mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.${++tmpCounter}.tmp`;
  const fd = openSync(tmp, 'w', mode ?? 0o666);
  try {
    writeFileSync(fd, data);
    fsyncSync(fd);
  } catch (e) {
    closeSync(fd);
    rmSync(tmp, { force: true });
    throw e;
  }
  closeSync(fd);
  if (backup) keepBackup(path);
  renameRetrying(tmp, path);
  syncDir(dirname(path));
}

/** what the store leaves beside a file of its own (`.bak`, `.corrupt-<time>`, a write's `.tmp`): never data in itself */
export function isStoreSidecar(name: string): boolean {
  return /\.(?:bak|tmp)$|\.corrupt-\d+$/.test(name);
}

/** writes a crash cut short leave behind (`<name>.<pid>.<n>.tmp`) are removed once they are this old */
const STALE_TMP_MS = 60_000;

/** Removes the temporary files of writes a crash cut short, in `dir` (not its subfolders). */
export function sweepStaleTmp(dir: string, now = Date.now()): void {
  let names: string[];
  try { names = readdirSync(dir); } catch { return; }
  for (const n of names) {
    if (!/\.\d+\.\d+\.tmp$/.test(n)) continue;
    const f = join(dir, n);
    try { if (now - statSync(f).mtimeMs > STALE_TMP_MS) rmSync(f, { force: true }); } catch { /* gone already */ }
  }
}

/**
 * A JSON file's value; undefined when there is none. A file that is torn or corrupt (a crash or power cut while an
 * older version wrote it, a disk error) is moved aside as `<path>.corrupt-<time>` and its `.bak`, the version before,
 * is read instead. Throws only when there is no good copy.
 */
export function readJson<T>(path: string, log: Logger = silentLogger, onBackup?: () => void): T | undefined {
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch (e) {
    let older: T;
    try { older = JSON.parse(readFileSync(`${path}.bak`, 'utf8')) as T; } catch { throw e; }
    try { renameSync(path, `${path}.corrupt-${Date.now()}`); } catch { /* left where it is */ }
    onBackup?.(); // LABIB: what is answered is older than what the file holds
    log.warn(`store: ${path} was unreadable; read its backup instead`, String(e));
    return older;
  }
}

/** a write that failed (a full disk, a folder gone) is tried again this much later, until it lands */
const WRITE_RETRY_MS = 5_000;

export class JsonFile<T> {
  /** LABIB: told the value each time it is about to be written (sync/syncOps.ts makes its operations from it) */
  onWrite: ((v: T) => void) | null = null;
  private value: T;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failing = false;
  constructor(
    public readonly path: string, defaults: () => T, private debounceMs = 150, private log: Logger = silentLogger,
    normalize?: (raw: unknown) => T, private mode?: number,
  ) {
    let v: T | undefined;
    try {
      const raw = readJson<unknown>(path, log);
      if (raw !== undefined) v = normalize ? normalize(raw) : (raw as T);
    } catch (e) {
      log.warn(`store: could not read ${path}; starting fresh`, String(e));
      try { renameSync(path, `${path}.corrupt-${Date.now()}`); } catch { /* ignore */ }
    }
    this.value = v ?? defaults();
  }
  get(): T { return this.value; }
  set(v: T): void { this.value = v; this.schedule(); }
  update(fn: (v: T) => T | void): T {
    const r = fn(this.value);
    if (r !== undefined) this.value = r as T;
    this.schedule();
    return this.value;
  }
  private schedule(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.writeNow(); }, this.debounceMs);
  }
  flush(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; this.writeNow(); }
  }
  private writeNow(): void {
    if (this.onWrite) {
      try { this.onWrite(this.value); } catch (e) { this.log.error(`store: ${this.path}: the write's observer failed`, String(e)); }
    }
    try {
      writeFileAtomic(this.path, JSON.stringify(this.value, null, 2), this.mode, true);
      if (this.failing) this.log.info(`store: ${this.path} written again`);
      this.failing = false;
    } catch (e) {
      // logged once per run of failures; the value stays in memory and is written once it can be
      if (!this.failing) this.log.error(`store: write failed ${this.path}; trying again every ${WRITE_RETRY_MS / 1000} s`, String(e));
      this.failing = true;
      if (!this.timer) {
        this.timer = setTimeout(() => { this.timer = null; this.writeNow(); }, WRITE_RETRY_MS);
        this.timer.unref?.();
      }
    }
  }
}

/** a phone's registration for notifications (`devices.setPush`): its FCM token stays here, never on the wire */
export interface StoredPush extends PushRegistration { at: number }
/**
 * `memberId`/`memberEmail`: on a team's AppuBot Cloud computer, the team member (the backend's account id and email)
 * this device was paired for, so removing them revokes every device of theirs. Never sent
 * on the wire.
 */
/** `identity`: the id the device pairs with (`DeviceIdentity.id`, the phone's own), so pairing again takes its old place */
export interface StoredDevice extends Device { tokenHash: string; push?: StoredPush; memberId?: string; memberEmail?: string; identity?: string }
/**
 * `removedMembers`: team members removed from this computer (their devices revoked; a new pairing for them clears it).
 * LABIB: `suspendedMembers`: team members an admin suspended (the members panel): their devices are revoked and no
 * pairing is made for them until the backend lifts it (`DevicesService.setMemberSuspended`).
 * LABIB: `removedPhones`: on a cloud computer, the phones the person removed, by the id each paired as: that id never
 * pairs again (a phone connects itself through the person's computer), and that computer removes them too.
 */
export interface DevicesFile { devices: StoredDevice[]; revoked: string[]; removedMembers?: string[]; suspendedMembers?: string[]; removedPhones?: string[] }
/**
 * What was last pushed to the Telegram bot's own profile (`tgId`: which Telegram bot; a new token starts over):
 * its name, its description and a key of the avatar its photo was drawn from.
 */
export interface TelegramProfileSync {
  tgId: number; name?: string; about?: string; photo?: string;
  /** LABIB: what Telegram refused, and until when it isn't asked again (it lets a bot's name change only now and then) */
  refused?: Partial<Record<'name' | 'description' | 'photo', { value: string; until: number }>>;
}
export interface StoredChannel extends Channel { token?: string; profile?: TelegramProfileSync; pending?: (ChannelRequest & { chatId?: string })[] }
/**
 * A bot's Slack, Discord, WhatsApp, or iMessage account (messengers.json, owner-only): its tokens by name, and where
 * each waiting person wrote from. `cards`: iMessage, the contact card each person last got (handle → key).
 */
export interface StoredMessenger extends Omit<Messenger, 'signedIn' | 'pending'> { tokens?: Record<string, string>; pending: (ChannelRequest & { conv?: string })[]; cards?: Record<string, string> }
/** The Composio sign-in: the OAuth client it was made with and its tokens (owner-only file; never sent anywhere). */
export interface StoredComposioAuth { clientId: string; accessToken: string; refreshToken?: string; expiresAt: number; account?: string }
/**
 * apps.json: the OAuth client AppuBot registered with Composio (per redirect URI: the gateway's port), the sign-in,
 * the apps with an ACTIVE connection as last seen (what the bots follow), the apps listed each refresh, and when the
 * whole directory was last looked through for connections made elsewhere.
 */
export interface StoredApps {
  client?: { clientId: string; redirectUri: string };
  /** the clients registered for devices signing in themselves, by their return address */
  deviceClients?: Record<string, string>;
  auth?: StoredComposioAuth;
  connected?: string[];
  watched?: string[];
  sweptAt?: number;
  /** of an app with several accounts, the one the bots' calls use when they name none: toolkit slug → account id */
  defaults?: Record<string, string>;
  /** apps Composio refused to connect here (no sign-in of its own, not offered, retired): off the Apps page from then on */
  unavailable?: Record<string, 'needs-setup' | 'not-offered' | 'retired'>;
  /** apps connected on their own servers (`directApps.ts`), by slug */
  direct?: Record<string, StoredDirectApp>;
}

/** One app on its own server: added (it needs no sign-in) or signed in with the person's own account. */
export interface StoredDirectApp {
  addedAt: number;
  /** AppuBot as that server's sign-in knows it, registered once per return address */
  client?: { clientId: string; clientSecret?: string; authMethod: string; redirectUri: string };
  /** where to sign in and renew, as the server said when the client was registered */
  at?: { resource: string; authorizeUrl: string; tokenUrl: string; registerUrl?: string; scopes: string[] };
  tokens?: { accessToken: string; refreshToken?: string; expiresAt?: number };
  account?: string;
  /** LABIB: whether that account has a password, when the app says (Jadawel) */
  hasPassword?: boolean;
  /** it needs no sign-in: added once its server answered */
  open?: boolean;
  /** the app no longer takes the sign-in: connect it again */
  expired?: boolean;
  /** LABIB: `tokens` and the client's secret, sealed (`services/directSeal.ts`); in the file they are only here where there is a key */
  sealed?: string;
}
export interface FileRecord extends FileAttachment {
  storedPath: string; threadId?: string; createdAt: number; sha256?: string;
  /** LABIB: a voice message's recording or a spoken reply: kept for replay in its chat, never listed in Files (feedback 2026-12-20 #3) */
  voice?: boolean;
  /**
   * LABIB: a page's place (`show_page`; feedback 2026-12-28 #5): `in` Pages (the person asked for it, or added or shared
   * it), `no` (a visual answer: in its chat and in Files only), or `out` (the person took it out: building it again
   * doesn't bring it back). None on a page from before the mark, which counts as `no` (files.ts `keepOldPages`).
   */
  pages?: 'in' | 'no' | 'out';
}

/**
 * LABIB: a voice conversation's audio (feedback 2026-12-20 #3): marked when it was made, or, for one kept before the
 * mark existed, an audio or video file under the names Labib gives them: `voice-<time>` (the window's recordings),
 * `reply-<time>` (a spoken reply) and Telegram's `voice-<id>.ogg`.
 */
/** LABIB: the one folder under `filesDir` every voice recording and spoken reply is kept in (files.ts `voicePath`) */
export const VOICE_DIR = '_voice';
/** LABIB: how long a voice is kept before `sweepVoice` deletes it (the owner's decision of 2026-12-21) */
export const VOICE_KEEP_MS = 24 * 60 * 60 * 1000;

export function isVoiceFile(f: Pick<FileRecord, 'name' | 'mimeType' | 'voice'>): boolean {
  if (f.voice) return true;
  return (f.mimeType.startsWith('audio/') || f.mimeType.startsWith('video/')) && /^(voice|reply)-[^/\\]+\.(ogg|oga|opus|webm|wav|m4a|mp3|mp4|aac)$/i.test(f.name);
}

/** An archived chunk of a thread's older messages: `<n>.json` in its archive folder, with their time range. */
export interface ArchiveRef { n: number; count: number; first: number; last: number }
interface ThreadFile { thread: Thread; messages: Message[]; archive?: ArchiveRef[] }

export const ARCHIVE_TOOL_MAX = 8192;
export const ARCHIVE_COMPACT_SUFFIX = '… [compacted in archive]';

function compactToolContent(c: ToolContent): ToolContent {
  switch (c.type) {
    case 'text':
      return c.text.length > ARCHIVE_TOOL_MAX ? { ...c, text: c.text.slice(0, ARCHIVE_TOOL_MAX) + ARCHIVE_COMPACT_SUFFIX } : c;
    case 'terminal':
      return (c.output?.length ?? 0) > ARCHIVE_TOOL_MAX ? { ...c, output: c.output!.slice(0, ARCHIVE_TOOL_MAX) + ARCHIVE_COMPACT_SUFFIX } : c;
    case 'diff': {
      if ((c.oldText?.length ?? 0) + c.newText.length <= ARCHIVE_TOOL_MAX) return c;
      const { added, removed } = diffStat(c);
      return { type: 'text', text: `${c.path}: +${added} -${removed} lines ${ARCHIVE_COMPACT_SUFFIX}` };
    }
    default:
      return c;
  }
}

function compactPart(part: Part): Part {
  if (part.type !== 'tool_call') return part;
  let changed = false;
  let rawOutput = part.rawOutput;
  if (typeof rawOutput === 'string') {
    if (rawOutput.length > ARCHIVE_TOOL_MAX) {
      rawOutput = rawOutput.slice(0, ARCHIVE_TOOL_MAX) + ARCHIVE_COMPACT_SUFFIX;
      changed = true;
    }
  } else if (rawOutput !== undefined) {
    try {
      const s = JSON.stringify(rawOutput);
      if (s && s.length > ARCHIVE_TOOL_MAX) {
        rawOutput = s.slice(0, ARCHIVE_TOOL_MAX) + ARCHIVE_COMPACT_SUFFIX;
        changed = true;
      }
    } catch { /* keep as is */ }
  }
  const nextContent = part.content.map((c) => {
    const out = compactToolContent(c);
    if (out !== c) changed = true;
    return out;
  });
  return changed ? { ...part, content: nextContent, ...(rawOutput !== undefined ? { rawOutput } : {}) } : part;
}

/**
 * Compact oversized `tool_call` payloads when messages move into an immutable `.json.gz` archive chunk.
 * Never alters hot messages or any non-`tool_call` parts (text, thought, file, image, page, component, app, question).
 */
export function compactArchivedMessages(messages: readonly Message[]): Message[] {
  return messages.map((m) => {
    let changed = false;
    const parts = m.parts.map((p) => {
      const out = compactPart(p);
      if (out !== p) changed = true;
      return out;
    });
    return changed ? { ...m, parts } : m;
  });
}

export interface ThreadStoreOptions {
  debounceMs?: number;
  /** messages a thread file keeps before the oldest go to the archive */
  hotMax?: number;
  /** ... how many stay when they do */
  hotKeep?: number;
  /** a thread file bigger than this (JSON characters) archives its older half */
  hotMaxBytes?: number;
  /** archived chunks kept in memory */
  chunkCache?: number;
  /** compact oversized `tool_call` payloads when writing archive chunks (default true) */
  compactArchive?: boolean;
}

/**
 * A thread's modes cut to the ones Labib offers for its agent (lists saved before a change keep the old ones), and
 * its mode moved onto one of them (agent-runtime `toOfferedMode`: Ask first and Accept edits stay as they are).
 */
function withOfferedModes(t: Thread): Thread {
  const modes = providerModes(t.providerId, t.modes);
  const modeId = toOfferedMode(t.providerId, t.modeId);
  const out = modeId === t.modeId && modes.length === t.modes.length && modes.every((m, i) => m === t.modes[i]) ? t : { ...t, modes, modeId };
  return creditTidyThread(out);
}

/**
 * AppuBot AI (the launch bonus) runs Sonnet and Haiku at the standard speed only: a thread or bot saved before that
 * keeps none of the other models in its lists or pick, and no fast mode (the session would refuse them anyway).
 */
function creditTidyThread(t: Thread): Thread {
  if (t.providerId !== APPUBOT_AI_PROVIDER_ID) return t;
  const models = t.models.filter((m) => creditModelAllowed(m.id));
  const keepModel = !t.modelId || creditModelAllowed(t.modelId);
  if (models.length === t.models.length && keepModel && !t.fast && !t.fastAvailable) return t;
  const next: Thread = { ...t, models, fast: false, fastAvailable: false };
  if (!keepModel) delete next.modelId;
  return next;
}
function creditTidyBot(b: Bot): Bot {
  if (b.providerId !== APPUBOT_AI_PROVIDER_ID || (!b.fast && (!b.modelId || creditModelAllowed(b.modelId)))) return b;
  const next: Bot = { ...b, fast: false };
  if (next.modelId && !creditModelAllowed(next.modelId)) delete next.modelId;
  return next;
}

/** LABIB: what a thread's writes tell sync/syncOps.ts: its messages as written, one removed, all of them replaced */
export interface ThreadObserver {
  messages(threadId: string, messages: readonly Message[]): void;
  removed(threadId: string, messageId: string): void;
  replaced(threadId: string, messages: readonly Message[]): void;
}

/** LABIB: a thread's messages in the pieces they are kept in, for the search index (services/messageSearch.ts) */
export interface ThreadPieces {
  /** the archived pieces, oldest first; a `key` changes when its piece does; `read` is null for one that cannot be read */
  archive: { key: string; read: () => Message[] | null }[];
  /** the recent messages */
  hot: Message[];
  /** whether messages moved between pieces (or were set whole) since */
  stale: () => boolean;
}

/** LABIB: what the search index is told of a thread's files: written, or about to change in the archive */
export interface ThreadFileWatcher {
  written(threadId: string): void;
  archiveChanging(threadId: string): void;
}

export class ThreadStore {
  /** LABIB: the search index, which follows the files (services/messageSearch.ts) */
  watcher: ThreadFileWatcher | null = null;
  /** LABIB: sync's observer (sync/syncOps.ts), none while sync is off */
  observer: ThreadObserver | null = null;
  private index: JsonFile<Thread[]>;
  private byId = new Map<string, Thread>();
  /** each thread's recent messages (the rest are archived) */
  private messages = new Map<string, Message[]>();
  private refs = new Map<string, ArchiveRef[]>();
  /** loaded archive chunks by `<threadId>#<n>`, least recently used first */
  private chunks = new Map<string, Message[]>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** LABIB: threads whose last write failed (a full disk, a file held open): written again until it goes through */
  private failing = new Set<string>();
  /** LABIB: threads of which something on disk could not be read in this run: what is in memory is not all there is */
  private partial = new Set<string>();
  private dir: string;
  private debounceMs: number;
  private o: Required<Omit<ThreadStoreOptions, 'debounceMs'>>;

  constructor(dataDir: string, private log: Logger = silentLogger, opts: ThreadStoreOptions = {}) {
    this.debounceMs = opts.debounceMs ?? 500;
    this.o = {
      hotMax: opts.hotMax ?? 600,
      hotKeep: opts.hotKeep ?? 200,
      hotMaxBytes: opts.hotMaxBytes ?? 8_000_000,
      chunkCache: opts.chunkCache ?? 24,
      compactArchive: opts.compactArchive ?? true,
    };
    this.dir = join(dataDir, 'threads');
    mkdirSync(this.dir, { recursive: true });
    const indexPath = join(dataDir, 'threads.json');
    const hadIndex = existsSync(indexPath);
    this.index = new JsonFile<Thread[]>(indexPath, () => [], 150, log);
    for (const t of this.index.get()) {
      const p = ThreadSchema.safeParse(t);
      if (p.success) this.byId.set(p.data.id, withOfferedModes(p.data));
    }
    if (!hadIndex) this.rebuildIndex();
  }

  private rebuildIndex(): void {
    for (const f of readdirSync(this.dir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const tf = readJson<ThreadFile>(join(this.dir, f));
        const p = ThreadSchema.safeParse(tf?.thread);
        if (p.success) this.byId.set(p.data.id, withOfferedModes(p.data));
      } catch { /* ignore */ }
    }
    this.persistIndex();
  }

  private persistIndex(): void { this.index.set([...this.byId.values()]); }

  /** LABIB: told the thread list each time it is about to be written (sync/syncOps.ts) */
  onIndexWrite(fn: ((threads: Thread[]) => void) | null): void { this.index.onWrite = fn; }

  private observe(fn: (o: ThreadObserver) => void): void {
    if (!this.observer) return;
    try { fn(this.observer); } catch (e) { this.log.error('store: the threads\' observer failed', String(e)); }
  }

  list(): Thread[] { return [...this.byId.values()]; }
  get(id: string): Thread | undefined { return this.byId.get(id); }

  put(thread: Thread): void {
    thread = withOfferedModes(thread);
    const known = this.byId.has(thread.id);
    this.byId.set(thread.id, thread);
    if (!this.messages.has(thread.id)) this.messages.set(thread.id, this.loadMessages(thread.id));
    if (!known) this.partial.delete(thread.id); // LABIB: a new one has no file yet
    this.persistIndex();
    this.scheduleSave(thread.id);
  }

  getMessages(id: string): Message[] {
    let m = this.messages.get(id);
    if (!m) { m = this.loadMessages(id); this.messages.set(id, m); }
    return m;
  }

  private loadMessages(id: string): Message[] {
    try {
      const tf = readJson<ThreadFile>(join(this.dir, `${id}.json`), silentLogger, () => this.partial.add(id));
      if (!tf) { this.partial.add(id); return []; }
      const refs = Array.isArray(tf.archive) ? tf.archive.filter((r) => Number.isInteger(r?.n) && Number.isFinite(r.first) && Number.isFinite(r.last)) : [];
      if (refs.length) this.refs.set(id, refs);
      const messages = this.parse(id, tf.messages);
      // LABIB: a reply still being written when Labib quit (or crashed) was cut off then: no turn of this run has
      // touched the thread before it loads. Closed here, its question (kept in memory only, AgentBridgeService) no
      // longer looks open, so the chat box sends again instead of answering a question that is gone (Jadawel 1171 #85)
      if (endCutOff(messages)) this.scheduleSave(id);
      return messages;
    } catch (e) {
      this.partial.add(id);
      this.log.warn(`store: could not read thread ${id}`, String(e));
      return [];
    }
  }

  private archiveDir(id: string): string { return join(this.dir, `${id}.archive`); }

  /** The archived chunks of a thread, oldest first. */
  archiveRefs(id: string): ArchiveRef[] {
    this.getMessages(id);
    return this.refs.get(id) ?? [];
  }

  private loadChunk(id: string, n: number): Message[] {
    const key = `${id}#${n}`;
    let list = this.chunks.get(key);
    if (list) {
      this.chunks.delete(key);
    } else {
      try {
        const gz = join(this.archiveDir(id), `${n}.json.gz`);
        const raw = existsSync(gz)
          ? (JSON.parse(gunzipSync(readFileSync(gz)).toString('utf8')) as { messages: unknown })
          : readJson<{ messages: unknown }>(join(this.archiveDir(id), `${n}.json`));
        list = this.parse(id, raw?.messages);
      }
      catch (e) { this.partial.add(id); this.log.warn(`store: could not read archive ${n} of thread ${id}`, String(e)); list = []; }
    }
    this.chunks.set(key, list);
    while (this.chunks.size > this.o.chunkCache) this.chunks.delete(this.chunks.keys().next().value!);
    return list;
  }

  /**
   * A page of the conversation made of `threadIds` (`historyPage` semantics), reading archived chunks only when the
   * page reaches back into their time range.
   */
  page(threadIds: readonly string[], o: HistoryPageOptions): { messages: Message[]; hasMore: boolean } {
    interface Seg { first: number; last: number; load: () => Message[] }
    const segs: Seg[] = [];
    for (const id of threadIds) {
      const hot = this.getMessages(id);
      if (hot.length) {
        let first = Infinity, last = -Infinity;
        for (const m of hot) { first = Math.min(first, m.createdAt); last = Math.max(last, m.createdAt); }
        segs.push({ first, last, load: () => hot });
      }
      for (const r of this.refs.get(id) ?? []) segs.push({ first: r.first, last: r.last, load: () => this.loadChunk(id, r.n) });
    }
    const bound = o.before?.createdAt ?? Infinity;
    // newest first; a segment that starts after the cursor holds nothing before it
    const todo = segs.filter((g) => g.first <= bound).sort((a, b) => b.last - a.last);
    const got: Message[] = [];
    let i = 0;
    for (; i < todo.length; i++) {
      const next = todo[i]!;
      if (o.since === undefined || next.last < o.since) {
        const cands = got.filter((m) => !o.before || compareMessages(m, o.before) < 0).sort(compareMessages);
        // enough newer messages already: this segment and the rest only hold older ones
        if (cands.length >= o.limit && next.last < cands[cands.length - o.limit]!.createdAt) break;
      }
      got.push(...next.load());
    }
    const page = historyPage(got, o);
    return { messages: page.messages, hasMore: page.hasMore || i < todo.length };
  }

  /** Mark a thread's messages dirty (debounced ≤1 write / debounceMs). */
  scheduleSave(id: string): void {
    if (this.timers.has(id)) return;
    this.timers.set(id, setTimeout(() => { this.timers.delete(id); this.writeThread(id); }, this.debounceMs));
  }

  flushThread(id: string): void {
    const t = this.timers.get(id);
    if (t) clearTimeout(t);
    this.timers.delete(id);
    this.writeThread(id);
  }

  private writeThread(id: string): void {
    const thread = this.byId.get(id);
    if (!thread) return;
    try {
      const messages = this.getMessages(id);
      // before the oldest move to the archive: sync sees every message as written
      this.observe((o) => o.messages(id, messages));
      let json = JSON.stringify({ thread, messages, archive: this.refs.get(id) ?? [] });
      if ((messages.length > this.o.hotMax || json.length > this.o.hotMaxBytes) && this.archiveOldest(id, messages, json.length > this.o.hotMaxBytes)) {
        json = JSON.stringify({ thread, messages, archive: this.refs.get(id) ?? [] });
      }
      writeFileAtomic(join(this.dir, `${id}.json`), json, undefined, true);
      this.watcher?.written(id);
      if (this.failing.delete(id)) this.log.info(`store: thread ${id} written again`);
    } catch (e) {
      // LABIB: as `JsonFile` does: said once, kept in memory, and written once it can be
      if (!this.failing.has(id)) this.log.error(`store: write thread ${id} failed; trying again every ${WRITE_RETRY_MS / 1000} s`, String(e));
      this.failing.add(id);
      if (!this.timers.has(id)) {
        const timer = setTimeout(() => { this.timers.delete(id); this.writeThread(id); }, WRITE_RETRY_MS);
        timer.unref?.();
        this.timers.set(id, timer);
      }
    }
  }

  /**
   * Move the oldest settled messages of a long thread into a new archive chunk (written before the thread file that
   * lists it, so a crash in between leaves at most an unlisted chunk, overwritten next time). Mutates `messages`.
   */
  private archiveOldest(id: string, messages: Message[], tooBig: boolean): boolean {
    const keep = tooBig ? Math.max(20, Math.floor(messages.length / 2)) : this.o.hotKeep;
    let k = 0;
    while (k < messages.length - keep && messages[k]!.status !== 'streaming') k++;
    if (!k) return false;
    const moved = messages.slice(0, k);
    const archived = this.o.compactArchive ? compactArchivedMessages(moved) : moved;
    const refs = this.refs.get(id) ?? [];
    const n = (refs[refs.length - 1]?.n ?? 0) + 1;
    let first = Infinity, last = -Infinity;
    for (const m of archived) { first = Math.min(first, m.createdAt); last = Math.max(last, m.createdAt); }
    writeFileAtomic(join(this.archiveDir(id), `${n}.json.gz`), gzipSync(Buffer.from(JSON.stringify({ threadId: id, messages: archived }), 'utf8')));
    this.refs.set(id, [...refs, { n, count: archived.length, first, last }]);
    messages.splice(0, k);
    this.chunks.set(`${id}#${n}`, archived);
    while (this.chunks.size > this.o.chunkCache) this.chunks.delete(this.chunks.keys().next().value!);
    this.log.info(`store: archived ${archived.length} older messages of thread ${id} (chunk ${n})`);
    return true;
  }

  delete(id: string): void {
    const t = this.timers.get(id);
    if (t) clearTimeout(t);
    this.timers.delete(id);
    this.byId.delete(id);
    this.messages.delete(id);
    this.refs.delete(id);
    for (const key of [...this.chunks.keys()]) if (key.startsWith(`${id}#`)) this.chunks.delete(key);
    this.persistIndex();
    rmSync(join(this.dir, `${id}.json`), { force: true });
    rmSync(join(this.dir, `${id}.json.bak`), { force: true });
    rmSync(this.archiveDir(id), { recursive: true, force: true });
  }

  /** How much room a thread's messages take on disk (its file and archive), for Settings › Transfer's sizes. */
  diskBytes(id: string): number {
    let total = 0;
    try { total += statSync(join(this.dir, `${id}.json`)).size; } catch { /* not written yet */ }
    try { for (const f of readdirSync(this.archiveDir(id))) { try { total += statSync(join(this.archiveDir(id), f)).size; } catch { /* gone */ } } } catch { /* no archive */ }
    return total;
  }

  /** Every message of a thread, archived ones first (a bot's bundle carries whole chats). */
  allMessages(id: string): Message[] {
    const refs = this.archiveRefs(id);
    return [...refs.flatMap((r) => this.loadChunk(id, r.n)), ...this.getMessages(id)];
  }

  /**
   * Every message of a thread, archived ones first, without caching chunks or cold threads into the hot LRU
   * (used when scanning all chats).
   */
  readAllMessages(id: string): Message[] {
    let hot = this.messages.get(id);
    let refs = this.refs.get(id);
    if (!hot) {
      const file = join(this.dir, `${id}.json`);
      const parsed = existsSync(file) ? readJson<ThreadFile>(file) : null;
      hot = parseMessages(parsed?.messages);
      refs = Array.isArray(parsed?.archive) ? parsed!.archive : [];
    }
    const readChunkDirect = (n: number): Message[] => this.chunks.get(`${id}#${n}`) ?? this.readChunk(id, n) ?? [];
    return [...(refs ?? []).flatMap((r) => readChunkDirect(r.n)), ...hot];
  }

  /**
   * LABIB: which write of a thread's file is on disk (its size and time), so the search index knows the very file it
   * holds; null while newer messages wait to be written, or without a file to look at.
   */
  fileMark(id: string): string | null {
    if (this.timers.has(id)) return null;
    try {
      const s = statSync(join(this.dir, `${id}.json`), { bigint: true });
      return `${s.size}:${s.mtimeNs}`;
    } catch { return null; }
  }

  /** LABIB: a thread's messages piece by piece, read as `readAllMessages` does (nothing is kept in memory for it). */
  pieces(id: string): ThreadPieces {
    const loaded = this.messages.get(id);
    let hot = loaded;
    let refs = this.refs.get(id);
    if (!hot) {
      const tf = readJson<ThreadFile>(join(this.dir, `${id}.json`), this.log, () => this.partial.add(id));
      hot = tf ? this.parse(id, tf.messages) : []; // no file: an empty chat, which `fileMark` has no mark for
      endCutOff(hot); // no turn of this run has touched it: as `loadMessages`, which also saves it
      refs = Array.isArray(tf?.archive) ? tf!.archive : [];
    }
    const archive = (refs ?? []).map((r) => {
      let file = '';
      for (const ext of ['json.gz', 'json']) {
        try { const s = statSync(join(this.archiveDir(id), `${r.n}.${ext}`), { bigint: true }); file = `${s.size}:${s.mtimeNs}`; break; } catch { /* the other one */ }
      }
      return { key: `${r.n}:${r.count}:${file}`, read: () => this.chunks.get(`${id}#${r.n}`) ?? this.readChunk(id, r.n) };
    });
    return { archive, hot, stale: () => this.messages.get(id) !== loaded || (!!loaded && this.refs.get(id) !== refs) };
  }

  /** LABIB: whether all of a thread that was read in this run could be (a message this version does not know is left out) */
  readWhole(id: string): boolean { return !this.partial.has(id); }

  private parse(id: string, raw: unknown): Message[] {
    const messages = parseMessages(raw);
    if (!Array.isArray(raw) || messages.length !== raw.length) this.partial.add(id);
    return messages;
  }

  /** LABIB: an archived chunk from disk; null when it cannot be read */
  private readChunk(id: string, n: number): Message[] | null {
    try {
      const gz = join(this.archiveDir(id), `${n}.json.gz`);
      const raw = existsSync(gz)
        ? (JSON.parse(gunzipSync(readFileSync(gz)).toString('utf8')) as { messages: unknown })
        : readJson<{ messages: unknown }>(join(this.archiveDir(id), `${n}.json`));
      return raw ? this.parse(id, raw.messages) : null;
    } catch { return null; }
  }

  /** A thread's messages set whole (a bot imported with its chats): all hot, archived as it grows. */
  setMessages(id: string, messages: Message[]): void {
    this.observe((o) => o.replaced(id, messages));
    this.messages.set(id, messages);
    this.refs.delete(id);
    this.scheduleSave(id);
  }

  /** Remove one message from the hot list or archive chunk (`threads.deleteMessage`). */
  removeMessage(id: string, messageId: string): Message | undefined {
    const hot = this.getMessages(id);
    const at = hot.findIndex((m) => m.id === messageId);
    if (at >= 0) {
      const [gone] = hot.splice(at, 1);
      this.observe((o) => o.removed(id, messageId));
      this.scheduleSave(id);
      return gone;
    }
    const refs = this.refs.get(id) ?? [];
    for (const r of refs) {
      const chunk = this.loadChunk(id, r.n);
      const i = chunk.findIndex((m) => m.id === messageId);
      if (i < 0) continue;
      this.watcher?.archiveChanging(id);
      const [gone] = chunk.splice(i, 1);
      if (chunk.length) {
        // LABIB: written back as the kind of file it is: a `.json` beside the `.json.gz` was never read, and the message came back
        const gz = join(this.archiveDir(id), `${r.n}.json.gz`);
        const json = JSON.stringify({ threadId: id, messages: chunk });
        if (existsSync(gz)) writeFileAtomic(gz, gzipSync(Buffer.from(json, 'utf8')));
        else writeFileAtomic(join(this.archiveDir(id), `${r.n}.json`), json);
        let first = Infinity; let last = -Infinity;
        for (const m of chunk) { first = Math.min(first, m.createdAt); last = Math.max(last, m.createdAt); }
        this.refs.set(id, refs.map((x) => (x.n === r.n ? { ...x, count: chunk.length, first, last } : x)));
      } else {
        this.refs.set(id, refs.filter((x) => x.n !== r.n));
        this.chunks.delete(`${id}#${r.n}`);
        rmSync(join(this.archiveDir(id), `${r.n}.json`), { force: true });
        rmSync(join(this.archiveDir(id), `${r.n}.json.gz`), { force: true });
      }
      this.observe((o) => o.removed(id, messageId));
      this.scheduleSave(id);
      return gone;
    }
    return undefined;
  }

  /** Drop cached messages for threads not touched recently (keeps memory bounded). */
  evict(keep: Set<string>): void {
    for (const id of [...this.messages.keys()]) if (!keep.has(id) && !this.timers.has(id)) this.messages.delete(id);
  }

  flush(): void {
    for (const id of [...this.timers.keys()]) this.flushThread(id);
    this.index.flush();
  }
}

/**
 * LABIB: replies left `streaming` by a run that is over end as an update restart ends them (chat.ts
 * `resumeAfterUpdate`): cancelled, `restarted`. Answers whether any did. Mutates `messages`.
 */
export function endCutOff(messages: Message[]): boolean {
  let any = false;
  for (const m of messages) {
    if (m.status !== 'streaming') continue;
    m.status = 'cancelled';
    m.stopReason = 'restarted';
    any = true;
  }
  return any;
}

function parseMessages(raw: unknown): Message[] {
  return (Array.isArray(raw) ? raw : []).flatMap((m) => {
    const p = MessageSchema.safeParse(m);
    return p.success ? [p.data] : [];
  });
}

/** A routine's run as kept: its reply's id tells how it went; `skipped` while the computer was paused. */
export interface StoredRoutineRun { routineId: string; botId: string; at: number; threadId?: string; messageId?: string; skipped?: boolean; manual?: boolean }

/** The Library's folders in order, which folder each file is in (by its item's key), and how many changes there were. */
export interface LibraryFoldersFile { rev: number; folders: LibraryFolder[]; placed: Record<string, string> }

export class Store {
  settings: JsonFile<Settings>;
  bots: JsonFile<Bot[]>;
  devices: JsonFile<DevicesFile>;
  routines: JsonFile<Routine[]>;
  routineRuns: JsonFile<StoredRoutineRun[]>;
  groups: JsonFile<Group[]>;
  providers: JsonFile<ProviderSpec[]>;
  channels: JsonFile<StoredChannel[]>;
  messengers: JsonFile<StoredMessenger[]>;
  apps: JsonFile<StoredApps>;
  files: JsonFile<FileRecord[]>;
  libraryFolders: JsonFile<LibraryFoldersFile>;
  threads: ThreadStore;

  /** `systemDir`: where the computer's own state goes (AppuBot Cloud: `CorePaths.systemDir`); default `dataDir` */
  constructor(public readonly dataDir: string, log: Logger = silentLogger, systemDir = dataDir) {
    mkdirSync(dataDir, { recursive: true });
    sweepStaleTmp(dataDir);
    if (systemDir !== dataDir) sweepStaleTmp(systemDir);
    const f = (n: string) => join(dataDir, n);
    this.settings = new JsonFile<Settings>(f('settings.json'), () => SettingsSchema.parse({}), 150, log, (saved) => {
      const raw = lightByDefault(saved); // LABIB: light unless the system's was picked since
      // a speech model or voice this version doesn't know (saved by a newer one) is the default, not a reset of everything
      const r = raw as { voice?: unknown } | null;
      const p = SettingsSchema.safeParse(r && typeof r === 'object' && r.voice ? { ...r, voice: tidyVoiceSettings(r.voice) } : raw);
      // the chat shows answers only for now (the switch is hidden in both apps): a saved "everything" goes back
      // one of the four permission choices: a mode no longer offered (a plan) or none becomes Auto
      return p.success
        ? {
          ...p.data, chatView: 'answers', defaultModeId: toOfferedMode(p.data.defaultProviderId, p.data.defaultModeId) || 'auto',
          // AppuBot AI (the launch bonus) as the default agent: Sonnet or Haiku only
          ...(p.data.defaultProviderId === APPUBOT_AI_PROVIDER_ID && p.data.defaultModelId && !creditModelAllowed(p.data.defaultModelId) ? { defaultModelId: '' } : {}),
        }
        : SettingsSchema.parse({});
    });
    // bots saved by older versions get the fields added since (each as its default)
    this.bots = new JsonFile<Bot[]>(f('bots.json'), () => [], 150, log, (raw) => (Array.isArray(raw) ? raw : []).map((b: unknown) => {
      const p = BotSchema.safeParse(b);
      // LABIB: a look saved before the characters becomes one that suits the bot's name (only here is the look as saved still seen)
      const face = p.success && p.data.avatarStyle ? savedFace((b as { avatarStyle?: unknown }).avatarStyle, p.data.name) : null;
      // a bot on a mode Labib no longer offers (a plan…) moves to Auto; Ask first and Accept edits stay
      return p.success ? creditTidyBot({ ...p.data, ...(face ? { avatarStyle: face } : {}), modeId: toOfferedMode(p.data.providerId, p.data.modeId) }) : (b as Bot);
    }));
    // owner-only: token hashes and phones' push tokens
    this.devices = new JsonFile<DevicesFile>(join(systemDir, 'devices.json'), () => ({ devices: [], revoked: [] }), 150, log, undefined, 0o600);
    this.routines = new JsonFile<Routine[]>(f('routines.json'), () => [], 150, log);
    this.routineRuns = new JsonFile<StoredRoutineRun[]>(f('routine-runs.json'), () => [], 500, log, (raw) => (Array.isArray(raw) ? raw : []));
    // groups of bots; nobody is working on a room when the app starts
    this.groups = new JsonFile<Group[]>(f('groups.json'), () => [], 150, log, (raw) => (Array.isArray(raw) ? raw : []).flatMap((g: unknown) => {
      const p = GroupSchema.safeParse(g);
      if (!p.success) return [];
      // LABIB: a hop limit nobody chose (a catalogue team's own `hops`, from before the default was 3 per member) goes
      const out: Group = { ...p.data, working: [] };
      if (!out.hopsChosen) delete out.hopsMax;
      return [out];
    }));
    this.providers = new JsonFile<ProviderSpec[]>(f('providers.json'), () => [], 150, log);
    this.channels = new JsonFile<StoredChannel[]>(f('channels.json'), () => [], 150, log);
    this.messengers = new JsonFile<StoredMessenger[]>(f('messengers.json'), () => [], 150, log, undefined, 0o600);
    this.apps = new JsonFile<StoredApps>(f('apps.json'), () => ({}), 150, log, undefined, 0o600);
    this.files = new JsonFile<FileRecord[]>(f('files.json'), () => [], 150, log);
    this.libraryFolders = new JsonFile<LibraryFoldersFile>(f('library-folders.json'), () => ({ rev: 0, folders: [], placed: {} }), 150, log, (raw) => {
      const r = raw as Partial<LibraryFoldersFile> | null;
      const folders = (Array.isArray(r?.folders) ? r.folders : []).flatMap((f) => { const p = LibraryFolderSchema.safeParse(f); return p.success ? [p.data] : []; });
      return { rev: typeof r?.rev === 'number' ? r.rev : 0, folders, placed: r?.placed && typeof r.placed === 'object' ? r.placed : {} };
    });
    this.threads = new ThreadStore(dataDir, log);
  }

  flush(): void {
    for (const j of [this.settings, this.bots, this.devices, this.routines, this.routineRuns, this.groups, this.providers, this.channels, this.messengers, this.apps, this.files, this.libraryFolders]) (j as JsonFile<unknown>).flush();
    this.threads.flush();
  }
}
