/**
 * The declarative card (`ui`): a layout the bot describes in A2UI v1.0's form (https://a2ui.org/specification/v1.0-a2ui/)
 * from the basic catalog's parts, which Labib draws with its own. What a `createSurface` message carries is what the
 * card's props hold: a flat list of components, one of them `root`, each naming its children by id, and a data model
 * the components bind to with `{"@path": "/json/pointer"}`. Inputs write to the data model as the user types (kept on
 * the card, so it survives a reload and shows on the phone); a Button's `action.event` goes to the bot with its
 * context resolved at the moment it was pressed.
 *
 * Kept to what Labib can draw well: every basic-catalog component, literal and `@path` values, template lists, and the
 * formatting functions (`formatNumber`, `formatCurrency`, `formatDate`, `formatString`, `pluralize`, `not`, `and`, `or`)
 * plus `openUrl` as a Button's local action. The checks (`@checks`) and agent/renderer function calls are not taken.
 */
import { z } from 'zod';

export const A2UI_VERSION = '1.0';
export const A2UI_CATALOG = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';

export const A2UI_COMPONENTS = [
  'Text', 'Image', 'Icon', 'Video', 'AudioPlayer', 'Row', 'Column', 'List', 'Card', 'Tabs', 'Modal', 'Divider',
  'Button', 'TextField', 'CheckBox', 'ChoicePicker', 'Slider', 'DateTimeInput',
] as const;
export type A2uiComponentName = (typeof A2UI_COMPONENTS)[number];

/** an id as the spec has them (UAX #31: `user_card`, never `user-card`) */
const COMPONENT_ID = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
export const A2UI_MAX_COMPONENTS = 200;
const DATA_MODEL_MAX_CHARS = 64_000;

/** One entry of the flat list: its id, its type, and its properties beside them. */
export const A2uiComponentSchema = z.object({
  id: z.string().regex(COMPONENT_ID, 'an id is letters, digits and _ and starts with a letter or _ ("user_card")'),
  component: z.enum(A2UI_COMPONENTS),
}).catchall(z.unknown());
export type A2uiComponent = z.infer<typeof A2uiComponentSchema>;

export const A2uiSurfaceSchema = z.object({
  title: z.string().trim().max(120).optional(),
  subtitle: z.string().trim().max(300).optional(),
  components: z.array(A2uiComponentSchema).min(1).max(A2UI_MAX_COMPONENTS),
  dataModel: z.record(z.string(), z.unknown()).default({}),
  /** the whole data model goes to the bot with every button press (A2UI's `sendDataModel`) */
  sendDataModel: z.boolean().default(false),
}).superRefine((s, ctx) => {
  for (const issue of surfaceIssues(s.components)) ctx.addIssue({ code: 'custom', path: ['components'], message: issue });
  if (JSON.stringify(s.dataModel).length > DATA_MODEL_MAX_CHARS) ctx.addIssue({ code: 'custom', path: ['dataModel'], message: `is over ${DATA_MODEL_MAX_CHARS} characters` });
});
export type A2uiSurface = z.output<typeof A2uiSurfaceSchema>;

/** The ids a component names as its children (`children`, `child`, Tabs' and Modal's slots), not a template's. */
export function childIds(c: A2uiComponent): string[] {
  const out: string[] = [];
  const add = (v: unknown) => { if (typeof v === 'string') out.push(v); };
  if (Array.isArray(c.children)) c.children.forEach(add);
  add(c.child);
  if (c.component === 'Tabs' && Array.isArray(c.tabs)) for (const t of c.tabs) if (t && typeof t === 'object') add((t as Record<string, unknown>).child);
  if (c.component === 'Modal') { add(c.trigger); add(c.content); }
  return out;
}

/** A List's template (`children: { path, componentId }`), when it has one. */
export function templateOf(c: A2uiComponent): { path: string; componentId: string } | undefined {
  const ch = c.children;
  if (ch && typeof ch === 'object' && !Array.isArray(ch)) {
    const t = ch as Record<string, unknown>;
    if (typeof t.path === 'string' && typeof t.componentId === 'string') return { path: t.path, componentId: t.componentId };
  }
  return undefined;
}

