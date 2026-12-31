/**
 * Apps on their own servers: the ones Composio has no sign-in for (or doesn't list at all) whose makers run an MCP
 * server of their own. The person signs in to the app itself, with their own account, in the browser (the standard
 * MCP sign-in, `mcpRemote.ts`); AppuBot keeps the tokens in apps.json and runs the app's tools for the bots through
 * the same three apps tools (`apps_search`, `apps_tool_schemas`, `apps_execute`), so a bot never sees a token and
 * needs nothing new. No Composio sign-in is needed for them.
 *
 * Their slugs end in `_direct` (protocol `isDirectApp`), their tools are `<SLUG>__<the server's tool name>`.
 * The list is ours: each address was checked against the live server (it answers, and says where to sign in).
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APPS_RETURN_PAGE, APPS_RETURN_PATH, DIRECT_APP_SUFFIX, type AppConnection, type AppToolkit, type MadeApp, type MethodParams } from '@appubot/protocol';
// LABIB: apps made in Jadawel (labib/packages/jadawel)
import {
  JADAWEL_ALIAS, JADAWEL_BUILD_TOOLS, JADAWEL_HOW, JADAWEL_LIST_TOOL, JADAWEL_LOGO, JADAWEL_NEEDS, JADAWEL_READ_ONLY, JADAWEL_SLUG, aboutJadawel, appFrom, appsFrom, isLoopback, jadawelMcpUrl, readFromJadawel, sentToJadawel, type JadawelApp,
} from '@labib/jadawel';
import type { CoreCtx } from '../context';
import { SignInUnsure, renewEarly, renewShared } from '../sync/shelf'; // LABIB: a sign-in two copies share
import type { JsonFile, StoredApps, StoredDirectApp } from '../store';
import { errMsg, RpcError } from '../util';
import { pkce } from './composioConnect';
import { openDirect, sealDirect } from './directSeal'; // LABIB: sign-ins sealed in the file
import { RemoteHttpError, RemoteRpcError, remoteMcp, type RemoteMcp, type RemoteSignIn, type RemoteTool } from './mcpRemote';

export interface DirectAppDef {
  slug: string;
  name: string;
  /** the app's own MCP server */
  url: string;
  /** `none`: it answers anyone (public documentation and the like) */
  auth: 'oauth' | 'none';
  description: string;
  categories: string[];
  /** the name its logo goes by */
  logo: string;
  /** the Composio app it stands in for (one Composio can't connect), so a bot asking for that one gets this one */
  insteadOf?: string;
  // LABIB: Jadawel (labib/packages/jadawel)
  /** another name bots and the ready agents know it by, which no Composio app has */
  alias?: string;
  /** what makes something in it: which tasks those are, their tools in order, and the way through */
  guide?: {
    about(task: string): 'named' | 'builds' | undefined; tools: readonly string[]; how: string;
    /** the tools nothing can be made without, and what the agent says when the person didn't allow them */
    needs: readonly string[]; readOnly: string;
  };
  /** what goes to a tool, and what an agent reads of its answer, where Labib adds something of its own (made.ts) */
  sent?(tool: string, args: Record<string, unknown>): Record<string, unknown>;
  read?(tool: string, answer: string): string;
  /** the app a tool's answer is about, shown as a card in the chat */
  card?(tool: string, answer: string): JadawelApp | undefined;
  /** the tool that lists the apps made in it, and the apps in its answer */
  made?: { tool: string; read(answer: string): MadeApp[] };
  /** looked at while someone has the Apps page open, so the page can say it can't be reached */
  watched?: boolean;
  /** its sign-in can come back through Labib's own site, so a cloud computer, the web and a phone can connect it too */
  anywhere?: boolean;
}

const app = (id: string, name: string, url: string, description: string, categories: string[], more: Partial<DirectAppDef> = {}): DirectAppDef =>
  ({ slug: `${id}${DIRECT_APP_SUFFIX}`, name, url, auth: 'oauth', description, categories, logo: id, ...more });

