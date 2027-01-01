/**
 * Dev-only: seed data for the in-memory mock gateway.
 */
import { mockRosterMany, rosterExtras } from './mockRoster';
import {
  SettingsSchema,
  messagePreview,
  type AuthMethod, type Bot, type Channel, type ComputerStatus, type Device, type FileAttachment, type Message, type PermissionRequest,
  type Provider, type Routine, type Skill, type Snapshot, type SystemInfo, type Thread,
  type Group, type GroupMessage,
} from '@appubot/protocol';
import type { RightTab, SettingsSection } from '../lib/store';
import { buildMessages } from './mockMessages';
import { MOCK_REGISTRY } from './mockRegistry';
import { mockVoiceStatus } from './mockVoice';
import { mockCharacters, mockCharactersWorn } from './mockCharacters';
import { MOCK_LIMITS_STATES, mockLimits, type MockLimitsState } from './mockLimits';
import { stressSnapshot } from './mockStress';
import { OFFICE_ID, mockOffice } from './mockOffice'; // LABIB: the Office manager in the preview (and its cards' chat)
import { APPU_WS, COMMANDS, DAY, EFFORTS, FILM_IDS, FILM_PIXEL_CHAT, HOST_NAME, HOUR, IDS, LAN_IP, LEDGER_WS, MIN, MODELS, MODES, PORT, T0, TS_DNS, TS_IP, ago } from './mockIds';

/* ---------- URL switches ---------- */
export interface MockOptions {
  onboarded: boolean;
  /** `?cloudonly=1`: this Mac's "Only in the cloud" is on (Settings › Account › Where your bots work) */
  cloudOnly?: boolean;
  theme?: 'light' | 'dark';
  panel?: RightTab;
  /** `?page=apps` opens the Connect apps popup, `?page=connected` on its connected apps */
  page?: 'apps' | 'connected' | 'jadawel' /* LABIB */;
  /** `?bot=bot_ledger` opens another bot than Appu */
  bot?: string;
  approval: boolean;
  /** `?working=1`: Appu is mid-turn in its main thread, on a tool step (the working row's status line) */
  working: boolean;
  /** `?forms=1`: Appu's main thread ends with a form card and a Vault card waiting to be filled in */
  forms: boolean;
  /** LABIB: `?share=card`: Appu's main thread ends with a share link's card (labib/packages/share) waiting for the person */
  shareCard: boolean;
  /** `?groups=1`: a group of Appu and Ledger with a conversation, open on screen */
  groups: boolean;
  /** `?groups=pinned`: the group pinned to the top of the roster */
  groupsPinned?: boolean;
  /** `?groups=film`: the launch film's group instead: five bots (Appu leading), a launch day's conversation with
   * @mentions, a group goal on, one member working */
  groupsFilm: boolean;
  /** LABIB: `?groups=talk`: a team of three with a long talk in Arabic between them, a pause, and a result with a file (RoomTalk.tsx) */
  groupsTalk?: boolean;
  /** signed in to Composio (`?apps=onboarding` starts signed out) */
  appsKey: boolean;
  /** `?apps=none`: nothing connected yet; `?apps=one`: one Gmail; `?apps=many`: fifteen apps connected; `?apps=accounts`: two Gmail accounts and three Google Calendars */
  appsSeed?: 'none' | 'one' | 'many' | 'accounts';
  /** LABIB: `?jadawel=connected|reading|ended|away`: how Jadawel is doing on the Apps page (none: not connected) */
  jadawel?: 'connected' | 'reading' | 'ended' | 'away';
  /** `?settings=providers` (any section) opens Settings there */
  settings?: SettingsSection | 'whats-new' /* LABIB: About scrolled to its What's new part, as the tray's link does */;
  /** `?threads=1` opens the side panel on its Threads tab, with one thread unread */
  threads: boolean;
  /** `?unread=1`: Ledger pinned, with a reply you haven't seen (its tile's blue dot; its chat's NEW line) */
  unread: boolean;
  /** `?editor=1` opens the side panel on Details (a bot's settings) for the bot on screen */
  editor: boolean;
  /** `?editor=new`: the New bot dialog open */
  newBot: boolean;
  /** `?update=required`: this version was stopped (the Update required screen) */
  updateRequired: boolean;
  /** `?update=downloading|ready`: the app's own update on its way or downloaded (the sidebar's update row) */
  updateState?: 'downloading' | 'ready';
  /**
   * `?computer=on-screen|background|waiting`: Appu is using the computer in its main thread, with its window in front,
   * in the background, or waiting for the user to pause (add `&approval=0`: an approval hides the line)
   */
  computer?: 'on-screen' | 'background' | 'waiting';
  /** `?thread=media` opens Appu's thread of media and odd cases (images, a page, voice, a failed turn); `?thread=routines`
   * its chat where a routine runs every 10 minutes (runs with nothing to say fold into one line); `?thread=work` a long
   * working turn and one still running (the work trail: add `&work=1`); `?thread=handoff` a chat with Appu where
   * tasks were handed to Ledger with @Ledger, its answers in its name; `?thread=note` a job in hand with the bot's notes
   * on the way, `?thread=question` a question asked mid-job and answered while the job goes on, `?thread=waits` a
   * message sent to a bot whose agent can't take it mid-job (it waits, and says so) */
  thread?: 'media' | 'routines' | 'work' | 'failed' | 'handoff' | 'note' | 'question' | 'waits' | 'cards' | 'office' | 'restarted' | 'gone' | 'voice'; // LABIB: 'cards', a bot's cards; 'office', the Office manager's approval cards; 'restarted' / 'gone', a question Labib's restart closed / one this window still shows open (Jadawel 1171 #85)
  /** `?longname=1`: Appu has a very long name (truncation in the header, roster and composer) */
  longName: boolean;
  /** LABIB: every send is turned away (`?unsent=1`), so a message shows "Not sent" and its actions */
  unsent: boolean;
  /**
   * `?followups=1..4`: the newest reply of Appu's main chat came with that many follow-ups of the bot's own (the first
   * pills under it), and so does every reply the mock bot gives after it
   */
  followUps: number;
  /** `?pills=2..5`: that reply is one that gets this many of the app's own pills (chat-core `suggestionCount`) */
  pills?: number;
  /**
   * `?profile=sarthakfour`: a Claude Code profile of that name is the agent for new bots and Appu's, on Sonnet 5
   * (Claude Code's own list, as a real session reports it): the model picker's trigger with a long account label
   */
  profile?: string;
  /**
   * `?limits=low|out|apikey|go|failed|old|loading|none`: the agents' plan limits (dev/mockLimits.ts): Claude Code running low, Codex used up,
   * an API-key sign-in with none, LABIB: a second OpenCode account on OpenCode Go, a failed read, old numbers, none yet, or a computer from before plan limits (no `limits` in its snapshot)
   */
  limits?: MockLimitsState;
  /**
   * `?agents=signin`: a fresh Windows PC's Agents page: Claude Code installed but signed out (its logins as the runtime
   * lists them, the subscription first), Codex not installed (AppuBot downloads it itself); `?agents=installing`: Codex
   * being installed
   */
  agents?: 'signin' | 'installing';
}

