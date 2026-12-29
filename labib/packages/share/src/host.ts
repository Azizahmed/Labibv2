/**
 * Share links in the core (`CoreDeps.share`, apps/desktop/src/main/core/context.ts `ShareHost`), given by a cloud computer
 * alone (apps/headless `deps.ts`): a page a bot showed (`show_page`), published at the computer's own public address,
 * `<publicUrl>/p/<key>`, for anyone who has the link.
 *
 * Authority is the core's, from who it says calls (`ShareCaller`), never from what a bot writes:
 *  - a bot shares only a page shown in the chat it asks from (the page's file belongs to that thread, of the calling
 *    bot, and a `page` part of its bot messages carries it), and only once the person taps Share on the card the core
 *    shows there. The card says which page (its title, when it was shown, how it begins), and only the person whose bot
 *    it is may answer it: the computer's owner, or a full-access device of the bot's team member (`mayAllow`); anyone
 *    else's tap is refused and the card stays open. Who answered goes in the audit;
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
 * A dashboard (`createDashboard`, feedback 2026-12-29 #5) keeps no copy: its link draws it as it is each time it is opened
 * (`dashboardPage.ts`), and works no more once the dashboard is deleted.
 *
 * A link may ask for a password (`password.ts`; only its hash is kept): until the right one is typed the visitor sees a
 * page that asks for it, with nothing of what is behind it, not even its title. The right one gets the page as the answer
 * to that form (no cookie, so nothing stays in the visitor's browser); wrong ones are counted for the visitor and the link.
 *
 * The public route (`request`, the headless gateway's edge, before the gateway itself): `GET`/`HEAD /p/<43-char key>`
 * alone (and a protected link's `POST` with its password), everything about it in `document.ts`. Any other path under `/p/` is a plain "not available"; any path outside
 * it is not this route's, so nothing else of the computer opens to the public through here. Each visitor has a budget
 * of their own, checked first; only a request within it and with a well-formed key counts against the computer's, so
 * one visitor can't use up everyone's.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, appendFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { AGENT_SHARE, SHARE_KEY_RE, SHARE_LIMITS, type AgentSharePreview, type Dashboard, type MethodParams, type MethodResult, type SharedPage } from '@appubot/protocol';
import { BUSY, GONE, DONT_SHARE, SHARE, SHARE_ERRORS, TRIES, askShareText, isShare, langOf, type ShareErrorCode } from './strings';
import { LOCKED_HEADERS, PUBLIC_HEADERS, lockedDocument, messageDocument, pagePreview, publicDocument } from './document';
import { DASHBOARD_PAGE_HEADERS, boardOf, dashboardDocument } from './dashboardPage';
import { keepPassword, passwordFits, passwordIs, typedPassword, type KeptPassword } from './password';
import { AGENT_PAGE_HEADERS, agentCardOf, agentDocument, agentPackageHeaders, readerLang, type AgentCard } from './agentPage';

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
/** who answered a card in words (the core's `Answerer`; none from Telegram or a chat channel) */
export interface ShareAnswerer { role: 'owner' | 'full' | 'limited' | 'agent'; deviceId: string; member?: string }
interface AskHooks { allow?: (by: ShareAnswerer | undefined) => Error | null }

/** what the host needs of the core, as a structural type (the core's `CoreCtx` satisfies it) */
export interface ShareCore {
  paths: { dataDir: string };
  deps: { systemLanguage?: () => string | undefined; cloud?: { publicUrl: string } };
  log: { info(msg: string, ...a: unknown[]): void; warn(msg: string, ...a: unknown[]): void };
  s: {
    files: { getRecord(id: string): FileRec | undefined; setInPages(id: string, on: boolean): unknown };
    threads: {
      get(id: string): { botId: string } | undefined;
      messages(id: string, o?: { before?: number; limit?: number }): { role: string; parts: PagePartLike[]; createdAt: number }[];
    };
    bots: { get(id: string): { name: string; memberId?: string } | undefined };
    dashboard: { get(): Dashboard };
    agentBridge: {
      open(a: { botId: string; threadId: string }, q: { question: string; options: string[] }, timeoutSec: number, hooks?: AskHooks): Promise<{ answer: string; by?: ShareAnswerer } | null>;
    };
  };
}

