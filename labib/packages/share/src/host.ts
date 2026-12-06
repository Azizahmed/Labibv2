/**
 * Share links in the core (`CoreDeps.share`, apps/desktop/src/main/core/context.ts `ShareHost`), given by a cloud computer
 * alone (apps/headless `deps.ts`): a page a bot showed (`show_page`), published at the computer's own public address,
 * `<publicUrl>/p/<key>`, for anyone who has the link.
 *
 * Authority is the core's, from who it says calls (`ShareCaller`), never from what a bot writes:
 *  - a bot shares only a page shown in one of its own chats (the page's file belongs to a thread of the calling bot,
 *    and a `page` part of that thread's bot messages carries it), and only once the person taps Share on the card the
 *    core shows in the chat (AgentBridgeService `ask`: only the person answers it, in every approval mode);
 *  - a bot lists and revokes its own links alone; another bot's link is "not found" to it;
 *  - the person's devices see and revoke every link (a team member's phone, those of their own bots).
 *
 * The data stays on the computer: `<dataDir>/labib-shares/` (0700) holds `shares.json` and a copy of each shared page
 * (`pages/<id>.html`), both 0600, read and written by the core's user only (agents run as another user and can't read
 * them). The copy is what is served: the chat's file can go and the link still shows what the person allowed, and a
 * revoke or an expiry deletes it. `audit.jsonl` (0600) has one line for every share, refusal, revoke and expiry: ids,
 * the bot, the chat, sizes and times; never the key (it is the link) and never the page or its title (they may hold
 * anything the person's bot wrote).
 *
 * The public route (`request`, the headless gateway's edge, before the gateway itself): `GET`/`HEAD /p/<43-char key>`
 * alone, everything about it in `document.ts`. Any other path under `/p/` is a plain "not available"; any path outside
 * it is not this route's, so nothing else of the computer opens to the public through here.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, appendFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { SHARE_KEY_RE, SHARE_LIMITS, type MethodParams, type MethodResult, type SharedPage } from '@appubot/protocol';
import { BUSY, GONE, DONT_SHARE, SHARE, askShareText, isShare, langOf } from './strings';
import { PUBLIC_HEADERS, messageDocument, publicDocument } from './document';

/** the folder in the computer's data folder */
export const SHARES_DIR = 'labib-shares';
/** the public route's prefix */
export const SHARE_PATH = '/p/';
const DAY_MS = 24 * 60 * 60 * 1000;
/** how often expired links are swept away (a visit to one is refused at once anyway) */
const SWEEP_MS = 60 * 60 * 1000;
/** visitors' addresses kept for the per-visitor limit before the oldest window is dropped */
const VISITORS_KEPT = 10_000;

/** who calls, as the core knows it (handlers.ts `taskCaller`) */
export interface ShareCaller {
  role: 'owner' | 'full' | 'limited' | 'agent';
  member?: string;
  agent?: { botId: string; threadId: string };
}

interface FileRec { mimeType: string; storedPath: string; threadId?: string; caption?: string; name: string }
interface PagePartLike { type: string; file?: { id: string } }

/** what the host needs of the core, as a structural type (the core's `CoreCtx` satisfies it) */
export interface ShareCore {
  paths: { dataDir: string };
  deps: { systemLanguage?: () => string | undefined; cloud?: { publicUrl: string } };
  log: { info(msg: string, ...a: unknown[]): void; warn(msg: string, ...a: unknown[]): void };
  s: {
    files: { getRecord(id: string): FileRec | undefined };
    threads: {
      get(id: string): { botId: string } | undefined;
      messages(id: string, o?: { before?: number; limit?: number }): { role: string; parts: PagePartLike[] }[];
    };
    bots: { get(id: string): { name: string; memberId?: string } | undefined };
    agentBridge: { ask(a: { botId: string; threadId: string }, question: string, options: string[], timeoutSec: number): Promise<{ answer: string | null }> };
  };
}

export interface ShareHostOptions {
  /** the core's own error (`RpcError`), so the gateway answers with the code */
  fail: (code: string, message: string) => Error;
  /** the visitor's address (behind the host's nginx: gateway.ts `forwardedAddress`) */
  clientIp?: (req: IncomingMessage) => string;
  now?: () => number;
  /** how long the card waits for the person (default 10 minutes) */
  askTimeoutSec?: number;
}

