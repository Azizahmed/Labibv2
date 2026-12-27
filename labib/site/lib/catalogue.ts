/**
 * The ready teams and agents the pages show, read at build time from Labib's own catalogue
 * (labib/packages/catalogue/data, MIT): their titles in both languages, each agent's name, role and face, and how many
 * there are. Only what the pages need is read; the app's full reader is @labib/catalogue's `parseEntry`.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseFaceLine, safeId, styleSvg, DEFAULT_FACE, type AvatarStyle } from '@labib/avatar/core';
import type { Lang } from './strings';

const DATA = path.join(process.cwd(), '..', 'packages', 'catalogue', 'data');

/** `id`: the name of its face's picture (app/faces) */
export interface TeamAgent { id: string; face: AvatarStyle; name: Record<Lang, string>; role: Record<Lang, string> }
/** `about`: what the team does, in a sentence or two */
export interface Team { id: string; title: Record<Lang, string>; about: Record<Lang, string>; agents: TeamAgent[] }

/** `@@@ <name>` sections with their `key: value` lines */
function sections(text: string): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  let current: Record<string, string> | null = null;
  for (const line of text.split(/\r?\n/)) {
    const head = /^@@@ (.+)$/.exec(line);
    if (head) {
      current = {};
      out.set(head[1]!.trim(), current);
      continue;
    }
    const kv = /^([a-z][a-z ]*):\s?(.*)$/.exec(line);
    if (current && kv && !(kv[1]! in current)) current[kv[1]!] = kv[2]!.trim();
  }
  return out;
}

function faceOf(line: string | undefined): AvatarStyle {
  if (!line) return DEFAULT_FACE;
  const r = parseFaceLine(line);
  return r.ok ? r.style : DEFAULT_FACE;
}

export function readTeam(id: string): Team {
  const s = sections(readFileSync(path.join(DATA, 'teams', `${id}.md`), 'utf8'));
  const need = (name: string, key: string): string => {
    const v = s.get(name)?.[key];
    if (!v) throw new Error(`catalogue team ${id}: no "${key}" in @@@ ${name}`);
    return v;
  };
  const agents: TeamAgent[] = [];
  for (let n = 1; s.has(`agent ${n}`); n++) {
    agents.push({
      face: faceOf(s.get(`agent ${n}`)?.face),
      id: `${id}-${agents.length}`,
      name: { en: need(`en agent ${n}`, 'name'), ar: need(`ar agent ${n}`, 'name') },
      role: { en: need(`en agent ${n}`, 'role'), ar: need(`ar agent ${n}`, 'role') },
    });
  }
  return {
    id,
    title: { en: need('en', 'title'), ar: need('ar', 'title') },
    about: { en: need('en', 'description'), ar: need('ar', 'description') },
    agents,
  };
}

/** one of the ready agents that work alone; `role` is its short line ("Minutes writer") */
export function readStarter(id: string): TeamAgent {
  const s = sections(readFileSync(path.join(DATA, 'starters', `${id}.md`), 'utf8'));
  const need = (name: string, key: string): string => {
    const v = s.get(name)?.[key];
    if (!v) throw new Error(`catalogue agent ${id}: no "${key}" in @@@ ${name}`);
    return v;
  };
  return { id, face: faceOf(s.get('agent')?.face), name: { en: need('en', 'name'), ar: need('ar', 'name') }, role: { en: need('en', 'role line'), ar: need('ar', 'role line') } };
}

/** every team, in the order the catalogue lists them */
export function readTeams(): Team[] {
  const index = readFileSync(path.join(DATA, 'index.md'), 'utf8');
  return [...index.matchAll(/^teams\/([a-z0-9-]+)\.md\r?$/gm)].map((m) => readTeam(m[1]!));
}

/** the pictures of 25 ready agents, as many as the largest plan's: one of each team in turn, so neighbours differ */
export function readCrowd(): string[] {
  const teams = readTeams().map((t) => t.agents);
  return Array.from({ length: 8 }, (_, i) => teams.flatMap((a) => a[i] ?? [])).flat().slice(0, 25).map(faceSrc);
}

/** every ready agent's face, by its picture's name: the teams' and the ones that work alone */
export function readFaces(): Map<string, AvatarStyle> {
  const alone = readdirSync(path.join(DATA, 'starters')).filter((f) => f.endsWith('.md')).map((f) => readStarter(f.slice(0, -3)));
  return new Map([...readTeams().flatMap((t) => t.agents), ...alone].map((a) => [a.id, a.face]));
}

/** an agent's face as a picture file */
export function faceSvg({ id, face }: Pick<TeamAgent, 'id' | 'face'>): string {
  const svg = styleSvg(face, { id: safeId(id), state: 'idle' });
  return svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
}

/**
 * Where that picture is. The address carries a mark of the drawing: browsers and the host's cache keep these files for a
 * week, so without it a new face showed as the old one until then (2026-12-27).
 */
export const faceSrc = (agent: Pick<TeamAgent, 'id' | 'face'>): string => `/faces/${agent.id}.svg?v=${createHash('sha256').update(faceSvg(agent)).digest('hex').slice(0, 8)}`;

/** how many ready teams, agents and skills Labib comes with: counted, so the page can't say an old number */
export function counts(): { teams: number; starters: number; skills: number } {
  const n = (kind: string) => readdirSync(path.join(DATA, kind)).filter((f) => f.endsWith('.md')).length;
  return { teams: n('teams'), starters: n('starters'), skills: n('skills') };
}
