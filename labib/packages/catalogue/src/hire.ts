/**
 * The new-agent page without React (Labib (Rust) `labib-app/src/model/hire.rs`): its opening (Start from scratch, or
 * Browse the library), its three steps (Job, Who, Work), the starters as library cards in the interface's language with
 * their four parts (skills, knowledge, routines, apps) and category, what picking one fills in, search, and "hire from any
 * step once named". Pure and immutable: every function returns a new state.
 */
import type { Catalogue } from './catalogue';
import { descriptionOf, langFor, titleOf } from './catalogue';
import { DEFAULT_FACE } from './face';
import { makeBotDraft, routineDrafts, skillDraft, type BotDraft, type MappingOptions, type RoutineDraft } from './mapping';
import { parseApp, writeApp } from './plan';
import { composeSoul, mostlyArabic } from './soul';
import { foldForSearch } from './text';
import type { AskKind, EngineHint, FaceLine, FirstQuestion, Lang, RoutineWhen, Temperament } from './types';
import * as L from './limits';

/**
 * The library's shelves. A starter's own shelf is the first of its tags that names one; else the one its other tags
 * point to (`CATEGORY_HINTS`); else Work. So entries that predate the shelves still find one. It is also found on every
 * other shelf its tags name outright (a sponsorship hunter tagged `creators, business` is on both), so no shelf sits
 * empty because its agents are also something else; hints only ever pick the own shelf, so `money` doesn't put an
 * invoice chaser among the home agents.
 */
export const CATEGORIES = ['creators', 'business', 'work', 'study', 'home'] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_HINTS: Readonly<Record<string, Category>> = {
  creator: 'creators', content: 'creators', social: 'creators', influencer: 'creators',
  sales: 'business', marketing: 'business', customers: 'business', shop: 'business', store: 'business',
  tax: 'business', accounting: 'business', startup: 'business', funding: 'business', tenders: 'business', outreach: 'business',
  strategy: 'business', money: 'home',
  personal: 'home', family: 'home', household: 'home', travel: 'home',
  learning: 'study', school: 'study', university: 'study',
};

/** The shelf a starter with these tags is on. */
export function categoryOf(tags: readonly string[]): Category {
  const direct = tags.find((t): t is Category => (CATEGORIES as readonly string[]).includes(t));
  if (direct) return direct;
  for (const t of tags) { const hint = CATEGORY_HINTS[t]; if (hint) return hint; }
  return 'work';
}

/** Every shelf a starter with these tags is on: its own first, then the others its tags name. */
export function categoriesOf(tags: readonly string[]): Category[] {
  const out: Category[] = [categoryOf(tags)];
  for (const t of tags) if ((CATEGORIES as readonly string[]).includes(t) && !out.includes(t as Category)) out.push(t as Category);
  return out;
}

/** The page's steps, in order. */
export type Step = 'job' | 'who' | 'work';
export const STEPS: readonly Step[] = ['job', 'who', 'work'];
export const stepIndex = (s: Step): number => STEPS.indexOf(s);
export const nextStep = (s: Step): Step | undefined => STEPS[stepIndex(s) + 1];
export const prevStep = (s: Step): Step | undefined => STEPS[stepIndex(s) - 1];

/** A skill on the page: what is attached when the agent is hired, and how it reads. */
export interface SkillChip {
  /** the catalogue skill's id */
  id: string;
  title: string;
  description: string;
}

/** A starter as the page shows it, in one language. */
export interface StarterCard {
  id: string;
  /** the language its words are in */
  lang: Lang;
  name: string;
  role: string;
  /** what it does in at most five words, under its name in the agents list; '' when none */
  roleLine: string;
  work: string;
  firstWords: string;
  question: FirstQuestion | undefined;
  face: FaceLine;
  temperament: Temperament;
  engine: EngineHint;
  asks: AskKind[];
  skills: SkillChip[];
  /** the lines its memory starts with */
  knowledge: string[];
  /** its suggested routines, in its language */
  routines: RoutineDraft[];
  /** the apps and sites it needs (`gmail`, `site:x.com`) */
  apps: string[];
  tags: string[];
  /** its own shelf (named on the card) */
  category: Category;
  /** every shelf it is on, its own first */
  categories: Category[];
  /** every word it can be found by, in both languages, lower case */
  hay: string;
}