export interface ShareHostOptions {
  /** the core's own error (`RpcError`), so the gateway answers with the code (a person's notice says it by the code) */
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
  /** the agent it came from; '' for a dashboard, which is nobody's */
  botId: string;
  threadId?: string;
  pageId: string;
  bytes: number;
  views: number;
  createdAt: number;
  expiresAt: number;
  /** the person's language when they allowed it: the footer's */
  lang?: 'en' | 'ar';
  /** LABIB: an agent the person shared (`createAgent`): its page's card; its package is `agents/<id>.zip` */
  kind?: 'agent' | 'dashboard';
  agent?: AgentCard;
  /** the package's file name, as the download names it */
  slug?: string;
  /** LABIB: a dashboard's link: which one */
  boardId?: string;
  /** LABIB: a protected link: its password's hash */
  pw?: KeptPassword;
}

export interface ShareHostApi {
  create(p: MethodParams<'agent.share.create'>, who: ShareCaller): Promise<MethodResult<'agent.share.create'>>;
  /** an agent the person shares (the core packed it and checked it is theirs): its link, made or refreshed */
  createAgent(p: { botId: string; days?: number; pkg: Buffer; preview: AgentSharePreview; slug: string }, who: ShareCaller): SharedPage;
  /** a page the person shares from the rail's Pages: its link, made or the live one */
  createPage(p: MethodParams<'shares.createPage'>, who: ShareCaller): SharedPage;
  /** a dashboard the computer's owner shares: its link, made or the live one */
  createDashboard(p: MethodParams<'shares.createDashboard'>, who: ShareCaller): SharedPage;
  /** a live link's password, set, changed or taken away */
  setPassword(p: MethodParams<'shares.setPassword'>, who: ShareCaller): SharedPage;
  /** what a link shows was deleted: its link stops (these pages', this dashboard's) */
  dropped(o: { pageIds?: readonly string[]; boardId?: string }): void;
  /** the pages with a live link, by file id */
  sharedPageIds(): string[];
  list(who: ShareCaller): MethodResult<'shares.list'>;
  revoke(p: MethodParams<'shares.revoke'>, who: ShareCaller): MethodResult<'shares.revoke'>;
  /** the public route: true when the request was this route's (answered here) */
  request(req: IncomingMessage, res: ServerResponse): boolean;
  stop(): void;
}

/** a new link's key: 32 random bytes (256 bits), base64url, 43 characters */
export const newShareKey = (): string => randomBytes(32).toString('base64url');
const newShareId = (): string => `shr_${randomBytes(9).toString('base64url')}`;

/** Rotate `audit.jsonl` once it exceeds 5 MB, keeping at most 10 gzipped archives (`.1.gz` … `.10.gz`). */
export const SHARE_AUDIT_MAX_BYTES = 5 * 1024 * 1024;
export const SHARE_AUDIT_MAX_ROTATED = 10;

