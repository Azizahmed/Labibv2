// Settings › Storage (after T3 Code's): how much room AppuBot takes on this computer (one figure, a bar split into its
// parts and a row a part: `SpaceHead`, `PartRow`), and how long it keeps chat
// files and its own logs (`settings.storage`; core `StorageService` deletes what's older, `storage.clean` at once).
// A row opens what its part holds in place (`StorageList`), to pick and delete there.
import { Fragment, useEffect, useId, useState } from 'react';
import { bytes } from '@appubot/chat-core';
import { agoWords, iso, showInWords } from '@labib/ui/appWords'; // LABIB: the page in the interface's language
import { t, tn } from '../../../lib/i18n';
import type { DiskInfo, Settings, StorageItem, StoragePartId, StorageSummary } from '@appubot/protocol';
import { Button, Icon, Select, cn } from '../../../components/ui';
import { AlertTriangle, Bot, ChevronRight, Cloud, Eraser, FolderOpen, HardDrive, MessageSquare, Mic, Paperclip, ScrollText, Terminal, type IconComponent } from '../../../components/ui/icons';
import { RollingText } from '../../../components/rare/AnimatedCounter';
import { call } from '../../../lib/actions';
import { remember, useRemembered } from '../../../lib/remembered';
import { SHOW_IN_FOLDER } from '../../../lib/platform';
import { computerPhrase, useThisComputer } from '../../cloud/thisComputer';
import { useStore } from '../../../lib/store';
import { native } from '../../../lib/native';
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SectionLoading, SettingRow, SettingsGroup, updateSettings } from './shared';
import { StorageList } from './StorageList';

/** a part of what AppuBot keeps: the computer's own items, and what this Mac keeps of AppuBot computers */
type PartId = StorageItem['id'] | 'cloud' | 'threads' | 'caches' | 'sessions';
/** LABIB: the parts whose things can be picked and deleted in place (StorageList): the computer's own items, not
    Labib's extra rows (chats, caches, the agents' sessions) nor what this Mac keeps of Labib computers */
const pickable = (id: PartId): id is StoragePartId => id === 'files' || id === 'logs' || id === 'voice' || id === 'agents';
interface Part { id: PartId; bytes: number; count?: number; path?: string }

/**
 * Each part's words, icon and colour. The colour belongs to the part, never to its place in the list (a part that
 * shrinks keeps its own), in a fixed order of hues stepped for each theme and checked for colour-blind separation on
 * both card surfaces; names and amounts sit beside every colour, so none is read by colour alone.
 */
// LABIB: each part's words by key (labib.app.storage.part.<id> and its .desc), said when drawn
const PARTS: Record<PartId, { icon: IconComponent; fill: string }> = {
  files: { icon: Paperclip, fill: 'bg-[#2a78d6] dark:bg-[#3987e5]' },
  logs: { icon: ScrollText, fill: 'bg-[#eb6834] dark:bg-[#d95926]' },
  voice: { icon: Mic, fill: 'bg-[#1baf7a] dark:bg-[#199e70]' },
  agents: { icon: Bot, fill: 'bg-[#eda100] dark:bg-[#c98500]' },
  cloud: { icon: Cloud, fill: 'bg-[#e87ba4] dark:bg-[#d55181]' },
  threads: { icon: MessageSquare, fill: 'bg-[#6d5ce7] dark:bg-[#7c6ef0]' },
  caches: { icon: HardDrive, fill: 'bg-[#0e9aa7] dark:bg-[#19b2bf]' },
  sessions: { icon: Terminal, fill: 'bg-[#9b59b6] dark:bg-[#af7ac5]' },
};

const FILE_DAYS = [0, 30, 90, 180, 365];
const SESSION_DAYS = [0, 7, 14, 30, 90];
/** how much of each AppuBot computer's pages and files this Mac keeps to show them at once (`cloudCopyMb`) */
const CLOUD_COPY_MB = [250, 500, 1000, 2000, 5000];
const mbLabel = (mb: number): string => (mb >= 1000 ? `${mb / 1000} GB` : `${mb} MB`);
const LOG_DAYS = [7, 14, 30, 90];

// LABIB: the page's words in the interface's language (labib.app.storage.*)
const partTitle = (id: PartId): string => t(`labib.app.storage.part.${id}`);
const daysLabel = (d: number): string => (d === 0 ? t('labib.app.storage.forever') : d === 365 ? t('labib.app.storage.year') : tn('labib.app.storage.days', d));

