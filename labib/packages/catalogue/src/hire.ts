/**
 * The new-agent page without React (Labib (Rust) `labib-app/src/model/hire.rs`): its three steps (Job, Who, Work), the
 * starters as cards in the interface's language, what picking one fills in, search, and "hire from any step once
 * named". Pure and immutable: every function returns a new state.
 */
import type { Catalogue } from './catalogue';
import { descriptionOf, langFor, titleOf } from './catalogue';
import { DEFAULT_FACE } from './face';
import { makeBotDraft, skillDraft, type BotDraft, type MappingOptions } from './mapping';
import { composeSoul, mostlyArabic } from './soul';
import type { AskKind, EngineHint, FaceLine, FirstQuestion, Lang, Temperament } from './types';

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
  work: string;
  firstWords: string;
  question: FirstQuestion | undefined;
  face: FaceLine;
  temperament: Temperament;
  engine: EngineHint;
  asks: AskKind[];
  skills: SkillChip[];
  tags: string[];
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
    let hay = `${entry.id} ${entry.tags.join(' ')}`;
    for (const f of Object.values(faces)) hay += ` ${f.name} ${f.role} ${f.work}`;
    for (const s of skills) hay += ` ${s.title} ${s.description}`;
    return {
      id: entry.id, lang: l, name: face.name, role: face.role, work: face.work, firstWords: face.firstWords, question: face.question,
      face: agent.face ?? DEFAULT_FACE, temperament, engine: agent.engine, asks: [...agent.asks], skills, tags: [...entry.tags],
      hay: hay.toLowerCase(),
    };
  });
}

/** The cards a search lets through, by their place in `cards`: every word of `query` is in a card's words (either language), in any order. */
export function searchCards(cards: readonly StarterCard[], query: string): number[] {
  const words = query.split(/\s+/).filter(Boolean).map((w) => w.toLowerCase());
  const out: number[] = [];
  cards.forEach((c, i) => { if (words.every((w) => c.hay.includes(w))) out.push(i); });
  return out;
}

/** What the page holds besides the words typed in its fields. */
export interface Draft {
  /** the starter it came from */
  starterId: string | undefined;
  name: string;
  role: string;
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
}

/** Start from scratch: no name, the default face, the calm temperament. */
export const scratchDraft = (face: FaceLine = DEFAULT_FACE): Draft => ({
  starterId: undefined, name: '', role: '', face, temperament: 'calm', work: undefined, skills: [], greeting: undefined, question: undefined, fromName: '',
});

/** Everything a starter says. */
export const draftFromStarter = (c: StarterCard): Draft => ({
  starterId: c.id, name: c.name, role: c.role, face: c.face, temperament: c.temperament,
  work: c.work.trim() ? c.work : undefined, skills: [...c.skills], greeting: c.firstWords.trim() ? c.firstWords : undefined,
  question: c.question, fromName: c.name,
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

/** The approval choices AppuBot has: Approve for me (`auto`) and Full access (`bypassPermissions`). */
export type Approval = 'auto' | 'full';

/** The whole page. */
export interface HireState {
  step: Step;
  /** the interface's language */
  lang: Lang;
  query: string;
  draft: Draft;
  /** "Work" step: the agent (provider id); undefined: AppuBot's default applies */
  providerId: string | undefined;
  approval: Approval;
  /**
   * "Work" step: the folder it works in. AppuBot fixes a bot's folder at creation (`~/AppuBot/<slug>`) and `bots.create`
   * has no folder, so this is kept for the page but not sent (`MAPPING_NOTES`).
   */
  folder: string | undefined;
}

export const initialHire = (lang: Lang): HireState => ({
  step: 'job', lang, query: '', draft: scratchDraft(), providerId: undefined, approval: 'auto', folder: undefined,
});

export const goTo = (s: HireState, step: Step): HireState => ({ ...s, step });
export const goNext = (s: HireState): HireState => ({ ...s, step: nextStep(s.step) ?? s.step });
export const goBack = (s: HireState): HireState => ({ ...s, step: prevStep(s.step) ?? s.step });
export const setQuery = (s: HireState, query: string): HireState => ({ ...s, query });
export const setLang = (s: HireState, lang: Lang): HireState => ({ ...s, lang });
export const setName = (s: HireState, name: string): HireState => ({ ...s, draft: { ...s.draft, name } });
export const setRole = (s: HireState, role: string): HireState => ({ ...s, draft: { ...s.draft, role } });
export const setFace = (s: HireState, face: FaceLine): HireState => ({ ...s, draft: { ...s.draft, face } });
export const setTemperament = (s: HireState, temperament: Temperament | undefined): HireState => ({ ...s, draft: { ...s.draft, temperament } });
export const setProvider = (s: HireState, providerId: string | undefined): HireState => ({ ...s, providerId });
export const setApproval = (s: HireState, approval: Approval): HireState => ({ ...s, approval });
export const setFolder = (s: HireState, folder: string | undefined): HireState => ({ ...s, folder });

/** Picks a starter (its words fill the draft, its engine and asks the Work step) and moves on to "Who". */
export function pickStarter(s: HireState, card: StarterCard, available?: readonly string[]): HireState {
  return {
    ...s, step: 'who', draft: draftFromStarter(card),
    providerId: (card.engine === 'claude-code' || card.engine === 'codex') && available?.includes(card.engine) ? card.engine : undefined,
    approval: card.asks.length > 0 ? 'auto' : 'full',
  };
}

/** Starts from scratch and moves on to "Who". */
export const pickScratch = (s: HireState): HireState => ({
  ...s, step: 'who', draft: scratchDraft(), providerId: undefined, approval: 'auto',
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
  const made = makeBotDraft(`${d.starterId ?? 'new'}:1`, arabic ? 'ar' : 'en', name, role, instructions, { engine: 'any', skills: [], asks: [], face: d.face }, skills, opts);
  const bot: BotDraft = { ...made, providerId: s.providerId, create: { ...made.create, modeId: s.approval === 'auto' ? 'auto' : 'bypassPermissions' } };
  return { bot, greeting: greetingAs(d, name), question: d.question };
}

/** What hiring from the page makes: the bot, and what it says first (no gateway call carries these two). */
export interface HireDraft {
  bot: BotDraft;
  greeting: string | undefined;
  question: FirstQuestion | undefined;
}
