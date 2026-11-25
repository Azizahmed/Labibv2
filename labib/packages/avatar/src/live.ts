/**
 * Which state a face shows, worked out in one place from what Labib already knows about the agent. Nothing here is
 * stored. Ported from crates/labib-avatar/src/live.rs.
 *
 * The kit's order (`agent-face.tsx` `faceState`, `service.py` `avatar_state`): what the agent is doing now
 * (writing, then thinking), then something unread, then asleep, a run waiting on somebody, a failed run, idle. One
 * change for Labib: a request waiting for the person comes first, because in Labib it holds up a turn that is
 * still running, and the person is the one who must act.
 */
import type { AvatarState } from './catalog';

/** What a turn is doing: running with no reply text coming in (reasoning, or a tool running), or text streaming in. */
export type TurnPhase = 'thinking' | 'writing';

/** What Labib knows about an agent, for its face. Every field is optional: absent means no. */
export interface Activity {
  /** A turn is running, and what it is doing. */
  turn?: TurnPhase | null;
  /** A request card or a question waits for the person. */
  waiting?: boolean;
  /** One of its conversations has something unread. */
  unread?: boolean;
  /** Its engine cannot run (not installed, not set up), or it is archived. */
  asleep?: boolean;
  /** Its last turn failed. */
  failed?: boolean;
}

/** What a face shows: the state, and whether it moves all the time. */
export interface Live {
  state: AvatarState;
  /**
   * Moves without a hover: while it works, or while it waits for the person. Unread alone shows the dot without
   * the pulse, so a list of unread conversations does not keep the window drawing.
   */
  animate: boolean;
}

export const LIVE_IDLE: Live = { state: 'idle', animate: false };

/** The face for `activity`. */
export function live(activity: Activity): Live {
  if (activity.waiting) return { state: 'notification', animate: true };
  if (activity.turn === 'writing') return { state: 'writing', animate: true };
  if (activity.turn === 'thinking') return { state: 'thinking', animate: true };
  if (activity.unread) return { state: 'notification', animate: false };
  if (activity.asleep) return { state: 'asleep', animate: false };
  if (activity.failed) return { state: 'failed', animate: false };
  return { state: 'idle', animate: false };
}
