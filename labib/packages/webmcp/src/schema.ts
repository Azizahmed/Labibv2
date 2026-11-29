/**
 * The input check of `web_call`: a page's tool says what it takes as JSON Schema (`inputSchema`), and a bot's input is
 * held to it before anything runs on the page. Chromium does not check it itself (Electron 44 hands any input to the
 * tool), and a page's own code may trust it, so a wrong input never reaches the page.
 *
 * The common part of JSON Schema (draft 7 to 2020-12) is checked: type, enum, const, properties, required,
 * additionalProperties, items / prefixItems, the sizes and bounds, pattern, allOf / anyOf / oneOf / not, and `$ref`
 * inside the same schema. What is not known here (format, $dynamicRef, a remote $ref) passes: a page's schema is a
 * description, and the page still checks what it needs.
 */

export type JsonSchema = boolean | { [k: string]: unknown };

const MAX_ERRORS = 20;
const MAX_DEPTH = 40;

export function jsonType(v: unknown): 'null' | 'boolean' | 'number' | 'string' | 'array' | 'object' | 'undefined' {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  const t = typeof v;
  if (t === 'boolean' || t === 'number' || t === 'string' || t === 'undefined') return t;
  return 'object';
}

const isObject = (v: unknown): v is Record<string, unknown> => jsonType(v) === 'object';

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const ta = jsonType(a);
  if (ta !== jsonType(b)) return false;
  if (ta === 'array') {
    const x = a as unknown[];
    const y = b as unknown[];
    return x.length === y.length && x.every((v, i) => equal(v, y[i]));
  }
  if (ta === 'object') {
    const x = a as Record<string, unknown>;
    const y = b as Record<string, unknown>;
    const kx = Object.keys(x);
    return kx.length === Object.keys(y).length && kx.every((k) => Object.prototype.hasOwnProperty.call(y, k) && equal(x[k], y[k]));
  }
  return false;
}

function typeMatches(want: string, v: unknown): boolean {
  const t = jsonType(v);
  if (want === 'integer') return t === 'number' && Number.isInteger(v);
  if (want === 'number') return t === 'number' && Number.isFinite(v as number);
  return t === want;
}

const show = (v: unknown): string => {
  const s = JSON.stringify(v);
  return s === undefined ? String(v) : s.length > 60 ? `${s.slice(0, 57)}...` : s;
};

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** `#/definitions/x`, `#/$defs/x`, `#` inside the root schema; anything else is not followed. */
function resolveRef(root: JsonSchema, ref: string): JsonSchema | undefined {
  if (ref === '#') return root;
  if (!ref.startsWith('#/')) return undefined;
  let at: unknown = root;
  for (const raw of ref.slice(2).split('/')) {
    const key = decodeURIComponent(raw).replace(/~1/g, '/').replace(/~0/g, '~');
    if (!isObject(at) && !Array.isArray(at)) return undefined;
    at = (at as Record<string, unknown>)[key];
  }
  return typeof at === 'boolean' || isObject(at) ? (at as JsonSchema) : undefined;
}

