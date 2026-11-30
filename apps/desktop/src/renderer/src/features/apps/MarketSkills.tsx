/**
 * LABIB: the Marketplace's Skills (the owner's design, 2026-11-30). All / Verified / Public; a search that also takes a
 * skill's GitHub link (the folder's SKILL.md is read from GitHub's raw files, then given to the agents picked); Create
 * skill (the skill editor, for an agent picked from a menu); the person's own skills, one row per name with "On N of M"
 * (which of their agents have it, each switched on or off in place); then Labib's catalogue on shelves, each with Add
 * (pick the agents that get it).
 *
 * A skill is a SKILL.md in an agent's folder (`skills.save` / `skills.delete`, as the bot wizard and hiring write them).
 * Switching one on for another agent copies its text there; switching it off removes that agent's copy. A skill records
 * no catalogue version, so there is no Update.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bot as BotRecord, Skill } from '@appubot/protocol';
import { skillFromText, SKILL_NAME_RE } from '@labib/ui/BotWizard';
import {
  bundledCatalogue, catalogueSkillText, fetchSkillText, holders, linkFolderName, linkLabel, onShelves, ownedSkills, parseGitHubLink, passes,
  search, skillRows, type GitHubLink, type MarketFilter, type OwnedSkill, type Shelf as ShelfId, type SkillRow,
} from '@labib/ui/market';
import {
  BarChart3, BookOpen, Code, FileText, GraduationCap, Plus, Sparkles, Target, User, CircleCheck, type LucideIcon,
} from '../../components/ui/icons';
import { BotAvatar, Button, Icon, Menu, Popover, Spinner, Switch, cn } from '../../components/ui';
import { errorMessage, rpc } from '../../lib/gateway';
import { useLocale, useT } from '../../lib/i18n';
import { pushToast, setState, ui, upsertBy, useStore } from '../../lib/store';
import { skillKey } from '../skills/SkillsPanel';
import { AddPill, BackLink, COLUMNS, FilterTabs, LIST, MarketRow, MarketSearch, PaneHead, PILL, Quiet, SCROLLER, SeeAll, Shelf, TOP } from './marketKit';

const SHELF_ROWS = 6;
const OWN_ROWS = 6;

/** A shelf's colour and mark, so a skill's tile says what kind of work it is at a glance. */
const SHELF_LOOK: Record<ShelfId, { icon: LucideIcon; bg: string }> = {
  productivity: { icon: CircleCheck, bg: '#c96a2b' },
  writing: { icon: FileText, bg: '#6a4fb3' },
  code: { icon: Code, bg: '#2f6fd1' },
  research: { icon: BarChart3, bg: '#1f8a7a' },
  business: { icon: Target, bg: '#c0447a' },
  personal: { icon: User, bg: '#4f8a2e' },
  other: { icon: BookOpen, bg: '#6b7280' },
};

function SkillTile({ icon, bg }: { icon: LucideIcon; bg?: string }) {
  return (
    <span
      aria-hidden
      className={cn('squircle flex size-10 shrink-0 items-center justify-center rounded-[10px]', bg ? 'text-white' : 'bg-surface-2 text-fg-2 shadow-[inset_0_0_0_1px_var(--ab-hairline)]')}
      style={bg ? { background: bg } : undefined}
    >
      <Icon icon={icon} size={18} />
    </span>
  );
}

/** Where a skill's text comes from when it is switched on for another agent. */
type TextSource = { kind: 'catalogue'; id: string } | { kind: 'held'; name: string } | { kind: 'given'; name: string; description: string; body: string };

/** The text to write: the catalogue's, a copy of an agent's that has it, or what was read from a link. */
async function textOf(src: TextSource, lang: 'en' | 'ar', from: string | undefined): Promise<{ name: string; description: string; body: string }> {
  if (src.kind === 'catalogue') return catalogueSkillText(bundledCatalogue(), src.id, lang);
  if (src.kind === 'given') return src;
  if (!from) throw new Error('no agent has it');
  const k = await rpc('skills.get', { botId: from, name: src.name });
  return { name: k.name, description: k.description, body: k.body ?? '' };
}

/**
 * The agents that have a skill, each with a switch: on writes the skill into that agent's folder, off removes it there
 * (the last copy of a skill not from the catalogue asks first: nothing else has its text).
 */