export const DIRECT_APPS: readonly DirectAppDef[] = [
  // LABIB: where the apps agents make live (invoices, customers…): labib/packages/jadawel
  {
    slug: JADAWEL_SLUG, name: 'Jadawel', url: jadawelMcpUrl(process.env.LABIB_JADAWEL_URL), auth: 'oauth', alias: JADAWEL_ALIAS, logo: JADAWEL_LOGO, watched: true, anywhere: true,
    description: 'The apps your agents make for you, with their tables: invoices, customers, bookings. They open in any browser.', categories: ['databases', 'productivity'],
    guide: { about: aboutJadawel, tools: JADAWEL_BUILD_TOOLS, how: JADAWEL_HOW, needs: JADAWEL_NEEDS, readOnly: JADAWEL_READ_ONLY }, card: appFrom, made: { tool: JADAWEL_LIST_TOOL, read: appsFrom }, sent: sentToJadawel, read: readFromJadawel,
  },
  app('paypal', 'PayPal', 'https://mcp.paypal.com/mcp', 'PayPal for a business: invoices, orders, refunds, disputes and shipment tracking.', ['payment-processing'], { insteadOf: 'paypal' }),
  app('wordpress', 'WordPress.com', 'https://public-api.wordpress.com/wpcom/v2/mcp/v1', 'Write and edit posts and pages on a WordPress.com site, and read its comments and traffic.', ['content-&-files', 'website-&-app-building'], { insteadOf: 'wordpress_com', logo: 'wordpress_com' }),
  app('helpscout', 'Help Scout', 'https://mcp.helpscout.net/mcp', 'Pull up support conversations, customer details and Docs articles from Help Scout.', ['customer-support', 'communication'], { insteadOf: 'help_scout', logo: 'help_scout' }),
  app('zapier', 'Zapier', 'https://mcp.zapier.com/api/mcp/mcp', 'Thousands of other apps, through the Zapier actions you choose to switch on.', ['productivity']),
  app('krisp', 'Krisp', 'https://mcp.krisp.ai/mcp', "What was said in your meetings: Krisp's notes, transcripts and to-dos.", ['transcription']),
  app('fastmail', 'Fastmail', 'https://api.fastmail.com/mcp', 'Search, read and send your Fastmail email, with its contacts and calendars.', ['email']),
  app('axiom', 'Axiom', 'https://mcp.axiom.co/mcp', 'Query logs, traces and metrics in Axiom, and look into its datasets.', ['server-monitoring', 'developer-tools']),
  app('upstash', 'Upstash', 'https://mcp.upstash.com/mcp', 'Work with your Upstash Redis databases, queues, workflows and vector search.', ['databases', 'developer-tools']),
  app('clerk', 'Clerk', 'https://mcp.clerk.com/mcp', 'Set up sign-in for an app and manage its users with Clerk, SDK snippets included.', ['security-&-identity-tools', 'developer-tools']),
  app('dodopayments', 'Dodo Payments', 'https://mcp.dodopayments.com/mcp', 'Take payments, manage subscriptions and issue refunds in Dodo Payments.', ['payment-processing']),
  app('morningstar', 'Morningstar', 'https://mcp.morningstar.com/mcp', "Morningstar's data and research on funds, stocks and other securities.", ['business-intelligence']),
  app('microsoftlearn', 'Microsoft Learn', 'https://learn.microsoft.com/api/mcp', 'Answers from the docs on learn.microsoft.com, with code samples for Azure, .NET and more.', ['developer-tools'], { auth: 'none', logo: 'microsoft' }),
  app('cloudflaredocs', 'Cloudflare Docs', 'https://docs.mcp.cloudflare.com/mcp', 'Look things up in the developer docs for Workers, R2, DNS and the rest of Cloudflare.', ['developer-tools'], { auth: 'none', logo: 'cloudflare' }),
];

/** a browser sign-in may sit open while the person finds their password */
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;
/** renew an access token this long before it runs out */
const REFRESH_EARLY_MS = 60_000;
/** how long an app's list of tools is kept before it is read again */
const TOOLS_TTL_MS = 6 * 60 * 60_000;
/** LABIB: how often a watched app is looked at while the Apps page is open, and one that didn't answer */
const LOOK_EVERY_MS = 60_000;
const LOOK_AGAIN_MS = 5_000;
/** LABIB: when no tool fits a task's words, this many are named so the bot can pick by name */
const NAMES_LISTED = 60;
/** tools named per task in a search, and the room their input schemas may take in one answer */
const SEARCH_TOOLS = 6;
const SCHEMAS_CHARS = 30_000;
const DESCRIPTION_CHARS = 300;
/** an answer over this is kept as a file in the bot's folder, with a preview here */
const INLINE_CHARS = 60_000;
const PREVIEW_CHARS = 2_000;
const ANSWERS_DIR = join('inbox', 'apps');
const ANSWERS_KEPT = 20;
/** words that say nothing about which tool a task needs */
const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'all', 'any', 'get', 'use', 'using', 'please', 'want', 'need', 'about', 'user', 'users', 'their', 'what', 'which', 'when', 'how']);

/** A tool as the bots name it. */
export function directToolSlug(slug: string, tool: string): string { return `${slug.toUpperCase()}__${tool}`; }

/** The meaningful words of a task. */
export function taskWords(text: string): string[] {
  // LABIB: letters of any script, so a task written in Arabic has words too
  return [...new Set(text.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w.length >= 3 && !STOP.has(w)))];
}

/** How well a tool fits a task: its name counts three times its description. */
export function toolScore(words: readonly string[], tool: RemoteTool, appWords: readonly string[]): number {
  const name = tool.name.toLowerCase();
  const about = (tool.description ?? '').toLowerCase();
  let score = 0;
  for (const w of words) {
    if (appWords.includes(w)) continue;
    if (name.includes(w)) score += 3;
    else if (about.includes(w)) score += 1;
  }
  return score;
}

interface SignIn { slug: string; verifier: string; at: RemoteSignIn; client: NonNullable<StoredDirectApp['client']>; timer: ReturnType<typeof setTimeout>; /** LABIB: another device's browser has the page */ onCaller?: boolean }

/**
 * LABIB: whether an address is one of Labib's own pages for a sign-in to come back to: this account's backend (the page
 * that hands it to the app on that device, or the web version's), or a web version run on this computer.
 */
