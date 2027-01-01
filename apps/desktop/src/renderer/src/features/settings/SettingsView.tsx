import { heading as drawn } from '@labib/ui/kashida'; // LABIB: titles in the display face, with their مدة
import { t, useT } from '../../lib/i18n';
import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent, type RefObject } from 'react';
import { ChevronRight, X } from '../../components/ui/icons';
import { SettingsArrowLeft, SettingsSearch } from './settingsIcons'; // LABIB: the column's back control
import './settings.css';
import { Icon, Kbd, cn, isDialogOpen } from '../../components/ui';
import { useHotkey } from '../../lib/hooks';
import { ui, useStore, type SettingsSection } from '../../lib/store';
import { SHOW_COMPUTER_SETTINGS, keepAwakeTitle, openAtLoginTitle, settingAnchorId, transferTitle, settingsPage } from './nav';
// LABIB: Settings' four groups, every page listed under its group's heading (@labib/ui/settingsGroups, wave 3 #4)
// and About alone at the foot of the column, set apart (wave 5 #11)
import { SETTINGS_FOOT_PAGE, SETTINGS_GROUPS, settingsGroupLabel, settingsGroupOf, settingsGroupPages } from '@labib/ui/settingsGroups';
import { agentLimits } from '@appubot/chat-core'; // LABIB: Usage's dot while an agent's plan runs low
import { useWhatsNewUnseen } from '../whatsNew/WhatsNew'; // LABIB: About's dot after an update, for its What's new
import { searchSettings, settingRows, type SettingRow } from './settingsSearch';
import { Marked, PALETTE_ROW, PALETTE_ROW_ON, PaletteFooter } from '../../components/layout/PaletteRow';
import { shortcut } from '../../lib/platform';

type SettingResult = ReturnType<typeof searchSettings<SettingRow>>[number];
import { AboutSection } from './sections/About';
import { AppearanceSection } from './sections/Appearance';
import { KeyboardSection } from './sections/Keyboard';
import { PermissionsSection } from './sections/Permissions';
import { AppsSection } from './sections/Apps';
import { ChannelsSection } from './sections/Channels';
import { ComputerUseSection } from './sections/ComputerUse';
import { DevicesSection } from './sections/Devices';
import { GeneralSection } from './sections/General';
import { InstructionsSection } from './sections/Instructions';
import { usePermissionsNeeded } from './sections/Permissions';
import { ProvidersSection } from './sections/Providers';
import { VoiceSection } from './sections/Voice';
import { UsageSection } from './sections/Usage';
import { VaultSection } from './sections/Vault';
import { StorageSection } from './sections/Storage';
import { BackupsSection } from './sections/Backups';
import { ApiSection } from './sections/Api';
import { AccountSection } from './sections/Account';
import { BillingSection } from './sections/Billing';
import { TeamSection } from './sections/Team';
import { TransferSection } from './sections/Transfer';
import { ImportSection } from './sections/Import';
import { ComputerMenu } from '../cloud/ComputerMenu';
import { useCloudLink } from '../cloud/cloudClient';
import { useSync } from '../cloud/oneLabib'; // LABIB: one Labib on the person's computers
import { useMacName } from '../../lib/macName';
import { useCloudLacks } from '../cloud/useCloudLacks';
import { useCloud } from '../cloud/cloudAccount';
import { useTeamMember } from '../cloud/teamMember'; // LABIB
import { IS_WEB } from '../../lib/platform'; // LABIB
// LABIB: Settings › Workspace (@labib/ui/workspaces): its page, its heading and whether this computer has workspaces
import { WorkspaceSettingsSection, useWorkspaceSettingsShown } from '../workspaces/WorkspacesHost';
import { SharesSection } from './sections/Shares'; // LABIB: Settings › Shared pages (@labib/ui/shares)
import { FoldersSection } from './sections/Folders'; // LABIB: Settings › Agent capabilities › Folders (@labib/ui/folders)
import { PhotosSection } from './sections/Photos'; // LABIB: photos by API

