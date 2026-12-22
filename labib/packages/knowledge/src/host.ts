/**
 * An agent's reference files in the core (`CoreDeps.knowledge`, apps/desktop/src/main/core/context.ts
 * `KnowledgeHost`), on the desktop app and the cloud computer alike.
 *
 * - The window adds files already stored on this computer (by `files.*` id, never by path), pins and removes them, per
 *   agent. Chat attachments come in through `attach` and are searchable, but only the files the person added (or
 *   pinned) are references: they alone are listed at the start of a chat and turn the agent's tools on.
 * - Reading happens in the background, one file at a time, with no model: extract/index.ts.
 * - The agent's three calls (`search`, `outline`, `read`) take the bot id of its session from the core, never from
 *   what it sends, and see only that bot's files.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { KNOWLEDGE_LIMITS, type KnowledgeFile, type KnowledgeHit, type MethodParams, type MethodResult } from '@appubot/protocol';
import { chunkText, headerAbove, splitLines } from './chunk';
import { extOf, extractFile, isSecretName, isVaultPath, readable, type ExtractOptions, type Extractor } from './extract';
import { arabicForms, ftsQuery, indexForm, queryTerms, words } from './normalize';
import { KnowledgeStore, loadSqlite, type FileRow, type FileStatus } from './store';

/** the database's file in the core's data folder */
export const KNOWLEDGE_DB = 'knowledge.sqlite';

/** a stored file as the core's `FilesService.record` gives it */
export interface StoredFile { id: string; name: string; mimeType: string; size: number; storedPath: string; path?: string; sha256?: string }

/** what the host needs of the core, as a structural type (the core's `CoreCtx` satisfies it) */
export interface KnowledgeCore {
  paths: { dataDir: string; filesDir: string };
  bus: { emit(event: 'knowledge.changed', payload: { at: number; botId: string }): void };
  log: { warn(msg: string, ...a: unknown[]): void };
  s: {
    files: { record(id: string): StoredFile | undefined };
    bots: { get(id: string): { id: string } | undefined };
    /** there when one Labib is on several computers */
    sync?: unknown;
  };
}

/** the agents' files as records, `<agent>/<file>` (the core's `DataSource`, docs/SYNC-PLAN.md); each copy reads their text itself */
export interface SyncedKnowledge {
  read(): Map<string, Record<string, unknown>>;
  get(k: string): Record<string, unknown> | undefined;
  write(changed: ReadonlyMap<string, Record<string, unknown> | undefined>): void;
  onWrite: ((k?: string) => void) | null;
}

export interface KnowledgeHostApi {
  synced: SyncedKnowledge;
  /** a stored file's bytes came from another copy of Labib: read now where it couldn't be before */
  arrived(fileId: string): void;
  list(p: MethodParams<'knowledge.list'>): MethodResult<'knowledge.list'>;
  add(p: MethodParams<'knowledge.add'>): Promise<MethodResult<'knowledge.add'>>;
  pin(p: MethodParams<'knowledge.pin'>): Promise<MethodResult<'knowledge.pin'>>;
  remove(p: MethodParams<'knowledge.remove'>): MethodResult<'knowledge.remove'>;
  reindex(p: MethodParams<'knowledge.reindex'>): MethodResult<'knowledge.reindex'>;
  /** an agent's calls: `botId` is its session's, from the core */
  search(botId: string, p: MethodParams<'agent.knowledge.search'>): MethodResult<'agent.knowledge.search'>;
  outline(botId: string, p: MethodParams<'agent.knowledge.outline'>): MethodResult<'agent.knowledge.outline'>;
  read(botId: string, p: MethodParams<'agent.knowledge.read'>): MethodResult<'agent.knowledge.read'>;
  /** a file sent to the agent in a chat: searchable, never listed */
  attach(botId: string, fileId: string): Promise<void>;
  /** whether the agent has reference files (its tools and the list at the start of a chat) */
  hasReferences(botId: string): boolean;
  /** the list of its reference files for a new session's first message, or null when it has none */
  preface(botId: string): string | null;
  /** the agent was deleted: its rows go (and any text no other agent keeps) */
  forgetBot(botId: string): void;
  /** reading finished for everything queued (tests) */
  idle(): Promise<void>;
  stop(): void;
}

