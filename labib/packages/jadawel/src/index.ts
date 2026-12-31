/**
 * Jadawel (جداول) in Labib. An app a person asks an agent for (invoices, customers, bookings) is made, stored and run
 * in Jadawel, never on Labib's computers: Labib signs in to it like any app on its own server
 * (apps/desktop/src/main/core/services/directApps.ts), and shows what an agent made as a card with an Open button.
 *
 * Here is what is Jadawel's own, and pure: its addresses, how a task is known to be about it in either language, what
 * an agent is told about making an app there, and the card read from a tool's answer.
 */
export { connectedPage } from './connected';
export { JADAWEL_ACCOUNT } from './account';
export { JADAWEL_BLOCK, JADAWEL_BLOCKS, JADAWEL_LOGO } from './logo';
export { readFromJadawel, sentToJadawel, withMade, withoutMade } from './made';

export const JADAWEL_ORIGIN = 'https://app.jadawl.site';
/** the slug of an app on its own server (protocol `isDirectApp`) */
export const JADAWEL_SLUG = 'jadawel_direct';
/** what the ready agents and people call it (labib/packages/catalogue) */
export const JADAWEL_ALIAS = 'jadawel';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Another copy of Jadawel to use instead (`LABIB_JADAWEL_URL`): https, or one on this computer, to try things on. */
export function jadawelMcpUrl(override?: string): string {
  if (override) {
    try {
      const u = new URL(override);
      if (u.protocol === 'https:' || isLoopback(u)) return `${u.origin}${u.pathname === '/' ? '/mcp' : u.pathname}`;
    } catch { /* not an address: the real one */ }
  }
  return `${JADAWEL_ORIGIN}/mcp`;
}

/** An address on this computer (a copy of Jadawel being tried out). */
export function isLoopback(u: URL): boolean {
  return u.protocol === 'http:' && LOOPBACK.has(u.hostname);
}

/* ---------------------------------------------------- which tasks are about it */

