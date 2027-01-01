/**
 * Dev-only: implementations of every gateway method for the mock gateway.
 * Each handler mutates the in-memory db (replacing arrays) and emits the matching events.
 */
import { mockBrowseFolders, mockFileAccessStatus } from './mockFolders'; // LABIB: Settings › Agent capabilities › Folders
import { appendMemory, cleanFormValues, forgetInMemory, formAnswerText, formProblems, handoffNext, historyPage, memoryTemplate, changedTeamFiling /* LABIB */, newTeamFiling /* LABIB */, type TeamFiling /* LABIB */, replaceInMemory, vaultAnswerText, withoutSecrets } from '@appubot/chat-core';
import {
  BotSchema, ProviderSchema, RoutineSchema, SettingsSchema, buildPairUrl, botFolderName, currentChat, messagePreview, newId, slugify, voiceThread,
  type Bot, type Channel, type ComputerStatus, type Device, type FileAttachment, type Group, type GroupMessage, type Message, type MethodName, type MethodParams,
  type ConnectStatus, type SyncStatus /* LABIB */, type MethodResult, type NotificationAccess, type PairingInfo, type Part, type Provider, type Routine, type Skill, type TeachSession, type Thread,
} from '@appubot/protocol';
import { PhotoSettingsSchema /* LABIB */, type SharedPage /* LABIB */, type PhotoSettings /* LABIB */, parseAgentShareUrl /* LABIB */, VaultContactSchema, currentGroupChat, groupChats, cardBrand, type ChatChannel /* LABIB */, type Workspace /* LABIB */, type GitSetup, type MacFilesStatus, type MacLinkStatus, type PcUseStatus /* LABIB */, type ModelEndpoint, type VaultItem } from '@appubot/protocol';
import { GatewayError } from '../lib/gateway';
import { readSkillPackage, SkillPackageError } from '@labib/ui/skillPackage'; // LABIB: Marketplace › Upload skill
import { CORE_ERRORS } from '@labib/outward'; // LABIB: a locked Vault item's refusal, the core's words (#81)
import { cardAfterEvent, type ComponentPart } from '@labib/genui'; // LABIB: a bot's cards in the preview
import type { MockGateway } from './MockGateway';
import { GROUP_ID, mockGroupMessages, newThreadFor } from './mockData';
import { HOST_NAME, IDS, LAN_IP, CODEX_MODES, MODES, PORT, TS_DNS, TS_IP } from './mockIds';
import { resumeAfterPermission, simulateReply } from './mockChat';
import { GONE_QUESTION_ID } from './mockMessages'; // LABIB: ?thread=gone
import { createAppsHandlers } from './mockApps';
import { createConnectorHandlers } from './mockConnectors';
import { createVoiceHandlers } from './mockVoice';
import { createStorageHandlers } from './mockStorage';
import { createCharacterHandlers } from './mockCharacters';
import { createCloudHandlers, createDeviceLoginHandlers } from './mockCloud';
import { mockUsageSummary } from './mockUsage';
import { mockLimits } from './mockLimits';
import { MOCK_FOUND_PROFILES, MOCK_REGISTRY } from './mockRegistry';
import { createDashboardHandlers, mockBoard } from './mockDashboard'; // LABIB: dashboards in the preview
import { createAccountsHandlers, mockSignOut } from './mockAccounts'; // LABIB: shared agent accounts in the preview
import { previewTaskHandlers } from '@labib/ui/tasks'; // LABIB: My tasks in the preview
import { previewNoteHandlers } from '@labib/ui/notes'; // Notes in the preview
import { previewMeetingHandlers } from '@labib/ui/meetings'; // LABIB: Meetings in the preview
import { previewShares } from '@labib/ui/shares'; // LABIB: Settings › Shared pages in the preview
import { previewSharedAgent } from '@labib/ui/agentShare'; // LABIB: sharing an agent in the preview
import { previewLearningHandlers } from '@labib/ui/learningPreview'; // LABIB: learning from conversations in the preview
import { OFFICE_ID } from './mockOffice'; // LABIB: the Office manager captures a task in the preview
import { mockBuilderRun } from './mockLibrary'; // LABIB: the agent builder's interview in the preview
import { mockTakeBack } from './mockPlaces'; // LABIB: a message that waits for a free place
import { mockOutwardGate, mockOutwardRecord } from './mockOutward'; // LABIB: outward actions' countdown in the preview
import { mockPhotoAllowance } from './mockExtras'; // LABIB: the included photos in the preview
import { createKnowledgeHandlers } from './mockKnowledge'; // LABIB: an agent's reference files in the preview

/** AppuBot Connect in the mock: up, with an address of its own. */
let mockChatChannels: ChatChannel[] = []; // LABIB: the preview's other chat channels
let mockConnect: ConnectStatus ={ state: 'up', connectId: 'yj5mla3axvehyrfiphyv447zuu', connectKey: 'mock-key-not-real-0000000000000000000000000', since: Date.now() - 3600_000 };

export type Handlers = { [M in MethodName]: (p: MethodParams<M>) => MethodResult<M> | Promise<MethodResult<M>> };

const OK = { ok: true } as const;
/** `cloudAccount.cacheGet`/`cacheSet` in the mock, by team ('' = the person's own) */
const mockCloudCopies = new Map<string, { data: string; savedAt: number }>();
// LABIB: kept in the tab's sessionStorage too, so a reload stands for a relaunch: `?cloud=waking&on=cloud` then opens on
// the copy (My tasks' kept list with "Updating…" while the computer wakes)
const MOCK_COPIES_KEY = 'appubot.mock.cloudCopies';
try {
  for (const [k, v] of Object.entries(JSON.parse(sessionStorage.getItem(MOCK_COPIES_KEY) ?? '{}') as Record<string, { data: string; savedAt: number }>)) mockCloudCopies.set(k, v);
} catch { /* no sessionStorage (tests): memory only */ }
const keepMockCopies = (): void => { try { sessionStorage.setItem(MOCK_COPIES_KEY, JSON.stringify(Object.fromEntries(mockCloudCopies))); } catch { /* memory only */ } };
/** the Vault (Settings › Vault); `?vault=1` starts with one of each kind */
type MockVaultItem = VaultItem & { secretValues: Record<string, string> };
let mockVault: MockVaultItem[] = typeof location !== 'undefined' && new URLSearchParams(location.search).has('vault') ? [
  { id: 'vlt_gh', kind: 'login', name: 'GitHub', site: 'github.com', username: 'sarthak@example.com', secrets: ['password'], secretValues: { password: 'hunter2' }, createdAt: 1, updatedAt: 1 },
  { id: 'vlt_card', kind: 'card', name: 'Work card', cardholder: 'Sarthak Gupta', expiry: '08/29', secrets: ['number', 'cvc'], hint: '4242', brand: 'Visa', secretValues: { number: '4242424242424242', cvc: '123' }, createdAt: 1, updatedAt: 1 },
  { id: 'vlt_home', kind: 'contact', name: 'Home', contact: { fullName: 'Sarthak Gupta', email: 'sarthak@example.com', phone: '+91 98765 43210', company: '', address1: '12 MG Road', address2: '', city: 'Bengaluru', region: 'Karnataka', postalCode: '560001', country: 'India' }, secrets: [], secretValues: {}, createdAt: 1, updatedAt: 1 },
  { id: 'vlt_oai', kind: 'apiKey', name: 'OpenAI', envName: 'OPENAI_API_KEY', secrets: ['key'], hint: 'x9Qa', secretValues: { key: 'sk-test-x9Qa' }, createdAt: 1, updatedAt: 1 },
] : [];
// LABIB: `?vault=locked`: the API key's secret can't be opened (the key that sealed it is gone), as core `vault.list` says (#81)
if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('vault') === 'locked') {
  mockVault = mockVault.map((i) => (i.id === 'vlt_oai' ? { ...i, hint: undefined, locked: true } : i));
}
/** custom model endpoints (Settings › Agents › Add custom); `?endpoints=1` starts with an Ollama one */
let mockEndpoints: ModelEndpoint[] = typeof location !== 'undefined' && new URLSearchParams(location.search).has('endpoints')
  ? [{ id: 'ep_ollama', kind: 'ollama', name: 'Ollama', baseUrl: 'http://127.0.0.1:11434/v1', models: ['gemma3:12b', 'qwen3-coder:30b'], keySaved: false, providerKey: 'ollama', createdAt: Date.now() }]
  : [];
const mockDiskParam = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('disk') : null;
// LABIB: `&data=<GB>`: this computer's files are that big (a plan's card says when they don't fit)
const mockDataGb = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('data')) : 0;
const MOCK_STORAGE = {
  items: [
    { id: 'files' as const, bytes: mockDataGb > 0 ? mockDataGb * 2 ** 30 : 486_000_000, count: 312, path: '/Users/you/Library/Application Support/Labib/files' },
    { id: 'logs' as const, bytes: 12_400_000, count: 14, path: '/Users/you/Library/Logs/Labib' },
    { id: 'voice' as const, bytes: 1_020_000_000, path: '/Users/you/Library/Application Support/Labib/voice-models' },
    { id: 'agents' as const, bytes: 214_000_000, path: '/Users/you/Library/Application Support/Labib/agents' },
  ],
  threads: { bytes: 18_500_000, count: 24, path: '/Users/you/Library/Application Support/Labib/threads' },
  caches: { bytes: 96_000_000, count: 420, path: '/Users/you/Library/Application Support/Labib/files/.incoming' },
  sessions: { bytes: 64_200_000, count: 18, path: '/Users/you/.claude/projects' },
  disk: mockDiskParam === 'critical'
    ? { totalBytes: 20_000_000_000, freeBytes: 1_400_000_000, usedPct: 93, pressure: 'critical' as const }
    : mockDiskParam === 'high'
      ? { totalBytes: 20_000_000_000, freeBytes: 3_200_000_000, usedPct: 84, pressure: 'high' as const }
      : { totalBytes: 20_000_000_000, freeBytes: 8_400_000_000, usedPct: 58, pressure: 'normal' as const },
};
const notFound = (what: string): GatewayError => new GatewayError('not_found', `${what} not found`);

/** teach mode records everywhere but a browser preview of Linux (`?platform=linux`), which shows the Wayland fallback */
const mockTeachRecords = (): boolean => typeof window === 'undefined' || new URLSearchParams(window.location.search).get('platform') !== 'linux';
const MOCK_NO_RECORDING = 'Recording needs an X11 (Xorg) session: on Wayland, Labib can\'t see clicks and keys in other apps.';

/** LABIB: the preview's share links (`?shares=none` starts with none) */
const mockShares = typeof location !== 'undefined' && new URLSearchParams(location.search).get('shares') === 'none' ? [] : previewShares();
/** a new link, or the one there is */
const mockShare = (of: Pick<SharedPage, 'id' | 'kind' | 'title' | 'bytes' | 'pageId' | 'boardId' | 'botId' | 'botName'>, o: { days?: number; password?: string }): SharedPage => {
  const already = mockShares.find((x) => x.id === of.id);
  if (already) return { ...already };
  const now = Date.now();
  const share: SharedPage = { ...of, url: `https://preview.c.labib.bot/p/${of.pageId ?? of.boardId}`, password: !!o.password, views: 0, createdAt: now, expiresAt: now + (o.days ?? 30) * 86_400_000 };
  mockShares.unshift(share);
  return { ...share };
};
/** a deleted page's or dashboard's link stops */
const dropShare = (of: (x: (typeof mockShares)[number]) => boolean): void => { const i = mockShares.findIndex(of); if (i >= 0) mockShares.splice(i, 1); };

/* LABIB: one Labib on the person's computers in the preview: `?one=here|cloud|other|busy`; `&onemerged=1`: just now, with a backup */
let oneSeen = false;
let oneBack = 0;
/*
 * LABIB: the home (docs/HOME-DESIGN.md) in the preview: `?home=cloud|computer|other`,
 * `&move=up|back|waiting|checking|ask|room|failed`, `&offline=1` (MockGateway.ts: the cloud never answers)
 */
let homeAccepted = false; // said yes to "Make this computer Labib's home?"
const HOME_MOVES: Record<string, NonNullable<SyncStatus['move']>> = {
  up: { to: 'cloud', step: 'copying', part: 0.42 },
  waiting: { to: 'cloud', step: 'waiting' },
  checking: { to: 'cloud', step: 'checking' },
  back: { to: 'computer', step: 'copying', part: 0.6 },
  ask: { to: 'computer', step: 'ask' },
  room: { to: 'cloud', step: 'room', needs: 34_000_000_000 },
  failed: { to: 'cloud', step: 'failed', error: 'The connection dropped' },
};
const HOMES: Record<string, NonNullable<SyncStatus['home']>> = {
  cloud: { where: 'cloud', here: false },
  computer: { where: 'computer', here: true, name: 'Sarthak’s MacBook Pro' },
  other: { where: 'computer', here: false, name: 'Sarthak’s iMac' },
};
function mockHome(q: URLSearchParams): SyncStatus | null {
  const asked = q.get('home');
  const step = q.get('move') ?? '';
  const move = homeAccepted ? undefined : HOME_MOVES[step];
  if (!asked && !move && !homeAccepted) return null;
  const home = HOMES[homeAccepted ? 'computer' : asked ?? (step === 'back' ? 'cloud' : step === 'ask' ? 'other' : 'computer')] ?? HOMES.computer!;
  return { on: true, one: true, lastAt: Date.now() - 3 * 3_600_000, home, runs: home, ...(move ? { move } : {}) };
}

/** LABIB: `&merged=1`: both places' agents just kept, with what changed; `&toobig=1`: files too big to copy */
function mockExtras(q: URLSearchParams): Partial<SyncStatus> {
  return {
    ...(q.get('merged') === '1' ? { one: true, on: true, merged: {
      at: 1_765_000_000_000, kept: 'both' as const, ...(oneSeen ? { seen: true } : {}),
      changed: {
        agents: [{ from: 'Scout', to: 'Scout (this Mac)' }, { from: 'Ledger', to: 'Ledger (this Mac)' }],
        routines: ['Asana check', 'Morning digest', 'Expense report', 'Inbox sweep'],
        keys: [{ from: 'GITHUB_TOKEN', to: 'GITHUB_TOKEN_MAC' }],
      },
    } } : {}),
    ...(q.get('toobig') === '1' ? { tooBig: { count: 3, names: ['product-demo.mov', 'team-offsite-4k.mp4'], limit: 256 * 2 ** 20, away: { count: 1, names: ['team-offsite-4k.mp4'] } } } : {}),
  };
}

function mockSync(): SyncStatus {
  const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  const home = mockHome(q);
  if (home) return { ...home, ...mockExtras(q) };
  const extras = mockExtras(q);
  if (Object.keys(extras).length && !q.get('one')) return { on: false, one: false, ...extras };
  const one = q.get('one');
  if (!one) return { on: false, one: false };
  if (one === 'busy') return { on: true, one: false, waiting: 'busy' };
  return {
    on: true, one: true, lastAt: Date.now() - 40_000,
    runs: one === 'cloud' ? { where: 'cloud', here: false } : one === 'other' ? { where: 'computer', here: false, name: 'Sarthak’s iMac' } : { where: 'computer', here: true, name: 'Sarthak’s MacBook Pro' },
    ...(q.get('onemerged') === '1' ? { merged: { at: Date.now() - 60_000, kept: 'cloud' as const, backup: { path: '/Users/sarthak/Library/Application Support/Labib/backups/Before one Labib', agents: 3, groups: 1 }, ...(oneSeen ? { seen: true } : {}), ...(oneBack ? { broughtBack: oneBack } : {}) } } : {}),
  };
}

