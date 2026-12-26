import { Methods } from '@appubot/protocol';
import { describe, expect, it } from 'vitest';
import {
  addSkill, APPROVAL_MODE, APPROVALS, approvalOf, canHire, draftFromStarter, goBack, goNext, goTo, greetingAs, hireDraft, initialHire,
  nextStep, openChoices, openInterview, openLibrary, pickBuilt, pickFirst, pickScratch,
  pickStarter, prevStep, removeSkill, scratchDraft, searchCards, setApproval, setFolder, setModel, setName, setProvider, setQuery, setRole,
  setTemperament, skillChips, starterCards, stepIndex, STEPS,
} from './hire';
import { checkFace, DEFAULT_FACE } from './face';
import { botCreateParams } from './mapping';
import { loadCatalogueFromDir } from './node';
import { mostlyArabic } from './soul';
import { foldForSearch } from './text';
import { LANGS } from './types';

const catalogue = loadCatalogueFromDir();

describe('the steps', () => {
  it('go Job, Who, Work, in order', () => {
    expect(STEPS).toEqual(['job', 'who', 'work']);
    expect(nextStep('job')).toBe('who');
    expect(nextStep('work')).toBeUndefined();
    expect(prevStep('who')).toBe('job');
    expect(prevStep('job')).toBeUndefined();
    expect(STEPS.map(stepIndex)).toEqual([0, 1, 2]);
    let s = initialHire('en');
    expect(s.step).toBe('job');
    s = goNext(goNext(goNext(s)));
    expect(s.step).toBe('work');
    expect(goBack(goBack(goBack(s))).step).toBe('job');
    expect(goTo(s, 'who').step).toBe('who');
  });
});

describe('the starter cards', () => {
  for (const lang of LANGS) {
    it(`are whole in ${lang}`, () => {
      const cards = starterCards(catalogue, lang);
      expect(cards).toHaveLength(24);
      const names = new Set<string>();
      for (const c of cards) {
        expect(c.lang).toBe(lang);
        expect(names.has(c.name), `${c.name} twice`).toBe(false);
        names.add(c.name);
        expect([c.role, c.work, c.firstWords].every((x) => x.trim() !== ''), c.id).toBe(true);
        expect(() => checkFace(c.face), c.id).not.toThrow();
        expect(c.question, c.id).toBeDefined();
        expect(c.question!.choices.length).toBeGreaterThanOrEqual(2);
        expect(c.skills.length, c.id).toBeGreaterThan(0);
        for (const s of c.skills) expect(s.title !== '' && s.description !== '', `${c.id}: ${s.id}`).toBe(true);
        expect(mostlyArabic(`${c.name} ${c.role}`), `${c.id} reads in its language`).toBe(lang === 'ar');
      }
      expect(new Set(cards.map((c) => JSON.stringify(c.face))).size, 'the starters look different').toBeGreaterThanOrEqual(10);
    });
  }

  it('offers the catalogue’s 56 skills as chips', () => {
    expect(skillChips(catalogue, 'ar')).toHaveLength(56);
    expect(skillChips(catalogue, 'en').find((c) => c.id === 'day-ahead')!.title).toBe('The day ahead');
  });
});

describe('search', () => {
  const cards = starterCards(catalogue, 'en');
  const by = (q: string) => searchCards(cards, q).map((i) => cards[i]!.id);

  it('finds by job, skill and either language, every word in any order', () => {
    expect(by('')).toHaveLength(cards.length);
    expect(by('translat')).toContain('translator');
    expect(by('رفيق')).toContain('day-planner');
    // Arabic diacritics and the tatweel are ignored on the query and on the words searched
    expect(by('رَفِيق')).toContain('day-planner');
    expect(by('رفـــيق')).toContain('day-planner');
    expect(by('budget')).toContain('home-budget');
    expect(by('REVIEW code')).toContain('code-reviewer');
    expect(by('zzzz nothing')).toEqual([]);
  });
});

