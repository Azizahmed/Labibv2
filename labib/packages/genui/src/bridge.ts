/**
 * The bot's card tools as the MCP bridge offers them (packages/mcp-bridge/src/bridge.ts registers each with one
 * call into the gateway, `agent.ui`). The descriptions are the bot's whole guide to the cards, so each kind's props
 * are spelled out here; the props themselves are checked on the computer (schema.ts) and a card that doesn't fit
 * comes back as an error saying what to fix.
 */
import { z } from 'zod';
import { OpSchema } from './ops';
import { BOT_KINDS, STATUSES } from './schema';

const KIND_GUIDE = [
  'tasks: {items: [{id?, text, done?, note?, due?}], editable? (default true: the user can tick, add and remove items)}. A checklist or to-do list; the user\'s ticks come back to you.',
  'table: {columns: [{key, label, align? "start"|"center"|"end", format? "text"|"number"|"currency"|"percent" (12 means 12%)|"date" (ISO, 2026-12-01), currency?}], rows: [{<key>: value}], highlight? [row indexes], caption?}. Comparisons, prices, schedules, anything in rows.',
  'chart: {kind "bar"|"line"|"area"|"pie"|"donut", labels: [..], series: [{name, values: [number|null, one per label]}], unit?, stacked?, horizontal?}. Pie and donut take one series.',
  'stats: {items: [{label, value, unit?, change? ("+12%"), trend? "up"|"down"|"flat", good? "up"|"down" (which way is good news), note?}]}. Key numbers at a glance.',
  'cards: {items: [{id?, title, subtitle?, description?, image? (https URL or an absolute path on this computer), badge?, price?, fields? [{label, value}], url?, source? (the source\'s name as the site writes it), date? (the date the source gives), unconfirmed? (true when only one source says it), actions? [{id, label, style? "primary"|"secondary"|"danger"}]}], layout? "list"|"grid"}. Options to choose from (flights, hotels, products, places, people, files) and items of news or findings, each with its link, source and date.',
  'timeline: {items: [{id?, time?, title, detail?, status? "done"|"current"|"upcoming"|"failed"}]}. Steps, an itinerary, a history, progress through a plan.',
  'invoice: {number?, date?, due?, status? "draft"|"sent"|"paid"|"overdue", from? {name, lines?}, to? {name, lines?}, currency (ISO, default "SAR"), lines: [{description, qty?, unitPrice}], taxRate? (percent, 15 for Saudi VAT), discount? (amount), notes?}. Totals are worked out for you.',
  'match: {competition?, status? "finished" (default)|"live"|"upcoming"|"postponed", minute? (a live match), home: {name, logo? (optional — omit for clubs and Labib automatically fetches official crests; never waste a search looking for badge URLs), score?, scorers? [{name, minute?, note?}]}, away: {the same}, date?, venue?, note? ("4-3 on penalties"), source?, url? (the source page), unconfirmed?}. A match\'s score box: both badges, the score, who scored, when and where. Scores for both sides or neither.',
  'screens: {title?, items: [exactly three of {piece "day"|"tickets"|"shelf"|"building"|"amounts"|"people"|"month"|"list"|"figures", title, why, line, names: [3 to 6 example words]}]}. Only for a new app in Jadawel, before you build it: three first screens that differ in their main piece, to choose one of. Labib draws the pictures and the buttons.',
  'ui: a free layout in A2UI v1.0 (declarative UI) when no kind above fits, e.g. a small form: {components: [flat list], dataModel?: {..}, sendDataModel?: bool}. Each component is {id (letters, digits, _), component, ...its properties}; exactly one has id "root"; containers name children by id. Components: Text {text (markdown), variant? "body"|"caption"}, Image {url, description?, fit?, variant? "icon"|"avatar"|"smallFeature"|"mediumFeature"|"largeFeature"|"header"}, Icon {name}, Row/Column {children: [ids], justify?, align?} (a child may carry weight), List {children: [ids] or {path, componentId} to repeat a template over a data-model list, direction?}, Card {child}, Tabs {tabs: [{title, child}]}, Modal {trigger, content}, Divider {axis?}, Button {child (a Text id), variant? "default"|"primary"|"borderless", action: {event: {name, context?: {..}}} or {functionCall: {call: "openUrl", args: {url}}}}, TextField {label, value, placeholder?, variant? "shortText"|"longText"|"number"|"obscured"}, CheckBox {label, value}, ChoicePicker {label?, options: [{label, value}], value: [..], variant? "mutuallyExclusive"|"multipleSelection", displayStyle? "checkbox"|"chips"}, Slider {label?, value, min?, max, steps?}, DateTimeInput {label?, value, enableDate?, enableTime?}, Video {url}, AudioPlayer {url}. Any value may be bound to the data model as {"@path": "/contact/email"} (inside a template, a path without the leading / is the item\'s own); inputs write there as the user types. Pressing a Button sends you its event name with its context resolved (and the whole data model when sendDataModel is true).',
].map((l) => `- ${l}`).join('\n');

