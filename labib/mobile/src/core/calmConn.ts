/**
 * Keeps the status strip calm. A line that was up and drops is usually back in a second or two (the computer redialled
 * the relay, the Wi-Fi hopped): saying "reconnecting" for that makes a healthy connection look like a flapping one.
 * A drop from `connected` to `reconnecting` is held back for `graceMs`; if the line is up again by then, the person
 * hears nothing at all. Every other change goes through at once (an offline, an unauthorized or an incompatible
 * line is never held), and so does a reconnecting that was not preceded by a good line.
 */
import type { Conn } from './conn';

/** how long a drop of a line that was up is kept to ourselves */
export const RECONNECT_GRACE_MS = 5000;

export interface CalmConn {
  /** the link's newest state */
  push(conn: Conn): void;
  /** drop whatever is held (the link was stopped) */
  dispose(): void;
}

export function calmConn(emit: (conn: Conn) => void, graceMs: number = RECONNECT_GRACE_MS): CalmConn {
  let shown: Conn | null = null;
  let held: ReturnType<typeof setTimeout> | null = null;
  const release = (): void => { if (held) clearTimeout(held); held = null; };
  const show = (c: Conn): void => {
    // the same thing said again changes nothing on screen
    if (shown && JSON.stringify(shown) === JSON.stringify(c)) return;
    shown = c;
    emit(c);
  };
  return {
    push(conn) {
      if (conn.phase === 'reconnecting' && shown?.phase === 'connected' && graceMs > 0) {
        // the first drop starts the clock; further `reconnecting` words in the same drop don't restart it
        held ??= setTimeout(() => { held = null; show(conn); }, graceMs);
        return;
      }
      release();
      show(conn);
    },
    dispose: release,
  };
}
