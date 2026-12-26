/**
 * The catalogue's types: what a parsed `@@@ labib-catalogue-entry 1` file holds. They mirror Labib (Rust)'s
 * `labib-store/src/catalogue/format.rs`, so the same files read the same way in both.
 */

/** A language an entry is written in. */
export type Lang = 'en' | 'ar';
export const LANGS: readonly Lang[] = ['en', 'ar'];
export const isLang = (s: string): s is Lang => s === 'en' || s === 'ar';

/** What an entry makes. */
export type EntryKind = 'skill' | 'team' | 'starter';

/** The engine an agent is suggested for. Only a suggestion: `any` is whatever the person uses by default. */
export type EngineHint = 'claude-code' | 'codex' | 'openai-compatible' | 'any';
export const ENGINE_HINTS: readonly EngineHint[] = ['claude-code', 'codex', 'openai-compatible', 'any'];

/** A kind of action an agent will ask the person for before it does it. */
export type AskKind = 'write' | 'edit' | 'delete' | 'command' | 'network';
export const ASK_KINDS: readonly AskKind[] = ['write', 'edit', 'delete', 'command', 'network'];

/** Who answers a message to a room that names nobody. */
export type AnswerMode = 'everyone' | 'lead' | 'auto';
export const ANSWER_MODES: readonly AnswerMode[] = ['everyone', 'lead', 'auto'];

/** A first manner for an agent's soul. */
export type Temperament = 'calm' | 'warm' | 'brisk' | 'careful';
export const TEMPERAMENTS: readonly Temperament[] = ['calm', 'warm', 'brisk', 'careful'];

/** LABIB: the owner's twenty characters (2026-12-26; @labib/avatar `PORTRAITS`): what a ready agent wears. */
export const FACE_PORTRAITS = [
  'man-1', 'man-2', 'woman-1', 'woman-2', 'man-3', 'woman-3', 'man-4', 'man-5', 'woman-4', 'woman-5',
  'man-6', 'woman-6', 'man-7', 'woman-7', 'man-8', 'man-9', 'woman-8', 'woman-9', 'man-10', 'man-11',
] as const;
/** The avatar kit's names (Labib (Rust) `labib-avatar`), still read in an older entry, then the twenty. */
export const FACE_CHARACTERS = ['nexo', 'vita', 'cloe', 'malu', 'yoshi', 'fred', ...FACE_PORTRAITS] as const;
/** The shapes an agent may wear. The owl is no longer one (the owner, wave 2 item 9): a line naming it reads as the circle. */
export const FACE_SHAPES = [
  'circle', 'pebble', 'squircle', 'capsule', 'triangle', 'hexagon', 'cloud', 'droplet', 'square', 'diamond', 'pentagon',
] as const;
export const FACE_EXPRESSIONS = [
  'own', 'neutral', 'attentive', 'surprised', 'excited', 'happy', 'laughing', 'angry', 'sad', 'scared', 'suspicious',
  'confused', 'curious', 'proud', 'shy', 'unimpressed', 'sleepy',
] as const;
export type FacePortrait = (typeof FACE_PORTRAITS)[number];
export type FaceCharacter = (typeof FACE_CHARACTERS)[number];
export type FaceShape = (typeof FACE_SHAPES)[number];
export type FaceExpression = (typeof FACE_EXPRESSIONS)[number];
/** The body colours, by swatch number 0 to 12 (@labib/avatar `COLOURS`: the kit's twelve, then Labib's sage). */
export const FACE_SWATCHES = 13;
/** The backgrounds a portrait may stand on, by swatch number (@labib/avatar `BACKDROPS`): sage and the owner's eleven. */
export const FACE_BACKDROP_MIN = 12;
export const FACE_BACKDROP_MAX = 23;
export const EYE_SIZE_MIN = 0.7;
export const EYE_SIZE_MAX = 1.6;

/**
 * An agent's face as a catalogue line writes it (`face: character=woman-3 colour=14`): a plain object the avatar package
 * consumes later. Exactly one of `character` and `shape`; `colour` only with a shape or one of the portraits.
 */
export interface FaceLine {
  character?: FaceCharacter;
  shape?: FaceShape;
  /** a portrait's background, 12 to 23 (unset: its own); on a shape, a swatch 0 to 12 */
  colour?: number;
  /** `own` is the character's (or the shape's) own face */
  expression: FaceExpression;
  /** the eye size, 0.7 to 1.6 */
  eyes: number;
}

/** What an index file holds. */
export interface Index {
  id: string;
  version: number;
  title: string;
  description: string;
  /** relative paths, in order */
  entries: string[];
}

/** What a skill is in the library: name, description, instructions and supporting files. */
export interface SkillContent {
  name: string;
  description: string;
  instructions: string;
  /** supporting files by relative path */
  files: Record<string, string>;
}

/** One language of a skill entry. */
export interface SkillFace {
  title: string;
  content: SkillContent;
}

