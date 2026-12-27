/**
 * New agent, driven by the catalogue's `hire` model. It opens on "Describe the agent you need" (library/NewAgentOpening.tsx): describe
 * the job, which the agent builder turns into a draft after a question or two in the same page (or which goes straight on
 * the form when no engine can run the builder), or start from a role, a whole team, or an agent's file. Every ready agent
 * is in the library behind it, by category. Then two steps (Who, How it works), every part still open to change, and a Hire
 * button that works from either once the agent has a name. The agent's card stands beside every page and follows it. Once
 * hired, an agent that needs apps shows them, each with Connect through the window's own Apps flow.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '@appubot/chat-core';
import { DEFAULT_FACE, LabibAvatar, lenient, suitName, surpriseRandom, type AvatarStyle } from '@labib/avatar';
import {
  CATEGORIES, STEPS, TEMPERAMENTS, addSkill, canHire, categoryCounts, faceToStyle, goBack, goNext, goTo, greetingAs, initialHire,
  APPROVALS, APPROVAL_MODE, approvalOf, nextStep, openChoices, openInterview, openLibrary, pickBuilt, pickScratch, pickStarter, prevStep, removeSkill, searchCards, setApproval,
  setFace, setLang, setName, setQuery, setRole, setTemperament, setWork, skillChips, starterCards, styleToFace, updateDraft,
  type Approval, type Category, type Draft, type HireState, type Hired, type Lang, type SkillChip, type StarterCard, type Step, type Temperament,
} from '@labib/catalogue';
import { bundledCatalogue } from './catalogueData';
import { CatalogueBriefDrawer, type CatalogueBriefTarget } from './CatalogueBriefDrawer';
import { CloseButton, useCloseOnEscape } from './CloseButton';
import { FacePicker } from './FacePicker';
import { useFaceForName } from './faceForName';
import { failureText, hireAgent } from './hireActions';
import { closeHire, defaultEngine, openTeamWizard, showHirePage, usableProviders, type HireBridge } from './hireStore';
import { useLang } from './lang';
import { FullAccessNote } from './notices/FullAccessNote';
import { PermissionCards } from './permissions';
import { modeKindName } from './appWords';
import type { PermissionChoice } from '@appubot/protocol';
import { BuilderInterview } from './library/BuilderInterview';
import type { AnyCall } from './library/builder';
import { ConnectNeeds } from './library/ConnectNeeds';
import { AgentFacts, ModelField, WorksIn } from './library/AgentFacts';
import { AgentPreview, DropFile, NewAgentOpening, OpeningHead } from './library/NewAgentOpening';
import { AppsEditor, KnowledgeEditor, PartsSummary, RoutinesEditor } from './library/Parts';
import { styleOfFace, teamCards } from './teams';
import { isFullPath } from './teamWizard';
import { Segmented } from './segmented';
import './ui.css';
import './library/library.css';

/** The page as it opens from `bridge`: every way in starts on Settings' permission for new bots. */
export const startingHire = (lang: Lang, bridge: HireBridge): HireState => initialHire(lang, approvalOf(bridge.defaultModeId));

const STEP_LABEL: Record<Step, string> = { job: 'labib.agent.step.job', who: 'labib.agent.step.who', work: 'labib.agent.step.work' };

/** Why the form shows a line at its top: the builder drafted it, or no engine could run the builder. */
type FormNote = 'drafted' | 'noEngine' | null;

