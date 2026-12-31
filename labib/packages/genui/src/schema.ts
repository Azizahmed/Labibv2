/**
 * The cards a bot can show in an answer (`show_component`), each a fixed component Labib draws from the data the bot
 * sends: the AI SDK's and CopilotKit's "controlled generative UI". The bot picks a kind and fills its props; it never
 * writes markup. Every kind's props are checked here, on the computer, before anything reaches the chat, so a card
 * that would draw wrong is turned down with the reason as the tool's answer and the bot fixes it.
 *
 * `ui` is the declarative kind (A2UI): a layout of Labib's own parts the bot describes (a2ui.ts).
 */
import { z } from 'zod';
import { isJadawelPage } from '@labib/jadawel';
import { A2uiSurfaceSchema } from './a2ui';

/** A button on a card. Pressing it sends the bot a message saying which one, on which item. */
export const ActionSchema = z.object({
  id: z.string().trim().min(1).max(40).describe('Your own name for it, sent back when pressed ("book", "details")'),
  label: z.string().trim().min(1).max(40).describe('The words on the button'),
  style: z.enum(['primary', 'secondary', 'danger']).default('secondary'),
});
export type Action = z.infer<typeof ActionSchema>;

const Words = (max: number) => z.string().trim().min(1).max(max);
const ItemId = z.string().trim().min(1).max(60).describe('Your own id for it (kept across updates, sent back on clicks)');
/** the longest picture the computer builds into a card, as a `data:` URL (host.ts: 512 KB of image, in base64) */
export const IMAGE_DATA_MAX = 720_000;
/**
 * An image: an https URL, or a picture on this computer by absolute path (home or temp folder), built into the card as
 * a `data:` URL. The built-in form is far longer than an address, and the window checks the props again before it
 * draws: a cap of 2048 on both turned every card with a real picture into its words.
 */
const ImageRef = z.string().trim().min(1).max(IMAGE_DATA_MAX).refine((v) => v.length <= 2048 || v.startsWith('data:image/'), 'an address or path of at most 2048 characters');

/** What every kind shares: a heading, a line under it, buttons for the whole card. */
const Common = {
  title: z.string().trim().max(120).optional().describe('A short heading'),
  subtitle: z.string().trim().max(300).optional(),
  actions: z.array(ActionSchema).max(4).optional().describe('Buttons for the whole card'),
};

export const TasksSchema = z.object({
  ...Common,
  items: z.array(z.object({
    id: ItemId.optional(),
    text: Words(300),
    done: z.boolean().default(false),
    note: z.string().trim().max(300).optional(),
    due: z.string().trim().max(40).optional().describe('When it is due, as you would say it ("Fri 3 pm")'),
  })).max(100),
  editable: z.boolean().default(true).describe('Whether the user may tick, add and remove items themselves'),
});

const Cell = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);
export const TableSchema = z.object({
  ...Common,
  columns: z.array(z.object({
    key: Words(40).describe('The key of this column in each row'),
    label: Words(60),
    align: z.enum(['start', 'center', 'end']).optional(),
    format: z.enum(['text', 'number', 'currency', 'percent', 'date']).default('text'),
    currency: z.string().trim().length(3).optional().describe('ISO code for format "currency" ("SAR", "USD")'),
  })).min(1).max(12),
  rows: z.array(z.record(z.string(), Cell)).max(300),
  highlight: z.array(z.number().int().nonnegative()).max(20).optional().describe('Rows to mark as the pick, by index'),
  caption: z.string().trim().max(300).optional(),
});