const PANELS: readonly RightTab[] = ['threads', 'bot', 'skills', 'memory', 'routines', 'files', 'computer', 'browser' /* LABIB: the Browser tab */];
const SECTIONS: readonly SettingsSection[] = ['general', 'vault', 'apps', 'appearance', 'providers', 'devices', 'computer', 'channels', 'voice', 'photos', 'usage', 'instructions', 'storage', 'about', 'permissions', 'account', 'billing', 'team', 'transfer', 'import', 'shares', 'folders']; // LABIB: `?settings=shares`, Settings › Shared pages; `?settings=folders`, the folders agents may use

export function readOptions(): MockOptions {
  const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  const theme = q.get('theme');
  const panel = q.get('panel');
  return {
    onboarded: q.get('onboarding') !== '1',
    cloudOnly: q.get('cloudonly') === '1',
    theme: theme === 'dark' || theme === 'light' ? theme : undefined,
    panel: PANELS.find((p) => p === panel),
    page: q.get('page') === 'apps' ? 'apps' : q.get('page') === 'connected' ? 'connected' : q.get('page') === 'jadawel' ? 'jadawel' /* LABIB */ : undefined,
    bot: q.get('bot') ?? undefined,
    approval: q.get('approval') !== '0' && q.get('working') !== '1',
    working: q.get('working') === '1',
    forms: q.get('forms') === '1',
    shareCard: q.get('share') === 'card', // LABIB: the share card's preview
    groupsTalk: q.get('groups') === 'talk', // LABIB
    groups: q.get('groups') === 'talk' /* LABIB */ || q.get('groups') === '1' || q.get('groups') === 'film' || q.get('groups') === 'pinned',
    groupsPinned: q.get('groups') === 'pinned',
    groupsFilm: q.get('groups') === 'film',
    appsKey: q.get('apps') !== 'onboarding',
    appsSeed: (['none', 'one', 'many', 'accounts'] as const).find((x) => x === q.get('apps')),
    jadawel: (['connected', 'reading', 'ended', 'away'] as const).find((x) => x === q.get('jadawel')), // LABIB
    settings: SECTIONS.find((x) => x === q.get('settings')) ?? (q.get('settings') === 'cloud' ? 'billing' : q.get('settings') === 'whats-new' ? 'whats-new' : undefined), // LABIB: What's new is About's part (wave 5 #7)
    threads: q.get('threads') === '1',
    unread: q.get('unread') === '1',
    editor: q.get('editor') === '1',
    newBot: q.get('editor') === 'new',
    updateRequired: q.get('update') === 'required',
    updateState: (['downloading', 'ready'] as const).find((x) => x === q.get('update')),
    computer: (['on-screen', 'background', 'waiting'] as const).find((x) => x === q.get('computer')),
    // LABIB: the preview's Labib switches (cards, the Office manager)
    thread: (['media', 'routines', 'work', 'failed', 'handoff', 'note', 'question', 'waits', /* LABIB */ 'cards', 'office', 'restarted', 'gone', 'voice' /* LABIB: wave 3 #1 */] as const).find((x) => x === q.get('thread')),
    longName: q.get('longname') === '1',
    unsent: q.get('unsent') === '1', // LABIB: every send is turned away, so a message shows "Not sent" and its actions
    followUps: Math.max(0, Math.min(4, Number(q.get('followups')) || 0)),
    pills: [2, 3, 4, 5].find((n) => String(n) === q.get('pills')),
    profile: q.get('profile')?.trim() || undefined,
    limits: MOCK_LIMITS_STATES.find((x) => x === q.get('limits')),
    agents: (['signin', 'installing'] as const).find((x) => x === q.get('agents')),
  };
}

