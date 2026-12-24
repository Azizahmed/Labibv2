/**
 * The Marketplace's Agents and Skills sections without React (apps/desktop features/apps: the Marketplace dialog, and
 * the phone's marketplace screen): Labib's catalogue as rows on shelves, the person's own agents and skills, a skill
 * from a GitHub link, and a catalogue agent as the bot wizard's starting point.
 *
 * What exists and what does not (told to the owner, not invented here):
 * - Verified / Public: every entry of the bundled catalogue is Labib's own (`verified`). There is no public directory
 *   of agents or skills anyone can publish to, so Public lists nothing yet.
 * - Update available: a bot or a skill does not record which catalogue entry and version it came from, so the
 *   Marketplace cannot tell that a newer one exists. It offers no Update.
 */
import {
  descriptionOf, faceToStyle, foldForSearch, langFor, planStarter, routineDrafts, skillDraft, skillUsers, titleOf, DEFAULT_FACE as CATALOGUE_FACE,
  type Catalogue, type Entry, type FaceLine, type Lang, type RoutineWhen, type SkillUser,
} from '@labib/catalogue';
import { DEFAULT_FACE, lenient, type AvatarStyle } from '@labib/avatar';

/* ---------------------------------------------------------------- shelves */

/** The shelves the catalogue's rows sit on, in the order they show. */
export const SHELVES = ['productivity', 'writing', 'code', 'research', 'business', 'personal'] as const;
export type Shelf = (typeof SHELVES)[number] | 'other';

/** Which shelf a tag puts an entry on. `hire` (a team made to be hired) says nothing about the work. */
const SHELF_OF_TAG: Readonly<Record<string, Shelf>> = {
  work: 'productivity', planning: 'productivity', operations: 'productivity', admin: 'productivity',
  writing: 'writing', docs: 'writing', communication: 'writing', language: 'writing', translation: 'writing', arabic: 'writing', content: 'writing', review: 'writing',
  code: 'code', engineering: 'code',
  data: 'research', research: 'research', analysis: 'research',
  marketing: 'business', agency: 'business', creative: 'business', design: 'business', strategy: 'business', sales: 'business',
  outreach: 'business', support: 'business', customers: 'business',
  // the creator agents and their skills: a creator's work is marketing (their own)
  creators: 'business', social: 'business',
  personal: 'personal', money: 'personal', travel: 'personal', study: 'personal',
};

/** An entry's shelf: its first tag that names one (an entry's tags go from what it is most to least). */
export function shelfOf(tags: readonly string[]): Shelf {
  for (const tag of tags) {
    const shelf = SHELF_OF_TAG[tag];
    if (shelf) return shelf;
  }
  return 'other';
}

/** Rows by shelf, in the shelves' order, empty shelves left out; each shelf keeps the rows' own order. */
export function onShelves<T extends { shelf: Shelf }>(rows: readonly T[]): { shelf: Shelf; rows: T[] }[] {
  const order: Shelf[] = [...SHELVES, 'other'];
  return order.map((shelf) => ({ shelf, rows: rows.filter((r) => r.shelf === shelf) })).filter((s) => s.rows.length > 0);
}

/* ---------------------------------------------------------------- filter and search */

/** All, only Labib's own (Verified), or what others published (Public: nothing yet). */
export type MarketFilter = 'all' | 'verified' | 'public';
export const MARKET_FILTERS: readonly MarketFilter[] = ['all', 'verified', 'public'];

/** Who an entry comes from. The bundled catalogue is all Labib's. */
export type Publisher = 'labib' | 'public';

export function passes(filter: MarketFilter, by: Publisher): boolean {
  return filter === 'all' || (filter === 'verified' ? by === 'labib' : by === 'public');
}

/** The rows a search lets through: every word typed is somewhere in a row's words (either language), in any order. */
export function search<T extends { hay: string }>(rows: readonly T[], query: string): T[] {
  const words = foldForSearch(query).split(/\s+/).filter(Boolean);
  // the rows' words are folded here too: some rows (the person's own skills) build their words outside this file
  return words.length === 0 ? [...rows] : rows.filter((r) => { const hay = foldForSearch(r.hay); return words.every((w) => hay.includes(w)); });
}

const hayOf = (e: Entry, ...words: string[]): string => foldForSearch(`${e.id} ${e.tags.join(' ')} ${words.join(' ')}`);

/* ---------------------------------------------------------------- agents */

