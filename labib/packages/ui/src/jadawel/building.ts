/**
 * How far an agent is with an app, read from what it does in its chat: the tools it runs in Jadawel say which table and
 * which page, with their names and fields, before either can be opened. Pure; AppBuilding.tsx draws it.
 */
import type { Message, Part } from '@appubot/protocol';

export const BUILD_STEPS = ['plan', 'table', 'screens', 'open'] as const;
export type BuildStep = (typeof BUILD_STEPS)[number];

export interface Building {
  /** the step under way; the ones before it are done */
  step: BuildStep;
  /** the app's name, once the agent has given it one */
  name?: string;
  /** its table's name and fields, once the agent has made it */
  table?: string;
  fields: string[];
}
/** The app an agent's card is about. */
export interface BuiltApp { cardId: string; name: string; url: string }

type Tool = Extract<Part, { type: 'tool_call' }>;
interface Call { tool: string; args: Record<string, unknown> }

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const line = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 60) : '');
const FIELDS_SHOWN = 6;

/** The Jadawel tools one tool call ran. */
function callsOf(p: Tool): Call[] {
  const tools = isObject(p.rawInput) ? p.rawInput.tools : undefined;
  if (!Array.isArray(tools)) return [];
  return tools.flatMap((x: unknown) => {
    const slug = isObject(x) && typeof x.tool_slug === 'string' ? /^JADAWEL(?:_DIRECT)?__(\w+)$/i.exec(x.tool_slug)?.[1] : undefined;
    return slug ? [{ tool: slug.toLowerCase(), args: isObject((x as Record<string, unknown>).arguments) ? (x as { arguments: Record<string, unknown> }).arguments : {} }] : [];
  });
}

export function buildingOf(messages: readonly Message[]): Building {
  const at: Building = { step: 'plan', fields: [] };
  const reach = (step: BuildStep) => { if (BUILD_STEPS.indexOf(step) > BUILD_STEPS.indexOf(at.step)) at.step = step; };
  for (const m of messages) {
    if (m.role !== 'agent') continue;
    for (const p of m.parts) {
      if (p.type !== 'tool_call' || p.status === 'failed') continue;
      for (const { tool, args } of callsOf(p)) {
        if (tool === 'create_table') {
          reach(p.status === 'completed' ? 'screens' : 'table');
          at.table = line(args.name) || at.table;
          const fields = Array.isArray(args.fields) ? args.fields.flatMap((f: unknown) => (isObject(f) && line(f.name) ? [line(f.name)] : [])) : [];
          if (fields.length) at.fields = fields.slice(0, FIELDS_SHOWN);
        } else if (tool === 'create_page_view' || tool === 'get_page_view') {
          reach('screens');
          at.name = line(args.name) || at.name;
        } else if (tool === 'update_page_view') {
          reach(p.status === 'completed' ? 'open' : 'screens');
          at.name = line(args.name) || at.name;
        }
      }
    }
  }
  return at;
}

/**
 * The part of a chat that is about one app: an agent has a single chat, which holds other work too. A person's message
 * and the replies to it go together; they are about the app when it was asked from the app's page (`asked`), or when a
 * reply put the app's card there.
 */
export function aboutApp(messages: readonly Message[], asked: ReadonlySet<string>, url?: string): Message[] {
  const turns: Message[][] = [];
  for (const m of messages) {
    if (m.role === 'user' || !turns.length) turns.push([m]);
    else turns[turns.length - 1]!.push(m);
  }
  return turns.filter((turn) => turn.some((m) => asked.has(m.id)) || (url !== undefined && builtApps(turn).some((x) => x.url === url))).flat();
}

/** The apps whose cards the agent put in these messages, oldest first. */
export function builtApps(messages: readonly Message[]): BuiltApp[] {
  return messages.flatMap((m) => (m.role === 'agent' ? m.parts : []).flatMap((p) => {
    if (p.type !== 'component' || p.kind !== 'app') return [];
    const { name, url } = p.props;
    return typeof url === 'string' && typeof name === 'string' ? [{ cardId: p.id, name, url }] : [];
  }));
}
