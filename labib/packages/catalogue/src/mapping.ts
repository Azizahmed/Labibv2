/**
 * Catalogue entries to AppuBot's gateway: a team (in one language) becomes bots, their skills and a group; a starter
 * becomes one bot. Nothing here calls anything: it builds the drafts and the exact `MethodParams` the gateway takes, and
 * `runHire` (in `run.ts`) makes the calls.
 *
 * What goes where (docs/PLAN.md, phase 3.3), and what does not map, is written next to each field below and listed in
 * `MAPPING_NOTES`.
 *
 *  - agent name, role           -> `bots.create` `name`, `job`
 *  - soul (or temperament+work) -> `bots.create` `instructions` (a first soul composed like Labib (Rust) does)
 *  - skills                     -> `skills.save` `{ botId, name, description, body }` once per skill per bot
 *  - room                       -> `groups.create` `{ name, botIds, leadId, folder }` (its hop limit: the default, 3 per member)
 *  - engine: any                -> providerId left out (AppuBot's default applies); a named engine only when installed
 *  - asks                       -> `bots.create` `modeId: 'auto'` (Auto); no asks: left out
 *  - face                       -> `bots.create` `avatarStyle` (a plain object in the avatar package's saved-style form); the
 *                                  `FaceLine` is kept on the draft too, plus an AppuBot shape/colour for computers that predate Labib
 *  - knowledge                  -> appended to the new bot's memory (`bots.memory.get`, then `bots.memory.set`)
 *  - routines                   -> `routines.create` `{ botId, name, prompt, schedule }` each (an "on request" one is not made)
 *  - apps                       -> `bots.create` `template: { id, apps }`, which the health check reads; connecting them is
 *                                  offered once hired (the window's own Apps flow), never done here
 */
import { GROUP_HOPS_LIMIT, groupHopsDefault, type MethodParams } from '@appubot/protocol';
import { descriptionOf, skillById, titleOf, type Catalogue } from './catalogue';
import { CHARACTER_LOOKS, DEFAULT_FACE, FACE_COLOURS, faceToStyle } from './face';
import { cronOf } from './plan';
import { composeSoul } from './soul';
import type {
  AgentPlan, AnswerMode, AskKind, EngineHint, FaceLine, FaceShape, FirstQuestion, Lang, RoutineWhen, RoutineWords, StarterEntry,
  Temperament, TeamEntry,
} from './types';

export type BotCreateParams = MethodParams<'bots.create'>;
export type SkillSaveParams = MethodParams<'skills.save'>;
export type GroupCreateParams = MethodParams<'groups.create'>;
export type RoutineCreateParams = MethodParams<'routines.create'>;

/** The notes a person (or a review) can read about what the mapping does not carry over. */
export const MAPPING_NOTES = {
  hops:
    "A Labib room's bots may send each other 3 messages per member after the person's last (`groupHopsMax`: 3 members, 9), unless " +
    "the room's settings set its own (`Group.hopsMax`, 1 to `GROUP_HOPS_LIMIT`). A hired team keeps that default: the team's own " +
    '`hops` in the catalogue is not sent, and the room\'s limit follows its members as they change.',
  answers:
    'The core sends a message that names nobody to the group lead when there is one, else to every member. `answers: lead` ' +
    'maps to leadId; `everyone` leaves leadId out; `auto` (a model picks who answers) has no equivalent and uses the lead.',
  asks:
    'Labib has four permission choices per bot (modeId `default` = Ask first, `acceptEdits` = Accept edits, `auto` = Auto, `bypassPermissions` = Full access). Any ' +
    'ask maps to `auto`; which kind (write, edit, delete, command, network) is lost. No asks: modeId is left out.',
  engine:
    "`any` leaves providerId out so Settings' default agent applies. `claude-code` and `codex` are used only when the " +
    'caller says that provider is installed; `openai-compatible` has no provider in the core and is left out.',
  skills:
    '`skills.save` writes one SKILL.md per bot with source `user` (the gateway cannot write `bundled`). A skill\'s supporting ' +
    'files cannot be written as files through it: they are added to the SKILL.md body under "Reference file" headings. The ' +
    'skill is named by its English id in both languages, because the core only takes a-z, 0-9 and - as a skill folder name.',
  face:
    '`bots.create` takes the face as `avatarStyle` (Labib, phase 2); a computer that predates it ignores the field. The face is ' +
    'also kept as `BotDraft.face`, and `bots.create` still gets an approximate shape and colour from the core (the shape only where ' +
    'it exists among the core\'s eight everywhere-supported shapes) so an older computer draws something close.',
  starter:
    "A starter's first words and first question have no gateway call: the core's `greet` is its own greeting. They are kept on " +
    'the draft (`firstWords`, `question`) for the new-agent page to show.',
  knowledge:
    "Knowledge lines are added under a heading at the end of the new bot's MEMORY.md (read, then written whole: the gateway " +
    'has no append). The bot may change or forget them later like any memory.',
  routines:
    'Each scheduled routine becomes a routine on the computer\'s own clock, delivered as a notification. "On request" ' +
    'routines are suggestions only: nothing is scheduled for them.',
  apps:
    'The apps a ready agent needs are kept on the bot (`Bot.template`) for the health check; a computer that predates it ' +
    'ignores the field. Sites (`site:x.com`) are read in the person\'s own signed-in browser: no connection is made for them.',
} as const;