/** What would keep the layout from drawing: a missing root, an id twice, a child that isn't there, a loop. */
export function surfaceIssues(components: readonly A2uiComponent[]): string[] {
  const issues: string[] = [];
  const byId = new Map<string, A2uiComponent>();
  for (const c of components) {
    if (byId.has(c.id)) issues.push(`the id "${c.id}" is used twice`);
    byId.set(c.id, c);
  }
  if (!byId.has('root')) issues.push('one component must have the id "root"');
  for (const c of components) {
    for (const id of childIds(c)) if (!byId.has(id)) issues.push(`${c.id} names a child "${id}" that isn't in the list`);
    const t = templateOf(c);
    if (t && !byId.has(t.componentId)) issues.push(`${c.id}'s template "${t.componentId}" isn't in the list`);
    if ((c.component === 'Button' || c.component === 'Card') && typeof c.child !== 'string') issues.push(`${c.id} (${c.component}) needs a "child" id`);
    if (c.component === 'Button' && !isActionLike(c.action)) issues.push(`${c.id} (Button) needs an "action": {"event": {"name": "…"}} or {"functionCall": {"call": "openUrl", "args": {"url": "…"}}}`);
  }
  // a loop would never finish drawing
  const state = new Map<string, 1 | 2>();
  const visit = (id: string, trail: string[]): void => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) { issues.push(`the layout loops: ${[...trail, id].join(' → ')}`); return; }
    state.set(id, 1);
    const c = byId.get(id);
    if (c) {
      for (const k of childIds(c)) visit(k, [...trail, id]);
      const t = templateOf(c);
      if (t) visit(t.componentId, [...trail, id]);
    }
    state.set(id, 2);
  };
  if (byId.has('root')) visit('root', []);
  return [...new Set(issues)].slice(0, 8);
}

function isActionLike(a: unknown): boolean {
  if (!a || typeof a !== 'object') return false;
  const o = a as Record<string, unknown>;
  const ev = o.event as Record<string, unknown> | undefined;
  if (ev && typeof ev === 'object' && typeof ev.name === 'string' && ev.name.trim()) return true;
  const fc = o.functionCall as Record<string, unknown> | undefined;
  return !!fc && typeof fc === 'object' && (typeof fc.call === 'string' || typeof fc['@call'] === 'string');
}

/* ------------------------------------------------------------------ JSON Pointer (RFC 6901) */

export function pointerTokens(pointer: string): string[] {
  if (pointer === '' || pointer === '/') return [];
  const p = pointer.startsWith('/') ? pointer.slice(1) : pointer;
  return p.split('/').map((t) => t.replace(/~1/g, '/').replace(/~0/g, '~'));
}

/** `path` read from the data model; a relative one (no leading /) from `scope`, a template item's own pointer. */
export function resolvePath(path: string, scope = ''): string {
  if (path.startsWith('/')) return path;
  const base = scope.endsWith('/') ? scope.slice(0, -1) : scope;
  return `${base}/${path}`;
}

export function getAt(model: unknown, pointer: string): unknown {
  let cur: unknown = model;
  for (const t of pointerTokens(pointer)) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = Array.isArray(cur) ? cur[Number(t)] : (cur as Record<string, unknown>)[t];
  }
  return cur;
}

