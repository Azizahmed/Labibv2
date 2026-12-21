/**
 * The teams as the gallery shows them: cards in the interface's language, and the search over them. Pure.
 */
import {
  descriptionOf, faceToStyle, foldForSearch, langFor, skillById, titleOf, DEFAULT_FACE as CATALOGUE_DEFAULT_FACE,
  type Catalogue, type FaceLine, type Lang, type TeamEntry,
} from '@labib/catalogue';
import { DEFAULT_FACE, lenient, type AvatarStyle } from '@labib/avatar';
import { groupHopsDefault } from '@appubot/protocol';

/** A member of a team as its card shows it. */
export interface MemberCard {
  name: string;
  role: string;
  face: FaceLine;
}

/** A team as the gallery shows it, in one language. */
export interface TeamCard {
  id: string;
  /** the language its words are in (the interface's, else the team's first) */
  lang: Lang;
  title: string;
  description: string;
  members: MemberCard[];
  /** the lead's name; undefined when the team has no room or no lead */
  lead: string | undefined;
  /** the room's hop limit, as the protocol takes it; undefined when the team has no room */
  hops: number | undefined;
  tags: string[];
  /** every word it can be found by, in both languages, lower case */
  hay: string;
}

/** A catalogue face as the avatar's style; a face the avatar refuses (it cannot be: the reader checks the same rules) is the default one. */
export const styleOfFace = (face: FaceLine): AvatarStyle => lenient(faceToStyle(face)) ?? DEFAULT_FACE;

/** The catalogue's teams as cards in `lang` (a team without words in it shows its first language), in the index's order. */
export function teamCards(c: Catalogue, lang: Lang): TeamCard[] {
  return c.teams.map((entry) => cardOf(c, entry, lang));
}

function cardOf(c: Catalogue, entry: TeamEntry, want: Lang): TeamCard {
  const lang = langFor(entry, want);
  const team = entry.body.team;
  const words = team.faces[lang]!;
  const members = team.agents.map((plan, i) => ({
    name: words.agents[i]?.name ?? '', role: words.agents[i]?.role ?? '', face: plan.face ?? CATALOGUE_DEFAULT_FACE,
  }));
  let hay = `${entry.id} ${entry.tags.join(' ')}`;
  for (const f of Object.values(team.faces)) {
    hay += ` ${f.title} ${f.description} ${f.room ?? ''}`;
    for (const a of f.agents) hay += ` ${a.name} ${a.role}`;
  }
  for (const plan of team.agents) for (const id of plan.skills) hay += ` ${titleOf(skillById(c, id), lang)} ${descriptionOf(skillById(c, id), lang)}`;
  return {
    id: entry.id, lang, title: words.title, description: words.description, members,
    lead: team.room ? members[team.room.lead]?.name : undefined,
    hops: team.room ? groupHopsDefault(team.agents.length) : undefined, // the room's default: 3 per member
    tags: [...entry.tags], hay: foldForSearch(hay),
  };
}

/** The cards a search lets through: every word typed is somewhere in a card's words (either language), in any order. */
export function searchTeams(cards: readonly TeamCard[], query: string): TeamCard[] {
  const words = foldForSearch(query).split(/\s+/).filter(Boolean);
  return words.length === 0 ? [...cards] : cards.filter((c) => words.every((w) => c.hay.includes(w)));
}