/*
 * LABIB: whole file reworked (wave 3, #4, the owner's reference 2026-12-07). Settings is a page in the main area beside
 * the rail, no longer a sheet over the dimmed app: a column down the start side (the right in Arabic) holds the title,
 * the search (⌘F / Ctrl F, and "/"), the computer picker and every page under its group's heading, each with its icon
 * and a dot where there is something new; the page picked fills the other side, centred at a comfortable width, with
 * its title, its one line and its cards. Esc (once a field has let go) or the column's back control returns to where
 * the person was (settingsPlace.ts). settings.css holds its colours, LABIB: made of the theme's (packages/theme).
 */

const PAGES: Record<SettingsSection, ComponentType> = {
  general: GeneralSection,
  appearance: AppearanceSection,
  keyboard: KeyboardSection,
  providers: ProvidersSection,
  instructions: InstructionsSection,
  apps: AppsSection,
  devices: DevicesSection,
  computer: ComputerUseSection,
  channels: ChannelsSection,
  voice: VoiceSection,
  usage: UsageSection,
  vault: VaultSection,
  storage: StorageSection,
  backups: BackupsSection,
  api: ApiSection,
  about: AboutSection,
  permissions: PermissionsSection,
  account: AccountSection,
  billing: BillingSection,
  team: TeamSection,
  transfer: TransferSection,
  import: ImportSection,
  workspace: WorkspaceSettingsSection, // LABIB
  shares: SharesSection, // LABIB: the links bots shared on a cloud computer
  photos: PhotosSection, // LABIB: photos by API
  folders: FoldersSection, // LABIB: the folders agents may use on this computer
};

/*
 * The column's rows: at least 34px, a 16px icon and a 15px label in the text colour, 10px corners; a light fill under
 * the pointer, and the open page's the darker fill, in place.
 */
const NAV_ROW =
  'no-drag relative flex min-h-[34px] w-full min-w-0 items-center gap-2.5 rounded-[10px] px-2.5 py-1.5 text-start text-[15px] leading-5 text-fg select-none outline-none ' +
  'focus-visible:ring-2 focus-visible:ring-[var(--ab-ring)] focus-visible:ring-inset';
const NAV_ROW_IDLE = 'hover:bg-[var(--st-hover)] active:bg-[var(--st-selected)]';
const NAV_ROW_ACTIVE = 'bg-[var(--st-selected)]';

/** whether a page is listed here: shown, and Computer use only where it exists (a link to it still opens it) */
const listed = (id: SettingsSection, shown: (id: SettingsSection) => boolean): boolean => shown(id) && (id !== 'computer' || SHOW_COMPUTER_SETTINGS);

/**
 * LABIB: pages that need the app on this computer: a browser has no apps of it to let agents use, no agents to bring from
 * it and no window shortcuts of its own.
 */
const NOT_ON_WEB = new Set<SettingsSection>(['computer', 'transfer', 'keyboard']);
/** LABIB: what the team's computer refuses an employee: its copies, its keys for other programs, its photo service and its storage */
const NOT_A_MEMBERS = new Set<SettingsSection>(['backups', 'api', 'photos', 'storage']);

