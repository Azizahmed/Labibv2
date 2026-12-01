/**
 * An address as a bot may read it: a page's address can carry a secret (`?token=…`, `?pw=…`, a sign-in's `?code=…`, an
 * OAuth answer in `#access_token=…`), and the bot's reply, its memory and the logs it writes would keep it. So every
 * address the host hands a bot (web_open, web_tools, web_call, web_read, the action answers and the links in a read's
 * outline) has those values replaced with `…`. The panel (`web.tabs`) shows the address as it is: that is the owner's
 * own window on their own computer.
 *
 * What looks secret is the parameter's name, compared without case: `pw`, `pwd`, `pass…`, `secret`, `…secret…`,
 * `…token…`, `…key…`, `code`, `otp`, `auth…`, `session…` and `sig…`. A few names that only look like that and carry
 * what a bot needs (`keyword`, `author`) stay. A value that is itself a JWT goes whatever its name. A fragment is read
 * the same way when it holds parameters (`#a=1&b=2`, or a route's `#/reset?token=…`), and goes whole when it looks
 * like a token. A password in the address itself (`https://user:pw@host/`) goes too.
 */

export const REDACTED = '…';

const SECRET_NAME = /^(?:pw|pwd|pass.*|code|otp|auth.*|session.*|sig.*)$|secret|token|key/i;
/** names the pattern catches that carry no secret, only what the page is about */
const PLAIN_NAMES = new Set(['keyword', 'keywords', 'author', 'authors']);
const JWT = /^eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*$/;

/** does a query parameter of this name hold a secret? */
export function isSecretName(name: string): boolean {
  let n = name;
  try { n = decodeURIComponent(name.replace(/\+/g, ' ')); } catch { /* as it is */ }
  n = n.trim().toLowerCase();
  if (!n || PLAIN_NAMES.has(n)) return false;
  return SECRET_NAME.test(n);
}

/** `a=1&token=x` → `a=1&token=…` (the order, the separators and everything else as they were) */
function redactParams(query: string): string {
  return query.split('&').map((pair) => {
    const eq = pair.indexOf('=');
    if (eq < 0) return pair;
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    if (!value) return pair;
    let plain = value;
    try { plain = decodeURIComponent(value); } catch { /* as it is */ }
    return isSecretName(name) || JWT.test(plain) ? `${name}=${REDACTED}` : pair;
  }).join('&');
}

/**
 * A fragment that is a token rather than a place on the page: 20 or more characters of a token's alphabet that mix
 * upper and lower case with digits, or long hex, or a JWT. A heading's `#getting-started-2` or a route's `#/inbox/12`
 * stays.
 */
function looksLikeToken(f: string): boolean {
  if (f.length < 20 || !/^[A-Za-z0-9._~+/=-]+$/.test(f) || f.startsWith('/')) return false;
  if (JWT.test(f) || /^[0-9a-f]{32,}$/i.test(f)) return true;
  return /[a-z]/.test(f) && /[A-Z]/.test(f) && /\d/.test(f);
}

function redactFragment(f: string): string {
  if (!f) return f;
  const q = f.indexOf('?');
  if (q >= 0) return `${f.slice(0, q)}?${redactParams(f.slice(q + 1))}`;
  if (/^[^/=&]+=/.test(f)) return redactParams(f);
  return looksLikeToken(f) ? REDACTED : f;
}

/** the address with the values that look secret replaced with `…`; anything that isn't an address comes back as it is */
export function redactUrl(url: string): string {
  if (!url) return url;
  const hash = url.indexOf('#');
  const beforeHash = hash < 0 ? url : url.slice(0, hash);
  const fragment = hash < 0 ? undefined : url.slice(hash + 1);
  const q = beforeHash.indexOf('?');
  let base = q < 0 ? beforeHash : beforeHash.slice(0, q);
  const query = q < 0 ? undefined : beforeHash.slice(q + 1);
  // a password in the address itself: scheme://user:password@host
  base = base.replace(/^([a-z][a-z0-9+.-]*:\/\/[^/?#@:]*):[^/?#@]*@/i, `$1:${REDACTED}@`);
  return `${base}${query === undefined ? '' : `?${redactParams(query)}`}${fragment === undefined ? '' : `#${redactFragment(fragment)}`}`;
}