/* ---------- groups (?groups=1, ?groups=film) ---------- */
export const GROUP_ID = 'grp_mock_launch';
/** the film's three extra members (`?groups=film`) */
const FILM_BOTS: { id: string; name: string; color: string; shape: Bot['shape']; job: string }[] = [
  { id: FILM_IDS.scout, name: 'Scout', color: '#14B8A6', shape: 'hex', job: 'Research and lists' },
  { id: FILM_IDS.pixel, name: 'Pixel', color: '#EC4899', shape: 'cloud', job: 'Graphics and mockups' },
  { id: FILM_IDS.echo, name: 'Echo', color: '#6366F1', shape: 'drop', job: 'Posts and threads' },
];
/** LABIB: the talk's three members (`?groups=talk`), under the film's ids */
const TALK_BOTS: typeof FILM_BOTS = [
  { id: FILM_IDS.scout, name: 'سلطان', color: '#7a7296', shape: 'squircle', job: 'مدير المحتوى' },
  { id: FILM_IDS.pixel, name: 'هند', color: '#4a8b8c', shape: 'squircle', job: 'كاتبة المحتوى' },
  { id: FILM_IDS.echo, name: 'منصور', color: '#b07d5b', shape: 'squircle', job: 'مراجع الأرقام' },
];
export function mockGroup(film = false, talk = false): Group {
  if (talk) return { id: GROUP_ID, name: 'فريق المحتوى', role: 'منشورات لينكدإن', botIds: [FILM_IDS.scout, FILM_IDS.pixel, FILM_IDS.echo], leadId: FILM_IDS.scout, lastMessagePreview: 'سلطان: أخذت بملاحظات منصور الثلاث.', working: [], workingIn: {}, chats: [], createdAt: ago(3 * DAY), updatedAt: ago(10 * MIN), lastActiveAt: ago(10 * MIN) }; // LABIB
  if (film) {
    const now = Date.now();
    return {
      id: GROUP_ID, name: 'Launch team', botIds: [IDS.appu, IDS.ledger, FILM_IDS.scout, FILM_IDS.pixel, FILM_IDS.echo], leadId: IDS.appu,
      lastMessagePreview: 'Labib: All set for Friday 9:00.', working: [FILM_IDS.echo], workingIn: { [FILM_IDS.echo]: GROUP_ID },
      chats: [{ id: GROUP_ID, title: 'We launch on Friday', lastMessagePreview: 'Labib: All set for Friday 9:00.', createdAt: ago(30 * MIN), lastActiveAt: ago(MIN),
        goal: { objective: 'Get the Friday launch ready: the thread, the graphic, the ad budget and the creators', status: 'active', turns: 9, maxTurns: 40, startedAt: now - 20 * MIN, updatedAt: now - MIN } }],
      createdAt: ago(3 * DAY), updatedAt: ago(MIN), lastActiveAt: ago(MIN),
    };
  }
  return { id: GROUP_ID, name: 'Launch team', role: 'Product launch' /* LABIB: its role line */, botIds: [IDS.appu, IDS.ledger], lastMessagePreview: 'Labib: All set: the venue is booked and the budget sheet is updated.', working: [], workingIn: {}, chats: [], createdAt: ago(3 * DAY), updatedAt: ago(10 * MIN), lastActiveAt: ago(10 * MIN) };
}
/** LABIB: `?groups=talk`: some messages bring their own line (`gist`), some (from an older computer) don't */
function mockTalk(): GroupMessage[] {
  const t0 = ago(42 * MIN);
  const [sultan, hind, mansour] = TALK_BOTS.map((b) => ({ kind: 'bot' as const, botId: b.id, name: b.name })) as [GroupMessage['from'], GroupMessage['from'], GroupMessage['from']];
  const [S, H, M] = [FILM_IDS.scout, FILM_IDS.pixel, FILM_IDS.echo];
  const list: [GroupMessage['from'], string, string[], Partial<GroupMessage>?][] = [
    [{ kind: 'user' }, 'اكتبوا منشورا عن سوق العمل السعودي، وراجعوا أرقامه قبل أن أنشره.', []],
    [hind, '@منصور طبّقت في الملف الملاحظتين الأولى والثانية، أما الثالثة فلم تصلني لأن الرسالة انقطعت.\n\nاكتب الملاحظة الثالثة في رسالة قصيرة. الملف: `/home/labib/agents/hind/outbox/linkedin-post.md`', [M], { gist: 'الملف جاهز، وتنقصه ملاحظتك الثالثة' }],
    [mansour, '@هند الملاحظة الثالثة: احذفي جملة البطالة. إذا وُثّق رقم المشتغلين السعوديين بقيت في النقطة ثلاثة أرقام لا أربعة.\n\n@سلطان ينقص قسم المصادر تاريخ قراءة النشرة.', [H, S]],
    [{ kind: 'system' }, 'Paused: the bots have sent each other 3 messages since you last wrote. Send a message to carry on.', []],
    [{ kind: 'user' }, 'متابعة', []],
    [sultan, '@منصور وثّقت الخانات الثلاث الباقية:\n\n- **المقرات الإقليمية:** 780 مقرا حتى نوفمبر 2026، والمستهدف لعام 2030 هو 500 مقر. المصدر صحيفة الوطن، نقلا عن وزير الاستثمار.\n- **الإمارات:** لم أجد نسبة رسمية للمواطنين من مجمل القوى العاملة هناك، فوضعت مكانها مستهدف برنامج «نافس»: 10% بنهاية 2026، من The National.\n- **عدد المشتغلين السعوديين:** حذفت خانته، فبقيت في النقطة أرقام الهيئة العامة للإحصاء وحدها.\n\nركّز على صياغة «نافس»، ثم اكتب هنا سطرا واحدا: جاهز، أو ما يجب تغييره.', [M], { gist: 'وثّقت الخانات الثلاث الباقية، راجعها مراجعة أخيرة' }],
    [mansour, 'غير جاهز، ثلاثة أمور يجب تغييرها:\n\n1. **رقم «نافس»:** هدف للإمارات، أما رقما الهيئة فواقع في السعودية، فالمقارنة بينهما لا تقوم.\n2. **رقم الـ780 مقرا:** ينقصه مصدر رسمي.\n3. **عنوان النقطة الأولى:** عام لا تسنده أرقامها، فالأدق «قوة عاملة وطنية».', []],
    [sultan, 'أخذت بملاحظات منصور الثلاث.\n\n**رقم المقرات الإقليمية:** لم أجده على موقع وزارة الاستثمار، فنسبته إلى تصريح الوزير نفسه، وتأكدت منه في صحيفتين: الوطن وSaudi Gazette.', [], {
      gist: 'النص النهائي جاهز',
      files: [{ id: 'file_mock_post', name: 'linkedin-post-final.md', caption: 'منشور لينكدإن', mimeType: 'text/markdown', size: 2140, url: '/files/file_mock_post', createdAt: ago(20 * MIN) } as unknown as NonNullable<GroupMessage['files']>[number]],
    }],
  ];
  return list.map(([from, text, mentions, extra], i) => ({ id: `gm_talk_${i}`, groupId: GROUP_ID, from, text, mentions, hop: from.kind === 'bot' ? i : 0, createdAt: t0 + i * 90_000, ...extra }));
}
export function mockGroupMessages(film = false, talk = false): GroupMessage[] {
  if (talk) return mockTalk(); // LABIB
  const t0 = ago(film ? 24 * MIN : 42 * MIN);
  const m = (i: number, from: GroupMessage['from'], text: string, mentions: string[] = [], hop = 0): GroupMessage => ({ id: `gm_mock_${i}`, groupId: GROUP_ID, from, text, mentions, hop, createdAt: t0 + i * (film ? 150_000 : 90_000) });
  const appu = { kind: 'bot' as const, botId: IDS.appu, name: 'Labib' };
  const ledger = { kind: 'bot' as const, botId: IDS.ledger, name: 'Ledger' };
  if (film) {
    const scout = { kind: 'bot' as const, botId: FILM_IDS.scout, name: 'Scout' };
    const pixel = { kind: 'bot' as const, botId: FILM_IDS.pixel, name: 'Pixel' };
    const echo = { kind: 'bot' as const, botId: FILM_IDS.echo, name: 'Echo' };
    return [
      m(0, { kind: 'user' }, 'We launch on Friday. Get everything ready: the thread, the graphic, the ad budget and the creators.'),
      m(1, appu, 'On it. @Pixel make the launch graphic, @Echo draft the X thread, @Ledger check what’s left for ads, @Scout find creators who covered tools like ours.', [FILM_IDS.pixel, FILM_IDS.echo, IDS.ledger, FILM_IDS.scout], 1),
      m(2, ledger, '₹48,000 left for ads this month. I’d keep ₹10,000 back for Saturday.', [], 2),
      m(3, scout, 'Found 12 creators with 50k+ followers who reviewed AI tools this month. The list is in the shared sheet.', [], 3),
      m(4, pixel, 'Launch graphic is done, in three sizes: X, LinkedIn and Instagram.', [], 4),
      m(5, echo, 'Thread drafted: six posts, the video first. @Pixel can you put the graphic on the first one?', [FILM_IDS.pixel], 5),
      m(6, pixel, 'Done, it’s on post one.', [], 6),
      m(7, appu, 'All set for Friday 9:00: thread scheduled, graphic on, ₹38,000 on ads and 12 creators emailed. Shall I send it?', [], 7),
    ];
  }
  return [
    m(0, { kind: 'user' }, 'Get the Goa offsite sorted for the first week of December: venue, budget and the invite.'),
    m(1, appu, 'On it. @Ledger pull the travel budget we have left this quarter and what a 40-person venue cost last year.', [IDS.ledger], 1),
    m(2, ledger, '₹6.4L left in travel for the quarter. Last year’s venue (Alila Diwa, 38 people, 3 nights) came to ₹4.1L all in.', [], 2),
    m(3, appu, 'Thanks. Shortlisting three venues under ₹4.5L now and drafting the invite; I’ll book once you confirm the dates.', [], 3),
    m(4, { kind: 'user' }, 'Dec 4 to 7 works. Book the one closest to the airport.'),
    m(5, appu, 'All set: the venue is booked and the budget sheet is updated.', [], 1),
  ];
}