/** A catalogue agent (a starter) or a team, as a row or a card. */
export interface AgentRow {
  kind: 'agent' | 'team';
  id: string;
  /** the language its words are in (the interface's, else its first) */
  lang: Lang;
  /** the agent's name, or the team's title */
  name: string;
  /** the agent's role, or what the team does */
  description: string;
  /** the agent's face, or each member's */
  faces: FaceLine[];
  /** the members' names (a team), for its card */
  members: string[];
  /** how many skills it comes with (a skill two members share counts once) */
  skills: number;
  shelf: Shelf;
  by: Publisher;
  hay: string;
}

/** Every catalogue team and agent in `lang`, the teams first (they are what a room is made from), each in the index's order. */
export function agentRows(c: Catalogue, lang: Lang): AgentRow[] {
  const teams = c.teams.map((e): AgentRow => {
    const l = langFor(e, lang);
    const team = e.body.team;
    const words = team.faces[l]!;
    const skills = new Set(team.agents.flatMap((a) => a.skills));
    const all = Object.values(team.faces).flatMap((f) => [f.title, f.description, ...f.agents.flatMap((a) => [a.name, a.role])]);
    return {
      kind: 'team', id: e.id, lang: l, name: words.title, description: words.description,
      faces: team.agents.map((a) => a.face ?? CATALOGUE_FACE), members: words.agents.map((a) => a.name),
      skills: skills.size, shelf: shelfOf(e.tags), by: 'labib', hay: hayOf(e, ...all),
    };
  });
  const agents = c.starters.map((e): AgentRow => {
    const l = langFor(e, lang);
    const { agent, faces } = e.body.starter;
    const words = faces[l]!;
    const all = Object.values(faces).flatMap((f) => [f.name, f.role]);
    return {
      kind: 'agent', id: e.id, lang: l, name: words.name, description: words.role,
      faces: [agent.face ?? CATALOGUE_FACE], members: [words.name],
      skills: agent.skills.length, shelf: shelfOf(e.tags), by: 'labib', hay: hayOf(e, ...all),
    };
  });
  return [...teams, ...agents];
}

/**
 * Teams and solo agents that directly serve the Saudi business and government market, in showcase order:
 * NDI team (National Data Index / NDMO), Founding team (a new Saudi business from zero), Raed (Saudi entrepreneurship & gov portals), Hamad (ZATCA VAT & Fatoora),
 * Mishal (Saudi B2B sales & Etimad tenders), Sales floor (Saudi tenders & SAR+VAT quotes),
 * Operations office (Saudi Sun–Thu ops, Hijri/Gregorian & SAR), Creative agency (Saudi client briefs),
 * Marketing room (Saudi social channels), Customer care (Saudi Arabic/English support),
 * and Findings team (Saudi entity & leadership briefings).
 */
export const SAUDI_BUSINESS_IDS: readonly string[] = [
  'ndi-team',
  'founding-team',
  'entrepreneurship-expert',
  'zatca-books',
  'saudi-sales',
  'sales-floor',
  'operations-office',
  'creative-agency',
  'marketing-room',
  'customer-care',
  'findings-team',
];

/** The Saudi Business Agents showcase: every team and solo agent serving the Saudi business market, in curated order. */
export function saudiBusinessAgents(rows: readonly AgentRow[]): AgentRow[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return SAUDI_BUSINESS_IDS.map((id) => byId.get(id)).filter((r): r is AgentRow => !!r);
}

/** The showcase shown at the top of the Agents section: Saudi Business Agents first (or a fallback mix for custom subsets). */
export function featured(rows: readonly AgentRow[], n?: number): AgentRow[] {
  const saudi = saudiBusinessAgents(rows);
  if (saudi.length) return n === undefined ? saudi : saudi.slice(0, n);
  const limit = n ?? 3;
  const teams = rows.filter((r) => r.kind === 'team');
  const agents = rows.filter((r) => r.kind === 'agent');
  const out: AgentRow[] = [];
  for (let i = 0; out.length < limit && (i < teams.length || i < agents.length); i++) {
    if (teams[i]) out.push(teams[i]!);
    if (out.length < limit && agents[i]) out.push(agents[i]!);
  }
  return out;
}

/** A catalogue face as the avatar's style (a face the avatar refuses, which the reader already rules out, is the default). */
export const styleOf = (face: FaceLine): AvatarStyle => lenient(faceToStyle(face)) ?? DEFAULT_FACE;