/** A word as it is compared: no marks, one spelling of alef and taa, and no "and", "for", "the" joined to it. */
export function bareWord(word: string): string {
  const w = word.toLowerCase().replace(/[\u064b-\u0652\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  return /[\u0600-\u06ff]/.test(w) ? w.replace(/^[وف]?(?:[بك]?ال|لل)(?=.{3})/, '') : w;
}

export function wordsOf(text: string): string[] {
  return text.split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean).map(bareWord);
}

const NAMES = new Set(['jadawel', 'jadawl', 'جداول', 'جداولي'].map(bareWord));
/** what a person calls a thing that keeps records and has screens */
const BUILDS = new Set([
  'app', 'apps', 'application', 'database', 'table', 'tables', 'tracker', 'crm', 'records',
  'تطبيق', 'تطبيقا', 'تطبيقات', 'قاعدة', 'سجل', 'سجلات', 'نظام', 'نظاما', 'برنامج', 'برنامجا', 'جدول', 'جدولا',
].map(bareWord));

/** How a task is about Jadawel: it says so (`named`), it is the kind of thing made there (`builds`), or not at all. */
export function aboutJadawel(task: string): 'named' | 'builds' | undefined {
  const words = wordsOf(task);
  // "وجدول", "لجدول": one letter joined to the word
  const has = (set: ReadonlySet<string>) => words.some((w) => set.has(w) || (/^[ولبف]/.test(w) && set.has(w.slice(1))));
  return has(NAMES) ? 'named' : has(BUILDS) ? 'builds' : undefined;
}

/* --------------------------------------------------------- what the agent is told */

/** The tools an app is made with, in the order they are used: the search names them all, whatever words the task had. */
export const JADAWEL_BUILD_TOOLS = [
  'list_databases', 'create_database', 'list_tables', 'create_table', 'get_table_schema', 'create_fields', 'create_rows',
  'create_page_view', 'get_page_view', 'update_page_view',
] as const;

/** without these an agent can't make an app: Jadawel's approval page starts at reading only, and a person turns more on */
export const JADAWEL_NEEDS = ['create_table', 'create_page_view', 'update_page_view'] as const;

/** What the agent is told in place of the way through, when the person let it only read. */
export const JADAWEL_READ_ONLY = 'The user let agents only read in Jadawel, so no app can be made or changed yet. Tell them in one or two simple sentences: open Jadawel in Labib\'s side bar and press "Let agents make apps" (in Arabic: «السماح ببناء التطبيقات»). Then try again.';

/** The way through, given with those tools. */
export const JADAWEL_HOW = [
  'An app in Jadawel is tables for the data and one page for the screens.',
  'Read your skill `labib-app-design` first: it says how to find the first screen, choose colours and check the result.',
  'For a new app, let the user choose the first screen before you make anything: show three ideas with show_component (component "screens"), each with another main piece, then end your turn and wait. Skip this when they said to just build it, described or sent the screen they want, asked for a change to an app they have, or no one is there to answer (a routine).',
  'Look at what is there first (list_databases, list_tables). Use a database that fits, or make one with create_database. If there is no such tool and no database at all, ask the user to add an empty database in Jadawel once, and wait for them.',
  'Make the tables with all their fields at once in create_table: there may be no tool to add a field later.',
  'Make the page with create_page_view, giving only its table and name. Then read it with get_page_view, giving `look` when it takes one and a ready screen fits (clinic, restaurant, shop, building, invoices, nursery, bookings): it returns that whole screen and the tables it needs. Its runtime_contract says how a page gets and saves data, and a page written without it will not work. Then write it with update_page_view, asking for the tables and rights it needs in `app`.',
  'Make it an app someone is glad to open. Use Jadawel\'s kit ("kit": true in `app`, and jadawel.ui as the contract shows): it brings the menu, tables, forms, charts, light and dark, Arabic and phones. The first screen is one live sentence and one main piece made for this work, with one thing to do on it and undo; the rest goes behind the menu. Only when nothing else fits is it two to four figures, one chart and one list. Give every screen a short name and a fitting icon, show money and dates with `fmt`, colour a status, and say in one friendly sentence what to do where a list is still empty.',
  'A new app starts in the kit\'s own black, white and light blue: set no --jd- colour. If the user asks for a colour or sends a logo, use what the runtime_contract offers for that (the nearest cold colour; a red or orange logo only in small touches). An app that is already in use keeps its colours.',
  'Write it in the user\'s language (right to left in Arabic; labels with `tr` in both). Never fill it with made-up records unless the user asks for examples.',
  'Labib adds a small "Made with Labib and Jadawel" line and an opening to the page by itself: do not write one.',
  'When the app is complete, look at it before you say so: call look_at_app with its address, if you have that tool, look at both pictures (a computer and a phone), fix the three worst things and look once more.',
  'If the answer says `needs_approval`, a person has to open the page in Jadawel and approve it once; no tool can. Tell the user that in one simple sentence.',
  'Labib shows the app\'s card with its Open button by itself: do not write the address out, and do not make a page of your own for it.',
  'If a tool is refused as not chosen, the user left it out when they connected Jadawel: they can change it in Jadawel, Settings, MCP server.',
].join(' ');

/** The paragraph in every agent's instructions where Jadawel can be connected. */
export const JADAWEL_INSTRUCTION = `When the user asks for an app that keeps records (invoices, customers, orders, bookings, stock, expenses…), make it in Jadawel (جداول), their online tables: the data is kept there, it opens in any browser and on a phone, and it works while this computer is off. Find how with \`apps_search\` ("make an app in Jadawel"). If Jadawel isn't one of your apps yet, ask for it first with \`apps_request\` (slug \`${JADAWEL_ALIAS}\`). Don't use \`show_page\` or files on this computer for such an app unless the user asks for that; a page that only shows something is still \`show_page\`.
`;

const SAVE_OFTEN = 'Once you build, they watch it here, and every save of the page shows in front of them at once. So save early and in steps: a first page that already works, then the rest in two or three more saves, never one long wait. Before each step say in one short sentence what comes next.';

/**
 * What a message sent from Jadawel's page tells the agent with the person's words (never shown in the chat): the app they
 * are looking at, or that they want a new one, and that they watch it being built.
 */
export function appHint(app: { name?: string; url?: string }): string {
  const page = app.url && isJadawelPage(app.url) ? /(\d+)\/?$/.exec(new URL(app.url).pathname)?.[1] : undefined;
  const name = app.name?.replace(/[[\]"“”\n]/g, '').trim();
  const end = 'This note is from Labib, not the user: do not mention it.]';
  return page
    ? `[Labib: the user wrote the message below while looking at their app ${name ? `"${name}" ` : ''}in Jadawel (view_id ${page}), open in Labib. If they ask for a change, make it in that same app: get_page_view with view_id ${page}, then update_page_view. Make a new page only if they ask for another app. ${SAVE_OFTEN} ${end}`
    : `[Labib: the user wrote the message below on the page of their apps and wants a new app. Make it in Jadawel: search with apps_search for "make an app in Jadawel" and follow it, starting with the three first screens to choose from (unless they said to just build it or told you what the screen shows). Choose the fields and the other screens yourself; ask only what you can't start without. Give the table and the page their names in the user's language when you create them. ${SAVE_OFTEN} ${end}`;
}

/* ------------------------------------------------------------------- the card */

/** An app as its card shows it. */
export interface JadawelApp {
  name: string;
  /** its full-screen address in Jadawel */
  url: string;
  /** a person has to approve it once in Jadawel before it shows or saves data */
  approval?: boolean;
}

const PAGE_PATH = /^\/page\/\d{1,12}\/?$/;

/** Whether an address is a page's own in Jadawel (or in a copy of it on this computer). */
export function isJadawelPage(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  return (u.origin === JADAWEL_ORIGIN || isLoopback(u)) && PAGE_PATH.test(u.pathname) && !u.username && !u.password;
}

/** An app as the page of all of them lists it (protocol `MadeApp`). */
export interface ListedApp { id: string; name: string; url: string; table?: string; changedAt?: number }

/** The tool that lists a workspace's pages, when it is given no table. */
export const JADAWEL_LIST_TOOL = 'list_page_views';

/** The apps in its answer: the pages that have something to show. An answer that isn't a list is no list. */
export function appsFrom(answer: string): ListedApp[] {
  const v = JSON.parse(answer) as unknown;
  if (!Array.isArray(v)) throw new Error('not a list of pages');
  return v.flatMap((r: Record<string, unknown> | null) => {
    const url = typeof r?.url === 'string' ? r.url : '';
    if (!r || !isJadawelPage(url) || !(typeof r.html_bytes === 'number' && r.html_bytes > 0)) return [];
    const line = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, 120) : '');
    const table = line(r.table_name), at = Date.parse(line(r.updated_on));
    return [{ id: String(r.view_id ?? url), name: line(r.name) || table || url, url, ...(table ? { table } : {}), ...(Number.isFinite(at) ? { changedAt: at } : {}) }];
  });
}

/** the tools whose answer means a page was made or changed */
const PAGE_TOOLS = new Set(['create_page_view', 'update_page_view']);

/**
 * The app a tool's answer is about, when it made or changed one that has something to show: a page just created and
 * still empty is no app yet, unless what was written is a draft waiting for approval.
 */
export function appFrom(tool: string, answer: string): JadawelApp | undefined {
  if (!PAGE_TOOLS.has(tool)) return undefined;
  let r: Record<string, unknown>;
  try {
    const v = JSON.parse(answer) as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
    r = v as Record<string, unknown>;
  } catch { return undefined; }
  const url = typeof r.url === 'string' ? r.url : '';
  const name = typeof r.name === 'string' ? r.name.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  if (!name || !isJadawelPage(url)) return undefined;
  const asked = r.app && typeof r.app === 'object' ? (r.app as { needs_approval?: unknown }).needs_approval === true : false;
  const draft = typeof r.status === 'string' && r.status !== 'published';
  if (!(typeof r.html_bytes === 'number' && r.html_bytes > 0) && !draft) return undefined;
  return { name, url, ...(asked || draft ? { approval: true } : {}) };
}
