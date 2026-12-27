/**
 * Side brief drawer for catalogue teams, solo agents, and skills (used by HireGallery and HirePage's Library).
 * Reads the exact same catalogue model (`agentBrief`, `skillBrief`, `appLabel`, `whenText`) as the Marketplace.
 */
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import { LabibAvatar } from '@labib/avatar';
import { bundledCatalogue } from './catalogueData';
import { CloseButton } from './CloseButton';
import { useLang } from './lang';
import { agentBrief, appLabel, skillBrief, styleOf, whenText, type AgentBrief, type SkillBrief } from './market';

export type CatalogueBriefTarget = { kind: 'agent' | 'team' | 'skill'; id: string };

function BriefPart({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="lb-brief-part">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

function AgentOrTeamBody({ b, onOpen }: { b: AgentBrief; onOpen: (target: CatalogueBriefTarget) => void }) {
  return (
    <>
      <BriefPart title={t('labib.market.brief.does')}>
        <p className="lb-brief-text" dir="auto">{b.description}</p>
      </BriefPart>
      {b.kind === 'team' ? (
        <BriefPart title={t('labib.market.brief.members')}>
          <ul className="lb-brief-list">
            {b.members.map((m, i) => (
              <li key={i} className="lb-brief-row">
                <LabibAvatar style={styleOf(m.face)} size={32} />
                <span className="lb-brief-row-text">
                  <strong dir="auto">{m.name}</strong>
                  <span dir="auto">{m.role}</span>
                </span>
              </li>
            ))}
          </ul>
        </BriefPart>
      ) : null}
      <BriefPart title={t('labib.market.brief.skills')}>
        {b.skills.length ? (
          <ul className="lb-brief-list">
            {b.skills.map((s) => (
              <li key={s.id}>
                <button type="button" className="lb-brief-link" onClick={() => onOpen({ kind: 'skill', id: s.id })}>
                  <span className="lb-brief-row-text">
                    <strong dir="auto">{s.title}</strong>
                    {s.description ? <span dir="auto">{s.description}</span> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="lb-meta">{t('labib.market.brief.noSkills')}</p>}
      </BriefPart>
      <BriefPart title={t('labib.market.brief.apps')}>
        {b.apps.length ? (
          <ul className="lb-brief-pills">
            {b.apps.map((a) => <li key={a}>{appLabel(a)}</li>)}
          </ul>
        ) : <p className="lb-meta">{t('labib.market.brief.noApps')}</p>}
      </BriefPart>
      <BriefPart title={t('labib.market.brief.routines')}>
        {b.routines.length ? (
          <ul className="lb-brief-list">
            {b.routines.map((r, i) => (
              <li key={i} className="lb-brief-routine">
                <strong dir="auto">{r.name || r.what}</strong>
                <span className="lb-meta">
                  {whenText(r.when)}{r.by ? ` · ${t('labib.market.brief.routineBy', { name: r.by })}` : ''}
                </span>
                {r.name && r.what ? <p className="lb-brief-text" dir="auto">{r.what}</p> : null}
              </li>
            ))}
          </ul>
        ) : <p className="lb-meta">{t('labib.market.brief.noRoutines')}</p>}
      </BriefPart>
    </>
  );
}

function SkillBriefBody({ b, onOpen }: { b: SkillBrief; onOpen: (target: CatalogueBriefTarget) => void }) {
  return (
    <>
      <BriefPart title={t('labib.market.brief.skillDoes')}>
        <p className="lb-brief-text" dir="auto">{b.description}</p>
      </BriefPart>
      <BriefPart title={t('labib.market.brief.usedBy')}>
        {b.usedBy.length ? (
          <ul className="lb-brief-list">
            {b.usedBy.map((u) => (
              <li key={`${u.kind}:${u.id}`} lang={u.lang}>
                <button type="button" className="lb-brief-link" onClick={() => onOpen({ kind: u.kind, id: u.id })}>
                  {u.kind === 'team' ? (
                    <div className="lb-faces-row">
                      {u.faces.slice(0, 3).map((f, i) => <LabibAvatar key={i} style={styleOf(f)} size={26} />)}
                    </div>
                  ) : u.faces[0] ? (
                    <LabibAvatar style={styleOf(u.faces[0])} size={28} />
                  ) : null}
                  <span className="lb-brief-row-text">
                    <strong dir="auto">{u.name}</strong>
                    <span>{u.kind === 'team' ? t('labib.market.team') : t('labib.market.brief.agent')}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="lb-meta">{t('labib.market.brief.usedByNone')}</p>}
      </BriefPart>
    </>
  );
}

export function CatalogueBriefDrawer({ target, canGoBack, onBack, onClose, onOpen, action }: {
  target: CatalogueBriefTarget;
  canGoBack: boolean;
  onBack: () => void;
  onClose: () => void;
  onOpen: (target: CatalogueBriefTarget) => void;
  /** primary action shown under the header (e.g. Hire this team / Choose this agent) */
  action?: (entry: AgentBrief) => ReactNode;
}) {
  const lang = useLang();
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const entry = target.kind === 'skill' ? undefined : agentBrief(catalogue, target.kind, target.id, lang);
  const skill = target.kind === 'skill' ? skillBrief(catalogue, target.id, lang) : undefined;
  const panel = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => { body.current?.scrollTo({ top: 0 }); }, [target.kind, target.id]);

  if (!entry && !skill) return null;
  const name = entry?.name ?? skill?.title ?? '';
  const entryLang = entry?.lang ?? skill?.lang;
  const actionNode = entry && action ? action(entry) : null;

  return (
    <div className="lb-brief-layer">
      <div className="lb-brief-backdrop" onMouseDown={onClose} aria-hidden />
      <aside ref={panel} className="lb-brief-panel" role="dialog" aria-label={t('labib.market.brief.label', { name })} tabIndex={-1}>
        <div className="lb-brief-head">
          {canGoBack ? (
            <button type="button" className="lb-link lb-brief-back" onClick={onBack}>
              {t('common.back')}
            </button>
          ) : null}
          <div className="lb-brief-top">
            <div className="lb-brief-title" lang={entryLang} dir={entryLang === 'ar' ? 'rtl' : 'ltr'}>
              {entry ? (
                entry.kind === 'team' ? (
                  <div className="lb-faces-row">
                    {entry.faces.map((f, i) => <LabibAvatar key={i} style={styleOf(f)} size={32} />)}
                  </div>
                ) : entry.faces[0] ? (
                  <LabibAvatar style={styleOf(entry.faces[0])} size={44} />
                ) : null
              ) : null}
              <h3 className="lb-title" dir="auto">{name}</h3>
              <p className="lb-meta">
                {entry?.kind === 'team' ? t('labib.market.team') : entry?.kind === 'agent' ? t('labib.market.brief.agent') : t('labib.market.brief.skill')}
                {' · '}{t('labib.market.by', { name: t('labib.market.labib') })}
              </p>
            </div>
            <CloseButton onClose={onClose} />
          </div>
          {actionNode ? <div>{actionNode}</div> : null}
        </div>
        <div ref={body} className="lb-brief-body" lang={entryLang} dir={entryLang === 'ar' ? 'rtl' : 'ltr'}>
          {entry ? <AgentOrTeamBody b={entry} onOpen={onOpen} /> : skill ? <SkillBriefBody b={skill} onOpen={onOpen} /> : null}
        </div>
      </aside>
    </div>
  );
}
