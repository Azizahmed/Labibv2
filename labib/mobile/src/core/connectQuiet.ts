/**
 * Quiet connecting on the phone, matching the desktop (apps/desktop/.../lib/connectionQuiet.ts): when the app opens,
 * switches computers, or wakes a cloud computer, and already has a saved copy on screen (cached agents, tasks, notes,
 * or chats), the status strip stays quiet for `CONNECT_QUIET_MS` (30 s) and avatars stay bright instead of looking
 * disabled. Real refusals retrying can't fix (`unauthorized`, `incompatible`) and an `offline` route still show at
 * once. When nothing is cached yet (first launch right after pairing), the strip shows immediately so the screen isn't
 * mysteriously blank.
 */
import type { Conn } from './conn';

/** how long opening/connecting/waking stays quiet while a saved copy is already on screen */
export const CONNECT_QUIET_MS = 30_000;

export const isConnectingPhase = (phase: Conn['phase']): boolean =>
  phase === 'finding' || phase === 'connecting' || phase === 'reconnecting';

export const isTroublePhase = (phase: Conn['phase']): boolean =>
  phase === 'offline' || phase === 'unauthorized' || phase === 'incompatible';

/**
 * Whether `StatusStrip` should show for `conn` right now.
 * - `connected` / `none`: never.
 * - `offline` / `unauthorized` / `incompatible`: always at once.
 * - `finding` / `connecting` / `reconnecting`: quiet while `hasCached` is true and the wait has not yet passed
 *   `CONNECT_QUIET_MS` (`late`); shown immediately when nothing is cached yet or once `late` is true.
 */
export function shouldShowConnStrip(conn: Conn, o: { hasCached: boolean; late: boolean }): boolean {
  if (conn.phase === 'connected' || conn.phase === 'none') return false;
  if (isTroublePhase(conn.phase)) return true;
  return !o.hasCached || o.late;
}

/**
 * Whether avatars should be dimmed. While quietly waking/connecting with a saved copy on screen, they stay crisp and
 * alive so the person can tap straight into any agent and start writing; they dim only on real trouble or after a long
 * wait (`late`).
 */
export function shouldDimRoster(conn: Conn, o: { hasCached: boolean; late: boolean }): boolean {
  if (conn.phase === 'connected' || conn.phase === 'none') return false;
  if (isTroublePhase(conn.phase)) return true;
  return !o.hasCached || o.late;
}