export function isAppsReturn(uri: string, backends: readonly string[]): boolean {
  let u: URL;
  try { u = new URL(uri); } catch { return false; }
  if (u.username || u.password || u.hash || u.search) return false;
  if (u.pathname !== APPS_RETURN_PATH && u.pathname !== `/app${APPS_RETURN_PATH}`) return false;
  return isLoopback(u) || (u.protocol === 'https:' && backends.some((b) => { try { return new URL(b).origin === u.origin; } catch { return false; } }));
}

export class DirectApps {
  private api: RemoteMcp;
  private all: Map<string, DirectAppDef>;
  /** LABIB: those a cloud computer can connect by itself */
  private anywhere: Map<string, DirectAppDef>;
  /** browser sign-ins under way, by their `state` */
  private signIns = new Map<string, SignIn>();
  private tools = new Map<string, { at: number; list: RemoteTool[] }>();
  private listing = new Map<string, Promise<RemoteTool[]>>();
  private refreshing = new Map<string, Promise<string | undefined>>();

  // LABIB: the sealed sign-ins opened once, by their sealed text; the apps that didn't answer last time; when each was looked at
  private opened = new Map<string, ReturnType<typeof openDirect>>();
  private away = new Set<string>();
  /** the ones agents may only read in, as their last list of tools showed */
  private reading = new Set<string>();
  private lookedAt = new Map<string, number>();

  /**
   * `changed`: an app was connected, disconnected or its sign-in ended (the service tells the bots and the apps).
   * LABIB: `told`: only how an app is doing changed (it can't be reached, or can again): the windows are told.
   */
  constructor(private ctx: CoreCtx, private file: JsonFile<StoredApps>, private changed: () => void, private told: () => void = () => undefined) {
    // LABIB: a copy of Jadawel on this computer to try things on (`LABIB_JADAWEL_URL`) has its sign-in there too
    const loopback = DIRECT_APPS.some((d) => isLoopback(new URL(d.url)));
    this.api = ctx.deps.remoteMcp?.() ?? remoteMcp(ctx.deps.fetch ?? fetch, { loopback });
    this.all = new Map(DIRECT_APPS.map((d) => [d.slug, d]));
    this.anywhere = new Map(DIRECT_APPS.filter((d) => d.anywhere).map((d) => [d.slug, d]));
    this.sealPlain();
  }

  /** LABIB: sign-ins kept in the clear by an earlier version are sealed, and the file written at once without them. */
  private sealPlain(): void {
    const box = this.ctx.deps.secretBox;
    const direct = this.file.get().direct;
    if (!box || !direct || !Object.values(direct).some((a) => a.tokens || a.client?.clientSecret)) return;
    try {
      const next = Object.fromEntries(Object.entries(direct).map(([slug, a]) => [slug, a.tokens || a.client?.clientSecret ? sealDirect(openDirect(a, box).app, box) : a]));
      this.file.update((f) => ({ ...f, direct: next }));
      this.file.flush();
    } catch (e) { this.ctx.log.warn('apps: the saved sign-ins could not be sealed; kept as they were', errMsg(e)); }
  }

  /** LABIB: an app as kept, opened (the keychain is asked once for each sealed text). */
  private openKept(a: StoredDirectApp): ReturnType<typeof openDirect> {
    if (!a.sealed) return openDirect(a, undefined);
    let o = this.opened.get(a.sealed);
    if (!o) {
      o = openDirect(a, this.ctx.deps.secretBox);
      if (this.opened.size > 32) this.opened.clear();
      this.opened.set(a.sealed, o);
    }
    // what isn't secret is the file's as it is now
    const { sealed: _s, ...now } = a;
    return { locked: o.locked, app: { ...now, ...(o.app.tokens ? { tokens: o.app.tokens } : {}), ...(now.client && o.app.client?.clientSecret ? { client: { ...now.client, clientSecret: o.app.client.clientSecret } } : {}) } };
  }

  /** LABIB: every app's sign-in opened, as it goes to the person's other copy (composio.ts `synced`). */
  exported(): { slug: string; app: StoredDirectApp; locked: boolean }[] {
    return Object.entries(this.file.get().direct ?? {}).map(([slug, a]) => ({ slug, ...this.openKept(a) }));
  }

  /** LABIB: an app as the file keeps it. */
  toKeep(a: StoredDirectApp): StoredDirectApp { return sealDirect(a, this.ctx.deps.secretBox); }

  /**
   * An AppuBot Cloud computer has no browser of the person's for the sign-in to come back to: none there. LABIB: but those
   * whose sign-in comes back through Labib's site; and with one synced Labib, the ones connected on the person's computer
   * come here with their sign-in.
   */
  private get bySlug(): Map<string, DirectAppDef> { return this.ctx.deps.cloud && !this.ctx.s.sync ? this.anywhere : this.all; }

  /** Whether this computer connects apps on their own servers at all. */
  get offered(): boolean { return this.bySlug.size > 0; }

  has(slug: string): boolean { return this.bySlug.has(slug); }

  /** The app that stands in for a Composio one that can't be connected. */
  insteadOf(composioSlug: string): string | undefined {
    for (const d of this.bySlug.values()) if (d.insteadOf === composioSlug) return d.slug;
    return undefined;
  }