function AgentPicker({ name, title, source, held, anchor, open, onClose, removable }: {
  name: string; title: string; source: TextSource; held: readonly Skill[]; anchor: React.RefObject<HTMLElement | null>; open: boolean; onClose: () => void;
  /** the last copy may go without asking (the catalogue still has it) */
  removable: boolean;
}) {
  const t = useT();
  const lang = useLocale() === 'ar' ? 'ar' : 'en';
  const bots = useStore((s) => s.bots);
  const have = holders(held, name);
  const [busy, setBusy] = useState<string | null>(null);

  const failed = (bot: BotRecord, e: unknown) => pushToast({ level: 'error', title: t('labib.market.skills.failed', { name: title, bot: bot.name, error: errorMessage(e) }) });

  const turnOn = async (bot: BotRecord) => {
    setBusy(bot.id);
    try {
      const text = await textOf(source, lang, [...have][0]);
      const saved = await rpc('skills.save', { botId: bot.id, name: text.name, description: text.description, body: text.body });
      setState((s) => ({ skills: upsertBy(s.skills, saved, skillKey) }));
    } catch (e) { failed(bot, e); }
    setBusy(null);
  };
  const remove = async (bot: BotRecord) => {
    setBusy(bot.id);
    try {
      await rpc('skills.delete', { botId: bot.id, name });
      setState((s) => ({ skills: s.skills.filter((k) => !(k.name === name && k.botId === bot.id)) }));
    } catch (e) { failed(bot, e); }
    setBusy(null);
  };
  const turnOff = (bot: BotRecord) => {
    if (have.size > 1 || removable) { void remove(bot); return; }
    onClose();
    ui.openModal({
      kind: 'confirm', danger: true, title: t('labib.market.skills.lastTitle', { name: title }), body: t('labib.market.skills.lastBody', { bot: bot.name }),
      confirmLabel: t('labib.market.skills.remove'), onConfirm: () => remove(bot),
    });
  };

  return (
    <Popover open={open} onClose={onClose} anchor={anchor} align="end" label={t('labib.market.skills.pick', { name: title })} className="squircle w-[300px] rounded-card">
      <div className="px-3 pt-3 pb-1">
        <p className="text-copy font-semibold text-fg" dir="auto">{t('labib.market.skills.pick', { name: title })}</p>
        <p className="mt-0.5 text-ui leading-snug text-muted">{bots.length ? t('labib.market.skills.pickHint') : t('labib.market.skills.noAgents')}</p>
      </div>
      <ul className="max-h-[320px] overflow-y-auto px-1.5 pb-1.5">
        {bots.map((b) => {
          const on = have.has(b.id);
          return (
            <li key={b.id} className="flex h-10 items-center gap-2.5 rounded-control px-1.5">
              <BotAvatar bot={b} size={26} />
              <span className="min-w-0 flex-1 truncate text-copy text-fg" dir="auto">{b.name}</span>
              {busy === b.id ? <Spinner size={14} className="text-muted" /> : null}
              <Switch checked={on} disabled={busy !== null} label={b.name} onChange={(v) => { if (v) void turnOn(b); else turnOff(b); }} />
            </li>
          );
        })}
      </ul>
    </Popover>
  );
}

/** "On 1 of 3" with the faces of the agents that have it, or + Add when none does: either opens the picker. */
function SkillAction({ name, title, source, held, removable }: { name: string; title: string; source: TextSource; held: readonly Skill[]; removable: boolean }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const have = holders(held, name);
  const faces = bots.filter((b) => have.has(b.id)).slice(0, 3);
  return (
    <span ref={anchor} className="inline-flex shrink-0">
      {have.size ? (
        <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn(PILL, 'bg-transparent ps-2 pe-2.5 font-medium hover:bg-surface-2')}>
          <span className="flex -space-x-1.5 rtl:space-x-reverse">{faces.map((b) => <BotAvatar key={b.id} bot={b} size={18} />)}</span>
          <span className="tabular-nums">{t('labib.market.skills.on', { count: have.size, total: bots.length })}</span>
        </button>
      ) : (
        <AddPill label={t('labib.market.add')} onClick={() => setOpen((v) => !v)} />
      )}
      <AgentPicker name={name} title={title} source={source} held={held} anchor={anchor} open={open} onClose={() => setOpen(false)} removable={removable} />
    </span>
  );
}