/* ---------- entities ---------- */
const bots: Bot[] = [
  {
    id: IDS.appu, slug: 'appu', name: 'Labib', emoji: '🪔', color: '#E87031', shape: 'circle', job: 'Your teammate on this Mac',
    instructions: 'You are Labib, Sarthak\'s helpful teammate on his Mac. Be concise, ask before deleting anything, and keep invoices in ~/Labib/appu/invoices.',
    providerId: 'claude-code', modelId: 'sonnet', modeId: 'auto', effort: 'medium', fast: false, workspace: APPU_WS, computerUse: true, autoApprove: 'safe', appsOff: [], pinned: true, chief: true,
    createdAt: ago(40 * DAY), updatedAt: ago(2 * DAY),
  },
  {
    id: IDS.ledger, slug: 'ledger', name: 'Ledger', emoji: '🧾', color: '#2E8EFF', shape: 'squircle', job: 'Bookkeeping and invoices',
    role: 'Bookkeeper', // LABIB: its role line (wave 2 item 3); Labib has none yet, so its row shows the start of its job
    instructions: 'You keep the books for AppGrowthKit. Categorise expenses, track GST and prepare monthly summaries.',
    // the bookkeeper has no business in the code
    providerId: 'codex', modelId: 'opus', modeId: 'auto', effort: 'high', fast: false, workspace: LEDGER_WS, computerUse: false, autoApprove: 'never', appsOff: ['github'], pinned: false, chief: false,
    createdAt: ago(21 * DAY), updatedAt: ago(5 * DAY),
  },
];

function thread(p: Pick<Thread, 'id' | 'botId' | 'title'> & Partial<Thread>): Thread {
  const bot = bots.find((b) => b.id === p.botId) ?? bots[0]!;
  return {
    providerId: bot.providerId, cwd: bot.workspace, status: 'idle', modeId: 'auto', modelId: bot.modelId ?? 'sonnet', effortId: bot.effort,
    modes: MODES, models: MODELS, efforts: EFFORTS, fastAvailable: bot.providerId === 'claude-code', fast: bot.fast, commands: COMMANDS, source: 'desktop', lastMessagePreview: '', createdAt: T0, updatedAt: T0,
    acpSessionId: `sess_${p.id}`,
    // how full the context is (the composer's ring)
    context: { used: 84_300, size: 200_000 },
    ...p,
  };
}

export function newThreadFor(bot: Bot, id: string, title: string, extra: Partial<Thread> = {}): Thread {
  const now = Date.now();
  return {
    id, botId: bot.id, title, providerId: bot.providerId, cwd: bot.workspace, status: 'idle', modeId: bot.modeId ?? 'auto',
    modelId: bot.modelId ?? 'sonnet', effortId: bot.effort, modes: MODES, models: MODELS, efforts: EFFORTS, fastAvailable: bot.providerId === 'claude-code', fast: bot.fast,
    commands: COMMANDS, source: 'desktop',
    lastMessagePreview: '', createdAt: now, updatedAt: now, ...extra,
  };
}

/** One of each state the Providers page draws: logged in (with and without a ⋯ menu), logged out, not installed,
 * login unknown, and switched off. */
const NO_CAPS = { loadSession: false, image: false, audio: false, embeddedContext: false };
const ACP_CAPS = { loadSession: true, image: true, audio: false, embeddedContext: true };
const ADAPTERS = '/Applications/Labib.app/Contents/Resources/app.asar.unpacked/node_modules/@agentclientprotocol';
/** OpenCode's logins as the core lists them (agent-runtime `builtinLogins`) */
export const OPENCODE_LOGINS: AuthMethod[] = [
  { id: 'opencode-account', name: 'OpenCode account', description: 'Your OpenCode Go plan or Zen balance.', kind: 'terminal' },
  { id: 'opencode-chatgpt', name: 'ChatGPT plan', description: 'Use your ChatGPT Plus or Pro plan in OpenCode.', kind: 'terminal' },
  { id: 'opencode-copilot', name: 'GitHub Copilot plan', description: 'Use the GitHub account that has your Copilot plan.', kind: 'terminal' },
  { id: 'opencode-grok', name: 'Grok account', description: 'Use your Grok account in OpenCode.', kind: 'terminal' },
  { id: 'opencode-login', name: 'Another provider', description: 'Choose from OpenCode’s own list, in its window.', kind: 'terminal' },
  { id: 'opencode-api-key', name: 'OpenCode API key', description: 'A key from your OpenCode console, for the Go plan or Zen.', kind: 'env_var', vars: [{ name: 'OPENCODE_API_KEY', label: 'OpenCode API key', secret: true, optional: false }], link: 'https://opencode.ai/console' },
];