  toolkits(): AppToolkit[] {
    return [...this.bySlug.values()].map((d) => ({
      slug: d.slug, name: d.name, logo: d.logo.startsWith('data:') ? d.logo : `https://logos.composio.dev/api/${d.logo}`, // LABIB: or its own picture
      description: d.description, categories: d.categories, authKind: d.auth,
    }));
  }

  // LABIB: opened (`openKept`), and written sealed
  private stored(slug: string): StoredDirectApp | undefined {
    const a = this.file.get().direct?.[slug];
    return a && this.openKept(a).app;
  }

  /** LABIB: the app another name stands for (`jadawel`, as the ready agents call it). */
  aliased(name: string): string | undefined {
    for (const d of this.bySlug.values()) if (d.alias === name) return d.slug;
    return undefined;
  }

  private save(slug: string, next: StoredDirectApp | undefined): void {
    this.file.update((f) => {
      const { [slug]: _old, ...rest } = f.direct ?? {};
      return { ...f, direct: next ? { ...rest, [slug]: this.toKeep(next) } : rest };
    });
  }

  private usable(d: DirectAppDef, s: StoredDirectApp | undefined): boolean {
    return !!s && (s.open === true || d.auth === 'none' || (!!s.tokens && !s.expired));
  }

  /** The apps a bot could use now. */
  connectedSlugs(): string[] {
    return [...this.bySlug.values()].filter((d) => this.usable(d, this.stored(d.slug))).map((d) => d.slug);
  }

  connections(): AppConnection[] {
    const out: AppConnection[] = [];
    for (const d of this.bySlug.values()) {
      const s = this.stored(d.slug);
      // LABIB: a sign-in this computer's key doesn't open is one to make again
      const locked = !s?.tokens && !!this.file.get().direct?.[d.slug]?.sealed && this.openKept(this.file.get().direct![d.slug]!).locked;
      if (!s || !(s.open || d.auth === 'none' || s.tokens || locked)) continue;
      const works = this.usable(d, s);
      out.push({
        slug: d.slug, connectedAccountId: `direct:${d.slug}`, status: works ? 'ACTIVE' : 'EXPIRED',
        ...(s.account ? { label: s.account } : {}), ...(works && this.away.has(d.slug) ? { unreachable: true } : {}), ...(works && this.reading.has(d.slug) ? { readOnly: true } : {}), ...(s.hasPassword === undefined ? {} : { hasPassword: s.hasPassword }), // LABIB
      });
    }
    return out;
  }

  /** LABIB: the apps agents made (Jadawel's), the last changed first; none while it isn't connected. */
  async made(): Promise<MadeApp[]> {
    const d = [...this.bySlug.values()].find((x) => x.made && this.usable(x, this.stored(x.slug)));
    if (!d?.made) return [];
    const { tool, read } = d.made;
    const r = await this.withToken(d, (token) => this.api.callTool(d.url, token, tool, {}));
    try {
      if (!r.isError) return read(r.text);
    } catch { /* not a list: as one that failed */ }
    throw new RpcError('apps_unavailable', `${d.name}: it did not list its apps`);
  }

  /**
   * LABIB: someone is looking at the apps: the watched ones that are connected are asked whether they answer, behind the
   * list. The windows hear of it only when that changed.
   */
  look(): void {
    for (const d of this.bySlug.values()) {
      if (!d.watched || !this.usable(d, this.stored(d.slug))) continue;
      if (Date.now() - (this.lookedAt.get(d.slug) ?? 0) < (this.away.has(d.slug) ? LOOK_AGAIN_MS : LOOK_EVERY_MS)) continue;
      this.lookedAt.set(d.slug, Date.now());
      void this.withToken(d, (token) => this.api.ping(d.url, token))
        // what the person allows there may have changed since
        .then(() => (d.guide ? this.toolsOf(d.slug, true) : undefined)).catch(() => undefined);
    }
  }

  /** LABIB: the person let the agents only read in it: its list of tools lacks one that making something needs. */
  private readsOnly(d: DirectAppDef): boolean {
    const kept = this.tools.get(d.slug);
    return !!kept && !!d.guide?.needs.some((name) => !kept.list.some((t) => t.name === name));
  }

  /** LABIB: whether an app answered, as the last thing done with it showed. */
  private answered(slug: string, yes: boolean): void {
    if (this.away.has(slug) !== yes) return;
    if (yes) this.away.delete(slug); else this.away.add(slug);
    this.told();
  }

  /** The app whose sign-in carries this `state`, if it is one of these. */
  signingIn(state: string | undefined): string | undefined { return state ? this.signIns.get(state)?.slug : undefined; }

  /** LABIB: whether the person's account at an app has a password, as it said when they signed in. */
  hasPassword(slug: string): boolean | undefined { return this.stored(slug)?.hasPassword; }

  /** The apps whose sign-in page is open in the browser. */
  pendingSlugs(): string[] { return [...new Set([...this.signIns.values()].map((s) => s.slug))]; }

  private def(slug: string): DirectAppDef {
    const d = this.bySlug.get(slug);
    if (!d) throw new RpcError('not_found', `No app called “${slug}”.`);
    return d;
  }

