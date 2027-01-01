/** File attachments: registry (files.json), uploads into bot inboxes, and delivery of agent files to the user. */
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, linkSync, mkdirSync, openSync, readdirSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { machineName, newId, type Bot, type FileAttachment, type Message } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { isVoiceFile, VOICE_DIR, VOICE_KEEP_MS, type FileRecord } from '../store';
import { mimeFromName, RpcError } from '../util';

const HASH_CHUNK = 1024 * 1024;
let blobTmpCounter = 0;

function sha256Bytes(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

function sha256File(path: string): string {
  const hash = createHash('sha256');
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.allocUnsafe(HASH_CHUNK);
    for (;;) {
      const n = readSync(fd, buf, 0, HASH_CHUNK, null);
      if (n <= 0) break;
      hash.update(buf.subarray(0, n));
    }
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex');
}

function linkOrCopy(src: string, dest: string): void {
  try { linkSync(src, dest); }
  catch { copyFileSync(src, dest); }
}

function imageExt(mimeType: string): string {
  const sub = mimeType.toLowerCase().split(';')[0]?.split('/')[1] ?? '';
  if (sub === 'jpeg' || sub === 'jpg') return 'jpg';
  if (/^(png|webp|gif|bmp|avif|heic|heif|svg\+xml)$/.test(sub)) return sub === 'svg+xml' ? 'svg' : sub;
  return 'bin';
}

/** A name every OS can save: no characters Windows refuses (a Telegram song "What?.mp3"), no trailing dots or spaces. */
export function safeName(name: string): string {
  let b = basename((name || 'file').replace(/\\/g, '/')).replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_').trim().replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(b)) b = `_${b}`;
  if (!b || b === '.' || b === '..') return 'file';
  if (b.length <= 180) return b;
  // keep the extension when cutting a long name
  const ext = extname(b).slice(0, 12);
  return b.slice(0, 180 - ext.length) + ext;
}

export function uniquePath(dir: string, name: string): string {
  let p = join(dir, name);
  if (!existsSync(p)) return p;
  const ext = extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let i = 2; ; i++) {
    p = join(dir, `${stem} (${i})${ext}`);
    if (!existsSync(p)) return p;
  }
}

function real(p: string): string {
  try { return realpathSync(p); } catch { return resolve(p); }
}

function isUnder(p: string, root: string): boolean {
  let r = real(root);
  // Windows paths compare case-insensitively (C:\Users\Ann is c:\users\ann)
  if (process.platform === 'win32') { p = p.toLowerCase(); r = r.toLowerCase(); }
  return p === r || p.startsWith(r.endsWith(sep) ? r : r + sep);
}

export class FilesService {
  /** this run's key for visual replies' view links (`/pages/:id?v=`): a link opens that one page, never anything else */
  private pageKey = randomBytes(32);

  constructor(private ctx: CoreCtx) {}

  private get filesDir(): string { return this.ctx.paths.filesDir; }
  private get blobsDir(): string { return join(this.filesDir, '_blobs'); }

  /** Store bytes once under `<filesDir>/_blobs/<sha256>` and hardlink `<filesDir>/<id>/<name>` to it. */
  private storeBlobFromBytes(data: Uint8Array, storedPath: string): string {
    const hash = sha256Bytes(data);
    const dir = this.blobsDir;
    mkdirSync(dir, { recursive: true });
    const blobPath = join(dir, hash);
    if (!existsSync(blobPath)) {
      const tmp = join(dir, `${hash}.${process.pid}.${++blobTmpCounter}.tmp`);
      writeFileSync(tmp, data);
      try { renameSync(tmp, blobPath); }
      catch { try { rmSync(tmp, { force: true }); } catch { /* ignore */ } }
    }
    linkOrCopy(blobPath, storedPath);
    return hash;
  }