export function HirePage({ bridge, initial, fromGallery = false, initialBrief }: {
  bridge: HireBridge;
  /** a state to open on (tests, the preview) */
  initial?: HireState;
  /** opened from Hire a team: Back on the first page returns there */
  fromGallery?: boolean;
  /** a catalogue brief already open over the library (tests) */
  initialBrief?: CatalogueBriefTarget;
}) {
  const lang = useLang();
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const available = useMemo(() => usableProviders(bridge).map((p) => p.id), [bridge]);
  const engine = defaultEngine(bridge);
  const [page, setPage] = useState<HireState>(() => initial ?? startingHire(lang, bridge));
  const [shelf, setShelf] = useState<Category | null>(null);
  const [note, setNote] = useState<FormNote>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hired, setHired] = useState<{ name: string; apps: string[] } | null>(null);
  // the job as typed, the role under the pointer, and whether the builder is at work: the card beside the page shows them
  const [wish, setWish] = useState('');
  const [peek, setPeek] = useState<StarterCard | null>(null);
  const [building, setBuilding] = useState(false);
  // a new agent's face, another one each time the page opens; the agent described or filled in by hand keeps it
  const [newFace] = useState<AvatarStyle>(() => surpriseRandom());
  const [briefTrail, setBriefTrail] = useState<CatalogueBriefTarget[]>(() => (initialBrief ? [initialBrief] : []));
  const briefTop = briefTrail[briefTrail.length - 1] ?? null;
  const root = useRef<HTMLDivElement>(null);
  useCloseOnEscape(closeHire, { within: root, when: !busy && briefTop === null });
  // the interface changed language while this was open: the cards and chips follow it
  useEffect(() => { setPage((p) => (p.lang === lang ? p : setLang(p, lang))); }, [lang]);

  const cards = useMemo(() => starterCards(catalogue, lang), [catalogue, lang]);
  const chips = useMemo(() => skillChips(catalogue, lang), [catalogue, lang]);
  const team = useMemo(() => teamCards(catalogue, lang)[0], [catalogue, lang]);
  const update = (f: (s: HireState) => HireState) => setPage((s) => f(s));
  const named = canHire(page);
  // a typed folder has to be a full path before the agent can be made there
  const placed = !page.folder || isFullPath(page.folder.trim());

  // a man's name wears a man's face, a woman's a woman's
  const worn = lenient(faceToStyle(page.draft.face)) ?? DEFAULT_FACE;
  const faceNow = useFaceForName(page.draft.name, worn, (style) => update((p) => setFace(p, styleToFace(style))));

  const hire = async () => {
    if (!named || !placed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const made: Hired = await hireAgent(bridge, catalogue, setFace(page, styleToFace(faceNow())));
      bridge.onHired?.(made, 'agent');
      // an agent that needs apps or sites says so before the page closes; the others close at once
      if (page.draft.apps.length > 0) { setHired({ name: page.draft.name.trim(), apps: [...page.draft.apps] }); setBusy(false); }
      else closeHire();
    } catch (e) {
      setError(failureText(e));
      setBusy(false);
    }
  };

  const wear = (p: HireState): HireState => setFace(p, styleToFace(suitName(newFace, p.draft.name)));
  /** the form, with whatever was typed as its instructions */
  const byHand = (why: FormNote) => {
    setNote(why);
    update((p) => wear(setWork(pickScratch(p), wish.trim())));
  };
  // what was typed goes to the builder; with no engine to run it on, the form at once, saying why
  const describe = () => (engine ? update(openInterview) : byHand('noEngine'));
  // an agent's file: the window's own preview of it, whole, before anything is added
  const takeFile = bridge.importFile ? (f: File) => { closeHire(); bridge.importFile!(f); } : undefined;

  const draft = page.draft;
  const name = draft.name.trim();
  const greeting = greetingAs(draft, name);
  const prev = prevStep(page.step);
  const next = nextStep(page.step);
  const inSteps = page.opening === null && !hired;
  const interview = page.opening === 'interview' && Boolean(engine);
  const opening = !hired && (page.opening === 'choose' || interview);

  // the card beside the page: a role under the pointer, else the agent as it stands
  const facts = <AgentFacts page={page} update={update} bridge={bridge} disabled={busy} />;
  const card = !opening ? <AgentPreview style={worn} name={name || t('labib.agent.unnamed')} line={draft.role.trim()} words={greeting ?? t('labib.new.ready')}>{facts}</AgentPreview>
    : peek ? <AgentPreview style={styleOfFace(peek.face)} name={peek.name} line={peek.role} words={peek.firstWords || t('labib.new.ready')}>{facts}</AgentPreview>
      : <AgentPreview style={newFace} name={t('labib.new.yours')} line={wish.trim() || t('labib.new.shape')} words={t('labib.new.ready')} thinking={interview && building}>{facts}</AgentPreview>;

  return (
    <div ref={root} className="lb-overlay" role="dialog" aria-modal="true" aria-label={t('labib.agent.title')}>
      <div className="lb-bar">
        {/* the one close (CloseButton.tsx) */}
        <CloseButton place="away" onClose={closeHire} disabled={busy} />
        <h1 className="lb-title">{t('labib.agent.title')}</h1>
        {inSteps ? (
          <nav className="lb-steps" aria-label={t('labib.agent.steps')}>
            {STEPS.map((s, i) => (
              <button key={s} type="button" className="lb-step" aria-current={page.step === s ? 'step' : undefined} onClick={() => update((p) => goTo(p, s))}>
                {i + 1}. {t(STEP_LABEL[s])}
              </button>
            ))}
          </nav>
        ) : null}
        <span className="lb-spacer" />
      </div>

      <div className="lb-body">
        <div className="lb-wrap">
          {hired ? (
            <ConnectNeeds name={hired.name} apps={hired.apps} bridge={bridge} onDone={closeHire} />
          ) : opening ? (
            <DropFile onFile={interview ? undefined : takeFile}>
              <div className="lb-page" data-opening>
                {interview && engine ? (
                  <div className="lb-new">
                    <OpeningHead line={t('labib.builder.runsOn', { name: usableProviders(bridge).find((p) => p.id === engine)?.name ?? engine })} />
                    <BuilderInterview
                      call={bridge.call as unknown as AnyCall} providerId={engine} lang={lang} chips={chips} first={wish.trim()}
                      onBusy={setBuilding}
                      onDraft={(d) => { setNote('drafted'); update((p) => wear(pickBuilt(p, d))); }}
                      onManual={() => byHand(null)}
                    />
                  </div>
                ) : (
                  <NewAgentOpening
                    wish={wish} setWish={setWish} onContinue={describe}
                    cards={cards} onPeek={setPeek} onRole={(c) => { setPeek(null); setNote(null); update((p) => pickStarter(p, c, available)); }}
                    onLibrary={() => { setPeek(null); update(openLibrary); }}
                    team={team} onTeams={() => showHirePage('gallery')}
                    onManual={() => byHand(null)} onFile={takeFile}
                  />
                )}
                {card}
              </div>
            </DropFile>
          ) : page.step === 'job' ? (
            <Library
              page={page}
              cards={cards}
              shelf={shelf}
              setShelf={setShelf}
              update={update}
              available={available}
              onInspect={(id) => setBriefTrail([{ kind: 'agent', id }])}
            />
          ) : (
            <div className="lb-page">
              <div className="lb-col">
                {note === 'drafted' ? <p className="lb-note" role="status">{t('labib.agent.parts.drafted')}</p> : null}
                {note === 'noEngine' ? <p className="lb-note" role="status">{t('labib.builder.noEngine')}</p> : null}
                {page.step === 'who' ? <WhoStep page={page} update={update} chips={chips} /> : <WorkStep page={page} update={update} bridge={bridge} />}
                <div className="lb-col-foot">
                  {error ? <p className="lb-error" role="alert">{error}</p> : !named ? <span className="lb-meta">{t('labib.agent.needName')}</span>
                    : !placed ? <span className="lb-meta">{t('labib.folder.notFull')}</span> : null}
                  <span className="lb-spacer" />
                  <button type="button" className="lb-btn" data-variant="ghost" disabled={busy} onClick={() => update((p) => (prev ? goBack(p) : openChoices(p)))}>{t('common.back')}</button>
                  {next ? <button type="button" className="lb-btn" onClick={() => update(goNext)}>{t('labib.agent.next')}</button> : null}
                  <button type="button" className="lb-btn" data-variant="primary" disabled={!named || !placed || busy} onClick={() => void hire()}>
                    {busy ? t('labib.hire.hiring') : t('labib.agent.hire')}
                  </button>
                </div>
              </div>
              {card}
            </div>
          )}
        </div>
      </div>

      {hired || (inSteps && page.step !== 'job') || (page.opening === 'choose' && !fromGallery) ? null : (
        <div className="lb-foot">
          <div className="lb-foot-in">
            {error ? <p className="lb-error" role="alert">{error}</p> : null}
            <span className="lb-spacer" />
            {page.opening === 'choose' ? (
              // opened from Hire a team: Back returns there; opened from New agent, the ✕ is the only way out (and there is no foot)
              <button type="button" className="lb-btn" data-variant="ghost" onClick={() => showHirePage('gallery')}>{t('common.back')}</button>
            ) : (
              <button type="button" className="lb-btn" data-variant="ghost" disabled={busy} onClick={() => update((p) => openChoices(p))}>{t('common.back')}</button>
            )}
          </div>
        </div>
      )}
      {briefTop ? (
        <CatalogueBriefDrawer
          target={briefTop}
          canGoBack={briefTrail.length > 1}
          onBack={() => setBriefTrail((s) => s.slice(0, -1))}
          onClose={() => setBriefTrail([])}
          onOpen={(nextTarget) => setBriefTrail((s) => [...s, nextTarget])}
          action={(entry) => {
            if (entry.kind === 'agent') {
              const found = cards.find((c) => c.id === entry.id);
              if (!found) return null;
              return (
                <button
                  type="button"
                  className="lb-btn"
                  data-variant="primary"
                  onClick={() => { setBriefTrail([]); update((p) => pickStarter(p, found, available)); }}
                >
                  {t('labib.library.pick')}
                </button>
              );
            }
            return (
              <button
                type="button"
                className="lb-btn"
                data-variant="primary"
                disabled={!engine}
                onClick={() => { setBriefTrail([]); openTeamWizard(entry.id); }}
              >
                {t('labib.hire.hireTeam')}
              </button>
            );
          }}
        />
      ) : null}
    </div>
  );
}