/** The names a catalogue agent goes by, in every language and every team (to tell which of the person's agents came from it). */
export function catalogueNames(c: Catalogue): Set<string> {
  const names = new Set<string>();
  for (const e of c.starters) for (const f of Object.values(e.body.starter.faces)) names.add(f.name.trim());
  for (const e of c.teams) for (const f of Object.values(e.body.team.faces)) for (const a of f.agents) names.add(a.name.trim());
  return names;
}

/** One skill of the bot wizard's list, as the wizard takes it (`@labib/ui/BotWizard` `SkillDraft` without its key). */
export interface PresetSkill {
  name: string;
  description: string;
  body: string;
  /** the catalogue title, shown as where it came from */
  title: string;
}

/** A catalogue agent as the bot wizard's starting point: its name, face, soul as instructions, one-line job and skills. */
export interface AgentPreset {
  name: string;
  face: AvatarStyle;
  instructions: string;
  job: string;
  skills: PresetSkill[];
}

/** The bot wizard filled in from a catalogue agent (starter), in `lang` (else its first). Throws for an unknown id. */
export function agentPreset(c: Catalogue, starterId: string, lang: Lang): AgentPreset {
  const entry = c.starters.find((e) => e.id === starterId);
  if (!entry) throw new Error(`the catalogue has no agent ${starterId}`);
  const draft = planStarter(c, entry, langFor(entry, lang));
  return {
    name: draft.name,
    face: styleOf(draft.face),
    instructions: draft.create.instructions ?? '',
    job: draft.role,
    skills: draft.skills.map((s) => ({ name: s.id, description: s.description, body: s.body, title: s.title })),
  };
}

/* ---------------------------------------------------------------- briefs */

/** A skill as a brief lists it: its id (to open its own brief), its title and one line about it. */
export interface BriefSkill {
  id: string;
  title: string;
  description: string;
}

/** A suggested routine as a brief lists it: its name, what it does each time, when, and (in a team) whose it is. */
export interface BriefRoutine {
  name: string;
  what: string;
  when: RoutineWhen;
  /** the member that runs it (a team's routines only) */
  by?: string;
}

/** A member of a team as its brief lists it. */
export interface BriefMember {
  name: string;
  role: string;
  face: FaceLine;
}

/**
 * What pressing a catalogue agent or team shows (the Marketplace's side panel): what it does, a team's agents, the skills
 * it comes with, the apps it connects to and its routines, all in `lang` (else the entry's first language).
 */
export interface AgentBrief {
  kind: 'agent' | 'team';
  id: string;
  lang: Lang;
  name: string;
  /** the agent's role, or what the team does */
  description: string;
  faces: FaceLine[];
  /** a team's agents; empty for a single agent */
  members: BriefMember[];
  /** every skill it comes with, once each, in the order first met */
  skills: BriefSkill[];
  /** the apps and sites it connects to (`gmail`, `site:x.com`), once each */
  apps: string[];
  routines: BriefRoutine[];
}

/** A catalogue skill's brief: what it does, and which of the catalogue's teams and agents come with it. */
export interface SkillBrief {
  id: string;
  lang: Lang;
  title: string;
  description: string;
  shelf: Shelf;
  usedBy: SkillUser[];
}

const uniq = <T>(xs: readonly T[]): T[] => [...new Set(xs)];

function briefSkills(c: Catalogue, ids: readonly string[], lang: Lang): BriefSkill[] {
  return uniq(ids).flatMap((id) => {
    const e = c.byId.get(id);
    return e?.body.kind === 'skill' ? [{ id, title: titleOf(e, lang), description: descriptionOf(e, lang) }] : [];
  });
}

