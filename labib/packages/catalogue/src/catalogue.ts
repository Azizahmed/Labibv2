/**
 * A whole catalogue from file contents (pure: no Node APIs, so the renderer can load bundled data with it). The loader
 * in `node.ts` reads the same shape from a folder.
 */
import { CatalogueFormatError } from './errors';
import { parseEntry, parseIndex } from './parse';
import { byteLen } from './text';
import { isSkill, isStarter, isTeam, type Entry, type Index, type Lang, type SkillEntry, type StarterEntry, type TeamEntry } from './types';

/** The most bytes a whole catalogue (index and entries) holds. */
export const TOTAL_MAX = 8 * 1024 * 1024;

export interface Catalogue {
  index: Index;
  /** every entry, in the index's order */
  entries: Entry[];
  skills: SkillEntry[];
  teams: TeamEntry[];
  starters: StarterEntry[];
  /** an entry by its id (ids are unique across the whole catalogue) */
  byId: ReadonlyMap<string, Entry>;
}

/**
 * Reads a catalogue: the index's text and every entry file it lists, `files` keyed by the path the index gives
 * (`teams/operations-office.md`). Refuses the whole catalogue when a listed file is missing or breaks the format, when
 * two entries share an id, or when a team or starter names a skill the catalogue does not have.
 */
export function loadCatalogue(indexText: string, files: Readonly<Record<string, string>>): Catalogue {
  let total = byteLen(indexText);
  const index = parseIndexIn(indexText);
  const entries: Entry[] = [];
  const byId = new Map<string, Entry>();
  for (const path of index.entries) {
    const text = files[path];
    if (text === undefined) throw new CatalogueFormatError(0, 'the index lists this file but it is not there', path);
    total += byteLen(text);
    if (total > TOTAL_MAX) throw new CatalogueFormatError(0, `the catalogue is larger than ${TOTAL_MAX} bytes`, path);
    let entry: Entry;
    try {
      entry = parseEntry(text);
    } catch (e) {
      throw e instanceof CatalogueFormatError ? e.inFile(path) : e;
    }
    if (byId.has(entry.id)) throw new CatalogueFormatError(0, `the id ${JSON.stringify(entry.id)} is used by two entries`, path);
    byId.set(entry.id, entry);
    entries.push(entry);
  }
  const skills = entries.filter(isSkill);
  const skillIds = new Set(skills.map((s) => s.id));
  entries.forEach((e, i) => {
    const plans = isTeam(e) ? e.body.team.agents : isStarter(e) ? [e.body.starter.agent] : [];
    for (const plan of plans) {
      for (const id of plan.skills) {
        if (!skillIds.has(id)) throw new CatalogueFormatError(0, `names the skill ${JSON.stringify(id)}, which the catalogue does not have`, index.entries[i]);
      }
    }
  });
  return { index, entries, skills, teams: entries.filter(isTeam), starters: entries.filter(isStarter), byId };
}

function parseIndexIn(text: string): Index {
  try {
    return parseIndex(text);
  } catch (e) {
    throw e instanceof CatalogueFormatError ? e.inFile('index.md') : e;
  }
}

/** `want` if the entry has it, else its first language. */
export const langFor = (e: Entry, want: Lang): Lang => (e.languages.includes(want) ? want : e.languages[0] ?? 'en');

/** An entry's title in `lang` (else its first language): a skill's or team's title, a starter's name. */
export function titleOf(e: Entry, lang: Lang): string {
  const l = langFor(e, lang);
  switch (e.body.kind) {
    case 'skill': return e.body.faces[l]?.title ?? '';
    case 'team': return e.body.team.faces[l]?.title ?? '';
    case 'starter': return e.body.starter.faces[l]?.name ?? '';
  }
}

/** An entry's description in `lang` (else its first language): a starter's is its role. */
export function descriptionOf(e: Entry, lang: Lang): string {
  const l = langFor(e, lang);
  switch (e.body.kind) {
    case 'skill': return e.body.faces[l]?.content.description ?? '';
    case 'team': return e.body.team.faces[l]?.description ?? '';
    case 'starter': return e.body.starter.faces[l]?.role ?? '';
  }
}

/** The skill with this id; throws when there is none. */
export function skillById(c: Catalogue, id: string): SkillEntry {
  const e = c.byId.get(id);
  if (!e || !isSkill(e)) throw new Error(`the catalogue has no skill ${JSON.stringify(id)}`);
  return e;
}