/** The catalogue's skills as chips in `lang` (else their first language). */
export function skillChips(c: Catalogue, lang: Lang): SkillChip[] {
  return c.skills.map((s) => ({ id: s.id, title: titleOf(s, lang), description: descriptionOf(s, lang) }));
}

/** Every starter of the catalogue in `lang` where it has it, in the index's order. */
export function starterCards(c: Catalogue, lang: Lang): StarterCard[] {
  const chips = new Map(skillChips(c, lang).map((s) => [s.id, s]));
  return c.starters.map((entry) => {
    const l = langFor(entry, lang);
    const { agent, temperament, faces } = entry.body.starter;
    const face = faces[l]!;
    const skills = agent.skills.map((id) => chips.get(id)).filter((s): s is SkillChip => !!s);
    let hay = `${entry.id} ${entry.tags.join(' ')} ${agent.apps.join(' ')}`;
    for (const f of Object.values(faces)) hay += ` ${f.name} ${f.role} ${f.work} ${f.routines.map((r) => r.name).join(' ')}`;
    for (const s of skills) hay += ` ${s.title} ${s.description}`;
    return {
      id: entry.id, lang: l, name: face.name, role: face.role, roleLine: face.roleLine, work: face.work, firstWords: face.firstWords, question: face.question,
      face: agent.face ?? DEFAULT_FACE, temperament, engine: agent.engine, asks: [...agent.asks], skills,
      knowledge: [...face.knowledge], routines: routineDrafts(agent.routines, face.routines), apps: [...agent.apps],
      tags: [...entry.tags], category: categoryOf(entry.tags), categories: categoriesOf(entry.tags), hay: foldForSearch(hay),
    };
  });
}

/**
 * The cards a search lets through, by their place in `cards`: every word of `query` is in a card's words (either
 * language), in any order, and the card is on `category` when one is given.
 */
export function searchCards(cards: readonly StarterCard[], query: string, category?: Category): number[] {
  const words = foldForSearch(query).split(/\s+/).filter(Boolean);
  const out: number[] = [];
  cards.forEach((c, i) => { if ((!category || c.categories.includes(category)) && words.every((w) => c.hay.includes(w))) out.push(i); });
  return out;
}

/** How many cards each shelf holds (every shelf named, empty ones with 0; a card on two shelves counts on both). */
export function categoryCounts(cards: readonly StarterCard[]): Record<Category, number> {
  const out = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  for (const c of cards) for (const k of c.categories) out[k]++;
  return out;
}

/** What the page holds besides the words typed in its fields. */
export interface Draft {
  /** the starter it came from */
  starterId: string | undefined;
  name: string;
  role: string;
  /** the starter's role line, kept until the person changes the role (then the agent writes its own) */
  roleLine: string;
  face: FaceLine;
  /** what the soul starts from; undefined is a blank page */
  temperament: Temperament | undefined;
  /** the job's own lines in "How you work" */
  work: string | undefined;
  skills: SkillChip[];
  greeting: string | undefined;
  question: FirstQuestion | undefined;
  /** the starter's own name, which its first words use */
  fromName: string;
  /** the lines its memory starts with */
  knowledge: string[];
  /** its routines, each still editable (an "on request" one is never scheduled) */
  routines: RoutineDraft[];
  /** the apps and sites it needs */
  apps: string[];
}

/** Start from scratch: no name, the default face, the calm temperament. */
export const scratchDraft = (face: FaceLine = DEFAULT_FACE): Draft => ({
  starterId: undefined, name: '', role: '', roleLine: '', face, temperament: 'calm', work: undefined, skills: [], greeting: undefined, question: undefined, fromName: '',
  knowledge: [], routines: [], apps: [],
});

/** Everything a starter says. */
export const draftFromStarter = (c: StarterCard): Draft => ({
  starterId: c.id, name: c.name, role: c.role, roleLine: c.roleLine, face: c.face, temperament: c.temperament,
  work: c.work.trim() ? c.work : undefined, skills: [...c.skills], greeting: c.firstWords.trim() ? c.firstWords : undefined,
  question: c.question, fromName: c.name,
  knowledge: [...c.knowledge], routines: c.routines.map((r) => ({ ...r })), apps: [...c.apps],
});

