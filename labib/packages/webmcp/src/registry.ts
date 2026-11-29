/**
 * The tools a page offers, as the page's script reports them (./page.ts). The page is not trusted: whatever it sends is
 * read here into a bounded, plain list (so many tools, names of the spec's characters, descriptions and schemas of a
 * bounded size), and anything else is dropped.
 */

export interface PageToolAnnotations {
  /** the tool only reads: it changes nothing on the site */
  readOnlyHint?: boolean;
  /** what it answers may be someone else's words (a review, a message) */
  untrustedContentHint?: boolean;
}

export interface PageTool {
  name: string;
  title?: string;
  description: string;
  /** JSON Schema of its input (absent: the page did not say) */
  inputSchema?: Record<string, unknown>;
  annotations?: PageToolAnnotations;
}

export const MAX_TOOLS = 100;
export const MAX_DESCRIPTION = 4000;
export const MAX_SCHEMA_CHARS = 40_000;
/** the spec's tool name: 1 to 128 of ASCII letters, digits, `_`, `-` and `.` */
export const TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/;

const text = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined;
  // control characters (but new lines and tabs) carry nothing a bot needs, and can hide words
  const t = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g, '').trim();
  return t ? (t.length > max ? `${t.slice(0, max)}…` : t) : undefined;
};

function schemaOf(v: unknown): Record<string, unknown> | undefined {
  let s = v;
  if (typeof s === 'string') { try { s = JSON.parse(s); } catch { return undefined; } }
  if (!s || typeof s !== 'object' || Array.isArray(s)) return undefined;
  let json: string | undefined;
  try { json = JSON.stringify(s); } catch { return undefined; }
  if (!json || json.length > MAX_SCHEMA_CHARS) return undefined;
  return JSON.parse(json) as Record<string, unknown>;
}

/** One tool of the page's report, or undefined when it is not a tool. */
export function readTool(v: unknown): PageTool | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>;
  if (typeof r.name !== 'string' || !TOOL_NAME.test(r.name)) return undefined;
  const description = text(r.description, MAX_DESCRIPTION) ?? '';
  const title = text(r.title, 200);
  const inputSchema = schemaOf(r.inputSchema);
  const a = r.annotations && typeof r.annotations === 'object' ? (r.annotations as Record<string, unknown>) : undefined;
  const annotations: PageToolAnnotations = {};
  if (a?.readOnlyHint === true) annotations.readOnlyHint = true;
  if (a?.untrustedContentHint === true) annotations.untrustedContentHint = true;
  return {
    name: r.name, description,
    ...(title ? { title } : {}),
    ...(inputSchema ? { inputSchema } : {}),
    ...(Object.keys(annotations).length ? { annotations } : {}),
  };
}

/** The page's whole report (a JSON array, or the array itself): its tools, one per name, at most `MAX_TOOLS`. */
export function readTools(report: unknown): PageTool[] {
  let list = report;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { return []; } }
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: PageTool[] = [];
  for (const v of list) {
    const t = readTool(v);
    if (!t || seen.has(t.name)) continue;
    seen.add(t.name);
    out.push(t);
    if (out.length >= MAX_TOOLS) break;
  }
  return out;
}
