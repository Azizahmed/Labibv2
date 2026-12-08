/**
 * LABIB: the Marketplace's Skills (the owner's design, 2026-11-30). All / Verified / Public; a search that also takes a
 * skill's GitHub link (the folder's SKILL.md is read from GitHub's raw files, then given to the agents picked); Create
 * skill (the skill editor, for an agent picked from a menu); Upload skill (a SKILL.md or a .skill package, MarketUpload.tsx); the person's own skills, one row per name with "On N of M"
 * (which of their agents have it, each switched on or off in place); then Labib's catalogue on shelves, each with Add
 * (pick the agents that get it). Pressing a catalogue skill opens its brief beside the list (MarketBrief.tsx).
 *
 * A skill is a SKILL.md in an agent's folder (`skills.save` / `skills.delete`, as the bot wizard and hiring write them).
 * Switching one on for another agent copies its text there; switching it off removes that agent's copy. A skill records
 * no catalogue version, so there is no Update.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Skill } from '@appubot/protocol';
import { skillFromText, SKILL_NAME_RE } from '@labib/ui/BotWizard';
import {
  bundledCatalogue, fetchSkillText, holders, linkFolderName, linkLabel, onShelves, ownedSkills, parseGitHubLink, passes,
  search, skillRows, type GitHubLink, type MarketFilter, type OwnedSkill, type Shelf as ShelfId, type SkillRow,
} from '@labib/ui/market';
import { Code, GraduationCap, Plus, Sparkles } from '../../components/ui/icons';
import { BotAvatar, Button, Menu, Spinner, cn } from '../../components/ui';
import { rpc } from '../../lib/gateway';
import { useLocale, useT } from '../../lib/i18n';
import { setState, ui, useStore } from '../../lib/store';
import { BackLink, COLUMNS, FilterTabs, LIST, MarketRow, MarketSearch, PaneHead, Quiet, SCROLLER, SeeAll, Shelf, TOP } from './marketKit';
import { BRIEF_FRAME, BriefPanel, useBriefs, type BriefTarget } from './MarketBrief';
import { SHELF_LOOK, SkillAction, SkillTile } from './marketSkillKit';
import { UploadSkillButton, UploadedSkill, type Uploaded } from './MarketUpload'; // wave 4: Upload skill

const SHELF_ROWS = 6;
const OWN_ROWS = 6;

/** A row opens its brief; its Add / On N of M answers on its own. */
type Open = (b: BriefTarget) => void;

/** One of the person's skills; one from Labib's catalogue opens the catalogue's brief of it. */
function OwnSkillLine({ row, held, onOpen }: { row: OwnedSkill; held: readonly Skill[]; onOpen: Open }) {
  const t = useT();
  const shelf = useMemo(() => skillRows(bundledCatalogue(), 'en').find((r) => r.id === row.name)?.shelf, [row.name]);
  const look = row.origin === 'catalogue' && shelf ? SHELF_LOOK[shelf] : null;
  return (
    <MarketRow
      picture={look ? <SkillTile icon={look.icon} bg={look.bg} /> : <SkillTile icon={row.origin === 'taught' ? GraduationCap : Sparkles} />}
      title={row.title} line={t(`labib.market.skills.origin.${row.origin}`)}
      action={<SkillAction name={row.name} title={row.title} source={row.origin === 'catalogue' ? { kind: 'catalogue', id: row.name } : { kind: 'held', name: row.name }} held={held} removable={row.origin === 'catalogue'} />}
      onOpen={row.origin === 'catalogue' ? () => onOpen({ kind: 'skill', id: row.name }) : undefined} openLabel={t('labib.market.brief.open', { name: row.title })}
    />
  );
}

function CatalogueSkillLine({ row, held, onOpen }: { row: SkillRow; held: readonly Skill[]; onOpen: Open }) {
  const t = useT();
  const look = SHELF_LOOK[row.shelf];
  return (
    <MarketRow
      lang={row.lang} picture={<SkillTile icon={look.icon} bg={look.bg} />} title={row.title} line={row.description}
      action={<SkillAction name={row.id} title={row.title} source={{ kind: 'catalogue', id: row.id }} held={held} removable />}
      onOpen={() => onOpen({ kind: 'skill', id: row.id })} openLabel={t('labib.market.brief.open', { name: row.title })}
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
  const [uploaded, setUploaded] = useState<Uploaded | null>(null);
  const briefs = useBriefs();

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
        <div className={COLUMNS}>{own.map((r) => <OwnSkillLine key={r.name} row={r} held={held} onOpen={briefs.show} />)}</div>
      </Shelf>
    );
  } else if (shelf) {
    const one = shelves.find((s) => s.shelf === shelf);
    body = (
      <Shelf title={shelfName(shelf)} count={one?.rows.length ?? 0}>
        <div className={COLUMNS}>{(one?.rows ?? []).map((r) => <CatalogueSkillLine key={r.id} row={r} held={held} onOpen={briefs.show} />)}</div>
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
            <div className={COLUMNS}>{own.slice(0, OWN_ROWS).map((r) => <OwnSkillLine key={r.name} row={r} held={held} onOpen={briefs.show} />)}</div>
          </Shelf>
        ) : null}
        {shelves.map((s) => (
          <Shelf key={s.shelf} title={shelfName(s.shelf)} count={s.rows.length} action={s.rows.length > SHELF_ROWS ? <SeeAll onClick={() => setShelf(s.shelf)} /> : null}>
            <div className={COLUMNS}>{s.rows.slice(0, SHELF_ROWS).map((r) => <CatalogueSkillLine key={r.id} row={r} held={held} onOpen={briefs.show} />)}</div>
          </Shelf>
        ))}
      </>
    );
  }

  return (
    <div className={BRIEF_FRAME}>
      <div className={SCROLLER}>
        <div className={cn(TOP, 'flex flex-col gap-4 pb-2')}>
          <PaneHead title={t('labib.market.nav.skills')} subtitle={t('labib.market.skills.subtitle')} action={<FilterTabs value={filter} onChange={(f) => { setFilter(f); setShelf(null); }} />} />
          <div className="flex items-center gap-2">
            <MarketSearch value={query} busy={linked?.state === 'reading'} placeholder={t('labib.market.skills.search')} onChange={(v) => { setQuery(v); setShelf(null); }} />
            <CreateSkill />
            <UploadSkillButton onRead={(u) => { setUploaded(u); setShelf(null); }} />
          </div>
          {shelf ? <div><BackLink label={t('labib.market.nav.skills')} onClick={() => setShelf(null)} /></div> : null}
        </div>
        <div className={cn(LIST, 'pt-2')}>
          {uploaded ? <UploadedSkill up={uploaded} held={held} onClose={() => setUploaded(null)} /> : null}
          {body}
        </div>
      </div>
      {briefs.top ? <BriefPanel briefs={briefs} /> : null}
    </div>
  );
}
