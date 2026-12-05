/**
 * LABIB: a Marketplace brief (the owner's comment on item 49, 2026-12-06): pressing a catalogue agent, team or skill
 * opens a side panel over the section, so the list keeps its place, with a short brief read from the catalogue in the
 * interface's language. An agent or a team: what it does, a team's agents, its skills, the apps it connects to and its
 * routines. A skill: what it does, and the catalogue's teams and agents that come with it. The section's own Hire / Add
 * sits in the panel too. A skill or an agent named in a brief opens its own brief, with Back to the one before.
 *
 * It closes with its ✕, Escape and a click beside it. Escape is heard on the document, before the Marketplace dialog
 * hears it on the window, so it closes the brief and leaves the Marketplace open; a menu or a dialog opened over the
 * brief (the skill's agent picker, the new-agent steps) keeps its own Escape. The model is `@labib/ui/market`
 * (`agentBrief`, `skillBrief`, tested there).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LabibAvatar } from '@labib/avatar';
import { CloseButton, type EscapeNode } from '@labib/ui/CloseButton';
import { openTeamHire } from '@labib/ui/hire';
import {
  agentBrief, agentPreset, appLabel, bundledCatalogue, skillBrief, styleOf, whenText,
  type AgentBrief, type AgentRow, type FaceLine, type SkillBrief,
} from '@labib/ui/market';
import { Users } from '../../components/ui/icons';
import { hireBridge } from '../../components/layout/Sidebar';
import { rpc } from '../../lib/gateway';
import { useLocale, useT } from '../../lib/i18n';
import { setState, ui, useStore } from '../../lib/store';
import { AddPill, BackLink } from './marketKit';
import { SHELF_LOOK, SkillAction, SkillTile } from './marketSkillKit';

/* ---------------------------------------------------------------- an agent's face and its Add / Hire */

/** Up to three faces of a team, overlapping, in the space of one. */
export function Faces({ faces, size = 40 }: { faces: FaceLine[]; size?: number }) {
  if (faces.length === 1) return <LabibAvatar style={styleOf(faces[0]!)} size={size} framed />;
  const small = Math.round(size * 0.62);
  return (
    <span className="relative shrink-0" style={{ width: size, height: size }} aria-hidden>
      {faces.slice(0, 3).map((f, i) => (
        <span key={i} className="absolute rounded-full bg-[var(--ab-content)]" style={{ insetInlineStart: [0, size - small, (size - small) / 2][i], top: [0, size * 0.12, size - small][i], zIndex: 3 - i }}>
          <LabibAvatar style={styleOf(f)} size={small} framed />
        </span>
      ))}
    </span>
  );
}

/** What a catalogue agent or team is to its Add / Hire. */
export type AgentRef = Pick<AgentRow, 'kind' | 'id' | 'name'>;

/** What adding a row does: a single agent opens the bot wizard filled in from it, a team its hire wizard. */
export function useAdd(): (row: AgentRef) => void {
  const lang = useLocale() === 'ar' ? 'ar' : 'en';
  return (row) => {
    const c = bundledCatalogue();
    if (row.kind === 'agent') {
      // over the Marketplace: its ✕ (or Esc) comes back here, Create opens the new agent's chat (and closes this)
      ui.openModal({ kind: 'new-bot', preset: agentPreset(c, row.id, lang) });
      return;
    }
    // the full-window wizard; its Back on the first step returns to the Agents section, its one ✕ closes it
    ui.closeApps();
    openTeamHire(hireBridge(), row.id, () => ui.openApps('agents'));
  };
}

export function AgentAction({ row }: { row: AgentRef }) {
  const t = useT();
  const add = useAdd();
  return row.kind === 'team'
    ? <AddPill label={t('labib.market.hire')} icon={Users} onClick={() => add(row)} title={t('labib.market.agents.hireHint', { name: row.name })} />
    : <AddPill label={t('labib.market.add')} onClick={() => add(row)} title={t('labib.market.agents.addHint', { name: row.name })} />;
}

/* ---------------------------------------------------------------- which brief is open */

export type BriefTarget = { kind: 'agent' | 'team' | 'skill'; id: string };

export interface Briefs {
  /** the brief shown, null when the panel is closed */
  top: BriefTarget | null;
  /** a brief opened from another (Back returns to it) */
  canGoBack: boolean;
  /** opens a brief from the list (a fresh trail) */
  show: (t: BriefTarget) => void;
  /** opens a brief named in the one shown */
  push: (t: BriefTarget) => void;
  back: () => void;
  close: () => void;
}

/** A section's open brief, and the trail of briefs opened from it. */
export function useBriefs(): Briefs {
  const [trail, setTrail] = useState<BriefTarget[]>([]);
  return {
    top: trail[trail.length - 1] ?? null,
    canGoBack: trail.length > 1,
    show: (b) => setTrail([b]),
    push: (b) => setTrail((s) => [...s, b]),
    back: () => setTrail((s) => s.slice(0, -1)),
    close: () => setTrail([]),
  };
}

/* ---------------------------------------------------------------- the panel */