  /** Store a file on disk once under `<filesDir>/_blobs/<sha256>` and hardlink `storedPath` to it. */
  private storeBlobFromFile(srcPath: string, storedPath: string, moveSource: boolean): string {
    const hash = sha256File(srcPath);
    const dir = this.blobsDir;
    mkdirSync(dir, { recursive: true });
    const blobPath = join(dir, hash);
    if (!existsSync(blobPath)) {
      if (moveSource) {
        try { renameSync(srcPath, blobPath); }
        catch {
          const tmp = join(dir, `${hash}.${process.pid}.${++blobTmpCounter}.tmp`);
          copyFileSync(srcPath, tmp);
          try { renameSync(tmp, blobPath); } catch { try { rmSync(tmp, { force: true }); } catch { /* ignore */ } }
          try { rmSync(srcPath, { force: true }); } catch { /* ignore */ }
        }
      } else {
        const tmp = join(dir, `${hash}.${process.pid}.${++blobTmpCounter}.tmp`);
        copyFileSync(srcPath, tmp);
        try { renameSync(tmp, blobPath); }
        catch { try { rmSync(tmp, { force: true }); } catch { /* ignore */ } }
      }
    } else if (moveSource) {
      try { rmSync(srcPath, { force: true }); } catch { /* ignore */ }
    }
    linkOrCopy(blobPath, storedPath);
    return hash;
  }

  getRecord(id: string): FileRecord | undefined { return this.ctx.store.files.get().find((f) => f.id === id); }
  /** A stored file's record by id (its inbox copy's `path` when a bot has one, its `storedPath` always). */
  record(id: string): FileRecord | undefined { return this.getRecord(id); }

  /**
   * Open one of AppuBot's own files in its default Mac app (Preview, QuickTime…). Only files it stored itself, by id:
   * a path from the caller is never opened (`system.openPath` only shows a file in Finder).
   */
  async open(id: string): Promise<{ ok: true }> {
    const rec = this.getRecord(id);
    if (!rec || !existsSync(rec.storedPath)) throw new RpcError('not_found', `That file is no longer on this ${machineName(process.platform)}`);
    const open = this.ctx.deps.openFile;
    if (open) await open(rec.storedPath);
    else await this.ctx.deps.openExternal(pathToFileURL(rec.storedPath).href);
    return { ok: true };
  }

  /** Remove stored files from the Library (moving to Trash when supported). */
  async remove(ids: string[]): Promise<{ deleted: string[]; failed: string[] }> {
    const deleted: string[] = [];
    const failed: string[] = [];
    const pages: FileRecord[] = []; // LABIB
    for (const id of ids) {
      const rec = this.getRecord(id);
      if (!rec) { failed.push(id); continue; }
      try {
        if (existsSync(rec.storedPath) && isUnder(real(rec.storedPath), this.filesDir)) {
          const trash = this.ctx.deps.trashItem;
          if (trash) await trash(rec.storedPath);
          else rmSync(rec.storedPath, { force: true });
        }
        this.ctx.store.files.update((l) => l.filter((f) => f.id !== id));
        deleted.push(id);
        if (rec.mimeType === 'text/html') pages.push(rec);
      } catch {
        failed.push(id);
      }
    }
    // LABIB: a deleted page's link stops, and its card in the chat says it was deleted (feedback 2026-12-29 #3)
    if (pages.length) {
      this.ctx.s.share?.dropped({ pageIds: pages.map((f) => f.id) });
      for (const f of pages) this.ctx.bus.emit('file.updated', { ...this.pageAttachment(f), inPages: false, deleted: true });
    }
    return { deleted, failed };
  }

  /**
   * LABIB: Delete page, from Pages (feedback 2026-12-29 #3): the page and every version of it (its title, in its chat), so
   * an older one never takes its place in the list. One that couldn't be deleted is said, and what went stays gone.
   */
  async deletePage(id: string): Promise<{ deleted: string[] }> {
    const rec = this.getRecord(id);
    if (!rec || rec.mimeType !== 'text/html' || !rec.pages) throw new RpcError('not_found', 'Page not found');
    const key = pageKey(rec);
    const { deleted, failed } = await this.remove(this.ctx.store.files.get().flatMap((f) => (f.id === id || (!!f.pages && pageKey(f) === key) ? [f.id] : [])));
    if (failed.length) throw new RpcError('internal', 'The page couldn’t be deleted');
    return { deleted };
  }