const providers: Provider[] = [
  {
    id: 'claude-code', name: 'Claude Code', description: "Anthropic's coding agent. Uses your Claude subscription or API key.", command: '$node', args: [`${ADAPTERS}/claude-agent-acp/dist/index.js`], env: {},
    icon: 'sparkles', builtin: true, enabled: true, installHint: 'npm i -g @agentclientprotocol/claude-agent-acp', installed: true, authStatus: 'authenticated',
    authMethods: [{ id: 'claude-ai-login', name: 'Claude Subscription' }], capabilities: ACP_CAPS, version: '0.89.1',
    auth: { state: 'logged_in', account: 's***@appgrowthkit.com', plan: 'Max', checkedAt: T0 }, canLogOut: true, keysSaved: [],
    // its CLI is behind npm's latest
    latestVersion: '2.1.30', updateAvailable: true, update: { current: '2.1.24', checkedAt: T0, via: 'claude update', running: false },
  },
  {
    id: 'codex', name: 'Codex', description: "OpenAI's coding agent. Uses your ChatGPT plan or an API key.", command: '$node', args: [`${ADAPTERS}/codex-acp/dist/index.js`], env: {},
    icon: 'code', builtin: true, enabled: true, installHint: 'npm i -g @agentclientprotocol/codex-acp', installed: true, authStatus: 'needs_auth',
    authMethods: [{ id: 'chatgpt', name: 'Sign in with ChatGPT' }], capabilities: ACP_CAPS, version: '2.2.2',
    auth: { state: 'logged_out', checkedAt: T0 }, canLogOut: true, keysSaved: [],
    latestVersion: '0.62.0', updateAvailable: false, update: { current: '0.62.0', checkedAt: T0, via: 'brew upgrade codex', running: false },
  },
  {
    id: 'cursor', name: 'Cursor', description: "Cursor's agent CLI. Uses your Cursor account.", command: 'cursor-agent', args: ['acp'], env: {},
    icon: 'mouse-pointer', builtin: true, enabled: false, installHint: 'curl https://cursor.com/install -fsS | bash', installed: true, authStatus: 'authenticated',
    authMethods: [], capabilities: NO_CAPS, version: '2026.09.18-9a7762b',
    auth: { state: 'logged_in', account: 's***@gmail.com', checkedAt: T0 }, canLogOut: true, keysSaved: [],
  },
  {
    id: 'grok', name: 'Grok', description: "xAI's Grok Build agent. Uses your Grok account or XAI_API_KEY.", command: 'grok', args: ['--permission-mode', 'default', 'agent', '--no-leader', 'stdio'], env: {},
    icon: 'zap', builtin: true, enabled: false, installHint: 'curl -fsSL https://x.ai/cli/install.sh | bash', installed: false, authStatus: 'not_installed',
    authMethods: [], capabilities: NO_CAPS, canLogOut: false, keysSaved: [],
  },
  {
    id: 'copilot', name: 'GitHub Copilot', description: "GitHub's Copilot CLI. Uses your GitHub account's Copilot plan.", command: 'copilot', args: ['--acp'], env: {},
    icon: 'github', builtin: true, enabled: true, installHint: 'npm i -g @github/copilot', installed: true, authStatus: 'authenticated',
    authMethods: [], capabilities: NO_CAPS, version: '1.0.68',
    auth: { state: 'logged_in', account: '@sarthak', plan: 'GitHub CLI', checkedAt: T0 }, canLogOut: false, keysSaved: [],
    // installed some way AppuBot can't update
    latestVersion: '1.0.71', updateAvailable: true, update: { current: '1.0.68', checkedAt: T0, running: false },
  },
  {
    id: 'opencode', name: 'OpenCode', description: 'The open source agent, with the model providers you sign in to.', command: 'opencode', args: ['acp'], env: {},
    // LABIB: Labib's main engine, signed in to an account that holds two plans (`?opencode=free`: nobody signed in)
    icon: 'terminal', builtin: true, enabled: true, installHint: 'npm i -g opencode-ai', installed: true, authStatus: 'authenticated',
    authMethods: OPENCODE_LOGINS, capabilities: NO_CAPS, version: '2.6.7',
    auth: { state: 'logged_in', account: 's***@example.com', plan: 'OpenCode, GitHub Copilot', plans: ['OpenCode', 'GitHub Copilot'], checkedAt: T0 }, canLogOut: true, keysSaved: [],
  },
  {
    // added from the ACP registry, one version behind it
    id: 'goose', name: 'goose', description: 'A local, extensible, open source AI agent that automates engineering tasks',
    command: '/Users/sarthak/Library/Application Support/Labib/agents/goose/1.11.2/goose', args: ['acp'], env: {},
    icon: 'bot', builtin: false, enabled: true, installed: true, authStatus: 'authenticated', authMethods: [{ id: 'oauth', name: 'Sign in', kind: 'agent' }],
    capabilities: ACP_CAPS, version: '1.11.2', canLogOut: false, keysSaved: [], registry: { id: 'goose', version: '1.11.2' },
    latestVersion: '1.12.0', updateAvailable: true, update: { current: '1.11.2', checkedAt: T0, via: 'the ACP registry', running: false },
    iconSvg: MOCK_REGISTRY.find((a) => a.id === 'goose')!.iconSvg,
  },
];

const devices: Device[] = [
  { id: 'dev_iphone', name: "Sarthak's iPhone", platform: 'ios', role: 'full', pairedAt: ago(18 * DAY), lastSeenAt: ago(MIN), lastIp: '100.101.12.44', tailscaleUser: 'sarthak@github', online: true, route: 'tailscale', appVersion: '2026.10.31', pushOn: true },
  { id: 'dev_pixel', name: 'Pixel 8', platform: 'android', role: 'limited', pairedAt: ago(9 * DAY), lastSeenAt: ago(2 * DAY), lastIp: '192.168.1.42', online: false, route: 'lan' },
];

/** Next occurrence of `hour`:00 on one of `days` (0 = Sunday). */
function nextAt(hour: number, days: number[]): number {
  const d = new Date(T0);
  d.setMinutes(0, 0, 0);
  for (let i = 0; i < 8; i++) {
    const c = new Date(d);
    c.setDate(d.getDate() + i);
    c.setHours(hour);
    if (c.getTime() > T0 && days.includes(c.getDay())) return c.getTime();
  }
  return T0 + DAY;
}

const routines: Routine[] = [
  {
    id: IDS.routineInbox, botId: IDS.appu, name: 'Morning inbox digest',
    prompt: 'Check my Mail inbox for anything unread since yesterday. Summarise what needs a reply today and draft short answers for the easy ones.',
    schedule: '0 9 * * 0-4', enabled: true, deliverTo: 'notify', lastRunAt: ago(3 * HOUR), nextRunAt: nextAt(9, [0, 1, 2, 3, 4]), lastThreadId: IDS.main,
    createdAt: ago(30 * DAY), updatedAt: ago(6 * DAY),
  },
  {
    id: IDS.routineInvoices, botId: IDS.ledger, name: 'Weekly invoice reminders',
    prompt: 'Find invoices that are overdue by more than 7 days and draft a polite reminder email for each client.',
    schedule: '0 10 * * 1', enabled: true, deliverTo: 'thread', lastRunAt: ago(7 * DAY), nextRunAt: nextAt(10, [1]), lastThreadId: IDS.ledgerChat,
    createdAt: ago(20 * DAY), updatedAt: ago(20 * DAY),
  },
];