function check(root: JsonSchema, schema: JsonSchema, v: unknown, path: string, depth: number, out: string[]): void {
  if (out.length >= MAX_ERRORS) return;
  if (schema === true) return;
  if (schema === false) { out.push(`${path}: nothing is allowed here`); return; }
  if (!isObject(schema)) return;
  if (depth > MAX_DEPTH) return;
  const s = schema;

  if (typeof s.$ref === 'string') {
    const target = resolveRef(root, s.$ref);
    if (target !== undefined) check(root, target, v, path, depth + 1, out);
  }

  // OpenAPI's `nullable: true` is common in pages' schemas
  if (v === null && s.nullable === true) return;

  if (s.type !== undefined) {
    const types = (Array.isArray(s.type) ? s.type : [s.type]).filter((t): t is string => typeof t === 'string');
    if (types.length && !types.some((t) => typeMatches(t, v))) {
      out.push(`${path}: should be ${types.join(' or ')}, not ${v === undefined ? 'missing' : jsonType(v) === 'number' && types.includes('integer') ? show(v) : jsonType(v)}`);
      return;
    }
  }
  if (Array.isArray(s.enum) && !s.enum.some((e) => equal(e, v))) out.push(`${path}: should be one of ${s.enum.map(show).join(', ')}`);
  if ('const' in s && !equal(s.const, v)) out.push(`${path}: should be ${show(s.const)}`);

  const t = jsonType(v);
  if (t === 'string') {
    const str = v as string;
    const len = [...str].length;
    const min = num(s.minLength);
    const max = num(s.maxLength);
    if (min !== undefined && len < min) out.push(`${path}: should be at least ${min} characters`);
    if (max !== undefined && len > max) out.push(`${path}: should be at most ${max} characters`);
    if (typeof s.pattern === 'string') {
      let re: RegExp | undefined;
      try { re = new RegExp(s.pattern, 'u'); } catch { try { re = new RegExp(s.pattern); } catch { re = undefined; } }
      if (re && !re.test(str)) out.push(`${path}: should match the pattern ${s.pattern}`);
    }
  }
  if (t === 'number') {
    const n = v as number;
    const min = num(s.minimum);
    const max = num(s.maximum);
    // draft 4 wrote exclusiveMinimum: true beside minimum; later drafts give the bound itself
    const exMin = num(s.exclusiveMinimum) ?? (s.exclusiveMinimum === true ? min : undefined);
    const exMax = num(s.exclusiveMaximum) ?? (s.exclusiveMaximum === true ? max : undefined);
    if (min !== undefined && s.exclusiveMinimum !== true && n < min) out.push(`${path}: should be ${min} or more`);
    if (max !== undefined && s.exclusiveMaximum !== true && n > max) out.push(`${path}: should be ${max} or less`);
    if (exMin !== undefined && n <= exMin) out.push(`${path}: should be more than ${exMin}`);
    if (exMax !== undefined && n >= exMax) out.push(`${path}: should be less than ${exMax}`);
    const mult = num(s.multipleOf);
    if (mult !== undefined && mult > 0) {
      const q = n / mult;
      if (Math.abs(q - Math.round(q)) > 1e-9) out.push(`${path}: should be a multiple of ${mult}`);
    }
  }
  if (t === 'array') {
    const arr = v as unknown[];
    const min = num(s.minItems);
    const max = num(s.maxItems);
    if (min !== undefined && arr.length < min) out.push(`${path}: should have at least ${min} items`);
    if (max !== undefined && arr.length > max) out.push(`${path}: should have at most ${max} items`);
    if (s.uniqueItems === true && arr.some((a, i) => arr.findIndex((b) => equal(a, b)) !== i)) out.push(`${path}: items should all be different`);
    // `prefixItems` (2020-12), or `items` as an array (draft 7) for the first ones; `items` / `additionalItems` for the rest
    const prefix = Array.isArray(s.prefixItems) ? s.prefixItems : Array.isArray(s.items) ? s.items : [];
    const rest = Array.isArray(s.items) ? s.additionalItems : s.items;
    arr.forEach((item, i) => {
      const sub = i < prefix.length ? prefix[i] : rest;
      if (typeof sub === 'boolean' || isObject(sub)) check(root, sub as JsonSchema, item, `${path}[${i}]`, depth + 1, out);
    });
  }
  if (t === 'object') {
    const obj = v as Record<string, unknown>;
    const keys = Object.keys(obj);
    const props = isObject(s.properties) ? s.properties : {};
    if (Array.isArray(s.required)) {
      for (const k of s.required) if (typeof k === 'string' && !Object.prototype.hasOwnProperty.call(obj, k)) out.push(`${path}.${k}: is required`);
    }
    const minP = num(s.minProperties);
    const maxP = num(s.maxProperties);
    if (minP !== undefined && keys.length < minP) out.push(`${path}: should have at least ${minP} fields`);
    if (maxP !== undefined && keys.length > maxP) out.push(`${path}: should have at most ${maxP} fields`);
    const patterns: [RegExp, JsonSchema][] = [];
    if (isObject(s.patternProperties)) {
      for (const [p, sub] of Object.entries(s.patternProperties)) {
        try { if (typeof sub === 'boolean' || isObject(sub)) patterns.push([new RegExp(p, 'u'), sub as JsonSchema]); } catch { /* a pattern JavaScript can't read */ }
      }
    }
    for (const k of keys) {
      const sub = props[k];
      let matched = false;
      if (typeof sub === 'boolean' || isObject(sub)) { matched = true; check(root, sub as JsonSchema, obj[k], `${path}.${k}`, depth + 1, out); }
      for (const [re, ps] of patterns) if (re.test(k)) { matched = true; check(root, ps, obj[k], `${path}.${k}`, depth + 1, out); }
      if (!matched) {
        if (s.additionalProperties === false) out.push(`${path}.${k}: is not one of the inputs (${Object.keys(props).join(', ') || 'it takes none'})`);
        else if (isObject(s.additionalProperties)) check(root, s.additionalProperties, obj[k], `${path}.${k}`, depth + 1, out);
      }
    }
  }

  if (Array.isArray(s.allOf)) for (const sub of s.allOf) if (typeof sub === 'boolean' || isObject(sub)) check(root, sub as JsonSchema, v, path, depth + 1, out);
  const passes = (sub: unknown) => {
    if (typeof sub !== 'boolean' && !isObject(sub)) return true;
    const e: string[] = [];
    check(root, sub as JsonSchema, v, path, depth + 1, e);
    return e.length === 0;
  };
  if (Array.isArray(s.anyOf) && s.anyOf.length && !s.anyOf.some(passes)) out.push(`${path}: fits none of the forms it may take (anyOf)`);
  if (Array.isArray(s.oneOf) && s.oneOf.length) {
    const n = s.oneOf.filter(passes).length;
    if (n !== 1) out.push(n === 0 ? `${path}: fits none of the forms it may take (oneOf)` : `${path}: fits more than one of the forms it may take (oneOf)`);
  }
  if (s.not !== undefined && (typeof s.not === 'boolean' || isObject(s.not)) && passes(s.not)) out.push(`${path}: is a value it may not be (not)`);
}

