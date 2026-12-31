/**
 * What the browser brought back from an app's sign-in (Jadawel): `labib://apps/signed-in?code=…&state=…`, or `?error=…`,
 * opened by the page of Labib's site the app returns to (protocol `APPS_RETURN_PAGE`). Anyone can send such a link, so
 * only what looks like one is passed on; the computer takes it only for a sign-in it started itself (its `state`).
 */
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
