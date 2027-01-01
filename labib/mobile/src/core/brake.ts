/**
 * Stop all agents, from the phone (labib/packages/outward `Brake`; the desktop's is Settings › General). What the
 * settings screen shows for the computer on screen: nothing on a view-only phone, on a team's computer (stopping
 * everybody's agents isn't one member's call) or on a computer from before it.
 */
export type BrakeRow = 'hidden' | 'stop' | 'start';

export function brakeRow(o: { connected: boolean; role: string | undefined; team: boolean; why: 'paused' | 'limit' | null | undefined }): BrakeRow {
  if (!o.connected || o.role === 'limited' || o.team || o.why === undefined) return 'hidden';
  return o.why === 'paused' ? 'start' : 'stop';
}