function OwnSkillLine({ row, held }: { row: OwnedSkill; held: readonly Skill[] }) {
  const t = useT();
  const shelf = useMemo(() => skillRows(bundledCatalogue(), 'en').find((r) => r.id === row.name)?.shelf, [row.name]);
  const look = row.origin === 'catalogue' && shelf ? SHELF_LOOK[shelf] : null;
  return (
    <MarketRow
      picture={look ? <SkillTile icon={look.icon} bg={look.bg} /> : <SkillTile icon={row.origin === 'taught' ? GraduationCap : Sparkles} />}
      title={row.title} line={t(`labib.market.skills.origin.${row.origin}`)}
      action={<SkillAction name={row.name} title={row.title} source={row.origin === 'catalogue' ? { kind: 'catalogue', id: row.name } : { kind: 'held', name: row.name }} held={held} removable={row.origin === 'catalogue'} />}
    />
  );
}

function CatalogueSkillLine({ row, held }: { row: SkillRow; held: readonly Skill[] }) {
  const look = SHELF_LOOK[row.shelf];
  return (
    <MarketRow
      lang={row.lang} picture={<SkillTile icon={look.icon} bg={look.bg} />} title={row.title} line={row.description}
      action={<SkillAction name={row.id} title={row.title} source={{ kind: 'catalogue', id: row.id }} held={held} removable />}
    />
  );
}

type Read = { link: GitHubLink; state: 'reading' } | { link: GitHubLink; state: 'ready'; name: string; description: string; body: string } | { link: GitHubLink; state: 'failed'; why: string };