export function createHandlers(g: MockGateway): Handlers {
  let registry = MOCK_REGISTRY.map((a) => ({ ...a }));
  let teach: TeachSession | null = null;
  let teachTimer: ReturnType<typeof setInterval> | null = null;
  let pairingTimer: ReturnType<typeof setTimeout> | null = null;
  // LABIB: Browser: each bot's pages in the preview, made on first look (`web.tabs`)
  type MockWeb = { -readonly [K in keyof MethodResult<'web.tabs'>]: MethodResult<'web.tabs'>[K] };
  const mockWeb = new Map<string, MockWeb>();
  const mockWebOf = (botId: string): MockWeb => {
    let w = mockWeb.get(botId);
    if (!w) {
      const threadId = g.db.threads.find((x) => x.botId === botId)?.id ?? IDS.main;
      w = {
        tabs: [
          { id: `${botId}-tab1`, threadId, title: 'Flights from Riyadh to Jeddah', url: 'https://travel.example.com/flights?from=RUH&to=JED', tools: 3, busy: true, loading: false, canBack: true, canForward: false, docked: false },
          { id: `${botId}-tab2`, threadId, title: 'الرياض - ويكيبيديا', url: 'https://ar.wikipedia.org/wiki/%D8%A7%D9%84%D8%B1%D9%8A%D8%A7%D8%B6', tools: 0, busy: false, loading: false, canBack: false, canForward: false, docked: false },
        ],
        sites: [{ threadId, site: 'https://travel.example.com' }],
      };
      mockWeb.set(botId, w);
    }
    return w;
  };

  const bot = (id: string): Bot => {
    const b = g.db.bots.find((x) => x.id === id);
    if (!b) throw notFound('Bot');
    return b;
  };
  const putBot = (b: Bot): Bot => { g.db.bots = g.db.bots.some((x) => x.id === b.id) ? g.db.bots.map((x) => (x.id === b.id ? b : x)) : [...g.db.bots, b]; g.emit('bot.updated', b); return b; };
  const putProvider = (p: Provider): Provider => { g.db.providers = g.db.providers.some((x) => x.id === p.id) ? g.db.providers.map((x) => (x.id === p.id ? p : x)) : [...g.db.providers, p]; g.emit('provider.updated', p); return p; };
  const groupMessages: Record<string, GroupMessage[]> = g.opts.groups ? { [GROUP_ID]: mockGroupMessages(g.opts.groupsFilm, g.opts.groupsTalk) } : {};
  const putGroup = (grp: Group): Group => { g.db.groups = (g.db.groups ?? []).some((x) => x.id === grp.id) ? (g.db.groups ?? []).map((x) => (x.id === grp.id ? grp : x)) : [...(g.db.groups ?? []), grp]; g.emit('group.updated', grp); return grp; };
  // LABIB: a team's members get a sidebar section of its name, as the computer files them (core services/groups.ts)
  const fileSections = (f: TeamFiling | null): void => {
    if (!f) return;
    if (f.folders) { g.db.settings = { ...g.db.settings, rosterFolders: f.folders }; g.emit('settings.updated', g.db.settings); }
    for (const b of g.db.bots.filter((x) => f.bots.includes(x.id))) putBot({ ...b, rosterFolder: f.name });
    for (const grp of (g.db.groups ?? []).filter((x) => f.groups.includes(x.id))) putGroup({ ...grp, rosterFolder: f.name });
  };
  const newTeam = (grp: Group): Group => { putGroup(grp); fileSections(newTeamFiling(g.db.settings.rosterFolders, grp)); return grp; };
  const putRoutine = (r: Routine): Routine => { g.db.routines = g.db.routines.some((x) => x.id === r.id) ? g.db.routines.map((x) => (x.id === r.id ? r : x)) : [...g.db.routines, r]; g.emit('routine.updated', r); return r; };
  const putDevice = (d: Device): Device => { g.db.devices = g.db.devices.some((x) => x.id === d.id) ? g.db.devices.map((x) => (x.id === d.id ? d : x)) : [...g.db.devices, d]; g.emit('device.updated', d); return d; };
  const putSkill = (k: Skill): Skill => {
    const same = (x: Skill): boolean => x.name === k.name && x.botId === k.botId;
    g.db.skills = g.db.skills.some(same) ? g.db.skills.map((x) => (same(x) ? k : x)) : [...g.db.skills, k];
    g.emit('skill.updated', k);
    return k;
  };
  const putComputer = (patch: Partial<ComputerStatus>): ComputerStatus => { g.db.computer = { ...g.db.computer, ...patch }; g.emit('computer.status', g.db.computer); return g.db.computer; };
  const putTeach = (t: TeachSession): TeachSession => { teach = t; g.emit('teach.updated', t); return t; };
  const addFile = (path: string, caption?: string): FileAttachment => {
    const id = newId('f');
    const name = path.split('/').pop() || 'file';
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    const mime: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', csv: 'text/csv', md: 'text/markdown', txt: 'text/plain' };
    const f: FileAttachment = { id, name, mimeType: mime[ext] ?? 'application/octet-stream', size: 10_000 + Math.round(Math.random() * 90_000), url: `/files/${id}`, path, caption };
    g.files = [f, ...g.files];
    g.emit('file.created', f);
    return f;
  };
  const saveSkill = (botId: string, name: string, description: string, body: string, source?: Skill['source']): Skill => {
    const b = bot(botId);
    const slug = slugify(name);
    const prev = g.db.skills.find((x) => x.name === slug && x.botId === botId);
    return putSkill({ name: slug, description, body, botId, source: source ?? prev?.source ?? 'user', path: `${b.workspace}/.claude/skills/${slug}/SKILL.md`, updatedAt: Date.now() });
  };
  const userMessage = (threadId: string, text: string, images: { mimeType: string; data: string }[], via: Message['via'] = 'desktop', extra: Part[] = []): Message => {
    const now = Date.now();
    const parts: Part[] = [{ type: 'text', text }, ...extra, ...images.map((i): Part => ({ type: 'image', mimeType: i.mimeType, data: i.data }))];
    return { id: newId('msg'), threadId, role: 'user', parts, status: 'complete', via, createdAt: now, updatedAt: now };
  };
  const newThread = (botId: string): Thread => {
    const t = newThreadFor(bot(botId), newId('th'), 'New thread', { lastActiveAt: Date.now() });
    g.db.threads = [...g.db.threads, t];
    g.messages[t.id] = [];
    g.emit('thread.updated', t);
    return t;
  };
  /** Where turns that name no thread go (the gateway's `threads.chatFor`): the bot's current thread, made on first use. */
  const chatFor = (botId: string): Thread => currentChat(g.db.threads, botId) ?? newThread(botId);
  const today = (): string => new Date().toISOString().slice(0, 10);
  /** the agent-only memory tools act as Appu */
  const memPath = (): string => `${bot(IDS.appu).workspace}/MEMORY.md`;
  const appuMemory = (): string => g.memory[IDS.appu] ?? memoryTemplate(bot(IDS.appu).name);
  const startRun = (threadId: string, text: string, via: Message['via'], images: { mimeType: string; data: string }[] = [], extra: Part[] = []): { userMessage: Message; agentMessageId: string } => {
    g.thread(threadId);
    const um = userMessage(threadId, text, images, via, extra);
    g.addMessage(um);
    g.patchThread(threadId, { status: 'running', lastMessagePreview: messagePreview(um) });
    const agentMessageId = newId('msg');
    if (!mockBuilderRun(g, threadId, agentMessageId, text)) simulateReply(g, threadId, agentMessageId, text); // LABIB: the agent builder's scripted interview
    return { userMessage: um, agentMessageId };
  };
  const stopTeachTimer = (): void => { if (teachTimer) clearInterval(teachTimer); teachTimer = null; };
  /** writes the skill a little later, like the bot would */
  const learnTeach = (cur: TeachSession): TeachSession => {
    const summarizing = putTeach({ ...cur, status: 'summarizing' });
    g.later(() => {
      const skill = saveSkill(cur.botId, cur.name, cur.goal || `Taught workflow: ${cur.name}`,
        `# ${cur.name}\n\n${cur.goal ? `Goal: ${cur.goal}\n\n` : ''}${Array.from({ length: Math.max(3, cur.stepCount) }, (_, i) => `${i + 1}. Recorded step ${i + 1}`).join('\n')}\n`, 'taught');
      putTeach({ ...summarizing, status: 'done', endedAt: Date.now(), skillName: skill.name });
    }, 2500);
    return summarizing;
  };

  // LABIB: one synced Labib (docs/SYNC-PLAN.md): a cloud computer's methods; the preview has no sync.
  // `?one=here|cloud|other|busy` (with `?cloud=running`): as if this computer and the cloud computer were one Labib, or waited to be
  const syncOff = (): never => { throw new GatewayError('unavailable', 'Sync is off on this computer.'); };
  return {
    'sync.status': () => mockSync(),
    'sync.seen': () => { oneSeen = true; const s = mockSync(); g.emit('sync.updated', s); return s; },
    'sync.bringBack': async () => { await new Promise((r) => setTimeout(r, 1200)); oneBack = Date.now(); g.emit('sync.updated', mockSync()); return { agents: 3, failed: [] }; },
    'sync.hello': syncOff, 'sync.keys': syncOff, 'sync.receive': syncOff, 'sync.missing': syncOff, 'sync.wanted': syncOff, 'sync.phonesRemoved': () => [],
    'sync.digest': syncOff, 'sync.home': (p) => { if (p?.here) homeAccepted = true; const s = mockSync(); g.emit('sync.updated', s); return s; }, 'sync.blob': syncOff, 'sync.putBlob': syncOff,
    /* ---------- the window's saved copies of cloud computers (in memory here; the Mac keeps them sealed on disk) ---------- */
    'cloudAccount.cacheGet': (p) => mockCloudCopies.get(p.team ?? '') ?? null,
    'cloudAccount.cacheSet': (p) => {
      if (p.data) mockCloudCopies.set(p.team ?? '', { data: p.data, savedAt: Date.now() }); else mockCloudCopies.delete(p.team ?? '');
      keepMockCopies(); // LABIB
      return OK;
    },
    // the mock has no gateway to frame a kept page from: its cloud pages show their "can't be shown" line
    'cloudAccount.pageGet': () => null,
    'cloudAccount.pageSet': () => { throw new Error('Pages aren’t kept in the mock.'); },
    /* ---------- encrypted backups ---------- */
    'backup.status': () => ({ every: 'off' as const, keep: 5, folder: '/Users/labib/Backups', hasPassword: false, running: false, canRestore: true, backups: [] }),
    'backup.configure': () => ({ every: 'off' as const, keep: 5, folder: '/Users/labib/Backups', hasPassword: true, running: false, canRestore: true, backups: [] }),
    'backup.run': () => ({ every: 'off' as const, keep: 5, folder: '/Users/labib/Backups', hasPassword: true, running: false, lastAt: Date.now(), canRestore: true, backups: [] }),
    'backup.delete': () => ({ every: 'off' as const, keep: 5, folder: '/Users/labib/Backups', hasPassword: true, running: false, canRestore: true, backups: [] }),
    'backup.download': () => { throw new Error('Not available in mock'); },
    'backup.restore': () => ({ restarting: true }),
    'user.about.get': () => ({ about: '# About you\n\n', path: '/Users/labib/ABOUT-YOU.md' }),
    'user.about.set': () => OK,
    'agent.memory.recall': () => ({ how: 'words' as const, results: [] }),
    'system.load': () => ({ cpu: 0.14, cores: 8, memory: { used: 4 * 1024 ** 3, total: 16 * 1024 ** 3 }, disk: { used: 42 * 1024 ** 3, total: 256 * 1024 ** 3 } }),
    // LABIB: the preview's dashboards, kept and changed (dev/mockDashboard.ts; feedback 2026-12-29 #5)
    ...createDashboardHandlers(g, (boardId) => dropShare((x) => x.boardId === boardId)),
    'search.messages': () => ({ hits: [], indexing: false }),
    // LABIB: the files shared in the sample chats, by name (the search's Files)
    'files.library': (p) => {
      const q = p.query?.toLowerCase() ?? '';
      const items = Object.values(g.messages).flat().flatMap((m) => m.parts.flatMap((x, part) => {
        if (x.type !== 'file' || (q && !x.file.name.toLowerCase().includes(q))) return [];
        const botId = g.db.threads.find((th) => th.id === m.threadId)?.botId;
        const mime = x.file.mimeType;
        return botId ? [{ key: `${m.id}:${part}`, threadId: m.threadId, botId, messageId: m.id, part, from: m.role === 'user' ? 'you' as const : 'bot' as const, kind: mime.startsWith('image/') ? 'image' as const : 'file' as const, createdAt: m.createdAt, file: x.file }] : [];
      }));
      return { items: items.slice(0, p.limit ?? 60), total: items.length, indexing: false };
    },
    'files.libraryPlaces': () => ({ total: 0, recent: 0, shared: 0, bots: [], workflows: [], indexing: false }),
    'files.picture': () => { throw new Error('Not available in mock'); },
    'files.delete': () => ({ deleted: [], failed: [] }),
    // LABIB: Delete page (feedback 2026-12-29 #3): gone from Pages, its link stopped, and its chat says so
    'files.deletePage': (p) => {
      const page = g.files.find((f) => f.id === p.id);
      if (!page) return { deleted: [] };
      g.files = g.files.filter((f) => f.id !== p.id);
      for (const m of Object.values(g.messages).flat()) for (const x of m.parts) if (x.type === 'page' && x.file.id === p.id) x.file = { ...x.file, deleted: true };
      dropShare((x) => x.pageId === p.id);
      g.emit('file.updated', { ...page, inPages: false, deleted: true });
      return { deleted: [p.id] };
    },
    'files.saveToDownloads': () => ({ path: '/Users/labib/Downloads/file' }),
    'files.folders': () => ({ rev: 0, folders: [], stats: {} }),
    'files.folderChange': () => ({ rev: 0, folders: [], stats: {} }),
    'agent.library.folders': () => ({ text: 'No folders yet.' }),
    'agent.photos.make': () => ({ paths: ['/home/labib/outbox/photo.png'], model: 'google/gemini-3.1-flash-image', left: 25 }), // LABIB: photos by API
    'agent.library.organize': () => ({ text: 'Done.' }),
    'routines.runs': () => [],
    'workflows.list': () => [],
    'workflows.create': () => { throw new Error('Not available in mock'); },
    'workflows.update': () => { throw new Error('Not available in mock'); },
    'workflows.delete': () => OK,
    'workflows.versions': () => [],
    'workflows.version': () => { throw new Error('Not available in mock'); },
    'workflows.restore': () => { throw new Error('Not available in mock'); },
    'workflows.folders': () => ({ folders: [], placement: {} }),
    'workflows.folder': () => ({ folders: [], placement: {} }),
    'workflows.run': () => { throw new Error('Not available in mock'); },
    'workflows.runs': () => [],
    'workflows.stop': () => { throw new Error('Not available in mock'); },
    'workflows.retry': () => { throw new Error('Not available in mock'); },
    'workflows.answer': () => { throw new Error('Not available in mock'); },
    'workflows.chat.get': () => { throw new Error('Not available in mock'); },
    'workflows.chat.send': () => { throw new Error('Not available in mock'); },
    'workflows.chat.stop': () => { throw new Error('Not available in mock'); },
    'workflows.chat.pick': () => { throw new Error('Not available in mock'); },
    'workflows.places': () => [],
    'workflows.roles': () => [],
    'agent.workflows.list': () => ({ text: 'No workflows yet.' }),
    'agent.workflows.get': () => ({ text: '' }),
    'agent.workflows.create': () => ({ id: 'wf_1', text: 'Created workflow.' }),
    'agent.workflows.update': () => ({ id: 'wf_1', text: 'Updated workflow.' }),
    'agent.workflows.edit': () => ({ text: 'Edited workflow.' }),
    'agent.workflows.run': () => ({ runId: 'wfr_1', text: 'Started workflow.' }),
    'agent.workflows.runs': () => ({ text: 'No runs yet.' }),
    'api.status': () => ({ url: 'http://127.0.0.1:7890/api/v1', keys: [], mcp: false, mcpConfig: '{}', tailscale: false }),
    'api.createKey': () => ({ key: 'abk_mock', status: { url: 'http://127.0.0.1:7890/api/v1', keys: [], mcp: false, mcpConfig: '{}', tailscale: false } }),
    'api.revokeKey': () => ({ url: 'http://127.0.0.1:7890/api/v1', keys: [], mcp: false, mcpConfig: '{}', tailscale: false }),
    'api.set': () => ({ url: 'http://127.0.0.1:7890/api/v1', keys: [], mcp: false, mcpConfig: '{}', tailscale: false }),
    'vault.managers': () => ({ managers: [{ id: 'onepassword' as const, connected: false, vaults: [] }, { id: 'bitwarden' as const, connected: false, vaults: [] }] }),
    'vault.managers.connect': (p) => ({ id: p.id, connected: true, vaults: [] }),
    'vault.managers.disconnect': () => OK,

    /* ---------- bots ---------- */
    'bots.list': () => g.db.bots,
    'bots.create': (p) => {
      const now = Date.now();
      const slug = botFolderName(p.name); // LABIB: as the core names a new bot's folder
      const b = BotSchema.parse({ ...p, fast: p.fast ?? g.db.settings.defaultFast, id: newId('bot'), slug, workspace: `/Users/sarthak/Labib/${slug}`, createdAt: now, updatedAt: now });
      g.memory[b.id] = memoryTemplate(b.name);
      return putBot(b);
    },
    'bots.update': (p) => {
      const next = BotSchema.parse({ ...bot(p.id), ...p.patch, id: p.id, updatedAt: Date.now() });
      // '' takes a character off
      if (!next.characterId) delete next.characterId;
      return putBot(next);
    },
    'bots.delete': (p) => {
      bot(p.id);
      g.db.bots = g.db.bots.filter((b) => b.id !== p.id);
      g.db.threads = g.db.threads.filter((t) => t.botId !== p.id);
      g.db.skills = g.db.skills.filter((k) => k.botId !== p.id);
      g.db.routines = g.db.routines.filter((r) => r.botId !== p.id);
      g.emit('bot.deleted', { id: p.id });
      return OK;
    },
    'bots.duplicate': (p) => {
      const src = bot(p.id);
      const now = Date.now();
      const copy = BotSchema.parse({ ...src, id: newId('bot'), name: `${src.name} copy`, slug: `${src.slug}-copy`, shared: undefined, createdAt: now, updatedAt: now });
      return putBot(copy);
    },
    'bots.memory.get': (p) => ({ memory: g.memory[p.id] ?? '', path: `${bot(p.id).workspace}/MEMORY.md` }),
    'bots.memory.set': (p) => { const b = bot(p.id); g.memory[p.id] = p.memory.trim() ? p.memory : memoryTemplate(b.name); return OK; },
    'bots.history': (p) => {
      bot(p.id);
      const lists = g.db.threads.filter((t) => t.botId === p.id && t.source !== 'channel').map((t) => g.threadMessages(t.id));
      const page = historyPage(lists.flat(), { before: p.before, limit: p.limit ?? 100, since: p.since, max: 1000 });
      return structuredClone(page);
    },

    /* ---------- threads ---------- */
    'threads.list': (p) => g.db.threads.filter((t) => !p?.botId || t.botId === p.botId).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, p?.limit ?? 100),
    'threads.create': (p) => chatFor(p.botId),
    // LABIB: the agent's voice conversation, made on first use (wave 4)
    'threads.voice': (p) => voiceThread(g.db.threads, p.botId) ?? (() => {
      const t = newThreadFor(bot(p.botId), newId('th'), 'New thread', { voice: true, lastActiveAt: 0 });
      g.db.threads = [...g.db.threads, t];
      g.messages[t.id] = [];
      g.emit('thread.updated', t);
      return t;
    })(),
    'threads.callEnded': (p) => { g.thread(p.id); return OK; }, // LABIB: the computer remembers from the call (wave 4)
    'threads.start': (p) => {
      const cur = currentChat(g.db.threads, p.botId);
      // an empty current thread is reused
      if (!p.fresh && cur && !g.threadMessages(cur.id).length) return g.patchThread(cur.id, { lastActiveAt: Date.now(), ...(p.quiet ? { quiet: true } : {}) });
      const made = newThread(p.botId);
      return p.quiet ? g.patchThread(made.id, { quiet: true }) : made;
    },
    'threads.history': (p) => {
      g.thread(p.id);
      return structuredClone(historyPage(g.threadMessages(p.id), { before: p.before, limit: p.limit ?? 100 }));
    },
    'threads.get': (p) => ({ thread: g.thread(p.id), messages: structuredClone(g.threadMessages(p.id)) }),
    'threads.commands': (p) => ({ commands: g.db.threads.find((t) => t.id === p.id)?.commands ?? [] }),
    'threads.messages': (p) => {
      g.thread(p.id);
      const list = g.threadMessages(p.id).filter((m) => p.before === undefined || m.createdAt < p.before);
      return structuredClone(list.slice(-(p.limit ?? 200)));
    },
    'threads.rename': (p) => g.patchThread(p.id, { title: p.title }),
    'threads.delete': (p) => {
      g.thread(p.id);
      if (p.ifEmpty && g.threadMessages(p.id).length) return { ok: true as const, kept: true }; // LABIB: wave 5 fix
      g.runs.drop(p.id);
      g.db.threads = g.db.threads.filter((t) => t.id !== p.id);
      g.db.pendingPermissions = g.db.pendingPermissions.filter((x) => x.threadId !== p.id);
      delete g.messages[p.id];
      g.emit('thread.deleted', { id: p.id });
      return OK;
    },
    'threads.deleteMessage': (p) => {
      const list = g.messages[p.threadId];
      if (list) g.messages[p.threadId] = list.filter((m) => m.id !== p.messageId);
      g.emit('message.deleted', { threadId: p.threadId, messageId: p.messageId });
      return OK;
    },
    'threads.setMode': (p) => g.patchThread(p.id, { modeId: p.modeId }),
    'threads.setModel': (p) => g.patchThread(p.id, { modelId: p.modelId }),
    'threads.setEffort': (p) => g.patchThread(p.id, { effortId: p.effortId }),
    // a thread's goal (?goal=active|paused|done|blocked seeds one on the first chat)
    'threads.goal': (p) => {
      const cur = g.db.threads.find((x) => x.id === p.id);
      if (!cur?.goal) throw notFound('Goal');
      const now = Date.now();
      const goal = p.action === 'clear' ? undefined
        : { ...cur.goal, status: p.action === 'pause' ? 'paused' as const : p.action === 'stop' ? 'stopped' as const : 'active' as const, note: p.action === 'pause' ? 'Paused by you' : undefined, updatedAt: now };
      return g.patchThread(p.id, { goal });
    },
    'threads.setFast': (p) => {
      const t = g.patchThread(p.id, { fast: p.fast });
      putBot(BotSchema.parse({ ...bot(t.botId), fast: p.fast, updatedAt: Date.now() }));
      return t;
    },
    'threads.warm': (p) => {
      if (p.threadId) g.thread(p.threadId); else chatFor(p.botId);
      return OK;
    },

    /* ---------- chat ---------- */
    'chat.send': (p) => {
      if (g.opts.unsent) throw new Error('The computer turned the message away'); // LABIB: ?unsent=1
      // a named thread continues (and becomes the bot's current one); else the current thread takes it
      const named = p.threadId ? g.thread(p.threadId) : undefined;
      const t = named ?? chatFor(p.botId ?? '');
      if (t.source !== 'channel' && !t.voice) g.patchThread(t.id, { lastActiveAt: Date.now() }); // LABIB: a call's turns leave the chat as it was
      // a spoken message keeps its recording (voice mode)
      const rec = p.voice ? g.files.find((f) => f.id === p.voice!.recordingId) : undefined;
      if (p.voice && !rec) throw notFound('File');
      const voice: Part[] = rec ? [{ type: 'voice', file: rec, durationMs: p.voice!.durationMs, kind: 'recording', transcript: p.text }] : [];
      // LABIB: attached files (uploaded first) as the message's file parts, each in the bot's inbox as the computer puts it
      for (const a of p.attachments ?? []) {
        const f = g.files.find((x) => x.id === a.id);
        if (!f) throw notFound('File');
        voice.push({ type: 'file', file: { ...f, path: `${bot(t.botId).workspace}/inbox/${f.name}` } });
      }
      // "@Ledger …" in a bot's chat: Ledger takes it (the gateway's HandoffService), its answer comes back here in its name
      const handoff = t.source === 'channel' ? null : handoffNext({ text: p.text, from: 'user', chatBotId: t.botId, bots: g.db.bots, hop: 0 });
      if (!handoff?.to.length) return startRun(t.id, p.text, 'desktop', p.images ?? [], voice);
      const um = userMessage(t.id, p.text, p.images ?? [], 'desktop', voice);
      g.addMessage(um);
      g.patchThread(t.id, { lastMessagePreview: messagePreview(um) });
      const ids = handoff.to.map((b, i) => {
        const at = Date.now() + 1 + i;
        const reply: Message = { id: newId('msg'), threadId: t.id, role: 'agent', parts: [], status: 'streaming', via: 'bot', from: { botId: b.id, name: b.name }, createdAt: at, updatedAt: at };
        g.addMessage(reply);
        g.later(() => {
          g.setMessagePart(t.id, reply.id, 0, { type: 'text', text: `Checked it: the numbers add up, and **GST is 18%** as it should be. Nothing for you to do.` });
          g.completeMessage(t.id, reply.id, 'complete');
          g.patchThread(t.id, { lastMessagePreview: messagePreview(g.findMessage(t.id, reply.id)!) });
        }, 2600 + i * 900);
        return reply.id;
      });
      if (handoff.chatBot) simulateReply(g, t.id, newId('msg'), p.text);
      return { userMessage: um, agentMessageId: ids[0]! };
    },
    'chat.cancel': (p) => {
      g.thread(p.threadId);
      if (p.messageId && mockTakeBack(g, p.threadId, p.messageId)) return { ...OK, removed: true }; // LABIB: `?place=`
      if (!g.runs.cancel(p.threadId)) g.patchThread(p.threadId, { status: 'idle' });
      return OK;
    },
    'chat.hold': () => OK,
    'chat.answer': (p) => {
      // LABIB: ?thread=gone: the computer no longer has the question (Labib restarted since it was asked)
      if (p.questionId === GONE_QUESTION_ID) throw notFound('Question');
      for (const [threadId, list] of Object.entries(g.messages)) {
        for (const m of list) {
          const idx = m.parts.findIndex((x) => x.type === 'question' && x.questionId === p.questionId);
          const part = m.parts[idx];
          if (part && part.type === 'question') {
            g.setMessagePart(threadId, m.id, idx, { ...part, answer: p.answer });
            return OK;
          }
        }
      }
      throw notFound('Question');
    },
    'chat.answerForm': (p) => {
      for (const [threadId, list] of Object.entries(g.messages)) {
        for (const m of list) {
          const idx = m.parts.findIndex((x) => x.type === 'question' && x.questionId === p.questionId);
          const part = m.parts[idx];
          if (!part || part.type !== 'question' || !part.form) continue;
          const form = part.form;
          if (p.decline) { g.setMessagePart(threadId, m.id, idx, { ...part, answer: 'Declined', declined: true }); return OK; }
          if (p.savedId) { g.setMessagePart(threadId, m.id, idx, { ...part, answer: vaultAnswerText('picked', form.vault?.saved.find((x) => x.id === p.savedId)?.name ?? 'it'), savedId: p.savedId }); return OK; }
          const values = cleanFormValues(form.fields, p.values ?? {});
          const problems = formProblems(form, values);
          if (Object.keys(problems).length) throw new GatewayError('invalid_params', Object.values(problems)[0]!, { problems });
          const answer = form.kind === 'vault' ? vaultAnswerText('saved', String(values.name ?? 'it')) : formAnswerText(form.fields, values);
          g.setMessagePart(threadId, m.id, idx, { ...part, answer, values: withoutSecrets(form.fields, values), ...(form.kind === 'vault' ? { savedId: 'vlt_mock_new' } : {}) });
          return OK;
        }
      }
      throw notFound('Question');
    },

    /* ---------- permissions ---------- */
    'permissions.list': () => g.db.pendingPermissions,
    'permissions.respond': (p) => {
      const perm = g.db.pendingPermissions.find((x) => x.id === p.id);
      if (!perm) throw notFound('Permission request');
      const option = perm.options.find((o) => o.optionId === p.optionId);
      if (!option) throw new GatewayError('bad_request', `Unknown option ${p.optionId}`);
      g.db.pendingPermissions = g.db.pendingPermissions.filter((x) => x.id !== p.id);
      g.emit('permission.resolved', { id: p.id, optionId: p.optionId, by: 'desktop' });
      g.patchThread(perm.threadId, { status: 'running' });
      resumeAfterPermission(g, perm, option.kind === 'allow_once' || option.kind === 'allow_always');
      return OK;
    },

    // LABIB: Labib in Chrome: no browser asks to sign in to the preview, and none shares a tab with it
    'signin.list': () => ({ items: [] }),
    'signin.answer': () => OK,
    'tabs.sync': (p) => ({ tabs: p.tabs.map((x, i) => ({ tabId: x.tabId, ref: `c${i + 1}` })) }),
    'tabs.result': () => OK,

    // LABIB: a bot's outward actions counting down with Undo (dev/mockOutward.ts, the core's own gate)
    'outward.list': () => ({ items: mockOutwardGate(g).list() }),
    // LABIB: Stop all agents, and the day's count of automatic work
    'agents.stopAll': () => {
      const at = g.db.threads.filter((x) => x.status === 'running' || x.status === 'waiting');
      for (const x of at) if (!g.runs.cancel(x.id)) g.patchThread(x.id, { status: 'idle' });
      g.db.settings = { ...g.db.settings, agentsPaused: true };
      g.emit('settings.updated', g.db.settings);
      return { stopped: at.length };
    },
    'agents.brake': () => ({ why: g.db.settings.agentsPaused ? 'paused' as const : null, today: 12, limit: g.db.settings.dailyOwnRuns }),
    'outward.history': () => ({ items: mockOutwardRecord(g).list() }),
    'outward.undo': (p) => ({ undone: mockOutwardGate(g).undo(p.id, 'desktop') }),

    /* ---------- providers ---------- */
    'providers.list': () => g.db.providers,
    // LABIB: four permission choices
    'providers.choices': (p) => (p.id === 'codex' ? { models: [{ id: 'gpt-5.5', name: 'GPT-5.5' }, { id: 'gpt-5.5-mini', name: 'GPT-5.5 mini' }], efforts: [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }], modes: CODEX_MODES } : { models: [], efforts: [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }], modes: MODES }),
    'providers.refresh': () => {
      const now = Date.now();
      g.db.providers = g.db.providers.map((p) => (p.auth ? { ...p, auth: { ...p.auth, checkedAt: now } } : p));
      g.emit('providers.updated', g.db.providers);
      return g.db.providers;
    },
    'providers.upsert': (p) => {
      const prev = g.db.providers.find((x) => x.id === p.id);
      return putProvider(ProviderSchema.parse({ ...prev, ...p, installed: prev?.installed ?? true, authStatus: prev?.authStatus ?? 'unknown' }));
    },
    'endpoints.list': () => mockEndpoints,
    'endpoints.probe': (p) => {
      const base = p.baseUrl.replace(/\/+$/, '');
      const baseUrl = /\/v1$/.test(base) ? base : `${base}/v1`;
      return base.includes('11434')
        ? { ok: true, models: ['gemma3:12b', 'llama3.2:3b', 'qwen3-coder:30b'], baseUrl }
        : base.includes('1234')
          ? { ok: true, models: ['openai/gpt-oss-20b', 'qwen/qwen3-coder-30b'], baseUrl }
          : { ok: false, models: [], baseUrl, error: 'Nothing answers at that address. Is the server running?' };
    },
    'endpoints.save': (p) => {
      const prev = mockEndpoints.find((e) => e.id === p.id);
      const e = {
        id: prev?.id ?? `ep_${Date.now().toString(36)}`, kind: p.kind, name: p.name, baseUrl: p.baseUrl, models: p.models,
        keySaved: p.apiKey === undefined ? !!prev?.keySaved : !!p.apiKey, providerKey: prev?.providerKey ?? (p.kind === 'openai' ? p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') : p.kind),
        createdAt: prev?.createdAt ?? Date.now(),
      };
      mockEndpoints = prev ? mockEndpoints.map((x) => (x.id === e.id ? e : x)) : [...mockEndpoints, e];
      return e;
    },
    'endpoints.delete': (p) => {
      mockEndpoints = mockEndpoints.filter((e) => e.id !== p.id);
      return OK;
    },
    'providers.delete': (p) => {
      g.db.providers = g.db.providers.filter((x) => x.id !== p.id);
      g.emit('providers.updated', g.db.providers);
      return OK;
    },
    'providers.install': (p) => {
      const prev = g.db.providers.find((x) => x.id === p.id);
      if (!prev) throw notFound('Provider');
      putProvider({ ...prev, installing: true });
      return new Promise((done) => g.later(() => {
        putProvider({ ...prev, installing: undefined, installed: true, authStatus: 'needs_auth', version: prev.version ?? '0.18.4', lastError: undefined, auth: { state: 'logged_out', checkedAt: Date.now() } });
        done({ ok: true, output: `${prev.name} is installed. Sign in to start using it.` });
      }, 1200));
    },
    'providers.authenticate': (p) => {
      const prev = g.db.providers.find((x) => x.id === p.id);
      if (!prev) throw notFound('Provider');
      g.later(() => putProvider({ ...prev, authStatus: 'authenticated', lastError: undefined, auth: { state: 'logged_in', account: 's***@example.com', checkedAt: Date.now() } }), 900);
      return { ok: true, message: `Signed in to ${prev.name}.` };
    },
    'providers.setKeys': (p) => {
      const prev = g.db.providers.find((x) => x.id === p.id);
      if (!prev) throw notFound('Provider');
      g.later(() => putProvider({ ...prev, authStatus: 'authenticated', lastError: undefined, keysSaved: Object.keys(p.values) }), 600);
      return { ok: true, message: `${prev.name} is signed in with your key.` };
    },
    'providers.clearKeys': (p) => {
      const prev = g.db.providers.find((x) => x.id === p.id);
      if (!prev) throw notFound('Provider');
      putProvider({ ...prev, keysSaved: [] });
      return { ok: true };
    },
    'providers.profiles': () => ({
      found: MOCK_FOUND_PROFILES.filter((f) => !g.db.providers.some((p) => p.profile?.home === f.home)),
    }),
    'providers.addProfile': (p) => {
      const base = g.db.providers.find((x) => x.id === p.of);
      if (!base) throw notFound('Provider');
      const slug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'profile';
      const home = p.home ?? `/Users/sarthak/Library/Application Support/Labib/profiles/${p.of}/${slug}`;
      const found = MOCK_FOUND_PROFILES.find((f) => f.home === home);
      return putProvider(ProviderSchema.parse({
        ...base, id: `${p.of}@${slug}`, name: `${base.name} · ${p.name.trim()}`, builtin: false, enabled: true,
        profile: { of: p.of, name: p.name.trim(), home, source: found?.source ?? 'appubot' },
        ...(found
          ? { authStatus: 'authenticated', auth: { state: 'logged_in', account: 's***@appgrowthkit.com', plan: 'Team', checkedAt: Date.now() } }
          : { authStatus: 'needs_auth', auth: { state: 'logged_out', checkedAt: Date.now() } }),
        latestVersion: undefined, updateAvailable: undefined, update: undefined,
      }));
    },
    'providers.renameProfile': (p) => {
      const prev = g.db.providers.find((x) => x.id === p.id);
      if (prev?.builtin) return putProvider({ ...prev, profileName: p.name.trim() });
      if (!prev?.profile) throw notFound('Profile');
      const base = g.db.providers.find((x) => x.id === prev.profile!.of);
      return putProvider({ ...prev, name: `${base?.name ?? prev.profile.of} · ${p.name.trim()}`, profile: { ...prev.profile, name: p.name.trim() } });
    },
    'providers.registry': () => ({ agents: registry.map((a) => ({ ...a, ...(g.db.providers.some((x) => x.id === a.providerId) ? {} : { providerId: undefined, installedVersion: undefined }) })), fetchedAt: Date.now() }),
    'providers.addFromRegistry': async (p) => {
      const a = registry.find((x) => x.id === p.id);
      if (!a) throw notFound('Registry agent');
      await new Promise((r) => setTimeout(r, 900));
      const prev = g.db.providers.find((x) => x.id === a.id);
      registry = registry.map((x) => (x.id === a.id ? { ...x, providerId: a.id, installedVersion: a.version } : x));
      return putProvider(ProviderSchema.parse({
        ...prev, id: a.id, name: a.name, description: a.description, enabled: prev?.enabled ?? true, installed: true, authStatus: prev?.authStatus ?? 'needs_auth',
        command: a.install === 'binary' ? `~/Library/Application Support/Labib/agents/${a.id}/${a.version}/${a.id}` : a.install, args: [], env: {},
        authMethods: [{ id: 'oauth', name: 'Sign in', kind: 'agent' }], registry: { id: a.id, version: a.version }, iconSvg: a.iconSvg, version: a.version,
      }));
    },
    'providers.checkUpdates': async () => {
      await new Promise((r) => setTimeout(r, 700));
      const now = Date.now();
      g.db.providers = g.db.providers.map((p) => (p.update ? { ...p, update: { ...p.update, checkedAt: now } } : p));
      g.emit('providers.updated', g.db.providers);
      return g.db.providers;
    },
    'providers.update': async (p) => {
      const prev = g.db.providers.find((x) => x.id === p.id);
      if (!prev) throw notFound('Provider');
      if (!prev.update) throw new GatewayError('invalid_params', `Labib can't update ${prev.name}.`);
      if (!prev.registry && !prev.update.via) return { ok: false, output: '', message: `Labib can't tell how ${prev.name} was installed. Update it the way you installed it, then check again.` };
      putProvider({ ...prev, update: { ...prev.update, running: true } });
      await new Promise((r) => setTimeout(r, 2200));
      const to = prev.latestVersion ?? prev.update.current;
      if (prev.registry && to) registry = registry.map((x) => (x.id === prev.registry!.id ? { ...x, installedVersion: to } : x));
      putProvider({
        ...prev, updateAvailable: false,
        ...(prev.registry && to ? { registry: { ...prev.registry, version: to }, version: to } : {}),
        update: { ...prev.update, ...(to ? { current: to } : {}), running: false, checkedAt: Date.now() },
      });
      return { ok: true, output: `$ ${prev.update.via}\nUpdated to ${to}`, message: `${prev.name} updated from ${prev.update.current} to ${to}.` };
    },
    'providers.logout': (p) => {
      if ((p.id.includes('@') || p.id === 'opencode') && mockSignOut(p.id)) return { ok: true }; // LABIB: an account of the mock's, and OpenCode's own row
      const prev = g.db.providers.find((x) => x.id === p.id);
      if (!prev) throw notFound('Provider');
      if (!prev.canLogOut) return { ok: false, message: `${prev.name} can't be logged out from Labib.` };
      g.later(() => putProvider({ ...prev, authStatus: 'needs_auth', auth: { state: 'logged_out', checkedAt: Date.now() } }), 500);
      return { ok: true };
    },

    /* ---------- computer ---------- */
    'computer.status': () => g.db.computer,
    'computer.screenshot': () => {
      const frame = g.makeFrame(Math.floor(Math.random() * 5));
      g.emit('computer.frame', frame);
      return frame;
    },
    'computer.act': (p) => {
      const ts = Date.now();
      const frame = g.makeFrame(1 + Math.floor(Math.random() * 4), { threadId: p.threadId, action: p.action, ts });
      const summary = p.action.type === 'click' ? `Clicked at ${p.action.x ?? 0}, ${p.action.y ?? 0}` : `Performed ${p.action.type.replace('_', ' ')}`;
      g.emit('computer.action', { threadId: p.threadId, action: p.action, ts, ok: true, summary });
      g.emit('computer.frame', frame);
      return { ok: true, frame, text: summary };
    },
    'computer.batch': (p) => {
      const ts = Date.now();
      for (const action of p.steps) g.emit('computer.action', { threadId: p.threadId, action, ts, ok: true, summary: `Performed ${action.type.replace('_', ' ')}` });
      const frame = p.look === 'none' ? undefined : g.makeFrame(1 + Math.floor(Math.random() * 4), { threadId: p.threadId, ts });
      if (frame) g.emit('computer.frame', frame);
      return { ok: true, done: p.steps.length, frame, text: `Did all ${p.steps.length} steps.` };
    },
    'computer.pause': () => putComputer({ paused: true, busy: false }),
    'computer.resume': () => putComputer({ paused: false }),
    'computer.setLiveView': (p) => putComputer({ liveView: p.enabled }),
    // live view is a phone's: the mock has nothing to stream
    'computer.watch': () => ({ ok: true as const, live: false }),
    'computer.liveAck': () => ({ ok: true as const }),
    'computer.liveKey': () => ({ ok: true as const }),
    'computer.control': (p) => ({ ok: true as const, control: p.on ? { id: 'ctl_mock', name: 'This Mac', via: 'live' as const, since: Date.now(), expiresAt: Date.now() + 120_000, left: 120_000 } : null, mine: p.on }),
    'computer.liveInput': () => ({ ok: true as const }),
    'computer.requestPermissions': () => putComputer({ permissions: { accessibility: true, screenRecording: true, inputMonitoring: true }, available: true }),
    'computer.openSettings': () => OK,

    /* ---------- skills & teach ---------- */
    'skills.list': (p) => g.db.skills.filter((k) => !p?.botId || k.botId === p.botId),
    'skills.get': (p) => {
      const k = g.db.skills.find((x) => x.botId === p.botId && x.name === p.name);
      if (!k) throw notFound('Skill');
      return k;
    },
    'skills.save': (p) => saveSkill(p.botId, p.name, p.description ?? '', p.body),
    // LABIB: Marketplace › Upload skill: read and checked as the computer does (@labib/ui/skillPackage), a name taken asks first
    'skills.install': async (p) => {
      let name: string;
      let description = '';
      let body = '';
      if (p.package) {
        const bytes = Uint8Array.from(atob(p.package.data), (ch) => ch.charCodeAt(0));
        let pkg;
        try { pkg = await readSkillPackage(p.package.fileName, bytes); } catch (e) {
          if (e instanceof SkillPackageError) throw new GatewayError('invalid_params', e.message);
          throw e;
        }
        name = pkg.name; description = pkg.description;
        body = new TextDecoder().decode(pkg.files.find((f) => f.path === 'SKILL.md')!.bytes).replace(/^---[\s\S]*?\n---\n?/, '').trim();
      } else {
        const src = g.db.skills.find((k) => k.botId === p.from!.botId && k.name === p.from!.name);
        if (!src) throw notFound('Skill');
        name = src.name; description = src.description; body = src.body ?? '';
      }
      const targets = p.botIds.filter((id) => id !== p.from?.botId);
      const taken = targets.filter((id) => g.db.skills.some((k) => k.botId === id && k.name === name));
      if (taken.length && !p.replace) throw new GatewayError('conflict', `skill:exists ${name}`);
      return targets.map((id) => saveSkill(id, name, description, body));
    },
    'skills.delete': (p) => {
      g.db.skills = g.db.skills.filter((k) => !(k.botId === p.botId && k.name === p.name));
      g.emit('skill.deleted', { botId: p.botId, name: p.name });
      return OK;
    },
    'teach.start': (p) => {
      bot(p.botId);
      if (teach?.status === 'recording') throw new GatewayError('busy', 'Already recording a lesson');
      stopTeachTimer();
      const fresh: TeachSession = { id: newId('teach'), botId: p.botId, name: p.name, goal: p.goal ?? '', status: 'recording', startedAt: Date.now(), stepCount: 0 };
      // nothing records (teach.support): straight to writing the skill from the description, like the core's manual mode
      if (!mockTeachRecords()) return learnTeach(fresh);
      const t = putTeach(fresh);
      teachTimer = setInterval(() => {
        if (teach && teach.id === t.id && teach.status === 'recording') putTeach({ ...teach, stepCount: teach.stepCount + 1 });
        else stopTeachTimer();
      }, 2000);
      return t;
    },
    'teach.stop': (p) => {
      if (!teach || teach.id !== p.id) throw notFound('Teach session');
      stopTeachTimer();
      const cur = teach;
      if (p.cancel) return putTeach({ ...cur, status: 'cancelled', endedAt: Date.now() });
      return learnTeach(cur);
    },
    'teach.status': () => teach,
    // a browser preview of Linux (?platform=linux) shows the Wayland fallback
    'teach.support': () => (mockTeachRecords() ? { recording: true } : { recording: false, reason: MOCK_NO_RECORDING }),
    'teach.input': () => ({ ok: true as const }),
    'bots.export': (p) => {
      const bot = g.db.bots.find((b) => b.id === p.id);
      if (!bot) throw notFound('Bot');
      return {
        // something the window can really fetch (its own page: the CSP allows nothing else here), so a mock transfer runs to its end
        file: { id: `file_export_${bot.id}`, name: `${bot.slug}.appubot-bot.zip`, mimeType: 'application/zip', size: 123_456, url: typeof location !== 'undefined' ? new URL('index.html', location.href).href : `/files/file_export_${bot.id}` },
        manifest: { version: 1 as const, exportedAt: Date.now(), from: { hostName: 'Mock', platform: 'darwin', cloud: false }, bot: { name: bot.name, job: bot.job, color: bot.color, shape: bot.shape, providerId: bot.providerId, effort: bot.effort, computerUse: bot.computerUse }, counts: { threads: 3, messages: 42, routines: 1, skills: 2, files: 4, workspaceFiles: 9, bytes: 123_456 }, apps: [] },
        included: { memory: p.include?.memory !== false, skills: p.include?.skills !== false, files: p.include?.files !== false, routines: p.include?.routines !== false, chats: p.include?.chats !== false, sharedSkills: p.sharedSkills ?? [] },
      };
    },
    // Settings › Transfer: what this (mock) Mac could carry over
    'bots.exportable': () => ({
      hostName: 'Sarthak’s MacBook Pro',
      bots: g.db.bots.map((bot, i) => ({
        bot,
        memory: { bytes: 1_200 + i * 800 },
        skills: { names: g.db.skills.filter((k) => k.botId === bot.id).map((k) => k.name), bytes: 4_096 },
        files: { count: i * 3, bytes: i * 2_400_000 },
        routines: { count: g.db.routines.filter((r) => r.botId === bot.id).length },
        // the second bot is too big to send whole to a computer from before (300 MB): its row says what stays behind
        chats: { threads: 2 + i, messages: 40 + i * 25, bytes: i === 1 ? 312_000_000 : 380_000 + i * 9_500_000 },
      })),
      sharedSkills: [
        { name: 'tidy-desk', description: 'Tidies the desktop into folders', from: 'claude' as const, files: 2, bytes: 3_100 },
        { name: 'write-mail', description: 'Writes short, kind emails', from: 'agents' as const, files: 1, bytes: 900 },
      ],
    }),
    // LABIB: Copy to… another workspace (6B) in the preview: the bundle "waits" there; with removeAfter the bot goes here
    'bots.copyToWorkspace': async (p) => {
      const { items } = await g.call('workspaces.list', {});
      const w = items.find((i) => i.id === p.workspaceId);
      if (!w) throw notFound('Workspace');
      if (w.current) throw new GatewayError('invalid', 'The bot is already in this workspace.');
      if (!g.db.bots.some((b) => b.id === p.botId)) throw notFound('Bot');
      if (p.removeAfter) { g.db.bots = g.db.bots.filter((b) => b.id !== p.botId); g.emit('bot.deleted', { id: p.botId }); }
      return { workspace: w, removed: !!p.removeAfter };
    },
    'skills.getShared': (p) => ({ name: p.name, description: p.name, body: 'Do it neatly.', files: 1 }),
    'bots.import': () => {
      const bot = g.db.bots[0]!;
      return { bot, manifest: { version: 1 as const, exportedAt: Date.now(), from: { hostName: 'Mock', platform: 'darwin', cloud: false }, bot: { name: bot.name, job: bot.job, color: bot.color, shape: bot.shape, providerId: bot.providerId, effort: bot.effort, computerUse: bot.computerUse }, counts: { threads: 3, messages: 42, routines: 1, skills: 2, files: 4, workspaceFiles: 9, bytes: 123_456 }, apps: [] }, notes: ['Sign in to Claude Code on this computer: the bot used it there.'], counts: { threads: 3, messages: 42, routines: 1, skills: 2, files: 4 } };
    },

    /* ---------- routines ---------- */
    'routines.list': () => g.db.routines,

    // groups of bots (?groups=1 seeds one): a sent message gets a canned reply from the lead a moment later
    'groups.list': () => g.db.groups ?? [],
    'groups.history': (p) => { const grp = (g.db.groups ?? []).find((x) => x.id === p.id); const key = p.chatId ?? (grp ? currentGroupChat(grp).id : p.id); return { messages: groupMessages[key] ?? [], hasMore: false }; },
    'groups.goal': (p) => {
      const grp = (g.db.groups ?? []).find((x) => x.id === p.id);
      if (!grp) throw notFound('Group');
      const cid = p.chatId ?? currentGroupChat(grp).id;
      const chats = groupChats(grp).map((c) => {
        if (c.id !== cid || !c.goal) return c;
        if (p.action === 'clear') { const { goal: _, ...rest } = c; return rest; }
        return { ...c, goal: { ...c.goal, status: p.action === 'pause' ? 'paused' as const : p.action === 'stop' ? 'stopped' as const : 'active' as const, updatedAt: Date.now() } };
      });
      return putGroup({ ...grp, chats });
    },
    'groups.newChat': (p) => {
      const grp = (g.db.groups ?? []).find((x) => x.id === p.id);
      if (!grp) throw notFound('Group');
      if (!(groupMessages[currentGroupChat(grp).id] ?? []).length) return grp;
      const now = Date.now();
      const chat = { id: newId('gc'), title: '', lastMessagePreview: '', createdAt: now, lastActiveAt: now };
      return putGroup({ ...grp, chats: [...groupChats(grp), chat], currentChatId: chat.id, lastMessagePreview: '', lastActiveAt: now, updatedAt: now });
    },
    'groups.useChat': (p) => {
      const grp = (g.db.groups ?? []).find((x) => x.id === p.id);
      if (!grp) throw notFound('Group');
      return putGroup({ ...grp, chats: groupChats(grp), currentChatId: p.chatId });
    },
    'groups.create': (p) => {
      const now = Date.now();
      const grp: Group = { id: newId('grp'), name: p.name, botIds: p.botIds, ...(p.leadId ? { leadId: p.leadId } : {}), lastMessagePreview: '', working: [], workingIn: {}, chats: [], createdAt: now, updatedAt: now };
      return p.noSection ? putGroup(grp) : newTeam(grp); // LABIB
    },
    'groups.update': (p) => {
      const prev = (g.db.groups ?? []).find((x) => x.id === p.id);
      if (!prev) throw notFound('Group');
      const next: Group = { ...prev, ...(p.patch.name !== undefined ? { name: p.patch.name } : {}), ...(p.patch.botIds ? { botIds: p.patch.botIds } : {}), updatedAt: Date.now() };
      if (p.patch.leadId !== undefined) { if (p.patch.leadId) next.leadId = p.patch.leadId; else delete next.leadId; }
      if (p.patch.pinned !== undefined) { if (p.patch.pinned) next.pinned = true; else delete next.pinned; }
      if (p.patch.role !== undefined) { if (p.patch.role) next.role = p.patch.role; else delete next.role; } // LABIB: its role line
      if (p.patch.providerId === '') { delete next.providerId; delete next.modelId; delete next.effort; }
      else if (p.patch.providerId !== undefined) { if (p.patch.providerId !== prev.providerId) { delete next.modelId; delete next.effort; } next.providerId = p.patch.providerId; }
      if (p.patch.modelId !== undefined) { if (p.patch.modelId) next.modelId = p.patch.modelId; else delete next.modelId; }
      if (p.patch.effort !== undefined) { if (p.patch.effort) next.effort = p.patch.effort; else delete next.effort; }
      if (p.patch.rosterFolder !== undefined) { if (p.patch.rosterFolder) next.rosterFolder = p.patch.rosterFolder; else delete next.rosterFolder; } // LABIB: its sidebar section
      putGroup(next);
      fileSections(changedTeamFiling(g.db.settings.rosterFolders, prev, next, { bots: g.db.bots, groups: g.db.groups ?? [] })); // LABIB
      return (g.db.groups ?? []).find((x) => x.id === p.id)!;
    },
    'groups.delete': (p) => {
      g.db.groups = (g.db.groups ?? []).filter((x) => x.id !== p.id);
      delete groupMessages[p.id];
      g.emit('group.removed', { id: p.id });
      return OK;
    },
    'groups.deleteMessage': (p) => {
      const key = p.chatId ?? p.id;
      if (groupMessages[key]) groupMessages[key] = groupMessages[key]!.filter((m) => m.id !== p.messageId);
      g.emit('group.messageDeleted', { groupId: p.id, ...(p.chatId ? { chatId: p.chatId } : {}), messageId: p.messageId });
      return OK;
    },
    'groups.send': (q) => {
      const p = { ...q, text: q.text ?? '' }; // LABIB: a message of files alone has no words
      const grp = (g.db.groups ?? []).find((x) => x.id === p.id);
      if (!grp) throw notFound('Group');
      const now = Date.now();
      const chatId = p.chatId ?? currentGroupChat(grp).id;
      const at = chatId !== grp.id ? { chatId } : {};
      // LABIB: attached files (uploaded first) ride on the message
      const files = (p.attachments ?? []).map((a) => { const f = g.files.find((x) => x.id === a.id); if (!f) throw notFound('File'); return f; });
      const msg: GroupMessage = { id: newId('gm'), groupId: grp.id, ...at, from: { kind: 'user' }, text: p.text, mentions: [], hop: 0, ...(p.clientId ? { clientId: p.clientId } : {}), ...(files.length ? { files } : {}), createdAt: now };
      groupMessages[chatId] = [...(groupMessages[chatId] ?? []), msg];
      g.emit('group.message', msg);
      const chats = groupChats(grp).map((c) => (c.id === chatId ? { ...c, title: c.title || p.text.slice(0, 48), lastMessagePreview: `You: ${p.text}`.slice(0, 200), lastActiveAt: now } : c));
      const lead = g.db.bots.find((b) => b.id === (grp.leadId ?? grp.botIds.find((id) => g.db.bots.find((b) => b.id === id)?.chief) ?? grp.botIds[0]));
      if (lead) {
        putGroup({ ...grp, chats, currentChatId: chatId, lastMessagePreview: `You: ${p.text}`.slice(0, 200), lastActiveAt: now, working: [lead.id], workingIn: { [lead.id]: chatId } });
        g.later(() => {
          const reply: GroupMessage = { id: newId('gm'), groupId: grp.id, ...at, from: { kind: 'bot', botId: lead.id, name: lead.name }, text: `Looking into "${p.text.slice(0, 60)}" now.`, mentions: [], hop: 1, createdAt: Date.now() };
          groupMessages[chatId] = [...(groupMessages[chatId] ?? []), reply];
          g.emit('group.message', reply);
          const cur = (g.db.groups ?? []).find((x) => x.id === grp.id);
          if (cur) putGroup({ ...cur, lastMessagePreview: `${lead.name}: ${reply.text}`.slice(0, 200), lastActiveAt: reply.createdAt, working: [], workingIn: {} });
        }, 1500);
      }
      return msg;
    },
    'groups.restore': (p) => {
      const grp = (g.db.groups ?? []).find((x) => x.id === p.id);
      if (!grp) throw notFound('Group');
      const chats = p.chats.map((c, i) => {
        const id = i === 0 ? grp.id : newId('gc');
        groupMessages[id] = c.messages.map((m) => ({ ...m, mentions: m.mentions ?? [], hop: m.hop ?? 0, id: newId('gm'), groupId: grp.id, ...(id !== grp.id ? { chatId: id } : {}) }));
        return { id, title: c.title ?? '', lastMessagePreview: '', createdAt: c.createdAt };
      });
      return putGroup({ ...grp, chats, currentChatId: chats[chats.length - 1]!.id, updatedAt: Date.now() });
    },
    'groups.stop': (p) => {
      const cur = (g.db.groups ?? []).find((x) => x.id === p.id);
      if (cur) putGroup({ ...cur, working: [] });
      return OK;
    },
    'routines.create': (p) => {
      bot(p.botId);
      const now = Date.now();
      return putRoutine(RoutineSchema.parse({ ...p, id: newId('rt'), nextRunAt: now + 86_400_000, createdAt: now, updatedAt: now }));
    },
    'routines.update': (p) => {
      const prev = g.db.routines.find((r) => r.id === p.id);
      if (!prev) throw notFound('Routine');
      return putRoutine(RoutineSchema.parse({ ...prev, ...p.patch, id: p.id, updatedAt: Date.now() }));
    },
    'routines.delete': (p) => {
      g.db.routines = g.db.routines.filter((r) => r.id !== p.id);
      g.emit('routine.deleted', { id: p.id });
      return OK;
    },
    'routines.runNow': (p) => {
      const r = g.db.routines.find((x) => x.id === p.id);
      if (!r) throw notFound('Routine');
      // a routine posts into its bot's current thread, like the gateway
      const t = chatFor(r.botId);
      putRoutine({ ...r, lastRunAt: Date.now(), lastThreadId: t.id, updatedAt: Date.now() });
      g.later(() => startRun(t.id, r.prompt, 'routine'), 50);
      return t;
    },

    /* ---------- channels ---------- */
    'channels.list': () => g.db.channels,
    'channels.configure': (p) => {
      const prev: Channel = g.db.channels.find((c) => c.id === p.id) ?? { id: p.id, enabled: false, status: 'stopped', allowedUsers: [] };
      const enabled = p.enabled ?? prev.enabled;
      const next: Channel = {
        ...prev, enabled, botId: p.botId ?? prev.botId, allowedUsers: p.allowedUsers ?? prev.allowedUsers,
        status: enabled ? 'running' : 'stopped', botUsername: p.token ? 'appu_desk_bot' : prev.botUsername,
        pairingCode: prev.pairingCode ?? String(100_000 + Math.floor(Math.random() * 900_000)), error: undefined,
      };
      g.db.channels = g.db.channels.some((c) => c.id === p.id) ? g.db.channels.map((c) => (c.id === p.id ? next : c)) : [...g.db.channels, next];
      g.emit('channel.updated', next);
      return next;
    },
    'channels.add': (p) => {
      const taken = new Set(g.db.channels.map((c) => c.botId));
      const next: Channel = { id: `tg_${Date.now().toString(36)}`, enabled: false, status: 'stopped', allowedUsers: [], botId: p.botId ?? g.db.bots.find((b) => !taken.has(b.id))?.id ?? g.db.bots[0]?.id };
      g.db.channels = [...g.db.channels, next];
      g.emit('channel.updated', next);
      return next;
    },
    'channels.remove': (p) => {
      g.db.channels = g.db.channels.filter((c) => c.id !== p.id);
      g.emit('channel.removed', { id: p.id });
      return { ok: true as const };
    },
    'messengers.list': () => [],
    'messengers.add': (p) => {
      const m = { id: `${p.kind}_${Date.now().toString(36)}`, kind: p.kind, botId: p.botId, enabled: false, signedIn: false, status: 'needs-sign-in' as const, allowed: [], pending: [] };
      g.emit('messenger.updated', m);
      return m;
    },
    'messengers.configure': (p) => {
      const m = { id: p.id, kind: 'whatsapp' as const, enabled: p.enabled ?? false, signedIn: false, status: 'stopped' as const, allowed: p.allowed ?? [], pending: [] };
      g.emit('messenger.updated', m);
      return m;
    },
    'messengers.remove': (p) => { g.emit('messenger.removed', { id: p.id }); return { ok: true as const }; },
    'messengers.answer': (p) => ({ id: p.id, kind: 'whatsapp' as const, enabled: false, signedIn: false, status: 'stopped' as const, allowed: [], pending: [] }),
    'messengers.signIn': () => ({}),
    'messengers.finishSignIn': () => ({ ok: false }),
    // LABIB: the other chat channels in the preview: kept in memory, never connected (no public address, like a Mac)
    'chatChannels.list': () => ({ channels: mockChatChannels, publicUrl: null }),
    'chatChannels.configure': (p) => {
      const prev = mockChatChannels.find((c) => c.id === p.id) ?? { id: `${p.platform ?? 'slack'}-${Date.now().toString(36)}`, platform: p.platform ?? 'slack', enabled: false, status: 'stopped' as const, allowedUsers: [], saved: [], botId: p.botId ?? g.db.bots[0]?.id };
      const next = { ...prev, enabled: p.enabled ?? prev.enabled, allowedUsers: p.allowedUsers ?? prev.allowedUsers, saved: [...new Set([...prev.saved, ...Object.keys(p.credentials ?? {})])], status: (p.enabled ?? prev.enabled) ? 'running' as const : 'stopped' as const, pairingCode: '424242' };
      mockChatChannels = [...mockChatChannels.filter((c) => c.id !== next.id), next];
      return next;
    },
    'chatChannels.remove': (p) => { mockChatChannels = mockChatChannels.filter((c) => c.id !== p.id); return { ok: true as const }; },

    /* ---------- apps (Composio) ---------- */
    ...createAppsHandlers(g),
    ...createConnectorHandlers(g),
    ...createVoiceHandlers(g),
    ...createCharacterHandlers(g),
    ...createCloudHandlers(g),
    ...createDeviceLoginHandlers(g),
    'usage.summary': (p) => mockUsageSummary(p),
    'providers.limits': async (p = {}) => { if (p.refresh) await new Promise((r) => setTimeout(r, 600)); const limits = g.opts.limits === 'none' ? [] : mockLimits(g.opts.limits, g.db.providers); if (g.opts.limits !== 'none') g.db.limits = limits; return { limits: p.ids ? limits.filter((l) => p.ids!.includes(l.providerId)) : limits }; },
    'storage.summary': () => MOCK_STORAGE, // LABIB: `&data=`
    'storage.clean': () => ({
      ...MOCK_STORAGE,
      caches: { ...MOCK_STORAGE.caches, bytes: 0, count: 0 },
      cleanedAt: Date.now(),
      freedBytes: MOCK_STORAGE.caches.bytes,
    }),
    // LABIB: what each part holds, to pick and delete (mockStorage.ts); the summary above stays Labib's, with its extra rows
    ...(({ 'storage.list': list, 'storage.remove': remove }) => ({ 'storage.list': list, 'storage.remove': remove }))(createStorageHandlers()),

    /* ---------- devices & pairing ---------- */
    'devices.list': () => g.db.devices,
    'devices.revoke': (p) => {
      g.db.devices = g.db.devices.filter((d) => d.id !== p.id);
      g.emit('device.deleted', { id: p.id });
      return OK;
    },
    'devices.rename': (p) => {
      const d = g.db.devices.find((x) => x.id === p.id);
      if (!d) throw notFound('Device');
      return putDevice({ ...d, name: p.name });
    },
    // the window is no phone: it never registers for notifications itself
    'devices.setPush': () => ({ pushOn: false }),
    'devices.setNotifications': (p) => {
      const d = g.db.devices.find((x) => x.id === p.id);
      if (!d) throw notFound('Device');
      const registered = !!d.pushOn || !!d.pushOff;
      return putDevice({ ...d, ...(registered ? { pushOn: p.on } : {}), pushOff: p.on ? undefined : true });
    },
    'devices.presence': () => OK,
    'pairing.start': (p) => {
      const hosts: PairingInfo['hosts'] = [
        { host: TS_IP, port: PORT, kind: 'tailscale' },
        { host: TS_DNS, port: PORT, kind: 'magicdns' },
        { host: LAN_IP, port: PORT, kind: 'lan' },
      ];
      const code = '482913';
      const info: PairingInfo = {
        code, expiresAt: Date.now() + (p?.ttlSec ?? 300) * 1000, hosts, hostName: HOST_NAME,
        url: buildPairUrl({ hosts: hosts.map((h) => h.host), port: PORT, code, hostName: HOST_NAME }),
      };
      g.emit('pairing.updated', info);
      if (pairingTimer) clearTimeout(pairingTimer);
      pairingTimer = g.later(() => {
        pairingTimer = null;
        const now = Date.now();
        putDevice({ id: newId('dev'), name: "Sarthak's iPad", platform: 'ios', role: 'full', pairedAt: now, lastSeenAt: now, lastIp: '100.88.20.7', tailscaleUser: 'sarthak@github', online: true });
        g.emit('pairing.updated', null);
        g.emit('notification', { id: newId('n'), title: 'New device paired', body: "Sarthak's iPad can now talk to your bots.", level: 'success', ts: now });
      }, 6000);
      return info;
    },
    'connect.status': () => mockConnect,
    'connect.set': (p) => { mockConnect = { ...mockConnect, state: p.enabled ? 'up' : 'off', since: Date.now() }; return mockConnect; },
    'connect.reset': () => { mockConnect = { ...mockConnect, state: 'starting', connectId: 'k2d7q4m9xz3b6n8p5r2t7v4w9y', since: Date.now() }; return mockConnect; },
    'pairing.cancel': () => {
      if (pairingTimer) clearTimeout(pairingTimer);
      pairingTimer = null;
      g.emit('pairing.updated', null);
      return OK;
    },

    /* ---------- files ---------- */
    'files.open': () => ({ ok: true as const }),
    'voice.convert': (p) => addFile(`voice-${p.fileId}.wav`),
    // LABIB: cloud voice by API in the preview (Settings › Voice › Cloud voices, a bot's Voice row). Providers live in the
    // mock's settings; a key is only remembered as `hasKey`, never kept. `?voicecloud=1` starts with ElevenLabs (key
    // saved, speaking) and an OpenAI-compatible server, the privacy line already seen; `?voicecloud=new` with the same two
    // saved, nothing picked yet and the privacy line not seen. A provider named "…fail…" fails its test.
    ...((): Pick<Handlers, 'voice.cloud.save' | 'voice.cloud.delete' | 'voice.cloud.test' | 'voice.cloud.voices' | 'voice.cloud.use' | 'voice.cloud.preview'> => {
      type Cloud = NonNullable<typeof g.db.settings.voice.cloud>;
      const cloud = (): Cloud => g.db.settings.voice.cloud ?? { providers: [], noticeSeen: false };
      const put = (next: Cloud): Cloud => {
        g.db.settings = { ...g.db.settings, voice: { ...g.db.settings.voice, cloud: next } };
        g.emit('settings.updated', g.db.settings);
        return next;
      };
      const provider = (id: string) => cloud().providers.find((x) => x.id === id) ?? (() => { throw notFound('Voice provider'); })();
      const seed = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('voicecloud');
      if ((seed === '1' || seed === 'new') && !cloud().providers.length) {
        put({
          providers: [
            { id: 'eleven-1', kind: 'elevenlabs', name: 'ElevenLabs', sttModel: 'scribe_v1', ttsModel: 'eleven_multilingual_v2', voice: 'mock-voice-rachel', hasKey: true },
            { id: 'openai-1', kind: 'openai', name: 'Studio server', baseUrl: 'http://192.168.1.20:8000/v1', sttModel: 'whisper-1', ttsModel: 'tts-1', voice: 'alloy', hasKey: false },
          ],
          ...(seed === '1' ? { tts: 'eleven-1', noticeSeen: true } : { noticeSeen: false }),
        });
      }
      // LABIB: `?voicecloud=google` starts with Google Live (key saved) hearing and speaking in Kore, the privacy line seen
      if (seed === 'google' && !cloud().providers.length) {
        put({
          providers: [{ id: 'google-1', kind: 'google', name: 'Google Live', voice: 'Kore', hasKey: true }],
          stt: 'google-1', tts: 'google-1', noticeSeen: true,
        });
      }
      const VOICES: Record<string, { id: string; name: string; languages?: string[] }[]> = {
        elevenlabs: [
          { id: 'mock-voice-rachel', name: 'Rachel', languages: ['en', 'ar'] },
          { id: 'mock-voice-adam', name: 'Adam', languages: ['en', 'ar'] },
          { id: 'mock-voice-hala', name: 'Hala', languages: ['ar'] },
        ],
        fish: [{ id: 'mock-fish-1', name: 'Saudi narrator', languages: ['ar'] }, { id: 'mock-fish-2', name: 'Calm English', languages: ['en'] }],
        openai: [],
        // LABIB: a few of Google Live's prebuilt voices (the core lists all 30, voiceCloud/google.ts)
        // (named as the core names them: the window adds each one's style in its own language)
        google: ['Kore', 'Puck', 'Charon', 'Aoede', 'Zephyr', 'Sulafat'].map((id) => ({ id, name: id })),
      };
      return {
        'voice.cloud.save': (p) => {
          if (p.provider.kind === 'openai' && !p.provider.baseUrl) throw new GatewayError('invalid_params', 'An OpenAI-compatible provider needs its address.');
          const prev = cloud().providers.find((x) => x.id === p.provider.id);
          const saved = { ...p.provider, hasKey: !!p.key || !!prev?.hasKey };
          put({ ...cloud(), providers: [...cloud().providers.filter((x) => x.id !== saved.id), saved] });
          return saved;
        },
        'voice.cloud.delete': (p) => {
          const c = cloud();
          put({
            ...c, providers: c.providers.filter((x) => x.id !== p.id),
            stt: c.stt === p.id ? undefined : c.stt, tts: c.tts === p.id ? undefined : c.tts,
          });
          return OK;
        },
        'voice.cloud.test': async (p) => {
          const x = provider(p.id);
          await new Promise((r) => setTimeout(r, 700));
          if (/fail/i.test(x.name)) return { ok: false, error: 'The provider answered 401: the key was refused.' };
          if (!x.hasKey && x.kind !== 'openai') return { ok: false, error: 'No key is saved for this provider.' };
          return { ok: true, stt: x.kind !== 'openai' || !!x.sttModel, tts: x.kind !== 'openai' || !!x.ttsModel };
        },
        'voice.cloud.voices': (p) => ({ voices: VOICES[provider(p.id).kind] ?? [] }),
        // LABIB: a voice heard before it is picked: a short rising tone stands in for the provider's phrase
        'voice.cloud.preview': (p) => { provider(p.id); return { audio: mockToneWav(), mimeType: 'audio/wav' as const, durationMs: 600 }; },
        'voice.cloud.use': (p) => {
          const c = { ...cloud() };
          for (const k of ['stt', 'tts'] as const) {
            const v = p[k];
            if (v === null) delete c[k];
            else if (v !== undefined) { provider(v); c[k] = v; }
          }
          if (p.noticeSeen !== undefined) c.noticeSeen = p.noticeSeen;
          return put(c);
        },
      };
    })(),
    // LABIB: photos by API (Settings › Photos): `?photos=1` starts with an OpenRouter key saved and in use. A key is only
    // remembered as `hasKey`; one with "bad" in it fails its check.
    ...((): Pick<Handlers, 'photos.get' | 'photos.save' | 'photos.delete' | 'photos.use' | 'photos.test' | 'photos.models'> => {
      const put = (next: PhotoSettings): PhotoSettings => { g.db.settings = { ...g.db.settings, photos: next }; g.emit('settings.updated', g.db.settings); return next; };
      const now = (): PhotoSettings => g.db.settings.photos ?? PhotoSettingsSchema.parse(new URLSearchParams(location.search).get('photos') === '1' ? { use: 'openrouter', openrouter: { hasKey: true } } : {});
      const bad = new Set<string>();
      return {
        'photos.get': () => ({ ...now(), today: now().use ? 4 : 0, signedIn: true, included: mockPhotoAllowance() }),
        'photos.save': (p) => {
          const { model, ...mine } = now()[p.service];
          const next = p.model === null ? undefined : p.model ?? model;
          if (p.key) { if (p.key.includes('bad')) bad.add(p.service); else bad.delete(p.service); }
          return put({ ...now(), [p.service]: { ...mine, ...(next ? { model: next } : {}), hasKey: mine.hasKey || !!p.key }, ...(p.key && !now().use ? { use: p.service } : {}) });
        },
        'photos.delete': (p) => {
          const { use, ...rest } = now();
          const other = p.service === 'muse' ? 'openrouter' as const : 'muse' as const;
          const next = use === p.service ? (rest[other].hasKey ? other : undefined) : use;
          return put({ ...rest, [p.service]: { ...rest[p.service], hasKey: false }, ...(next ? { use: next } : {}) });
        },
        'photos.use': (p) => {
          const { use, ...rest } = now();
          const next = p.service === undefined ? use : p.service ?? undefined;
          return put({ ...rest, ...(next ? { use: next } : {}), ...(p.perDay ? { perDay: p.perDay } : {}) });
        },
        'photos.test': async (p) => { await new Promise((r) => setTimeout(r, 500)); return bad.has(p.service) ? { ok: false, why: 'auth' as const } : { ok: true }; },
        'photos.models': (p) => ({
          models: p.service === 'muse' ? [{ id: 'muse-image-2.0', name: 'Muse Image 2' }, { id: 'muse-image-1.0', name: 'Muse Image 1' }]
            : [{ id: 'google/gemini-3.1-flash-image', name: 'Google: Nano Banana 2 (Gemini 3.1 Flash Image)' }, { id: 'meta/muse-image-2', name: 'Meta: Muse Image 2' }, { id: 'openai/gpt-image-2.6-sunburst', name: 'OpenAI: GPT Image 2.6 Sunburst' }, { id: 'black-forest-labs/flux-3-image', name: 'Black Forest Labs: FLUX 3 Image' }],
        }),
      };
    })(),
    // LABIB: (the core's stand-ins for `voice.cloud.*` that stood here came after the block above and overrode it: gone, so the preview's voices list)
    // LABIB: shared agent accounts (contract 4): Claude Code's three accounts (one passed over, the pool on) and Codex's
    // one, with sign-in, rename, remove, the pool and Claude Code's settings (dev/mockAccounts.ts; `?accounts=1` opens the page)
    ...createAccountsHandlers(g),
    // no gateway to serve pages here: the chat says the page can't be shown and offers its file
    'files.pageView': (p) => ({ path: `/pages/${p.id}?v=mock` }),
    'files.list': (p) => g.files.filter((f) => !p?.pages || f.inPages).slice(0, p?.limit ?? 50),
    // LABIB: Add to Pages, Remove from Pages (feedback 2026-12-28 #5), for a listed page or a visual answer in a chat
    'files.setInPages': (p) => {
      const shown = Object.values(g.messages).flat().flatMap((m) => m.parts).flatMap((x) => (x.type === 'page' && x.file.id === p.id ? [x.file] : []))[0];
      const page = g.files.find((f) => f.id === p.id) ?? shown;
      if (!page) throw new GatewayError('not_found', 'Page not found');
      const next = { ...page, inPages: p.inPages };
      g.files = [next, ...g.files.filter((f) => f.id !== p.id)];
      if (shown) shown.inPages = p.inPages;
      g.emit('file.updated', next);
      return next;
    },
    'files.sendToDevices': (p) => addFile(p.path, p.caption),
    // LABIB: MCP Apps: no connectors in the preview, so an app card shows the tool's words
    'mcpApps.view': () => { throw new Error('Apps aren’t shown in the preview.'); },
    'mcpApps.call': () => { throw new Error('Apps aren’t shown in the preview.'); },
    'mcpApps.message': () => { throw new Error('Apps aren’t shown in the preview.'); },
    'mcpApps.permission': () => ({ allowed: false }),

    /* ---------- agent bridge ---------- */
    'agent.ask': (p) => ({ answer: p.options?.[0] ?? null }),
    'agent.askForm': () => ({ values: null }),
    'agent.office': () => ({ text: 'The Office manager is not part of the preview.', isError: true }), // LABIB: the method's reply in the preview
    'agent.ui': () => ({ text: 'Cards are shown from the mock chat in the preview.', isError: true }), // LABIB: the method's reply in the preview
    // LABIB: learning from conversations in the preview: on, and nothing learned yet; `?learning=1`: lessons waiting, kept, and corrections counted
    ...previewLearningHandlers(IDS.appu),
    // LABIB: workspaces (labib/packages/workspaces) in the preview, kept in memory; a switch only moves the tick (the real
    // app restarts its core and reloads the window). Personal and Studio; `?workspaces=1` adds Acme's team workspace
    // (open `&cloud=team-admin` too for its members, invite and join requests) and an archived one; `?workspaces=studio`
    // starts in Studio; `?workspaces=busy` answers a switch with two bots mid-turn until "Switch anyway". Join: a code
    // with K7QF waits for an admin, J0IN joins Acme, EXPD has expired, anything else is no such code.
    ...((): Pick<Handlers, 'workspaces.list' | 'workspaces.create' | 'workspaces.update' | 'workspaces.delete' | 'workspaces.restore' | 'workspaces.switch' | 'workspaces.invite' | 'workspaces.join' | 'workspaces.requests' | 'workspaces.answer' | 'workspaces.members' | 'workspaces.suspendMember' | 'workspaces.team'> => {
      const now = Date.now();
      const DAY = 86_400_000;
      const mode = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('workspaces');
      const rich = mode !== null;
      const extra: Workspace[] = [
        { id: 'wmockacme', name: 'Acme', kind: 'team', mark: { colour: 6, pattern: 3 }, state: 'active', current: false, createdAt: now - 3 * DAY, usedAt: now - 3_600_000, muted: true, team: 'team_acme' },
        { id: 'wmockold', name: 'Wedding plans', kind: 'local', mark: { colour: 9, pattern: 5 }, state: 'archived', current: false, createdAt: now - 200 * DAY, usedAt: now - 40 * DAY, archivedAt: now - 20 * DAY, muted: false },
      ];
      let items: Workspace[] = [
        { id: 'personal', name: 'Personal', kind: 'local', mark: { colour: 0, pattern: 0 }, state: 'active', current: mode !== 'studio', createdAt: now - 90 * DAY, usedAt: now - 60_000, muted: false },
        { id: 'wmockstudio', name: 'Studio', kind: 'local', mark: { colour: 5, pattern: 7 }, state: 'active', current: mode === 'studio', createdAt: now - 7 * DAY, usedAt: now - DAY, muted: false },
        ...(rich ? extra : []),
      ];
      let busy = mode === 'busy';
      let members: MethodResult<'workspaces.members'>['members'] = [
        { id: 'acc_priya', email: 'priya@acme.com', role: 'admin', status: 'active', since: now - 30 * DAY, lastActiveAt: now - 2 * 3_600_000, owner: true },
        { id: 'acc_me', email: 'sarthak@example.com', role: 'admin', status: 'active', since: now - 21 * DAY, lastActiveAt: now - 60_000, you: true },
        { id: 'acc_sara', email: 'sara@acme.com', role: 'member', status: 'suspended', since: now - 9 * DAY, lastActiveAt: now - 6 * DAY },
        { id: 'inv_omar', email: 'omar@acme.com', role: 'member', status: 'invited', since: now - 2 * DAY },
      ];
      let requests: { id: string; email: string; name?: string; at: number }[] = rich ? [
        { id: 'req_noura', email: 'noura@example.com', name: 'Noura', at: now - 2 * 3_600_000 },
        { id: 'req_omar', email: 'omar@example.com', at: now - DAY },
      ] : [];
      const find = (id: string): Workspace => { const w = items.find((i) => i.id === id); if (!w) throw notFound('Workspace'); return w; };
      const taken = (m: { colour: number; pattern: number }, except?: string) => items.some((i) => i.id !== except && i.mark.colour === m.colour && i.mark.pattern === m.pattern);
      const put = (w: Workspace): Workspace => { items = items.some((i) => i.id === w.id) ? items.map((i) => (i.id === w.id ? w : i)) : [...items, w]; g.emit('workspaces.updated', { items }); return w; };
      const switchTo = (id: string) => { items = items.map((i) => ({ ...i, current: i.id === id })); g.emit('workspaces.updated', { items }); };
      return {
        'workspaces.list': () => ({ items }),
        'workspaces.create': (p) => {
          if (taken(p.mark)) throw new GatewayError('mark_taken', 'Another workspace on this computer already wears that colour and pattern.');
          const w = put({ id: `wmock${Date.now().toString(36)}`, name: p.name.trim(), kind: 'local', mark: p.mark, state: 'active', current: false, createdAt: Date.now(), muted: false });
          if (p.switchTo) switchTo(w.id);
          return find(w.id);
        },
        'workspaces.update': (p) => {
          const w = find(p.id);
          if (p.mark && taken(p.mark, p.id)) throw new GatewayError('mark_taken', 'Another workspace on this computer already wears that colour and pattern.');
          return put({ ...w, ...(p.name !== undefined ? { name: p.name.trim() } : {}), ...(p.mark ? { mark: p.mark } : {}), ...(p.muted !== undefined ? { muted: p.muted } : {}) });
        },
        'workspaces.delete': (p) => {
          const w = find(p.id);
          if (w.id === 'personal') throw new GatewayError('forbidden', 'Personal can’t be deleted.');
          if (w.current) switchTo('personal');
          if (w.usedAt === undefined) { items = items.filter((i) => i.id !== w.id); g.emit('workspaces.updated', { items }); return { outcome: 'deleted' as const }; }
          put({ ...find(w.id), state: 'archived', archivedAt: Date.now() });
          return { outcome: 'archived' as const };
        },
        'workspaces.restore': (p) => { const { archivedAt: _a, ...w } = find(p.id); return put({ ...w, state: 'active' }); },
        'workspaces.switch': (p) => {
          const w = find(p.id);
          if (w.current) return { ok: true as const };
          if (w.state === 'archived') throw new GatewayError('archived', 'That workspace is archived: restore it first.');
          if (w.kind !== 'local') throw new GatewayError('unavailable', 'A team workspace opens on its team’s computer.');
          if (busy && !p.force) throw new GatewayError('busy', 'Ledger and Labib are in the middle of a turn.', { botIds: ['bot_ledger', 'bot_appu'], names: ['Ledger', 'Labib'] });
          busy = false;
          switchTo(w.id);
          return { ok: true as const };
        },
        'workspaces.invite': () => ({ code: 'K7QF-M2XR', link: 'https://labib.bot/j/K7QF-M2XR', expiresAt: Date.now() + 7 * DAY }),
        'workspaces.join': (p) => {
          const code = p.code.toUpperCase();
          if (code.includes('EXPD')) throw new GatewayError('expired', 'That invite has expired.');
          if (code.includes('J0IN')) {
            const acme = items.find((i) => i.id === 'wmockacme') ?? put({ ...extra[0]!, createdAt: Date.now() });
            return { status: 'joined' as const, workspace: acme, team: 'Acme' };
          }
          if (code.includes('K7QF')) return { status: 'pending' as const, team: 'Acme' };
          throw new GatewayError('invalid_code', 'No workspace has that code.');
        },
        'workspaces.requests': () => ({ requests }),
        'workspaces.answer': (p) => { requests = requests.filter((r) => r.id !== p.requestId); return { ok: true as const }; },
        // LABIB: the members panel as a phone reads it (item 80): Acme's people on a plan with the panel
        'workspaces.members': () => ({ panel: true, canManage: true, members }),
        'workspaces.suspendMember': (p) => {
          members = members.map((m) => (m.id === p.memberId && m.status !== 'invited' ? { ...m, status: p.suspended ? 'suspended' as const : 'active' as const } : m));
          return { panel: true, canManage: true, members };
        },
        'workspaces.team': (p) => {
          if (taken(p.mark)) throw new GatewayError('mark_taken', 'Another workspace on this computer already wears that colour and pattern.');
          const w = put({ id: `wmock${Date.now().toString(36)}`, name: p.name.trim(), kind: 'team', mark: p.mark, state: 'active', current: false, createdAt: Date.now(), muted: false, team: 'team_acme' });
          return { status: 'created' as const, workspace: w };
        },
      };
    })(),
    // LABIB: My tasks (@labib/tasks' own book, in memory) in the preview: the reference's list, in the window's language,
    // with a task the Office manager captured (`?office=…`; Appu without it) and one Ledger did, both waiting for Keep or
    // Dismiss; `?tasks=empty` starts with none
    ...previewTaskHandlers({
      ids: { appu: IDS.appu, ledger: IDS.ledger, office: typeof location !== 'undefined' && new URLSearchParams(location.search).has('office') ? OFFICE_ID : IDS.appu, officeChat: IDS.main, ledgerChat: IDS.ledgerChat },
      lang: () => { try { return localStorage.getItem('appubot:language') ?? 'en'; } catch { return 'en'; } },
      changed: () => g.emit('tasks.changed', { at: Date.now() }),
      fail: (code, message) => new GatewayError(code, message),
      empty: typeof location !== 'undefined' && new URLSearchParams(location.search).get('tasks') === 'empty',
      calendars: !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('calendar') === 'none'), // LABIB: `?calendar=none`: no calendar connected for sync
    }),
    // Notes (@labib/notes' own book, in memory) in the preview: a meeting, ideas, a table with code and math, a note in
    // the other language and one Ledger made; `?notes=empty` starts with none, `?notes=long` adds a long note
    ...previewNoteHandlers({
      botId: IDS.ledger, botChat: IDS.ledgerChat,
      lang: () => { try { return localStorage.getItem('appubot:language') ?? 'en'; } catch { return 'en'; } },
      changed: (id) => g.emit('notes.changed', { at: Date.now(), id }),
      fail: (code, message) => new GatewayError(code, message),
      empty: typeof location !== 'undefined' && new URLSearchParams(location.search).get('notes') === 'empty',
      long: typeof location !== 'undefined' && new URLSearchParams(location.search).get('notes') === 'long',
    }),
    // LABIB: Meetings (@labib/meetings' book in memory) in the preview; `?meetings=empty` starts with none
    ...previewMeetingHandlers({
      botId: IDS.ledger, botChat: IDS.ledgerChat,
      changed: (id) => g.emit('meetings.changed', { at: Date.now(), id }),
      fail: (code, message) => new GatewayError(code, message),
      empty: typeof location !== 'undefined' && new URLSearchParams(location.search).get('meetings') === 'empty',
    }),
    // LABIB: the developer Inspector keeps nothing in the preview
    'inspector.read': () => ({ enabled: false, seq: 0, events: [], more: false }),
    'inspector.set': () => ({ enabled: false, events: 0, threads: 0 }),
    'agent.web': () => ({ text: 'Web pages are not part of the preview.', isError: true }), // LABIB: WebMCP's method in the preview
    // LABIB: Share links (labib/packages/share) in the preview: three bots' links, Revoke takes one away; no bot shares here
    'shares.list': () => ({ items: mockShares.map((x) => ({ ...x })), passwords: true }),
    'shares.revoke': (p) => {
      const i = mockShares.findIndex((x) => x.id === p.id);
      if (i < 0) throw new GatewayError('not_found', `No shared page ${p.id}.`);
      mockShares.splice(i, 1);
      return OK;
    },
    // LABIB: a page or a dashboard shared from its menu in the preview: its link, with a password if asked for, and a row in
    // Settings › Shared pages (2026-12-19 #4, 2026-12-29 #3, #5)
    'shares.createPage': (p) => {
      const page = g.files.find((x) => x.id === p.pageId && x.mimeType === 'text/html');
      if (!page) throw new GatewayError('share_not_found', 'That page isn’t here any more.');
      const owner = g.db.bots[0];
      return mockShare({ id: `shr_page_${page.id}`, kind: 'page', pageId: page.id, title: page.caption || page.name, botId: owner?.id ?? 'bot_ledger', botName: owner?.name ?? 'Labib', bytes: page.size }, p);
    },
    'shares.createDashboard': (p) => {
      const board = mockBoard(p.boardId);
      if (!board) throw new GatewayError('share_not_found', 'That dashboard isn’t here any more.');
      return mockShare({ id: `shr_${board.id}`, kind: 'dashboard', boardId: board.id, title: board.name, bytes: 0 }, p);
    },
    'shares.setPassword': (p) => {
      const share = mockShares.find((x) => x.id === p.id);
      if (!share) throw new GatewayError('not_found', `No shared page ${p.id}.`);
      share.password = p.password !== null;
      return { ...share };
    },
    ...createKnowledgeHandlers(g), // LABIB: an agent's reference files (Files panel) and its search tools
    // LABIB: sharing an agent in the preview: what goes is the preview's Ledger with the bot's own name, a link adds a row to
    // Settings › Shared pages, a link or a file opens to Ledger, and Add makes the agent (on Auto) in the roster
    'bots.share.contents': (p) => { const b = bot(p.id); return { ...previewSharedAgent(), name: b.name, job: b.job, instructions: b.instructions || previewSharedAgent().instructions, avatarStyle: b.avatarStyle }; },
    'bots.share.file': (p) => {
      const b = bot(p.id);
      const contents = { ...previewSharedAgent(), name: b.name, job: b.job };
      // something the window can really fetch, so a mock Save runs to its end
      return { file: { id: `file_agent_${b.id}`, name: `${b.slug}.labib-agent`, mimeType: 'application/vnd.labib.agent+zip', size: contents.bytes, url: 'data:application/vnd.labib.agent+zip;base64,UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==' }, contents };
    },
    'bots.share.link': (p) => {
      const b = bot(p.id);
      const now = Date.now();
      const old = mockShares.find((x) => x.kind === 'agent' && x.botId === b.id);
      const share = { id: old?.id ?? `shr_${b.id}`, kind: 'agent' as const, title: b.name, url: old?.url ?? `https://c7k2m9q4x1za.c.labib.bot/p/${mockShareKey(b.id)}`, botId: b.id, botName: b.name, bytes: 1830, views: old?.views ?? 0, createdAt: old?.createdAt ?? now, expiresAt: now + 30 * 86_400_000 };
      if (old) mockShares.splice(mockShares.indexOf(old), 1);
      mockShares.unshift(share);
      return { share, contents: { ...previewSharedAgent(), name: b.name, job: b.job } };
    },
    'bots.share.open': (p) => {
      if (p.url !== undefined && !parseAgentShareUrl(p.url)) throw new GatewayError('agent_share_link', 'That isn’t a link to a shared Labib agent.');
      const { leftOut: _l, ...preview } = previewSharedAgent();
      return { fileId: 'file_shared_agent', preview, ...(p.url ? { from: new URL(p.url).hostname } : {}) };
    },
    'bots.share.add': (p) => {
      const { name, job, instructions, avatarStyle } = previewSharedAgent();
      const taken = new Set(g.db.bots.map((b) => b.name.toLowerCase()));
      const wanted = taken.has(name.toLowerCase()) ? (p.nameIfTaken ?? name) : name;
      const now = Date.now();
      const slug = botFolderName(wanted);
      return { bot: putBot(BotSchema.parse({ name: wanted, job, instructions, avatarStyle, providerId: g.db.settings.defaultProviderId, modeId: 'auto', computerUse: false, id: newId('bot'), slug, workspace: `/Users/sarthak/Labib/${slug}`, createdAt: now, updatedAt: now })) };
    },
    'agent.share.create': () => ({ status: 'declined' as const }),
    'agent.share.list': () => ({ items: [] }),
    'agent.share.revoke': (p) => { throw new GatewayError('not_found', `No shared page ${p.id} of yours.`); },
    // LABIB: Browser (the bot panel's Browser tab) in the preview: each bot has two pages, the first one it is working on,
    // and one allowed site. No page is drawn (there is no main process to dock it), so the panel shows its stand-in.
    'web.tabs': (p) => { const w = mockWebOf(p.botId); return { tabs: w.tabs.map((x) => ({ ...x })), sites: w.sites.map((x) => ({ ...x })) }; },
    'web.dock': () => OK,
    'web.nav': (p) => {
      const [botId, w] = [...mockWeb].find(([, v]) => v.tabs.some((x) => x.id === p.tabId)) ?? [];
      const tab = w?.tabs.find((x) => x.id === p.tabId);
      if (!botId || !w || !tab) throw new GatewayError('not_found', 'No such page.');
      if (p.action === 'close') w.tabs = w.tabs.filter((x) => x.id !== p.tabId);
      else if (p.action === 'back') Object.assign(tab, { canBack: false, canForward: true });
      else if (p.action === 'forward') Object.assign(tab, { canBack: true, canForward: false });
      else if (p.action === 'window') tab.docked = false;
      else if (p.action === 'stop') tab.loading = false;
      else {
        tab.loading = true;
        const done = setTimeout(() => { g.timers.delete(done); tab.loading = false; g.emit('web.tabs.changed', { botId }); }, 900);
        g.timers.add(done);
      }
      g.emit('web.tabs.changed', { botId });
      return OK;
    },
    'web.revoke': (p) => {
      for (const [botId, w] of mockWeb) {
        const left = w.sites.filter((s) => !(s.threadId === p.threadId && s.site === p.site));
        if (left.length !== w.sites.length) { w.sites = left; g.emit('web.tabs.changed', { botId }); }
      }
      return OK;
    },
    'agent.say': () => ({ ok: true as const }),
    'agent.setRole': (p) => ({ ok: true as const, role: p.role }), // LABIB: a bot's role line (wave 2 item 3)
    'agent.apps.search': () => ({ text: 'Your apps: Gmail (gmail), GitHub (github).' }),
    'agent.apps.schemas': () => ({ text: '{}' }),
    'agent.apps.look': () => ({ text: 'Apps are not opened in the preview.', isError: true }), // LABIB
    'agent.apps.execute': () => ({ text: '{"successful":true}' }),
    'agent.notify': (p) => {
      g.emit('notification', { id: newId('n'), title: p.title, body: p.body ?? '', level: 'info', ts: Date.now() });
      return OK;
    },
    'agent.sendFile': (p) => addFile(p.path, p.caption),
    'agent.showPage': (p) => ({ ok: true as const, bytes: p.html.length }),
    'agent.remember': (p) => {
      const res = appendMemory(appuMemory(), p.text, today());
      g.memory[IDS.appu] = res.memory;
      return { ok: true, path: memPath(), added: res.added, chars: res.memory.length };
    },
    'agent.memory.read': () => { const memory = appuMemory(); return { memory, path: memPath(), chars: memory.length }; },
    'agent.memory.update': (p) => {
      const res = replaceInMemory(appuMemory(), p.find, p.text, today());
      if (!res.ok) throw new GatewayError('invalid_params', res.reason === 'many' ? `${res.matches.length} lines match “${p.find}”: be more precise.` : `No line matches “${p.find}”.`);
      g.memory[IDS.appu] = res.memory;
      return { ok: true, path: memPath(), removed: res.removed[0] ?? '', ...(res.added ? { added: res.added } : {}), chars: res.memory.length };
    },
    'agent.memory.forget': (p) => {
      const res = forgetInMemory(appuMemory(), p.text);
      g.memory[IDS.appu] = res.memory;
      return { ok: true, path: memPath(), removed: res.removed, chars: res.memory.length };
    },
    'agent.saveSkill': (p) => saveSkill(IDS.appu, p.name, p.description ?? '', p.body),
    'agent.context': () => {
      const b = bot(IDS.appu);
      return { botId: b.id, threadId: IDS.main, botName: b.name, workspace: b.workspace, computerUse: b.computerUse };
    },
    // the agent-only bot tools are never called by the UI; enough to type-check and poke at
    'agent.bots.message': (p) => { const b = g.db.bots.find((x) => x.id === p.bot || x.name === p.bot) ?? bot(IDS.ledger); return { bot: { id: b.id, name: b.name }, threadId: IDS.main, reply: 'Sure.', timedOut: false }; },
    'agent.bots.broadcast': (p) => ({ replies: g.db.bots.filter((b) => b.id !== IDS.appu).map((b) => ({ bot: { id: b.id, name: b.name }, reply: `Heard: ${p.text}`, timedOut: false })) }),
    'agent.groups.list': () => (g.db.groups ?? []).map((grp) => ({ ...grp, members: grp.botIds.map((id) => g.db.bots.find((b) => b.id === id)).filter((b): b is Bot => !!b).map((b) => ({ id: b.id, name: b.name, chief: b.chief })) })),
    'agent.groups.post': (p) => { const grp = (g.db.groups ?? []).find((x) => x.id === p.group || x.name === p.group); if (!grp) throw notFound('Group'); const msg: GroupMessage = { id: newId('gm'), groupId: grp.id, from: { kind: 'bot', botId: IDS.appu, name: 'Labib' }, text: p.text, mentions: [], hop: 1, createdAt: Date.now() }; groupMessages[grp.id] = [...(groupMessages[grp.id] ?? []), msg]; g.emit('group.message', msg); return msg; },
    'agent.goal.start': (p) => { const now = Date.now(); return { goal: { objective: p.objective, status: 'active' as const, turns: 0, maxTurns: p.maxTurns ?? 20, startedAt: now, updatedAt: now } }; },
    'agent.goal.finish': (p) => { const now = Date.now(); return { goal: { objective: 'Mock goal', status: p.status, turns: 3, maxTurns: 20, note: p.note, startedAt: now - 300_000, updatedAt: now } }; },
    'agent.groups.create': (p) => { const now = Date.now(); return newTeam({ id: newId('grp'), name: p.name, botIds: p.botIds, ...(p.leadId ? { leadId: p.leadId } : {}), lastMessagePreview: '', working: [], workingIn: {}, chats: [], createdAt: now, updatedAt: now }); },
    'agent.bots.list': () => g.db.bots.map((b) => ({ id: b.id, name: b.name, job: b.job, providerId: b.providerId, agent: b.providerId, isYou: b.id === IDS.appu, status: 'idle' as const, chief: b.chief })),
    'agent.bots.get': (p) => { const { autoApprove: _a, emoji: _e, ...b } = bot(p.id ?? IDS.appu); return { bot: b, isYou: b.id === IDS.appu, agent: b.providerId, models: [], efforts: [], fastAvailable: false, modes: [], agents: [], apps: [], characters: [] }; },
    'agent.bots.update': (p) => {
      const { autoApprove: _a, emoji: _e, ...b } = bot(p.id ?? IDS.appu);
      const { appsTurnOn: _on, appsTurnOff: _off, ...patch } = p.patch;
      return { bot: { ...b, ...patch }, isYou: b.id === IDS.appu, agent: b.providerId, models: [], efforts: [], fastAvailable: false, modes: [], agents: [], apps: [], characters: [] };
    },
    'agent.routines.list': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.routines.create': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.routines.update': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.routines.delete': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.routines.run': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.bots.create': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.react': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.vault.list': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.vault.fill': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.vault.key': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.vault.request': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.apps.request': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.telegram.request': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'vault.list': () => ({ items: mockVault.map(({ secretValues: _s, ...i }) => i), encrypted: true }),
    'vault.save': (p) => mockVaultSave(p),
    'vault.saveMany': (p) => ({ items: p.items.map(mockVaultSave) }),
    /* git and GitHub, and a computer's lent folders (Settings › Transfer): the one mock stands for both computers */
    'github.local': () => ({ git: true, name: 'Ada Lovelace', email: 'ada@example.com', hasToken: true, via: 'gh' as const }),
    'github.localToken': () => ({ token: 'gho_mockmockmockmockmockmockmockmock' }),
    'github.status': () => mockGit,
    'github.setup': (p) => {
      mockGit = {
        ...mockGit, ...(p.name ? { name: p.name } : {}), ...(p.email ? { email: p.email } : {}), ...(p.token ? { login: 'ada' } : {}),
        ...(p.sshKey ? { sshKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockMockMockMockMockMockMockMockMockMockMock ada@example.com (cloud)' } : {}),
      };
      return mockGit;
    },
    'macLink.status': () => mockLink,
    'macLink.setFolders': (p) => { mockLink = { ...mockLink, folders: p.folders, writable: (mockLink.writable ?? []).filter((w) => p.folders.includes(w)) }; return mockLink; },
    'macLink.setWritable': (p) => { mockLink = { ...mockLink, writable: [...(mockLink.writable ?? []).filter((w) => w !== p.folder), ...(p.on ? [p.folder] : [])] }; return mockLink; },
    'macLink.create': (p) => {
      const id = `lnk_${Date.now().toString(36)}`;
      const made = { id, name: p.name, createdAt: Date.now() };
      mockLink = p.for === 'computer' ? { ...mockLink, computer: made } /* LABIB */ : { ...mockLink, links: [...mockLink.links, made] };
      return { id, token: 'mock-link-token-mock-link-token-mock', connectId: 'mockroommockroommockroom00', connectKey: 'bW9ja21vY2ttb2NrbW9ja21vY2ttb2NrbW9ja21vY2s', hostName: 'Ada’s MacBook Pro' };
    },
    'macLink.revoke': (p) => { if (mockLink.computer?.id === p.id) { const { computer: _c, ...rest } = mockLink; mockLink = rest; return mockLink; } /* LABIB */ mockLink = { ...mockLink, links: mockLink.links.filter((l) => l.id !== p.id) }; return mockLink; },
    'macFiles.status': () => mockMacFiles,
    'macFiles.link': (p) => { mockMacFiles = { linked: { linkId: p.linkId, name: p.name, since: Date.now() } }; return mockMacFiles; },
    'macFiles.unlink': () => { mockMacFiles = {}; return mockMacFiles; },
    'macFiles.check': () => (mockMacFiles.linked
      ? { ok: true, name: mockMacFiles.linked.name, folders: mockLink.folders.map((path) => ({ name: path.split('/').pop() || path, path, ...(mockLink.writable?.includes(path) ? { writable: true } : {}) })) }
      : { ok: false, error: 'No computer is linked.' }),
    // LABIB: the person's own computer, used by their agents in the cloud
    'pcUse.status': () => mockPc,
    'pcUse.link': (p) => { mockPc = { linked: { linkId: p.linkId, name: p.name, platform: p.platform, since: Date.now() } }; return mockPc; },
    'pcUse.unlink': () => { mockPc = {}; return mockPc; },
    'pcUse.check': () => (mockPc.linked ? { ok: true, name: mockPc.linked.name } : { ok: false, error: 'No computer is linked.' }),
    'agent.mac.list': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.mac.find': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.mac.fetch': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.mac.put': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'vault.delete': (p) => { mockVault = mockVault.filter((i) => i.id !== p.id); return OK; },
    'vault.reveal': (p) => {
      const item = mockVault.find((i) => i.id === p.id);
      // LABIB: a locked item refuses as the core does (#81)
      if (item?.locked) throw new GatewayError('secret_locked', CORE_ERRORS.vaultLocked!.en);
      return { value: item?.secretValues[p.field] ?? '' };
    },
    'agent.transcribe': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'agent.speak': () => { throw new GatewayError('forbidden', 'Not in the mock'); },
    'chat.react': (p) => {
      const conv = g.messages[p.threadId] ?? [];
      const m = conv.find((x) => x.id === p.messageId);
      if (!m) throw notFound('Message');
      m.reactions = [...(m.reactions ?? []).filter((r) => r.by !== 'user'), ...(p.emoji ? [{ emoji: p.emoji, by: 'user' as const, at: Date.now() }] : [])];
      g.emit('message.reactions', { threadId: p.threadId, messageId: p.messageId, reactions: m.reactions });
      return OK;
    },
    // LABIB: the user's clicks and edits on a bot's card (labib/packages/genui), done as the computer does them
    'chat.ui': (p) => {
      const m = (g.messages[p.threadId] ?? []).find((x) => x.id === p.messageId);
      const partIndex = m ? m.parts.findIndex((q) => q.type === 'component' && q.id === p.componentId) : -1;
      if (!m || partIndex < 0) throw notFound('Card');
      let out: ReturnType<typeof cardAfterEvent>;
      try { out = cardAfterEvent(m.parts[partIndex] as unknown as ComponentPart, p.event); } catch (e) { throw new GatewayError('invalid_params', e instanceof Error ? e.message : String(e)); }
      m.parts[partIndex] = out.part as unknown as (typeof m.parts)[number];
      g.emit('message.part', { threadId: p.threadId, messageId: m.id, partIndex, part: m.parts[partIndex]! });
      return { ok: true as const, rev: out.part.rev };
    },
    'agent.bots.history': () => ({ messages: [], hasMore: false }),

    /* ---------- settings & system ---------- */
    'settings.get': () => g.db.settings,
    'folders.browse': (p) => { // LABIB: a cloud computer's folders, for New agent
      const at = mockBrowseFolders(g.db.system.homeDir ?? '/home/node', p?.path);
      if (!at) throw new GatewayError('not_found', 'That folder can’t be opened.');
      return at;
    },
    'fileAccess.status': () => mockFileAccessStatus(), // LABIB: Settings › Agent capabilities › Folders
    'settings.update': (p) => {
      const cur = g.db.settings;
      const next = SettingsSchema.parse({
        ...cur, ...p,
        gateway: { ...cur.gateway, ...p.gateway },
        computer: { ...cur.computer, ...p.computer },
        approvals: { ...cur.approvals, ...p.approvals },
        notifications: { ...cur.notifications, ...p.notifications },
        power: { ...cur.power, ...p.power },
        voice: { ...cur.voice, ...p.voice },
      });
      g.db.settings = next;
      g.emit('settings.updated', next);
      if (next.computer.background !== g.db.computer.background) putComputer({ background: next.computer.background });
      return next;
    },
    'system.info': () => ({ ...g.db.system, uptimeSec: g.db.system.uptimeSec + Math.round(performance.now() / 1000) }),
    'system.openPath': () => OK,
    'system.ping': () => ({ pong: true, ts: Date.now() }),
    'system.testNotification': () => ({ shown: true }),
    'system.openNotificationSettings': () => ({ ok: true as const }),
    // ?notifications=off|not-asked previews the chat's "notifications are off" notice
    'system.notificationAccess': () => ({ access: mockNotificationAccess() }),
    'system.requestNotifications': () => { notifyAccess = 'on'; return { access: 'on' as const }; },
    // "Check for updates" finds 0.2.0 and downloads it in a few steps
    'system.checkForUpdate': () => {
      const setUpdate = (update: NonNullable<typeof g.db.system.update>) => {
        const required = g.db.system.update?.required;
        g.db.system = { ...g.db.system, update: required ? { ...update, required } : update };
        g.emit('system.updated', g.db.system);
      };
      if (g.db.system.update?.state === 'ready') return g.db.system.update;
      setUpdate({ state: 'downloading', version: '0.2.0', percent: 0, checkedAt: Date.now() });
      for (const [i, percent] of [18, 47, 76, 100].entries()) {
        setTimeout(() => setUpdate(percent < 100
          ? { state: 'downloading', version: '0.2.0', percent, checkedAt: Date.now() }
          : { state: 'ready', version: '0.2.0', checkedAt: Date.now() }), 500 * (i + 1));
      }
      return g.db.system.update!;
    },
    // "restarts" into the new version: no longer stopped
    'system.installUpdate': () => {
      g.db.system = { ...g.db.system, update: { state: 'up-to-date', checkedAt: Date.now() } };
      g.emit('system.updated', g.db.system);
      return { ok: true as const };
    },
    'power.setLidClosed': (p) => {
      g.db.settings = SettingsSchema.parse({ ...g.db.settings, power: { ...g.db.settings.power, lidClosed: p.on } });
      g.emit('settings.updated', g.db.settings);
      return { keepingAwake: g.db.settings.power.keepAwake, lidClosed: p.on ? 'on' : 'off', lidRule: p.on || !p.forgetRule };
    },
  };
}

