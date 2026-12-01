/**
 * A team's join link as the desktop app gets it from the system: `labib://cloud/join?code=K7QF-M2XR`, the button on the
 * backend's join page (labib/server `/j/:code`). The app opens Join a workspace with the code filled in
 * (apps/desktop/src/main/electron/deeplinks.ts, then the window's `openJoin`); nothing is joined by the link alone, the
 * person still presses Ask to join.
 */
import { parseJoinCode } from '@appubot/protocol';

/** The code a join link carries (`K7QF-M2XR`), or null for any other link, or one whose code isn't a code. */
export function parseJoinLink(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'labib:') return null;
  // `labib://cloud/join`: host `cloud`, path `/join` (some platforms fold the host into the path)
  const path = `${u.host}${u.pathname}`.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (path !== 'cloud/join') return null;
  const code = u.searchParams.get('code');
  // a code alone: a link inside the link (`?code=https://…/j/…`) is not taken
  return code && code.length <= 12 ? parseJoinCode(code) : null;
}