  /** A copy of a stored file in the Downloads folder under a free name (`files.saveToDownloads`). */
  saveToDownloads(id: string): { path: string } {
    const rec = this.getRecord(id);
    if (!rec || !existsSync(rec.storedPath)) throw new RpcError('not_found', `That file is no longer on this ${machineName(process.platform)}`);
    const dir = this.ctx.deps.downloadsDir?.() ?? join(homedir(), 'Downloads');
    mkdirSync(dir, { recursive: true });
    const path = uniquePath(dir, safeName(rec.name) || basename(rec.storedPath));
    copyFileSync(rec.storedPath, path);
    return { path };
  }

  /**
   * LABIB: voices (feedback 2026-12-20 #3, 2026-12-21): every recording and spoken reply lives in one folder,
   * `<filesDir>/_voice`, as `<id>-<name>`, out of Files and the chat, and is deleted a day after it was made
   * (`sweepVoice`). Written there directly, never into the shared blobs, so nothing of it stays behind.
   */
  private voicePath(id: string, name: string): string {
    const dir = join(this.filesDir, VOICE_DIR);
    mkdirSync(dir, { recursive: true });
    return join(dir, `${id}-${name}`);
  }

  /** LABIB: a file that turned out to be a voice message's recording: moved into the voices' folder (`voicePath`) */
  markVoice(id: string): void {
    const rec = this.getRecord(id);
    if (!rec || (rec.voice && isUnder(rec.storedPath, join(this.filesDir, VOICE_DIR)))) return;
    const to = this.voicePath(id, basename(rec.storedPath) || rec.name);
    try {
      if (existsSync(rec.storedPath) && isUnder(real(rec.storedPath), this.filesDir)) {
        try { renameSync(rec.storedPath, to); } catch { copyFileSync(rec.storedPath, to); rmSync(rec.storedPath, { force: true }); }
        const own = join(this.filesDir, id);
        if (dirname(rec.storedPath) === own) rmSync(own, { recursive: true, force: true });
      }
    } catch { /* left where it was: still marked, still deleted after a day */ }
    // the bot's inbox copy too (Telegram's): the bot was given the words, never the recording
    if (rec.path && basename(dirname(rec.path)) === 'inbox') { try { rmSync(rec.path, { force: true }); } catch { /* gone */ } }
    const moved = existsSync(to);
    this.ctx.store.files.update((l) => l.map((f) => {
      if (f.id !== id) return f;
      const { sha256: _blob, path: _inbox, ...rest } = f;
      return moved ? { ...rest, storedPath: to, voice: true } : { ...f, voice: true };
    }));
  }

  /**
   * LABIB: the voices' folder emptied of what is a day old (`VOICE_KEEP_MS`): each recording or spoken reply, its
   * record, and anything in the folder no record names. An older voice file kept elsewhere (from before the folder)
   * goes the same way. Answers how many files went.
   */
  sweepVoice(now = Date.now()): number {
    const cutoff = now - VOICE_KEEP_MS;
    const dir = join(this.filesDir, VOICE_DIR);
    const old = this.ctx.store.files.get().filter((f) => isVoiceFile(f) && f.createdAt < cutoff);
    let gone = 0;
    for (const f of old) {
      try {
        if (existsSync(f.storedPath) && isUnder(real(f.storedPath), this.filesDir)) { rmSync(f.storedPath, { force: true }); gone++; }
        const own = join(this.filesDir, f.id);
        if (dirname(f.storedPath) === own) rmSync(own, { recursive: true, force: true });
      } catch { /* tried again next time */ }
    }
    const dropped = new Set(old.map((f) => f.id));
    if (dropped.size) this.ctx.store.files.update((l) => l.filter((f) => !dropped.has(f.id)));
    // what the folder holds that no record names (a record lost, a crash mid-write)
    const named = new Set(this.ctx.store.files.get().map((f) => f.storedPath));
    let names: string[] = [];
    try { names = readdirSync(dir); } catch { /* no folder yet */ }
    for (const name of names) {
      const p = join(dir, name);
      try {
        if (named.has(p) || statSync(p).mtimeMs >= cutoff) continue;
        rmSync(p, { recursive: true, force: true });
        gone++;
      } catch { /* gone meanwhile */ }
    }
    return gone;
  }

  toAttachment(r: FileRecord): FileAttachment {
    return { id: r.id, name: r.name, mimeType: r.mimeType, size: r.size, url: r.url, path: r.path, caption: r.caption };
  }

