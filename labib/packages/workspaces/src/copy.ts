/**
 * Copy to… another workspace on this computer (BACKLOG §6, contract 6B). Only one workspace's core runs at a time, so a
 * bot can't be handed to the other workspace's core while it runs. Instead it travels as a bundle through a folder:
 *
 * 1. `bots.copyToWorkspace` packs the bot here with `bots.export` (`BotBundleService`, the same bundle Settings › Transfer
 *    and the cloud copy use: setup, face, memory, skills, files; routines and chats when picked).
 * 2. The bundle is written into the other workspace's `pending-imports/` folder (`pathsFor`), atomically: a copy is
 *    synced to disk, then renamed into place, so a bundle in that folder is always whole.
 * 3. That workspace's core unpacks it when it next starts (`importPendingBots`, from the workspaces host), with the same
 *    importer as a move: the face, the working folder (kept, because the bundle came from this same computer, which
 *    `computerId` tells), and the name ("<name> (copy)" when it is taken there). What the person has to set up there by
 *    hand (the importer's notes) waits as a line in the bot's chat, in the computer's language (./importNotes.ts).
 *
 * "Remove after copying" deletes the bot here only once the bundle is safely in the other workspace's folder.
 */
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { BotExportInclude, MethodParams, MethodResult, Workspace } from '@appubot/protocol';
import type { CoreCtx } from '../../../../apps/desktop/src/main/core/context';
import { RpcError } from '../../../../apps/desktop/src/main/core/util';
import { pathsFor, type PathsLike } from './paths';
import type { Registry } from './registry';
import { importNotesLine, notesLangOf } from './importNotes';

/** the folder in a workspace's dataDir where bundles wait for its core */
export const PENDING_DIR = 'pending-imports';
/** where a bundle that wouldn't unpack is kept aside (so it isn't tried at every start) */
export const FAILED_DIR = 'failed';
const BUNDLE_EXT = '.appubot-bot.zip';
const META_EXT = '.json';

/** what the importer is told about a waiting bundle */
export interface PendingMeta {
  v: 1;
  /** the bot's name where it came from (for the log) */
  name: string;
  /** the workspace it came from */
  from: string;
  /** the name to take when its own is taken there ("Ada (copy)", in the language of whoever copied it) */
  nameIfTaken?: string;
  /** false: its routines arrive switched off (a copy); absent: as they were (a move) */
  routines?: false;
  at: number;
}

export const pendingDir = (dataDir: string): string => join(dataDir, PENDING_DIR);

