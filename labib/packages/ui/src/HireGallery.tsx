/**
 * Hire a team: the twelve teams as cards (their faces, title and description in the interface's language), a search over
 * them, and a button each that opens the hire-a-team wizard (TeamWizard.tsx: the team, its agents, its folder, a review;
 * hiring is never one click). A second entry starts the new-agent page for a single agent.
 */
import { useMemo, useRef, useState } from 'react';
import { t, tn } from '@appubot/chat-core';
import { LabibAvatar } from '@labib/avatar';
import { bundledCatalogue } from './catalogueData';
import { CloseButton, useCloseOnEscape } from './CloseButton';
import { closeHire, defaultEngine, openTeamWizard, showHirePage, type HireBridge } from './hireStore';
import { useLang } from './lang';
import { searchTeams, styleOfFace, teamCards, type TeamCard } from './teams';
import './ui.css';

export function HireGallery({ bridge }: { bridge: HireBridge }) {
  const lang = useLang();
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const cards = useMemo(() => teamCards(catalogue, lang), [catalogue, lang]);
  const [query, setQuery] = useState('');
  const shown = useMemo(() => searchTeams(cards, query), [cards, query]);
  const canHire = defaultEngine(bridge) !== undefined;
  const root = useRef<HTMLDivElement>(null);
  useCloseOnEscape(closeHire, { within: root });

  return (
    <div ref={root} className="lb-overlay" role="dialog" aria-modal="true" aria-label={t('labib.hire.title')}>
      <div className="lb-bar">
        {/* the one close, on the side away from the window's own buttons (CloseButton.tsx) */}
        <CloseButton place="away" onClose={closeHire} />
        <h1>{t('labib.hire.title')}</h1>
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
              {shown.map((card) => <TeamCardView key={card.id} card={card} disabled={!canHire} onHire={() => openTeamWizard(card.id)} />)}
            </div>
          )}
          <div className="lb-section">
            <div>
              <h2>{t('labib.hire.single')}</h2>
              <p className="lb-meta">{t('labib.hire.singleHint')}</p>
            </div>
            <button type="button" className="lb-btn" onClick={() => showHirePage('agent')}>{t('labib.hire.newAgent')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function TeamCardView({ card, disabled, onHire }: { card: TeamCard; disabled: boolean; onHire: () => void }) {
  return (
    <article className="lb-card" data-team={card.id} lang={card.lang} dir={card.lang === 'ar' ? 'rtl' : 'ltr'}>
      <div className="lb-faces-row">
        {card.members.map((m, i) => (
          <LabibAvatar key={i} style={styleOfFace(m.face)} size={36} framed title={`${m.name} · ${m.role}`} />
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
        <button type="button" className="lb-btn" data-variant="primary" disabled={disabled} onClick={onHire}>
          {t('labib.hire.hireTeam')}
        </button>
      </div>
    </article>
  );
}