  /** LABIB: a page as the windows get it: its chat, when it was built and whether Pages lists it (`inPages`, always said) */
  private pageAttachment(r: FileRecord): FileAttachment {
    return { ...this.toAttachment(r), ...(r.threadId ? { threadId: r.threadId } : {}), createdAt: r.createdAt, inPages: r.pages === 'in' };
  }

  /** LABIB: tell the windows a page's place changed (here, or on the other computer: sync/announce.ts) */
  pageChanged(id: string): void {
    const rec = this.getRecord(id);
    if (rec?.pages) this.ctx.bus.emit('file.updated', this.pageAttachment(rec));
  }

  /** LABIB: messages as the windows read them: each page's card says whether it is in Pages now, not when it was built, and whether it was deleted */
  markPages<T extends Pick<Message, 'parts'>>(messages: T[]): T[] {
    if (!messages.some((m) => m.parts.some((p) => p.type === 'page'))) return messages;
    const kept = this.ctx.store.files.get();
    const listed = new Set(kept.flatMap((f) => (f.pages === 'in' ? [f.id] : [])));
    const here = new Set(kept.map((f) => f.id));
    return messages.map((m) => (m.parts.some((p) => p.type === 'page')
      ? { ...m, parts: m.parts.map((p) => (p.type === 'page' ? { ...p, file: { ...p.file, inPages: listed.has(p.file.id), ...(here.has(p.file.id) ? {} : { deleted: true }) } } : p)) }
      : m));
  }

  /**
   * LABIB: "Add to Pages" and "Remove from Pages" (feedback 2026-12-28 #5), and a page shared by link, which has to be in
   * Pages to be managed. Every version of the page (its title, in its chat) goes with it, so taking out the newest never
   * brings an older one back. Nothing is deleted.
   */
  setInPages(id: string, on: boolean): FileAttachment {
    const rec = this.getRecord(id);
    if (!rec || rec.mimeType !== 'text/html' || !rec.threadId || !this.shownPageIds(rec.threadId, new Map()).has(id)) throw new RpcError('not_found', 'Page not found');
    const pages = on ? 'in' : 'out';
    const key = pageKey(rec);
    const changed = new Set(this.ctx.store.files.get().filter((f) => f.id === id || (!!f.pages && pageKey(f) === key)).flatMap((f) => (f.pages === pages ? [] : [f.id])));
    if (changed.size) {
      this.ctx.store.files.update((l) => l.map((f) => (changed.has(f.id) ? { ...f, pages } : f)));
      for (const x of changed) this.pageChanged(x);
    }
    return this.pageAttachment(this.getRecord(id)!);
  }

  /**
   * LABIB: the pages from before the mark (feedback 2026-12-28 #5): only those with a sign that the person wanted them as
   * pages stay in Pages, a live share link (`shared`) or a chat started from Pages (its title). The rest leave the list
   * and stay in their chats and in Files. Only ever puts pages in, so two synced computers never undo each other.
   */
  keepOldPages(shared: readonly string[]): void {
    const links = new Set(shared);
    const keep = new Set(this.ctx.store.files.get().flatMap((f) => (!f.pages && f.mimeType === 'text/html' && !!f.threadId
      && (links.has(f.id) || startedInPages(this.ctx.s.threads.get(f.threadId)?.title)) ? [f.id] : [])));
    if (keep.size) this.ctx.store.files.update((l) => l.map((f) => (keep.has(f.id) ? { ...f, pages: 'in' as const } : f)));
  }

  private shownPageIds(threadId: string, cache: Map<string, Set<string>>): Set<string> {
    let ids = cache.get(threadId);
    if (ids) return ids;
    ids = new Set<string>();
    try {
      for (const m of this.ctx.s.threads.messages(threadId, { limit: 5000 })) {
        if (m.role !== 'agent') continue;
        for (const p of m.parts) {
          if (p.type === 'page' && p.file?.id) ids.add(p.file.id);
        }
      }
    } catch { /* deleted or unreadable thread */ }
    cache.set(threadId, ids);
    return ids;
  }