/** A copy of `model` with `value` at `pointer` (made where missing; `null` removes the key, as updateDataModel does). */
export function setAt<T>(model: T, pointer: string, value: unknown): T {
  const tokens = pointerTokens(pointer);
  if (!tokens.length) return (value ?? {}) as T;
  const root: unknown = structuredClone(model ?? {});
  let cur = root as Record<string, unknown>;
  for (const [i, t] of tokens.entries()) {
    const last = i === tokens.length - 1;
    if (last) {
      if (Array.isArray(cur)) {
        const n = t === '-' ? cur.length : Number(t);
        if (value === null) cur.splice(n, 1); else cur[n] = value;
      } else if (value === null) delete cur[t];
      else cur[t] = value;
      break;
    }
    const nextIsIndex = /^\d+$|^-$/.test(tokens[i + 1]!);
    const key = Array.isArray(cur) ? Number(t) : t;
    let next = (cur as Record<string | number, unknown>)[key];
    if (next === null || typeof next !== 'object') {
      next = nextIsIndex ? [] : {};
      (cur as Record<string | number, unknown>)[key] = next;
    }
    cur = next as Record<string, unknown>;
  }
  return root as T;
}

/* ------------------------------------------------------------------ dynamic values */

/** What a property says, resolved: a literal as is, `{"@path"}` from the data model, `{"@call"}` worked out. */
export function evalValue(v: unknown, model: unknown, scope = '', locale = 'en'): unknown {
  if (Array.isArray(v)) return v.map((x) => evalValue(x, model, scope, locale));
  if (!v || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  if (typeof o['@path'] === 'string') return getAt(model, resolvePath(o['@path'], scope));
  if (typeof o['@call'] === 'string') return callFunction(o['@call'], (o.args ?? {}) as Record<string, unknown>, model, scope, locale);
  return v;
}

/** A value as text (A2UI's interpolation: numbers and booleans as written, null as nothing, objects as JSON). */
export function asText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try { return JSON.stringify(v); } catch { return ''; }
}

function callFunction(name: string, rawArgs: Record<string, unknown>, model: unknown, scope: string, locale: string): unknown {
  const args = Object.fromEntries(Object.entries(rawArgs).map(([k, x]) => [k, evalValue(x, model, scope, locale)]));
  const num = (x: unknown) => (typeof x === 'number' ? x : Number(x));
  try {
    switch (name) {
      case 'formatNumber': {
        const n = num(args.value);
        if (!Number.isFinite(n)) return '';
        const d = typeof args.decimals === 'number' ? args.decimals : undefined;
        return new Intl.NumberFormat(locale, d === undefined ? {} : { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
      }
      case 'formatCurrency': {
        const n = num(args.value);
        if (!Number.isFinite(n)) return '';
        return new Intl.NumberFormat(locale, { style: 'currency', currency: typeof args.currency === 'string' ? args.currency : 'SAR' }).format(n);
      }
      case 'formatDate': {
        const d = new Date(asText(args.value));
        if (Number.isNaN(d.getTime())) return asText(args.value);
        const style = args.format === 'short' || args.format === 'long' || args.format === 'medium' ? args.format : 'medium';
        return new Intl.DateTimeFormat(locale, { dateStyle: style }).format(d);
      }
      case 'formatString': {
        // "${/user/name} has ${count} items": pointers in ${} read from the data model, relative ones from the template item
        const tpl = asText(args.value);
        return tpl.replace(/\$\{([^}]+)\}/g, (_, p: string) => asText(getAt(model, resolvePath(p.trim(), scope))));
      }
      case 'pluralize': {
        const n = num(args.count ?? args.value);
        const rule = new Intl.PluralRules(locale).select(n);
        const pick = args[rule] ?? args.other;
        return asText(pick).replace(/#/g, String(n));
      }
      case 'not': return !args.value;
      case 'and': return Array.isArray(args.values) ? args.values.every(Boolean) : !!args.value;
      case 'or': return Array.isArray(args.values) ? args.values.some(Boolean) : !!args.value;
      default: return undefined;
    }
  } catch {
    return undefined;
  }
}

/** A Button's action, read: an event for the bot, or a local link to open. */
export type ButtonAction =
  | { kind: 'event'; name: string; context: Record<string, unknown>; userMessage?: string }
  | { kind: 'openUrl'; url: string }
  | { kind: 'none' };

export function buttonAction(action: unknown, model: unknown, scope = '', locale = 'en'): ButtonAction {
  if (!action || typeof action !== 'object') return { kind: 'none' };
  const a = action as Record<string, unknown>;
  const ev = a.event as Record<string, unknown> | undefined;
  if (ev && typeof ev === 'object' && typeof ev.name === 'string') {
    const raw = (ev.context && typeof ev.context === 'object' ? ev.context : {}) as Record<string, unknown>;
    const context = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, evalValue(v, model, scope, locale)]));
    const um = evalValue(ev.userMessage, model, scope, locale);
    return { kind: 'event', name: ev.name, context, ...(typeof um === 'string' && um.trim() ? { userMessage: um.trim() } : {}) };
  }
  const fc = a.functionCall as Record<string, unknown> | undefined;
  const call = fc && (typeof fc.call === 'string' ? fc.call : typeof fc['@call'] === 'string' ? fc['@call'] : undefined);
  if (fc && call === 'openUrl') {
    const args = (fc.args ?? {}) as Record<string, unknown>;
    const url = asText(evalValue(args.url, model, scope, locale));
    if (/^https?:\/\//i.test(url)) return { kind: 'openUrl', url };
  }
  return { kind: 'none' };
}

