/**
 * Which of the catalogue's teams and ready agents come with a skill: the Marketplace's skill brief ("Used by") on the
 * computer and on the phone. Pure.
 */
import type { Catalogue } from './catalogue';
import { langFor } from './catalogue';
import { DEFAULT_FACE } from './face';
import type { FaceLine, Lang } from './types';

/** A team or a ready agent that comes with a skill, in one language. */
export interface SkillUser {
  kind: 'team' | 'agent';
  id: string;
  /** the language its name is in (the one asked for, else its first) */
  lang: Lang;
  /** the team's title, or the agent's name */
  name: string;
  /** the agent's face, or every member's */
  faces: FaceLine[];
}

/** The teams (any member has it) then the ready agents that come with skill `skillId`, each in the index's order. */
export function skillUsers(c: Catalogue, skillId: string, lang: Lang): SkillUser[] {
  const teams = c.teams
    .filter((e) => e.body.team.agents.some((a) => a.skills.includes(skillId)))
    .map((e): SkillUser => {
      const l = langFor(e, lang);
      const team = e.body.team;
      return { kind: 'team', id: e.id, lang: l, name: team.faces[l]?.title ?? e.id, faces: team.agents.map((a) => a.face ?? DEFAULT_FACE) };
    });
  const agents = c.starters
    .filter((e) => e.body.starter.agent.skills.includes(skillId))
    .map((e): SkillUser => {
      const l = langFor(e, lang);
      const { agent, faces } = e.body.starter;
      return { kind: 'agent', id: e.id, lang: l, name: faces[l]?.name ?? e.id, faces: [agent.face ?? DEFAULT_FACE] };
    });
  return [...teams, ...agents];
}
