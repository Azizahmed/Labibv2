/** The platforms' HTTP APIs: a call within a time limit, a rate limit waited out once, failures in words without secrets. */
import { ChannelError, sleep } from './types';

export interface CallOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit;
  /** the platform's name, for the error text */
  who: string;
  timeoutMs?: number;
  /** what to wait on a 429 that names no wait (ms) */
  retryAfterMs?: (res: Response, body: unknown) => number | undefined;
}

/** A token-like run of characters in an error text: never shown. */
const SECRETISH = /\b(xox[a-z]-[A-Za-z0-9-]+|xapp-[A-Za-z0-9-]+|[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,}|EAA[A-Za-z0-9]{20,})\b/g;
export const scrub = (s: string): string => s.replace(SECRETISH, '…');

/**
 * `fetch` that answers the parsed JSON (or text) and its response. A network failure, the platform's 5xx and a 429 it
 * repeats are `ChannelError`s that may pass; another 4xx is one that won't, with the platform's own words.
 */
export async function call<T = unknown>(f: typeof fetch, url: string, o: CallOptions): Promise<{ res: Response; body: T }> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await f(url, { method: o.method ?? 'GET', ...(o.headers ? { headers: o.headers } : {}), ...(o.body !== undefined ? { body: o.body } : {}), signal: AbortSignal.timeout(o.timeoutMs ?? 30_000) });
    } catch (e) {
      throw new ChannelError(`${o.who} did not answer (${scrub(e instanceof Error ? e.message : String(e))})`, true);
    }
    const text = await res.text().catch(() => '');
    let body: unknown = text;
    try { body = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
    if (res.status === 429 && attempt === 0) {
      const header = Number(res.headers.get('retry-after'));
      const wait = o.retryAfterMs?.(res, body) ?? (Number.isFinite(header) && header > 0 ? header * 1000 : 1000);
      await sleep(Math.min(wait, 30_000));
      continue;
    }
    if (res.status >= 500 || res.status === 429) throw new ChannelError(`${o.who} answered ${res.status}`, true);
    return { res, body: body as T };
  }
}

/** A 4xx answer as an error (the platform's message when it gave one). */
export function refused(who: string, res: Response, body: unknown): ChannelError {
  const b = body as { message?: unknown; error?: unknown } | null;
  const inner = b && typeof b === 'object' ? (typeof b.message === 'string' ? b.message : typeof b.error === 'string' ? b.error : (b.error as { message?: string } | undefined)?.message) : undefined;
  return new ChannelError(scrub(`${who} refused (${res.status}${inner ? `: ${inner}` : ''})`), false);
}

/** a download's bytes, at most `max` of them */
export async function download(f: typeof fetch, url: string, headers: Record<string, string>, who: string, max = 25 * 1024 * 1024): Promise<Uint8Array> {
  let res: Response;
  try { res = await f(url, { headers, signal: AbortSignal.timeout(120_000) }); } catch (e) { throw new ChannelError(`${who} did not answer (${e instanceof Error ? e.message : String(e)})`, true); }
  if (!res.ok) throw new ChannelError(`download failed (${res.status})`, res.status >= 500);
  const len = Number(res.headers.get('content-length'));
  if (Number.isFinite(len) && len > max) throw new ChannelError('too big', false);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > max) throw new ChannelError('too big', false);
  return bytes;
}

/** A file's bytes as a Blob (for multipart uploads). */
export const blobOf = (bytes: Uint8Array, mime: string): Blob => new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime });
