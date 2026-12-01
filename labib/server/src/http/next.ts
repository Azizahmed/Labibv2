/**
 * Where the web sign-in sends the browser afterwards (`next`): a path on this server, or `fallback`. Only `/` followed by
 * printable characters passes; `//host` and `/\host` (which browsers read as another site), any backslash, control
 * characters, a scheme and an encoded slash or backslash after the first one are refused.
 */
export function safeNext(next: string | null | undefined, fallback = '/account'): string {
  if (typeof next !== 'string' || next.length === 0 || next.length > 512) return fallback;
  if (next[0] !== '/' || next[1] === '/' || next[1] === '\\') return fallback;
  if (/[\\\u0000-\u001f\u007f\s]/.test(next)) return fallback;
  if (/^\/(%2f|%5c)/i.test(next)) return fallback;
  // what a browser makes of it must stay on this origin
  try { if (new URL(next, 'https://labib.invalid').origin !== 'https://labib.invalid') return fallback; } catch { return fallback; }
  return next;
}