  list(o: { threadId?: string; limit?: number; pages?: boolean } = {}): FileAttachment[] {
    const shown = o.pages ? new Map<string, Set<string>>() : null;
    return this.ctx.store.files.get()
      .filter((f) => !o.threadId || f.threadId === o.threadId)
      .filter((f) => !!o.pages || !isVoiceFile(f)) // LABIB: voice conversations stay in their chats, not in Files (feedback 2026-12-20 #3)
      // LABIB: the rail's Pages: only the pages the person asked for, added or shared (2026-12-28 #5), still in their chat
      .filter((f) => !shown || (f.pages === 'in' && !!f.threadId && this.shownPageIds(f.threadId, shown).has(f.id)))
      .sort((a, b) => b.createdAt - a.createdAt)
      // LABIB: a page built again under the same title in the same chat takes the old one's place in Pages (2026-12-20 #5)
      .filter(latestPage(!!o.pages))
      .slice(0, o.limit ?? 50)
      // LABIB: a page says the chat it was shown in and when, for Pages' agent and order
      .map((f) => (o.pages ? this.pageAttachment(f) : this.toAttachment(f)));
  }

  private register(rec: FileRecord): FileRecord {
    this.ctx.store.files.update((l) => {
      const next = [...l, rec];
      return next.length > 5000 ? next.slice(next.length - 5000) : next;
    });
    return rec;
  }

  /**
   * Path policy for files the agent wants to deliver: must exist, be a file, and live under $HOME or a temp dir.
   * LABIB: `botThread`, the chat of the bot handing it over: then also inside that bot's folders (`FileAccessService`).
   */
  checkDeliverablePath(p: string, botThread?: string): string {
    if (!p || !isAbsolute(p)) throw new RpcError('invalid_params', 'Path must be absolute');
    if (!existsSync(p)) throw new RpcError('not_found', `File not found: ${p}`);
    const rp = real(p);
    // LABIB: and the agents' own folders, which on a cloud computer are beside the home folder (/workspace): without them
    // every file an agent made in its own folder was refused there
    const roots = [...(process.platform === 'win32' ? [homedir(), tmpdir()] : [homedir(), '/tmp', '/private/tmp', tmpdir()]), this.ctx.paths.botsRoot];
    if (!roots.some((r) => isUnder(rp, r))) throw new RpcError('forbidden', `Refusing to send files outside your home folder or ${process.platform === 'win32' ? 'the temp folder' : '/tmp'}: ${p}`);
    if (botThread) this.ctx.s.fileAccess.checkHandOver(botThread, rp); // LABIB: only from a folder the bot may use
    const st = statSync(rp);
    if (!st.isFile()) throw new RpcError('invalid_params', `Not a file: ${p}`);
    if (st.size > 2 * 1024 * 1024 * 1024) throw new RpcError('invalid_params', 'File is larger than 2 GB');
    return rp;
  }

  /** LABIB: a photo stored as "image.png" takes the name, place and caption of the file its agent sent it as */
  private renamePhoto(rec: FileRecord, as: Pick<FileRecord, 'name' | 'path' | 'caption'>): FileRecord {
    const next = { ...rec, ...as };
    this.ctx.store.files.update((l) => l.map((f) => (f.id === rec.id ? next : f)));
    return next;
  }

  /** Agent → user: copy the file into the files store, attach it to the chat, notify devices. */
  // LABIB: `fromBot`: a bot's own call, held to its folders
  sendToDevices(path: string, caption: string | undefined, threadId: string | undefined, fromBot = false): FileAttachment {
    const rp = this.checkDeliverablePath(path, fromBot ? threadId : undefined);
    const id = newId('file');
    const name = safeName(basename(rp));
    const dir = join(this.filesDir, id);
    mkdirSync(dir, { recursive: true });
    const storedPath = join(dir, name);
    const sha256 = this.storeBlobFromFile(rp, storedPath, false);
    // LABIB: a photo the reply shows already (Codex shows the one it made, then may send it too) becomes this file, under
    // its own id: nobody sees it twice, and the messenger it went to isn't sent it again
    const shown = sha256 && threadId ? this.ctx.s.chat.shownPhoto(threadId, sha256) : undefined;
    if (shown) rmSync(dir, { recursive: true, force: true });
    const rec = shown ? this.renamePhoto(shown, { name, path: rp, ...(caption ? { caption } : {}) }) : this.register({
      id, name, mimeType: mimeFromName(name), size: statSync(storedPath).size, url: `/files/${id}`, path: rp, caption,
      storedPath, threadId, createdAt: Date.now(), sha256,
    });
    const att = this.toAttachment(rec);
    this.ctx.bus.emit('file.created', att);
    let botName = 'Labib';
    if (threadId && this.ctx.s.threads.get(threadId)) {
      if (shown) this.ctx.s.chat.sendShownPhoto(threadId, shown.id, { type: 'file', file: att }); // LABIB
      else {
        const { messageId } = this.ctx.s.chat.appendPart(threadId, { type: 'file', file: att });
        // a turn Telegram started gets the file there at once
        this.ctx.s.channels.fileSent(messageId, att);
      }
      botName = this.ctx.s.bots.get(this.ctx.s.threads.get(threadId)!.botId)?.name ?? botName;
    }
    this.ctx.s.notifications.notify({ title: `${botName} sent a file`, body: caption ? `${name} - ${caption}` : name, threadId, level: 'success' });
    return att;
  }

  /* ---------------------------------------------------------- visual replies */

  /**
   * A bot's page (`show_page`), kept as an HTML file of its thread (it shows in Files too).
   * LABIB: in Pages when the person asked for one (`asked`) or wrote from Pages (`fromPages`), or when the page it
   * replaces is there (the same title in the same chat); one the person took out stays out, unless they ask from Pages.
   */
  storePage(title: string, html: string, threadId: string, o: { asked?: boolean; fromPages?: boolean } = {}): FileAttachment {
    const id = newId('file');
    const stem = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    const name = safeName(`${stem || 'page'}.html`);
    const dir = join(this.filesDir, id);
    mkdirSync(dir, { recursive: true });
    const storedPath = join(dir, name);
    const buf = Buffer.from(html, 'utf8');
    const sha256 = this.storeBlobFromBytes(buf, storedPath);
    const key = pageKey({ threadId, caption: title, name });
    const before = this.ctx.store.files.get().filter((f) => !!f.pages && pageKey(f) === key).sort((x, y) => x.createdAt - y.createdAt).at(-1)?.pages;
    const pages = o.fromPages || before === 'in' ? 'in' : before === 'out' ? 'out' : o.asked ? 'in' : 'no';
    const rec = this.register({
      id, name, mimeType: 'text/html', size: buf.byteLength, url: `/files/${id}`, caption: title, storedPath, threadId, createdAt: Date.now(), sha256, pages,
    });
    const att = this.pageAttachment(rec);
    this.ctx.bus.emit('file.created', att);
    return att;
  }

  /** Externalize an inline chat image (pasted or agent-emitted) into content-addressed file storage without inbox copy. */
  storeImage(data: Uint8Array, mimeType: string, threadId?: string): FileRecord {
    const id = newId('file');
    const clean = safeName(`image.${imageExt(mimeType)}`);
    const dir = join(this.filesDir, id);
    mkdirSync(dir, { recursive: true });
    const storedPath = join(dir, clean);
    const sha256 = this.storeBlobFromBytes(data, storedPath);
    return this.register({
      id, name: clean, mimeType: mimeType || 'image/png', size: data.byteLength,
      url: `/files/${id}`, storedPath, threadId, createdAt: Date.now(), sha256,
    });
  }

  pageViewKey(id: string): string {
    return createHmac('sha256', this.pageKey).update(id).digest('base64url');
  }

  /** The gateway path a page loads from (`files.pageView`): only HTML pages AppuBot stored. */
  pageView(id: string): { path: string } {
    const rec = this.getRecord(id);
    if (!rec || rec.mimeType !== 'text/html' || !existsSync(rec.storedPath)) throw new RpcError('not_found', 'Page not found');
    return { path: `/pages/${id}?v=${this.pageViewKey(id)}` };
  }