/**
 * Whether a key closes the brief: Escape that nothing took first (the skill's agent picker takes its own), unless the
 * focus is in a dialog opened over the Marketplace (the new-agent steps, a confirm), which has its own Escape.
 */
export function briefEscapes(
  e: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'isComposing'>, panel: EscapeNode | null, active: EscapeNode | null,
): boolean {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || !panel) return false;
  const modal = active?.closest('[aria-modal="true"]') ?? null;
  return !modal || modal.contains(panel as never);
}

/** One part of a brief: its heading, then what it holds. */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-[var(--ab-hairline)] py-4 first:border-t-0 first:pt-1">
      <h4 className="mb-2 text-ui font-semibold tracking-ui text-muted">{title}</h4>
      {children}
    </section>
  );
}

const None = ({ children }: { children: ReactNode }) => <p className="text-copy leading-snug text-muted">{children}</p>;

/** A line in a brief that opens another brief: a skill it comes with, a team or an agent that uses a skill. */
function BriefLink({ picture, title, line, onClick, lang }: { picture: ReactNode; title: string; line?: string; onClick: () => void; lang?: string }) {
  return (
    <li>
      <button
        type="button" onClick={onClick} lang={lang}
        className="no-drag -mx-2 flex w-[calc(100%+1rem)] min-w-0 items-center gap-3 rounded-control px-2 py-1.5 text-start hover:bg-[color-mix(in_srgb,var(--ab-fg)_5%,transparent)] focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--ab-fg)_35%,transparent)]"
      >
        {picture}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-copy leading-5 font-medium text-fg" dir="auto">{title}</span>
          {line ? <span className="block truncate text-ui leading-[18px] text-muted" dir="auto">{line}</span> : null}
        </span>
      </button>
    </li>
  );
}

function AgentBody({ b, onOpen }: { b: AgentBrief; onOpen: (t: BriefTarget) => void }) {
  const t = useT();
  const c = useMemo(() => bundledCatalogue(), []);
  const shelfOfSkill = (id: string) => skillBrief(c, id, b.lang)?.shelf ?? 'other';
  return (
    <>
      <Part title={t('labib.market.brief.does')}>
        <p className="text-copy leading-relaxed text-fg-2" dir="auto">{b.description}</p>
      </Part>
      {b.kind === 'team' ? (
        <Part title={t('labib.market.brief.members')}>
          <ul className="flex flex-col gap-2">
            {b.members.map((m, i) => (
              <li key={i} className="flex min-w-0 items-center gap-3">
                <LabibAvatar style={styleOf(m.face)} size={30} framed />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-copy leading-5 font-medium text-fg" dir="auto">{m.name}</span>
                  <span className="block text-ui leading-[18px] text-muted" dir="auto">{m.role}</span>
                </span>
              </li>
            ))}
          </ul>
        </Part>
      ) : null}
      <Part title={t('labib.market.brief.skills')}>
        {b.skills.length ? (
          <ul className="flex flex-col">
            {b.skills.map((s) => {
              const look = SHELF_LOOK[shelfOfSkill(s.id)];
              return <BriefLink key={s.id} picture={<SkillTile icon={look.icon} bg={look.bg} size={30} />} title={s.title} line={s.description} onClick={() => onOpen({ kind: 'skill', id: s.id })} />;
            })}
          </ul>
        ) : <None>{t('labib.market.brief.noSkills')}</None>}
      </Part>
      <Part title={t('labib.market.brief.apps')}>
        {b.apps.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {b.apps.map((a) => <li key={a} className="squircle rounded-control-sm bg-surface-2 px-2.5 py-1 text-ui text-fg-2">{appLabel(a)}</li>)}
          </ul>
        ) : <None>{t('labib.market.brief.noApps')}</None>}
      </Part>
      <Part title={t('labib.market.brief.routines')}>
        {b.routines.length ? (
          <ul className="flex flex-col gap-3">
            {b.routines.map((r, i) => (
              <li key={i} className="min-w-0">
                <p className="text-copy leading-5 font-medium text-fg" dir="auto">{r.name || r.what}</p>
                <p className="text-ui leading-[18px] text-muted">
                  {whenText(r.when)}{r.by ? ` · ${t('labib.market.brief.routineBy', { name: r.by })}` : ''}
                </p>
                {r.name && r.what ? <p className="mt-0.5 line-clamp-3 text-ui leading-snug text-fg-2" dir="auto">{r.what}</p> : null}
              </li>
            ))}
          </ul>
        ) : <None>{t('labib.market.brief.noRoutines')}</None>}
      </Part>
    </>
  );
}