function countText(part: Part): string {
  if (part.count === undefined) return '';
  const kind = part.id === 'files' ? 'files'
    : part.id === 'logs' ? 'logs'
      : part.id === 'threads' ? 'threads'
        : part.id === 'sessions' ? 'sessions'
          : 'items';
  return tn(`labib.app.storage.count.${kind}`, part.count);
}

/** a part's share of the whole, for people: "under 1%" for a sliver, never "0%" for something that is there */
function shareText(bytesOf: number, total: number): string {
  if (!total || !bytesOf) return '';
  const pct = (bytesOf / total) * 100;
  return pct < 1 ? t('labib.app.storage.under1') /* LABIB: in the interface's language */ : `${Math.round(pct)}%`;
}

/**
 * How much AppuBot keeps, as one figure and one bar split into its parts, the biggest first. The bar is the whole
 * (8px, round ends, a 2px gap of the card between parts, a sliver still wide enough to see); it grows in once.
 * Pointing at a part, in the bar or in its row, dims the others.
 */
function SpaceHead({ parts, total, where, cleanedAt, freedBytes, hot, onHot }: {
  parts: Part[]; total: number; where: string; cleanedAt?: number; freedBytes?: number; hot: PartId | null; onHot: (id: PartId | null) => void;
}) {
  const [grown, setGrown] = useState(false);
  useEffect(() => { const f = requestAnimationFrame(() => setGrown(true)); return () => cancelAnimationFrame(f); }, []);
  const shown = parts.filter((p) => p.bytes > 0);
  const [amount = '0', unit = 'B'] = (bytes(total) || '0 B').split(' ');
  const label = shown.map((p) => `${partTitle(p.id)}: ${bytes(p.bytes)}, ${shareText(p.bytes, total)}`).join('; '); // LABIB
  return (
    <div className={cn(SETTINGS_ROW, 'flex flex-col gap-3.5 pt-4 pb-4')}>
      <div className="flex items-end justify-between gap-6">
        <div className="min-w-0">
          {/* the figure rolls when a clean-up changes it; its unit stands beside it (rolled as one text the space between went) */}
          {/* LABIB: the figure and its unit in their own order ("1.6 GB"), on the side the page starts */}
          <div dir="ltr" className="flex w-fit items-baseline gap-1.5 text-heading leading-none font-semibold tracking-ui text-fg tabular-nums">
            <RollingText text={amount} />
            {unit ? <span className="text-title font-medium text-fg-2">{unit}</span> : null}
          </div>
          <p className="mt-1.5 text-ui text-muted">{t('labib.app.storage.on', { where }) /* LABIB: in the interface's language */}</p>
        </div>
        {cleanedAt ? (
          <p className="shrink-0 text-note text-muted">
            {/* LABIB: in the interface's language */}
            {t('labib.app.storage.cleaned', { ago: agoWords(cleanedAt) })}{freedBytes ? t('labib.app.storage.freed', { size: bytes(freedBytes) }) : ''}
          </p>
        ) : null}
      </div>
      <div role="img" aria-label={label || t('labib.app.storage.nothing') /* LABIB: in the interface's language */} className="flex h-2 w-full gap-[2px]" onMouseLeave={() => onHot(null)}>
        {shown.length ? shown.map((p) => (
          <span
            key={p.id}
            onMouseEnter={() => onHot(p.id)}
            className={cn('h-full min-w-1 rounded-full transition-[flex-grow,opacity] duration-700 ease-rare motion-reduce:transition-none', PARTS[p.id].fill, hot && hot !== p.id && 'opacity-30')}
            style={{ flexGrow: grown ? p.bytes : 0, flexBasis: 0 }}
          />
        )) : <span className="h-full w-full rounded-full bg-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)]" />}
      </div>
    </div>
  );
}

/**
 * One part: its colour and icon, what it is, how much, its share, and where it is on this computer. A part with things
 * to pick (all but the AppuBot computers' copies) opens them under it.
 */