  /** Upload into AppuBot (the window's attachments). With a thread, the file also lands in the bot's inbox. */
  upload(data: Uint8Array, name: string, mimeType: string | undefined, threadId?: string, o: { voice?: boolean } = {}): FileAttachment {
    const id = newId('file');
    const clean = safeName(name);
    if (o.voice) {
      // LABIB: a voice goes straight to the voices' folder, deleted after a day (`sweepVoice`), never to an inbox
      const storedPath = this.voicePath(id, clean);
      writeFileSync(storedPath, data);
      return this.toAttachment(this.register({
        id, name: clean, mimeType: mimeType && mimeType !== 'application/octet-stream' ? mimeType : mimeFromName(clean), size: data.byteLength,
        url: `/files/${id}`, storedPath, threadId, createdAt: Date.now(), voice: true,
      }));
    }
    const dir = join(this.filesDir, id);
    mkdirSync(dir, { recursive: true });
    const storedPath = join(dir, clean);
    const sha256 = this.storeBlobFromBytes(data, storedPath);
    let rec: FileRecord = {
      id, name: clean, mimeType: mimeType && mimeType !== 'application/octet-stream' ? mimeType : mimeFromName(clean), size: data.byteLength,
      url: `/files/${id}`, storedPath, threadId, createdAt: Date.now(), sha256,
    };
    const thread = threadId ? this.ctx.s.threads.get(threadId) : undefined;
    const bot = thread ? this.ctx.s.bots.get(thread.botId) : undefined;
    if (bot) rec = this.copyToInbox(rec, bot);
    this.register(rec);
    return this.toAttachment(rec);
  }

  /** Where an upload is written while it arrives (`adopt` moves it into place): a fresh path on the same disk. */
  incomingPath(): string {
    const dir = join(this.filesDir, '.incoming');
    mkdirSync(dir, { recursive: true });
    return join(dir, `${newId('up')}.part`);
  }

  /** `upload`, for a file already written to disk (`incomingPath`): moved into place, never read into memory. */
  adopt(tempPath: string, name: string, mimeType: string | undefined, threadId?: string): FileAttachment {
    const id = newId('file');
    const clean = safeName(name);
    const dir = join(this.filesDir, id);
    mkdirSync(dir, { recursive: true });
    const storedPath = join(dir, clean);
    const sha256 = this.storeBlobFromFile(tempPath, storedPath, true);
    let rec: FileRecord = {
      id, name: clean, mimeType: mimeType && mimeType !== 'application/octet-stream' ? mimeType : mimeFromName(clean), size: statSync(storedPath).size,
      url: `/files/${id}`, storedPath, threadId, createdAt: Date.now(), sha256,
    };
    const thread = threadId ? this.ctx.s.threads.get(threadId) : undefined;
    const bot = thread ? this.ctx.s.bots.get(thread.botId) : undefined;
    if (bot) rec = this.copyToInbox(rec, bot);
    this.register(rec);
    return this.toAttachment(rec);
  }

  private copyToInbox(rec: FileRecord, bot: Bot): FileRecord {
    const inbox = join(bot.workspace, 'inbox');
    mkdirSync(inbox, { recursive: true });
    const dest = uniquePath(inbox, rec.name);
    copyFileSync(rec.storedPath, dest);
    return { ...rec, path: dest };
  }

  /** Make sure an attachment the user sends to a bot is inside that bot's inbox. */
  ensureInInbox(rec: FileRecord, bot: Bot, threadId: string): FileRecord {
    if (rec.path && existsSync(rec.path) && isUnder(real(rec.path), bot.workspace)) return rec;
    const next = { ...this.copyToInbox(rec, bot), threadId: rec.threadId ?? threadId };
    this.ctx.store.files.update((l) => l.map((f) => (f.id === rec.id ? next : f)));
    return next;
  }
}

/** LABIB: which page a file is a version of: its chat and its title */
const pageKey = (f: Pick<FileRecord, 'threadId' | 'caption' | 'name'>): string => `${f.threadId ?? ''}\u0000${(f.caption ?? f.name).trim().toLowerCase()}`;

/**
 * LABIB: a chat Pages started, by its title: the one Pages' own chat gives it (@labib/ui `labib.pages.chat.newTitle`, in
 * both languages), or Labib's note that came with the message, which some agents once gave back as the chat's title.
 */
const startedInPages = (title?: string): boolean => !!title && (/^(New page|صفحة جديدة)$/.test(title.trim()) || /^\[Labib: the user wrote the message below in Pages\b/.test(title.trim()));

/** LABIB: for Pages (`on`), the newest page of each chat and title; the list must come newest first. */
export function latestPage(on: boolean): (f: Pick<FileRecord, 'threadId' | 'caption' | 'name'>) => boolean {
  if (!on) return () => true;
  const seen = new Set<string>();
  return (f) => {
    const key = pageKey(f);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
}
