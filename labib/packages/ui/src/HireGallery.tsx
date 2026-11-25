/**
 * Hire a team: the twelve teams as cards (their faces, title and description in the interface's language), a search over
 * them, and one button each that hires the whole team (its agents with their skills and faces, then the room) all or
 * nothing. A second entry starts the new-agent page for a single agent.
 */
import { useMemo, useState } from 'react';
import { t, tn } from '@appubot/chat-core';
import { LabibAvatar } from '@labib/avatar';
import { bundledCatalogue } from './catalogueData';
import { failureText, hireTeam } from './hireActions';
import { closeHire, defaultEngine, showHirePage, type HireBridge } from './hireStore';
import { useLang } from './lang';
import { searchTeams, styleOfFace, teamCards, type TeamCard } from './teams';
import './ui.css';

export function HireGallery({ bridge }: { bridge: HireBridge }) {
  const lang = useLang();
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const cards = useMemo(() => teamCards(catalogue, lang), [catalogue, lang]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const shown = useMemo(() => searchTeams(cards, query), [cards, query]);
  const canHire = defaultEngine(bridge) !== undefined;

  const hire = async (card: TeamCard) => {
    if (busy) return;
    setBusy(card.id);
    setError(null);
    try {
      const hired = await hireTeam(bridge, catalogue, card.id, lang);
      bridge.onHired?.(hired, 'team');
      closeHire();
    } catch (e) {
      setError({ id: card.id, text: failureText(e) });
      setBusy(null);
    }
  };

  return (
    <div className="lb-overlay" role="dialog" aria-modal="true" aria-label={t('labib.hire.title')}>
      <div className="lb-bar">
        <h1>{t('labib.hire.title')}</h1>
        <span className="lb-spacer" />
        <button type="button" className="lb-btn" data-variant="ghost" onClick={closeHire}>{t('common.close')}</button>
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
              {shown.map((card) => <TeamCardView key={card.id} card={card} busy={busy === card.id} disabled={!canHire || busy !== null} error={error?.id === card.id ? error.text : null} onHire={() => void hire(card)} />)}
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

function TeamCardView({ card, busy, disabled, error, onHire }: { card: TeamCard; busy: boolean; disabled: boolean; error: string | null; onHire: () => void }) {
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
      {error ? <p className="lb-error" role="alert">{error}</p> : null}
      <div className="lb-card-foot">
        <button type="button" className="lb-btn" data-variant="primary" disabled={disabled} onClick={onHire}>
          {busy ? t('labib.hire.hiring') : t('labib.hire.hireTeam')}
        </button>
      </div>
    </article>
  );
}
