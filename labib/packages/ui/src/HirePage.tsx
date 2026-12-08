/**
 * New agent, driven by the catalogue's `hire` model. It opens on two ways in: Start from scratch (a short interview with
 * the agent builder, with "Fill it in myself" beside it, or straight to the form when no engine can run the builder)
 * and Browse the library (ready agents by category, each card with its job and four parts: skills, knowledge, routines,
 * apps). Then three steps (Job, Who, How it works) with a live preview beside them, every part still open to change,
 * and a Hire button that works from any step once the agent has a name. Once hired, an agent that needs apps shows them,
 * each with Connect through the window's own Apps flow.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '@appubot/chat-core';
import { DEFAULT_FACE, LabibAvatar, lenient, shapeStyle, withExpression, type AvatarStyle } from '@labib/avatar';
import {
  CATEGORIES, STEPS, TEMPERAMENTS, addSkill, canHire, categoryCounts, faceToStyle, goBack, goNext, goTo, greetingAs, initialHire,
  APPROVALS, APPROVAL_MODE, nextStep, openChoices, openInterview, openLibrary, pickBuilt, pickScratch, pickStarter, prevStep, removeSkill, searchCards, setApproval,
  setFace, setLang, setName, setProvider, setQuery, setRole, setTemperament, setWork, skillChips, starterCards, styleToFace, updateDraft,
  type Approval, type Category, type Draft, type HireState, type Hired, type SkillChip, type StarterCard, type Step, type Temperament,
} from '@labib/catalogue';
import { bundledCatalogue } from './catalogueData';
import { CloseButton, useCloseOnEscape } from './CloseButton';
import { FacePicker } from './FacePicker';
import { failureText, hireAgent } from './hireActions';
import { closeHire, defaultEngine, showHirePage, usableProviders, type HireBridge } from './hireStore';
import { useLang } from './lang';
import { FullAccessNote } from './notices/FullAccessNote';
import { PermissionCards } from './permissions';
import { modeKindName } from './appWords';
import type { PermissionChoice } from '@appubot/protocol';
import { BuilderInterview } from './library/BuilderInterview';
import type { AnyCall } from './library/builder';
import { ConnectNeeds } from './library/ConnectNeeds';
import { AppsEditor, KnowledgeEditor, PartsSummary, RoutinesEditor } from './library/Parts';
import { styleOfFace } from './teams';
import './ui.css';
import './library/library.css';

/**
 * Start from scratch's face: a new agent still to be built, so a plain building block waiting to be told what to do (the
 * blue hexagon, attentive, one of the curated looks in @labib/avatar `CURATED`), not the dark gray circle a hired agent starts with.
 */
export const SCRATCH_FACE: AvatarStyle = Object.freeze(withExpression(shapeStyle('hexagon', 7), 'attentive'));

const STEP_LABEL: Record<Step, string> = { job: 'labib.agent.step.job', who: 'labib.agent.step.who', work: 'labib.agent.step.work' };

/** Why the form shows a line at its top: the builder drafted it, or no engine could run the builder. */
type FormNote = 'drafted' | 'noEngine' | null;

