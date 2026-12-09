/**
 * Team workspaces (contract 2C): a team the person is on is a workspace of `kind: 'team'` in this computer's registry,
 * reached on the team's cloud computer. The teams come from the Labib account (`cloudAccount`'s view, `teams`), and
 * the registry follows it each time the account is read: a team joined or made appears, a renamed one takes its new
 * name, one its owner deleted shows archived, one left, removed or purged goes. Nothing of a team's lives on this
 * computer but its entry (no folder), so its archive and purge are the backend's, never this computer's.
 */
import { createHash } from 'node:crypto';
import type {
  CloudAccountView, CloudJoinCode, CloudTeam, CloudJoinRequests, CloudJoinResponse, CloudTeamSummary, CloudTeamWorkspaceRequest, CloudTeamWorkspaceResponse,
} from '@appubot/protocol';
import { cloudTeamHasMemberPanel, type WorkspaceMembers } from '@appubot/protocol';
import { freeMark, markTaken, PERSONAL_MARK, validMark, type Mark } from './marks';
import type { Registry, WorkspaceItem } from './registry';

/** what a team workspace needs of the Labib account (`CloudAccountService`; a fake in tests) */
export interface TeamAccount {
  isSignedIn(): boolean;
  status(refresh?: boolean): Promise<CloudAccountView>;
  joinCode(team: string, rotate?: boolean): Promise<CloudJoinCode>;
  join(code: string): Promise<CloudJoinResponse>;
  joinRequests(team: string): Promise<CloudJoinRequests>;
  answerJoin(team: string, requestId: string, approve: boolean): Promise<{ ok: true }>;
  /** the members panel: the team with its people, fresh; and suspending one or letting them back in */
  team(team: string): Promise<CloudTeam>;
  suspendMember(team: string, memberId: string, suspended: boolean): Promise<CloudTeam>;
  teamWorkspace(req: CloudTeamWorkspaceRequest): Promise<CloudTeamWorkspaceResponse>;
  archiveTeam(team: string): Promise<{ archivedAt: number; purgeAt: number }>;
  restoreTeam(team: string): Promise<CloudTeamWorkspaceResponse>;
}

/**
 * what a team item keeps (`WorkspaceItem.team`): the team's id, the name it last had there, and the person's place; and
 * (2D) its computer's public address once the account has read it, so a phone can tell whether it is paired with it
 */
export interface TeamRef { id: string; name: string; role: 'admin' | 'member'; owner: boolean; url?: string }

/** a team's workspace id: fixed for the team, in the registry's id alphabet (ids name folders; a team's never does) */
export const teamItemId = (teamId: string): string => `wt${createHash('sha256').update(`team:${teamId}`).digest('hex').slice(0, 22)}`;

export function teamRef(item: Pick<WorkspaceItem, 'kind' | 'team'>): TeamRef | null {
  const t = item.team;
  if (item.kind !== 'team' || !t || typeof t.id !== 'string') return null;
  return {
    id: t.id, name: typeof t.name === 'string' ? t.name : '', role: t.role === 'admin' ? 'admin' : 'member', owner: t.owner === true,
    ...(typeof t.url === 'string' && t.url ? { url: t.url } : {}),
  };
}

/**
 * The members panel (item 80): a team's people as the phone lists them. `panel`: the plan has it (by the plan's id) and
 * the person asking is an admin. An invite still open is listed for admins only, as the window does.
 */
export function teamMembers(team: CloudTeam): WorkspaceMembers {
  const canManage = team.canManage;
  return {
    panel: canManage && cloudTeamHasMemberPanel(team.plan), canManage,
    members: team.people.filter((p) => canManage || p.status !== 'invited').map((p) => ({
      id: p.id, email: p.email, role: p.role, status: p.suspendedAt ? 'suspended' as const : p.status, since: p.since,
      ...(p.lastActiveAt ? { lastActiveAt: p.lastActiveAt } : {}), ...(p.you ? { you: true } : {}), ...(p.owner ? { owner: true } : {}),
    })),
  };
}

const nameOf = (team: Pick<CloudTeamSummary, 'name'>): string => team.name.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Team';

/** the mark a team gets here: the one it was made with when no other workspace here wears it, else a free one */
function markFor(items: WorkspaceItem[], team: Pick<CloudTeamSummary, 'mark'>): Mark {
  const m = team.mark;
  if (m && validMark(m) && !markTaken(items, m)) return { colour: m.colour, pattern: m.pattern };
  return freeMark(items) ?? { ...PERSONAL_MARK };
}

/**
 * One team into the registry: added when new, else its name (when the team's own changed: a local rename stays until
 * the team is renamed), its place, its computer's address and its archive brought up to date. `url`: the team's
 * computer's public address as the account read it (undefined: not read here, so the one kept stays). Returns whether
 * anything changed.
 */
export function upsertTeam(reg: Registry, team: CloudTeamSummary, now: number, url?: string): boolean {
  const id = teamItemId(team.id);
  const kept = url ?? teamRef(reg.get(id) ?? { kind: 'local' })?.url;
  const ref: TeamRef = { id: team.id, name: team.name, role: team.role, owner: team.owner === true, ...(kept ? { url: kept } : {}) };
  const archived = team.archivedAt !== undefined;
  const have = reg.get(id);
  if (!have) {
    reg.add({
      id, name: nameOf(team), kind: 'team', mark: markFor(reg.items(), team), state: archived ? 'archived' : 'active', createdAt: now,
      ...(archived ? { archivedAt: team.archivedAt } : {}), team: { ...ref },
    });
    return true;
  }
  const was = teamRef(have);
  const patch: Partial<WorkspaceItem> = {};
  if (was?.name !== ref.name) patch.name = nameOf(team);
  if (!was || was.name !== ref.name || was.role !== ref.role || was.owner !== ref.owner || was.id !== ref.id || was.url !== ref.url) patch.team = { ...ref };
  if (archived && (have.state !== 'archived' || have.archivedAt !== team.archivedAt)) Object.assign(patch, { state: 'archived', archivedAt: team.archivedAt });
  if (!archived && have.state === 'archived') Object.assign(patch, { state: 'active', archivedAt: undefined });
  if (!Object.keys(patch).length) return false;
  reg.patch(id, patch);
  return true;
}

/**
 * The registry's team items brought in line with the account as last read. Signed out: they go (they are the account's).
 * Not read yet: nothing changes. Returns whether anything changed.
 */
export function syncTeams(reg: Registry, view: Pick<CloudAccountView, 'signedIn' | 'teams' | 'readAt'> | null | undefined, now: number): boolean {
  if (!view) return false;
  const mine = reg.items().filter((i) => i.kind === 'team');
  if (!view.signedIn) {
    for (const i of mine) if (i.id !== reg.current) reg.remove(i.id);
    return mine.length > 0;
  }
  if (!view.readAt || !view.teams) return false;
  let changed = false;
  const keep = new Set<string>();
  for (const t of view.teams) {
    keep.add(teamItemId(t.team.id));
    if (upsertTeam(reg, t.team, now, t.computer?.computer?.publicUrl)) changed = true;
  }
  for (const i of mine) {
    if (keep.has(i.id) || i.id === reg.current) continue;
    reg.remove(i.id);
    changed = true;
  }
  return changed;
}