/* ---------- drafts ---------- */

/** One skill to write into a bot's folder through `skills.save`. */
export interface SkillDraft {
  /** the catalogue entry's id: the skill's name in AppuBot (a-z, 0-9, -) */
  id: string;
  /** the title in the chosen language */
  title: string;
  description: string;
  /** the skill's instructions, then its supporting files, in the chosen language */
  body: string;
  /** the supporting files as the catalogue has them (path -> text), for a writer that can make real files */
  files: Record<string, string>;
}

/** One of a bot's routines as hiring makes it: its schedule, and its words in the chosen language. */
export interface RoutineDraft extends RoutineWords {
  when: RoutineWhen;
}

/** One bot to make. */
export interface BotDraft {
  /** stable within a plan: `<entry id>:<n>` (n from 1) */
  key: string;
  lang: Lang;
  name: string;
  /** the one-line role: AppuBot's `job` */
  role: string;
  /** the face as the catalogue wrote it; Labib's default face when it named none */
  face: FaceLine;
  engine: EngineHint;
  asks: AskKind[];
  skills: SkillDraft[];
  /** the lines its memory starts with */
  knowledge: string[];
  /** its routines (an "on request" one is shown, never scheduled) */
  routines: RoutineDraft[];
  /** the apps and sites it needs (`gmail`, `site:x.com`) */
  apps: string[];
  /** the provider to use when `engine` names one that is installed; undefined: AppuBot's default applies */
  providerId: string | undefined;
  /** `bots.create` params without `providerId`, which the caller resolves (`botCreateParams`) */
  create: Omit<BotCreateParams, 'providerId'>;
}

/** A starter's draft: a bot, and what it says first. */
export interface StarterDraft extends BotDraft {
  temperament: Temperament;
  /** what they say first, waiting in their first conversation (no gateway call carries it) */
  firstWords: string;
  question: FirstQuestion | undefined;
}

/** The group a team makes. */
export interface GroupDraft {
  name: string;
  /** the members' bot keys, in the team's order */
  memberKeys: string[];
  /** the bot key marked lead in the team */
  leadKey: string;
  /** what the team asked for */
  answers: AnswerMode;
  /** true when `leadId` is sent: `lead` and `auto` send it, `everyone` does not */
  leadApplied: boolean;
  /** the room's hop limit as it will start: 3 per member (`groupHopsDefault`); not sent, the room keeps its default (`MAPPING_NOTES.hops`) */
  hops: number;
  /** the folder the room works in, sent as `folder` (absolute; made when missing); undefined: each member's own folder */
  folder?: string;
}

/** What hiring a team makes. */
export interface TeamPlan {
  teamId: string;
  lang: Lang;
  title: string;
  description: string;
  bots: BotDraft[];
  /** undefined for a team of one agent */
  group: GroupDraft | undefined;
}

export interface MappingOptions {
  /** how the person is called, for the souls ("You work for ...") */
  person?: string;
  /** ids of the providers installed and enabled: an agent's named engine is used only if it is here */
  availableProviders?: readonly string[];
}

/* ---------- pieces ---------- */

/** AppuBot's shapes that every computer takes (`BOT_SHAPES_V1`), by the kit's shape names that match. */
const SHAPE_TO_BOT: Partial<Record<FaceShape, NonNullable<BotCreateParams['shape']>>> = {
  circle: 'circle', squircle: 'squircle', square: 'square', capsule: 'pill', triangle: 'triangle', hexagon: 'hex', cloud: 'cloud', droplet: 'drop',
};

