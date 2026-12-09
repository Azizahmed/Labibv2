/**
 * The members panel on the phone (item 80): a team workspace's people as the computer's Labib account reads them
 * (`workspaces.members`), for the admins of a Business or Scale team: role, status, last activity, search, and Suspend
 * / Let back in. The backend decides who may and on which plan (by ids); `panel` and `canManage` only say what to show.
 *
 * Pure: the list in, what the screen shows out, so it runs in Node tests.
 */
import type { Workspace, WorkspaceMember, WorkspaceMembers } from '@appubot/protocol';

/** the team workspaces a computer lists that are open for use: each gets a Members row in Settings */
export const teamWorkspaces = (items: readonly Workspace[] | undefined): Workspace[] => (items ?? []).filter((w) => w.kind === 'team' && w.state === 'active');

/** admins first, then members, then open invites; by email within each */
export function sortMembers(members: readonly WorkspaceMember[]): WorkspaceMember[] {
  const order = (m: WorkspaceMember) => (m.status === 'invited' ? 2 : m.role === 'admin' ? 0 : 1);
  return [...members].sort((a, b) => order(a) - order(b) || a.email.localeCompare(b.email));
}

/** the members whose email holds what was typed (any case; nothing typed: everyone) */
export function searchMembers(members: readonly WorkspaceMember[], query: string): WorkspaceMember[] {
  const q = query.trim().toLowerCase();
  return q ? members.filter((m) => m.email.toLowerCase().includes(q)) : [...members];
}

/**
 * What an admin may do to a row: suspend an active member (with the panel; never oneself, the owner or an invite), or
 * let a suspended one back in (on any plan: a team that moved down a plan keeps the way back). The backend checks again.
 */
export function memberAction(list: Pick<WorkspaceMembers, 'panel' | 'canManage'>, m: WorkspaceMember): 'suspend' | 'unsuspend' | null {
  if (!list.canManage || m.you) return null;
  if (m.status === 'suspended') return 'unsuspend';
  return list.panel && m.status === 'active' && !m.owner ? 'suspend' : null;
}

export const statusKey = (m: Pick<WorkspaceMember, 'status'>): 'members.status.active' | 'members.status.invited' | 'members.status.suspended' =>
  (m.status === 'suspended' ? 'members.status.suspended' : m.status === 'invited' ? 'members.status.invited' : 'members.status.active');
