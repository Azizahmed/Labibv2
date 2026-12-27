/**
 * Hire a team: the teams as cards (their faces, title and description in the interface's language), a search over
 * them, a Marketplace-style brief drawer showing each team's full profile (agents, skills, apps and routines from the
 * catalogue), and a button each that opens the hire-a-team wizard (TeamWizard.tsx: the team, its agents, its folder, a
 * review; hiring is never one click). A second entry starts the new-agent page for a single agent.
 */
import { useMemo, useRef, useState } from 'react';
import { t, tn } from '@appubot/chat-core';
import { LabibAvatar } from '@labib/avatar';
import { bundledCatalogue } from './catalogueData';
import { CatalogueBriefDrawer, type CatalogueBriefTarget } from './CatalogueBriefDrawer';
import { CloseButton, useCloseOnEscape } from './CloseButton';
import { closeHire, defaultEngine, openTeamWizard, showHirePage, type HireBridge } from './hireStore';
import { useLang } from './lang';
import { searchTeams, styleOfFace, teamCards, type TeamCard } from './teams';
import './ui.css';

export type TeamBriefTarget = CatalogueBriefTarget;

export function HireGallery({ bridge, initialBrief }: { bridge: HireBridge; initialBrief?: TeamBriefTarget }) {
  const lang = useLang();
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const cards = useMemo(() => teamCards(catalogue, lang), [catalogue, lang]);
  const [query, setQuery] = useState('');
  const [trail, setTrail] = useState<TeamBriefTarget[]>(() => (initialBrief ? [initialBrief] : []));
  const shown = useMemo(() => searchTeams(cards, query), [cards, query]);
  const canHire = defaultEngine(bridge) !== undefined;
  const root = useRef<HTMLDivElement>(null);
  const top = trail[trail.length - 1] ?? null;
  // Escape closes the brief panel first, and only closes the gallery when no brief is open
  useCloseOnEscape(closeHire, { within: root, when: top === null });

  const openBrief = (target: TeamBriefTarget) => setTrail([target]);
  const pushBrief = (target: TeamBriefTarget) => setTrail((s) => [...s, target]);
  const backBrief = () => setTrail((s) => s.slice(0, -1));
  const closeBrief = () => setTrail([]);

  return (
    <div ref={root} className="lb-overlay" role="dialog" aria-modal="true" aria-label={t('labib.hire.title')}>
      <div className="lb-bar">
        {/* the one close, on the side away from the window's own buttons (CloseButton.tsx) */}
        <CloseButton place="away" onClose={closeHire} />
        <h1 className="lb-title">{t('labib.hire.title')}</h1>
        <span className="lb-spacer" />
      </div>
      <div className="lb-body">
        <div className="lb-wrap">
          <p className="lb-lede">{t('labib.hire.subtitle')}</p>
          <input
            className="lb-field lb-search" type="search" value={query} autoFocus
            placeholder={t('labib.hire.search')} aria-label={t('labib.hire.search')}
            onChange={(e) => setQuery(e.target.value)}
          />
          {!canHire ? <p className="lb-error">{t('labib.hire.noEngine')}</p> : null}
          {shown.length === 0 ? (
            <p className="lb-empty">{t('labib.hire.noMatch', { query: query.trim() })}</p>
          ) : (
            <div className="lb-cards">
              {shown.map((card) => (
                <TeamCardView
                  key={card.id}
                  card={card}
                  disabled={!canHire}
                  onInspect={() => openBrief({ kind: 'team', id: card.id })}
                  onHire={() => openTeamWizard(card.id)}
                />
              ))}
            </div>
          )}
          <div className="lb-section">
            <div>
              <h2 className="lb-title">{t('labib.hire.single')}</h2>
              <p className="lb-meta">{t('labib.hire.singleHint')}</p>
            </div>
            <button type="button" className="lb-btn" onClick={() => showHirePage('agent')}>{t('labib.hire.newAgent')}</button>
          </div>
        </div>
      </div>

      {top ? (
        <CatalogueBriefDrawer
          target={top}
          canGoBack={trail.length > 1}
          onBack={backBrief}
          onClose={closeBrief}
          onOpen={pushBrief}
          action={(entry) => (entry.kind === 'team' ? (
            <button type="button" className="lb-btn" data-variant="primary" disabled={!canHire} onClick={() => openTeamWizard(entry.id)}>
              {t('labib.hire.hireTeam')}
            </button>
          ) : null)}
        />
      ) : null}
    </div>
  );
}

function TeamCardView({ card, disabled, onInspect, onHire }: { card: TeamCard; disabled: boolean; onInspect: () => void; onHire: () => void }) {
  return (
    <article
      className="lb-card"
      data-team={card.id}
      data-clickable=""
      lang={card.lang}
      dir={card.lang === 'ar' ? 'rtl' : 'ltr'}
      onClick={(e) => {
        if ((e.target as Element | null)?.closest('button')) return;
        onInspect();
      }}
    >
      <div className="lb-faces-row">
        {card.members.map((m, i) => (
          <LabibAvatar key={i} style={styleOfFace(m.face)} size={36} title={`${m.name} · ${m.role}`} />
        ))}
      </div>
      <h2>{card.title}</h2>
      <p>{card.description}</p>
      <p className="lb-meta">
        {tn('labib.hire.members', card.members.length)}
        {card.lead ? ` · ${t('labib.hire.lead', { name: card.lead })}` : ''}
      </p>
      {card.hops !== undefined ? <p className="lb-meta">{t('labib.hire.room', { hops: card.hops })}</p> : null}
      <div className="lb-card-foot">
        <button type="button" className="lb-btn" data-variant="outline" onClick={onInspect}>
          {t('labib.hire.details')}
        </button>
        <button type="button" className="lb-btn" data-variant="primary" disabled={disabled} onClick={onHire}>
          {t('labib.hire.hireTeam')}
        </button>
      </div>
    </article>
  );
}