/**
 * Which kind for which question, and one worked answer (the owner's test of 2026-12-10: a club's news and its last
 * result came back as paragraphs and bullet lists). A rule and an example in the tool's own description, because that is
 * what a model has in front of it when it decides how to answer; the same example is checked against the schema in the
 * tests, so it can't drift from what the computer accepts.
 */
export const CARD_EXAMPLE_CALLS: { component: string; props: Record<string, unknown> }[] = [
  {
    component: 'match',
    props: {
      competition: 'دوري روشن السعودي', status: 'finished',
      home: { name: 'الهلال', score: 2, scorers: [{ name: 'سالم الدوسري', minute: '45+2' }, { name: 'مالكوم', minute: '71' }] },
      away: { name: 'الخلود', score: 0 },
      date: '4 ديسمبر 2026', venue: 'المملكة أرينا', source: 'الدوري السعودي للمحترفين', url: 'https://www.spl.com.sa/ar/match/1234',
    },
  },
  {
    component: 'cards',
    props: {
      title: 'آخر أخبار الهلال', layout: 'list',
      items: [
        { title: 'الهلال يعاود تدريباته استعدادا للخلود', description: 'سطر واحد يلخّص الخبر.', source: 'الرياضية', date: '9 ديسمبر 2026', url: 'https://arriyadiyah.com/123456' },
        { title: 'أنباء عن تجديد عقد المدرب', source: 'كووورة', date: '8 ديسمبر 2026', url: 'https://www.kooora.com/news/98765', unconfirmed: true },
      ],
    },
  },
];
const CARD_RULES = [
  'Which kind, by what was asked. A match or a result (a score, "the last match", a fixture): match, one per match. News, findings, search results, products, places: cards, one item per piece with its source, date and url (unconfirmed: true where only one source says it). A league table, a list of fixtures, prices or anything else in rows: table. A few key numbers: stats. Numbers over time or to compare: chart. Steps, a plan, a day\'s schedule: timeline.',
  'An answer with several parts takes several calls, in the order the user would read them (the score box, then the news, then the fixtures table) — issue all show_component calls in parallel in the SAME turn with status "ready" directly — and then one or two lines of text of your own: what stands out, what you could not confirm, which source would not open. Never the cards\' content again as paragraphs or bullets.',
  'Names of clubs, people, places and competitions are written in the user\'s language, as the source page itself spells them there (in an Arabic chat «الخلود», never "Al-Kholood", and never a word half in Arabic letters and half in Latin ones). When your sources are in another language, look the name up on a page in the user\'s language before you write it.',
  'Latest news means recent: an item older than about a week goes in a second cards card titled as older news (its date on it), or is left out.',
  `Example. The user asked in Arabic for a club's news and its last result. Two calls, then a short line:\n${CARD_EXAMPLE_CALLS.map((c) => `show_component ${JSON.stringify(c)}`).join('\n')}`,
].map((l) => `- ${l}`).join('\n');

/** loaded up front in Claude Code (no tool-search turn first): see `registerGenuiTools` */
const ALWAYS_LOAD = { 'anthropic/alwaysLoad': true } as const;