  /* -------------------------------------------------------------- sign-in */

  private redirectUri(): string { return `http://127.0.0.1:${this.ctx.gateway.port}/apps/signed-in`; }

  private dropSignIns(slug: string): void {
    for (const [state, s] of this.signIns) if (s.slug === slug) { clearTimeout(s.timer); this.signIns.delete(state); }
  }

  /**
   * Connect an app: one that needs no sign-in is added once its server answers; the others open the app's own
   * sign-in page in this computer's browser, which comes back to the gateway's `/apps/signed-in` page. LABIB: with
   * `returnTo` (one of Labib's own pages) nothing opens here: the device that asked opens `redirectUrl`, and hands back
   * what its browser brought with `apps.finishSignIn`. The PKCE secret and the tokens stay on this computer.
   */
  async connect(slug: string, onCaller: boolean, returnTo?: string): Promise<{ redirectUrl?: string }> {
    const d = this.def(slug);
    let at: RemoteSignIn | null = null;
    if (d.auth !== 'none') {
      // LABIB: through Labib's own site, where the app takes that
      if (onCaller && d.anywhere && returnTo !== undefined) {
        if (!isAppsReturn(returnTo, [APPS_RETURN_PAGE, this.ctx.deps.cloudBackendUrl ?? APPS_RETURN_PAGE])) throw new RpcError('invalid_params', 'That return address isn’t one of Labib’s pages.');
      }
      // the page returns to this computer's own address, which another device's browser can't reach
      else if (onCaller || this.ctx.deps.cloud) throw new RpcError('unsupported', `Add ${d.name} in Labib on the computer itself: its sign-in page comes back to that computer.`);
      try { at = await this.api.signIn(d.url); }
      catch (e) { throw new RpcError('apps_unavailable', `Couldn't reach ${d.name}: ${errMsg(e)}`); }
    }
    if (!at) {
      try { this.tools.set(slug, { at: Date.now(), list: await this.api.listTools(d.url) }); }
      catch (e) { throw new RpcError('apps_unavailable', `Couldn't reach ${d.name}: ${errMsg(e)}`); }
      this.save(slug, { addedAt: Date.now(), open: true });
      this.ctx.s.notifications.notify({ title: `${d.name} added`, body: 'Your bots can use it now.', level: 'success', native: false });
      this.changed();
      return {};
    }
    const redirectUri = returnTo !== undefined && onCaller ? returnTo : this.redirectUri();
    const before = this.stored(slug);
    let client = before?.client?.redirectUri === redirectUri && before.at?.tokenUrl === at.tokenUrl ? before.client : undefined;
    if (!client) {
      try { client = { ...await this.api.register(at, redirectUri), redirectUri }; }
      catch (e) { throw new RpcError('apps_unavailable', `${d.name} didn't let Labib sign in: ${errMsg(e)}`); }
      this.save(slug, { ...before, addedAt: before?.addedAt ?? Date.now(), client, at });
    }
    // a second click starts the sign-in over
    this.dropSignIns(slug);
    const { verifier, challenge } = pkce();
    const state = randomBytes(16).toString('hex');
    const timer = setTimeout(() => {
      if (!this.signIns.delete(state)) return;
      this.ctx.s.notifications.notify({ title: `${d.name} wasn't connected`, body: 'The sign-in page was left unfinished. Add it again to try once more.', level: 'info', native: false });
      this.changed();
    }, SIGN_IN_TIMEOUT_MS);
    timer.unref?.();
    this.signIns.set(state, { slug, verifier, at, client, timer, ...(onCaller ? { onCaller } : {}) });
    const url = this.api.authorizeUrl({ at, client, redirectUri, challenge, state });
    // LABIB: in Jadawel the person is known by their Labib account, so its page connects at once
    const page = slug === JADAWEL_SLUG && !onCaller ? await this.knownPage(url) : url;
    if (!onCaller) await Promise.resolve(this.ctx.deps.openExternal(page)).catch((e: unknown) => this.ctx.log.warn('apps: could not open the sign-in page', errMsg(e)));
    this.changed();
    return { redirectUrl: url };
  }

  /**
   * LABIB: Jadawel's page that knows the person already (labib/server services/jadawel.ts), for the sign-in `url` starts;
   * `url` itself, which asks them there, when signed out of Labib or when Labib's server can't say who they are.
   */
  private async knownPage(url: string): Promise<string> {
    const account = this.ctx.s.cloudAccount;
    if (!account?.signedInNow()) return url;
    try { return (await account.asAccount((api) => api.jadawelPage(url))).url; }
    catch (e) { this.ctx.log.info('apps: Jadawel asks the person itself', errMsg(e)); return url; }
  }