function SkillBody({ b, onOpen }: { b: SkillBrief; onOpen: (t: BriefTarget) => void }) {
  const t = useT();
  return (
    <>
      <Part title={t('labib.market.brief.skillDoes')}>
        <p className="text-copy leading-relaxed text-fg-2" dir="auto">{b.description}</p>
      </Part>
      <Part title={t('labib.market.brief.usedBy')}>
        {b.usedBy.length ? (
          <ul className="flex flex-col">
            {b.usedBy.map((u) => (
              <BriefLink
                key={`${u.kind}:${u.id}`} lang={u.lang} picture={<Faces faces={u.faces} size={30} />} title={u.name}
                line={u.kind === 'team' ? t('labib.market.team') : t('labib.market.brief.agent')} onClick={() => onOpen({ kind: u.kind, id: u.id })}
              />
            ))}
          </ul>
        ) : <None>{t('labib.market.brief.usedByNone')}</None>}
      </Part>
    </>
  );
}

/** The skills every agent has, read once as a skill's brief opens (its "On N of M" counts them). */
function useHeldSkills() {
  const held = useStore((s) => s.skills);
  useEffect(() => {
    let alive = true;
    rpc('skills.list', {}).then((list) => { if (alive) setState({ skills: list }); }, () => undefined);
    return () => { alive = false; };
  }, []);
  return held;
}

function SkillControl({ b }: { b: SkillBrief }) {
  const held = useHeldSkills();
  return <SkillAction name={b.id} title={b.title} source={{ kind: 'catalogue', id: b.id }} held={held} removable />;
}

/**
 * The brief over a section: a dim layer over the list (a click on it closes), and the panel at the section's end
 * (the right in English, the left in Arabic). Rendered inside the section's `relative` frame.
 */
export function BriefPanel({ briefs }: { briefs: Briefs }) {
  const t = useT();
  const lang = useLocale() === 'ar' ? 'ar' : 'en';
  const c = useMemo(() => bundledCatalogue(), []);
  const top = briefs.top!;
  const agent = top.kind === 'skill' ? undefined : agentBrief(c, top.kind, top.id, lang);
  const skill = top.kind === 'skill' ? skillBrief(c, top.id, lang) : undefined;
  const panel = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const close = useRef(briefs.close);
  close.current = briefs.close;

  // Escape on the document: before the Marketplace dialog's own (on the window), unless a dialog over it has the focus
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!briefEscapes(e, panel.current, document.activeElement)) return;
      e.preventDefault();
      close.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // the focus goes into the panel as it opens and back to the row that opened it as it closes
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    return () => { if (prev?.isConnected) prev.focus(); };
  }, []);
  // another brief opened from this one starts at its top
  useEffect(() => { body.current?.scrollTo({ top: 0 }); }, [top.kind, top.id]);

  const name = agent?.name ?? skill?.title ?? '';
  const entryLang = agent?.lang ?? skill?.lang;
  const look = skill ? SHELF_LOOK[skill.shelf] : null;
  return (
    <div className="absolute inset-0 z-20">
      <div className="absolute inset-0 bg-[color-mix(in_srgb,var(--ab-fg)_6%,transparent)]" onMouseDown={briefs.close} aria-hidden />
      <aside
        ref={panel} role="dialog" aria-label={t('labib.market.brief.label', { name })} tabIndex={-1}
        className="absolute inset-y-0 end-0 flex w-[min(400px,100%)] animate-[pop-in_160ms_ease-out] flex-col border-s border-[var(--ab-hairline)] bg-[var(--ab-content)] shadow-[0_0_48px_-16px_rgba(0,0,0,0.35)] outline-none"
      >
        <div className="flex flex-col gap-3 px-6 pt-4 pb-3">
          {briefs.canGoBack ? <div><BackLink label={t('common.back')} onClick={briefs.back} /></div> : null}
          <div className="flex min-w-0 items-center gap-3">
            <span className="contents" lang={entryLang}>
              {agent ? <Faces faces={agent.faces} size={48} /> : look ? <SkillTile icon={look.icon} bg={look.bg} size={48} /> : null}
              <span className="min-w-0 flex-1">
                <h3 className="text-[18px] leading-tight font-semibold tracking-ui text-fg" dir="auto">{name}</h3>
                <p className="mt-0.5 text-ui text-muted">
                  {top.kind === 'team' ? t('labib.market.team') : top.kind === 'skill' ? t('labib.market.brief.skill') : t('labib.market.brief.agent')}
                  {' · '}{t('labib.market.by', { name: t('labib.market.labib') })}
                </p>
              </span>
            </span>
            <CloseButton onClose={briefs.close} className="-me-2 self-start" />
          </div>
          <div className="flex">
            {agent ? <AgentAction row={{ kind: agent.kind, id: agent.id, name: agent.name }} /> : skill ? <SkillControl key={skill.id} b={skill} /> : null}
          </div>
        </div>
        <div ref={body} className="min-h-0 flex-1 overflow-y-auto border-t border-[var(--ab-hairline)] px-6 pt-4 pb-6 [scrollbar-gutter:stable]" lang={entryLang}>
          {agent ? <AgentBody b={agent} onOpen={briefs.push} /> : skill ? <SkillBody b={skill} onOpen={briefs.push} /> : null}
        </div>
      </aside>
    </div>
  );
}

/** The classes a section's frame takes so a brief can sit over it. */
export const BRIEF_FRAME = 'relative flex min-h-0 flex-1 flex-col';
