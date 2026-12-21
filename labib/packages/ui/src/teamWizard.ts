/**
 * Hiring a team, step by step, without React: (1) the team (what it does, who leads, the room's rules), (2) its agents
 * (each one's role and skills; remove one, swap one for an agent the person already has, add one of theirs, choose who
 * leads), (3) the folder the team works in, (4) a review, then Hire. Pure and immutable: every function returns a new
 * state, and nothing is made until `hirePlanOf` is run (`hireWizard` in hireActions.ts). Cancel is dropping the state.
 */
import { groupHopsDefault, type Bot } from '@appubot/protocol';
import type { BotDraft, GroupDraft, HirePlanInput, TeamPlan } from '@labib/catalogue';

export type WizardStep = 'team' | 'agents' | 'folder' | 'review';
export const WIZARD_STEPS: readonly WizardStep[] = ['team', 'agents', 'folder', 'review'];

/** The most members a room takes (`groups.create`). */
export const TEAM_MEMBERS_MAX = 20;

/** An agent the person already has, as the wizard needs it. */
export type ExistingAgent = Pick<Bot, 'id' | 'name' | 'job' | 'shape' | 'color'> & Partial<Pick<Bot, 'characterId' | 'avatarStyle'>>;

/** A place in the team: one of its own agents (made when hired), or one of the person's (it joins as it is). */
export type Member =
  | { kind: 'new'; key: string; bot: BotDraft }
  /** `replaces`: the team's own agent it took the place of (swap), so it can be put back */
  | { kind: 'existing'; key: string; agent: ExistingAgent; replaces?: BotDraft };

export interface TeamWizard {
  step: WizardStep;
  plan: TeamPlan;
  members: Member[];
  /** the member key that leads; undefined: nobody (a room that answers everyone, or no members) */
  leadKey: string | undefined;
  /** true when the team's messages go to its lead first (the catalogue's `answers` is `lead` or `auto`) */
  leadAnswers: boolean;
  /** the room's name */
  room: string;
  /** the folder the team works in, absolute; '' until chosen */
  folder: string;
  /** the folder the wizard offered, to go back to */
  defaultFolder: string;
}

const existingKey = (id: string): string => `existing:${id}`;

/** A team's plan as the wizard's first step. A team without a room gets one named after it, led by its first agent. */
export function startWizard(plan: TeamPlan, defaultFolder: string): TeamWizard {
  const members: Member[] = plan.bots.map((bot) => ({ kind: 'new', key: bot.key, bot }));
  const group = plan.group;
  return {
    step: 'team', plan, members,
    leadKey: group ? (group.leadApplied ? group.leadKey : undefined) : members[0]?.key,
    leadAnswers: group ? group.leadApplied : true,
    room: group?.name ?? plan.title,
    folder: defaultFolder, defaultFolder,
  };
}

/** The room's message limit between agents as it will start: 3 per member (`groupHopsDefault`), so it follows the members picked here. */
export const wizardHops = (w: Pick<TeamWizard, 'members'>): number => groupHopsDefault(w.members.length);

export const stepAt = (w: TeamWizard): number => WIZARD_STEPS.indexOf(w.step);
export const nextOf = (w: TeamWizard): WizardStep | undefined => WIZARD_STEPS[stepAt(w) + 1];
export const prevOf = (w: TeamWizard): WizardStep | undefined => WIZARD_STEPS[stepAt(w) - 1];

/** Why the wizard can't go past `step` yet; undefined when it can. */
export function blockedAt(w: TeamWizard, step: WizardStep): 'noMembers' | 'noFolder' | 'folderNotFull' | undefined {
  if (step === 'agents' && w.members.length === 0) return 'noMembers';
  if (step === 'folder') {
    const f = w.folder.trim();
    if (!f) return 'noFolder';
    if (!isFullPath(f)) return 'folderNotFull';
  }
  return undefined;
}