/** Its first words for the name it has now: a starter renamed says its new name. */
export function greetingAs(d: Draft, name: string): string | undefined {
  const words = d.greeting;
  if (words === undefined) return undefined;
  const n = name.trim();
  if (!n || !d.fromName || n === d.fromName) return words;
  return words.split(d.fromName).join(n);
}

export const addSkill = (d: Draft, chip: SkillChip): Draft => (d.skills.some((s) => s.id === chip.id) ? d : { ...d, skills: [...d.skills, chip] });
export const removeSkill = (d: Draft, id: string): Draft => ({ ...d, skills: d.skills.filter((s) => s.id !== id) });

/** The knowledge as typed in a box, one line each (blank lines dropped, held to the format's limits). */
export const knowledgeFromText = (text: string): string[] =>
  text.split('\n').map((l) => l.trim().replace(/^[-*]\s+/, '').slice(0, L.KNOWLEDGE_LINE_MAX)).filter(Boolean).slice(0, L.KNOWLEDGE_LINES_MAX);

/** A new routine the person adds: every day at 9, words still to be written. */
export const blankRoutine = (): RoutineDraft => ({ when: { kind: 'daily', time: '09:00' }, name: '', what: '' });

export const setRoutine = (d: Draft, i: number, patch: Partial<RoutineDraft>): Draft =>
  ({ ...d, routines: d.routines.map((r, k) => (k === i ? { ...r, ...patch } : r)) });
export const addRoutine = (d: Draft, r: RoutineDraft = blankRoutine()): Draft =>
  (d.routines.length >= L.ROUTINES_MAX ? d : { ...d, routines: [...d.routines, r] });
export const removeRoutine = (d: Draft, i: number): Draft => ({ ...d, routines: d.routines.filter((_, k) => k !== i) });

/** Adds an app or site as typed (`gmail`, `site:x.com`, or a bare domain such as `x.com`); unreadable input changes nothing. */
export function addApp(d: Draft, typed: string): Draft {
  const t = typed.trim().toLowerCase();
  const need = parseApp(t.includes('.') && !t.startsWith('site:') ? `site:${t}` : t);
  if (!need || d.apps.length >= L.APPS_MAX) return d;
  const v = writeApp(need);
  return d.apps.includes(v) ? d : { ...d, apps: [...d.apps, v] };
}
export const removeApp = (d: Draft, app: string): Draft => ({ ...d, apps: d.apps.filter((a) => a !== app) });

/** A routine's schedule changed to another kind, keeping its time where the new kind has one. */
export function whenOfKind(prev: RoutineWhen, kind: RoutineWhen['kind']): RoutineWhen {
  const time = 'time' in prev ? prev.time : '09:00';
  switch (kind) {
    case 'daily': case 'workdays': return { kind, time };
    case 'weekly': return { kind, day: prev.kind === 'weekly' ? prev.day : 'sun', time };
    case 'monthly': return { kind, day: prev.kind === 'monthly' ? prev.day : 1, time };
    case 'every': return { kind, hours: prev.kind === 'every' ? prev.hours : 2 };
    case 'request': return { kind };
  }
}

/**
 * The four permission choices a new agent can start on: Ask first (`ask`), Accept edits (`edits`), Auto (`auto`) and
 * Full access (`full`), made `bots.create`'s `default`, `acceptEdits`, `auto` and `bypassPermissions` (`APPROVAL_MODE`).
 */
export type Approval = 'ask' | 'edits' | 'auto' | 'full';
export const APPROVALS: readonly Approval[] = ['ask', 'edits', 'auto', 'full'];
export const APPROVAL_MODE: Readonly<Record<Approval, string>> = { ask: 'default', edits: 'acceptEdits', auto: 'auto', full: 'bypassPermissions' };

/**
 * The permission choice for a mode id: Settings' "Permissions for new bots" (`defaultModeId`) as the card it checks.
 * An id that is none of the four (absent, or an agent's own) starts on Auto.
 */
export function approvalOf(modeId: string | undefined): Approval {
  return APPROVALS.find((a) => APPROVAL_MODE[a] === modeId) ?? 'auto';
}