  /** The browser came back: `undefined` when the return isn't one of these sign-ins, else whether it worked. */
  async finish(q: { code?: string; state?: string; error?: string }): Promise<boolean | undefined> {
    const s = q.state ? this.signIns.get(q.state) : undefined;
    if (!s || !q.state) return undefined;
    clearTimeout(s.timer);
    this.signIns.delete(q.state);
    const d = this.def(s.slug);
    if (q.error || !q.code) { this.changed(); return false; }
    let tokens;
    try { tokens = await this.api.exchange({ at: s.at, client: s.client, redirectUri: s.client.redirectUri, code: q.code, verifier: s.verifier }); }
    catch (e) {
      this.ctx.log.warn(`apps: the ${d.name} sign-in did not finish`, errMsg(e));
      this.ctx.s.notifications.notify({ title: `${d.name} isn't connected`, body: `The sign-in did not finish: ${errMsg(e)}`.slice(0, 240), level: 'warning' });
      this.changed();
      return false;
    }
    const { account, hasPassword, ...kept } = tokens; // LABIB: hasPassword
    this.save(s.slug, { addedAt: this.stored(s.slug)?.addedAt ?? Date.now(), client: s.client, at: s.at, tokens: kept, ...(account ? { account } : {}), ...(hasPassword === undefined ? {} : { hasPassword }) });
    this.tools.delete(s.slug);
    this.away.delete(s.slug); // LABIB
    this.ctx.s.notifications.notify({ title: `${d.name} connected`, body: 'Your bots can use it now.', level: 'success', native: false });
    if (!s.onCaller) this.ctx.deps.showApp?.();
    this.changed();
    // its tools are read now, so the first search doesn't wait for them
    void this.toolsOf(s.slug).catch(() => undefined);
    return true;
  }

  /** Forgets the sign-in here (the registration is kept, so connecting again needs no new one). */
  disconnect(slug: string): void {
    const d = this.def(slug);
    const s = this.stored(slug);
    this.dropSignIns(slug);
    this.save(slug, s?.client && s.at ? { addedAt: s.addedAt, client: s.client, at: s.at } : undefined);
    this.tools.delete(slug);
    this.away.delete(slug); // LABIB
    this.reading.delete(slug);
    this.lookedAt.delete(slug);
    this.api.forget(d.url);
    this.changed();
  }

  /** The app no longer takes the sign-in: it reads as needing to be connected again. */
  private ended(d: DirectAppDef): RpcError {
    const s = this.stored(d.slug);
    if (s && !s.expired) {
      this.save(d.slug, { ...s, expired: true });
      this.ctx.log.warn(`apps: the ${d.name} sign-in ended`);
      this.ctx.s.notifications.notify({ title: `${d.name} needs connecting again`, body: 'Its sign-in ended. Connect it again in Apps.', level: 'warning', native: false });
      this.changed();
    }
    return new RpcError('apps_unavailable', `${d.name}'s sign-in ended: ask the user to connect it again in Labib → Apps.`);
  }

  /** A valid access token (none for an app that needs no sign-in), renewed when it is about to run out. */
  private token(d: DirectAppDef, force = false): Promise<string | undefined> {
    const s = this.stored(d.slug);
    if (!this.usable(d, s)) return Promise.reject(new RpcError('apps_unavailable', `${d.name} isn't connected: ask the user to connect it in Labib → Apps.`));
    const t = s!.tokens;
    if (!t) return Promise.resolve(undefined);
    // LABIB: a sign-in the person's other copy may renew too (sync/shelf.ts)
    if (!force && (!t.expiresAt || t.expiresAt - renewEarly(this.ctx.s, REFRESH_EARLY_MS) > Date.now())) return Promise.resolve(t.accessToken);
    const refused = (e: unknown) => e instanceof RemoteHttpError && (e.status === 400 || e.status === 401);
    let job = this.refreshing.get(d.slug);
    if (!job) {
      job = (async () => {
        if (!t.refreshToken || !s!.client || !s!.at) throw this.ended(d);
        let next: Awaited<ReturnType<RemoteMcp['refresh']>> | undefined;
        try {
          await renewShared(this.ctx.s.shelf, { held: () => this.stored(d.slug)?.tokens?.refreshToken, refused, renew: async () => {
            next = await this.api.refresh({ at: s!.at!, client: s!.client!, refreshToken: t.refreshToken! });
            const now = this.stored(d.slug);
            // disconnected (or connected again) meanwhile: these tokens are stale
            if (now?.tokens?.refreshToken !== t.refreshToken) return;
            const { account, hasPassword, ...kept } = next;
            // LABIB: a workspace renamed since is called by its new name, and a password may have been set since
            this.save(d.slug, { ...now!, ...(account ? { account } : {}), ...(hasPassword === undefined ? {} : { hasPassword }), tokens: { ...kept, refreshToken: kept.refreshToken ?? t.refreshToken } });
          } });
        }
        catch (e) {
          if (refused(e)) throw this.ended(d);
          if (e instanceof SignInUnsure) throw new RpcError('apps_unavailable', `${d.name}: ${e.message}`);
          this.answered(d.slug, false); // LABIB
          throw new RpcError('apps_unavailable', `Couldn't reach ${d.name}: ${errMsg(e)}`);
        }
        const now = this.stored(d.slug)?.tokens;
        if (!now || (next && now.accessToken !== next.accessToken)) throw new RpcError('apps_unavailable', `${d.name} was disconnected.`);
        return now.accessToken;
      })().finally(() => { this.refreshing.delete(d.slug); });
      this.refreshing.set(d.slug, job);
    }
    return job;
  }