function PartRow({ part, total, hot, onHot, open, listId, onToggle }: {
  part: Part; total: number; hot: PartId | null; onHot: (id: PartId | null) => void; open: boolean; listId: string; onToggle?: () => void;
}) {
  // a remote computer's folders can't be shown in this Mac's Finder
  const { remote } = useThisComputer();
  const { icon, fill } = PARTS[part.id];
  const title = partTitle(part.id); // LABIB: in the interface's language
  const description = t(`labib.app.storage.part.${part.id}.desc`);
  const second = [countText(part), shareText(part.bytes, total)].filter(Boolean).join(' · ');
  const body = (
    <>
      {/* the part's colour as a tile behind its icon: the same colour as its stretch of the bar */}
      <span className={cn('ab-pill squircle grid size-8 shrink-0 place-items-center rounded-control text-white', fill)}>
        <Icon icon={icon} size={16} />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <h3 className={SETTINGS_ROW_TITLE}>{title}</h3>
        <p className={SETTINGS_ROW_DESCRIPTION}>{description}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end">
        {/* LABIB: "973 MB" in its own order */}
        <span dir="ltr" className="text-copy font-medium text-fg tabular-nums">{bytes(part.bytes) || '0 B'}</span>
        {second ? <span className="text-note text-muted tabular-nums">{second}</span> : null}
      </div>
      {onToggle ? <Icon icon={ChevronRight} size={14} className={cn('shrink-0 text-muted transition-transform duration-150 motion-reduce:transition-none', open && 'rotate-90')} /> : null}
    </>
  );
  return (
    <div
      onMouseEnter={() => onHot(part.id)} onMouseLeave={() => onHot(null)}
      onClick={onToggle}
      className={cn(
        SETTINGS_ROW, 'flex items-center gap-3.5 transition-opacity duration-200', hot && hot !== part.id && 'opacity-45',
        onToggle && 'cursor-pointer hover:bg-[color-mix(in_srgb,var(--ab-fg)_3%,transparent)] ab-within data-focus-visible:bg-[color-mix(in_srgb,var(--ab-fg)_3%,transparent)]',
      )}
    >
      {onToggle ? (
        <button type="button" aria-expanded={open} aria-controls={open ? listId : undefined} className="flex min-w-0 flex-1 items-center gap-3.5 text-start outline-none">{body}</button>
      ) : body}
      {remote || !part.path || part.id === 'cloud' ? null : (
        <Button size="xs" variant="ghost" icon={FolderOpen} className="text-muted" onClick={(e) => { e.stopPropagation(); void native().showInFolder(part.path!); }}>{showInWords(SHOW_IN_FOLDER) /* LABIB: in the interface's language */}</Button>
      )}
    </div>
  );
}

function DiskPressureBanner({ disk, cleaning, onClean }: { disk: DiskInfo; cleaning: boolean; onClean: () => void }) {
  if (disk.pressure === 'normal') return null;
  const critical = disk.pressure === 'critical';
  return (
    <div
      role={critical ? 'alert' : 'status'}
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-card border px-4 py-3 text-start',
        critical
          ? 'border-danger/35 bg-danger/10 text-fg'
          : 'border-[#eda100]/40 bg-[#eda100]/10 text-fg',
      )}
    >
      <span className={cn('grid size-8 shrink-0 place-items-center rounded-control', critical ? 'bg-danger/15 text-danger' : 'bg-[#eda100]/20 text-[#b87a00] dark:text-[#f2b632]')}>
        <Icon icon={AlertTriangle} size={16} />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-copy font-medium text-fg">
          {t(critical ? 'labib.app.storage.diskCriticalTitle' : 'labib.app.storage.diskHighTitle')}
        </p>
        <p className="text-note text-fg-2">
          {t('labib.app.storage.diskDesc', {
            used: iso(`${Math.round(disk.usedPct)}%`),
            free: iso(bytes(disk.freeBytes) || '0 B'),
            total: iso(bytes(disk.totalBytes) || '0 B'),
          })}
        </p>
      </div>
      <Button size="xs" variant={critical ? 'danger' : 'secondary'} icon={Eraser} loading={cleaning} onClick={onClean} className="ms-auto shrink-0">
        {t('labib.app.storage.cleanNow')}
      </Button>
    </div>
  );
}