const channels: Channel[] = [
  { id: 'telegram', enabled: true, botId: IDS.appu, status: 'running', allowedUsers: ['sarthak'], pairingCode: '481920', botUsername: 'appu_desk_bot' },
];

const skills: Skill[] = [
  {
    name: 'file-gst-invoice', description: 'Create a GST invoice in Numbers, export it as PDF and file it under invoices/.', source: 'taught', botId: IDS.appu,
    path: `${APPU_WS}/.claude/skills/file-gst-invoice/SKILL.md`, updatedAt: ago(4 * DAY),
    body: '# File a GST invoice\n\n1. Open **Numbers** → `Invoices.numbers`.\n2. Duplicate the last row and fill client, amount and date.\n3. GST is 18% of the amount; total = amount + GST.\n4. File → Export To → PDF, save as `Invoice-<Client>-<NNNN>.pdf` in `invoices/2026/`.\n5. Tell Sarthak the total and ask whether to email it.',
  },
  {
    name: 'summarise-inbox', description: 'Summarise unread Mail and draft quick replies.', source: 'user', botId: IDS.appu,
    path: `${APPU_WS}/.claude/skills/summarise-inbox/SKILL.md`, updatedAt: ago(12 * DAY),
    body: '# Summarise inbox\n\nGroup unread email by sender, flag anything with a deadline, and draft replies under 60 words.',
  },
  {
    name: 'pdf', description: 'Read, merge, split and fill PDF files.', source: 'bundled', botId: IDS.appu,
    path: `${APPU_WS}/.claude/skills/pdf/SKILL.md`, updatedAt: ago(40 * DAY),
    body: '# PDF toolkit\n\nUse `pypdf` for merging/splitting and `pdfplumber` for text extraction.',
  },
];

function mockPermissions(): ComputerStatus['permissions'] {
  const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  const perms = q.get('perms');
  const fresh = q.get('onboarding') === '1' && perms !== 'granted';
  return { accessibility: !fresh, screenRecording: !fresh && perms !== 'missing', inputMonitoring: true };
}

export const computerStatus: ComputerStatus = {
  backend: 'cua-driver', available: true,
  // `?perms=missing`: Screen Recording not granted yet (the chat's setup notice); first-run setup (`?onboarding=1`)
  // starts with neither (`&perms=granted`: both)
  permissions: mockPermissions(),
  screen: { width: 1512, height: 982, scale: 2 }, busy: false, paused: false, liveView: true, background: false,
  // `?botscreens=1`: your AppuBot computer with bots' own screens (Appu working on its own, Ledger's asleep)
  ...(new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('botscreens') === '1' ? {
    onScreenOnly: true,
    screens: [{ botId: IDS.appu, state: 'on' as const, busy: true, activeThreadId: IDS.main }, { botId: IDS.ledger, state: 'asleep' as const, busy: false }],
  } : {}),
};

const system: SystemInfo = {
  rosterFolders: true, // LABIB: the real app always has sidebar sections, so the sample data shows them too
  groupPins: true,
  version: '0.1.0', hostName: HOST_NAME, platform: 'darwin', arch: 'arm64', homeDir: '/Users/sarthak',
  dataDir: '/Users/sarthak/Library/Application Support/Labib',
  tailscale: { installed: true, running: true, ips: [TS_IP], dnsName: TS_DNS, tailnet: 'tail1234.ts.net', loginName: 'sarthak@github' },
  gateway: {
    port: PORT, hosts: [TS_IP, TS_DNS, LAN_IP],
    candidates: [{ host: TS_IP, port: PORT, kind: 'tailscale' }, { host: TS_DNS, port: PORT, kind: 'magicdns' }, { host: LAN_IP, port: PORT, kind: 'lan' }],
  },
  uptimeSec: 3 * 3600 + 17 * 60,
  update: { state: 'up-to-date', checkedAt: Date.now() - 2 * 3600_000 },
};

export const seedFiles: FileAttachment[] = [
  { id: 'f_1', name: 'Invoice-Acme-0042.pdf', mimeType: 'application/pdf', size: 48213, url: '/files/f_1', path: `${APPU_WS}/Invoice-Acme-0042.pdf` },
  { id: 'f_2', name: 'numbers-invoices.png', mimeType: 'image/png', size: 412_877, url: '/files/f_2', path: `${APPU_WS}/screens/numbers-invoices.png`, caption: 'Invoices sheet after the update' },
  { id: 'f_3', name: 'expenses-oct.csv', mimeType: 'text/csv', size: 9_412, url: '/files/f_3', path: `${LEDGER_WS}/exports/expenses-oct.csv` },
  { id: 'f_4', name: 'goa-itinerary.md', mimeType: 'text/markdown', size: 3_108, url: '/files/f_4', path: `${APPU_WS}/trips/goa-itinerary.md` },
  { id: 'f_5', name: 'reply-2026-11-14T09-06-12.ogg', mimeType: 'audio/ogg', size: 44_120, url: '/files/f_5', path: `${APPU_WS}/inbox/reply-2026-11-14T09-06-12.ogg` },
  { id: 'f_6', name: 'voice.wav', mimeType: 'audio/wav', size: 110_400, url: '/files/f_6', path: `${APPU_WS}/inbox/voice.wav` },
];

// LABIB: `?pages=1`: three pages the person asked for, so Pages has a list to open in tabs (feedback 2026-12-21 #1)
const PAGES_PREVIEW = typeof location !== 'undefined' && new URLSearchParams(location.search).get('pages') === '1';
if (PAGES_PREVIEW) {
  seedFiles.push(
    { id: 'f_page_1', name: 'october-spending.html', mimeType: 'text/html', size: 6_200, url: '/files/f_page_1', path: `${LEDGER_WS}/pages/october-spending.html`, caption: 'October spending by week', inPages: true },
    { id: 'f_page_2', name: 'goa-trip.html', mimeType: 'text/html', size: 8_400, url: '/files/f_page_2', path: `${APPU_WS}/pages/goa-trip.html`, caption: 'رحلة غوا: الجدول والميزانية', inPages: true },
    { id: 'f_page_3', name: 'q4-board-summary.html', mimeType: 'text/html', size: 12_900, url: '/files/f_page_3', path: `${APPU_WS}/pages/q4-board-summary.html`, caption: 'Q4 board summary with revenue, hiring and the plan for next year', inPages: true },
  );
}