export function rotateShareAudit(file: string, maxBytes = SHARE_AUDIT_MAX_BYTES, maxFiles = SHARE_AUDIT_MAX_ROTATED): boolean {
  if (!existsSync(file)) return false;
  let size = 0;
  try { size = statSync(file).size; } catch { return false; }
  if (size <= maxBytes) return false;
  try { rmSync(`${file}.${maxFiles}.gz`, { force: true }); } catch { /* ignore */ }
  for (let i = maxFiles - 1; i >= 1; i--) {
    const src = `${file}.${i}.gz`;
    if (existsSync(src)) renameSync(src, `${file}.${i + 1}.gz`);
  }
  const gz = gzipSync(readFileSync(file));
  const tmp = `${file}.1.gz.${process.pid}.tmp`;
  writeFileSync(tmp, gz, { mode: 0o600 });
  renameSync(tmp, `${file}.1.gz`);
  try { chmodSync(`${file}.1.gz`, 0o600); } catch { /* not every fs keeps modes */ }
  rmSync(file, { force: true });
  return true;
}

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
  /** a refusal a person meets: its code says it in their language (@labib/ui serverWords) */
  const refuse = (code: ShareErrorCode): Error => fail(code, SHARE_ERRORS[code].en);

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
  const audit = (event: 'shared' | 'declined' | 'unanswered' | 'revoked' | 'expired' | 'password', f: Record<string, unknown>) => {
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      rotateShareAudit(auditFile);
      appendFileSync(auditFile, `${JSON.stringify({ at: new Date(now()).toISOString(), event, ...f })}\n`, { mode: 0o600 });
    } catch (e) {
      core.log.warn(`share: the audit could not be written: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const pageFile = (id: string) => join(pagesDir, `${id}.html`);
  const agentsDir = join(dir, 'agents');
  const agentFile = (id: string) => join(agentsDir, `${id}.zip`);
  const drop = (s: Kept) => {
    try { rmSync(pageFile(s.id), { force: true }); } catch { /* gone */ }
    try { rmSync(agentFile(s.id), { force: true }); } catch { /* gone */ }
  };

  /** a dashboard's own name now, or nothing once it is gone (deleted here, or on the person's other computer) */
  const boardName = (s: Kept): string | undefined => {
    try { return s.boardId ? boardOf(core.s.dashboard.get(), s.boardId)?.board.name : undefined; } catch { return s.title; }
  };
  const live = (s: Kept): boolean => s.expiresAt > now() && (s.kind !== 'dashboard' || boardName(s) !== undefined);

  /** expired links leave (their page file with them), and those of a dashboard that is gone */
  const sweep = () => {
    const gone = shares.filter((s) => !live(s));
    if (!gone.length) return;
    shares = shares.filter((s) => !gone.includes(s));
    for (const s of gone) { drop(s); audit('expired', { id: s.id, botId: s.botId }); }
    save();
  };
  sweep();
  const timer = setInterval(sweep, SWEEP_MS);
  timer.unref?.();

  const publicBase = (): string => (core.deps.cloud?.publicUrl ?? '').replace(/\/+$/, '');
  const view = (s: Kept): SharedPage => {
    const bot = s.botId ? core.s.bots.get(s.botId) : undefined;
    return {
      id: s.id, kind: s.kind ?? 'page', title: boardName(s) ?? s.title, url: `${publicBase()}${SHARE_PATH}${s.key}`, ...(s.botId ? { botId: s.botId } : {}), ...(bot ? { botName: bot.name } : {}),
      ...(s.threadId ? { threadId: s.threadId } : {}), ...(s.pageId ? { pageId: s.pageId } : {}), ...(s.boardId ? { boardId: s.boardId } : {}), ...(s.pw ? { password: true } : {}), bytes: s.bytes, views: s.views, createdAt: s.createdAt, expiresAt: s.expiresAt,
    };
  };

  /** the links a caller may see: a bot its own, a team member their own bots', the person every one */
  const visible = (who: ShareCaller): Kept[] => {
    const all = shares.filter(live);
    if (who.role === 'agent') {
      if (!who.agent) throw fail('forbidden', 'No agent session.');
      return all.filter((s) => s.botId === who.agent!.botId);
    }
    if (who.role === 'limited') throw refuse('share_forbidden');
    if (who.member) return all.filter((s) => !!s.botId && core.s.bots.get(s.botId)?.memberId === who.member);
    return all;
  };

  /** when this bot showed that page in that chat (its message's time), or undefined when it didn't */
  const shownAt = (threadId: string, pageId: string): number | undefined => {
    try {
      return core.s.threads.messages(threadId, { limit: 5000 }).find((m) => m.role === 'agent' && m.parts.some((p) => p.type === 'page' && p.file?.id === pageId))?.createdAt;
    } catch { return undefined; }
  };

  /**
   * Who may tap Share for this bot: the computer's owner, or a full-access device of the person the bot is (a team
   * member's bot: that member's; anyone else's: the owner's own, no member). Never a limited device, a bot, another
   * member, nor an answer with no device (Telegram, a chat channel).
   */
  const mayAllow = (botId: string) => (by: ShareAnswerer | undefined): Error | null => {
    if (!by) return refuse('share_answer_forbidden');
    if (by.role === 'owner') return null;
    if (by.role !== 'full') return refuse('share_answer_forbidden');
    const member = core.s.bots.get(botId)?.memberId;
    return (by.member ?? undefined) === (member ?? undefined) ? null : refuse('share_answer_forbidden');
  };

  async function create(p: MethodParams<'agent.share.create'>, who: ShareCaller): Promise<MethodResult<'agent.share.create'>> {
    if (who.role !== 'agent' || !who.agent) throw fail('forbidden', 'Only a bot shares a page it showed, and the person allows it.');
    const a = who.agent;
    if (!publicBase()) throw fail('unavailable', 'This computer doesn’t know its public address yet. Try again in a minute.');
    // its own page, shown in this very chat (where the card asks): never one another bot showed, one from another of its
    // chats the person isn't looking at, nor a file the person uploaded
    const rec = core.s.files.getRecord(p.pageId);
    const owner = rec?.threadId ? core.s.threads.get(rec.threadId)?.botId : undefined;
    const at = rec?.threadId === a.threadId && owner === a.botId ? shownAt(a.threadId, p.pageId) : undefined;
    if (!rec || rec.mimeType !== 'text/html' || at === undefined || !existsSync(rec.storedPath)) {
      throw fail('not_found', `No page ${p.pageId} that you showed in this chat. Show it here with show_page first, and pass the page_id it answered.`);
    }
    sweep();
    // the same page already shared by this bot: its link, with nothing new to allow
    const already = shares.find((s) => !!s.pageId && s.pageId === p.pageId && s.botId === a.botId);
    if (already) { core.s.files.setInPages(p.pageId, true); return { status: 'shared', share: view(already) }; }
    if (shares.length >= SHARE_LIMITS.liveMax) throw fail('limit', `This computer already has ${SHARE_LIMITS.liveMax} shared pages. Ask the person to revoke some in Settings › Shared pages.`);
    const bytes = statSync(rec.storedPath).size;
    if (bytes > SHARE_LIMITS.pageBytesMax) throw fail('too_large', `The page is ${Math.ceil(bytes / 1000)} KB; a shared page may be ${SHARE_LIMITS.pageBytesMax / 1_000_000} MB at most (smaller pictures help).`);
    const days = p.days ?? SHARE_LIMITS.daysDefault;
    const title = (rec.caption || rec.name).trim().slice(0, 120) || 'Page';
    const lang = langOf(core.deps.systemLanguage?.());
    const bot = core.s.bots.get(a.botId)?.name ?? 'The bot';
    const fields = { botId: a.botId, threadId: a.threadId, pageId: p.pageId, bytes, days };
    let preview = '';
    try { preview = pagePreview(readFileSync(rec.storedPath, 'utf8')); } catch { /* the card says the rest */ }
    const question = askShareText(lang, { bot, title, days, expiresAt: now() + days * DAY_MS, shownAt: at, ...(preview ? { preview } : {}) });
    const outcome = await core.s.agentBridge.open(a, { question, options: [DONT_SHARE[lang], SHARE[lang]] }, o.askTimeoutSec ?? 600, { allow: mayAllow(a.botId) });
    if (outcome === null) { audit('unanswered', fields); return { status: 'unanswered' }; }
    // who answered (never their words): the role and device, and the member on a team's computer
    const by = outcome.by ? { role: outcome.by.role, device: outcome.by.deviceId, ...(outcome.by.member ? { member: outcome.by.member } : {}) } : undefined;
    // the core already refused anyone else's tap; checked again here, so a share never rests on that alone
    if (mayAllow(a.botId)(outcome.by)) { audit('declined', { ...fields, ...(by ? { by } : {}), refused: true }); return { status: 'declined' }; }
    if (!isShare(outcome.answer)) { audit('declined', { ...fields, ...(by ? { by } : {}) }); return { status: 'declined' }; }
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
    audit('shared', { id: s.id, ...fields, ...(by ? { by } : {}), expiresAt: new Date(s.expiresAt).toISOString() });
    core.s.files.setInPages(p.pageId, true); // a page anyone can open is managed in Pages, a visual answer too
    core.log.info(`share: ${s.id} shared by ${a.botId} until ${new Date(s.expiresAt).toISOString()}`);
    return { status: 'shared', share: view(s) };
  }

  /**
   * An agent the person shares from its panel: their click is the approval, so there is no card. The core packed it and
   * checked the agent is theirs; checked again here by who calls (never a bot, never a limited device; a team member
   * their own agents). The package is kept as it is now (a snapshot: later edits reach nobody who added it). The same
   * agent shared again keeps its link (the same address) with the agent as it is now and a new expiry.
   */
  function createAgent(p: { botId: string; days?: number; pkg: Buffer; preview: AgentSharePreview; slug: string }, who: ShareCaller): SharedPage {
    if (who.role !== 'owner' && who.role !== 'full') throw fail('forbidden', 'Only the person shares an agent, from its panel.');
    if (who.member && core.s.bots.get(p.botId)?.memberId !== who.member) throw fail('forbidden', 'Only the person whose agent this is can share it.');
    if (!publicBase()) throw fail('unavailable', 'This computer doesn’t know its public address yet. Try again in a minute.');
    if (p.pkg.length > AGENT_SHARE.packageBytesMax) throw fail('agent_share_too_large', 'The agent is too large to share.');
    sweep();
    const days = Math.min(Math.max(1, p.days ?? SHARE_LIMITS.daysDefault), SHARE_LIMITS.daysMax);
    const t = now();
    const lang = langOf(core.deps.systemLanguage?.());
    const already = shares.find((s) => s.kind === 'agent' && s.botId === p.botId);
    if (!already && shares.length >= SHARE_LIMITS.liveMax) throw fail('limit', `This computer already has ${SHARE_LIMITS.liveMax} shared links. Revoke some in Settings › Shared pages.`);
    const s: Kept = {
      ...(already ?? { id: newShareId(), key: newShareKey(), views: 0, createdAt: t }),
      kind: 'agent', title: p.preview.name.slice(0, 120) || 'Agent', botId: p.botId, pageId: '', bytes: p.pkg.length,
      expiresAt: t + days * DAY_MS, lang, agent: agentCardOf(p.preview), slug: p.slug,
    };
    delete s.threadId;
    mkdirSync(agentsDir, { recursive: true, mode: 0o700 });
    const tmp = `${agentFile(s.id)}.${process.pid}.tmp`;
    writeFileSync(tmp, p.pkg, { mode: 0o600 });
    renameSync(tmp, agentFile(s.id));
    shares = [...shares.filter((x) => x.id !== s.id), s];
    save();
    audit('shared', { id: s.id, kind: 'agent', botId: p.botId, bytes: s.bytes, days, by: { role: who.role, ...(who.member ? { member: who.member } : {}) }, ...(already ? { refreshed: true } : {}), expiresAt: new Date(s.expiresAt).toISOString() });
    core.log.info(`share: agent ${s.id} ${already ? 'refreshed' : 'shared'} for ${p.botId} until ${new Date(s.expiresAt).toISOString()}`);
    return view(s);
  }

  const checkPassword = (password: string | undefined): void => { if (password !== undefined && !passwordFits(password)) throw refuse('share_password'); };

  /** the link with this password from now on, or with none */
  function protect(s: Kept, password: string | null, who: ShareCaller): SharedPage {
    const next: Kept = { ...s };
    if (password === null) delete next.pw; else next.pw = keepPassword(password);
    shares = shares.map((x) => (x.id === s.id ? next : x));
    save();
    audit('password', { id: s.id, on: password !== null, by: { role: who.role, ...(who.member ? { member: who.member } : {}) } });
    return view(next);
  }

  function setPassword(p: MethodParams<'shares.setPassword'>, who: ShareCaller): MethodResult<'shares.setPassword'> {
    if (who.role !== 'owner' && who.role !== 'full') throw refuse('share_forbidden');
    checkPassword(p.password ?? undefined);
    const s = visible(who).find((x) => x.id === p.id);
    if (!s) throw refuse('share_not_found');
    // an agent's link is read by Labib itself (`bots.share.preview`), which has nowhere to type a password
    if (s.kind === 'agent') throw fail('invalid_params', 'An agent’s link takes no password.');
    return protect(s, p.password, who);
  }

  /**
   * One dashboard (feedback 2026-12-29 #5). The board is the whole computer's, so only its owner puts it in public, not a
   * team member. No copy is kept: a visitor gets it as it is then. The same dashboard again: its live link.
   */
  function createDashboard(p: MethodParams<'shares.createDashboard'>, who: ShareCaller): SharedPage {
    if (who.role !== 'owner' && who.role !== 'full') throw fail('forbidden', 'Only the person shares a dashboard.');
    if (who.member) throw refuse('share_dashboard_owner');
    if (!publicBase()) throw fail('unavailable', 'This computer doesn’t know its public address yet. Try again in a minute.');
    checkPassword(p.password);
    const found = boardOf(core.s.dashboard.get(), p.boardId);
    if (!found) throw refuse('share_not_found');
    sweep();
    const already = shares.find((s) => s.kind === 'dashboard' && s.boardId === p.boardId);
    if (already) return p.password ? protect(already, p.password, who) : view(already);
    if (shares.length >= SHARE_LIMITS.liveMax) throw fail('limit', `This computer already has ${SHARE_LIMITS.liveMax} shared links. Revoke some in Settings › Shared pages.`);
    const days = Math.min(Math.max(1, p.days ?? SHARE_LIMITS.daysDefault), SHARE_LIMITS.daysMax);
    const t = now();
    const s: Kept = {
      id: newShareId(), key: newShareKey(), kind: 'dashboard', boardId: p.boardId, title: found.board.name.slice(0, 120), botId: '', pageId: '', bytes: 0, views: 0,
      createdAt: t, expiresAt: t + days * DAY_MS, lang: langOf(core.deps.systemLanguage?.()), ...(p.password ? { pw: keepPassword(p.password) } : {}),
    };
    shares = [...shares, s];
    save();
    audit('shared', { id: s.id, kind: 'dashboard', boardId: p.boardId, days, ...(s.pw ? { password: true } : {}), by: { role: who.role }, expiresAt: new Date(s.expiresAt).toISOString() });
    core.log.info(`share: dashboard ${s.id} shared until ${new Date(s.expiresAt).toISOString()}`);
    return view(s);
  }

  function dropped(o: { pageIds?: readonly string[]; boardId?: string }): void {
    const pages = new Set(o.pageIds ?? []);
    const gone = shares.filter((s) => (!s.kind && pages.has(s.pageId)) || (!!o.boardId && s.boardId === o.boardId));
    if (!gone.length) return;
    shares = shares.filter((s) => !gone.includes(s));
    for (const s of gone) { drop(s); audit('revoked', { id: s.id, botId: s.botId, by: 'deleted' }); }
    save();
  }

  /**
   * A page the person shares from the rail's Pages (owner feedback, 2026-12-19 #4): their click is the approval, as an
   * agent's share is, so there is no card. Checked by who calls (never a bot, never a limited device; a team member
   * only their own bots' pages), and only a page a bot showed in one of its chats, never a file someone uploaded. The
   * same page shared again keeps its live link.
   */
  function createPage(p: MethodParams<'shares.createPage'>, who: ShareCaller): MethodResult<'shares.createPage'> {
    if (who.role !== 'owner' && who.role !== 'full') throw fail('forbidden', 'Only the person shares a page from Pages.');
    if (!publicBase()) throw fail('unavailable', 'This computer doesn’t know its public address yet. Try again in a minute.');
    checkPassword(p.password);
    const rec = core.s.files.getRecord(p.pageId);
    const botId = rec?.threadId ? core.s.threads.get(rec.threadId)?.botId : undefined;
    const at = rec?.threadId && botId ? shownAt(rec.threadId, p.pageId) : undefined;
    if (!rec || !botId || rec.mimeType !== 'text/html' || at === undefined || !existsSync(rec.storedPath)) throw refuse('share_not_found');
    if (who.member && core.s.bots.get(botId)?.memberId !== who.member) throw refuse('share_not_found');
    sweep();
    const already = shares.find((s) => !s.kind && s.pageId === p.pageId);
    if (already) { core.s.files.setInPages(p.pageId, true); return p.password ? protect(already, p.password, who) : view(already); }
    if (shares.length >= SHARE_LIMITS.liveMax) throw fail('limit', `This computer already has ${SHARE_LIMITS.liveMax} shared links. Revoke some in Settings › Shared pages.`);
    const bytes = statSync(rec.storedPath).size;
    if (bytes > SHARE_LIMITS.pageBytesMax) throw fail('too_large', `The page is ${Math.ceil(bytes / 1000)} KB; a shared page may be ${SHARE_LIMITS.pageBytesMax / 1_000_000} MB at most.`);
    const days = Math.min(Math.max(1, p.days ?? SHARE_LIMITS.daysDefault), SHARE_LIMITS.daysMax);
    const html = readFileSync(rec.storedPath, 'utf8');
    const t = now();
    const s: Kept = {
      id: newShareId(), key: newShareKey(), title: (rec.caption || rec.name).trim().slice(0, 120) || 'Page', botId, threadId: rec.threadId,
      pageId: p.pageId, bytes: Buffer.byteLength(html), views: 0, createdAt: t, expiresAt: t + days * DAY_MS, lang: langOf(core.deps.systemLanguage?.()),
      ...(p.password ? { pw: keepPassword(p.password) } : {}),
    };
    mkdirSync(pagesDir, { recursive: true, mode: 0o700 });
    writePrivate(pageFile(s.id), html);
    shares = [...shares, s];
    save();
    audit('shared', { id: s.id, botId, threadId: rec.threadId, pageId: p.pageId, bytes: s.bytes, days, ...(s.pw ? { password: true } : {}), by: { role: who.role, ...(who.member ? { member: who.member } : {}) }, expiresAt: new Date(s.expiresAt).toISOString() });
    core.s.files.setInPages(p.pageId, true);
    core.log.info(`share: ${s.id} shared from Pages until ${new Date(s.expiresAt).toISOString()}`);
    return view(s);
  }

  function revoke(p: MethodParams<'shares.revoke'>, who: ShareCaller): MethodResult<'shares.revoke'> {
    const s = visible(who).find((x) => x.id === p.id);
    // another bot's (or member's) link is as unknown to the caller as one that never was
    if (!s) throw who.role === 'agent' ? fail('not_found', `No shared page ${p.id} of yours.`) : refuse('share_not_found');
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
  const triesOfVisitor = new PerMinute(SHARE_LIMITS.passwordTriesPerVisitor, now);
  const triesOfLink = new PerMinute(SHARE_LIMITS.passwordTriesPerLink, now);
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
    // the path exactly as sent, never resolved: `/p/../control/status` stays this route's (a 404), and no `..` or
    // encoding under /p/ reaches anything else of the computer
    const path = (req.url ?? '/').split('?')[0]!.split('#')[0]!;
    if (path !== '/p' && !path.startsWith(SHARE_PATH)) return false;
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST') {
      answer(req, res, 405, messageDocument(GONE), { allow: 'GET, HEAD' });
      return true;
    }
    const ip = o.clientIp?.(req) ?? req.socket?.remoteAddress ?? 'unknown';
    const busy = () => { answer(req, res, 429, messageDocument(BUSY), { 'retry-after': '60' }); return true; };
    // the visitor's own budget first: one address past it is refused alone, and charges nobody else's
    if (!perVisitor.hit(ip)) return busy();
    const key = path.slice(SHARE_PATH.length);
    if (!SHARE_KEY_RE.test(key)) { answer(req, res, 404, messageDocument(GONE)); return true; }
    // then the computer's, for well-formed keys alone (what reads the links)
    if (!perComputer.hit('all')) return busy();
    const s = findByKey(key);
    // LABIB: a shared agent: its own page in the reader's language, or its package (`?get=package`, what the app fetches)
    if (s?.kind === 'agent' && req.method !== 'POST') return agentRequest(req, res, s);
    if (req.method === 'POST') {
      // only a protected link takes a post: its password, and the page is the answer
      if (!s?.pw) { req.resume(); answer(req, res, s ? 405 : 404, messageDocument(GONE), s ? { allow: 'GET, HEAD' } : {}); return true; }
      void unlock(req, res, s, ip);
      return true;
    }
    if (s?.pw) { answer(req, res, 200, lockedDocument(), LOCKED_HEADERS); return true; }
    show(req, res, s);
    return true;
  }

  async function unlock(req: IncomingMessage, res: ServerResponse, s: Kept, ip: string): Promise<void> {
    const tooMany = () => answer(req, res, 429, messageDocument(TRIES), { 'retry-after': '60' });
    // counted before the password is looked at, so guesses sent together don't slip past
    if (!triesOfVisitor.hit(`${s.id} ${ip}`) || !triesOfLink.hit(s.id)) { req.resume(); tooMany(); return; }
    const typed = await typedPassword(req);
    const right = typed !== null && typed !== '' && await passwordIs(s.pw!, typed);
    if (res.destroyed) return;
    // the link as it is by now: revoked, or its password changed, while this one was read
    const still = shares.find((x) => x.id === s.id);
    if (!still || still.pw?.hash !== s.pw!.hash) { answer(req, res, 404, messageDocument(GONE)); return; }
    if (!right) { answer(req, res, 403, lockedDocument(true), LOCKED_HEADERS); return; }
    show(req, res, still);
  }

  /** the page behind the link, or "not available" */
  function show(req: IncomingMessage, res: ServerResponse, s: Kept | undefined): void {
    let html: string | null = null;
    const lang = s?.lang ?? 'en';
    if (s?.kind === 'dashboard') {
      try {
        const found = boardOf(core.s.dashboard.get(), s.boardId!);
        html = found ? dashboardDocument(found.board, found.cards, { lang, picture: pictureOf }) : null;
      } catch (e) { core.log.warn(`share: ${s.id} could not be drawn: ${e instanceof Error ? e.message : String(e)}`); }
    } else if (s) {
      try { html = publicDocument(readFileSync(pageFile(s.id), 'utf8'), s.title, lang); } catch { html = null; }
    }
    if (!s || html === null) { answer(req, res, 404, messageDocument(GONE)); return; }
    if (req.method !== 'HEAD') { s.views++; viewsDirty = true; }
    answer(req, res, 200, html, s.kind === 'dashboard' ? DASHBOARD_PAGE_HEADERS : {});
  }

  /** a picture the computer keeps, for a dashboard's page */
  function pictureOf(fileId: string): { mimeType: string; bytes: Buffer } | null {
    const rec = core.s.files.getRecord(fileId);
    if (!rec) return null;
    try { return { mimeType: rec.mimeType, bytes: readFileSync(rec.storedPath) }; } catch { return null; }
  }

  function agentRequest(req: IncomingMessage, res: ServerResponse, s: Kept): boolean {
    const query = (req.url ?? '').split('#')[0]!.split('?')[1] ?? '';
    if (query === 'get=package') {
      let pkg: Buffer;
      try { pkg = readFileSync(agentFile(s.id)); } catch { answer(req, res, 404, messageDocument(GONE)); return true; }
      if (req.method === 'GET') { s.views++; viewsDirty = true; }
      res.writeHead(200, agentPackageHeaders(s.slug ?? 'agent', pkg.length));
      res.end(req.method === 'HEAD' ? undefined : pkg);
      return true;
    }
    if (!s.agent || !existsSync(agentFile(s.id))) { answer(req, res, 404, messageDocument(GONE)); return true; }
    if (req.method === 'GET') { s.views++; viewsDirty = true; }
    const accept = req.headers['accept-language'];
    const lang = readerLang(Array.isArray(accept) ? accept.join(',') : accept, s.lang ?? 'en');
    answer(req, res, 200, agentDocument(s.agent, { link: `${publicBase()}${SHARE_PATH}${s.key}`, lang, expiresAt: s.expiresAt }), AGENT_PAGE_HEADERS);
    return true;
  }

  return {
    create,
    createAgent,
    createPage,
    createDashboard,
    setPassword,
    dropped,
    sharedPageIds: () => shares.filter((s) => !s.kind && s.expiresAt > now()).map((s) => s.pageId),
    list: (who) => ({ items: visible(who).sort((a, b) => b.createdAt - a.createdAt).map(view), passwords: true }),
    revoke,
    request,
    stop: () => { clearInterval(timer); clearInterval(viewsTimer); if (viewsDirty) save(); },
  };
}