export function StorageSection() {
  const settings = useStore((s) => s.settings);
  const [cleaning, setCleaning] = useState(false);
  // the part pointed at, in the bar or its row: the others dim
  const [hot, setHot] = useState<PartId | null>(null);
  // the part whose things are open under its row
  const [open, setOpen] = useState<PartId | null>(null);
  const listId = useId();
  // the last measure shows at once (lib/remembered.ts, per computer), measured again behind it
  const { data: summary, reload: load } = useRemembered<StorageSummary>('storage', () =>
    call('storage.summary', {}, { errorTitle: t('labib.app.storage.measureFailed') /* LABIB: in the interface's language */, timeoutMs: 60_000 }));

  const storage: Settings['storage'] | undefined = settings?.storage;
  const set = (patch: Partial<Settings['storage']>) => {
    if (!storage) return;
    // a shorter keep deletes at once (core), so the sizes are measured again after it
    void updateSettings({ storage: { ...storage, ...patch } }).then(() => setTimeout(() => void load(), 1500));
  };
  const clean = async () => {
    setCleaning(true);
    const res = await call('storage.clean', {}, { errorTitle: t('labib.app.storage.cleanFailed') /* LABIB: in the interface's language */, timeoutMs: 120_000 });
    setCleaning(false);
    if (res) remember('storage', res);
  };

  const computer = useThisComputer();
  if (!summary || !storage) return <SectionLoading />;
  // every part, the biggest first: the bar and the rows under it in one order
  const parts: Part[] = [
    ...summary.items,
    ...(summary.threads ? [{ id: 'threads' as const, ...summary.threads }] : []),
    ...(summary.caches ? [{ id: 'caches' as const, ...summary.caches }] : []),
    ...(summary.sessions ? [{ id: 'sessions' as const, ...summary.sessions }] : []),
    ...(summary.cloudCopies ? [{ id: 'cloud' as const, ...summary.cloudCopies }] : []),
  ].sort((x, y) => y.bytes - x.bytes);
  const total = parts.reduce((n, i) => n + i.bytes, 0);
  return (
    <div className="space-y-6">
      {summary.disk ? <DiskPressureBanner disk={summary.disk} cleaning={cleaning} onClean={() => void clean()} /> : null}
      <SettingsGroup
        // LABIB: in the interface's language
        title={t('labib.app.storage.title')}
        action={<Button size="xs" variant="secondary" icon={Eraser} loading={cleaning} onClick={() => void clean()}>{t('labib.app.storage.cleanNow')}</Button>}
      >
        <SpaceHead parts={parts} total={total} where={computerPhrase(computer) /* LABIB: in the interface's language */} cleanedAt={summary.cleanedAt} freedBytes={summary.freedBytes} hot={hot} onHot={setHot} />
        {parts.map((part) => (
          <Fragment key={part.id}>
            <PartRow
              part={part} total={total} hot={hot} onHot={setHot} open={open === part.id} listId={`${listId}-${part.id}`}
              onToggle={pickable(part.id) ? () => setOpen((o) => (o === part.id ? null : part.id)) : undefined}
            />
            {open === part.id && pickable(part.id) ? <StorageList part={part.id} id={`${listId}-${part.id}`} /> : null}
          </Fragment>
        ))}
      </SettingsGroup>
      {/* LABIB: in the interface's language */}
      <SettingsGroup title={t('labib.app.storage.keep')}>
        <SettingRow
          title={t('labib.app.storage.keepFiles')}
          description={t('labib.app.storage.keepFilesDesc')}
        >
          <Select aria-label={t('labib.app.storage.keepFiles')} fit value={storage.filesDays} onChange={(e) => set({ filesDays: Number(e.target.value) })}>
            {FILE_DAYS.map((d) => <option key={d} value={d}>{daysLabel(d)}</option>)}
          </Select>
        </SettingRow>
        <SettingRow title={t('labib.app.storage.keepLogs')} description={t('labib.app.storage.keepLogsDesc')}>
          <Select aria-label={t('labib.app.storage.keepLogs')} fit value={storage.logsDays} onChange={(e) => set({ logsDays: Number(e.target.value) })}>
            {LOG_DAYS.map((d) => <option key={d} value={d}>{daysLabel(d)}</option>)}
          </Select>
        </SettingRow>
        {storage.sessionDays !== undefined ? (
          <SettingRow title={t('labib.app.storage.keepSessions')} description={t('labib.app.storage.keepSessionsDesc')}>
            <Select aria-label={t('labib.app.storage.keepSessions')} fit value={storage.sessionDays} onChange={(e) => set({ sessionDays: Number(e.target.value) })}>
              {[...new Set([...SESSION_DAYS, storage.sessionDays])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{daysLabel(d)}</option>)}
            </Select>
          </SettingRow>
        ) : null}
        {/* what this Mac keeps of AppuBot computers: only this Mac has such copies (a core from before has no setting) */}
        {!computer.remote && storage.cloudCopyMb !== undefined ? (
          <SettingRow
            // LABIB: in the interface's language
            title={t('labib.app.storage.keepCloud')}
            description={t('labib.app.storage.keepCloudDesc')}
          >
            <Select aria-label={t('labib.app.storage.keepCloud')} fit value={storage.cloudCopyMb} onChange={(e) => set({ cloudCopyMb: Number(e.target.value) })}>
              {[...new Set([...CLOUD_COPY_MB, storage.cloudCopyMb])].sort((a, b) => a - b).map((mb) => <option key={mb} value={mb}>{mbLabel(mb)}</option>)}
            </Select>
          </SettingRow>
        ) : null}
      </SettingsGroup>
    </div>
  );
}