/** Which pages show here: Voice on a cloud computer only once it reads aloud, no Account/Billing without the account service, Team only on a team. */
function useShownPages(): (id: SettingsSection) => boolean {
  // the cloud computer hears nothing, but one that reads aloud (`VoiceStatus.speaks`) has its voice to pick; Permissions
  // stays there too, as this Mac's notifications alone (it is this Mac that shows them: sections/Permissions.tsx)
  const lacks = useCloudLacks();
  const speaks = useStore((s) => !!s.voice?.speaks);
  // Account and Billing need this Mac's AppuBot account service; Team shows only to people on a team
  const accountOff = useCloud((s) => s.supported === false);
  const onTeam = useCloud((s) => !!s.view?.signedIn && !!s.view.teams?.length);
  // Transfer brings bots from this Mac to the AppuBot computer on screen: only there (one way)
  const onCloud = useCloudLink((s) => s.computer === 'cloud');
  // LABIB: nothing to bring to their own cloud computer once it has the same agents (features/cloud/oneLabib.ts)
  const same = useSync((s) => !!s.status?.one);
  const ownCloud = useCloudLink((s) => s.computer === 'cloud' && !s.team);
  const member = useTeamMember(); // LABIB
  const workspaces = useWorkspaceSettingsShown(); // LABIB: the Workspace page only where this computer keeps workspaces
  return (id) => !(id === 'workspace' && !workspaces) && !(id === 'voice' && lacks.voice && !speaks)
    && !((id === 'account' || id === 'billing') && accountOff) && !(id === 'team' && !onTeam) && !(id === 'transfer' && (!onCloud || (same && ownCloud)))
    && !(id === 'shares' && !onCloud) // LABIB: share links are a cloud computer's alone
    && !(id === 'folders' && onCloud) // LABIB: and the folders agents may use are this computer's alone
    && !(IS_WEB && NOT_ON_WEB.has(id)) // LABIB: nothing of this computer's own in a browser
    && !(member && NOT_A_MEMBERS.has(id)); // LABIB: the company's, its managers' to change
}

/** LABIB: settings a page leaves out on the computer on screen, so the search does not send people to an empty place */
function useHiddenSettings(): Set<string> {
  const lacks = useCloudLacks();
  return new Set([...(lacks.power ? [keepAwakeTitle(), t('general.lid')] : []), ...(IS_WEB ? [openAtLoginTitle()] : [])].map(settingAnchorId));
}

/**
 * LABIB: the pages with something new on them, each marked by a dot in the column: Permissions while the system still has
 * to allow something (as before), About after an update until its What's new notes are seen, and Usage while an agent's
 * plan is running low or used up.
 */
function useNews(): (id: SettingsSection) => boolean {
  const permissions = usePermissionsNeeded();
  const whatsNew = useWhatsNewUnseen();
  const usage = useStore((s) => s.limits.some((l) => { const tone = agentLimits(l, Date.now())?.tone; return tone === 'low' || tone === 'out'; }));
  return (id) => (id === 'permissions' && permissions) || (id === 'about' && whatsNew) || (id === 'usage' && usage);
}