/** The first step that isn't ready, before `to`; undefined when every one is. */
function firstBlocked(w: TeamWizard, to: WizardStep): WizardStep | undefined {
  for (const s of WIZARD_STEPS.slice(0, WIZARD_STEPS.indexOf(to))) if (blockedAt(w, s)) return s;
  return undefined;
}

/** Go to a step: forward only as far as the steps before it are ready. */
export function goToStep(w: TeamWizard, to: WizardStep): TeamWizard {
  return { ...w, step: firstBlocked(w, to) ?? to };
}
export const goNextStep = (w: TeamWizard): TeamWizard => { const n = nextOf(w); return n && !blockedAt(w, w.step) ? { ...w, step: n } : w; };
export const goPrevStep = (w: TeamWizard): TeamWizard => { const p = prevOf(w); return p ? { ...w, step: p } : w; };
export const canHireWizard = (w: TeamWizard): boolean => firstBlocked(w, 'review') === undefined;

/** The lead after `members` changed: the same one while it is still there, else the first member (when the team has a lead). */
function keepLead(w: TeamWizard, members: Member[], leadKey = w.leadKey): string | undefined {
  if (!w.leadAnswers) return undefined;
  return members.some((m) => m.key === leadKey) ? leadKey : members[0]?.key;
}

/** Takes a member out of the team (one of the team's own is then not made; one of the person's stays theirs, outside the room). */
export function removeMember(w: TeamWizard, key: string): TeamWizard {
  const members = w.members.filter((m) => m.key !== key);
  return { ...w, members, leadKey: keepLead(w, members) };
}

/** Puts one of the person's agents in a member's place: same place in the order, and the lead when that place led. */
export function swapMember(w: TeamWizard, key: string, agent: ExistingAgent): TeamWizard {
  const at = w.members.findIndex((m) => m.key === key);
  if (at < 0 || isInTeam(w, agent.id)) return w;
  const was = w.members[at]!;
  const replaces = was.kind === 'new' ? was.bot : was.replaces;
  const member: Member = { kind: 'existing', key: existingKey(agent.id), agent, ...(replaces ? { replaces } : {}) };
  const members = w.members.map((m, i) => (i === at ? member : m));
  return { ...w, members, leadKey: keepLead(w, members, w.leadKey === key ? member.key : w.leadKey) };
}

/** Undoes a swap: the team's own agent back in its place. */
export function restoreMember(w: TeamWizard, key: string): TeamWizard {
  const at = w.members.findIndex((m) => m.key === key);
  const was = w.members[at];
  if (!was || was.kind !== 'existing' || !was.replaces) return w;
  const member: Member = { kind: 'new', key: was.replaces.key, bot: was.replaces };
  const members = w.members.map((m, i) => (i === at ? member : m));
  return { ...w, members, leadKey: keepLead(w, members, w.leadKey === key ? member.key : w.leadKey) };
}

/** The team's own agents taken out of it (not swapped), in the team's order. */
export function removedAgents(w: TeamWizard): BotDraft[] {
  const kept = new Set(w.members.flatMap((m) => (m.kind === 'new' ? [m.key] : m.replaces ? [m.replaces.key] : [])));
  return w.plan.bots.filter((b) => !kept.has(b.key));
}

/** Puts a removed agent of the team back, in its place in the team's order. */
export function putBack(w: TeamWizard, botKey: string): TeamWizard {
  const at = w.plan.bots.findIndex((b) => b.key === botKey);
  if (at < 0 || !removedAgents(w).some((b) => b.key === botKey) || w.members.length >= TEAM_MEMBERS_MAX) return w;
  const origin = (m: Member): number => {
    const key = m.kind === 'new' ? m.key : m.replaces?.key;
    const i = key === undefined ? -1 : w.plan.bots.findIndex((b) => b.key === key);
    return i < 0 ? Infinity : i;
  };
  const before = w.members.filter((m) => origin(m) < at).length;
  const members: Member[] = [...w.members.slice(0, before), { kind: 'new', key: botKey, bot: w.plan.bots[at]! }, ...w.members.slice(before)];
  return { ...w, members, leadKey: keepLead(w, members) };
}

