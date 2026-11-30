/**
 * Hire a team, as a wizard instead of one click (the owner, 2026-11-30): (1) the team: what it does, who leads, the room's
 * rules; (2) its agents: each one's role and skills, with remove, swap (for one of the person's agents), add (one of
 * theirs) and who leads; (3) the folder the team works in; (4) a review, then Hire. Nothing is made before Hire, so
 * Closing (its one ✕, or Escape) at any step hires nothing; Back on the first step returns to the gallery. The steps' state is `teamWizard.ts`.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { t, tn } from '@appubot/chat-core';
import { LabibAvatar } from '@labib/avatar';
import { faceOf } from './BotAvatar';
import { bundledCatalogue } from './catalogueData';
import { failureText, hireWizard, teamWizard } from './hireActions';
import { CloseButton, useCloseOnEscape } from './CloseButton';
import { closeHire, defaultEngine, showHirePage, type HireBridge } from './hireStore';
import { useLang } from './lang';
import {
  TEAM_MEMBERS_MAX, WIZARD_STEPS, addExisting, blockedAt, canHireWizard, goNextStep, goPrevStep, goToStep, joinable, leadName,
  memberWords, nextOf, prevOf, putBack, removeMember, removedAgents, restoreMember, setFolder, setLead, swapMember,
  type ExistingAgent, type Member, type TeamWizard as Wizard, type WizardStep,
} from './teamWizard';
import { styleOfFace } from './teams';
import './ui.css';
import './teamWizard.css';

const STEP_LABEL: Record<WizardStep, string> = {
  team: 'labib.team.step.team', agents: 'labib.team.step.agents', folder: 'labib.team.step.folder', review: 'labib.team.step.review',
};
const BLOCKED_TEXT = { noMembers: 'labib.team.noMembers', noFolder: 'labib.team.noFolder', folderNotFull: 'labib.team.folderNotFull' } as const;

/** `initial`: a wizard already under way (tests draw each step with it) */
export function TeamWizard({ bridge, teamId, initial }: { bridge: HireBridge; teamId: string; initial?: Wizard }) {
  const lang = useLang();
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const [w, setW] = useState<Wizard>(() => initial ?? teamWizard(bridge, catalogue, teamId, lang));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const agents = bridge.bots ?? [];
  const update = (f: (s: Wizard) => Wizard) => { if (!busy) setW(f); };
  const canEngine = defaultEngine(bridge) !== undefined;
  const blocked = blockedAt(w, w.step);
  const prev = prevOf(w);
  const next = nextOf(w);
  const toGallery = () => { if (!busy) showHirePage('gallery'); };
  const root = useRef<HTMLDivElement>(null);
  useCloseOnEscape(closeHire, { within: root, when: !busy });

  const hire = async () => {
    if (busy || !canHireWizard(w)) return;
    setBusy(true);
    setError(null);
    try {
      const hired = await hireWizard(bridge, w);
      bridge.onHired?.(hired, 'team');
      closeHire();
    } catch (e) {
      setError(failureText(e));
      setBusy(false);
    }
  };

  const title = t('labib.team.title', { team: w.plan.title });
  return (
    <div ref={root} className="lb-overlay" role="dialog" aria-modal="true" aria-label={title} data-wizard="team">
      <div className="lb-bar">
        {/* the one close, on the side away from the window's own buttons (CloseButton.tsx) */}
        <CloseButton place="away" onClose={closeHire} disabled={busy} />
        <h1>{title}</h1>
        <nav className="lb-steps" aria-label={t('labib.team.steps')}>
          {WIZARD_STEPS.map((s, i) => (
            <button key={s} type="button" className="lb-step" aria-current={w.step === s ? 'step' : undefined} disabled={busy} onClick={() => update((x) => goToStep(x, s))}>
              {i + 1}. {t(STEP_LABEL[s])}
            </button>
          ))}
        </nav>
        <span className="lb-spacer" />
      </div>

      <div className="lb-body">
        <div className="lb-wrap lb-tw">
          {w.step === 'team' ? <TeamStep w={w} />
            : w.step === 'agents' ? <AgentsStep w={w} agents={agents} update={update} />
            : w.step === 'folder' ? <FolderStep w={w} bridge={bridge} update={update} />
            : <ReviewStep w={w} />}
        </div>
      </div>

      <div className="lb-foot">
        {error ? <p className="lb-error" role="alert">{error}</p>
          : !canEngine ? <p className="lb-error">{t('labib.hire.noEngine')}</p>
          : blocked ? <p className="lb-error" role="status">{t(BLOCKED_TEXT[blocked])}</p>
          : <span className="lb-meta">{t('labib.team.cancelHint')}</span>}
        <span className="lb-spacer" />
        <button type="button" className="lb-btn" onClick={() => (prev ? update(goPrevStep) : toGallery())} disabled={busy}>{t('common.back')}</button>
        {next ? (
          <button type="button" className="lb-btn" data-variant="primary" disabled={!!blocked || busy} onClick={() => update(goNextStep)}>{t('labib.team.next')}</button>
        ) : (
          <button type="button" className="lb-btn" data-variant="primary" disabled={busy || !canEngine || !canHireWizard(w)} onClick={() => void hire()}>
            {busy ? t('labib.hire.hiring') : t('labib.team.hire')}
          </button>
        )}
      </div>
    </div>
  );
}