/** A day of the week, by its first three letters (`sun` is 0, as cron counts). */
export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/**
 * When a suggested routine runs, as a catalogue line writes it (`when: daily 07:00`): every day, on workdays (Sunday to
 * Thursday, Saudi Arabia's week), on one day a week, on one day a month (1 to 28, so every month has it), every few hours,
 * or only when the person asks (`request`: shown as a suggestion, never scheduled). `time` is `HH:MM`, 24-hour, the
 * computer's own clock.
 */
export type RoutineWhen =
  | { kind: 'daily'; time: string }
  | { kind: 'workdays'; time: string }
  | { kind: 'weekly'; day: Weekday; time: string }
  | { kind: 'monthly'; day: number; time: string }
  | { kind: 'every'; hours: number }
  | { kind: 'request' };
export type RoutineKind = RoutineWhen['kind'];
export const ROUTINE_KINDS: readonly RoutineKind[] = ['daily', 'workdays', 'weekly', 'monthly', 'every', 'request'];

/** One agent of a team (or a starter), the same in every language. */
export interface AgentPlan {
  engine: EngineHint;
  /** ids of skill entries of the same catalogue */
  skills: string[];
  asks: AskKind[];
  /** the face it is given; undefined: Labib's default face */
  face?: FaceLine;
  /**
   * the apps and sites it needs (`apps: site:x.com, gmail`): an app's slug as Labib's Apps connect it (Composio's, or one
   * on its own server), or `site:<domain>` for a site it reads through the person's own signed-in browser. Empty: none.
   */
  apps: string[];
  /** when each of its suggested routines runs, by number (`@@@ routine N`); their words are in each language's face */
  routines: RoutineWhen[];
}

/** A suggested routine's words in one language: its name, and what the agent is asked each time it runs. */
export interface RoutineWords {
  name: string;
  what: string;
}

/** One agent of a team in one language. */
export interface AgentFace {
  name: string;
  role: string;
  /** its role line: what it does in at most five words, under its name in the agents list (`role line:`); '' when none */
  roleLine: string;
  /** how this member works, in its language (`@@@ <lang> agent N soul`; older files say `instructions`) */
  soul: string;
  /** the lines its memory starts with (`@@@ <lang> agent N knowledge`); empty: none */
  knowledge: string[];
  /** its suggested routines' words, one for each of the plan's `routines`, in order */
  routines: RoutineWords[];
}

/** One language of a team entry. */
export interface TeamFace {
  title: string;
  description: string;
  /** the room's name; a team of one agent has no room */
  room: string | undefined;
  agents: AgentFace[];
}

/** How a team's room is set up. */
export interface RoomPlan {
  answers: AnswerMode;
  hops: number;
  /** the lead, by its place in the team (0 is the first agent) */
  lead: number;
}

export interface Team {
  /** undefined for a team of one agent */
  room: RoomPlan | undefined;
  agents: AgentPlan[];
  faces: Partial<Record<Lang, TeamFace>>;
}

/** A first question a starter asks its person. */
export interface FirstQuestion {
  text: string;
  note: string;
  choices: string[];
}

/** One language of a starter. */
export interface StarterFace {
  name: string;
  /** one line: what they do */
  role: string;
  /** what they do in at most five words, under their name in the agents list (`role line:`); '' when none */
  roleLine: string;
  /** what the job asks of them: carried into "How you work" of the soul */
  work: string;
  /** what they say first, waiting in their first conversation */
  firstWords: string;
  question: FirstQuestion | undefined;
  /** the lines its memory starts with (`@@@ <lang> knowledge`), such as the official sources it checks; empty: none */
  knowledge: string[];
  /** its suggested routines' words, one for each of the agent's `routines`, in order */
  routines: RoutineWords[];
}

/** A ready-made agent: the same in every language, then its words. */
export interface Starter {
  agent: AgentPlan;
  /** the manner its soul starts from */
  temperament: Temperament;
  faces: Partial<Record<Lang, StarterFace>>;
}

export type EntryBody =
  | { kind: 'skill'; faces: Partial<Record<Lang, SkillFace>> }
  | { kind: 'team'; team: Team }
  | { kind: 'starter'; starter: Starter };

/** An entry as read. */
export interface Entry {
  id: string;
  version: number;
  tags: string[];
  /** the languages it is written in, in the order given */
  languages: Lang[];
  /** SHA-256 of the file's text, hex: what a review is of */
  sha256: string;
  body: EntryBody;
}

export type SkillEntry = Entry & { body: { kind: 'skill'; faces: Partial<Record<Lang, SkillFace>> } };
export type TeamEntry = Entry & { body: { kind: 'team'; team: Team } };
export type StarterEntry = Entry & { body: { kind: 'starter'; starter: Starter } };

export const isSkill = (e: Entry): e is SkillEntry => e.body.kind === 'skill';
export const isTeam = (e: Entry): e is TeamEntry => e.body.kind === 'team';
export const isStarter = (e: Entry): e is StarterEntry => e.body.kind === 'starter';