/** The column: the title and back, the search field, the computer picker, then every page under its group's heading. */
function SettingsNav({ query, setQuery, input, onSearchKey }: {
  query: string; setQuery: (q: string) => void;
  input: RefObject<HTMLInputElement | null>;
  onSearchKey: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const t = useT();
  const active = useStore((s) => s.settingsSection) ?? 'general';
  const shown = useShownPages();
  const news = useNews();
  const searching = query.trim().length > 0;
  const foot = SETTINGS_FOOT_PAGE as SettingsSection;
  const [unfolded, setUnfolded] = useState<boolean | null>(null); // LABIB: Advanced, as the person left it

  /** a page's row: its icon, its name and its dot, the open page's filled */
  const row = (id: SettingsSection) => {
    const page = settingsPage(id);
    const on = !searching && id === active;
    return (
      <button
        type="button"
        aria-current={on ? 'page' : undefined}
        data-settings-page={id}
        className={cn(NAV_ROW, on ? NAV_ROW_ACTIVE : NAV_ROW_IDLE)}
        onClick={() => { setQuery(''); ui.openSettings(id); }}
      >
        <Icon icon={page.icon} size={16} className="shrink-0 text-fg-2" />
        <span className="min-w-0 flex-1 truncate">{page.label}</span>
        {news(id) ? <span role="img" aria-label={t('labib.settings.news')} className="ms-auto size-2 shrink-0 rounded-full bg-attention" /> : null}
      </button>
    );
  };

  return (
    <nav aria-label={t('labib.settings.nav')} className="flex w-[264px] shrink-0 flex-col border-e border-[var(--st-divider)]">
      {/* the title, with the back control before it (to where the person was: settingsPlace.ts); the strip drags the window */}
      <div className="drag flex shrink-0 items-center gap-1.5 px-3 pt-4 pb-3">
        <button
          type="button"
          aria-label={t('labib.settings.back')}
          title={t('labib.settings.back')}
          onClick={ui.closeSettings}
          className="no-drag flex size-8 shrink-0 items-center justify-center rounded-[10px] text-muted outline-none hover:bg-[var(--st-hover)] hover:text-fg focus-visible:ring-2 focus-visible:ring-[var(--ab-ring)]"
        >
          <Icon icon={SettingsArrowLeft} size={17} className="rtl:-scale-x-100" />
        </button>
        <h1 className="lb-title min-w-0 truncate text-[25px] leading-8 text-fg" {...drawn(t('labib.settings.title'))} />
      </div>
      {/* the search field, always there ("like command K but for it"), a row's shape with a hairline round it */}
      <div className="shrink-0 px-3 pb-2">
        <label className="no-drag flex h-9 w-full items-center gap-2 rounded-[10px] px-2.5 text-[15px] text-muted shadow-[inset_0_0_0_1px_var(--st-field-edge)] hover:bg-[var(--st-hover)] focus-within:bg-[var(--st-hover)]">
          <Icon icon={SettingsSearch} size={16} className="shrink-0" />
          <input
            ref={input}
            type="search"
            dir="auto"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            placeholder={t('labib.settings.search')}
            aria-label={t('labib.settings.search')}
            role="combobox"
            aria-expanded={searching}
            aria-controls={RESULTS_ID}
            aria-autocomplete="list"
            className="min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none [text-align:start] placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
          />
          {searching ? (
            <button type="button" aria-label={t('settings.search.clear')} onMouseDown={(e) => e.preventDefault()} onClick={() => { setQuery(''); input.current?.focus(); }} className="ab-pill flex size-5 shrink-0 items-center justify-center rounded text-muted hover:text-fg">
              <Icon icon={X} size={12} />
            </button>
          ) : <Kbd className="bg-transparent shadow-[inset_0_0_0_1px_var(--st-field-edge)]"><bdi dir="ltr">{shortcut('F')}</bdi></Kbd>}
        </label>
      </div>
      <div className="no-drag min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 pb-4">
        {/* whose settings these are: this Mac, the person's cloud computer or a team's (nothing where there is only this one) */}
        <div className="pb-1 empty:hidden"><ComputerMenu inSettings /></div>
        {SETTINGS_GROUPS.map((g) => {
          const pages = settingsGroupPages(g.id, (p) => listed(p as SettingsSection, shown)) as SettingsSection[];
          if (!pages.length) return null;
          const heading = `settings-group-${g.id}`;
          // LABIB: Advanced is one row until it is pressed (or one of its pages is open), its dot the dot of a page inside
          if (g.folded) {
            const open = unfolded ?? settingsGroupOf(active)?.id === g.id;
            return (
              <section key={g.id} aria-labelledby={heading} className="pt-4">
                <button
                  type="button"
                  id={heading}
                  aria-expanded={open}
                  aria-controls={`${heading}-pages`}
                  data-settings-advanced
                  className={cn(NAV_ROW, NAV_ROW_IDLE)}
                  onClick={() => setUnfolded(!open)}
                >
                  <Icon icon={ChevronRight} size={16} className={cn('shrink-0 text-fg-2 transition-transform duration-150', open ? 'rotate-90' : 'rtl:-scale-x-100')} />
                  <span className="min-w-0 flex-1 truncate">{settingsGroupLabel(g.id)}</span>
                  {!open && pages.some(news) ? <span role="img" aria-label={t('labib.settings.news')} className="ms-auto size-2 shrink-0 rounded-full bg-attention" /> : null}
                </button>
                {open ? <ul id={`${heading}-pages`} className="flex flex-col gap-0.5 pt-0.5">{pages.map((id) => <li key={id}>{row(id)}</li>)}</ul> : null}
              </section>
            );
          }
          return (
            <section key={g.id} aria-labelledby={heading} className="pt-3">
              <h2 id={heading} className="lb-title px-2.5 pb-1 text-[18px] leading-7 text-fg" {...drawn(settingsGroupLabel(g.id))} />
              <ul className="flex flex-col gap-0.5">
                {pages.map((id) => <li key={id}>{row(id)}</li>)}
              </ul>
            </section>
          );
        })}
      </div>
      {/* LABIB: About alone at the very bottom, outside the four groups and set apart by a hairline (wave 5 #11) */}
      {listed(foot, shown) ? (
        <div data-settings-foot className="no-drag shrink-0 border-t border-[var(--st-divider)] px-3 pt-2 pb-3">{row(foot)}</div>
      ) : null}
    </nav>
  );
}

const RESULTS_ID = 'settings-search-results';

/**
 * Settings' search, the ⌘K palette's list over every setting on every page (features/settings/settingsSearch.ts):
 * each row its page's icon, its name with the matched words in semibold and where it is, the highlight moved by the
 * arrows and the pointer; Enter or a click opens it on its page (SettingsPage `pick`).
 */
function SettingsResults({ results, at, setAt, onPick }: {
  results: SettingResult[]; at: number; setAt: (i: number) => void; onPick: (r: SettingResult) => void;
}) {
  const t = useT();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.querySelector<HTMLElement>(`[data-index="${at}"]`)?.scrollIntoView({ block: 'nearest' }); }, [at]);
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col pt-16">
      <div ref={list} id={RESULTS_ID} role="listbox" aria-label={t('settings.search.results')} className="mx-auto min-h-0 w-full max-w-[760px] flex-1 overflow-y-auto overscroll-contain px-6 pb-2">
        {results.map((r, i) => (
          <button
            key={r.key}
            type="button"
            id={`${RESULTS_ID}-${i}`}
            role="option"
            aria-selected={i === at}
            tabIndex={-1}
            data-index={i}
            onMouseMove={() => { if (i !== at) setAt(i); }}
            // the field keeps the focus (and its caret)
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(r)}
            className={cn(PALETTE_ROW, 'rounded-control-lg', i === at && PALETTE_ROW_ON)}
          >
            <span className="flex size-5 shrink-0 items-center justify-center text-fg-2"><Icon icon={r.icon} size={16} /></span>
            <span className="flex min-w-0 flex-1 items-baseline gap-2">
              <span className="max-w-[65%] shrink-0 truncate text-copy text-fg"><Marked text={r.label} ranges={r.ranges} /></span>
              {r.trail ? <span className="min-w-0 truncate text-note text-muted">{r.trail}</span> : null}
            </span>
          </button>
        ))}
        {!results.length ? <p role="status" className="px-3 py-10 text-center text-copy text-muted">{t('settings.search.none')}</p> : null}
      </div>
      {/* LABIB: in the interface's language */}
      <PaletteFooter verb={results.length ? t('labib.app.qs.open') : undefined} escKeys={['esc']} escLabel={t('labib.app.qs.clear')} />
    </div>
  );
}