export const seedMemory: Record<string, string> = {
  [IDS.appu]: '# Memory\n\n- Sarthak runs **AppGrowthKit** from Bengaluru.\n- Invoices are in INR with 18% GST; numbering continues from INV-0042.\n- Accountant: Priya (priya@ledgerworks.in) - CC her on invoices.\n- Prefers short answers and bullet points.\n',
  [IDS.ledger]: '# Memory\n\n- Financial year runs April → March.\n- GST returns (GSTR-1) are due on the 11th.\n',
};

export function permissionRequest(): PermissionRequest {
  const command = 'rm -rf build && npm run build';
  return {
    id: IDS.permission, threadId: IDS.main, botId: IDS.appu, toolCallId: IDS.permissionToolCall,
    title: `Run \`${command}\``, kind: 'execute',
    content: [{ type: 'text', text: 'Deletes the build/ folder and regenerates all invoice templates.' }],
    rawInput: { command },
    options: [
      { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
      { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
    ],
    createdAt: ago(90_000),
  };
}

/* ---------- snapshot ---------- */
export interface Seed {
  snapshot: Snapshot;
  messages: Record<string, Message[]>;
}

/** Claude Code's model list as a session reports it (after `tidyModels`) */
const CLAUDE_MODELS = [
  { id: 'default', name: 'Default (recommended)' }, { id: 'fable', name: 'Fable 5.1' }, { id: 'opus', name: 'Opus 5.5' },
  { id: 'claude-sonnet-5', name: 'Sonnet 5' }, { id: 'claude-haiku-4-5', name: 'Haiku 4.5' },
];

/** `?agents=`: Claude Code signed out with the runtime's logins, Codex missing (or being installed) */
function freshAgent(p: Provider, agents: 'signin' | 'installing'): Provider {
  if (p.id === 'claude-code') {
    return {
      ...p, authStatus: 'needs_auth', auth: { state: 'logged_out', checkedAt: T0 }, canLogOut: false, version: '2.1.331', latestVersion: undefined, updateAvailable: undefined, update: undefined,
      authMethods: [
        { id: 'claude-ai-login', name: 'Claude subscription', description: 'Sign in with your Claude Pro or Max plan in your browser.', kind: 'terminal' },
        { id: 'claude-token', name: 'Paste a token', description: 'Run `claude setup-token` on any computer and paste what it prints (a Claude subscription).', kind: 'env_var', vars: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', label: 'Claude Code token', secret: true, optional: false }] },
        { id: 'anthropic-api-key', name: 'API key', description: 'An Anthropic Console key (API usage billing).', kind: 'env_var', vars: [{ name: 'ANTHROPIC_API_KEY', label: 'Anthropic API key', secret: true, optional: false }] },
      ],
    };
  }
  if (p.id === 'codex') {
    return {
      ...p, installed: false, authStatus: 'not_installed', auth: undefined, installHint: undefined, version: undefined, latestVersion: undefined, updateAvailable: undefined, update: undefined,
      authMethods: [{ id: 'chat-gpt', name: 'ChatGPT plan', description: 'Sign in with your ChatGPT account in your browser.', kind: 'terminal' }],
      ...(agents === 'installing' ? { installing: true } : {}),
    };
  }
  return { ...p };
}

/** `?profile=`: a Claude Code profile with its own account (`providers.profiles`' Add, signed in) */
function withProfile(name: string): { provider: Provider } {
  const base = providers.find((p) => p.id === 'claude-code')!;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'profile';
  return {
    provider: {
      ...base, id: `claude-code@${slug}`, name: `Claude Code · ${name}`, builtin: false, latestVersion: undefined, updateAvailable: undefined, update: undefined,
      auth: { state: 'logged_in', account: `${slug}@example.com`, plan: 'Pro', checkedAt: T0 },
      profile: { of: 'claude-code', name, home: `/Users/sarthak/.claude-${slug}`, source: 'appubot' },
    },
  };
}

export function buildSeed(opts: MockOptions): Seed {
  const messages = buildMessages(opts);
  // Appu has four threads (the current one last sent to), Ledger one, plus a Telegram chat of Ledger's (on its own)
  const threads: Thread[] = [
    thread({ id: IDS.main, botId: IDS.appu, title: 'Acme invoice and GST templates', status: opts.approval ? 'waiting' : opts.working ? 'running' : 'idle', createdAt: ago(3 * HOUR + MIN), lastActiveAt: ago(3 * MIN) }),
    thread({ id: IDS.appuScreens, botId: IDS.appu, title: 'Tidy the Desktop screenshots', createdAt: ago(DAY + 2 * HOUR + MIN), lastActiveAt: ago(DAY + 2 * HOUR) }),
    thread({ id: IDS.appuGoa, botId: IDS.appu, title: 'Goa trip in December', createdAt: ago(3 * DAY + HOUR + MIN), lastActiveAt: ago(3 * DAY + HOUR) }),
    thread({ id: IDS.appuDaily, botId: IDS.appu, title: 'Everyday errands', createdAt: ago(40 * DAY), lastActiveAt: ago(4 * DAY) }),
    thread({ id: IDS.appuRoutines, botId: IDS.appu, title: 'Asana check', status: 'running', lastMessagePreview: '2 new tasks for you: “Logo review” (due Friday) and a comment from Anna on “Budget 2027”.', createdAt: ago(4 * HOUR), lastActiveAt: ago(2 * MIN) }),
    // only where asked for: it is the newest thread, so it would be Appu's current one everywhere
    ...(opts.thread === 'work' ? [thread({ id: IDS.appuWork, botId: IDS.appu, title: 'October expense report', status: 'running', createdAt: ago(20 * MIN), lastActiveAt: ago(MIN) })] : []),
    ...(opts.thread === 'note' || opts.thread === 'question' || opts.thread === 'waits' ? [thread({ id: IDS.appuMidJob, botId: IDS.appu, title: 'October expense report', status: 'running', createdAt: ago(6 * MIN), lastActiveAt: ago(MIN) })] : []),
    // LABIB: `?thread=restarted|gone`: Appu's question from before Labib restarted (Jadawel 1171 #85)
    ...(opts.thread === 'restarted' || opts.thread === 'gone' ? [thread({ id: IDS.appuQuestion, botId: IDS.appu, title: 'Getting started', createdAt: ago(10 * MIN), lastActiveAt: ago(6 * MIN) })] : []),
    // `?thread=failed`: a chat whose latest turn failed on its model (the failure card with its fixes)
    // LABIB: one card of each kind a bot can show (labib/packages/genui)
    ...(opts.thread === 'voice' ? [thread({ id: IDS.appuVoice, botId: IDS.appu, title: 'Voice', createdAt: ago(DAY), lastActiveAt: ago(10 * MIN) })] : []), // LABIB: wave 3 #1
    ...(opts.thread === 'cards' ? [thread({ id: IDS.appuCards, botId: IDS.appu, title: 'Cards', createdAt: ago(10 * MIN), lastActiveAt: ago(MIN) })] : []),
    ...(opts.thread === 'office' ? [thread({ id: IDS.appuCards, botId: OFFICE_ID, title: 'Settings', status: 'waiting', createdAt: ago(10 * MIN), lastActiveAt: ago(MIN) })] : []), // LABIB: the Office manager's cards (mockOffice.ts)
    ...(opts.thread === 'failed' ? [thread({ id: IDS.appuFailed, botId: IDS.appu, title: 'Plan the offsite', status: 'error', createdAt: ago(6 * MIN), lastActiveAt: ago(MIN) })] : []),
    // `?thread=handoff`: a chat where Appu and the user handed Ledger tasks with @Ledger
    ...(opts.thread === 'handoff' ? [thread({ id: IDS.appuHandoff, botId: IDS.appu, title: 'Acme’s October invoice', createdAt: ago(20 * MIN), lastActiveAt: ago(MIN) })] : []),
    thread({ id: IDS.appuMedia, botId: IDS.appu, title: 'Photos, voice notes and a chart of this month’s spending, with a very long title that has to truncate', createdAt: ago(5 * DAY), lastActiveAt: ago(5 * DAY) }),
    thread({ id: IDS.ledgerChat, botId: IDS.ledger, title: 'New chat', createdAt: ago(7 * DAY), lastActiveAt: ago(5 * HOUR) }),
    thread({ id: IDS.expenses, botId: IDS.ledger, title: 'Telegram chat', source: 'channel', channel: 'telegram:4242', createdAt: ago(2 * DAY + 3 * HOUR) }),
    // the film's Pixel has its own chat, where Echo wrote to it directly
    ...(opts.groupsFilm ? [thread({ id: FILM_PIXEL_CHAT, botId: FILM_IDS.pixel, title: 'Launch graphic', createdAt: ago(40 * MIN), lastActiveAt: ago(2 * MIN) })] : []),
  ].map((t) => {
    const list = messages[t.id] ?? [];
    const last = list[list.length - 1];
    const lastText = [...list].reverse().map((m) => messagePreview(m)).find(Boolean) ?? '';
    return { ...t, lastMessagePreview: lastText, updatedAt: last ? last.updatedAt : t.createdAt };
  });
  const many = mockRosterMany() ? rosterExtras({ bot: bots[0]!, thread }) : null;
  if (many) threads.push(...many.threads);

  const characters = mockCharacters();
  const background = !!opts.computer && opts.computer !== 'on-screen';
  const prof = opts.profile ? withProfile(opts.profile) : null;
  // LABIB: OpenCode's second account (`?limits=go`), as Settings › Engines lists it (mockAccounts.ts)
  const openCode = providers.find((p) => p.id === 'opencode')!;
  const more: Provider[] = [...(prof ? [prof.provider] : []), ...(opts.limits === 'go' ? [{ ...openCode, id: 'opencode@work', builtin: false, profile: { of: 'opencode', name: 'Work', home: '/Users/sarthak/.labib/profiles/opencode/work', source: 'appubot' as const }, auth: { state: 'logged_in' as const, account: 'w***@example.org', plans: ['OpenCode Go'], checkedAt: T0 } }] : [])];
  if (prof) for (const t of threads) if (t.botId === IDS.appu) Object.assign(t, { providerId: prof.provider.id, modelId: 'claude-sonnet-5', models: CLAUDE_MODELS });
  const settings = SettingsSchema.parse({
    onboarded: opts.onboarded, theme: opts.theme ?? 'light', computer: { background }, cloudOnly: !!opts.cloudOnly,
    ...(prof ? { defaultProviderId: prof.provider.id, defaultModelId: 'claude-sonnet-5' } : {}),
  });
  const computer: ComputerStatus = !opts.computer ? { ...computerStatus } : {
    ...computerStatus, busy: true, activeThreadId: IDS.main, background,
    ...(opts.computer === 'waiting' ? { waiting: { threadId: IDS.main, app: 'Safari', since: Date.now() } } : {}),
  };

  return {
    snapshot: mockOffice(stressSnapshot({ // LABIB: ?office=1|2|4, the Office manager pinned (mockOffice.ts)
      bots: [...bots, ...(opts.groupsFilm || opts.groupsTalk /* LABIB */ ? (opts.groupsTalk ? TALK_BOTS : FILM_BOTS).map((f, i) => ({ ...bots[1]!, ...f, slug: f.name.toLowerCase(), chief: false, pinned: false, workspace: `/Users/sarthak/Labib/${f.name.toLowerCase()}`, createdAt: ago((10 - i) * DAY), updatedAt: ago(i * HOUR) })) : []), ...(many?.bots ?? [])].map((b) => (mockCharactersWorn() && b.id === IDS.ledger && characters?.[1] ? { ...b, characterId: characters[1].id }
        : opts.longName && b.id === IDS.appu ? { ...b, name: 'Labib the Extraordinarily Thorough Bookkeeping Assistant' }
        : opts.unread && b.id === IDS.ledger ? { ...b, pinned: true }
        : prof && b.id === IDS.appu ? { ...b, providerId: prof.provider.id, modelId: 'claude-sonnet-5' } : { ...b })),
      threads,
      providers: [...providers.map((p) => (opts.agents ? freshAgent(p, opts.agents) : { ...p })), ...more],
      pendingPermissions: opts.approval ? [permissionRequest()] : [],
      computer,
      settings,
      system: { ...system, uptimeSec: system.uptimeSec, ...(opts.updateRequired ? { update: { state: 'up-to-date' as const, checkedAt: Date.now(), required: { message: 'This version of Labib has stopped working. Update to keep using it.' } } } : {}), ...(opts.updateState ? { update: { state: opts.updateState, version: '2026.1118.1', ...(opts.updateState === 'downloading' ? { percent: 42 } : {}) } } : {}), },
      devices: devices.map((d) => ({ ...d })),
      routines: routines.map((r) => ({ ...r })),
      groups: opts.groups ? [{ ...mockGroup(opts.groupsFilm, opts.groupsTalk), ...(opts.groupsPinned ? { pinned: true } : {}) }] : [],
      channels: channels.map((c) => ({ ...c })),
      skills: skills.map((s) => ({ ...s })),
      voice: mockVoiceStatus(),
      ...(characters ? { characters } : {}),
      ...(opts.limits === 'none' ? {} : { limits: mockLimits(opts.limits, [...providers, ...more]) }),
    // LABIB: the preview's Labib switches (cards, the Office manager)
    })),
    messages,
  };
}
