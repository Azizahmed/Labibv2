/**
 * What the browser brought back from an app's sign-in (Jadawel): `labib://apps/signed-in?code=…&state=…`, or `?error=…`,
 * opened by the page of Labib's site the app returns to (protocol `APPS_RETURN_PAGE`). Anyone can send such a link, so
 * only what looks like one is passed on; the computer takes it only for a sign-in it started itself (its `state`).
 */
import { APPS_RETURN_PAGE, toBase64Url } from '@appubot/protocol';

export type AppSignInReturn = { code: string; state: string } | { error: string; state?: string };

type Param = string | string[] | undefined;
const one = (v: Param): string => (Array.isArray(v) ? v[0] : v) ?? '';

export function appSignInFromParams(q: { code?: Param; state?: Param; error?: Param }): AppSignInReturn | null {
  const state = /^[\w-]{8,200}$/.test(one(q.state)) ? one(q.state) : '';
  const error = one(q.error);
  if (error) return { error: error.replace(/[^\w .-]/g, '').slice(0, 60) || 'refused', ...(state ? { state } : {}) };
  // a `+` in the code would come as a space
  const code = one(q.code).replace(/ /g, '+');
  return state && code.length <= 2000 && /^[\w.~+/=-]+$/.test(code) ? { code, state } : null;
}

export const JADAWEL_SLUG = 'jadawel_direct';

/**
 * Jadawel's sign-in, begun on Labib's site instead: signed in to Labib in this phone's browser, one press connects it
 * with the same account (labib/server `GET /jadawel`). `url` is Jadawel's own page, which the computer made; anything
 * that doesn't look like it is opened as it is.
 */
export function jadawelPageFor(url: string): string {
  const at = url.indexOf('?');
  if (at < 0 || !/\/oauth\/authorize\/?$/.test(url.slice(0, at))) return url;
  const request = toBase64Url(Uint8Array.from(url.slice(at + 1), (ch) => ch.charCodeAt(0)));
  return `${new URL(APPS_RETURN_PAGE).origin}/jadawel?request=${request}`;
}