export const ChartSchema = z.object({
  ...Common,
  kind: z.enum(['bar', 'line', 'area', 'pie', 'donut']),
  labels: z.array(Words(60)).min(1).max(60).describe('One per point (the x axis, or the slices)'),
  series: z.array(z.object({
    name: Words(60),
    values: z.array(z.number().finite().nullable()).describe('One per label; null for a gap'),
  })).min(1).max(6),
  unit: z.string().trim().max(12).optional().describe('Shown with the numbers ("SAR", "%", "kg")'),
  stacked: z.boolean().default(false),
  horizontal: z.boolean().default(false).describe('Bars running across instead of up'),
}).superRefine((c, ctx) => {
  for (const [i, s] of c.series.entries()) {
    if (s.values.length !== c.labels.length) ctx.addIssue({ code: 'custom', path: ['series', i, 'values'], message: `has ${s.values.length} values for ${c.labels.length} labels` });
  }
  if ((c.kind === 'pie' || c.kind === 'donut') && c.series.length !== 1) ctx.addIssue({ code: 'custom', path: ['series'], message: 'a pie or donut takes exactly one series' });
  if ((c.kind === 'pie' || c.kind === 'donut') && c.series[0]?.values.some((v) => v !== null && v < 0)) ctx.addIssue({ code: 'custom', path: ['series', 0], message: 'a pie or donut takes no negative values' });
});

export const StatsSchema = z.object({
  ...Common,
  items: z.array(z.object({
    label: Words(60),
    value: z.union([z.string().trim().min(1).max(40), z.number().finite()]),
    unit: z.string().trim().max(12).optional(),
    change: z.string().trim().max(24).optional().describe('How it moved ("+12%", "-3 since May")'),
    trend: z.enum(['up', 'down', 'flat']).optional(),
    good: z.enum(['up', 'down']).default('up').describe('Which way is good news (costs: "down")'),
    note: z.string().trim().max(120).optional(),
  })).min(1).max(12),
});

export const CardsSchema = z.object({
  ...Common,
  layout: z.enum(['list', 'grid']).default('list'),
  items: z.array(z.object({
    id: ItemId.optional(),
    title: Words(120),
    subtitle: z.string().trim().max(200).optional(),
    description: z.string().trim().max(600).optional(),
    image: ImageRef.optional(),
    badge: z.string().trim().max(30).optional(),
    price: z.string().trim().max(40).optional(),
    fields: z.array(z.object({ label: Words(40), value: Words(120) })).max(8).optional(),
    url: z.string().trim().url().max(2048).optional().describe('Opens in the browser'),
    // where a fact came from (item 75): shown as one quiet line under the item, and a mark when it is not confirmed
    source: z.string().trim().max(80).optional().describe('The source\'s name as the site writes it ("الرياضية", "BBC Sport")'),
    date: z.string().trim().max(40).optional().describe('The date the source gives it, as you would say it ("9 Dec 2026")'),
    unconfirmed: z.boolean().optional().describe('true when only one source says it, or the page did not confirm it'),
    actions: z.array(ActionSchema).max(3).optional(),
  })).min(1).max(30),
});

export const TimelineSchema = z.object({
  ...Common,
  items: z.array(z.object({
    id: ItemId.optional(),
    time: z.string().trim().max(40).optional(),
    title: Words(160),
    detail: z.string().trim().max(400).optional(),
    status: z.enum(['done', 'current', 'upcoming', 'failed']).default('upcoming'),
  })).min(1).max(60),
});

const Party = z.object({ name: Words(120), lines: z.array(Words(160)).max(6).optional() });
export const InvoiceSchema = z.object({
  ...Common,
  number: z.string().trim().max(40).optional(),
  date: z.string().trim().max(40).optional(),
  due: z.string().trim().max(40).optional(),
  status: z.enum(['draft', 'sent', 'paid', 'overdue']).optional(),
  from: Party.optional(),
  to: Party.optional(),
  currency: z.string().trim().length(3).default('SAR'),
  lines: z.array(z.object({
    description: Words(200),
    qty: z.number().finite().positive().default(1),
    unitPrice: z.number().finite(),
  })).min(1).max(100),
  taxRate: z.number().finite().min(0).max(100).optional().describe('Percent, on the subtotal after the discount (15 for Saudi VAT)'),
  discount: z.number().finite().min(0).optional().describe('An amount taken off the subtotal'),
  notes: z.string().trim().max(600).optional(),
});

