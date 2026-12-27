/**
 * The new-agent page as it opens ("Describe the agent you need"): describe the job in a box, or start from a role, or hire a whole
 * team, or bring an agent in from a file. Beside it the agent takes shape on a card (`AgentPreview`), which the page keeps
 * beside every later step. What is typed goes to the agent builder (BuilderInterview.tsx), whose questions show in this
 * same page, under the same heading, in place of the roles.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t, tn } from '@appubot/chat-core';
import { AGENT_SHARE } from '@appubot/protocol';
import { COLOURS, LabibAvatar, PORTRAIT_COLOUR, isPortrait, type AvatarStyle } from '@labib/avatar';
import type { StarterCard } from '@labib/catalogue';
import { styleOfFace, type TeamCard } from '../teams';
import './library.css';

/** The roles on the first page, in order: one for each kind of work, the rest a click away in the library. */
export const FEATURED_ROLES = [
  'day-planner', 'researcher', 'letter-writer', 'creator-news-radar', 'saudi-sales', 'creator-invoice-chaser',
  'meeting-notes', 'post-writer', 'zatca-books', 'study-partner', 'code-reviewer', 'home-budget',
] as const;

/** The colour an agent's card is tinted with: its background, picked or drawn. */
export const tintOf = (style: AvatarStyle): string =>
  (style.colour !== null ? COLOURS[style.colour] : isPortrait(style.character) ? PORTRAIT_COLOUR[style.character] : undefined) ?? 'var(--ab-accent)';

/** The agent as it stands: its face on its own colour, who it is, its first words, and how it works. */
export function AgentPreview({ style, name, line, words, children, thinking = false }: {
  style: AvatarStyle;
  name: string;
  line: string;
  words: string | undefined;
  /** its engine, its permissions and where it works, each changed in place (AgentFacts.tsx) */
  children: ReactNode;
  /** the builder is at work on it */
  thinking?: boolean;
}) {
  return (
    <aside className="lb-agent" aria-label={t('labib.agent.preview')} style={{ '--lb-tint': tintOf(style) } as React.CSSProperties}>
      <div className="lb-agent-top">
        <LabibAvatar style={style} size={88} animate={thinking} {...(thinking ? { state: 'thinking' as const } : {})} />
        <span className="lb-agent-name" dir="auto">{name}</span>
        <span className="lb-agent-line" dir="auto">{line}</span>
      </div>
      <div className="lb-agent-body">
        {words ? (
          <>
            <span className="lb-meta">{t('labib.new.firstWords')}</span>
            <div className="lb-agent-says">
              <LabibAvatar style={style} size={24} />
              <blockquote dir="auto">{words}</blockquote>
            </div>
          </>
        ) : null}
        {children}
      </div>
    </aside>
  );
}

/** The heading both halves of the page share: the box and the roles, and the builder's questions. */
export const OpeningHead = ({ line }: { line: string }) => (
  <header className="lb-new-head">
    <h2 className="lb-title">{t('labib.new.heading')}</h2>
    <p>{line}</p>
  </header>
);