/** A catalogue agent's or team's brief in `lang`; undefined when the catalogue has no such entry. */
export function agentBrief(c: Catalogue, kind: 'agent' | 'team', id: string, lang: Lang): AgentBrief | undefined {
  const e = c.byId.get(id);
  if (kind === 'team' && e?.body.kind === 'team') {
    const l = langFor(e, lang);
    const team = e.body.team;
    const words = team.faces[l]!;
    const members = team.agents.map((a, i): BriefMember => ({ name: words.agents[i]?.name ?? '', role: words.agents[i]?.role ?? '', face: a.face ?? CATALOGUE_FACE }));
    return {
      kind, id, lang: l, name: words.title, description: words.description,
      faces: members.map((m) => m.face), members,
      skills: briefSkills(c, team.agents.flatMap((a) => a.skills), l),
      apps: uniq(team.agents.flatMap((a) => a.apps)),
      routines: team.agents.flatMap((a, i) => routineDrafts(a.routines, words.agents[i]?.routines ?? []).map((r) => ({ ...r, by: members[i]!.name }))),
    };
  }
  if (kind === 'agent' && e?.body.kind === 'starter') {
    const l = langFor(e, lang);
    const { agent, faces } = e.body.starter;
    const words = faces[l]!;
    return {
      kind, id, lang: l, name: words.name, description: words.role,
      faces: [agent.face ?? CATALOGUE_FACE], members: [],
      skills: briefSkills(c, agent.skills, l),
      apps: uniq(agent.apps),
      routines: routineDrafts(agent.routines, words.routines),
    };
  }
  return undefined;
}

/** A catalogue skill's brief in `lang`; undefined when the catalogue has no such skill. */
export function skillBrief(c: Catalogue, id: string, lang: Lang): SkillBrief | undefined {
  const e = c.byId.get(id);
  if (e?.body.kind !== 'skill') return undefined;
  return { id, lang: langFor(e, lang), title: titleOf(e, lang), description: descriptionOf(e, lang), shelf: shelfOf(e.tags), usedBy: skillUsers(c, id, lang) };
}

/* ---------------------------------------------------------------- skills */

/** A catalogue skill as a row. */
export interface SkillRow {
  id: string;
  lang: Lang;
  title: string;
  description: string;
  shelf: Shelf;
  by: Publisher;
  hay: string;
}

export function skillRows(c: Catalogue, lang: Lang): SkillRow[] {
  return c.skills.map((e) => {
    const all = Object.values(e.body.faces).flatMap((f) => [f.title, f.content.description]);
    return { id: e.id, lang: langFor(e, lang), title: titleOf(e, lang), description: descriptionOf(e, lang), shelf: shelfOf(e.tags), by: 'labib' as const, hay: hayOf(e, ...all) };
  });
}

/** A skill on one of the person's agents, as `skills.list` gives it. */
export interface HeldSkill {
  name: string;
  description: string;
  source?: 'taught' | 'user' | 'bundled';
  botId?: string;
  updatedAt?: number;
}

/** Where one of the person's skills came from: Labib's catalogue, taught by showing, or written on this computer. */
export type SkillOrigin = 'catalogue' | 'taught' | 'made';

/** One of the person's skills, by name, across their agents. */
export interface OwnedSkill {
  name: string;
  /** the catalogue's title for one from the catalogue, else its name */
  title: string;
  description: string;
  origin: SkillOrigin;
  /** the agents that have it, in the order of `bots` */
  botIds: string[];
  /** the latest change on any of them */
  updatedAt: number;
}

/**
 * The person's skills, one row per name (the same skill on three agents is one row "On 3 of N"), those changed last
 * first. Skills of agents no longer here are left out.
 */
export function ownedSkills(held: readonly HeldSkill[], bots: readonly { id: string }[], c: Catalogue, lang: Lang): OwnedSkill[] {
  const order = new Map(bots.map((b, i) => [b.id, i]));
  const byName = new Map<string, OwnedSkill>();
  for (const k of held) {
    if (!k.botId || !order.has(k.botId)) continue;
    const entry = c.byId.get(k.name);
    const fromCatalogue = entry?.body.kind === 'skill';
    let row = byName.get(k.name);
    if (!row) {
      row = {
        name: k.name,
        title: fromCatalogue ? titleOf(entry, lang) : k.name,
        description: k.description || (fromCatalogue ? descriptionOf(entry, lang) : ''),
        origin: k.source === 'taught' ? 'taught' : fromCatalogue ? 'catalogue' : 'made',
        botIds: [], updatedAt: 0,
      };
      byName.set(k.name, row);
    }
    if (!row.botIds.includes(k.botId)) row.botIds.push(k.botId);
    row.updatedAt = Math.max(row.updatedAt, k.updatedAt ?? 0);
  }
  for (const row of byName.values()) row.botIds.sort((a, b) => order.get(a)! - order.get(b)!);
  return [...byName.values()].sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
}

/** Which of the person's agents have a skill of this name. */
export function holders(held: readonly HeldSkill[], name: string): Set<string> {
  return new Set(held.filter((k) => k.name === name && k.botId).map((k) => k.botId!));
}