/** One side of a match: the club or the player, its badge, its score and who scored. */
const MatchSide = z.object({
  name: Words(60),
  logo: ImageRef.optional().describe('The club\'s badge or flag: an https URL or an absolute path on this computer'),
  score: z.number().int().min(0).max(999).optional().describe('Left out for a match not played yet'),
  scorers: z.array(z.object({
    name: Words(80),
    minute: z.string().trim().max(12).optional().describe('As the source writes it ("45+2")'),
    note: z.string().trim().max(24).optional().describe('"pen", "own goal"… in the user\'s language'),
  })).max(20).optional(),
});
/** A match's score box (item 75): two sides with their badges, the score, who scored, when and where. */
export const MatchSchema = z.object({
  ...Common,
  competition: z.string().trim().max(80).optional().describe('The league or cup, and the round ("Roshn Saudi League · Round 12")'),
  status: z.enum(['upcoming', 'live', 'finished', 'postponed']).default('finished'),
  minute: z.string().trim().max(12).optional().describe('For a live match, the minute as the source writes it ("67")'),
  home: MatchSide,
  away: MatchSide,
  date: z.string().trim().max(60).optional().describe('When it is or was played, as you would say it ("Tue 8 Dec 2026, 21:00")'),
  venue: z.string().trim().max(120).optional(),
  note: z.string().trim().max(200).optional().describe('One line under the score ("4-3 on penalties")'),
  source: z.string().trim().max(80).optional().describe('The source\'s name as the site writes it'),
  url: z.string().trim().url().max(2048).optional().describe('The source page; opens in the browser'),
  unconfirmed: z.boolean().optional().describe('true when only one source gives this score'),
}).superRefine((m, ctx) => {
  // a score box with half a score would draw wrong: both sides or neither, and a played match has one
  if ((m.home.score === undefined) !== (m.away.score === undefined)) ctx.addIssue({ code: 'custom', path: [m.home.score === undefined ? 'home' : 'away', 'score'], message: 'give both sides a score, or neither' });
  if ((m.status === 'finished' || m.status === 'live') && m.home.score === undefined && m.away.score === undefined) ctx.addIssue({ code: 'custom', path: ['home', 'score'], message: `a ${m.status} match needs both scores (use status "upcoming" for one not played yet)` });
});

/**
 * An app an agent made in Jadawel (labib/packages/jadawel): its name and a button to its own full-screen address. The
 * computer shows it by itself from Jadawel's answer (host.ts `showApp`); a bot can't make one, and it opens nothing but
 * a page of Jadawel.
 */
export const AppSchema = z.object({
  name: Words(120),
  url: z.string().trim().max(300).refine(isJadawelPage, 'a page of Jadawel'),
  approval: z.boolean().optional().describe('a person has to approve it once in Jadawel before it shows or saves data'),
});

/** What a first screen can be built around: a main piece of Jadawel's kit (its `looks`), or a plain list or figures. */
export const SCREEN_PIECES = ['day', 'tickets', 'shelf', 'building', 'amounts', 'people', 'month', 'list', 'figures'] as const;
export type ScreenPiece = (typeof SCREEN_PIECES)[number];

/**
 * First screens for a new app, to choose one of (the owner, 2026-12-31). Labib draws each as a small picture from its
 * main piece and the bot's own words, so the choice is there at once and nothing is built that isn't wanted. Two on the
 * same piece would be the same idea twice: turned down.
 */
export const ScreensSchema = z.object({
  title: Common.title,
  subtitle: Common.subtitle,
  items: z.array(z.object({
    id: ItemId.optional(),
    piece: z.enum(SCREEN_PIECES).describe('The main piece the screen is built around'),
    title: Words(40).describe('The idea in two to four words ("Each doctor\'s day")'),
    why: Words(90).describe('What it shows at a glance, in one short line'),
    line: Words(60).describe('The live sentence at the top of the screen, as it would read on a busy day'),
    names: z.array(Words(24)).min(3).max(6).describe('Example words for the picture: the doctors, the dishes, the products…'),
  })).min(2).max(3),
}).superRefine((s, ctx) => {
  for (const [i, it] of s.items.entries()) {
    if (s.items.findIndex((x) => x.piece === it.piece) < i) ctx.addIssue({ code: 'custom', path: ['items', i, 'piece'], message: `"${it.piece}" is there already: each screen needs a different main piece` });
  }
});