/** A pasted GitHub link: the skill read from it, ready to give to agents, or why it can't be. */
function useLinkedSkill(query: string): Read | null {
  const t = useT();
  const link = useMemo(() => parseGitHubLink(query), [query]);
  const [read, setRead] = useState<Read | null>(null);
  const key = link ? JSON.stringify(link) : '';
  useEffect(() => {
    if (!link) { setRead(null); return; }
    let alive = true;
    setRead({ link, state: 'reading' });
    const id = setTimeout(() => {
      fetchSkillText(link).then((text) => {
        if (!alive) return;
        const k = skillFromText(text, linkFolderName(link), linkLabel(link));
        if (!k.body.trim()) setRead({ link, state: 'failed', why: t('labib.market.skills.githubEmpty') });
        else if (!SKILL_NAME_RE.test(k.name)) setRead({ link, state: 'failed', why: t('labib.market.skills.githubNoName') });
        else setRead({ link, state: 'ready', name: k.name, description: k.description, body: k.body });
      }, (e: unknown) => {
        if (!alive) return;
        const m = e instanceof Error ? e.message : String(e);
        setRead({
          link, state: 'failed',
          why: m === 'notFound' ? t('labib.market.skills.githubNotFound') : m === 'tooBig' ? t('labib.market.skills.githubTooBig')
            : e instanceof TypeError ? t('labib.market.skills.githubOffline') : t('labib.market.skills.githubFailed', { error: m }),
        });
      });
    }, 300);
    return () => { alive = false; clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return read;
}

function FromGitHub({ read, held }: { read: Read; held: readonly Skill[] }) {
  const t = useT();
  const label = linkLabel(read.link);
  return (
    <Shelf title={t('labib.market.skills.github')}>
      {read.state === 'reading' ? (
        <p className="flex items-center gap-2 py-3 text-copy text-muted"><Spinner size={14} />{t('labib.market.skills.githubReading', { link: label })}</p>
      ) : read.state === 'failed' ? (
        <p className="selectable py-3 text-copy leading-snug text-danger">{read.why}</p>
      ) : (
        <div className={COLUMNS}>
          {holders(held, read.name).size ? <p className="col-span-full pb-1 text-ui leading-snug text-warning">{t('labib.market.skills.githubSame', { name: read.name })}</p> : null}
          <MarketRow
            picture={<SkillTile icon={Code} />} title={read.name} line={read.description || t('labib.market.skills.githubFrom', { link: label })}
            action={<SkillAction name={read.name} title={read.name} source={{ kind: 'given', name: read.name, description: read.description, body: read.body }} held={held} removable />}
          />
        </div>
      )}
    </Shelf>
  );
}

/** Create skill: the skill editor, for the agent picked here. */
function CreateSkill() {
  const t = useT();
  const bots = useStore((s) => s.bots);
  return (
    <Menu
      scrollAfter={9}
      items={bots.map((b) => ({ label: t('labib.market.skills.createFor', { name: b.name }), leading: <BotAvatar bot={b} size={18} />, onSelect: () => ui.openModal({ kind: 'skill', botId: b.id }) }))}
      trigger={(p) => <Button {...p} variant="secondary" icon={Plus} disabled={!bots.length}>{t('labib.market.skills.create')}</Button>}
    />
  );
}

export function MarketSkills() {
  const t = useT();
  const lang = useLocale() === 'ar' ? 'ar' : 'en';
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const all = useMemo(() => skillRows(catalogue, lang), [catalogue, lang]);
  const bots = useStore((s) => s.bots);
  const held = useStore((s) => s.skills);
  const [filter, setFilter] = useState<MarketFilter>('all');
  const [query, setQuery] = useState('');
  const [shelf, setShelf] = useState<ShelfId | 'yours' | null>(null);
  const linked = useLinkedSkill(query);

  // every agent's skills, read again as the section opens (the window keeps them live after that)
  useEffect(() => {
    let alive = true;
    rpc('skills.list', {}).then((list) => { if (alive) setState({ skills: list }); }, () => undefined);
    return () => { alive = false; };
  }, []);

  const q = linked ? '' : query.trim();
  const own = useMemo(() => search(
    ownedSkills(held, bots, catalogue, lang)
      .filter((r) => filter === 'all' || (filter === 'verified' && r.origin === 'catalogue'))
      .map((r) => ({ ...r, hay: `${r.name} ${r.title} ${r.description}`.toLowerCase() })),
    q,
  ), [held, bots, catalogue, lang, filter, q]);
  const rows = useMemo(() => search(all.filter((r) => passes(filter, r.by)), q), [all, filter, q]);
  const shelves = useMemo(() => onShelves(rows), [rows]);
  const shelfName = (id: ShelfId): string => t(`labib.market.shelf.${id}`);

  let body;
  if (linked) {
    body = <FromGitHub read={linked} held={held} />;
  } else if (shelf === 'yours') {
    body = (
      <Shelf title={t('labib.market.skills.yours')} count={own.length}>
        <div className={COLUMNS}>{own.map((r) => <OwnSkillLine key={r.name} row={r} held={held} />)}</div>
      </Shelf>
    );
  } else if (shelf) {
    const one = shelves.find((s) => s.shelf === shelf);
    body = (
      <Shelf title={shelfName(shelf)} count={one?.rows.length ?? 0}>
        <div className={COLUMNS}>{(one?.rows ?? []).map((r) => <CatalogueSkillLine key={r.id} row={r} held={held} />)}</div>
      </Shelf>
    );
  } else if (filter === 'public') {
    body = <Quiet>{t('labib.market.skills.publicEmpty')}</Quiet>;
  } else if (!rows.length && !own.length) {
    body = <Quiet>{t('labib.market.noMatch', { query: q })}</Quiet>;
  } else {
    body = (
      <>
        {own.length ? (
          <Shelf title={t('labib.market.skills.yours')} count={own.length} action={own.length > OWN_ROWS ? <SeeAll onClick={() => setShelf('yours')} /> : null}>
            <div className={COLUMNS}>{own.slice(0, OWN_ROWS).map((r) => <OwnSkillLine key={r.name} row={r} held={held} />)}</div>
          </Shelf>
        ) : null}
        {shelves.map((s) => (
          <Shelf key={s.shelf} title={shelfName(s.shelf)} count={s.rows.length} action={s.rows.length > SHELF_ROWS ? <SeeAll onClick={() => setShelf(s.shelf)} /> : null}>
            <div className={COLUMNS}>{s.rows.slice(0, SHELF_ROWS).map((r) => <CatalogueSkillLine key={r.id} row={r} held={held} />)}</div>
          </Shelf>
        ))}
      </>
    );
  }

  return (
    <div className={SCROLLER}>
      <div className={cn(TOP, 'flex flex-col gap-4 pb-2')}>
        <PaneHead title={t('labib.market.nav.skills')} subtitle={t('labib.market.skills.subtitle')} action={<FilterTabs value={filter} onChange={(f) => { setFilter(f); setShelf(null); }} />} />
        <div className="flex items-center gap-2">
          <MarketSearch value={query} busy={linked?.state === 'reading'} placeholder={t('labib.market.skills.search')} onChange={(v) => { setQuery(v); setShelf(null); }} />
          <CreateSkill />
        </div>
        {shelf ? <div><BackLink label={t('labib.market.nav.skills')} onClick={() => setShelf(null)} /></div> : null}
      </div>
      <div className={cn(LIST, 'pt-2')}>{body}</div>
    </div>
  );
}