/**
 * The card in words, for places that don't draw it: the layout's text, labels and current values in reading order,
 * buttons as [Label]. Template lists are written out item by item.
 */
export function surfaceText(s: { components: readonly A2uiComponent[]; dataModel?: unknown }, locale = 'en'): string {
  const byId = new Map(s.components.map((c) => [c.id, c]));
  const lines: string[] = [];
  const seen = new Set<string>();
  const walk = (id: string, scope: string, depth: number): void => {
    const c = byId.get(id);
    if (!c || depth > 40) return;
    const key = `${scope}|${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    const val = (k: string) => asText(evalValue(c[k], s.dataModel, scope, locale)).trim();
    switch (c.component) {
      case 'Text': { const t = val('text'); if (t) lines.push(t); break; }
      case 'Image': { const d = val('description'); if (d) lines.push(`[image: ${d}]`); break; }
      case 'TextField': case 'DateTimeInput': case 'Slider': { const l = val('label'); const v = val('value'); if (l || v) lines.push(`${l || 'Value'}: ${v || '—'}`); break; }
      case 'CheckBox': { const v = evalValue(c.value, s.dataModel, scope, locale); lines.push(`${v ? '☑' : '☐'} ${val('label')}`); break; }
      case 'ChoicePicker': {
        const picked = evalValue(c.value, s.dataModel, scope, locale);
        const list = Array.isArray(picked) ? picked.map(asText) : picked ? [asText(picked)] : [];
        const opts = Array.isArray(c.options) ? (c.options as Record<string, unknown>[]) : [];
        const names = opts.filter((o) => list.includes(asText(o.value))).map((o) => asText(evalValue(o.label, s.dataModel, scope, locale)));
        lines.push(`${val('label') || 'Choice'}: ${names.join(', ') || '—'}`);
        break;
      }
      case 'Button': {
        const child = typeof c.child === 'string' ? byId.get(c.child) : undefined;
        const label = child?.component === 'Text' ? asText(evalValue(child.text, s.dataModel, scope, locale)).trim() : '';
        if (label) lines.push(`[${label}]`);
        return;
      }
      default: break;
    }
    const t = templateOf(c);
    if (t) {
      const base = resolvePath(t.path, scope);
      const items = getAt(s.dataModel, base);
      if (Array.isArray(items)) items.slice(0, 50).forEach((_, i) => walk(t.componentId, `${base}/${i}`, depth + 1));
    }
    if (c.component === 'Tabs' && Array.isArray(c.tabs)) {
      for (const tab of c.tabs as Record<string, unknown>[]) {
        const title = asText(evalValue(tab.title, s.dataModel, scope, locale)).trim();
        if (title) lines.push(`**${title}**`);
        if (typeof tab.child === 'string') walk(tab.child, scope, depth + 1);
      }
      return;
    }
    for (const k of childIds(c)) walk(k, scope, depth + 1);
  };
  walk('root', '', 0);
  return lines.join('\n');
}