/**
 * The page picked: its title and its one line, centred at a comfortable width, then its cards scrolling below them. A
 * strip at the top drags the window and keeps clear of its own buttons (`--wco-top`, on Windows and Linux).
 */
function SettingsContent() {
  const t = useT();
  const section = useStore((s) => s.settingsSection) ?? 'general';
  const target = useStore((s) => s.settingsTarget);
  const onCloud = useCloudLink((c) => c.computer === 'cloud');
  const page = settingsPage(section);
  const Page = PAGES[section];
  const scroller = useRef<HTMLDivElement>(null);
  const macName = useMacName();
  // Transfer's names the Mac the bots come from ("Transfer from Sarthak’s MacBook Pro"); General on a cloud computer
  // says what it holds there
  const title = section === 'transfer' ? transferTitle(macName) : page.label;
  const line = section === 'general' && onCloud ? t('settings.page.general.desc.cloud') : page.description;

  // each page starts at the top
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 0; }, [section]);
  // search results scroll their row into view once the page has rendered, and it lights up for a moment
  useEffect(() => {
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(target);
      if (!el) return;
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      el.classList.remove('settings-found');
      void el.offsetWidth;
      el.classList.add('settings-found');
      el.addEventListener('animationend', () => el.classList.remove('settings-found'), { once: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [section, target]);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div aria-hidden className="drag h-[max(20px,var(--wco-top))] shrink-0" />
      {/* inset from the card's bottom edge: the scrollbar floats inside, like the chat's */}
      <div ref={scroller} tabIndex={-1} className="me-1.5 mb-3 min-h-0 flex-1 overflow-y-auto outline-none [scrollbar-gutter:stable]">
        <div className="settings-page mx-auto flex w-full max-w-[760px] flex-col gap-7 px-8 pt-6 pb-12">
          <header className="flex flex-col gap-1.5 px-[3px]">
            {/* LABIB: the display face, as the headings under it (settings.css) */}
            <h1 className="settings-page-title lb-title text-fg" {...drawn(title)} />
            <p className="text-[15px] leading-[22px] text-muted">{line}</p>
          </header>
          <Page key={section} />
        </div>
      </div>
    </div>
  );
}

/**
 * Settings, a page in the main area beside the rail (wave 3, #4): the column and the page picked. Escape (once a field
 * has let go) goes back to where the person was; ⌘F / Ctrl F or "/" go to the search.
 */
export function SettingsPage() {
  const t = useT();
  const open = useStore((s) => s.settingsSection !== null);
  const input = useRef<HTMLInputElement>(null);
  const shown = useShownPages();
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const hidden = useHiddenSettings(); // LABIB
  const results = searchSettings(settingRows().filter((r) => shown(r.section) && !(r.anchor && hidden.has(r.anchor))), query);
  const searching = query.trim().length > 0;
  const current = results[Math.min(at, results.length - 1)];
  useEffect(() => { setAt(0); }, [query]);

  // Escape goes back, unless a dialog or menu owns it; inside a field it only lets go of the field (the search field's
  // own Escape clears it, then goes back: `onSearchKey`)
  useHotkey((e) => e.key === 'Escape' && !isDialogOpen(), () => {
    const el = document.activeElement;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLElement && el.isContentEditable)) el.blur();
    else ui.closeSettings();
  }, open);
  useEffect(() => { if (!open) setQuery(''); }, [open]);
  // ⌘F / Ctrl F or "/" (as in T3 Code) go to the search while Settings is open
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const find = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f';
      const el = document.activeElement;
      const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
      if (!(find || (e.key === '/' && !typing)) || isDialogOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  const pick = (r: SettingResult) => {
    setQuery('');
    ui.openSettings(r.section, r.anchor);
  };
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && searching) {
      e.preventDefault();
      // round the ends, as the palette's list does
      if (results.length) setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
    } else if (e.key === 'Enter' && searching) {
      e.preventDefault();
      if (current) pick(current);
    } else if (e.key === 'Escape') {
      // a query clears first; an empty field goes back
      e.preventDefault();
      e.stopPropagation();
      if (query) setQuery('');
      else ui.closeSettings();
    }
  };

  if (!open) return null;
  return (
    <div role="region" aria-label={t('labib.settings.title')} className="settings-sheet flex min-h-0 min-w-0 flex-1 bg-[var(--ab-content)] text-fg">
      <SettingsNav query={query} setQuery={setQuery} input={input} onSearchKey={onSearchKey} />
      {searching ? <SettingsResults results={results} at={Math.min(at, Math.max(0, results.length - 1))} setAt={setAt} onPick={pick} /> : <SettingsContent />}
    </div>
  );
}