type Update = (f: (s: Wizard) => Wizard) => void;

/**
 * Words from the catalogue, in the language they were written in (an English team in the Arabic interface reads left to
 * right); a member that is one of the person's own agents reads in whatever its name and job are written in.
 */
const Words = ({ w, children, className, own }: { w: Wizard; children: ReactNode; className?: string; own?: boolean }) => (
  own ? <div className={className} data-own="">{children}</div>
    : <div className={className} lang={w.plan.lang} dir={w.plan.lang === 'ar' ? 'rtl' : 'ltr'}>{children}</div>
);

function Face({ m, size }: { m: Member; size: number }) {
  const words = memberWords(m);
  const style = m.kind === 'new' ? styleOfFace(m.bot.face) : faceOf({ bot: m.agent });
  return <LabibAvatar style={style} size={size} framed title={words.name} />;
}

const AgentFace = ({ a, size }: { a: ExistingAgent; size: number }) => <LabibAvatar style={faceOf({ bot: a })} size={size} framed title={a.name} />;

/* ---------- 1. the team ---------- */

function TeamStep({ w }: { w: Wizard }) {
  const lead = leadName(w);
  const leader = w.members.find((m) => m.key === w.leadKey);
  return (
    <>
      <section className="lb-card lb-tw-hero">
        <div className="lb-faces-row">{w.members.map((m) => <Face key={m.key} m={m} size={44} />)}</div>
        <Words w={w}><h2>{w.plan.title}</h2></Words>
        <span className="lb-label">{t('labib.team.about')}</span>
        <Words w={w}><p>{w.plan.description}</p></Words>
      </section>
      <div className="lb-tw-two">
        <section className="lb-card">
          <h2>{t('labib.team.leads')}</h2>
          {lead && leader ? (
            <div className="lb-tw-person">
              <Face m={leader} size={40} />
              <Words w={w} own={leader.kind === 'existing'}>
                <strong>{lead}</strong>
                <span className="lb-meta">{memberWords(leader).role}</span>
              </Words>
            </div>
          ) : null}
          <p>{lead ? t('labib.team.leadsText', { name: lead }) : t('labib.team.noLead')}</p>
        </section>
        <section className="lb-card">
          <h2>{t('labib.team.rules')}</h2>
          <p>{t('labib.team.roomName', { room: w.room })}</p>
          <p className="lb-tw-rule" data-rule="hops"><span className="lb-tw-num">{w.hops}</span>{t('labib.team.hops', { hops: w.hops })}</p>
          <p>{t('labib.team.mention')}</p>
        </section>
      </div>
      <section className="lb-card">
        <h2>{t('labib.team.who')}</h2>
        <ul className="lb-tw-who">
          {w.members.map((m) => (
            <li key={m.key} className="lb-tw-person">
              <Face m={m} size={32} />
              <Words w={w} own={m.kind === 'existing'}><strong>{memberWords(m).name}</strong> <span className="lb-meta">{memberWords(m).role}</span></Words>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

/* ---------- 2. the agents ---------- */

function AgentsStep({ w, agents, update }: { w: Wizard; agents: readonly ExistingAgent[]; update: Update }) {
  // which member's Swap list is open, or 'add' for the Add list
  const [picking, setPicking] = useState<string | null>(null);
  const free = joinable(w, agents);
  const removed = removedAgents(w);
  const full = w.members.length >= TEAM_MEMBERS_MAX;
  const pick = (a: ExistingAgent) => {
    if (picking === 'add') update((x) => addExisting(x, a));
    else if (picking) update((x) => swapMember(x, picking, a));
    setPicking(null);
  };
  return (
    <>
      <p className="lb-lede">{t('labib.team.agentsLede')}</p>
      <div className="lb-tw-members">
        {w.members.map((m) => {
          const words = memberWords(m);
          const isLead = w.leadKey === m.key;
          return (
            <article key={m.key} className="lb-card lb-tw-member" data-member={m.key} data-kind={m.kind}>
              <div className="lb-tw-person">
                <Face m={m} size={48} />
                <div className="lb-tw-names">
                  <Words w={w} own={m.kind === 'existing'}><h2>{words.name}</h2><p>{words.role}</p></Words>
                </div>
                {isLead ? <span className="lb-tw-badge" data-badge="lead">{t('labib.team.isLead')}</span> : null}
                {m.kind === 'existing' ? <span className="lb-tw-badge">{t('labib.team.yours')}</span> : null}
              </div>
              {m.kind === 'new' ? (
                <div>
                  <span className="lb-label">{t('labib.team.skills')}</span>
                  {m.bot.skills.length ? (
                    <Words w={w} className="lb-tw-skills">
                      {m.bot.skills.map((s) => (
                        <div key={s.id} className="lb-tw-skill"><strong>{s.title}</strong><span>{s.description}</span></div>
                      ))}
                    </Words>
                  ) : <p className="lb-meta">{t('labib.team.noSkills')}</p>}
                </div>
              ) : (
                <p className="lb-meta">
                  {m.replaces ? <>{t('labib.team.replaces', { name: m.replaces.name })} · </> : null}
                  {t('labib.team.yoursNote')}
                </p>
              )}
              <div className="lb-card-foot">
                {w.leadAnswers && !isLead ? (
                  <button type="button" className="lb-btn" data-variant="ghost" onClick={() => update((x) => setLead(x, m.key))}>{t('labib.team.makeLead')}</button>
                ) : null}
                <span className="lb-spacer" />
                {m.kind === 'existing' && m.replaces ? (
                  <button type="button" className="lb-btn" data-variant="ghost" onClick={() => update((x) => restoreMember(x, m.key))}>{t('labib.team.putBack', { name: m.replaces.name })}</button>
                ) : null}
                <button
                  type="button" className="lb-btn" aria-expanded={picking === m.key} aria-label={t('labib.team.swapFor', { name: words.name })}
                  disabled={free.length === 0} onClick={() => setPicking(picking === m.key ? null : m.key)}
                >{t('labib.team.swap')}</button>
                <button type="button" className="lb-btn" data-variant="danger" aria-label={t('labib.team.removeName', { name: words.name })} onClick={() => update((x) => removeMember(x, m.key))}>
                  {t('labib.team.remove')}
                </button>
              </div>
              {picking === m.key ? <AgentPicker agents={free} onPick={pick} label={t('labib.team.swapFor', { name: words.name })} /> : null}
            </article>
          );
        })}
      </div>
      {removed.length ? (
        <div className="lb-tw-removed">
          <span className="lb-meta">{t('labib.team.removed', { names: removed.map((b) => b.name).join(w.plan.lang === 'ar' ? '، ' : ', ') })}</span>
          {removed.map((b) => (
            <button key={b.key} type="button" className="lb-chip" disabled={full} onClick={() => update((x) => putBack(x, b.key))}>
              <LabibAvatar style={styleOfFace(b.face)} size={18} />
              <span>{t('labib.team.putBack', { name: b.name })}</span>
            </button>
          ))}
        </div>
      ) : null}
      <section className="lb-card">
        <div className="lb-section">
          <h2>{t('labib.team.add')}</h2>
          <button type="button" className="lb-btn" aria-expanded={picking === 'add'} disabled={free.length === 0 || full} onClick={() => setPicking(picking === 'add' ? null : 'add')}>
            {t('labib.team.pick')}
          </button>
        </div>
        {free.length === 0 ? <p className="lb-meta">{t('labib.team.noneToAdd')}</p> : full ? <p className="lb-meta">{t('labib.team.full', { max: TEAM_MEMBERS_MAX })}</p> : null}
        {picking === 'add' ? <AgentPicker agents={free} onPick={pick} label={t('labib.team.add')} /> : null}
      </section>
    </>
  );
}

function AgentPicker({ agents, onPick, label }: { agents: readonly ExistingAgent[]; onPick: (a: ExistingAgent) => void; label: string }) {
  return (
    <ul className="lb-tw-pick" aria-label={label}>
      {agents.map((a) => (
        <li key={a.id}>
          <button type="button" className="lb-tw-pick-row" data-bot={a.id} onClick={() => onPick(a)}>
            <AgentFace a={a} size={32} />
            <span className="lb-tw-names"><strong dir="auto">{a.name}</strong><span className="lb-meta" dir="auto">{a.job}</span></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/* ---------- 3. the folder ---------- */

function FolderStep({ w, bridge, update }: { w: Wizard; bridge: HireBridge; update: Update }) {
  const choose = async () => {
    const picked = await bridge.pickFolder?.().catch(() => null);
    if (picked) update((x) => setFolder(x, picked));
  };
  return (
    <>
      <p className="lb-lede">{t('labib.team.folderLede')}</p>
      <section className="lb-card">
        <label className="lb-label" htmlFor="lb-tw-folder">{t('labib.team.folder')}</label>
        <div className="lb-tw-folder">
          <input
            id="lb-tw-folder" className="lb-field" dir="ltr" spellCheck={false} value={w.folder}
            onChange={(e) => { const v = e.target.value; update((x) => setFolder(x, v)); }}
          />
          {bridge.pickFolder ? <button type="button" className="lb-btn" onClick={() => void choose()}>{t('labib.team.choose')}</button> : null}
        </div>
        {w.defaultFolder && w.folder.trim() !== w.defaultFolder ? (
          <button type="button" className="lb-link lb-tw-default" onClick={() => update((x) => setFolder(x, x.defaultFolder))}>{t('labib.team.useDefault')}</button>
        ) : null}
        {!bridge.pickFolder ? <p className="lb-meta">{t('labib.team.folderRemote')}</p> : null}
        <p className="lb-meta">{t('labib.team.folderNew')} {t('labib.team.folderOwn')}</p>
      </section>
    </>
  );
}

/* ---------- 4. review ---------- */

function ReviewStep({ w }: { w: Wizard }) {
  const made = w.members.filter((m) => m.kind === 'new').length;
  const joins = w.members.length - made;
  const lead = leadName(w);
  return (
    <>
      <p className="lb-lede">{t('labib.team.reviewLede')}</p>
      <section className="lb-card">
        <Words w={w}><h2>{w.plan.title}</h2></Words>
        <span className="lb-label">{t('labib.team.reviewMakes')}</span>
        <ul className="lb-tw-list">
          {made ? <li>{tn('labib.team.makes', made)}</li> : null}
          {joins ? <li>{tn('labib.team.joins', joins)}</li> : null}
          <li>{lead ? t('labib.team.makesRoom', { room: w.room, lead }) : t('labib.team.makesRoomNoLead', { room: w.room })}</li>
          <li>{t('labib.team.rulesShort', { hops: w.hops })}</li>
        </ul>
        <span className="lb-label">{t('labib.team.worksIn')}</span>
        <code className="lb-tw-path" dir="ltr">{w.folder.trim()}</code>
      </section>
      <section className="lb-card">
        <h2>{t('labib.team.members')}</h2>
        <ul className="lb-tw-who">
          {w.members.map((m) => (
            <li key={m.key} className="lb-tw-person">
              <Face m={m} size={32} />
              <Words w={w} own={m.kind === 'existing'}><strong>{memberWords(m).name}</strong> <span className="lb-meta">{memberWords(m).role}</span></Words>
              <span className="lb-spacer" />
              {w.leadKey === m.key ? <span className="lb-tw-badge" data-badge="lead">{t('labib.team.isLead')}</span> : null}
              <span className="lb-tw-badge">{m.kind === 'new' ? t('labib.team.new') : t('labib.team.yours')}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