/** An approximate AppuBot look for a face, until the avatar package replaces it: the colour always, the shape when one matches. */
export function interimLook(face: FaceLine): { shape?: NonNullable<BotCreateParams['shape']>; color: string } {
  const body = face.character !== undefined ? CHARACTER_LOOKS[face.character] : undefined;
  const shape = body ? body.shape : face.shape;
  // a character's own colour, unless it stands on a background somebody picked
  const color = body && face.colour === undefined ? body.colour : FACE_COLOURS[face.colour ?? 0]!;
  const mapped = shape !== undefined ? SHAPE_TO_BOT[shape] : undefined;
  return { ...(mapped ? { shape: mapped } : {}), color };
}

/** A team's hop limit as the protocol takes it: a whole number from 1 to `GROUP_HOPS_LIMIT`. */
export const hopsOf = (hops: number): number => Math.min(GROUP_HOPS_LIMIT, Math.max(1, Math.round(hops)));

/** `auto` (Auto) when the agent asks for anything; no choice made (AppuBot's default) when it asks for nothing. */
export function modeFor(asks: readonly AskKind[]): 'auto' | undefined {
  return asks.length > 0 ? 'auto' : undefined;
}

/** The provider an engine hint names, when that provider is installed; `any` and the rest: none (the default applies). */
export function providerFor(engine: EngineHint, available: readonly string[] | undefined): string | undefined {
  if (engine === 'claude-code' || engine === 'codex') return available?.includes(engine) ? engine : undefined;
  return undefined;
}

const REFERENCE_HEADING: Record<Lang, string> = { en: 'Reference file', ar: 'ملف مرجعي' };

/** A skill in `lang`, as `skills.save` takes it. */
export function skillDraft(catalogue: Catalogue, id: string, lang: Lang): SkillDraft {
  const entry = skillById(catalogue, id);
  const l = entry.languages.includes(lang) ? lang : entry.languages[0]!;
  const face = entry.body.faces[l]!;
  let body = face.content.instructions;
  for (const [path, text] of Object.entries(face.content.files)) body += `\n\n## ${REFERENCE_HEADING[l]}: ${path}\n\n${text}`;
  return { id, title: face.title, description: face.content.description, body, files: { ...face.content.files } };
}

/** What a ready agent adds to the bot beside its skills: knowledge, routines (with their words) and apps; and where it came from. */
export interface ReadyParts {
  knowledge?: readonly string[];
  routines?: readonly RoutineDraft[];
  /** the catalogue entry it was hired from (`<team>:<n>` for a team's member); undefined: made from scratch */
  templateId?: string;
  /** its role line (wave 2 item 3), at most five words: under its name in the agents list until it writes its own */
  roleLine?: string;
}

/** The routines of a plan with their words in one language, paired by order. */
export const routineDrafts = (whens: readonly RoutineWhen[], words: readonly RoutineWords[]): RoutineDraft[] =>
  whens.map((when, i) => ({ when, name: words[i]?.name ?? '', what: words[i]?.what ?? '' }));

/** A bot draft from an agent's plan and its words in one language. */
export function makeBotDraft(
  key: string, lang: Lang, name: string, role: string, instructions: string, plan: AgentPlan, skills: SkillDraft[], opts: MappingOptions,
  parts: ReadyParts = {},
): BotDraft {
  const face = plan.face ?? DEFAULT_FACE;
  const mode = modeFor(plan.asks);
  const apps = [...plan.apps];
  return {
    key, lang, name, role, face, engine: plan.engine, asks: [...plan.asks], skills,
    knowledge: [...(parts.knowledge ?? [])], routines: (parts.routines ?? []).map((r) => ({ ...r })), apps,
    providerId: providerFor(plan.engine, opts.availableProviders),
    create: {
      name, job: role, instructions, ...interimLook(face), avatarStyle: faceToStyle(face), ...(mode ? { modeId: mode } : {}),
      ...(parts.roleLine ? { role: parts.roleLine } : {}),
      // the health check knows a hired ready agent by this (and a scratch agent that was given apps by its apps)
      ...(parts.templateId || apps.length > 0 ? { template: { id: parts.templateId ?? 'scratch', apps } } : {}),
    },
  };
}

/* ---------- team and starter ---------- */