/**
 * What the page opens on before its steps: the two ways in (`choose`), or the builder's interview (`interview`); null:
 * the steps themselves (the library is the Job step).
 */
export type Opening = 'choose' | 'interview' | null;

/** The whole page. */
export interface HireState {
  opening: Opening;
  step: Step;
  /** the interface's language */
  lang: Lang;
  query: string;
  draft: Draft;
  /** "Work" step: the agent (provider id); undefined: AppuBot's default applies */
  providerId: string | undefined;
  /** its model, '' for the engine's own default, always kept with its engine; undefined: Settings' default applies */
  modelId: string | undefined;
  /** how hard it thinks, and fast mode; undefined: Settings' default applies */
  effort: string | undefined;
  fast: boolean | undefined;
  approval: Approval;
  /** the folder it works in, a full path, sent as `bots.create`'s `folder`; undefined: a folder of its own */
  folder: string | undefined;
  /**
   * What every way in starts on: Settings' permission for new bots (`approvalOf(defaultModeId)`), no engine and no folder,
   * until the person picks others on the opening page's card. A pick made later, on one agent's own steps, stays that agent's.
   */
  start: HowItWorks;
}

/** What the app's model picker sets: the engine, its model, the effort and fast mode. */
export type ModelChoice = Pick<HireState, 'providerId' | 'modelId' | 'effort' | 'fast'>;
/** How an agent works: its model, its permission and its folder, which the agent's card changes on every page. */
export type HowItWorks = ModelChoice & Pick<HireState, 'approval' | 'folder'>;

const DEFAULT_MODEL: ModelChoice = { providerId: undefined, modelId: undefined, effort: undefined, fast: undefined };

/** The page as it opens; `defaultApproval`: Settings' permission for new bots, which every way in starts on. */
export const initialHire = (lang: Lang, defaultApproval: Approval = 'auto'): HireState => ({
  opening: 'choose', step: 'job', lang, query: '', draft: scratchDraft(), ...DEFAULT_MODEL, approval: defaultApproval, folder: undefined,
  start: { ...DEFAULT_MODEL, approval: defaultApproval, folder: undefined },
});

/** Browse the library: the Job step's cards, by shelf and search. */
export const openLibrary = (s: HireState): HireState => ({ ...s, opening: null, step: 'job' });
/** Start from scratch with the builder's interview (the page checks first that an engine can run it). */
export const openInterview = (s: HireState): HireState => ({ ...s, opening: 'interview' });
/** Back to the two ways in, the card on what the next agent will start on. */
export const openChoices = (s: HireState): HireState => ({ ...s, ...s.start, opening: 'choose' });
export const updateDraft = (s: HireState, f: (d: Draft) => Draft): HireState => ({ ...s, draft: f(s.draft) });
export const setWork = (s: HireState, work: string): HireState => ({ ...s, draft: { ...s.draft, work: work.trim() ? work : undefined } });

export const goTo = (s: HireState, step: Step): HireState => ({ ...s, step });
export const goNext = (s: HireState): HireState => ({ ...s, step: nextStep(s.step) ?? s.step });
export const goBack = (s: HireState): HireState => ({ ...s, step: prevStep(s.step) ?? s.step });
export const setQuery = (s: HireState, query: string): HireState => ({ ...s, query });
export const setLang = (s: HireState, lang: Lang): HireState => ({ ...s, lang });
export const setName = (s: HireState, name: string): HireState => ({ ...s, draft: { ...s.draft, name } });
export const setRole = (s: HireState, role: string): HireState =>
  ({ ...s, draft: { ...s.draft, role, roleLine: role === s.draft.role ? s.draft.roleLine : '' } });
export const setFace = (s: HireState, face: FaceLine): HireState => ({ ...s, draft: { ...s.draft, face } });
export const setTemperament = (s: HireState, temperament: Temperament | undefined): HireState => ({ ...s, draft: { ...s.draft, temperament } });
/** Changes how it works; on the opening page, before there is an agent, whichever one is picked next starts on it. */
const setHow = (s: HireState, how: Partial<HowItWorks>): HireState => ({ ...s, ...how, ...(s.opening !== null ? { start: { ...s.start, ...how } } : {}) });
/** Another engine, on its own default model. */
export const setProvider = (s: HireState, providerId: string | undefined): HireState => setHow(s, { providerId, modelId: undefined });
export const setModel = (s: HireState, { providerId, modelId, effort, fast }: ModelChoice): HireState => setHow(s, { providerId, modelId, effort, fast });
export const setApproval = (s: HireState, approval: Approval): HireState => setHow(s, { approval });
/** An empty path is a folder of its own. */
export const setFolder = (s: HireState, folder: string | undefined): HireState => setHow(s, { folder: folder?.trim() ? folder : undefined });