/**
 * What is wrong with `value` for `schema`, in words a bot can act on (`input.city: is required`); empty when it fits.
 * No schema (a tool that does not say what it takes) takes any object.
 */
export function validate(schema: unknown, value: unknown): string[] {
  const out: string[] = [];
  if (schema === undefined || schema === null) {
    if (!isObject(value)) out.push('input: should be an object');
    return out;
  }
  if (typeof schema !== 'boolean' && !isObject(schema)) return out;
  check(schema as JsonSchema, schema as JsonSchema, value, 'input', 0, out);
  return out.slice(0, MAX_ERRORS);
}

/** A one-line view of a tool's inputs for listings: `query (string, required), limit (integer)`. */
export function describeInputs(schema: unknown): string {
  if (!isObject(schema) || !isObject(schema.properties)) return 'no inputs';
  const required = new Set(Array.isArray(schema.required) ? schema.required.filter((k): k is string => typeof k === 'string') : []);
  const parts = Object.entries(schema.properties).map(([k, p]) => {
    const type = isObject(p) ? (Array.isArray(p.type) ? p.type.join('|') : typeof p.type === 'string' ? p.type : Array.isArray(p.enum) ? 'one of ' + p.enum.map(show).join('/') : '') : '';
    const bits = [type, required.has(k) ? 'required' : ''].filter(Boolean);
    return bits.length ? `${k} (${bits.join(', ')})` : k;
  });
  return parts.length ? parts.join(', ') : 'no inputs';
}
