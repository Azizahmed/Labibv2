/**
 * New agent from a starter: three steps driven by the catalogue's `hire` model (Job, Who, How it works), a live preview of
 * the agent beside them, and a Hire button that works from any step once the agent has a name.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '@appubot/chat-core';
import { DEFAULT_FACE, LabibAvatar, lenient } from '@labib/avatar';
import {
  STEPS, TEMPERAMENTS, addSkill, canHire, faceToStyle, goBack, goNext, goTo, greetingAs, initialHire, nextStep, pickFirst, pickScratch,
  pickStarter, prevStep, removeSkill, searchCards, setApproval, setFace, setLang, setName, setProvider, setQuery, setRole, setTemperament,
  skillChips, starterCards, styleToFace, type Approval, type HireState, type Step, type StarterCard, type Temperament,
} from '@labib/catalogue';
import { bundledCatalogue } from './catalogueData';
import { CloseButton, useCloseOnEscape } from './CloseButton';
import { FacePicker } from './FacePicker';
import { failureText, hireAgent } from './hireActions';
import { closeHire, showHirePage, usableProviders, type HireBridge } from './hireStore';
import { useLang } from './lang';
import { styleOfFace } from './teams';
import './ui.css';

const STEP_LABEL: Record<Step, string> = { job: 'labib.agent.step.job', who: 'labib.agent.step.who', work: 'labib.agent.step.work' };

export function HirePage({ bridge }: { bridge: HireBridge }) {
  const lang = useLang();
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const available = useMemo(() => usableProviders(bridge).map((p) => p.id), [bridge]);
  const [page, setPage] = useState<HireState>(() => initialHire(lang));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      const hired = await hireAgent(bridge, catalogue, page);
      bridge.onHired?.(hired, 'agent');
      closeHire();
    } catch (e) {
      setError(failureText(e));
      setBusy(false);
    }
  };

  const draft = page.draft;
  const face = lenient(faceToStyle(draft.face)) ?? DEFAULT_FACE;
  const name = draft.name.trim();
  const greeting = greetingAs(draft, name);
  const prev = prevStep(page.step);
  const next = nextStep(page.step);

  return (
    <div ref={root} className="lb-overlay" role="dialog" aria-modal="true" aria-label={t('labib.agent.title')}>
      <div className="lb-bar">
        {/* the one close (CloseButton.tsx); Back on the first step returns to the gallery */}
        <CloseButton place="away" onClose={closeHire} disabled={busy} />
        <h1>{t('labib.agent.title')}</h1>
        <nav className="lb-steps" aria-label={t('labib.agent.steps')}>
          {STEPS.map((s, i) => (
            <button key={s} type="button" className="lb-step" aria-current={page.step === s ? 'step' : undefined} onClick={() => update((p) => goTo(p, s))}>
              {i + 1}. {t(STEP_LABEL[s])}
            </button>
          ))}
        </nav>
        <span className="lb-spacer" />
      </div>

      <div className="lb-body">
        <div className="lb-wrap">
          <div className="lb-page">
            <div className="lb-col">
              {page.step === 'job' ? (
                <JobStep page={page} cards={cards} update={update} available={available} />
              ) : page.step === 'who' ? (
                <WhoStep page={page} update={update} chips={chips} />
              ) : (
                <WorkStep page={page} update={update} bridge={bridge} />
              )}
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
        </div>
      </div>

      <div className="lb-foot">
        {error ? <p className="lb-error" role="alert">{error}</p> : !named ? <span className="lb-meta">{t('labib.agent.needName')}</span> : null}
        <span className="lb-spacer" />
        <button type="button" className="lb-btn" data-variant="ghost" disabled={busy} onClick={() => (prev ? update(goBack) : showHirePage('gallery'))}>{t('common.back')}</button>
        {next ? <button type="button" className="lb-btn" onClick={() => update(goNext)}>{t('labib.agent.next')}</button> : null}
        <button type="button" className="lb-btn" data-variant="primary" disabled={!named || busy} onClick={() => void hire()}>
          {busy ? t('labib.hire.hiring') : t('labib.agent.hire')}
        </button>
      </div>
    </div>
  );
}

type Update = (f: (s: HireState) => HireState) => void;

function JobStep({ page, cards, update, available }: { page: HireState; cards: StarterCard[]; update: Update; available: string[] }) {
  const shown = useMemo(() => searchCards(cards, page.query).map((i) => cards[i]!), [cards, page.query]);
  return (
    <>
      <h2 className="lb-section" style={{ margin: 0, fontSize: 16 }}>{t('labib.agent.job.heading')}</h2>
      <input
        className="lb-field lb-search" type="search" value={page.query} autoFocus
        placeholder={t('labib.agent.job.search')} aria-label={t('labib.agent.job.search')}
        onChange={(e) => update((p) => setQuery(p, e.target.value))}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          update((p) => pickFirst(p, cards, available) ?? p);
        }}
      />
      <div className="lb-cards">
        <button type="button" className="lb-card" onClick={() => update(pickScratch)}>
          <LabibAvatar style={DEFAULT_FACE} size={36} framed />
          <h2>{t('labib.agent.job.scratch')}</h2>
          <p>{t('labib.agent.job.scratchHint')}</p>
        </button>
        {shown.map((c) => (
          <button key={c.id} type="button" className="lb-card" data-starter={c.id} lang={c.lang} dir={c.lang === 'ar' ? 'rtl' : 'ltr'} aria-pressed={page.draft.starterId === c.id} onClick={() => update((p) => pickStarter(p, c, available))}>
            <LabibAvatar style={styleOfFace(c.face)} size={36} framed />
            <h2>{c.name}</h2>
            <p>{c.role}</p>
          </button>
        ))}
      </div>
      {shown.length === 0 ? <p className="lb-empty">{t('labib.hire.noMatch', { query: page.query.trim() })}</p> : null}
    </>
  );
}

function WhoStep({ page, update, chips }: { page: HireState; update: Update; chips: ReturnType<typeof skillChips> }) {
  const d = page.draft;
  const free = chips.filter((c) => !d.skills.some((s) => s.id === c.id));
  return (
    <>
      <div>
        <label className="lb-label" htmlFor="lb-name">{t('labib.agent.who.name')}</label>
        <input id="lb-name" className="lb-field" value={d.name} maxLength={60} autoFocus onChange={(e) => update((p) => setName(p, e.target.value))} />
      </div>
      <div>
        <label className="lb-label" htmlFor="lb-role">{t('labib.agent.who.role')}</label>
        <input id="lb-role" className="lb-field" value={d.role} maxLength={120} placeholder={t('labib.agent.who.rolePlaceholder')} onChange={(e) => update((p) => setRole(p, e.target.value))} />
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
  const approvals: { id: Approval; label: string }[] = [{ id: 'auto', label: t('labib.agent.work.auto') }, { id: 'full', label: t('labib.agent.work.full') }];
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
        <div className="lb-chips" role="radiogroup" aria-labelledby="lb-approvals">
          {approvals.map((a) => (
            <button key={a.id} type="button" role="radio" className="lb-chip" aria-checked={page.approval === a.id} onClick={() => update((p) => setApproval(p, a.id))}>
              <span>{a.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div>
        <span className="lb-label">{t('labib.agent.work.folder')}</span>
        <p className="lb-meta" style={{ margin: 0 }}>{t('labib.agent.work.folderNote')}</p>
      </div>
    </>
  );
}
