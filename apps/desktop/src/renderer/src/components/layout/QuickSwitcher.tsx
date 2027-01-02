import { Fragment, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { botThreads, offeredModels, shownPreview, stripMarkdown, type Bot, type Thread } from '@appubot/protocol';
import { AppWindow, AppsAdd, ArrowLeft, AudioLines, Brain, Check, ChevronRight, GraduationCap, Mail, MessageSquare, Monitor, Moon, MousePointerClick, Plus, QrCode, RefreshCw, Search, Settings, SlidersHorizontal, Sparkles, SquarePen, Sun, Users, Zap, type LucideIcon } from '../ui/icons';
import { BotAvatar, Dialog, Icon, Kbd, cn } from '../ui';
import { openBot, openThread, startThread, updateBot } from '../../lib/actions';
import { buildRoster, effortsFor, messageRawText, t, threadTitle } from '@appubot/chat-core'; // LABIB: t for the support entry
import { ageWords } from '@labib/ui/chatWords'; // LABIB: the threads' ages in the interface's language
import { COMPUTER_USE, TEACH, shortcut } from '../../lib/platform';
import { getState, macSettingsOf, ui, useStore } from '../../lib/store';
import { setThreadEffort, setThreadModel } from '../../lib/choices';
import { macCall, updateMacSettings } from '../../lib/thisMac';
import { SETTINGS_PAGES } from '../../features/settings/nav';
import { settingRows as settingSearchRows } from '../../features/settings/settingsSearch';
import { updateSettings } from '../../features/settings/sections/shared';
import { openFind } from '../../features/chat/ThreadSearch';
import { PauseCircle, Play } from '../ui/icons'; // LABIB
import { startAgents, stopAllAgents } from '../../features/support/brake'; // LABIB
import { SUPPORT_EMAIL, emailSupport, reportProblem } from '../../features/support/support'; // LABIB: support is email
import { openConversation } from '../../features/chat/conversationTab'; // LABIB: a call happens in the Conversation tab (wave 4)
import { canLiveCall } from '../../features/voice/macVoice';
import { cloudLacks } from '../../features/cloud/cloudView';
import { openWhatsNew } from '../../features/whatsNew/WhatsNew';
import { plusActions } from '../../features/rail/PlusMenu'; // LABIB: New agent and Hire a team, the + menu's own actions
import { openUsage } from '../../features/rail/RailHost'; // LABIB: Usage, the rail's own action (item 49)
import { closeTasks } from '@labib/ui/tasks';
import { SettingsChart, SettingsZap } from '../../features/settings/settingsIcons'; // LABIB: Usage's icon, Routines' lightning
import { JadawelIcon } from '@labib/ui/jadawel'; // LABIB
import { foldQuery, matchFields, messageMatcher, pickedFor, rankGroups, type PalettePick, type SearchField, type SearchRange } from './paletteSearch';
import { loadPicks, recentKeys, savePick } from './paletteRecent';
import { Marked, PALETTE_ROW, PALETTE_ROW_ON, PaletteFooter, PaletteSkeleton } from './PaletteRow';
import { openMessage, searchMessages } from '../../features/search/messageSearch';
import type { LibraryItem, MessageSearchHit } from '@appubot/protocol';
// LABIB: files in the search
import { fileTitle } from '@appubot/chat-core';
import { File } from '../ui/icons';
import { rpc } from '../../lib/gateway';
import { openInApp } from '../../features/files/FileViewer';
import { chatOf, goToChat } from '../../features/library/library';
import { listWords } from '@labib/ui/appWords'; // LABIB: names joined in the interface's language

/** a sub-page of the palette: a list to pick from, which the root search reaches too ("Theme: Dark") */
type PageId = 'theme' | 'model' | 'effort' | 'new-thread' | 'settings';

interface Row {
  /** what a pick remembers it by: `bot:<id>`, `thread:<id>`, `action:<id>`, `theme:dark`… */
  key: string;
  label: string;
  /** a muted line beside the name: a bot's latest message, where a setting is */
  sub?: string;
  bot?: Bot;
  icon?: LucideIcon;
  time?: number;
  /** its shortcut, shown at the row's end (and run from inside the palette) */
  hint?: string;
  /** the value a sub-page has now */
  checked?: boolean;
  /** what else finds it, weaker than the name (paletteSearch `SearchField`) */
  find?: SearchField[];
  /** chats' names only: a long word may match inside a word */
  midWord?: boolean;
  /** a message it was found by (In messages): who said it, a line of it, the words matched */
  hit?: { who: string; text: string; ranges: SearchRange[] };
  /** the name's matched words, set while searching */
  ranges?: SearchRange[];
  /** opens this sub-page instead of running */
  page?: PageId;
  run?: () => void;
  /** what Enter does to it, for the footer */
  verb: 'Open' | 'Run' | 'Select';
}

interface Group {
  id: string;
  label: string;
  rows: Row[];
}

interface Page {
  title: string;
  icon: LucideIcon;
  placeholder: string;
  /** what one of its rows is called in the root search: "Theme: Dark", "New thread with Ledger" */
  nested?: (label: string) => string;
  rows: Row[];
}

/** the selected bot's threads listed without a query */
const RECENT_THREADS = 5;
/** rows picked lately, listed without a query */
const RECENT_PICKS = 5;
/** threads listed for a query (T3 lists 20; AppuBot's rows are taller) */
const THREAD_LIMIT = 12;
const SETTINGS_LIMIT = 6;
/** chats found by their messages, under the rest */
const MESSAGE_LIMIT = 8;
/** LABIB: files, under the rest */
const FILE_LIMIT = 6;
/** how long a search runs with nothing found before grey rows stand in for its results */
const SKELETON_AFTER_MS = 120;

const keywords = (value: string, weight = 0.6): SearchField => ({ value, weight, keyword: true });

/** The sub-pages, built from what is on screen now (null: nothing to pick there). */
function pages(botId: string | null): Record<PageId, Page | null> {
  const s = getState();
  const theme = macSettingsOf(s)?.theme;
  const thread = s.threads.find((t) => t.id === s.selectedThreadId);
  const bot = s.bots.find((b) => b.id === thread?.botId);
  const models = thread ? offeredModels(thread.providerId, thread.models) : [];
  const efforts = thread ? effortsFor(thread, s.threads) : [];
  const pick = (key: string, label: string, run: () => void, extra: Partial<Row> = {}): Row => ({ key, label, run, verb: 'Select', ...extra });
  return {
    theme: {
      // LABIB: the palette in the interface's language, each row found by its English words too
      title: t('labib.app.qs.theme'), icon: Sun, placeholder: t('labib.app.qs.themePick'), nested: (x) => t('labib.app.qs.themeIs', { x }),
      rows: [
        pick('theme:light', t('labib.app.qs.light'), () => void updateMacSettings({ theme: 'light' }), { icon: Sun, checked: theme === 'light', find: [keywords('light')] }),
        pick('theme:dark', t('labib.app.qs.dark'), () => void updateMacSettings({ theme: 'dark' }), { icon: Moon, checked: theme === 'dark', find: [keywords('dark')] }),
        pick('theme:system', t('labib.app.qs.system'), () => void updateMacSettings({ theme: 'system' }), { icon: Monitor, checked: theme === 'system', find: [keywords('auto os system match the system')] }),
      ],
    },
    // the chat's model, and the bot's own from then on (as the side panel's model picker does)
    model: thread && bot && models.length > 1 ? {
      title: t('labib.app.qs.model'), icon: Brain, placeholder: t('labib.app.qs.modelPick', { bot: bot.name }), nested: (x) => t('labib.app.qs.modelIs', { x }), // LABIB: Arabic
      rows: models.map((m) => pick(`model:${m.id}`, m.name, () => {
        void setThreadModel(thread, m.id);
        void updateBot(bot, { modelId: m.id }, { errorTitle: t('labib.app.qs.saveBotFailed') /* LABIB: Arabic */ });
      }, { icon: Brain, checked: thread.modelId === m.id, ...(m.description ? { sub: m.description } : {}) })),
    } : null,
    effort: thread && efforts.length > 1 ? {
      title: t('labib.app.qs.effort'), icon: Zap, placeholder: t('labib.app.qs.effortPick'), nested: (x) => t('labib.app.qs.effortIs', { x }), // LABIB: Arabic
      rows: efforts.map((e) => pick(`effort:${e.id}`, e.name, () => void setThreadEffort(thread, e.id), { icon: Zap, checked: thread.effortId === e.id })),
    } : null,
    // T3's "New thread in…" a project, in AppuBot's terms: with any bot
    'new-thread': s.bots.length > 1 ? {
      title: t('labib.app.qs.newWith'), icon: SquarePen, placeholder: t('labib.app.qs.botPick'), nested: (x) => t('labib.app.qs.newWithIs', { x }), // LABIB: Arabic
      rows: s.bots.map((b) => pick(`new-thread:${b.id}`, b.name, () => void startThread(b.id), { bot: b, sub: b.job, checked: b.id === botId })),
    } : null,
    settings: {
      title: t('labib.app.qs.settings'), icon: Settings, placeholder: t('labib.app.qs.pagePick'), // LABIB: Arabic
      rows: SETTINGS_PAGES.map((t) => pick(`tab:${t.id}`, t.label, () => ui.openSettings(t.id), { icon: t.icon, verb: 'Open' })),
    },
  };
}

/** Everything the palette can do (T3 Code's command palette, in AppuBot's terms). */
function actions(botId: string | null, sub: Record<PageId, Page | null>): Row[] {
  const s = getState();
  // the cloud computer has no voice or teach recording (SystemInfo.cloud)
  const lacks = cloudLacks(s.system);
  // live calls work through Labib's server even when local sherpa-onnx isn't present (e.g. Windows on Arm)
  const voice = canLiveCall();
  const background = !!s.settings?.computer.background;
  const a = (id: string, icon: LucideIcon, label: string, run: () => void, hint?: string, words?: string): Row =>
    ({ key: `action:${id}`, icon, label, run, verb: 'Run', ...(hint ? { hint } : {}), ...(words ? { find: [keywords(words)] } : {}) });
  const page = (id: PageId, label: string, words?: string): Row[] => {
    const p = sub[id];
    return p ? [{ key: `page:${id}`, icon: p.icon, label, page: id, verb: 'Open', ...(words ? { find: [keywords(words)] } : {}) }] : [];
  };
  return [
    // LABIB: the rows in the interface's language, found by their English words too
    ...(botId ? [a('new-thread', SquarePen, t('labib.app.qs.newThread'), () => void startThread(botId), shortcut('N'), 'new thread')] : []),
    ...page('new-thread', t('labib.app.qs.newWithMore'), 'chat start new thread with'),
    // LABIB: New agent and Hire a team, as the + beside the workspace switcher has them (features/rail/PlusMenu), so both
    // are here while the chats panel and its + are hidden; found by their words in English and in Arabic either way (the
    // Arabic with and without its marks: the search keeps a shadda or tanween as typed)
    a('new-bot', Plus, t('labib.rail.newAgent'), () => plusActions.newAgent(), undefined, 'new create add agent bot وكيل جديد أنشئ أضف روبوت'),
    a('hire', Users, t('labib.hire.open'), () => plusActions.hire(), undefined, 'hire team teams gallery ready-made add إضافة وظّف فريقا وظف توظيف فريق فرق'),
    ...(botId && voice ? [a('voice', AudioLines, t('labib.app.qs.talk'), () => void openConversation(botId, { call: true }), undefined, 'voice speak call talk to this bot')] : []),
    ...(s.selectedThreadId || s.selectedGroupId ? [a('find', Search, t('labib.app.qs.find'), openFind, shortcut('F'), 'search find in chat')] : []),
    ...page('model', t('labib.app.qs.switchModel'), 'agent llm switch model'),
    ...page('effort', t('labib.app.qs.effortMore'), 'thinking think reasoning effort'),
    a('apps', AppsAdd, t('labib.app.qs.apps'), () => ui.openApps(), undefined, 'integrations gmail slack connect apps'),
    // LABIB: Usage, as the rail's foot has it under the Marketplace (item 49; rail entries are in the search, 2026-12-05)
    a('usage', SettingsChart, t('settings.page.usage'), () => openUsage(), undefined, 'usage limits plan credits quota how much used الاستخدام استخدام الحدود الرصيد'),
    // Routines & schedules open Planning (calendar + routines view)
    a('routines', SettingsZap, t('labib.rail.routines'), () => { closeTasks(); ui.openPage('planning'); }, undefined, 'routines routine planning schedule scheduled recurring every morning daily cron automations الروتينات روتين التخطيط جدولة مواعيد'),
    // LABIB: Pages, every page the agents built, to open again and share (2026-12-19 #4)
    a('pages', AppWindow, t('labib.rail.pages'), () => { closeTasks(); ui.openPage('pages'); }, undefined, 'pages page html shared share link visual report built الصفحات صفحة مشاركة رابط'),
    // LABIB: Jadawel, as the rail has it (2026-12-31)
    a('jadawel', JadawelIcon, t('labib.jadawel.name'), () => { closeTasks(); ui.openPage('jadawel'); }, undefined, 'jadawel jadawl database tables build an app connect جداول ربط تطبيق بناء قاعدة بيانات'),
    a('pair', QrCode, t('labib.app.qs.pair'), () => ui.openModal({ kind: 'pair' }), undefined, 'phone iphone android mobile qr devices pair a phone'),
    // teach mode records the user's clicks and keys: where computer use runs
    // LABIB: the actions' labels in Arabic, English kept in the keywords
    ...(TEACH && !lacks.teach ? [a('teach', GraduationCap, t('labib.app.qs.teach'), () => ui.openModal({ kind: 'teach' }), undefined, 'record skill teach a task')] : []),
    // a remote computer's screen is the bots' own: no background mode there
    ...(COMPUTER_USE && s.settings && !lacks.background ? [a('background', MousePointerClick, background ? t('labib.app.qs.onScreen') : t('labib.app.qs.inBackground'), () => {
      const cur = getState().settings;
      if (cur) void updateSettings({ computer: { ...cur.computer, background: !cur.computer.background } });
    }, undefined, `computer use mode ${background ? 'work on screen' : 'work in the background'}`)] : []),
    ...page('theme', t('labib.app.qs.themeMore'), 'appearance dark light mode colour color theme'),
    // found by what people type when they need help, not only by the label
    // LABIB: support is email only (no Crisp chat), its label in the window's language
    // LABIB: a report to Labib's support, and Stop all agents
    a('report', Mail, t('labib.report.title'), reportProblem, undefined, 'report a problem bug complaint support help feedback بلاغ إبلاغ مشكلة شكوى دعم'),
    s.settings?.agentsPaused
      ? a('start-agents', Play, t('labib.brake.start.agents'), () => void startAgents(), undefined, 'start agents again resume paused تشغيل الوكلاء استئناف')
      : a('stop-agents', PauseCircle, t('labib.brake.stop'), () => void stopAllAgents(), undefined, 'stop all agents pause emergency halt إيقاف الوكلاء وقف الكل'),
    a('email-support', Mail, t('labib.support.find', { email: SUPPORT_EMAIL }), emailSupport, undefined, 'help contact feedback bug problem question mail support دعم مساعدة'),
    a('whats-new', Sparkles, t('labib.app.qs.whatsNew'), openWhatsNew, undefined, 'changelog release notes what’s new whats new'),
    a('update', RefreshCw, t('labib.app.qs.update'), () => void macCall('system.checkForUpdate', {}, { errorTitle: t('labib.app.qs.updateFailed') }), undefined, 'upgrade version check for updates'),
    a('settings', Settings, t('labib.app.qs.settings'), () => ui.openSettings(), shortcut(','), 'preferences options settings'),
    ...page('settings', t('labib.app.qs.openPage'), 'preferences options open a settings page'),
  ];
}

/** how well a folded query matches a row in the root search: its name, then what else finds it */
const rowMatch = (n: string, r: Row, typos: boolean) => matchFields(n, [{ value: r.label, weight: 1, midWord: !!r.midWord }, ...(r.find ?? [])], { typos });

/** LABIB: the Actions rows a query finds, best first, as the root search ranks them (tests) */
export function findActions(query: string): { key: string; label: string; run?: () => void }[] {
  const n = foldQuery(query);
  const botId = getState().selectedBotId;
  return rankGroups([{ group: 'actions', items: actions(botId, pages(botId)) }], (r, typos) => rowMatch(n, r, typos))
    .flatMap(({ ranked }) => ranked.map(({ item }) => item));
}

/** LABIB: the Actions rows listed with no query (tests) */
export const listedActions = (): { key: string; label: string; icon?: LucideIcon; run?: () => void }[] => {
  const botId = getState().selectedBotId;
  return actions(botId, pages(botId));
};

/** Settings' pages and the settings on them, as rows the search finds (the list without a query shows none). */
function settingRows(): Row[] {
  return settingSearchRows().map((r) => ({
    // LABIB: in the interface's language
    key: r.key, icon: r.icon, label: r.label, sub: r.trail ? t('labib.app.qs.settingsIn', { page: r.trail }) : t('labib.app.qs.settings'),
    run: () => ui.openSettings(r.section, r.anchor), verb: 'Open', find: r.find,
  }));
}

const preview = (t: Pick<Thread, 'lastMessagePreview'> | undefined): string => {
  const p = shownPreview(t?.lastMessagePreview);
  return p ? stripMarkdown(p) : '';
};

/** A thread's row: its bot named when `withBot` (a search across bots), else its latest message. */
function threadRow(t: Thread, botName: string, withBot: boolean): Row {
  const last = preview(t);
  return {
    key: `thread:${t.id}`, icon: MessageSquare, label: threadTitle(t), sub: withBot ? botName : last, time: t.updatedAt, midWord: true,
    find: [keywords(botName, 0.25), keywords(last, 0.4)], run: () => void openThread(t.id), verb: 'Open',
  };
}

/** The name with what matched in semibold, as T3's palette marks it. */
/**
 * ⌘K, the command palette (T3 Code's; the sidebar's search button opens it too): jump to a bot (its latest message
 * shows), a group or a chat (the selected bot's latest; with a query any bot's, and chats whose messages say it), run
 * an action (voice, find, background mode…), open a setting, or pick from a sub-page (theme, the chat's model and
 * effort, a new thread with another bot, a settings page).
 *
 * Brought up to T3's on 2026-11-24: its sizes (576 wide, 420 at most, rows of 36, a footer of keys), its matching
 * and ranking (paletteSearch.ts) with the matched words in semibold, its Recent rows (paletteRecent.ts), its
 * sub-pages (Backspace on an empty field or Escape goes back, Tab or Enter goes in) and its shortcuts inside the
 * palette (⌘1…⌘9 a bot, ⌘N, ⌘F, ⌘, as everywhere).
 */
export function QuickSwitcher({ open, onClose }: { open: boolean; onClose: () => void }) {
  // LABIB: nothing of it is there while closed (2027-01-02). It follows every chat, so kept mounted it listed every
  // agent, chat and action again for each piece of any reply. The dialog opens and closes in one frame: no motion is lost
  return open ? <Palette onClose={onClose} /> : null;
}

/** LABIB: the palette while it is open; each opening starts afresh (an empty field, the first page, the latest picks) */
function Palette({ onClose }: { onClose: () => void }) {
  const bots = useStore((s) => s.bots);
  const threads = useStore((s) => s.threads);
  const selectedBotId = useStore((s) => s.selectedBotId);
  const selectedThreadId = useStore((s) => s.selectedThreadId);
  const groups = useStore((s) => (s.groupsSupported ? s.groups : null));
  const convo = useStore((s) => s.convo);
  const theme = useStore((s) => macSettingsOf(s)?.theme);
  const [q, setQ] = useState('');
  // the sub-pages gone into, each with the query it left behind (back restores it, as T3's does)
  const [stack, setStack] = useState<{ id: PageId; parentQuery: string }[]>([]);
  const [active, setActive] = useState(0);
  const [filter, setFilter] = useState<'all' | 'messages' | 'files' | 'bots' | 'threads' | 'actions'>('all');
  const [ftsHits, setFtsHits] = useState<MessageSearchHit[]>([]);
  const [files, setFiles] = useState<LibraryItem[]>([]); // LABIB: files a query finds
  const [picks] = useState<PalettePick[]>(loadPicks);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // a combobox over a listbox: focus stays in the field, the highlighted row is its active descendant
  const listId = `qs-${useId().replace(/:/g, '')}`;
  // typing stays quick while a long list (or the messages) is searched
  const query = useDeferredValue(q);
  // the list keeps an earlier query's results while the new one is searched; a search that takes a moment (a long
  // history on a slow Mac) puts grey rows in their place, and one that doesn't never flashes them
  const searching = q !== query;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!searching) { setSlow(false); return; }
    const t = setTimeout(() => setSlow(true), SKELETON_AFTER_MS);
    return () => clearTimeout(t);
  }, [searching]);
  const pageId = stack[stack.length - 1]?.id ?? null;

  // Live FTS5 global message search (`search.messages`) across every chat on the computer
  useEffect(() => {
    const trimmed = query.trim();
    if (pageId || trimmed.length < 2) { setFtsHits([]); return; }
    let live = true;
    const timer = setTimeout(() => {
      void searchMessages(trimmed, filter === 'messages' ? 24 : MESSAGE_LIMIT).then((r) => {
        if (live) setFtsHits(r?.hits ?? []);
      }).catch(() => { if (live) setFtsHits([]); });
    }, 120);
    return () => { live = false; clearTimeout(timer); };
  }, [pageId, query, filter]);

  // LABIB: files shared in any chat, by name or the words beside them (the Library's own search)
  useEffect(() => {
    const trimmed = query.trim();
    if (pageId || trimmed.length < 2) { setFiles([]); return; }
    let live = true;
    const timer = setTimeout(() => {
      void rpc('files.library', { query: trimmed, limit: filter === 'files' ? 24 : FILE_LIMIT })
        .then((r) => { if (live) setFiles(r.items); }, () => { if (live) setFiles([]); });
    }, 120);
    return () => { live = false; clearTimeout(timer); };
  }, [pageId, query, filter]);

  const sub = useMemo(() => pages(selectedBotId), [selectedBotId, selectedThreadId, threads, bots, theme]);
  const page = pageId ? sub[pageId] : null;

  const view = useMemo<Group[]>(() => {
    const n = foldQuery(query);
    const botName = (id: string) => bots.find((x) => x.id === id)?.name ?? '';
    // a sub-page: its rows, the search narrowing them
    if (page) {
      if (!n) return [{ id: 'page', label: '', rows: page.rows }];
      const ranked = rankGroups([{ group: 'page', items: page.rows }], (r, typos) => matchFields(n, [{ value: r.label, weight: 1 }, ...(r.find ?? [])], { typos }));
      return ranked.map(({ ranked: rows }) => ({ id: 'page', label: '', rows: rows.map(({ item, match }) => ({ ...item, ranges: match.ranges })) }));
    }

    // ⌘1…⌘9 open the n-th bot (MainLayout): its row says so
    const botRows: Row[] = buildRoster(bots, threads, { unread: {}, waiting: new Set() }).map(({ bot: x, latest }) => {
      const last = preview(latest);
      const at = bots.findIndex((y) => y.id === x.id);
      return {
        key: `bot:${x.id}`, bot: x, label: x.name, sub: last || x.job, time: last ? latest?.updatedAt : undefined,
        find: [keywords(x.job), keywords(last, 0.4)], run: () => openBot(x.id), verb: 'Open',
        ...(at >= 0 && at < 9 ? { hint: shortcut(String(at + 1)) } : {}),
      };
    });
    // rooms by name or a member's, newest activity first
    const groupRows: Row[] = [...(groups ?? [])]
      .sort((x, y) => (y.lastActiveAt ?? y.createdAt) - (x.lastActiveAt ?? x.createdAt))
      .map((x) => {
        const members = listWords(x.botIds.map(botName).filter(Boolean)); // LABIB: «Ada وBen», each name isolated
        return { key: `group:${x.id}`, icon: Users, label: x.name, sub: x.lastMessagePreview ? stripMarkdown(x.lastMessagePreview) : members, time: x.lastActiveAt, find: [keywords(members, 0.4)], run: () => ui.selectGroup(x.id), verb: 'Open' };
      });
    const actionRows = actions(selectedBotId, sub);
    // every option of a sub-page as a row of its own, found from here: "dark" lists "Theme: Dark"
    const nestedRows: Row[] = (Object.keys(sub) as PageId[]).flatMap((id) => {
      const p = sub[id];
      if (!p?.nested) return [];
      // a query that only names the sub-page ("them", "new thread") wants its row, not every option in it
      if (n && foldQuery(p.title).startsWith(n)) return [];
      return p.rows.map((r) => ({ ...r, label: p.nested!(r.label), sub: undefined, find: r.find, verb: 'Run' as const }));
    });

    if (!n) {
      // Recent: what was picked here lately, still there to pick (T3's Recent threads, any kind of row)
      const byKey = new Map<string, Row>();
      for (const r of [...botRows, ...groupRows, ...actionRows, ...nestedRows, ...settingRows()]) byKey.set(r.key, r);
      for (const t of threads) byKey.set(`thread:${t.id}`, threadRow(t, botName(t.botId), t.botId !== selectedBotId));
      const recent = recentKeys(picks, Date.now()).flatMap((k) => byKey.get(k) ?? []).filter((r) => r.key !== `thread:${selectedThreadId}`).slice(0, RECENT_PICKS);
      const shown = new Set(recent.map((r) => r.key));
      const fresh = (rows: Row[]) => rows.filter((r) => !shown.has(r.key));
      const mine = selectedBotId ? botThreads(threads, selectedBotId).slice(0, RECENT_THREADS).map((t) => threadRow(t, botName(t.botId), false)) : [];
      return [
        // LABIB: in the interface's language
        { id: 'recent', label: t('labib.app.qs.recent'), rows: recent },
        { id: 'bots', label: t('labib.app.qs.bots'), rows: fresh(botRows) },
        { id: 'groups', label: t('labib.app.qs.groups'), rows: fresh(groupRows) },
        { id: 'threads', label: t('labib.app.qs.threads'), rows: fresh(mine) },
        { id: 'actions', label: t('labib.app.qs.actions'), rows: fresh(actionRows) },
      ].filter((g) => g.rows.length);
    }

    // any bot's threads, newest first (the search keeps that order among equal matches)
    const threadRows = [...threads].sort((x, y) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0)).map((t) => threadRow(t, botName(t.botId), t.botId !== selectedBotId));
    const ranked = rankGroups(
      [
        // LABIB: in the interface's language
        { group: { id: 'bots', label: t('labib.app.qs.bots'), limit: Infinity }, items: botRows },
        { group: { id: 'groups', label: t('labib.app.qs.groups'), limit: Infinity }, items: groupRows },
        { group: { id: 'threads', label: t('labib.app.qs.threads'), limit: THREAD_LIMIT }, items: threadRows },
        { group: { id: 'actions', label: t('labib.app.qs.actions'), limit: Infinity }, items: [...actionRows, ...nestedRows] },
        { group: { id: 'settings', label: t('labib.app.qs.settings'), limit: SETTINGS_LIMIT }, items: settingRows() },
      ],
      (r, typos) => rowMatch(n, r, typos), // LABIB: the scorer shared with findActions (paletteActions.test.ts)
      (r) => ({ pickedAt: pickedFor(picks, r.key, n), usedAt: r.time ?? 0 }),
    );
    const out: Group[] = ranked.map(({ group, ranked: rows }) => ({
      id: group.id, label: group.label,
      rows: rows.slice(0, group.limit).map(({ item, match }) => ({ ...item, ranges: match.ranges })),
    }));

    // LABIB: files, before the messages that mention them: a press opens the file, or its chat for a picture kept in one
    const fileRows: Row[] = files.slice(0, filter === 'files' ? 24 : FILE_LIMIT).map((f) => ({
      key: `file:${f.key}`, icon: File, label: f.file ? fileTitle(f.file) : f.link?.name || t('labib.app.qs.files'), sub: botName(f.botId), time: f.createdAt,
      run: () => { if (f.file) openInApp(f.file, chatOf(f)); else void goToChat(chatOf(f)); }, verb: 'Open',
    }));
    if (fileRows.length) out.push({ id: 'files', label: t('labib.app.qs.files'), rows: fileRows });

    // In messages (T3's message search, over what this app holds: the chats opened or fetched ahead, ≤ 40): the
    // chats whose messages say it that aren't listed already, the best match of each, the closest and newest first
    const matcher = messageMatcher(query);
    if (!matcher) return filter === 'all' ? out : out.filter((g) => g.id === filter);
    const listed = new Set(out.flatMap((g) => g.rows.map((r) => r.key)));
    const found: { t: Thread; who: string; quality: number; at: number; text: string; ranges: SearchRange[] }[] = [];
    const you = t('labib.app.qs.you'); // LABIB: in the interface's language
    for (const [threadId, c] of Object.entries(convo)) {
      const t = threads.find((x) => x.id === threadId);
      if (!t || listed.has(`thread:${t.id}`)) continue;
      let best: (typeof found)[number] | undefined;
      for (let i = c.ids.length - 1; i >= 0; i--) {
        const m = c.byId[c.ids[i]!];
        if (!m) continue;
        const hit = matcher(messageRawText(m));
        if (hit && (!best || hit.quality > best.quality)) {
          // LABIB: 'You' in Arabic (the thread's `t` shadows t())
          best = { t, who: m.role === 'user' ? you : (m.from?.name ?? botName(t.botId)), quality: hit.quality, at: m.createdAt, text: hit.snippet, ranges: hit.ranges };
          if (hit.quality === 1) break;
        }
      }
      if (best) found.push(best);
    }
    found.sort((a, b) => b.quality - a.quality || b.at - a.at);
    const messageRows: Row[] = ftsHits.length
      ? ftsHits.slice(0, filter === 'messages' ? 24 : MESSAGE_LIMIT).map((h): Row => {
          const thr = threads.find((x) => x.id === h.threadId);
          const who = h.role === 'user' ? you : botName(h.botId);
          return {
            key: `msg:${h.threadId}:${h.messageId}`,
            icon: MessageSquare,
            label: thr ? threadTitle(thr) : botName(h.botId),
            sub: botName(h.botId),
            time: h.createdAt,
            hit: { who, text: h.snippet, ranges: h.ranges },
            run: () => void openMessage(h.threadId, h.messageId),
            verb: 'Open',
          };
        })
      : found.slice(0, MESSAGE_LIMIT).map((f) => ({
          ...threadRow(f.t, botName(f.t.botId), true), time: f.at, hit: { who: f.who, text: f.text, ranges: f.ranges },
        }));
    const allGroups = messageRows.length ? [...out, { id: 'messages', label: t('labib.app.qs.inMessages') /* LABIB: Arabic */, rows: messageRows }] : out;
    if (filter === 'all') return allGroups;
    return allGroups.filter((g) => (filter === 'bots' ? g.id === 'bots' || g.id === 'groups' : filter === 'actions' ? g.id === 'actions' || g.id === 'settings' : g.id === filter));
  }, [query, page, sub, bots, threads, groups, selectedBotId, selectedThreadId, convo, picks, ftsHits, files, filter]);

  const rows = useMemo(() => view.flatMap((g) => g.rows), [view]);
  // the list changes under the highlight as chats move: it stays in range
  const at = Math.min(active, Math.max(0, rows.length - 1));
  const current = rows[at];

  // another query or page highlights its first row (a sub-page its current value)
  useEffect(() => {
    setActive(page && !query ? Math.max(0, page.rows.findIndex((r) => r.checked)) : 0);
  }, [query, pageId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${at}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  const enter = (id: PageId) => {
    setStack((s) => [...s, { id, parentQuery: q }]);
    setQ('');
    input.current?.focus();
  };
  const back = () => {
    const top = stack[stack.length - 1];
    if (!top) return;
    setStack((s) => s.slice(0, -1));
    setQ(top.parentQuery);
    input.current?.focus();
  };
  const choose = (r: Row | undefined) => {
    // (while grey rows stand in, the highlight is an earlier query's)
    if (!r || slow) return;
    if (r.page) { enter(r.page); return; }
    savePick(r.key, foldQuery(q));
    onClose();
    r.run?.();
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    // Enter that confirms an IME candidate is part of typing
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const cmd = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey;
    // ⌘1…⌘9: the n-th bot, as outside the palette
    if (cmd && /^[1-9]$/.test(e.key)) {
      e.preventDefault();
      const bot = getState().bots[Number(e.key) - 1];
      if (bot) choose({ key: `bot:${bot.id}`, label: bot.name, run: () => openBot(bot.id), verb: 'Open' });
      return;
    }
    // an action's own shortcut (⌘N, ⌘F, ⌘,) runs it from here too, whatever the list shows
    if (cmd && e.key.length === 1) {
      const hit = actions(selectedBotId, sub).find((r) => r.hint && r.hint.slice(-1).toLowerCase() === e.key.toLowerCase());
      if (hit) { e.preventDefault(); choose(hit); return; }
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!rows.length) return;
      // round the ends, as T3's list does
      setActive((at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(current);
    } else if (e.key === 'Tab' && !e.shiftKey && current?.page) {
      e.preventDefault();
      enter(current.page);
    } else if (e.key === 'Tab' && !page && q.trim()) {
      e.preventDefault();
      const tabs = ['all', 'messages', 'files', 'bots', 'threads', 'actions'] as const;
      const idx = tabs.indexOf(filter);
      setFilter(tabs[(idx + (e.shiftKey ? tabs.length - 1 : 1)) % tabs.length]!);
      setActive(0);
    } else if ((e.key === 'Backspace' && q === '' && stack.length) || (e.key === 'Escape' && stack.length)) {
      // the dialog would close on Escape: a sub-page goes back instead
      e.preventDefault();
      back();
    }
  };

  let index = -1;
  const empty = page ? t('labib.app.qs.nothingPick') : t('labib.app.qs.noMatch'); // LABIB: in the interface's language
  return (
    <Dialog
      open
      onClose={onClose}
      hideClose
      label={t('labib.app.qs.label') /* LABIB: Arabic */}
      className="mt-[10vh] max-h-[min(420px,calc(100vh-48px))] w-[min(576px,calc(100vw-48px))] self-start"
      bodyClassName="flex flex-col overflow-hidden p-0!"
    >
      <div className="hairline-b flex shrink-0 items-center gap-2.5 px-4">
        {page ? (
          // LABIB: in the interface's language, on the start side
          <button type="button" aria-label={t('labib.app.qs.back')} onClick={back} className="ab-pill squircle -ms-1 flex size-6 items-center justify-center rounded-control-sm text-muted outline-none hover:text-fg">
            <Icon icon={ArrowLeft} size={17} />
          </button>
        ) : (
          <Icon icon={Search} size={17} className="text-muted" />
        )}
        {page ? <span className="ab-pill squircle shrink-0 rounded-[6px] bg-[color-mix(in_srgb,var(--ab-fg)_6%,transparent)] px-1.5 py-0.5 text-note font-medium text-fg-2">{page.title}</span> : null}
        <input
          ref={input}
          autoFocus
          data-autofocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          // LABIB: in the interface's language
          placeholder={page ? page.placeholder : t('labib.app.qs.placeholder')}
          aria-label={t('labib.app.qs.search')}
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={current ? `${listId}-${at}` : undefined}
          className="h-12 min-w-0 flex-1 bg-transparent text-copy text-fg outline-none placeholder:text-muted"
        />
      </div>
      {!page && q.trim() ? (
        <div className="hairline-b flex shrink-0 items-center gap-1 px-3 py-1.5">
          {([
            ['all', t('labib.app.qs.all')], // LABIB
            ['messages', t('labib.app.qs.inMessages')],
            ['files', t('labib.app.qs.files')], // LABIB
            ['bots', t('labib.app.qs.bots')],
            ['threads', t('labib.app.qs.threads')],
            ['actions', t('labib.app.qs.actions')],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => { setFilter(id); setActive(0); input.current?.focus(); }}
              className={cn(
                'ab-pill rounded-md px-2 py-0.5 text-note transition-colors',
                filter === id ? 'bg-[color-mix(in_srgb,var(--ab-fg)_10%,transparent)] font-medium text-fg' : 'text-muted hover:text-fg',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
      <div ref={list} id={listId} role="listbox" aria-label={t('labib.app.qs.results') /* LABIB: Arabic */} aria-busy={searching || undefined} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        {(slow ? [] : view).map((g) => (
          <Fragment key={g.id}>
            {g.label ? <div role="presentation" className="px-2 pt-1.5 pb-1 text-note font-medium text-muted/80 first:pt-0.5">{g.label}</div> : null}
            {g.rows.map((r) => {
              const i = ++index;
              return (
                <button
                  key={r.key}
                  type="button"
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === at}
                  {...(r.checked !== undefined ? { 'aria-checked': r.checked } : {})}
                  tabIndex={-1}
                  data-index={i}
                  onMouseMove={() => { if (i !== at) setActive(i); }}
                  // the field keeps the focus (and its caret)
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(r)}
                  className={cn(PALETTE_ROW, i === at && PALETTE_ROW_ON)}
                >
                  {r.bot ? <BotAvatar bot={r.bot} size={20} /> : <span className="flex size-5 shrink-0 items-center justify-center text-fg-2"><Icon icon={r.icon ?? SlidersHorizontal} size={16} /></span>}
                  {r.hit ? (
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-baseline gap-2">
                        <span dir="auto" className="truncate text-copy text-fg">{r.label}</span>
                        {r.sub ? <span dir="auto" className="max-w-[45%] shrink-0 truncate text-note text-muted/80">{r.sub}</span> : null}
                      </span>
                      <span dir="auto" className="truncate text-note text-muted">
                        <span className="font-medium text-fg-2">{r.hit.who}:</span> <Marked text={r.hit.text} ranges={r.hit.ranges} />
                      </span>
                    </span>
                  ) : (
                    <span className="flex min-w-0 flex-1 items-baseline gap-2">
                      <span dir="auto" className="max-w-[65%] shrink-0 truncate text-copy text-fg"><Marked text={r.label} ranges={r.ranges} /></span>
                      {r.sub ? <span dir="auto" className="min-w-0 truncate text-note text-muted">{r.sub}</span> : null}
                    </span>
                  )}
                  {r.time ? <span className="shrink-0 text-note tabular-nums text-muted">{ageWords(r.time) /* LABIB: «4 د» in Arabic */}</span> : null}
                  {r.hint ? <Kbd>{r.hint}</Kbd> : null}
                  {r.checked ? <Icon icon={Check} size={16} className="shrink-0 text-fg-2" /> : null}
                  {/* LABIB: the page chevron sits at the logical end */}
                  {r.page ? <Icon icon={ChevronRight} size={16} className="-me-0.5 shrink-0 text-muted/80" /> : null}
                </button>
              );
            })}
          </Fragment>
        ))}
        {/* a search that takes a moment: grey rows in place of an earlier query's results */}
        {slow ? <PaletteSkeleton /> : null}
        {!rows.length && !slow ? <div role="presentation" className="px-3 py-10 text-center text-copy text-muted">{empty}</div> : null}
      </div>
      {/* T3's footer: the keys the list answers to */}
      {/* LABIB: in the interface's language */}
      <PaletteFooter verb={slow || !current ? undefined : t(`labib.app.qs.${current.verb.toLowerCase()}`)} escKeys={page ? ['⌫', 'esc'] : ['esc']} escLabel={t(page ? 'labib.app.qs.back' : 'labib.app.qs.close')} />
    </Dialog>
  );
}