/** Adds one of the person's agents at the end (once; at most `TEAM_MEMBERS_MAX` members). */
export function addExisting(w: TeamWizard, agent: ExistingAgent): TeamWizard {
  if (isInTeam(w, agent.id) || w.members.length >= TEAM_MEMBERS_MAX) return w;
  const members: Member[] = [...w.members, { kind: 'existing', key: existingKey(agent.id), agent }];
  return { ...w, members, leadKey: keepLead(w, members) };
}

/** Makes a member the lead (a team whose messages go to everyone has none). */
export const setLead = (w: TeamWizard, key: string): TeamWizard =>
  (w.leadAnswers && w.members.some((m) => m.key === key) ? { ...w, leadKey: key } : w);

export const setFolder = (w: TeamWizard, folder: string): TeamWizard => ({ ...w, folder });

/** Whether one of the person's agents is in the team already. */
export const isInTeam = (w: TeamWizard, botId: string): boolean => w.members.some((m) => m.kind === 'existing' && m.agent.id === botId);

/** The person's agents that can still join. */
export const joinable = (w: TeamWizard, agents: readonly ExistingAgent[]): ExistingAgent[] => agents.filter((a) => !isInTeam(w, a.id));

/** A member's name and role as the pages show them. */
export function memberWords(m: Member): { name: string; role: string } {
  return m.kind === 'new' ? { name: m.bot.name, role: m.bot.role } : { name: m.agent.name, role: m.agent.job };
}

/** The lead's name, when there is one. */
export function leadName(w: TeamWizard): string | undefined {
  const m = w.members.find((x) => x.key === w.leadKey);
  return m ? memberWords(m).name : undefined;
}

/** What hiring makes: the team's agents still in it, the person's agents by id, and the room with its folder. */
export function hirePlanOf(w: TeamWizard): HirePlanInput {
  if (!canHireWizard(w)) throw new Error('the team is not ready to hire');
  const bots = w.members.flatMap((m) => (m.kind === 'new' ? [m.bot] : []));
  const existing: Record<string, string> = {};
  for (const m of w.members) if (m.kind === 'existing') existing[m.key] = m.agent.id;
  const memberKeys = w.members.map((m) => m.key);
  const leadKey = w.leadKey ?? memberKeys[0]!;
  const group: GroupDraft = {
    name: w.room, memberKeys, leadKey,
    answers: w.plan.group?.answers ?? 'lead',
    leadApplied: w.leadAnswers && w.leadKey !== undefined,
    hops: wizardHops(w),
    folder: w.folder.trim(),
  };
  return { bots, group, existing };
}

/* ---------- the folder ---------- */

/** An absolute path on macOS, Linux or Windows. */
export const isFullPath = (p: string): boolean => p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\');

/** A team's title as a folder name: no characters a file system refuses, no dots at the ends. */
export function folderName(title: string): string {
  const name = title.replace(/[/\\:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').trim();
  return name || 'Team';
}

/**
 * Where a team works unless the person picks another folder: "Labib Teams/<title>" in the computer's home folder, with
 * " 2", " 3"… when a room already works in that one (the same team hired twice gets a folder of its own).
 */
export function defaultTeamFolder(homeDir: string | undefined, title: string, taken: readonly string[] = []): string {
  if (!homeDir) return '';
  const sep = homeDir.includes('\\') && !homeDir.includes('/') ? '\\' : '/';
  const home = homeDir.endsWith(sep) ? homeDir.slice(0, -1) : homeDir;
  const base = [home, 'Labib Teams', folderName(title)].join(sep);
  const used = new Set(taken.map((f) => f.toLowerCase()));
  let path = base;
  for (let n = 2; used.has(path.toLowerCase()); n++) path = `${base} ${n}`;
  return path;
}