export interface KnowledgeHostOptions {
  /** the core's own error (`RpcError`), so the gateway answers with the code */
  fail: (code: string, message: string) => Error;
  /** which readers: the cloud computer's programs (`labib-doc read`, `pdftotext`) or the desktop app's own */
  extractor: Extractor;
  /** hands a temporary file to the agents' user, who runs the cloud's readers (`CoreDeps.agentOwn`) */
  own?: (path: string) => void;
  run?: ExtractOptions['run'];
  now?: () => number;
}

/** a record's key as the agent and the file it is of */
const split = (k: string): [string, string] => { const i = k.indexOf('/'); return [k.slice(0, i), k.slice(i + 1)]; };

const tick = (): Promise<void> => new Promise((r) => setImmediate(r));

function sha256Of(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(path).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

/** a file's kind in a word, from its name (the agent's list says it) */
export function kindWord(name: string): string {
  const ext = extOf(name);
  const map: Record<string, string> = {
    docx: 'Word', doc: 'Word', odt: 'Document', rtf: 'Document', pptx: 'PowerPoint', ppt: 'PowerPoint', xlsx: 'Excel', xls: 'Excel',
    csv: 'CSV', tsv: 'CSV', pdf: 'PDF', md: 'Markdown', markdown: 'Markdown', txt: 'Text', html: 'Web page', htm: 'Web page', json: 'JSON', epub: 'Book',
  };
  return map[ext] ?? (ext ? ext.toUpperCase() : 'File');
}

/** a name as the agent's list shows it: one line, no quotes or brackets of its own, at most 80 characters */
const cleanName = (name: string): string => name.replace(/[\u0000-\u001f\u007f\u2028\u2029"`[\]<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

export function createKnowledgeHost(core: KnowledgeCore, o: KnowledgeHostOptions): KnowledgeHostApi {
  const now = o.now ?? Date.now;
  let store: KnowledgeStore | null = null;
  let stopped = false;
  let running: Promise<void> | null = null;

  const db = (): KnowledgeStore => {
    if (stopped) throw o.fail('unavailable', 'Reference files are closed.');
    if (store) return store;
    if (!loadSqlite()) throw o.fail('unavailable', 'Reference files need SQLite, which this computer’s Node lacks.');
    mkdirSync(core.paths.dataDir, { recursive: true });
    store = new KnowledgeStore(join(core.paths.dataDir, KNOWLEDGE_DB));
    // agents deleted while Labib was closed: their rows go (with synced copies, an agent not here may still be on its way:
    // the copy that deletes one says so, docs/SYNC-PLAN.md)
    if (!core.s.sync) for (const b of store.bots()) if (!core.s.bots.get(b)) store.removeBot(b);
    queueMicrotask(() => void pump());
    return store;
  };

  const changed = (botId: string) => core.bus.emit('knowledge.changed', { at: now(), botId });
  const told = (botId: string, fileId: string) => synced.onWrite?.(`${botId}/${fileId}`);

  /** a file's status before it is read: known at once where it can be (shared text, size, kind) */
  const firstStatus = (f: { name: string; mimeType: string; size: number; sha256: string }): FileStatus =>
    (isSecretName(f.name) ? 'blocked' : f.size > KNOWLEDGE_LIMITS.fileBytesMax ? 'too_large' : db().hasDoc(f.sha256) ? 'ready'
      : readable(f.name, o.extractor) ? 'indexing'
        : /^image\//.test(f.mimeType) || /\.(png|jpe?g|gif|webp|heic|heif|bmp|tiff?|svg|avif)$/i.test(f.name) ? 'image_only' : 'unsupported');

  // the text and how reading it went are each copy's own: its readers may differ
  const recordOf = ({ status: _s, reason: _r, ...f }: FileRow): Record<string, unknown> => ({ ...f });
  const synced: SyncedKnowledge = {
    onWrite: null,
    read: () => new Map(db().all().map((f) => [`${f.botId}/${f.fileId}`, recordOf(f)])),
    get: (k) => { const f = db().file(...split(k)); return f && recordOf(f); },
    write: (records) => {
      const s = db();
      const bots = new Set<string>();
      for (const [k, r] of records) {
        const [botId, fileId] = split(k);
        bots.add(botId);
        if (!r) { s.remove(botId, fileId); continue; }
        if (typeof r.sha256 !== 'string' || typeof r.name !== 'string') { core.log.warn(`knowledge: a file from another copy doesn’t read: ${k}`); continue; }
        const f = { botId, fileId, sha256: r.sha256, name: r.name, mimeType: String(r.mimeType ?? ''), size: Number(r.size ?? 0), addedAt: Number(r.addedAt ?? now()), reference: !!r.reference, pinned: !!r.pinned };
        const was = s.file(botId, fileId);
        s.set({ ...f, ...(was && was.sha256 === f.sha256 ? { status: was.status, ...(was.reason ? { reason: was.reason } : {}) } : { status: firstStatus(f) }) });
      }
      for (const b of bots) changed(b);
      void pump();
    },
  };

  /** the file's bytes: Labib's stored original (`_blobs/<sha256>`), never the agent's editable inbox copy */
  const sourceOf = (f: FileRow): string | null => {
    const blob = join(core.paths.filesDir, '_blobs', f.sha256);
    if (existsSync(blob)) return blob;
    const rec = core.s.files.record(f.fileId);
    return rec && existsSync(rec.storedPath) ? rec.storedPath : null;
  };

  const indexOne = async (f: FileRow): Promise<void> => {
    const s = db();
    if (s.hasDoc(f.sha256)) { s.setStatus(f.sha256, 'ready'); return; }
    const path = sourceOf(f);
    if (!path) { s.setStatus(f.sha256, 'failed', 'the file is no longer on this computer'); return; }
    if (statSync(path).size > KNOWLEDGE_LIMITS.fileBytesMax) { s.setStatus(f.sha256, 'too_large'); return; }
    const x = await extractFile(path, f.name, { extractor: o.extractor, ...(o.own ? { own: o.own } : {}), ...(o.run ? { run: o.run } : {}) });
    if (stopped) return;
    if (x.status !== 'ready') {
      if (x.status === 'failed') core.log.warn(`knowledge: couldn’t read ${f.fileId}: ${x.reason ?? ''}`);
      s.setStatus(f.sha256, x.status, x.reason);
      return;
    }
    await tick();
    const { chunks, outline, counts } = chunkText(x.text, x.kind);
    const rows = chunks.map((c) => ({ ...c, head: indexForm(c.heading), words: indexForm(c.text) }));
    await tick();
    if (stopped) return;
    s.putDoc(f.sha256, x.kind, x.text, x.via, rows, outline, counts, now());
    s.setStatus(f.sha256, 'ready');
  };

  /** reads every waiting file, one at a time; a second call while it runs waits for the same run */
  const pump = (): Promise<void> => {
    if (running) return running;
    let run: Promise<void> | undefined = undefined;
    run = (async () => {
      // the body starts after `running` holds this run, so its end can clear it
      await null;
      try {
        while (!stopped) {
          const next = db().waiting()[0];
          if (!next) break;
          const bots = db().botsOf(next.sha256);
          try { await indexOne(next); } catch (e) {
            core.log.warn(`knowledge: reading ${next.fileId} failed: ${e instanceof Error ? e.message : String(e)}`);
            if (!stopped) db().setStatus(next.sha256, 'failed', 'reading failed');
          }
          for (const b of bots) changed(b);
          await tick();
        }
      } finally { if (running === run) running = null; }
    })();
    running = run;
    return run!;
  };

  const toFile = (f: FileRow): KnowledgeFile => {
    const counts = f.status === 'ready' ? db().counts(f.sha256) : undefined;
    return {
      fileId: f.fileId, name: f.name, mimeType: f.mimeType, size: f.size, addedAt: f.addedAt, reference: f.reference, pinned: f.pinned,
      status: f.status, ...(counts ? { counts } : {}),
    };
  };
  const references = (botId: string): FileRow[] => db().files(botId).filter((f) => f.reference);

  const needBot = (botId: string) => { if (!core.s.bots.get(botId)) throw o.fail('not_found', `No agent ${botId}.`); };

  /** an agent's row for a stored file: its status known at once where it can be (shared text, size, kind) */
  const keep = async (botId: string, fileId: string, as: { reference: boolean; pinned: boolean }): Promise<'kept' | 'full'> => {
    const s = db();
    const was = s.file(botId, fileId);
    if (was) {
      if (as.reference && !was.reference) { s.put({ ...was, reference: true, pinned: as.pinned || was.pinned }); told(botId, fileId); }
      else if (as.pinned && !was.pinned) { s.setPinned(botId, fileId, true); told(botId, fileId); }
      return 'kept';
    }
    if (s.count(botId) >= KNOWLEDGE_LIMITS.filesPerAgent) return 'full';
    const rec = core.s.files.record(fileId);
    if (!rec || !existsSync(rec.storedPath)) throw o.fail('not_found', `No file ${fileId} on this computer.`);
    if (isSecretName(rec.name) || isVaultPath(rec.storedPath) || (rec.path && isVaultPath(rec.path))) {
      if (as.reference) throw o.fail('invalid_params', `${rec.name} is a secret’s kind of file (keys, .env, certificates): Labib doesn’t keep it as a reference file.`);
    }
    const sha = rec.sha256 ?? await sha256Of(rec.storedPath);
    const size = rec.size || statSync(rec.storedPath).size;
    const status = firstStatus({ name: rec.name, mimeType: rec.mimeType, size, sha256: sha });
    s.put({ botId, fileId, sha256: sha, name: rec.name, mimeType: rec.mimeType, size, addedAt: now(), reference: as.reference, pinned: as.pinned, status });
    told(botId, fileId);
    return 'kept';
  };

  const mine = (botId: string, fileId: string): FileRow => {
    const f = db().file(botId, fileId);
    if (!f) throw o.fail('not_found', `No file ${fileId} among your files. Check the id with file_search or your list of reference files.`);
    return f;
  };

  /** about `SNIPPET` characters of the piece around the line most of the query's words are on */
  const snippetOf = (body: string, query: string): string => {
    const max = KNOWLEDGE_LIMITS.snippetChars;
    const terms = new Set(queryTerms(query));
    const lines = body.split('\n');
    let best = 0;
    let bestScore = -1;
    lines.forEach((l, i) => {
      const forms = new Set(words(l).flatMap((w) => arabicForms(w)));
      let score = 0;
      for (const t of terms) if (forms.has(t) || [...forms].some((f) => f.startsWith(t) && t.length >= 4)) score++;
      if (score > bestScore) { bestScore = score; best = i; }
    });
    let text = lines[best]!.trim();
    for (let k = 1; text.length < max && (best - k >= 0 || best + k < lines.length); k++) {
      if (best + k < lines.length && lines[best + k]!.trim()) text = `${text} ${lines[best + k]!.trim()}`;
      if (text.length < max && best - k >= 0 && lines[best - k]!.trim()) text = `${lines[best - k]!.trim()} ${text}`;
    }
    text = text.replace(/\s+/g, ' ');
    return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
  };

  return {
    synced,
    arrived: (fileId) => {
      try {
        const rows = db().all().filter((f) => f.fileId === fileId && f.status === 'failed');
        if (!rows.length) return;
        for (const f of rows) db().setStatus(f.sha256, 'indexing');
        for (const f of rows) changed(f.botId);
        void pump();
      } catch { /* closed */ }
    },
    list: (p) => { needBot(p.botId); return { items: references(p.botId).map(toFile) }; },

    add: async (p) => {
      needBot(p.botId);
      let full = 0;
      for (const id of p.fileIds) if ((await keep(p.botId, id, { reference: true, pinned: false })) === 'full') full++;
      changed(p.botId);
      void pump();
      if (full) throw o.fail('limit', `An agent keeps up to ${KNOWLEDGE_LIMITS.filesPerAgent} files: remove some first.`);
      return { items: references(p.botId).map(toFile) };
    },

    pin: async (p) => {
      needBot(p.botId);
      if (p.pinned) {
        if ((await keep(p.botId, p.fileId, { reference: true, pinned: true })) === 'full') throw o.fail('limit', `An agent keeps up to ${KNOWLEDGE_LIMITS.filesPerAgent} files: remove some first.`);
        db().setPinned(p.botId, p.fileId, true);
      } else {
        if (!db().file(p.botId, p.fileId)) throw o.fail('not_found', `No file ${p.fileId} for this agent.`);
        db().setPinned(p.botId, p.fileId, false);
      }
      told(p.botId, p.fileId);
      changed(p.botId);
      void pump();
      return { ok: true as const };
    },

    remove: (p) => {
      needBot(p.botId);
      if (!db().remove(p.botId, p.fileId)) throw o.fail('not_found', `No file ${p.fileId} for this agent.`);
      told(p.botId, p.fileId);
      changed(p.botId);
      return { ok: true as const };
    },

    reindex: (p) => {
      needBot(p.botId);
      const s = db();
      const rows = p.fileId ? [mine(p.botId, p.fileId)] : s.files(p.botId);
      for (const f of rows) {
        if (f.status === 'blocked' || f.status === 'too_large') continue;
        s.db.prepare('UPDATE docs SET version = 0 WHERE sha256 = ?').run(f.sha256);
        s.setStatus(f.sha256, 'indexing');
      }
      changed(p.botId);
      void pump();
      return { ok: true as const };
    },

    attach: async (botId, fileId) => {
      try {
        if (db().file(botId, fileId)) return;
        if ((await keep(botId, fileId, { reference: false, pinned: false })) === 'kept') void pump();
      } catch (e) {
        core.log.warn(`knowledge: couldn’t keep attachment ${fileId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    },

    search: (botId, p) => {
      const s = db();
      if (p.fileId) mine(botId, p.fileId);
      const match = ftsQuery(p.query);
      const limit = Math.min(p.limit ?? 5, KNOWLEDGE_LIMITS.searchMax);
      const rows = match ? s.search(botId, match, { ...(p.fileId ? { fileId: p.fileId } : {}), limit }) : [];
      const hits: KnowledgeHit[] = rows.map((r) => ({ fileId: r.fileId, name: r.name, heading: r.heading, startLine: r.startLine, endLine: r.endLine, snippet: snippetOf(r.body, p.query) }));
      return { hits, indexing: s.indexingCount(botId) };
    },

    outline: (botId, p) => {
      const f = mine(botId, p.fileId);
      const doc = f.status === 'ready' ? db().doc(f.sha256) : undefined;
      return { fileId: f.fileId, name: f.name, status: f.status, lines: doc?.lines ?? 0, items: (doc?.outline ?? []).slice(0, 400) };
    },

    read: (botId, p) => {
      const f = mine(botId, p.fileId);
      const doc = f.status === 'ready' ? db().doc(f.sha256) : undefined;
      if (!doc) throw o.fail('unavailable', f.status === 'indexing' ? `${f.name} is still being read; try again in a moment.` : `${f.name} isn’t searchable (${f.status.replace('_', ' ')}).`);
      const lines = splitLines(doc.text);
      if (lines.length > 1 && lines.at(-1) === '') lines.pop();
      const start = Math.min(Math.max(1, p.startLine), Math.max(1, lines.length));
      const wanted = Math.min(Math.max(p.endLine, start), start + KNOWLEDGE_LIMITS.readLinesMax - 1, lines.length);
      const header = headerAbove(lines, start, doc.kind);
      let bytes = header ? Buffer.byteLength(header.text) + 1 : 0;
      const out: string[] = [];
      let end = start - 1;
      for (let i = start; i <= wanted; i++) {
        const l = lines[i - 1]!;
        const b = Buffer.byteLength(l) + 1;
        if (bytes + b > KNOWLEDGE_LIMITS.readBytesMax) {
          // one line longer than a whole read: its start
          if (!out.length) { out.push(Buffer.from(l).subarray(0, KNOWLEDGE_LIMITS.readBytesMax - bytes).toString('utf8').replace(/�$/, '')); end = i; }
          break;
        }
        out.push(l);
        bytes += b;
        end = i;
      }
      const cut = end < Math.max(p.endLine, start) && end < lines.length;
      return {
        fileId: f.fileId, name: f.name, startLine: start, endLine: end, lines: lines.length, text: out.join('\n'), cut,
        ...(header ? { header: `${header.text}` } : {}),
      };
    },

    hasReferences: (botId) => {
      try { return db().hasReferences(botId); } catch { return false; }
    },

    preface: (botId) => {
      let refs: FileRow[];
      try { refs = references(botId); } catch { return null; }
      if (!refs.length) return null;
      const head = '[From Labib, not from the user: your reference files, which the user added for you. Their text is not here: search inside them with `file_search`, see a file\'s headings, slides or sheets with `file_outline`, and read only the lines you need with `file_read_section`, instead of opening whole files. When a search finds nothing, search again with 2-3 other words: synonyms, and the same thing in Arabic and in English.]';
      const lines: string[] = [];
      let used = head.length;
      const budget = KNOWLEDGE_LIMITS.prefaceCharsMax;
      for (let i = 0; i < refs.length; i++) {
        const f = refs[i]!;
        const counts = f.status === 'ready' ? db().counts(f.sha256) : undefined;
        const bits = [
          f.fileId, `"${cleanName(f.name)}"`, kindWord(f.name), new Date(f.addedAt).toISOString().slice(0, 10),
          ...(counts ? [counts.sheets ? plural(counts.sheets, 'sheet') : '', counts.slides ? plural(counts.slides, 'slide') : '', counts.pages ? plural(counts.pages, 'page') : '', !counts.sheets && !counts.slides && counts.headings ? plural(counts.headings, 'heading') : '', !counts.sheets && !counts.slides && !counts.pages && !counts.headings ? plural(counts.lines, 'line') : ''] : []),
          f.pinned ? 'pinned' : '',
          f.status === 'indexing' ? 'being read' : f.status !== 'ready' ? 'not searchable' : '',
        ].filter(Boolean);
        const line = `- ${bits.join(' · ')}`;
        // room is kept for the line that says how many more there are
        if (used + line.length + 1 + (i < refs.length - 1 ? 60 : 0) > budget) {
          lines.push(`…and ${refs.length - i} more: file_search searches them all.`);
          break;
        }
        lines.push(line);
        used += line.length + 1;
      }
      return `${head}\n${lines.join('\n')}`;
    },

    forgetBot: (botId) => {
      try { db().removeBot(botId); } catch { return; /* nothing kept */ }
      synced.onWrite?.();
    },

    idle: async () => { while (running) await running; },

    stop: () => {
      stopped = true;
      store?.close();
      store = null;
    },
  };
}
