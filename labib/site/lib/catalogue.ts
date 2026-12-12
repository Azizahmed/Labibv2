/**
 * The ready teams the home page shows, read at build time from Labib's own catalogue
 * (labib/packages/catalogue/data, MIT): their titles and descriptions in both languages, and each agent's name, role
 * and face. Only what the page needs is read; the app's full reader is @labib/catalogue's `parseEntry`.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseFaceLine, DEFAULT_FACE, type AvatarStyle } from '@labib/avatar/core';
import type { Lang } from './strings';

const DATA = path.join(process.cwd(), '..', 'packages', 'catalogue', 'data');

export interface TeamAgent { face: AvatarStyle; name: Record<Lang, string>; role: Record<Lang, string> }
export interface Team { id: string; title: Record<Lang, string>; description: Record<Lang, string>; lead: number; agents: TeamAgent[] }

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
    const kv = /^([a-z]+):\s?(.*)$/.exec(line);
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
      name: { en: need(`en agent ${n}`, 'name'), ar: need(`ar agent ${n}`, 'name') },
      role: { en: need(`en agent ${n}`, 'role'), ar: need(`ar agent ${n}`, 'role') },
    });
  }
  return {
    id,
    title: { en: need('en', 'title'), ar: need('ar', 'title') },
    description: { en: need('en', 'description'), ar: need('ar', 'description') },
    lead: Number(s.get('room')?.lead ?? '1'),
    agents,
  };
}

/** every team, Saudi-market teams featured first, then the catalogue index's order */
export function readTeams(): Team[] {
  const index = readFileSync(path.join(DATA, 'index.md'), 'utf8');
  const ids = [...index.matchAll(/^teams\/([a-z0-9-]+)\.md\r?$/gm)].map((m) => m[1]!);
  const scored = ids.map((id, idx) => {
    const raw = readFileSync(path.join(DATA, 'teams', `${id}.md`), 'utf8');
    const isSaudi = /^tags:.*\bsaudi\b/im.test(raw) || /ndi|ndmo|saudi/i.test(id);
    return { team: readTeam(id), isSaudi, idx };
  });
  scored.sort((a, b) => Number(b.isSaudi) - Number(a.isSaudi) || a.idx - b.idx);
  return scored.map((x) => x.team);
}