type Update = (f: (s: HireState) => HireState) => void;

/** The library: shelves, a search over both languages, and the cards with their four parts. */
function Library({ page, cards, shelf, setShelf, update, available, onInspect }: {
  page: HireState; cards: StarterCard[]; shelf: Category | null; setShelf: (c: Category | null) => void; update: Update; available: string[]; onInspect: (id: string) => void;
}) {
  const shown = useMemo(() => searchCards(cards, page.query, shelf ?? undefined).map((i) => cards[i]!), [cards, page.query, shelf]);
  const counts = useMemo(() => categoryCounts(cards), [cards]);
  return (
    <>
      <h2 className="lb-section lb-title" style={{ margin: 0, fontSize: 19 }}>{t('labib.library.heading')}</h2>
      <input
        className="lb-field lb-search" type="search" value={page.query} autoFocus
        placeholder={t('labib.library.search')} aria-label={t('labib.library.search')}
        onChange={(e) => update((p) => setQuery(p, e.target.value))}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !shown[0]) return;
          e.preventDefault();
          update((p) => pickStarter(p, shown[0]!, available));
        }}
      />
      {/* the shelves in the app's one bar (./segmented, wave 4), each with its count */}
      <Segmented className="lb-shelves" label={t('labib.library.shelves')} value={shelf ?? 'all'} onChange={(id) => setShelf(id === 'all' ? null : id)}
        items={[
          { id: 'all' as const, label: t('labib.library.all'), extra: <span className="lb-count">{cards.length}</span> },
          ...CATEGORIES.map((c) => ({ id: c, label: t(`labib.library.cat.${c}`), extra: <span className="lb-count">{counts[c]}</span> })),
        ]} />
      <div className="lb-cards">
        {shown.map((c) => (
          <article
            key={c.id}
            className="lb-card lb-libcard"
            data-starter={c.id}
            data-category={c.category}
            data-clickable=""
            lang={c.lang}
            dir={c.lang === 'ar' ? 'rtl' : 'ltr'}
            onClick={(e) => {
              if ((e.target as Element | null)?.closest('button')) return;
              onInspect(c.id);
            }}
          >
            <div className="lb-libcard-head">
              <LabibAvatar style={styleOfFace(c.face)} size={40} />
              <div>
                <h2>{c.name}</h2>
                <p>{c.role}</p>
              </div>
            </div>
            <PartsSummary card={c} />
            <div className="lb-card-foot">
              <span className="lb-meta">{t(`labib.library.cat.${c.category}`)}</span>
              <button type="button" className="lb-btn" data-variant="outline" onClick={() => onInspect(c.id)}>
                {t('labib.hire.details')}
              </button>
              <button type="button" className="lb-btn" data-variant="primary" aria-pressed={page.draft.starterId === c.id} onClick={() => update((p) => pickStarter(p, c, available))}>
                {t('labib.library.pick')}
              </button>
            </div>
          </article>
        ))}
      </div>
      {shown.length === 0 ? <p className="lb-empty">{page.query.trim() ? t('labib.hire.noMatch', { query: page.query.trim() }) : t('labib.library.emptyShelf')}</p> : null}
    </>
  );
}

