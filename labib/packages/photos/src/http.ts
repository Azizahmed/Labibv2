/**
 * One call to a photo service. Its failures are sorted into kinds the window and the agent can word, and the key never
 * enters an error: the service's own message is cut short with the key, and anything that looks like one, taken out.
 */
import type { PhotoFailure } from '@appubot/protocol';

/** a service's failure: `kind` for our own words, `message` safe to log and to show (no key in it) */
export class PhotoError extends Error {
  constructor(readonly kind: PhotoFailure, message: string, readonly status?: number) { super(message); this.name = 'PhotoError'; }
}

export interface ServiceCall {
  key: string;
  fetch: typeof fetch;
  /** how long the whole answer may take */
  timeoutMs: number;
}

/** the largest answer read: a few 4K photos as base64 */
const MAX_ANSWER_BYTES = 80 * 1024 * 1024;
const REGION = /not (?:available|supported) in your (?:country|region)|unsupported (?:country|region|location)|location is not supported/i;
const CREDIT = /insufficient (?:credits?|funds|balance)|billing|payment required|more credits/i;

/** the service's message, short and without the key */
export function scrub(text: string, key: string): string {
  let t = text.replace(/\s+/g, ' ').trim();
  if (key) t = t.split(key).join('•••');
  t = t.replace(/\b(?:sk|LLM)[-_|][\w|-]{8,}/g, '•••');
  return t.length > 200 ? `${t.slice(0, 197)}…` : t;
}

/** what an error body says: `error.message`, with the provider's own words behind OpenRouter's when it passes them on */
function reason(body: string): string {
  try {
    const j = JSON.parse(body) as { error?: unknown; message?: unknown };
    const e = j.error;
    if (typeof e === 'string') return e;
    if (e && typeof e === 'object') {
      const { message, metadata } = e as { message?: unknown; metadata?: { raw?: unknown } };
      const raw = typeof metadata?.raw === 'string' && metadata.raw.length < 300 ? ` (${metadata.raw})` : '';
      if (typeof message === 'string') return message + raw;
    }
    return typeof j.message === 'string' ? j.message : '';
  } catch {
    return body.startsWith('<') ? '' : body;
  }
}

function hostOf(url: string): string {
  try { return new URL(url).host; } catch { return 'the service'; }
}

/** One JSON request; anything but a 2xx with JSON in it fails as a `PhotoError`. */
export async function callJson<T>(c: ServiceCall, url: string, body?: unknown): Promise<T> {
  const ac = new AbortController();
  let late = false;
  const timer = setTimeout(() => { late = true; ac.abort(); }, c.timeoutMs);
  timer.unref?.();
  const broke = () => (late ? new PhotoError('timeout', `No answer in ${Math.round(c.timeoutMs / 1000)} seconds.`) : new PhotoError('network', `Couldn’t reach ${hostOf(url)}.`));
  try {
    let res: Response;
    try {
      res = await c.fetch(url, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { ...(c.key ? { authorization: `Bearer ${c.key}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        // a key goes to the address it is for and nowhere it is sent on to
        redirect: 'error',
        signal: ac.signal,
      });
    } catch { throw broke(); }
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      const reader = res.body?.getReader();
      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_ANSWER_BYTES) { ac.abort(); throw new PhotoError('reply', 'The answer was too large.'); }
        chunks.push(value);
      }
    } catch (e) { throw e instanceof PhotoError ? e : broke(); }
    const text = Buffer.concat(chunks).toString('utf8');
    if (!res.ok) {
      const said = scrub(reason(text.slice(0, 20_000)), c.key);
      const s = res.status;
      const kind: PhotoFailure = REGION.test(said) ? 'region' : s === 402 || CREDIT.test(said) ? 'credit' : s === 401 || s === 403 ? 'auth' : s === 429 ? 'busy' : s >= 500 ? 'server' : 'rejected';
      throw new PhotoError(kind, `${s}${said ? `: ${said}` : ''}`, s);
    }
    try { return JSON.parse(text) as T; } catch { throw new PhotoError('reply', 'The answer couldn’t be read.'); }
  } finally {
    clearTimeout(timer);
  }
}