export function HirePage({ bridge, initial, fromGallery = false }: {
  bridge: HireBridge;
  /** a state to open on (tests, the preview) */
  initial?: HireState;
  /** opened from Hire a team: Back on the two ways in returns there */
  fromGallery?: boolean;
}) {
  const lang = useLang();
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const available = useMemo(() => usableProviders(bridge).map((p) => p.id), [bridge]);
  const engine = defaultEngine(bridge);
  const [page, setPage] = useState<HireState>(() => initial ?? initialHire(lang));
  const [shelf, setShelf] = useState<Category | null>(null);
  const [note, setNote] = useState<FormNote>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hired, setHired] = useState<{ name: string; apps: string[] } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useCloseOnEscape(closeHire, { within: root, when: !busy });
  // the interface changed language while this was open: the cards and chips follow it
  useEffect(() => { setPage((p) => (p.lang === lang ? p : setLang(p, lang))); }, [lang]);

  const cards = useMemo(() => starterCards(catalogue, lang), [catalogue, lang]);
  const chips = useMemo(() => skillChips(catalogue, lang), [catalogue, lang]);
  const update = (f: (s: HireState) => HireState) => setPage((s) => f(s));
  const named = canHire(page);

  const hire = async () => {
    if (!named || busy) return;
    setBusy(true);
    setError(null);
    try {
      const made: Hired = await hireAgent(bridge, catalogue, page);
      bridge.onHired?.(made, 'agent');
      // an agent that needs apps or sites says so before the page closes; the others close at once
      if (page.draft.apps.length > 0) { setHired({ name: page.draft.name.trim(), apps: [...page.draft.apps] }); setBusy(false); }
      else closeHire();
    } catch (e) {
      setError(failureText(e));
      setBusy(false);
    }
  };

  const scratch = () => {
    if (engine) { update(openInterview); return; }
    // no engine to run the builder on: the form at once, saying why
    setNote('noEngine');
    update(pickScratch);
  };

  const draft = page.draft;
  const face = lenient(faceToStyle(draft.face)) ?? DEFAULT_FACE;
  const name = draft.name.trim();
  const greeting = greetingAs(draft, name);
  const prev = prevStep(page.step);
  const next = nextStep(page.step);
  const inSteps = page.opening === null && !hired;
  // the two ways in and the builder's interview are short: they sit in the middle of the page, not at its top
  const centred = !hired && (page.opening === 'choose' || (page.opening === 'interview' && Boolean(engine)));

  return (
    <div ref={root} className="lb-overlay" role="dialog" aria-modal="true" aria-label={t('labib.agent.title')}>
      <div className="lb-bar">
        {/* the one close (CloseButton.tsx) */}
        <CloseButton place="away" onClose={closeHire} disabled={busy} />
        <h1>{t('labib.agent.title')}</h1>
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

      <div className="lb-body" data-centred={centred ? 'true' : undefined}>
        <div className="lb-wrap">
          {hired ? (
            <ConnectNeeds name={hired.name} apps={hired.apps} bridge={bridge} onDone={closeHire} />
          ) : page.opening === 'choose' ? (
            <Ways onScratch={scratch} onLibrary={() => update(openLibrary)} />
          ) : page.opening === 'interview' && engine ? (
            <BuilderInterview
              call={bridge.call as unknown as AnyCall} providerId={engine} providerName={usableProviders(bridge).find((p) => p.id === engine)?.name ?? engine}
              lang={lang} chips={chips}
              onDraft={(d) => { setNote('drafted'); update((p) => pickBuilt(p, d)); }}
              onManual={() => { setNote(null); update(pickScratch); }}
            />
          ) : page.step === 'job' ? (
            <Library page={page} cards={cards} shelf={shelf} setShelf={setShelf} update={update} available={available} />
          ) : (
            <div className="lb-page">
              <div className="lb-col">
                {note === 'drafted' ? <p className="lb-note" role="status">{t('labib.agent.parts.drafted')}</p> : null}
                {note === 'noEngine' ? <p className="lb-note" role="status">{t('labib.builder.noEngine')}</p> : null}
                {page.step === 'who' ? <WhoStep page={page} update={update} chips={chips} /> : <WorkStep page={page} update={update} bridge={bridge} />}
              </div>
              <aside className="lb-col lb-card lb-preview" aria-label={t('labib.agent.preview')}>
                <LabibAvatar style={face} size={96} animate framed />
                <span className="lb-name">{name || t('labib.agent.unnamed')}</span>
                <span className="lb-role">{draft.role.trim()}</span>
                {greeting ? (
                  <>
                    <span className="lb-meta">{t('labib.agent.saysFirst')}</span>
                    <blockquote>{greeting}</blockquote>
                  </>
                ) : null}
              </aside>
            </div>
          )}
        </div>
      </div>

      {hired ? null : (
        <div className="lb-foot">
          {error ? <p className="lb-error" role="alert">{error}</p> : inSteps && !named && page.step !== 'job' ? <span className="lb-meta">{t('labib.agent.needName')}</span> : null}
          <span className="lb-spacer" />
          {page.opening === 'choose' ? (
            // opened from Hire a team: Back returns there; opened from New agent, the ✕ is the only way out
            fromGallery ? <button type="button" className="lb-btn" data-variant="ghost" onClick={() => showHirePage('gallery')}>{t('common.back')}</button> : null
          ) : (
            <button type="button" className="lb-btn" data-variant="ghost" disabled={busy} onClick={() => update((p) => (p.opening !== null || p.step === 'job' ? openChoices(p) : prev ? goBack(p) : openChoices(p)))}>{t('common.back')}</button>
          )}
          {inSteps && next && page.step !== 'job' ? <button type="button" className="lb-btn" onClick={() => update(goNext)}>{t('labib.agent.next')}</button> : null}
          {inSteps && page.step !== 'job' ? (
            <button type="button" className="lb-btn" data-variant="primary" disabled={!named || busy} onClick={() => void hire()}>
              {busy ? t('labib.hire.hiring') : t('labib.agent.hire')}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

type Update = (f: (s: HireState) => HireState) => void;

/** The two ways in. */
function Ways({ onScratch, onLibrary }: { onScratch: () => void; onLibrary: () => void }) {
  return (
    <div className="lb-opening">
      <h2 className="lb-opening-title">{t('labib.library.choose.heading')}</h2>
      <div className="lb-ways">
        <button type="button" className="lb-card lb-way" data-way="scratch" autoFocus onClick={onScratch}>
          <LabibAvatar style={SCRATCH_FACE} size={44} framed />
          <h2>{t('labib.library.choose.scratch')}</h2>
          <p>{t('labib.library.choose.scratchHint')}</p>
        </button>
        <button type="button" className="lb-card lb-way" data-way="library" onClick={onLibrary}>
          <span className="lb-way-icon" aria-hidden>▦</span>
          <h2>{t('labib.library.choose.library')}</h2>
          <p>{t('labib.library.choose.libraryHint')}</p>
        </button>
      </div>
    </div>
  );
}

/** The library: shelves, a search over both languages, and the cards with their four parts. */
function Library({ page, cards, shelf, setShelf, update, available }: {
  page: HireState; cards: StarterCard[]; shelf: Category | null; setShelf: (c: Category | null) => void; update: Update; available: string[];
}) {
  const shown = useMemo(() => searchCards(cards, page.query, shelf ?? undefined).map((i) => cards[i]!), [cards, page.query, shelf]);
  const counts = useMemo(() => categoryCounts(cards), [cards]);
  return (
    <>
      <h2 className="lb-section" style={{ margin: 0, fontSize: 16 }}>{t('labib.library.heading')}</h2>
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
      <div className="lb-shelves" role="radiogroup" aria-label={t('labib.library.shelves')}>
        <button type="button" role="radio" className="lb-chip lb-shelf" aria-checked={shelf === null} onClick={() => setShelf(null)}>
          <span>{t('labib.library.all')}</span><span className="lb-count">{cards.length}</span>
        </button>
        {CATEGORIES.map((c) => (
          <button key={c} type="button" role="radio" className="lb-chip lb-shelf" data-shelf={c} aria-checked={shelf === c} onClick={() => setShelf(c)}>
            <span>{t(`labib.library.cat.${c}`)}</span><span className="lb-count">{counts[c]}</span>
          </button>
        ))}
      </div>
      <div className="lb-cards">
        {shown.map((c) => (
          <article key={c.id} className="lb-card lb-libcard" data-starter={c.id} data-category={c.category} lang={c.lang} dir={c.lang === 'ar' ? 'rtl' : 'ltr'}>
            <div className="lb-libcard-head">
              <LabibAvatar style={styleOfFace(c.face)} size={40} framed />
              <div>
                <h2>{c.name}</h2>
                <p>{c.role}</p>
              </div>
            </div>
            <PartsSummary card={c} />
            <div className="lb-card-foot">
              <span className="lb-meta">{t(`labib.library.cat.${c.category}`)}</span>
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
        <textarea id="lb-work" className="lb-field lb-area" dir="auto" rows={5} value={d.work ?? ''} onChange={(e) => update((p) => setWork(p, e.target.value))} />
        <p className="lb-hint">{t('labib.agent.who.workHint')}</p>
      </div>
      <div>
        <span className="lb-label" id="lb-manner">{t('labib.agent.who.manner')}</span>
        <div className="lb-chips" role="radiogroup" aria-labelledby="lb-manner">
          {TEMPERAMENTS.map((m: Temperament) => (
            <button key={m} type="button" role="radio" className="lb-chip" aria-checked={d.temperament === m} onClick={() => update((p) => setTemperament(p, m))}>
              <span>{t(`labib.agent.manner.${m}`)}</span>
            </button>
          ))}
          <button type="button" role="radio" className="lb-chip" aria-checked={d.temperament === undefined} onClick={() => update((p) => setTemperament(p, undefined))}>
            <span>{t('labib.agent.who.blank')}</span>
          </button>
        </div>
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
        <FacePicker value={lenient(faceToStyle(d.face)) ?? DEFAULT_FACE} onChange={(style) => update((p) => setFace(p, styleToFace(style)))} />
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
        <label className="lb-label" htmlFor="lb-engine">{t('labib.agent.work.engine')}</label>
        <select id="lb-engine" className="lb-field lb-select" value={page.providerId ?? ''} onChange={(e) => update((p) => setProvider(p, e.target.value || undefined))}>
          <option value="">{t('labib.agent.work.engineDefault')}</option>
          {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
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
        <p className="lb-meta" style={{ margin: 0 }}>{t('labib.agent.work.folderNote')}</p>
      </div>
    </>
  );
}