/** A catalogue skill as `skills.save` writes it on an agent (as hiring writes it: the words in `lang`, else its first language). */
export function catalogueSkillText(c: Catalogue, id: string, lang: Lang): { name: string; description: string; body: string } {
  const d = skillDraft(c, id, lang);
  return { name: d.id, description: d.description, body: d.body };
}

/* ---------------------------------------------------------------- a skill from GitHub */

/** A link to a skill on GitHub: a repository, a folder in one, or a SKILL.md itself. */
export interface GitHubLink {
  owner: string;
  repo: string;
  /** the branch, tag or commit; undefined: the repository's default branch */
  ref: string | undefined;
  /** the folder or file inside the repository ('' for its root) */
  path: string;
  /** the link is to a file (a SKILL.md, or another markdown file), not a folder */
  file: boolean;
}

const SEGMENT = /^[A-Za-z0-9_.-]+$/;

/**
 * Reads a GitHub link as typed or pasted: `github.com/owner/repo`, `…/tree/<ref>/<folder>`, `…/blob/<ref>/<file>`, or
 * `raw.githubusercontent.com/owner/repo/<ref>/<file>`, with or without `https://`. A branch with a `/` in its name
 * cannot be told from a folder in such a link; the first part after `tree` or `blob` is taken as the branch. Anything
 * else: null (the field is a search then).
 */
export function parseGitHubLink(text: string): GitHubLink | null {
  const s = text.trim();
  // a path that climbs (`..`) is refused before the URL reader folds it away
  if (!s || /\s/.test(s) || /(^|\/|%2f)\.\.?(\/|%2f|$)/i.test(s)) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const parts = url.pathname.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  if (parts.some((p) => p === '..' || p === '.')) return null;
  const owner = parts[0];
  const repo = parts[1]?.replace(/\.git$/, '');
  if (!owner || !repo || !SEGMENT.test(owner) || !SEGMENT.test(repo)) return null;
  if (host === 'raw.githubusercontent.com') {
    const ref = parts[2];
    const path = parts.slice(3).join('/');
    if (!ref || !path) return null;
    return { owner, repo, ref, path, file: true };
  }
  if (host !== 'github.com') return null;
  const kind = parts[2];
  if (kind === undefined) return { owner, repo, ref: undefined, path: '', file: false };
  if ((kind !== 'tree' && kind !== 'blob') || !parts[3]) return null;
  return { owner, repo, ref: parts[3], path: parts.slice(4).join('/'), file: kind === 'blob' };
}

/** How a link is shown: owner/repo and the folder. */
export const linkLabel = (l: GitHubLink): string => [`${l.owner}/${l.repo}`, l.path].filter(Boolean).join('/');

/** Where the skill's text is read from: the file itself, or the folder's SKILL.md (then skill.md). */
export function rawUrls(l: GitHubLink): string[] {
  const ref = l.ref ?? 'HEAD';
  const base = `https://raw.githubusercontent.com/${encodeURIComponent(l.owner)}/${encodeURIComponent(l.repo)}/${ref.split('/').map(encodeURIComponent).join('/')}`;
  const at = (p: string): string => `${base}/${p.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;
  if (l.file) return [at(l.path)];
  const dir = l.path ? `${l.path}/` : '';
  return [at(`${dir}SKILL.md`), at(`${dir}skill.md`)];
}

/** What a skill read from a link is named after when its text names nothing: its folder (or the repository). */
export function linkFolderName(l: GitHubLink): string {
  const parts = l.path.split('/').filter(Boolean);
  if (l.file) parts.pop();
  return parts.pop() ?? l.repo;
}

/** A SKILL.md's largest size worth reading from a link (the wizard's limit on a skill's text, with room for its header). */
export const LINK_TEXT_MAX = 110_000;

/** Reads a skill's text from a GitHub link: the first of `rawUrls` that answers. Throws with the status when none does. */
export async function fetchSkillText(l: GitHubLink, get: (url: string) => Promise<Response> = (u) => fetch(u)): Promise<string> {
  let last = '';
  for (const url of rawUrls(l)) {
    const res = await get(url);
    if (res.ok) {
      const text = await res.text();
      if (text.length > LINK_TEXT_MAX) throw new Error('tooBig');
      return text;
    }
    last = `${res.status}`;
  }
  throw new Error(last === '404' ? 'notFound' : `http ${last}`);
}