function WhoStep({ page, update, chips }: { page: HireState; update: Update; chips: SkillChip[] }) {
  const d = page.draft;
  const free = chips.filter((c) => !d.skills.some((s) => s.id === c.id));
  return (
    <>
      <div>
        <label className="lb-label" htmlFor="lb-name">{t('labib.agent.who.name')}</label>
        <input id="lb-name" className="lb-field" dir="auto" value={d.name} maxLength={60} autoFocus onChange={(e) => update((p) => setName(p, e.target.value))} />
      </div>
      <div>
        <label className="lb-label" htmlFor="lb-role">{t('labib.agent.who.role')}</label>
        <input id="lb-role" className="lb-field" dir="auto" value={d.role} maxLength={120} placeholder={t('labib.agent.who.rolePlaceholder')} onChange={(e) => update((p) => setRole(p, e.target.value))} />
      </div>
      <div>
        <label className="lb-label" htmlFor="lb-work">{t('labib.agent.who.work')}</label>
        <textarea id="lb-work" className="lb-field lb-area" data-tall dir="auto" placeholder=" " rows={5} value={d.work ?? ''} onChange={(e) => update((p) => setWork(p, e.target.value))} />
        <p className="lb-hint">{t('labib.agent.who.workHint')}</p>
      </div>
      <div>
        <span className="lb-label">{t('labib.agent.who.manner')}</span>
        <Segmented label={t('labib.agent.who.manner')} value={d.temperament ?? 'blank'} onChange={(m) => update((p) => setTemperament(p, m === 'blank' ? undefined : m))}
          items={[
            ...TEMPERAMENTS.map((m: Temperament) => ({ id: m, label: t(`labib.agent.manner.${m}`) })),
            { id: 'blank' as const, label: t('labib.agent.who.blank') },
          ]} />
      </div>
      <div>
        <span className="lb-label">{t('labib.agent.who.skills')}</span>
        {d.skills.length === 0 ? <p className="lb-meta" style={{ margin: 0 }}>{t('labib.agent.who.noSkills')}</p> : (
          <div className="lb-chips">
            {d.skills.map((s) => (
              <button key={s.id} type="button" className="lb-chip" aria-pressed title={s.description} aria-label={t('labib.agent.who.removeSkill', { name: s.title })} onClick={() => update((p) => ({ ...p, draft: removeSkill(p.draft, s.id) }))}>
                <span>{s.title}</span>
                <span aria-hidden>×</span>
              </button>
            ))}
          </div>
        )}
        {free.length > 0 ? (
          <select className="lb-field lb-select" style={{ marginBlockStart: 8 }} aria-label={t('labib.agent.who.addSkill')} value="" onChange={(e) => {
            const chip = chips.find((c) => c.id === e.target.value);
            if (chip) update((p) => ({ ...p, draft: addSkill(p.draft, chip) }));
          }}>
            <option value="">{t('labib.agent.who.addSkill')}</option>
            {free.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        ) : null}
      </div>
      <div>
        <span className="lb-label">{t('labib.face.preview')}</span>
        <FacePicker value={lenient(faceToStyle(d.face)) ?? DEFAULT_FACE} name={d.name} onChange={(style) => update((p) => setFace(p, styleToFace(style)))} />
      </div>
    </>
  );
}

function WorkStep({ page, update, bridge }: { page: HireState; update: Update; bridge: HireBridge }) {
  const providers = usableProviders(bridge);
  // the engine the agent will run on: the one picked, else Settings' default (what Hire uses)
  const engine = page.providerId ?? defaultEngine(bridge);
  // the four permission choices as cards, in the interface's language (the agent's settings show the same)
  const approvals = APPROVALS.map((id) => {
    const choice = APPROVAL_MODE[id] as PermissionChoice;
    return { id, name: modeKindName(choice), description: t(`labib.app.mode.desc.${choice}`) };
  });
  const edit = (f: (d: Draft) => Draft) => update((p) => updateDraft(p, f));
  return (
    <>
      <div>
        <span className="lb-label">{t('labib.app.bot.model')}</span>
        <ModelField field page={page} update={update} bridge={bridge} />
      </div>
      <div>
        <span className="lb-label" id="lb-approvals">{t('labib.agent.work.approvals')}</span>
        <PermissionCards labelledBy="lb-approvals" cards={approvals} value={page.approval} onPick={(id) => update((p) => setApproval(p, id as Approval))} />
        {/* Full access on an engine whose commands the countdown can't hold: what can happen, blocking nothing */}
        <FullAccessNote providerId={engine} engine={providers.find((p) => p.id === engine)?.name} full={page.approval === 'full'} />
      </div>
      {/* keyed by the draft's source, so a new pick starts the boxes from its own words */}
      <KnowledgeEditor key={`k-${page.draft.starterId ?? page.draft.name}`} draft={page.draft} edit={edit} />
      <RoutinesEditor draft={page.draft} edit={edit} />
      <AppsEditor draft={page.draft} edit={edit} />
      <div>
        <span className="lb-label">{t('labib.agent.work.folder')}</span>
        <WorksIn page={page} update={update} bridge={bridge} />
      </div>
    </>
  );
}