export const genuiTools = {
  show_component: {
    description: 'Show the user a card in the chat, drawn by Labib from data you give: a task list, a table, a chart, key numbers, cards with a picture and a link, a timeline, an invoice, a match\'s score box, or a free A2UI layout. This is how you answer in Labib whenever the answer has a shape: rows to compare, numbers, a list of items or news with their links, steps, dates, a score. Show the card instead of writing the same thing out as markdown, in a routine\'s result as much as in a reply to the user, and use several cards when the answer has several parts (a score box, then a table, then the news). Plain text is for a short answer, a conversation or an explanation. Prefer a card to show_page when one of these kinds fits (it is faster, looks like the app in light and dark, Arabic and English, and the user can interact with it). Write a card\'s words (title, labels, notes) in the user\'s language. Every kind also takes title?, subtitle? and actions? (buttons for the whole card: [{id, label, style?}]). The user\'s clicks on buttons reach you as their next message, naming the action and the item; their ticks, additions and edits change the card itself, which you read with read_component and hear about at your next turn. For normal answers, gather your data first and emit all cards directly with status "ready" in parallel in ONE turn (only use status "loading" + update_component for a genuinely long multi-step background job). After showing it, write only a short line of your own; don\'t repeat what the card shows.\nRules:\n' + CARD_RULES + '\nKinds and their props:\n' + KIND_GUIDE,
    input: z.object({
      component: z.enum(BOT_KINDS as [string, ...string[]]).describe('Which kind of card'),
      props: z.record(z.string(), z.unknown()).default({}).describe('The card\'s data, as its kind takes it (see the description). Give ids to items you will update or that carry buttons.'),
      status: z.enum(STATUSES).default('ready').describe('"loading" to show it while you get the data (props may hold just title), "ready" once filled in, "error" if it failed'),
      message: z.string().max(300).optional().describe('What it says while loading, or why it failed'),
    }),
  },
  update_component: {
    description: 'Change a card you showed in this chat (by the id show_component gave): fill in a loading one (props, status "ready"), mark it failed (status "error", message), or change it live as things move on (a price drops, a step is done, a new row arrives). Send props to replace them all, or ops to change parts: {op "set"|"remove"|"append"|"merge", path, value?}, where a path is slash-separated keys (/title, /dataModel/contact/email), a list position (/items/0), "-" for the end of a list (/items/-), or @id for the item with that id (/items/@milk/done). The card is the same state the user edits: read_component first if they may have changed it.',
    input: z.object({
      id: z.string().min(1).describe('The card\'s id'),
      props: z.record(z.string(), z.unknown()).optional().describe('All its props, replacing what it has'),
      ops: z.array(OpSchema).max(50).optional().describe('Changes to parts of its props, in order'),
      status: z.enum(STATUSES).optional(),
      message: z.string().max(300).optional(),
    }),
  },
  read_component: {
    description: 'Read a card you showed in this chat as it is now, with the user\'s changes (ticked tasks, added items, what they typed in a form) and the buttons they pressed; without an id, list your cards in this chat.',
    input: z.object({ id: z.string().optional().describe('The card\'s id; leave out to list them') }),
  },
} as const;

export type GenuiToolName = keyof typeof genuiTools;
/** which `agent.ui` operation each tool is */
export const GENUI_OPS: Record<GenuiToolName, 'show' | 'update' | 'read'> = { show_component: 'show', update_component: 'update', read_component: 'read' };

/**
 * Registers the card tools on an MCP server through `register` (the bridge's own `server.registerTool`), each calling
 * the gateway with `call(op, args)`.
 *
 * Each is marked `anthropic/alwaysLoad`. Claude Code puts a server's tools behind its tool search when there are many
 * (the bridge has more than fifty): the model then sees only a tool's name until it searches for it, never the
 * description above, and answers in text instead. The page tools were already loaded up front (item 75) while the
 * cards were not, which is why an agent on Claude Code read the pages and then wrote the result out as paragraphs
 * (the owner's test of 2026-12-10). Other engines ignore the mark and list every tool anyway.
 */
export function registerGenuiTools(
  register: (name: GenuiToolName, def: { description: string; inputSchema: z.ZodRawShape; _meta: Record<string, unknown> }, run: (args: Record<string, unknown>) => Promise<{ content: { type: 'text'; text: string }[]; isError?: boolean }>) => void,
  call: (op: 'show' | 'update' | 'read', args: Record<string, unknown>) => Promise<{ text: string; isError?: boolean }>,
): void {
  for (const name of Object.keys(genuiTools) as GenuiToolName[]) {
    const t = genuiTools[name];
    register(name, { description: t.description, inputSchema: t.input.shape, _meta: { ...ALWAYS_LOAD } }, async (args) => {
      try {
        const r = await call(GENUI_OPS[name], args);
        return { content: [{ type: 'text', text: r.text }], ...(r.isError ? { isError: true } : {}) };
      } catch (e) {
        return { content: [{ type: 'text', text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
  }
}