export function NewAgentOpening({ wish, setWish, onContinue, cards, onRole, onPeek, onLibrary, team, onTeams, onManual, onFile }: {
  /** the job as typed so far (kept by the page, so Back from the builder finds it again) */
  wish: string;
  setWish: (text: string) => void;
  onContinue: () => void;
  cards: readonly StarterCard[];
  onRole: (card: StarterCard) => void;
  /** a role under the pointer or the focus shows on the card; null: none */
  onPeek: (card: StarterCard | null) => void;
  onLibrary: () => void;
  /** a team whose faces stand for the rest */
  team: TeamCard | undefined;
  onTeams: () => void;
  onManual: () => void;
  /** absent: the window can't take an agent's file */
  onFile?: (file: File) => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const roles = FEATURED_ROLES.map((id) => cards.find((c) => c.id === id)).filter((c): c is StarterCard => !!c);
  const ready = wish.trim() !== '';
  // back from the builder with words in the box: the caret goes after them
  useEffect(() => { const el = box.current; if (el) { el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); } }, []);

  return (
    <div className="lb-new">
      <OpeningHead line={t('labib.new.lede')} />
      <form className="lb-ask" onSubmit={(e) => { e.preventDefault(); if (ready) onContinue(); }}>
        <textarea
          ref={box} dir="auto" rows={3} value={wish} maxLength={4000} placeholder={t('labib.new.placeholder')} aria-label={t('labib.new.lede')}
          onChange={(e) => setWish(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (ready) onContinue();
          }}
        />
        <div className="lb-ask-foot">
          <span className="lb-meta" aria-hidden>{t('labib.new.enter')}</span>
          <button type="submit" className="lb-go" disabled={!ready}>{t('labib.new.continue')}<Arrow /></button>
        </div>
      </form>

      <section aria-labelledby="lb-new-roles">
        <div className="lb-new-row">
          <h3 id="lb-new-roles" className="lb-title">{t('labib.new.roles')}</h3>
          <button type="button" className="lb-quiet" data-way="library" onClick={onLibrary}>{tn('labib.new.allRoles', cards.length)}</button>
        </div>
        <div className="lb-roles" onPointerLeave={() => onPeek(null)}>
          {roles.map((c) => (
            <button
              key={c.id} type="button" className="lb-role" data-role={c.id}
              onPointerEnter={() => onPeek(c)} onFocus={() => onPeek(c)} onBlur={() => onPeek(null)} onClick={() => onRole(c)}
            >
              <LabibAvatar style={styleOfFace(c.face)} size={36} />
              <span>
                <strong>{c.roleLine || c.role}</strong>
                <span>{t(`labib.new.role.${c.id}`)}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="lb-new-team">
        <div className="lb-new-row">
          <h3 id="lb-new-team" className="lb-title"><People />{t('labib.new.team')}</h3>
          <button type="button" className="lb-quiet" data-way="teams" onClick={onTeams}>{t('labib.new.showTeams')}</button>
        </div>
        <button type="button" className="lb-teambox" onClick={onTeams}>
          <span className="lb-faces-row" aria-hidden>
            {(team?.members ?? []).slice(0, 4).map((m, i) => <LabibAvatar key={i} style={styleOfFace(m.face)} size={28} />)}
          </span>
          <span>{t('labib.new.teamHint')}</span>
        </button>
      </section>

      <p className="lb-new-foot">
        {onFile ? (
          <span>
            {t('labib.new.haveOne')}{' '}
            <button type="button" className="lb-strong" data-way="file" onClick={() => file.current?.click()}>{t('labib.new.import')}</button>{' '}
            {t('labib.new.drop')}
            <input
              ref={file} type="file" hidden accept={`${AGENT_SHARE.ext},.zip`}
              onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) onFile(f); }}
            />
          </span>
        ) : null}
        <button type="button" className="lb-btn" data-variant="outline" data-manual onClick={onManual}>{t('labib.builder.manual')}</button>
      </p>
    </div>
  );
}

/** An agent's file dropped anywhere on the page. */
export function DropFile({ onFile, children }: { onFile?: (file: File) => void; children: ReactNode }) {
  const [over, setOver] = useState(false);
  if (!onFile) return <>{children}</>;
  const carriesFile = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');
  return (
    <div
      className="lb-drop" data-over={over || undefined}
      onDragOver={(e) => { if (carriesFile(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => {
        if (!carriesFile(e)) return;
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
    >
      {children}
    </div>
  );
}

const Arrow = () => (
  <svg className="lb-arrow" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);
const People = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="8" r="3" /><path d="M6.5 19c0-3 2.4-5 5.5-5s5.5 2 5.5 5M5.5 11.5a2.2 2.2 0 1 1 .6-4.3M18.5 11.5a2.2 2.2 0 1 0-.6-4.3M2.5 17c0-1.7 1-3 2.5-3.5M21.5 17c0-1.7-1-3-2.5-3.5" />
  </svg>
);
