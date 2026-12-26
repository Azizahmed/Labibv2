/**
 * Fast HTTP read path for stateless 1-shot `web_open({ url, read: true, close: true })` calls.
 *
 * Most news, sports, and reference pages serve readable HTML directly in 200-500 ms over HTTP without needing to
 * boot or wait on a full Chromium/Electron renderer. When a page is a JS-only SPA shell, returns an anti-bot
 * challenge, returns non-HTML, or fails/times out, this returns `null` so the caller seamlessly falls back to the
 * real browser.
 */
import { MATERIAL_LINE, fence, stripBidi } from './readout';
import { redactUrl } from './redact';

export const FAST_FETCH_TIMEOUT_MS = 2500;
const MAX_HTML_BYTES = 1_500_000;
const MIN_READABLE_CHARS = 350;

const CHALLENGE_RE = /just a moment|checking your browser|enable javascript|please enable cookies|cf-browser-verification|captcha|access denied|attention required!\s*\|\s*cloudflare/i;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', hellip: '…',
};

function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z]+));/g, (m, dec, hex, name) => {
    if (dec) { const n = Number(dec); return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; }
    if (hex) { const n = parseInt(hex, 16); return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; }
    return NAMED_ENTITIES[name.toLowerCase()] ?? m;
  });
}

/** Extracts title and clean readable text from an HTML document without running scripts. */
export function extractHtmlText(html: string): { title: string; text: string } {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = stripBidi(decodeEntities(titleMatch?.[1] ?? '')).replace(/\s+/g, ' ').trim().slice(0, 300);

  // Drop non-content regions first so navigation, scripts, styles, and SVGs don't pollute the text
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|head)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/?(?:p|div|section|article|main|header|footer|h[1-6]|li|tr|br|hr|blockquote|pre|dt|dd)\b[^>]*>/gi, '\n')
    .replace(/<\/?(?:td|th)\b[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ');

  const text = stripBidi(decodeEntities(stripped))
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { title, text };
}

export interface FastReadResult {
  url: string;
  title: string;
  status: number;
  text: string;
}

/**
 * Attempts a fast direct HTTP fetch of `url`. Returns formatted readout text when the server responds 2xx with
 * readable HTML content, or `null` whenever the real browser should handle the page instead.
 */
export async function tryFastRead(
  url: string,
  site: string,
  maxChars: number,
  doFetch: typeof fetch,
  timeoutMs = FAST_FETCH_TIMEOUT_MS,
): Promise<string | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  (timer as { unref?: () => void }).unref?.();
  try {
    const res = await doFetch(url, {
      signal: ctl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Labib/1.0 (https://labib.sa)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
      },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    const isPlain = ct.startsWith('text/plain') || ct.includes('application/json');
    const isHtml = ct.includes('text/html') || ct.includes('application/xhtml');
    if (!isHtml && !isPlain) return null;

    const raw = await res.text();
    if (!raw || raw.length > MAX_HTML_BYTES) return null;

    const finalUrl = redactUrl(res.url || url);
    let title = '';
    let bodyText = '';
    if (isPlain) {
      bodyText = stripBidi(raw).replace(/\n{3,}/g, '\n\n').trim();
    } else {
      const parsed = extractHtmlText(raw);
      title = parsed.title;
      bodyText = parsed.text;
    }

    if (bodyText.length < MIN_READABLE_CHARS) return null;
    if (CHALLENGE_RE.test(title) || CHALLENGE_RE.test(bodyText.slice(0, 800))) return null;

    const total = bodyText.length;
    const clipped = total > maxChars ? `${bodyText.slice(0, maxChars)}\n… (cut: the text is ${total} characters)` : bodyText;
    const body = `Page: “${title || '(no title)'}” ${finalUrl}\n\nText:\n${clipped}`;
    return `${MATERIAL_LINE}\n${fence(site, 'web_open', body)}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