/** one link as kept (the key with it: Settings copies the link) */
interface Kept {
  id: string;
  key: string;
  title: string;
  botId: string;
  threadId?: string;
  pageId: string;
  bytes: number;
  views: number;
  createdAt: number;
  expiresAt: number;
  /** the person's language when they allowed it: the footer's */
  lang?: 'en' | 'ar';
}

export interface ShareHostApi {
  create(p: MethodParams<'agent.share.create'>, who: ShareCaller): Promise<MethodResult<'agent.share.create'>>;
  list(who: ShareCaller): MethodResult<'shares.list'>;
  revoke(p: MethodParams<'shares.revoke'>, who: ShareCaller): MethodResult<'shares.revoke'>;
  /** the public route: true when the request was this route's (answered here) */
  request(req: IncomingMessage, res: ServerResponse): boolean;
  stop(): void;
}

/** a new link's key: 32 random bytes (256 bits), base64url, 43 characters */
export const newShareKey = (): string => randomBytes(32).toString('base64url');
const newShareId = (): string => `shr_${randomBytes(9).toString('base64url')}`;

function writePrivate(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, file);
  try { chmodSync(file, 0o600); } catch { /* not every file system keeps modes */ }
}

/** a fixed one-minute window per key */
class PerMinute {
  private hits = new Map<string, { start: number; n: number }>();
  constructor(private max: number, private now: () => number) {}
  hit(key: string): boolean {
    const t = this.now();
    const w = this.hits.get(key);
    // a new window once a minute has gone (or the clock went back)
    if (!w || t - w.start >= 60_000 || t < w.start) {
      if (!w && this.hits.size >= VISITORS_KEPT) this.hits.delete(this.hits.keys().next().value!);
      this.hits.set(key, { start: t, n: 1 });
      return true;
    }
    w.n++;
    return w.n <= this.max;
  }
}

export function createShareHost(core: ShareCore, o: ShareHostOptions): ShareHostApi {
  const dir = join(core.paths.dataDir, SHARES_DIR);
  const pagesDir = join(dir, 'pages');
  const indexFile = join(dir, 'shares.json');
  const auditFile = join(dir, 'audit.jsonl');
  const now = o.now ?? Date.now;
  const fail = o.fail;

  const read = (): Kept[] => {
    try {
      const v = JSON.parse(readFileSync(indexFile, 'utf8')) as { shares?: Kept[] };
      return Array.isArray(v.shares) ? v.shares.filter((s) => typeof s.id === 'string' && SHARE_KEY_RE.test(s.key)) : [];
    } catch { return []; }
  };
  let shares = read();
  const save = () => {
    try {
      mkdirSync(pagesDir, { recursive: true, mode: 0o700 });
      writePrivate(indexFile, JSON.stringify({ shares }, null, 2));
    } catch (e) {
      core.log.warn(`share: couldn’t keep the links: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const audit = (event: 'shared' | 'declined' | 'unanswered' | 'revoked' | 'expired', f: Record<string, unknown>) => {
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      appendFileSync(auditFile, `${JSON.stringify({ at: new Date(now()).toISOString(), event, ...f })}\n`, { mode: 0o600 });
    } catch (e) {
      core.log.warn(`share: the audit could not be written: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const pageFile = (id: string) => join(pagesDir, `${id}.html`);
  const drop = (s: Kept) => { try { rmSync(pageFile(s.id), { force: true }); } catch { /* gone */ } };

  /** expired links leave (their page file with them) */
  const sweep = () => {
    const t = now();
    const gone = shares.filter((s) => s.expiresAt <= t);
    if (!gone.length) return;
    shares = shares.filter((s) => s.expiresAt > t);
    for (const s of gone) { drop(s); audit('expired', { id: s.id, botId: s.botId }); }
    save();
  };
  sweep();
  const timer = setInterval(sweep, SWEEP_MS);
  timer.unref?.();

  const publicBase = (): string => (core.deps.cloud?.publicUrl ?? '').replace(/\/+$/, '');
  const view = (s: Kept): SharedPage => {
    const bot = core.s.bots.get(s.botId);
    return {
      id: s.id, title: s.title, url: `${publicBase()}${SHARE_PATH}${s.key}`, botId: s.botId, ...(bot ? { botName: bot.name } : {}),
      ...(s.threadId ? { threadId: s.threadId } : {}), bytes: s.bytes, views: s.views, createdAt: s.createdAt, expiresAt: s.expiresAt,
    };
  };

  /** the links a caller may see: a bot its own, a team member their own bots', the person every one */
  const visible = (who: ShareCaller): Kept[] => {
    const t = now();
    const live = shares.filter((s) => s.expiresAt > t);
    if (who.role === 'agent') {
      if (!who.agent) throw fail('forbidden', 'No agent session.');
      return live.filter((s) => s.botId === who.agent!.botId);
    }
    if (who.role === 'limited') throw fail('forbidden', 'Shared pages are the person’s own devices’.');
    if (who.member) return live.filter((s) => core.s.bots.get(s.botId)?.memberId === who.member);
    return live;
  };

  /** the page part this bot showed in that chat, carrying this file */
  const shownBy = (threadId: string, pageId: string): boolean => {
    try {
      return core.s.threads.messages(threadId, { limit: 5000 }).some((m) => m.role === 'agent' && m.parts.some((p) => p.type === 'page' && p.file?.id === pageId));
    } catch { return false; }
  };

  async function create(p: MethodParams<'agent.share.create'>, who: ShareCaller): Promise<MethodResult<'agent.share.create'>> {
    if (who.role !== 'agent' || !who.agent) throw fail('forbidden', 'Only a bot shares a page it showed, and the person allows it.');
    const a = who.agent;
    if (!publicBase()) throw fail('unavailable', 'This computer doesn’t know its public address yet. Try again in a minute.');
    // its own page: a page part of one of its own chats (never one another bot showed, nor a file the person uploaded)
    const rec = core.s.files.getRecord(p.pageId);
    const owner = rec?.threadId ? core.s.threads.get(rec.threadId)?.botId : undefined;
    if (!rec || rec.mimeType !== 'text/html' || !rec.threadId || owner !== a.botId || !shownBy(rec.threadId, p.pageId) || !existsSync(rec.storedPath)) {
      throw fail('not_found', `No page ${p.pageId} that you showed. Show it with show_page first, and pass the page_id it answered.`);
    }
    sweep();
    // the same page already shared by this bot: its link, with nothing new to allow
    const already = shares.find((s) => s.pageId === p.pageId && s.botId === a.botId);
    if (already) return { status: 'shared', share: view(already) };
    if (shares.length >= SHARE_LIMITS.liveMax) throw fail('limit', `This computer already has ${SHARE_LIMITS.liveMax} shared pages. Ask the person to revoke some in Settings › Shared pages.`);
    const bytes = statSync(rec.storedPath).size;
    if (bytes > SHARE_LIMITS.pageBytesMax) throw fail('too_large', `The page is ${Math.ceil(bytes / 1000)} KB; a shared page may be ${SHARE_LIMITS.pageBytesMax / 1_000_000} MB at most (smaller pictures help).`);
    const days = p.days ?? SHARE_LIMITS.daysDefault;
    const title = (rec.caption || rec.name).trim().slice(0, 120) || 'Page';
    const lang = langOf(core.deps.systemLanguage?.());
    const bot = core.s.bots.get(a.botId)?.name ?? 'The bot';
    const fields = { botId: a.botId, threadId: a.threadId, pageId: p.pageId, bytes, days };
    const { answer } = await core.s.agentBridge.ask(a, askShareText(lang, { bot, title, days, expiresAt: now() + days * DAY_MS }), [DONT_SHARE[lang], SHARE[lang]], o.askTimeoutSec ?? 600);
    if (answer === null) { audit('unanswered', fields); return { status: 'unanswered' }; }
    if (!isShare(answer)) { audit('declined', fields); return { status: 'declined' }; }
    // the person allowed it: checked again, since the card waited (another link may have filled the last place)
    sweep();
    if (shares.length >= SHARE_LIMITS.liveMax) throw fail('limit', `This computer already has ${SHARE_LIMITS.liveMax} shared pages.`);
    const html = readFileSync(rec.storedPath, 'utf8');
    const t = now();
    const s: Kept = { id: newShareId(), key: newShareKey(), title, botId: a.botId, threadId: rec.threadId, pageId: p.pageId, bytes: Buffer.byteLength(html), views: 0, createdAt: t, expiresAt: t + days * DAY_MS, lang };
    mkdirSync(pagesDir, { recursive: true, mode: 0o700 });
    writePrivate(pageFile(s.id), html);
    shares = [...shares, s];
    save();
    audit('shared', { id: s.id, ...fields, expiresAt: new Date(s.expiresAt).toISOString() });
    core.log.info(`share: ${s.id} shared by ${a.botId} until ${new Date(s.expiresAt).toISOString()}`);
    return { status: 'shared', share: view(s) };
  }

  function revoke(p: MethodParams<'shares.revoke'>, who: ShareCaller): MethodResult<'shares.revoke'> {
    const s = visible(who).find((x) => x.id === p.id);
    // another bot's (or member's) link is as unknown to the caller as one that never was
    if (!s) throw fail('not_found', `No shared page ${p.id}${who.role === 'agent' ? ' of yours' : ''}.`);
    shares = shares.filter((x) => x.id !== s.id);
    drop(s);
    save();
    audit('revoked', { id: s.id, botId: s.botId, by: who.role, ...(who.member ? { member: who.member } : {}), ...(who.agent ? { byBot: who.agent.botId } : {}) });
    core.log.info(`share: ${s.id} revoked by ${who.role === 'agent' ? `bot ${who.agent?.botId}` : who.role}`);
    return { ok: true };
  }

  /* ------------------------------------------------------------ the public route */

  const perVisitor = new PerMinute(SHARE_LIMITS.viewsPerMinutePerVisitor, now);
  const perComputer = new PerMinute(SHARE_LIMITS.viewsPerMinutePerComputer, now);
  let viewsDirty = false;
  const viewsTimer = setInterval(() => { if (viewsDirty) { viewsDirty = false; save(); } }, 60_000);
  viewsTimer.unref?.();

  const answer = (req: IncomingMessage, res: ServerResponse, status: number, body: string, extra: Record<string, string> = {}) => {
    const buf = Buffer.from(body, 'utf8');
    res.writeHead(status, { ...PUBLIC_HEADERS, 'content-length': String(buf.byteLength), ...extra });
    res.end(req.method === 'HEAD' ? undefined : buf);
  };
  const findByKey = (key: string): Kept | undefined => {
    const want = Buffer.from(key);
    const t = now();
    // every live link compared in constant time, so a timing says nothing of how much of a key was right
    let hit: Kept | undefined;
    for (const s of shares) {
      const k = Buffer.from(s.key);
      if (k.length === want.length && timingSafeEqual(k, want) && s.expiresAt > t) hit = s;
    }
    return hit;
  };

  function request(req: IncomingMessage, res: ServerResponse): boolean {
    let path: string;
    try { path = new URL(req.url ?? '/', 'http://computer').pathname; } catch { return false; }
    if (path !== '/p' && !path.startsWith(SHARE_PATH)) return false;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      answer(req, res, 405, messageDocument(GONE), { allow: 'GET, HEAD' });
      return true;
    }
    const ip = o.clientIp?.(req) ?? req.socket?.remoteAddress ?? 'unknown';
    if (!perComputer.hit('all') || !perVisitor.hit(ip)) {
      answer(req, res, 429, messageDocument(BUSY), { 'retry-after': '60' });
      return true;
    }
    const key = path.slice(SHARE_PATH.length);
    const s = SHARE_KEY_RE.test(key) ? findByKey(key) : undefined;
    let html: string | null = null;
    if (s) { try { html = readFileSync(pageFile(s.id), 'utf8'); } catch { html = null; } }
    if (!s || html === null) {
      answer(req, res, 404, messageDocument(GONE));
      return true;
    }
    if (req.method === 'GET') { s.views++; viewsDirty = true; }
    answer(req, res, 200, publicDocument(html, s.title, s.lang ?? 'en'));
    return true;
  }

  return {
    create,
    list: (who) => ({ items: visible(who).sort((a, b) => b.createdAt - a.createdAt).map(view) }),
    revoke,
    request,
    stop: () => { clearInterval(timer); clearInterval(viewsTimer); if (viewsDirty) save(); },
  };
}