/** A team in `lang` as the bots, skills and group it makes. Throws when the team has no words in `lang`. */
export function planTeam(catalogue: Catalogue, entry: TeamEntry, lang: Lang, opts: MappingOptions = {}): TeamPlan {
  const team = entry.body.team;
  const face = team.faces[lang];
  if (!face) throw new Error(`the team ${entry.id} has no ${lang} words`);
  const bots = team.agents.map((plan, i) => {
    const words = face.agents[i]!;
    const instructions = composeSoul({ name: words.name, role: words.role, person: opts.person, temperament: 'calm', work: words.soul, arabic: lang === 'ar' });
    const skills = plan.skills.map((id) => skillDraft(catalogue, id, lang));
    return makeBotDraft(`${entry.id}:${i + 1}`, lang, words.name, words.role, instructions, plan, skills, opts, {
      knowledge: words.knowledge, routines: routineDrafts(plan.routines, words.routines), templateId: `${entry.id}:${i + 1}`, roleLine: words.roleLine,
    });
  });
  let group: GroupDraft | undefined;
  if (team.room && face.room !== undefined) {
    const lead = bots[team.room.lead]!;
    group = {
      name: face.room,
      memberKeys: bots.map((b) => b.key),
      leadKey: lead.key,
      answers: team.room.answers,
      leadApplied: team.room.answers !== 'everyone',
      hops: groupHopsDefault(bots.length),
    };
  }
  return { teamId: entry.id, lang, title: face.title, description: face.description, bots, group };
}

/** A starter in `lang` as one bot (and what it says first). Throws when the starter has no words in `lang`. */
export function planStarter(catalogue: Catalogue, entry: StarterEntry, lang: Lang, opts: MappingOptions = {}): StarterDraft {
  const { agent, temperament, faces } = entry.body.starter;
  const words = faces[lang];
  if (!words) throw new Error(`the starter ${entry.id} has no ${lang} words`);
  const instructions = composeSoul({ name: words.name, role: words.role, person: opts.person, temperament, work: words.work, arabic: lang === 'ar' });
  const skills = agent.skills.map((id) => skillDraft(catalogue, id, lang));
  const bot = makeBotDraft(`${entry.id}:1`, lang, words.name, words.role, instructions, agent, skills, opts, {
    knowledge: words.knowledge, routines: routineDrafts(agent.routines, words.routines), templateId: entry.id, roleLine: words.roleLine,
  });
  return { ...bot, temperament, firstWords: words.firstWords, question: words.question };
}

/* ---------- the gateway's params ---------- */

/** `bots.create` params: the draft's, with a provider: the engine's when installed, else the one AppuBot uses by default. */
export function botCreateParams(draft: BotDraft, defaultProviderId: string): BotCreateParams {
  return { ...draft.create, providerId: draft.providerId ?? defaultProviderId };
}

/** `skills.save` params for one of a bot's skills, once the bot exists. */
export function skillSaveParams(botId: string, skill: SkillDraft): SkillSaveParams {
  return { botId, name: skill.id, description: skill.description, body: skill.body };
}

/** `groups.create` params, once the members exist (`botIds` by bot key). */
export function groupCreateParams(group: GroupDraft, botIds: Readonly<Record<string, string>>): GroupCreateParams {
  const ids = group.memberKeys.map((k) => {
    const id = botIds[k];
    if (!id) throw new Error(`no bot was made for ${k}`);
    return id;
  });
  const leadId = botIds[group.leadKey];
  return { name: group.name, botIds: ids, ...(group.leadApplied && leadId ? { leadId } : {}), ...(group.folder ? { folder: group.folder } : {}) };
}

/** The heading the knowledge goes under in a new bot's memory, in the bot's language. */
export const KNOWLEDGE_HEADING: Record<Lang, string> = { en: 'What I start with', ar: 'ما أبدأ به' };

/** The bot's memory with the knowledge added at its end, under its heading (unchanged when there is none). */
export function memoryWithKnowledge(memory: string, knowledge: readonly string[], lang: Lang): string {
  const lines = knowledge.map((k) => k.trim()).filter(Boolean);
  if (lines.length === 0) return memory;
  const block = `## ${KNOWLEDGE_HEADING[lang]}\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
  const head = memory.replace(/\s+$/, '');
  return head ? `${head}\n\n${block}` : block;
}

/** `routines.create` params for a scheduled routine of a bot, once the bot exists; undefined for an "on request" one. */
export function routineCreateParams(botId: string, r: RoutineDraft): RoutineCreateParams | undefined {
  const schedule = cronOf(r.when);
  if (!schedule || !r.what.trim()) return undefined;
  return { botId, name: r.name.trim() || r.what.trim().slice(0, 60), prompt: r.what.trim(), schedule, enabled: true, deliverTo: 'notify' };
}

/** A skill entry's words for a card: title and description in `lang`. */
export function skillLine(catalogue: Catalogue, id: string, lang: Lang): { title: string; description: string } {
  const e = skillById(catalogue, id);
  return { title: titleOf(e, lang), description: descriptionOf(e, lang) };
}