/** Every kind, by the name the bot uses. */
export const KINDS = {
  tasks: TasksSchema,
  table: TableSchema,
  chart: ChartSchema,
  stats: StatsSchema,
  cards: CardsSchema,
  timeline: TimelineSchema,
  invoice: InvoiceSchema,
  match: MatchSchema,
  ui: A2uiSurfaceSchema,
  app: AppSchema,
  screens: ScreensSchema,
} as const;
export type Kind = keyof typeof KINDS;
export const KIND_NAMES = Object.keys(KINDS) as Kind[];
/** the kinds a bot may show; the others are the computer's own */
export const BOT_KINDS: string[] = KIND_NAMES.filter((k) => k !== 'app');
export type PropsOf<K extends Kind> = z.output<(typeof KINDS)[K]>;

export type TasksProps = PropsOf<'tasks'>;
export type TableProps = PropsOf<'table'>;
export type ChartProps = PropsOf<'chart'>;
export type StatsProps = PropsOf<'stats'>;
export type CardsProps = PropsOf<'cards'>;
export type TimelineProps = PropsOf<'timeline'>;
export type InvoiceProps = PropsOf<'invoice'>;
export type MatchProps = PropsOf<'match'>;
export type AppProps = PropsOf<'app'>;
export type ScreensProps = PropsOf<'screens'>;

export const isKind = (k: string): k is Kind => Object.hasOwn(KINDS, k);

/** A card's lifecycle: shown while the bot still works on it, filled in, or failed with the reason. */
export const STATUSES = ['loading', 'ready', 'error'] as const;
export type Status = (typeof STATUSES)[number];

/** The `component` part as the chat keeps it (packages/protocol PartSchema has the same shape, its props unchecked). */
export interface ComponentPart {
  type: 'component';
  id: string;
  kind: string;
  title?: string;
  status: Status;
  /** what the card says while loading, or why it failed */
  message?: string;
  props: Record<string, unknown>;
  /** one more with every change, by the bot or the user */
  rev: number;
  /** the buttons pressed on it, newest last */
  picks?: { action: string; item?: string; at: number }[];
  /** the card in words (markdown), for places that don't draw it: phones on older versions, Telegram, other bots */
  text: string;
}

export type CheckResult<T> = { ok: true; props: T } | { ok: false; error: string };

/** A zod error as one line a model can act on ("items.2.text: required"). */
export function issuesText(e: z.ZodError): string {
  return e.issues.slice(0, 6).map((i) => `${i.path.length ? i.path.join('.') : '(props)'}: ${i.message}`).join('; ');
}

/**
 * A kind's props, checked, with defaults filled in and every item given an id (its position, `1`, `2`…, when the bot
 * gave none), so clicks and the user's edits can name it.
 */
export function checkProps(kind: string, props: unknown): CheckResult<Record<string, unknown>> {
  if (!isKind(kind)) return { ok: false, error: `Unknown component "${kind}". Use one of: ${KIND_NAMES.join(', ')}.` };
  const r = KINDS[kind].safeParse(props ?? {});
  if (!r.success) return { ok: false, error: `The ${kind} props don't fit: ${issuesText(r.error)}` };
  const out = r.data as Record<string, unknown>;
  if (Array.isArray(out.items)) {
    const seen = new Set<string>();
    out.items = (out.items as Record<string, unknown>[]).map((it, i) => {
      let id = typeof it.id === 'string' && it.id ? it.id : String(i + 1);
      while (seen.has(id)) id = `${id}-${i + 1}`;
      seen.add(id);
      return 'id' in it || kind === 'tasks' || kind === 'cards' || kind === 'timeline' || kind === 'screens' ? { ...it, id } : it;
    });
  }
  return { ok: true, props: out };
}