describe('picking a starter', () => {
  const cards = starterCards(catalogue, 'en');
  const rafiq = cards.find((c) => c.id === 'day-planner')!;

  it('fills the draft with everything the starter says and moves on to Who', () => {
    const s = pickStarter(initialHire('en'), rafiq);
    expect(s.step).toBe('who');
    expect(s.draft).toEqual(draftFromStarter(rafiq));
    expect(s.draft.name).toBe('Rafiq');
    expect(s.draft.face).toEqual(rafiq.face);
    expect(s.draft.temperament).toBe('warm');
    expect(s.draft.skills).toHaveLength(3);
    expect(s.draft.greeting).toBe(rafiq.firstWords);
    expect(s.draft.question).toBeDefined();
    expect(s.draft.starterId).toBe('day-planner');
    expect(s.approval).toBe('auto');
  });

  it('says its new name in its first words when renamed', () => {
    const d = draftFromStarter(rafiq);
    const hello = greetingAs(d, 'Omar')!;
    expect(hello).toContain('Omar');
    expect(hello).not.toContain('Rafiq');
    expect(greetingAs(d, ' ')).toBe(rafiq.firstWords);
    expect(greetingAs(d, 'Rafiq')).toBe(rafiq.firstWords);
    expect(greetingAs(scratchDraft(), 'Omar')).toBeUndefined();
  });

  it('adds and removes skills, each once', () => {
    let d = draftFromStarter(rafiq);
    const first = d.skills[0]!;
    d = removeSkill(d, first.id);
    expect(d.skills).toHaveLength(2);
    d = addSkill(addSkill(d, first), first);
    expect(d.skills).toHaveLength(3);
    expect(skillChips(catalogue, 'en').some((c) => c.id === first.id)).toBe(true);
  });

  it('chooses the provider of a starter’s engine only when it is installed', () => {
    const reviewer = cards.find((c) => c.id === 'code-reviewer')!;
    expect(pickStarter(initialHire('en'), reviewer).providerId).toBeUndefined();
    expect(pickStarter(initialHire('en'), reviewer, ['claude-code']).providerId).toBe('claude-code');
    expect(pickStarter(initialHire('en'), rafiq, ['claude-code']).providerId).toBeUndefined();
  });

  it('starts from scratch with the default face and the calm temperament', () => {
    const s = pickScratch(initialHire('ar'));
    expect(s.step).toBe('who');
    expect(s.draft).toEqual(scratchDraft());
    expect(s.draft.face).toEqual(DEFAULT_FACE);
    expect(s.draft.temperament).toBe('calm');
    expect(s.draft.skills).toEqual([]);
    expect(s.draft.greeting).toBeUndefined();
  });

  it('takes the first match on Enter in the search, a blank page when nothing is typed, nothing when nothing matches', () => {
    expect(pickFirst(initialHire('en'), cards)!.draft.starterId).toBeUndefined();
    expect(pickFirst(setQuery(initialHire('en'), 'translat'), cards)!.draft.starterId).toBe('translator');
    expect(pickFirst(setQuery(initialHire('en'), 'zzzz'), cards)).toBeUndefined();
  });
});

describe("Settings' permission for new bots", () => {
  const cards = starterCards(catalogue, 'en');
  const rafiq = cards.find((c) => c.id === 'day-planner')!;

  it('reads each of the four modes as its card, and anything else as Auto', () => {
    expect(APPROVALS.map((a) => approvalOf(APPROVAL_MODE[a]))).toEqual(['ask', 'edits', 'auto', 'full']);
    expect(approvalOf(undefined)).toBe('auto');
    expect(approvalOf('plan')).toBe('auto');
  });

  it('starts every way in on it, not on Auto: scratch, a starter, the builder and Enter in the search', () => {
    for (const a of APPROVALS) {
      const start = initialHire('en', a);
      expect(start.approval).toBe(a);
      expect(pickScratch(start).approval).toBe(a);
      expect(pickStarter(start, rafiq).approval).toBe(a);
      expect(pickBuilt(start, scratchDraft()).approval).toBe(a);
      expect(pickFirst(setQuery(start, 'translat'), cards)!.approval).toBe(a);
      // and the agent is made on it
      const hired = hireDraft(setName(pickScratch(start), 'Sam'), catalogue);
      expect(hired.bot.create.modeId).toBe(APPROVAL_MODE[a]);
    }
  });

  it('keeps the person’s own pick, and goes back to the default with the next way in', () => {
    const picked = setApproval(pickScratch(initialHire('en', 'edits')), 'full');
    expect(picked.approval).toBe('full');
    expect(pickStarter(picked, rafiq).approval).toBe('edits');
    expect(openChoices(picked).approval).toBe('edits');
  });

  it('starts every way in on what the person picked on the opening page’s card', () => {
    const opened = setFolder(setProvider(setApproval(initialHire('en', 'edits'), 'ask'), 'codex'), '/work');
    const how = { approval: 'ask', providerId: 'codex', folder: '/work' };
    for (const s of [pickScratch(opened), pickStarter(opened, rafiq, ['claude-code', 'codex']), pickStarter(openLibrary(opened), rafiq), pickBuilt(openInterview(opened), scratchDraft())]) expect(s).toMatchObject(how);
    // changed on one agent's own steps, it is that agent's: the next one starts on the card's again
    expect(pickStarter(setFolder(setApproval(pickScratch(opened), 'full'), '/other'), rafiq)).toMatchObject(how);
  });
});