/** `?notifications=off|not-asked|unknown`; first-run setup (`?onboarding=1`) starts not asked; Allow turns it on */
let notifyAccess: NotificationAccess | null = null;
function mockNotificationAccess(): NotificationAccess {
  if (notifyAccess) return notifyAccess;
  const q = new URLSearchParams(location.search);
  const v = q.get('notifications');
  return v === 'off' || v === 'not-asked' || v === 'unknown' || v === 'on' ? v : q.get('onboarding') === '1' ? 'not-asked' : 'on';
}

/** `vault.save` in the mock (also each item of `vault.saveMany`) */
function mockVaultSave(p: MethodParams<'vault.save'>): VaultItem {
  const prev = mockVault.find((i) => i.id === p.id);
  const secretValues = { ...prev?.secretValues };
  // LABIB: a locked item stays locked until a new secret is saved (#81)
  const locked = !!prev?.locked && !Object.values(p.secrets ?? {}).some(Boolean);
  for (const [k, v] of Object.entries(p.secrets ?? {})) { if (v) secretValues[k] = v; else delete secretValues[k]; }
  const now = Date.now();
  const { secrets: _in, ...fields } = p;
  const item: MockVaultItem = {
    ...fields, contact: fields.contact ? VaultContactSchema.parse(fields.contact) : undefined, id: prev?.id ?? `vlt_${now.toString(36)}`, secrets: Object.keys(secretValues) as VaultItem['secrets'], secretValues,
    hint: locked ? undefined : secretValues.number?.slice(-4) ?? secretValues.key?.slice(-4), brand: secretValues.number ? cardBrand(secretValues.number) : undefined,
    ...(locked ? { locked: true } : {}), // LABIB (#81)
    createdAt: prev?.createdAt ?? now, updatedAt: now,
  };
  mockVault = prev ? mockVault.map((i) => (i.id === item.id ? item : i)) : [...mockVault, item];
  const { secretValues: _s, ...out } = item;
  return out;
}
/** git and GitHub as the mock's computers have them, and the folders one lends the other (Settings › Transfer) */
let mockGit: GitSetup = { git: true };
/** linked, Documents taking the bots' changes, a file saved this morning: every row of "Files on your Mac" shows */
let mockLink: MacLinkStatus = {
  folders: ['/Users/ada/Desktop', '/Users/ada/Documents/MARKETING'],
  writable: ['/Users/ada/Documents/MARKETING'],
  links: [{ id: 'lnk_mock', name: 'Ada’s Cloud Computer', createdAt: Date.now() - 3 * 86_400_000, lastUsedAt: Date.now() - 40 * 60_000, lastSavedAt: Date.now() - 38 * 60_000, lastSavedName: 'launch-article.md' }],
};
let mockMacFiles: MacFilesStatus = { linked: { linkId: 'lnk_mock', name: 'Ada’s MacBook Pro', since: Date.now() - 3 * 86_400_000 } };
/** LABIB: the person's own computer, when their agents may use it (Settings > Computer use) */
let mockPc: PcUseStatus = {};

/** LABIB: 0.6 s of a soft rising tone as a 16 kHz WAV, base64 (the preview's stand-in for a provider's spoken phrase) */
function mockToneWav(): string {
  const rate = 16_000;
  const n = Math.round(rate * 0.6);
  const bytes = new Uint8Array(44 + n * 2);
  const v = new DataView(bytes.buffer);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * (330 + 220 * i / n) * i) / rate) * 6000 * Math.min(1, (n - i) / 800)), true);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** LABIB: a made-up but real-looking 43-character share key, the same for the same agent */
function mockShareKey(seed: string): string {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let h = 2166136261, out = '';
  for (let i = 0; i < 43; i++) { h = Math.imul(h ^ seed.charCodeAt(i % seed.length) ^ i, 16777619) >>> 0; out += abc[h & 63]; }
  return out;
}