  /** Something done with the app's server; a refused token is renewed once. */
  private async withToken<T>(d: DirectAppDef, run: (token: string | undefined) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const token = await this.token(d, attempt > 0);
      try {
        const r = await run(token);
        this.answered(d.slug, true); // LABIB
        return r;
      }
      catch (e) {
        // LABIB: refused or turned down is an answer; no answer, or the server's own failure, is not
        this.answered(d.slug, e instanceof RemoteRpcError || (e instanceof RemoteHttpError && e.status < 500));
        if (e instanceof RemoteHttpError && e.status === 401 && token && attempt === 0) continue;
        if (e instanceof RemoteHttpError && e.status === 401 && token) throw this.ended(d);
        if (e instanceof RpcError) throw e;
        throw new RpcError('apps_unavailable', `${d.name}: ${errMsg(e)}`);
      }
    }
  }

  /* -------------------------------------------------------- the bots' calls */

  private toolsOf(slug: string, fresh = false /* LABIB: read again now */): Promise<RemoteTool[]> {
    const kept = this.tools.get(slug);
    // LABIB: one that may only be read is asked again soon: the person may allow more at any time
    if (kept && !fresh && Date.now() - kept.at < (this.readsOnly(this.def(slug)) ? LOOK_EVERY_MS : TOOLS_TTL_MS)) return Promise.resolve(kept.list);
    let job = this.listing.get(slug);
    if (!job) {
      const d = this.def(slug);
      job = this.withToken(d, (token) => this.api.listTools(d.url, token))
        .then((list) => {
          this.tools.set(slug, { at: Date.now(), list });
          // LABIB: the Apps page says it when agents may only read
          if (this.readsOnly(d) !== this.reading.has(slug)) { if (!this.reading.delete(slug)) this.reading.add(slug); this.told(); }
          return list;
        })
        .finally(() => { this.listing.delete(slug); });
      this.listing.set(slug, job);
    }
    return job;
  }

  /** The app a tool slug names (`PAYPAL_DIRECT__create_invoice` → `paypal_direct`), whether or not it is connected. */
  appOfTool(tool: string): string | undefined {
    const t = tool.toUpperCase();
    for (const slug of this.bySlug.keys()) if (t.startsWith(`${slug.toUpperCase()}__`)) return slug;
    return undefined;
  }

  private async find(tool: string): Promise<{ d: DirectAppDef; tool: RemoteTool }> {
    const slug = this.appOfTool(tool);
    if (!slug) throw new RpcError('not_found', `${tool} isn't a tool of your apps.`);
    const d = this.def(slug);
    const name = tool.slice(slug.length + 2);
    const list = await this.toolsOf(slug);
    const found = list.find((x) => x.name === name) ?? list.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!found) throw new RpcError('not_found', `${d.name} has no tool called ${name}. Find its tools with apps_search.`);
    return { d, tool: found };
  }

  private described(d: DirectAppDef, t: RemoteTool) {
    return { tool_slug: directToolSlug(d.slug, t.name), app: d.slug, ...(t.description ? { description: t.description.replace(/\s+/g, ' ').trim().slice(0, DESCRIPTION_CHARS) } : {}) };
  }

  /** The tools of these apps that fit each task, with their input schemas while there is room. */
  async search(slugs: readonly string[], queries: MethodParams<'agent.apps.search'>['queries']): Promise<Record<string, unknown>> {
    const lists: { d: DirectAppDef; tools: RemoteTool[] }[] = [];
    const unreachable: { app: string; problem: string }[] = [];
    await Promise.all(slugs.map(async (slug) => {
      const d = this.def(slug);
      try { lists.push({ d, tools: await this.toolsOf(slug) }); }
      catch (e) { unreachable.push({ app: slug, problem: errMsg(e) }); }
    }));
    lists.sort((a, b) => slugs.indexOf(a.d.slug) - slugs.indexOf(b.d.slug));
    const schemas: Record<string, unknown> = {};
    let room = SCHEMAS_CHARS;
    const results = queries.map((q) => {
      const words = taskWords(`${q.use_case} ${q.known_fields ?? ''}`);
      // LABIB: making something in an app that has a way through (Jadawel): those tools first, in order, and the way; not
      // when the task names another of the bot's apps ("a table in Notion's page"), unless it names this one too
      const about = lists.map(({ d }) => ({ d, how: d.guide?.about(`${q.use_case} ${q.known_fields ?? ''}`) }));
      const other = lists.some(({ d }) => !d.guide && taskWords(d.name).some((w) => words.includes(w)));
      const guided = about.find((x) => x.how === 'named') ?? (other ? undefined : about.find((x) => x.how === 'builds'));
      const ranked: { d: DirectAppDef; t: RemoteTool; score: number; i: number }[] = [];
      let i = 0;
      for (const { d, tools } of lists) {
        const appWords = taskWords(`${d.name} ${d.slug.slice(0, -DIRECT_APP_SUFFIX.length)}`);
        // a task that names the app is about that app, whatever its tools are called
        const named = appWords.some((w) => words.includes(w)) ? 1 : 0;
        for (const t of tools) ranked.push({ d, t, score: toolScore(words, t, appWords) + named, i: i++ });
      }
      const steps = guided ? guided.d.guide!.tools.flatMap((name) => ranked.find((x) => x.d === guided.d && x.t.name === name) ?? []) : []; // LABIB
      const best = [...steps, ...ranked.filter((x) => x.score > 0 && !steps.includes(x)).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, SEARCH_TOOLS)];
      for (const { d, t } of best) {
        const slug = directToolSlug(d.slug, t.name);
        if (slug in schemas) continue;
        const text = JSON.stringify(t.inputSchema ?? {});
        if (text.length > room) continue;
        room -= text.length;
        schemas[slug] = { toolkit: d.slug, input_schema: t.inputSchema ?? {} };
      }
      return {
        use_case: q.use_case, tools: best.map(({ d, t }) => this.described(d, t)),
        // LABIB: the way through; and with no tool by the task's words (another language, other words), all of them by name
        ...(steps.length ? { how: this.readsOnly(guided!.d) ? guided!.d.guide!.readOnly : guided!.d.guide!.how } : {}),
        ...(best.length ? {} : { all_tools: ranked.slice(0, NAMES_LISTED).map(({ d, t }) => directToolSlug(d.slug, t.name)) }),
      };
    });
    return {
      note: 'Tools of the apps that run on their own servers. Run one with apps_execute, giving its tool_slug exactly as written and arguments that fit its input_schema (apps_tool_schemas has the schema of any tool not under tool_schemas).',
      results, tool_schemas: schemas, ...(unreachable.length ? { unreachable } : {}),
    };
  }

  async schemas(toolSlugs: readonly string[]): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    await Promise.all(toolSlugs.map(async (slug) => {
      try {
        const { d, tool } = await this.find(slug);
        out[directToolSlug(d.slug, tool.name)] = { toolkit: d.slug, ...(tool.description ? { description: tool.description } : {}), input_schema: tool.inputSchema ?? {} };
      } catch (e) { out[slug] = { error: errMsg(e) }; }
    }));
    return { tool_schemas: out };
  }

  /** Runs tools on the apps' own servers, in parallel; each answers for itself. */
  async execute(botId: string, calls: MethodParams<'agent.apps.execute'>['tools'], threadId?: string): Promise<{ text: string; isError: boolean }> {
    const results = await Promise.all(calls.map(async (c) => {
      try {
        const { d, tool } = await this.find(c.tool_slug);
        const r = await this.withToken(d, (token) => this.api.callTool(d.url, token, tool.name, d.sent?.(tool.name, c.arguments) ?? c.arguments)); // LABIB: `sent`
        if (r.isError) return { tool_slug: c.tool_slug, response: { successful: false, error: r.text.slice(0, 4000) || 'the tool reported an error' } };
        // LABIB: an app it made or changed shows in the chat as a card, by Labib itself
        const made = threadId ? d.card?.(tool.name, r.text) : undefined;
        const card = made && this.ctx.s.genui?.showApp?.({ botId, threadId: threadId! }, made) ? { shown: `Labib shows “${made.name}” in the chat as a card with an Open button.` } : {};
        return { tool_slug: c.tool_slug, response: { successful: true, ...this.answer(botId, c.tool_slug, d.read?.(tool.name, r.text) ?? r.text), ...card } };
      } catch (e) { return { tool_slug: c.tool_slug, response: { successful: false, error: errMsg(e) } }; }
    }));
    return { text: JSON.stringify({ results }), isError: results.every((r) => !r.response.successful) };
  }

  /** An answer as data; one too large to return goes to a file in the bot's folder, with a preview here. */
  private answer(botId: string, label: string, text: string): { data: unknown; full_answer?: Record<string, unknown> } {
    if (text.length <= INLINE_CHARS) {
      try { return { data: JSON.parse(text) as unknown }; } catch { return { data: text }; }
    }
    try {
      const dir = join(this.ctx.s.bots.require(botId).workspace, ANSWERS_DIR);
      mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
      const path = join(dir, `${label.toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 60) || 'answer'}-${stamp}-${randomBytes(2).toString('hex')}.txt`);
      writeFileSync(path, text);
      try {
        const files = readdirSync(dir).map((f) => ({ f, at: statSync(join(dir, f)).mtimeMs })).sort((a, b) => b.at - a.at);
        for (const { f } of files.slice(ANSWERS_KEPT)) rmSync(join(dir, f), { force: true });
      } catch { /* nothing to tidy */ }
      return {
        data: `${text.slice(0, PREVIEW_CHARS)}…`,
        full_answer: { path, bytes: Buffer.byteLength(text), note: 'The whole answer was too large to return here, so Labib saved all of it at `path`; `data` above is only its beginning. Read what you need from the file with your own tools; never print it whole.' },
      };
    } catch (e) {
      this.ctx.log.warn('apps: could not keep a large answer', errMsg(e));
      return { data: `${text.slice(0, PREVIEW_CHARS)}…`, full_answer: { note: 'The whole answer was too large to return here and could not be saved. Ask again for less: fewer items, or only the fields you need.' } };
    }
  }

  shutdown(): void {
    for (const s of this.signIns.values()) clearTimeout(s.timer);
    this.signIns.clear();
  }
}