describe('hiring from any step once named', () => {
  it('needs a name, whatever the step', () => {
    let s = initialHire('en');
    for (const step of STEPS) expect(canHire(goTo(s, step)), step).toBe(false);
    expect(() => hireDraft(s, catalogue)).toThrow(/needs a name/);
    s = setName(s, '   ');
    expect(canHire(s)).toBe(false);
    s = setName(s, 'Sam');
    for (const step of STEPS) expect(canHire(goTo(s, step)), step).toBe(true);
  });

  it('hires a starter as a bot the gateway accepts, in the starter’s language', () => {
    for (const lang of LANGS) {
      const cards = starterCards(catalogue, lang);
      for (const card of cards) {
        let s = pickStarter(initialHire(lang), card);
        s = goTo(s, 'job');
        const hired = hireDraft(s, catalogue);
        const params = botCreateParams(hired.bot, 'claude-code');
        Methods['bots.create'].params.parse(params);
        expect(params.name).toBe(card.name);
        expect(params.job).toBe(card.role);
        expect(params.role, `${card.id} ${lang}`).toBe(card.roleLine);
        expect(card.roleLine).not.toBe('');
        expect(params.modeId).toBe('auto');
        expect(params.instructions).toContain(card.work);
        expect(hired.bot.skills.map((x) => x.id)).toEqual(card.skills.map((x) => x.id));
        expect(hired.greeting).toBe(card.firstWords);
        expect(hired.question).toEqual(card.question);
      }
    }
  });

  it('drops the starter’s role line once the person rewrites the role, so the agent writes its own', () => {
    const card = starterCards(catalogue, 'en').find((c) => c.id === 'translator')!;
    const same = setRole(pickStarter(initialHire('en'), card), card.role);
    expect(botCreateParams(hireDraft(same, catalogue).bot, 'claude-code').role).toBe('Arabic-English translator');
    const changed = setRole(same, 'Translates legal contracts');
    expect(botCreateParams(hireDraft(changed, catalogue).bot, 'claude-code').role).toBeUndefined();
  });

  it('hires from scratch from the Job step, using the Work step’s choices', () => {
    let s = setRole(setName(pickScratch(initialHire('en')), 'Sam'), 'Helper');
    s = setApproval(setProvider(setFolder(goTo(s, 'job'), '/work'), 'codex'), 'full');
    const hired = hireDraft(s, catalogue);
    const params = botCreateParams(hired.bot, 'claude-code');
    Methods['bots.create'].params.parse(params);
    expect(params).toMatchObject({ name: 'Sam', job: 'Helper', providerId: 'codex', modeId: 'bypassPermissions' });
    expect(params.instructions).toContain('You are Sam, helper.');
    expect(hired.greeting).toBeUndefined();
    expect(params.folder).toBe('/work');
    // nothing picked in the model picker: Settings' model, effort and fast mode apply
    for (const k of ['modelId', 'effort', 'fast']) expect(k in params, k).toBe(false);
    const tuned = botCreateParams(hireDraft(setModel(s, { providerId: 'codex', modelId: 'gpt-x', effort: 'high', fast: false }), catalogue).bot, 'claude-code');
    expect(Methods['bots.create'].params.parse(tuned)).toMatchObject({ providerId: 'codex', modelId: 'gpt-x', effort: 'high', fast: false });
    // another engine leaves the model behind
    expect('modelId' in botCreateParams(hireDraft(setProvider(setModel(s, { providerId: 'codex', modelId: 'gpt-x', effort: 'high', fast: false }), 'claude-code'), catalogue).bot, 'codex')).toBe(false);
    // none, or an emptied one: a folder of its own, which the computer makes
    expect('folder' in botCreateParams(hireDraft(setFolder(s, '  '), catalogue).bot, 'claude-code')).toBe(false);
  });

  it('writes the soul in Arabic for an Arabic name, and in the page’s language when the name has no letters', () => {
    const ar = hireDraft(setName(pickScratch(initialHire('en')), 'سلمى'), catalogue);
    expect(ar.bot.create.instructions).toContain('## من أنت');
    expect(ar.bot.lang).toBe('ar');
    const num = hireDraft(setName(pickScratch(initialHire('ar')), '42'), catalogue);
    expect(num.bot.create.instructions).toContain('## من أنت');
    const en = hireDraft(setName(pickScratch(initialHire('ar')), 'Sam'), catalogue);
    expect(en.bot.create.instructions).toContain('## Who you are');
  });

  it('leaves the instructions blank on a blank page', () => {
    const s = setTemperament(setName(pickScratch(initialHire('en')), 'Sam'), undefined);
    expect(hireDraft(s, catalogue).bot.create.instructions).toBe('');
  });
});

describe('foldForSearch', () => {
  it('drops the harakat, tanween, shadda, sukun, dagger alef and tatweel, and keeps the letters and hamzas', () => {
    expect(foldForSearch('نُضيء')).toBe('نضيء');
    expect(foldForSearch('مُحَمَّدٌ')).toBe('محمد');
    expect(foldForSearch('كِتَابًا')).toBe('كتابا');
    expect(foldForSearch('مَسْؤُولٍ')).toBe('مسؤول');
    expect(foldForSearch('هٰذا')).toBe('هذا');
    expect(foldForSearch('جـــميل')).toBe('جميل');
    expect(foldForSearch('أ')).toBe('أ');
    expect(foldForSearch('ا\u0654')).toBe('أ'); // alef + hamza above composes to أ, not a bare alef
    expect(foldForSearch('NDI Team')).toBe('ndi team');
  });
});
