/**
 * Keeps secrets out of what the Inspector records. Nothing secret is ever stored: each message is copied through here
 * before it goes in the buffer, so the window, a copy or an export never sees more than this lets through.
 *
 * Three nets, each catching what the one before can miss:
 *  1. by name: a property (or a `{ name, value }` pair, as ACP sends an MCP server's env and headers) whose name says
 *     secret (`APPUBOT_TOKEN`, `Authorization`, `apiKey`, `password`…) has its text value replaced;
 *  2. by value: the secrets the computer knows (the session's agent token, the window's token, the agents' saved API
 *     keys, the Vault's passwords, card numbers and keys) are replaced wherever they appear in any text;
 *  3. by shape: what looks like a token anywhere in text (`sk-…`, `ghp_…`, a JWT, `Bearer …`, a private key block,
 *     `SOME_TOKEN=…` lines, `"password": "…"` inside JSON text, `?token=…` in links).
 *
 * Copies are also cut down to size: long texts (pictures' base64 among them), long lists and deep nesting.
 * The by-value net is the one Labib's redactors share (`hideKnownSecrets`, @labib/catalogue).
 */
import { hideKnownSecrets } from '@labib/catalogue';

export const REDACTED = '[redacted]';

/** a property name that says its value is a secret (its text value is replaced) */
const SECRET_NAME = /(pass(word|wd|phrase)?|secret|token|api[-_]?key|apikey|auth(orization)?|cookie|credentials?|private[-_]?key|access[-_]?key|session[-_]?key|bearer|cvc|cvv)$/i;
/** names that end so but are not secrets (counts, flags, lists) */
const NOT_SECRET_NAME = /^(max|input|output|total|cached|reasoning|cache)[-_]?(tokens?)$|tokens$/i;

/** shapes of secrets inside text; each match is replaced (keeping the part before the secret, `$1`, where there is one) */
const SHAPES: { re: RegExp; to: string }[] = [
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, to: REDACTED },
  // a credential after Bearer / Basic (with a digit or a base64 sign in it, so "Basic authentication" stays)
  { re: /\b(Bearer|Basic)\s+(?=[A-Za-z0-9._~+/=-]*[0-9+/=])[A-Za-z0-9._~+/=-]{12,}/g, to: `$1 ${REDACTED}` },
  { re: /\bsk-(?:ant-|proj-|or-)?[A-Za-z0-9_-]{16,}/g, to: REDACTED },
  { re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, to: REDACTED },
  { re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, to: REDACTED },
  { re: /\bAKIA[0-9A-Z]{16}\b/g, to: REDACTED },
  { re: /\bAIza[0-9A-Za-z_-]{30,}/g, to: REDACTED },
  { re: /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g, to: REDACTED },
  // SOME_API_KEY=value, export TOKEN="value" (a keys file read by a tool, an env dump)
  { re: /\b([A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|ACCESS_KEY|PRIVATE_KEY|CREDENTIALS?)[A-Z0-9_]*\s*=\s*)(["']?)[^\s"']+\2/g, to: `$1${REDACTED}` },
  // "password": "value" inside JSON text (a tool's output)
  { re: /("[\w.-]*(?:token|secret|password|passwd|api[-_]?key|apikey|authorization|cookie|credential|private[-_]?key|access[-_]?key)"\s*:\s*")(?:[^"\\]|\\.)+(")/gi, to: `$1${REDACTED}$2` },
  // ?token=…&api_key=… in a link
  { re: /([?&](?:access_token|refresh_token|id_token|token|api[-_]?key|key|secret|password|code)=)[^&#\s"']+/gi, to: `$1${REDACTED}` },
];

export interface RedactLimits {
  /** a text longer than this is cut (what is left out is said: `…[+N chars]`) */
  maxString: number;
  /** a list longer than this is cut (`[+N more]`) */
  maxItems: number;
  /** deeper than this, a value is `[…]` */
  maxDepth: number;
}

export const DEFAULT_LIMITS: RedactLimits = { maxString: 4000, maxItems: 200, maxDepth: 12 };

export interface Redactor {
  /** a copy of `value`, secrets out and cut to size, and roughly how many bytes it holds */
  value(value: unknown): { data: unknown; size: number };
  /** one text, secrets out (not cut) */
  text(s: string): string;
}

/** Secrets worth looking for by value: long enough not to match ordinary words, the longest first. */
export function secretList(secrets: Iterable<string | undefined | null>): string[] {
  const set = new Set<string>();
  for (const s of secrets) {
    if (typeof s !== 'string') continue;
    const v = s.trim();
    if (v.length >= 6) set.add(v);
  }
  return [...set].sort((a, b) => b.length - a.length);
}

export function makeRedactor(secrets: Iterable<string | undefined | null> = [], limits: Partial<RedactLimits> = {}): Redactor {
  const known = secretList(secrets);
  const lim = { ...DEFAULT_LIMITS, ...limits };

  const text = (s: string): string => {
    let out = hideKnownSecrets(s, known, REDACTED, 6);
    for (const { re, to } of SHAPES) { re.lastIndex = 0; out = out.replace(re, to); }
    return out;
  };

  const value = (v: unknown): { data: unknown; size: number } => {
    let size = 0;
    const str = (s: string): string => {
      // scrubbed a little past the cut, so a secret across it is caught whole
      const long = s.length > lim.maxString;
      const clean = text(long ? s.slice(0, lim.maxString + 256) : s);
      const kept = long ? `${clean.slice(0, lim.maxString)}…[+${s.length - lim.maxString} chars]` : clean;
      size += kept.length;
      return kept;
    };
    const walk = (x: unknown, depth: number, seen: Set<object>): unknown => {
      if (typeof x === 'string') return str(x);
      if (x === null || typeof x !== 'object') { size += 8; return typeof x === 'bigint' ? String(x) : typeof x === 'function' || typeof x === 'symbol' ? undefined : x; }
      if (seen.has(x)) return '[circular]';
      if (depth >= lim.maxDepth) { size += 3; return '[…]'; }
      seen.add(x);
      try {
        if (Array.isArray(x)) {
          const out = x.slice(0, lim.maxItems).map((y) => walk(y, depth + 1, seen));
          if (x.length > lim.maxItems) out.push(`[+${x.length - lim.maxItems} more]`);
          return out;
        }
        if (x instanceof Uint8Array) { size += 16; return `[${x.byteLength} bytes]`; }
        const src = x as Record<string, unknown>;
        const out: Record<string, unknown> = {};
        // a `{ name, value }` pair whose name says secret (ACP's env and headers)
        const pairSecret = typeof src.name === 'string' && 'value' in src && isSecretName(src.name);
        for (const [k, y] of Object.entries(src)) {
          size += k.length;
          if (typeof y === 'string' && y !== '' && ((pairSecret && k === 'value') || isSecretName(k))) { out[k] = REDACTED; size += REDACTED.length; continue; }
          out[k] = walk(y, depth + 1, seen);
        }
        return out;
      } finally {
        seen.delete(x);
      }
    };
    const data = walk(v, 0, new Set());
    return { data, size };
  };

  return { value, text };
}

/** whether a property's name says its value is a secret */
export function isSecretName(name: string): boolean {
  return SECRET_NAME.test(name) && !NOT_SECRET_NAME.test(name);
}
