/**
 * MCP Apps, the `io.modelcontextprotocol/ui` extension (SEP-1865), as Labib follows it: the stable specification
 * 2026-01-26 (https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx), with the
 * draft's one clarification that a resource's `_meta.ui` may sit on its `resources/read` content item (preferred) or
 * its listing entry. Only what a host needs is here: the names, the shapes Labib reads, and how a tool says it has an
 * interface. Every name below is the specification's own.
 */

export const EXTENSION_ID = 'io.modelcontextprotocol/ui';
/** the one content type of the first version: an HTML5 document */
export const RESOURCE_MIME_TYPE = 'text/html;profile=mcp-app';
/** the protocol version between the host and the view (`ui/initialize`) */
export const PROTOCOL_VERSION = '2026-01-26';
export const UI_SCHEME = 'ui://';

/** What Labib says of itself when it connects to a connector's server (`initialize`'s `capabilities.extensions`). */
export function clientCapabilities(): { extensions: Record<string, { mimeTypes: string[] }> } {
  return { extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } } };
}

export type Visibility = 'model' | 'app';

/** A tool's `_meta.ui` as Labib keeps it. */
export interface ToolUi {
  /** the `ui://` resource that draws the tool's result */
  resourceUri?: string;
  /** who may call the tool; absent: both (`["model", "app"]`) */
  visibility?: Visibility[];
}

/** `_meta.ui.csp`: the origins the view may reach, by kind. */
export interface ResourceCsp {
  connectDomains?: string[];
  resourceDomains?: string[];
  frameDomains?: string[];
  baseUriDomains?: string[];
}

/** `_meta.ui.permissions`: the browser features the view asks for. */
export type ResourcePermissions = {
  camera?: Record<string, never>;
  microphone?: Record<string, never>;
  geolocation?: Record<string, never>;
  clipboardWrite?: Record<string, never>;
};

/** A UI resource's `_meta.ui` as Labib keeps it (`domain` is host-specific and Labib gives none). */
export interface ResourceUi {
  csp?: ResourceCsp;
  permissions?: ResourcePermissions;
  prefersBorder?: boolean;
}

/** An MCP `CallToolResult`, as loosely as it is passed on. */
export type ToolResult = {
  content: unknown[];
  structuredContent?: unknown;
  isError?: boolean;
  _meta?: Record<string, unknown>;
};

/** The tool as the view is told of it (`hostContext.toolInfo.tool`). */
export interface ToolInfo {
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * A tool's interface, from its `_meta`: `_meta.ui` (`resourceUri`, `visibility`), and the deprecated flat
 * `_meta["ui/resourceUri"]` the specification still names. Undefined when it says nothing Labib can use.
 */
export function toolUi(meta: unknown): ToolUi | undefined {
  if (!isObj(meta)) return undefined;
  const ui = isObj(meta.ui) ? meta.ui : {};
  const raw = typeof ui.resourceUri === 'string' ? ui.resourceUri : typeof meta['ui/resourceUri'] === 'string' ? meta['ui/resourceUri'] : undefined;
  const resourceUri = raw && raw.startsWith(UI_SCHEME) && raw.length <= 2048 ? raw : undefined;
  const visibility = Array.isArray(ui.visibility) ? [...new Set(ui.visibility.filter((v): v is Visibility => v === 'model' || v === 'app'))] : undefined;
  if (!resourceUri && !visibility) return undefined;
  return { ...(resourceUri ? { resourceUri } : {}), ...(visibility ? { visibility } : {}) };
}

/** The agent may see and call it: its visibility includes "model" (the default). */
export const visibleToModel = (ui: ToolUi | undefined): boolean => !ui?.visibility || ui.visibility.includes('model');
/** A view of the same server may call it: its visibility includes "app" (the default). */
export const visibleToApp = (ui: ToolUi | undefined): boolean => !ui?.visibility || ui.visibility.includes('app');

const strings = (v: unknown, max = 32): string[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 512).slice(0, max) : undefined;

/** A resource's `_meta.ui`, read leniently: anything not of its shape is left out. */
export function resourceUi(meta: unknown): ResourceUi | undefined {
  const ui = isObj(meta) && isObj(meta.ui) ? meta.ui : undefined;
  if (!ui) return undefined;
  const out: ResourceUi = {};
  if (isObj(ui.csp)) {
    const csp: ResourceCsp = {};
    for (const k of ['connectDomains', 'resourceDomains', 'frameDomains', 'baseUriDomains'] as const) {
      const list = strings(ui.csp[k]);
      if (list?.length) csp[k] = list;
    }
    out.csp = csp;
  }
  if (isObj(ui.permissions)) {
    const p: ResourcePermissions = {};
    for (const k of ['camera', 'microphone', 'geolocation', 'clipboardWrite'] as const) if (isObj(ui.permissions[k])) p[k] = {};
    out.permissions = p;
  }
  if (typeof ui.prefersBorder === 'boolean') out.prefersBorder = ui.prefersBorder;
  return out;
}

/** the most of a tool's result a chat message keeps (its JSON); past it, only its text */
export const RESULT_KEPT_CHARS = 100_000;
/** the most of a tool's input a chat message keeps (its JSON) */
export const INPUT_KEPT_CHARS = 50_000;

/** A tool's result as the chat keeps it: the specification's fields only, small enough for a message. */
export function keptResult(raw: unknown): ToolResult {
  const r = isObj(raw) ? raw : {};
  const content = Array.isArray(r.content) ? r.content.filter(isObj) : [];
  const full: ToolResult = {
    content,
    ...(r.structuredContent !== undefined ? { structuredContent: r.structuredContent } : {}),
    ...(r.isError === true ? { isError: true } : {}),
    ...(isObj(r._meta) ? { _meta: r._meta } : {}),
  };
  if (JSON.stringify(full).length <= RESULT_KEPT_CHARS) return full;
  // too large to keep whole: its text, cut
  const text = resultText(full).slice(0, RESULT_KEPT_CHARS / 2);
  return { content: [{ type: 'text', text }], ...(full.isError ? { isError: true } : {}) };
}

/** A tool's input as the chat keeps it (an object, small enough for a message; else none). */
export function keptInput(raw: unknown): Record<string, unknown> {
  if (!isObj(raw)) return {};
  return JSON.stringify(raw).length <= INPUT_KEPT_CHARS ? raw : {};
}

/** The words of a tool's result: its text content, else its structured content as JSON. */
export function resultText(r: Pick<ToolResult, 'content' | 'structuredContent'>): string {
  const text = r.content.flatMap((c) => (isObj(c) && c.type === 'text' && typeof c.text === 'string' ? [c.text] : [])).join('\n').trim();
  if (text) return text;
  return r.structuredContent !== undefined ? JSON.stringify(r.structuredContent) : '';
}

/**
 * The plain line that stands for an app where it can't be drawn (the phone, Telegram, another bot reading the chat):
 * the app named by its connector and tool, then the tool's words.
 */
export function fallbackLine(p: { connector: string; tool: string; text: string }, max = 600): string {
  const words = p.text.replace(/\s+/g, ' ').trim();
  const cut = words.length > max ? `${words.slice(0, max - 1)}…` : words;
  return `[${p.connector} app (${p.tool})]${cut ? ` ${cut}` : ''}`;
}