/**
 * Picks a starter (its words fill the draft, its engine the Work step unless the person picked one already) and moves on to
 * "Who". It starts on Settings' permission for new bots or the opening card's, like every way in.
 */
export function pickStarter(s: HireState, card: StarterCard, available?: readonly string[]): HireState {
  return {
    ...s, ...s.start, opening: null, step: 'who', draft: draftFromStarter(card),
    providerId: s.start.providerId ?? ((card.engine === 'claude-code' || card.engine === 'codex') && available?.includes(card.engine) ? card.engine : undefined),
  };
}

/** Starts from scratch and moves on to "Who". */
export const pickScratch = (s: HireState): HireState => ({
  ...s, ...s.start, opening: null, step: 'who', draft: scratchDraft(),
});

/** The builder's draft fills the page (its words, skills, routines, apps), on "Who" for review: nothing is hired yet. */
export const pickBuilt = (s: HireState, draft: Draft): HireState => ({
  ...s, ...s.start, opening: null, step: 'who', draft,
});

/** Enter in the gallery's search: the first card it lets through, a blank page when nothing is typed, else nothing. */
export function pickFirst(s: HireState, cards: readonly StarterCard[], available?: readonly string[]): HireState | undefined {
  if (!s.query.trim()) return pickScratch(s);
  const first = searchCards(cards, s.query)[0];
  return first === undefined ? undefined : pickStarter(s, cards[first]!, available);
}

/** The agent can be hired from any step once it has a name. */
export const canHire = (s: HireState): boolean => s.draft.name.trim() !== '';

/**
 * The bot the page hires, from any step once it is named: the soul composed from the name, role, temperament and work in
 * the language of the name and role (the interface's language when they have no letters), the chosen skills and approvals.
 * Throws when it has no name.
 */
export function hireDraft(s: HireState, c: Catalogue, opts: MappingOptions = {}): HireDraft {
  if (!canHire(s)) throw new Error('an agent needs a name before it can be hired');
  const d = s.draft;
  const name = d.name.trim();
  const role = d.role.trim();
  const words = `${name} ${role}`;
  const arabic = /\p{L}/u.test(words) ? mostlyArabic(words) : s.lang === 'ar';
  const instructions = d.temperament
    ? composeSoul({ name, role, person: opts.person, temperament: d.temperament, work: d.work, arabic })
    : '';
  const skills = d.skills.map((chip) => skillDraft(c, chip.id, s.lang));
  const made = makeBotDraft(
    `${d.starterId ?? 'new'}:1`, arabic ? 'ar' : 'en', name, role, instructions,
    { engine: 'any', skills: [], asks: [], face: d.face, apps: d.apps, routines: [] }, skills, opts,
    { knowledge: d.knowledge, routines: d.routines.filter((r) => r.what.trim()), templateId: d.starterId, roleLine: d.roleLine },
  );
  const folder = s.folder?.trim();
  const bot: BotDraft = { ...made, providerId: s.providerId, create: {
    ...made.create, modeId: APPROVAL_MODE[s.approval],
    // a model goes with the engine it belongs to; what wasn't picked is left out, so Settings' defaults apply
    ...(s.providerId && s.modelId !== undefined ? { modelId: s.modelId } : {}),
    ...(s.effort !== undefined ? { effort: s.effort } : {}), ...(s.fast !== undefined ? { fast: s.fast } : {}),
    ...(folder ? { folder } : {}),
  } };
  return { bot, greeting: greetingAs(d, name), question: d.question };
}

/** What hiring from the page makes: the bot, and what it says first (no gateway call carries these two). */
export interface HireDraft {
  bot: BotDraft;
  greeting: string | undefined;
  question: FirstQuestion | undefined;
}