function syncFile(path: string): void {
  const fd = openSync(path, 'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function syncDir(dir: string): void {
  // a directory's own fsync makes the rename durable; not every platform opens a directory (Windows), which is fine
  try { const fd = openSync(dir, 'r'); try { fsyncSync(fd); } finally { closeSync(fd); } } catch { /* best effort */ }
}

/**
 * Writes a bundle (a file at `bundlePath`) and what the importer needs into `<dataDir>/pending-imports/`. Its words
 * first, then the bundle, each synced and renamed into place: once this returns, the bundle is whole on disk, and a
 * bundle the importer sees always has its words beside it. Returns the bundle's name there.
 */
export function writePending(dataDir: string, bundlePath: string, meta: PendingMeta): string {
  const dir = pendingDir(dataDir);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stem = `${meta.at.toString(36)}-${randomBytes(4).toString('hex')}`;
  const bundle = join(dir, `${stem}${BUNDLE_EXT}`);
  const words = join(dir, `${stem}${META_EXT}`);
  const tmpBundle = `${bundle}.part`;
  const tmpWords = `${words}.part`;
  try {
    writeFileSync(tmpWords, JSON.stringify(meta, null, 2), { mode: 0o600 });
    syncFile(tmpWords);
    renameSync(tmpWords, words);
    copyFileSync(bundlePath, tmpBundle);
    syncFile(tmpBundle);
    renameSync(tmpBundle, bundle);
    syncDir(dir);
  } catch (e) {
    for (const p of [tmpWords, tmpBundle, words, bundle]) rmSync(p, { force: true });
    throw e;
  }
  return `${stem}${BUNDLE_EXT}`;
}

/** the bundles waiting in a workspace's folder, oldest first (their names start with the time they were written) */
export function listPending(dataDir: string): string[] {
  const dir = pendingDir(dataDir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => n.endsWith(BUNDLE_EXT)).sort();
}

function readMeta(dir: string, bundle: string): Partial<PendingMeta> {
  try {
    const v = JSON.parse(readFileSync(join(dir, bundle.slice(0, -BUNDLE_EXT.length) + META_EXT), 'utf8')) as unknown;
    return v && typeof v === 'object' ? (v as Partial<PendingMeta>) : {};
  } catch { return {}; }
}

/** the waiting bundle and its words go: imported, or put aside in `failed/` */
function settle(dir: string, bundle: string, failed: boolean): void {
  const stem = bundle.slice(0, -BUNDLE_EXT.length);
  for (const name of [bundle, `${stem}${META_EXT}`]) {
    const p = join(dir, name);
    if (!existsSync(p)) continue;
    if (!failed) { rmSync(p, { force: true }); continue; }
    try { mkdirSync(join(dir, FAILED_DIR), { recursive: true }); renameSync(p, join(dir, FAILED_DIR, name)); } catch { rmSync(p, { force: true }); }
  }
}

export interface PendingResult { bundle: string; botId?: string; name?: string; notes: string[]; error?: string }

/**
 * Unpacks every bundle waiting for this core's workspace (`ctx.paths.dataDir`), oldest first, with the importer a move
 * uses (`bots.import`'s): the face, the working folder when it is on this computer, the name ("(copy)" when taken).
 * A bundle that won't unpack is put aside in `failed/`, and the others still go. Runs once, as the core starts.
 */
export async function importPendingBots(ctx: CoreCtx): Promise<PendingResult[]> {
  const dir = pendingDir(ctx.paths.dataDir);
  const out: PendingResult[] = [];
  for (const bundle of listPending(ctx.paths.dataDir)) {
    const meta = readMeta(dir, bundle);
    let fileId: string | undefined;
    try {
      const att = ctx.s.files.upload(readFileSync(join(dir, bundle)), bundle, 'application/zip');
      fileId = att.id;
      const r = await ctx.s.botBundle.import({
        fileId,
        ...(typeof meta.nameIfTaken === 'string' && meta.nameIfTaken.trim() ? { nameIfTaken: meta.nameIfTaken } : {}),
        ...(meta.routines === false ? { routines: false } : {}),
      });
      settle(dir, bundle, false);
      out.push({ bundle, botId: r.bot.id, name: r.bot.name, notes: r.notes });
      // nobody was at the window when it came: what to set up by hand waits in its chat
      if (r.notes.length) {
        try {
          const thread = ctx.s.threads.chatFor(r.bot.id);
          ctx.s.chat.appendPart(thread.id, { type: 'system', level: 'warning', text: importNotesLine(notesLangOf(ctx.deps.systemLanguage?.()), r.bot.name, r.notes) });
        } catch (e) { ctx.log.warn(`workspaces: ${r.bot.name}'s notes couldn't be put in its chat`, e instanceof Error ? e.message : String(e)); }
      }
      ctx.log.info(`workspaces: ${r.bot.name} arrived from another workspace${r.notes.length ? ` (${r.notes.length} notes)` : ''}`);
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      settle(dir, bundle, true);
      out.push({ bundle, notes: [], error });
      ctx.log.warn(`workspaces: a bot copied here (${typeof meta.name === 'string' ? meta.name : bundle}) couldn't be unpacked; kept in ${PENDING_DIR}/${FAILED_DIR}`, error);
    }
  }
  return out;
}

/** what `copyBotToWorkspace` needs of the workspaces' controller */
export interface CopyTarget {
  registry: Registry;
  personal: PathsLike;
  /** the workspace this core serves */
  mine: string;
  now: () => number;
  /** the registry's item as the gateway shows it */
  wire(id: string): Workspace;
  /** tell the clients the registry changed */
  changed(): void;
}

/** the parts that go when the person picks nothing: what the dialog's defaults pack */
const DEFAULT_INCLUDE: BotExportInclude = { memory: true, skills: true, files: true, routines: false, chats: false };

/**
 * `bots.copyToWorkspace`: packs the bot here and leaves it in the other workspace's `pending-imports/`; with
 * `removeAfter`, removes it here once the bundle is safely there.
 */
export async function copyBotToWorkspace(ctx: CoreCtx, t: CopyTarget, p: MethodParams<'bots.copyToWorkspace'>): Promise<MethodResult<'bots.copyToWorkspace'>> {
  const target = t.registry.get(p.workspaceId);
  if (!target) throw new RpcError('not_found', 'That workspace isn’t on this computer.');
  if (target.id === t.mine) throw new RpcError('invalid', 'The bot is already in this workspace.');
  if (target.kind !== 'local') throw new RpcError('unavailable', 'A team workspace is a cloud computer: copy the bot there as you would to any computer.');
  if (target.state === 'archived') throw new RpcError('archived', 'That workspace is archived: restore it first.');
  const bot = ctx.s.bots.require(p.botId);
  // the Office manager is the person's in every workspace (one identity, BACKLOG §2 decision 8): never a copy of it
  if (ctx.s.office?.isManager(bot.id)) throw new RpcError('forbidden', 'The Office manager is already yours in every workspace.');
  const dataDir = pathsFor(t.personal, target).dataDir;

  const { file } = await ctx.s.botBundle.export(bot.id, undefined, { include: p.include ?? DEFAULT_INCLUDE });
  const rec = ctx.s.files.getRecord(file.id);
  try {
    if (!rec) throw new RpcError('internal', 'The packed bot went missing.');
    const meta: PendingMeta = {
      v: 1, name: bot.name, from: t.mine, at: t.now(),
      ...(p.nameIfTaken?.trim() ? { nameIfTaken: p.nameIfTaken.trim() } : {}),
      // a copy's routines arrive off (a move's arrive as they were, the ones here going with it)
      ...(p.removeAfter ? {} : { routines: false as const }),
    };
    try { writePending(dataDir, rec.storedPath, meta); } catch (e) {
      throw new RpcError('internal', `Couldn’t leave the bot in ${target.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  } finally {
    // the bundle here was only the way over
    if (rec) {
      try { rmSync(join(ctx.paths.filesDir, rec.id), { recursive: true, force: true }); } catch { /* gone */ }
      ctx.store.files.update((l) => l.filter((f) => f.id !== rec.id));
    }
  }
  ctx.log.info(`workspaces: ${bot.name} copied to ${target.id}; it arrives when that workspace opens`);

  // a bot arriving is activity there: deleting that workspace now archives it rather than dropping the bot with it
  if (target.usedAt === undefined) {
    try { t.registry.patch(target.id, { usedAt: t.now() }); t.changed(); } catch (e) { ctx.log.warn('workspaces: noting use failed', String(e)); }
  }

  let removed = false;
  if (p.removeAfter) {
    // only now that the bundle is whole in the other workspace's folder; its own folder goes, a folder it was given stays
    await ctx.s.bots.delete(bot.id, true);
    removed = true;
  }
  return { workspace: t.wire(target.id), removed };
}
