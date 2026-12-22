/**
 * Labib's strings, in English and Arabic, for AppuBot's `t()`/`tn()` (chat-core i18n). They live here, not in chat-core's
 * en.ts and translations.ts, so a merge from AppuBot never meets them. Every key starts with `labib.`.
 *
 * How they reach `t()`:
 *  - English: `t` reads `en` for the English interface and as the fallback of every other language, and `addTranslations`
 *    cannot change it, so the English strings are added to that table in place.
 *  - Arabic: chat-core's Arabic table is handed to `addTranslations` as a chunk the window loads when the interface needs
 *    it, and a later `addTranslations` replaces a whole language's table. So ours go into that table's own object (the
 *    chunk's `TRANSLATIONS.ar`, which `addTranslations` keeps) as soon as the interface is Arabic, and `addTranslations`
 *    is called once more so the components draw again.
 * `installTranslations()` is called once, from the window seam (`@labib/wiring/renderer`).
 */
import { GENUI_AR, GENUI_EN } from './genui/strings';
import { FEATURE_WORDS_AR, FEATURE_WORDS_EN } from './words/features';
import { addTranslations, en, getLocale, hasTranslations, onLocaleChange, type Messages } from '@appubot/chat-core';
import { CHANNELS_AR, CHANNELS_EN } from './chatChannelsText';
import { REST_AR, REST_EN } from './restText';
import { NOTICES_AR, NOTICES_EN } from './notices/strings';
import { SIGN_IN_AR, SIGN_IN_EN } from './signIn/strings'; // a browser asking to sign in (Labib in Chrome)
import { WIZARD_AR, WIZARD_EN } from './botWizard/strings';
import { TEAM_AR, TEAM_EN } from './teamWizardText';
import { FOLDER_AR, FOLDER_EN } from './folderText';
import { CALL_AR, CALL_EN } from './callText';
import { MARKET_AR, MARKET_EN } from './market/strings';
import { COPY_BOT_AR, COPY_BOT_EN } from './copyBot/strings';
import { BROWSER_AR, BROWSER_EN } from './browser/strings';
import { VOICE_CLOUD_AR, VOICE_CLOUD_EN } from './voiceCloud/strings';
import { VOICE_SPEECH_AR, VOICE_SPEECH_EN } from './voiceSpeech/strings';
import { WORKSPACES_AR, WORKSPACES_EN } from './workspaces/strings';
import { ACCOUNTS_AR, ACCOUNTS_EN } from './accounts/strings';
import { RAIL_AR, RAIL_EN } from './rail/strings';
import { LABIB_AGENT_AR, LABIB_AGENT_EN } from './labibAgent/strings'; // Labib's own agent (item 49)
import { SUPPORT_AR, SUPPORT_EN } from './support/strings';
import { CLOUD_PROMO_AR, CLOUD_PROMO_EN } from './cloudPromo/strings';
import { TASKS_AR, TASKS_EN } from './tasks/strings';
import { NOTES_AR, NOTES_EN } from './notes/strings';
import { SHARES_AR, SHARES_EN } from './shares/strings'; // Settings › Shared pages
import { AGENT_SHARE_AR, AGENT_SHARE_EN } from './agentShare/strings'; // sharing an agent by link or file
import { FOLDERS_AR, FOLDERS_EN } from './folders/strings'; // Settings › Agent capabilities › Folders
import { CHAT_LOOK_AR, CHAT_LOOK_EN } from './chatLook/strings'; // the chat's look and the agent header (wave 3)
import { CHAT_TABS_AR, CHAT_TABS_EN } from './chatTabs/strings'; // the chat's Home and Conversation tabs (wave 4)
import { THEME_AR, THEME_EN } from './theme/strings';
import { SETTINGS_WORDS_AR, SETTINGS_WORDS_EN } from './words/settings'; // Settings and the Vault (العربية 6)
import { SETTINGS_GROUPS_AR, SETTINGS_GROUPS_EN } from './settingsGroups/strings';
import { LIBRARY_AR, LIBRARY_EN } from './library/strings';
import { ONBOARDING_AR, ONBOARDING_EN } from './onboarding/strings';
import { SERVER_WORDS_AR, SERVER_WORDS_EN } from './serverWords/strings';
import { ACCOUNT_PAGES_AR, ACCOUNT_PAGES_EN } from './accountPages/strings';
import { APP_WORDS_AR, APP_WORDS_EN } from './appWords/strings';
import { MORE_WORDS_AR, MORE_WORDS_EN } from './appWords/more';
import { LAST_WORDS_AR, LAST_WORDS_EN } from './appWords/last';
import { CHAT_WORDS_AR, CHAT_WORDS_EN } from './chatWords/strings';
import { WINDOW_BUTTONS_AR, WINDOW_BUTTONS_EN } from './windowButtons/strings';
import { LEFTOVERS_AR, LEFTOVERS_EN } from './words/leftovers';

type Table = Record<string, string>;

const SHAPES_EN: Table = {
  'labib.face.shape.circle': 'Circle', 'labib.face.shape.pebble': 'Pebble', 'labib.face.shape.squircle': 'Squircle',
  'labib.face.shape.capsule': 'Capsule', 'labib.face.shape.triangle': 'Triangle', 'labib.face.shape.hexagon': 'Hexagon',
  'labib.face.shape.cloud': 'Cloud', 'labib.face.shape.droplet': 'Droplet', 'labib.face.shape.square': 'Square',
  'labib.face.shape.diamond': 'Diamond', 'labib.face.shape.pentagon': 'Pentagon',
};
const SHAPES_AR: Table = {
  'labib.face.shape.circle': 'دائرة', 'labib.face.shape.pebble': 'حصاة', 'labib.face.shape.squircle': 'مربّع مدوّر',
  'labib.face.shape.capsule': 'كبسولة', 'labib.face.shape.triangle': 'مثلّث', 'labib.face.shape.hexagon': 'سداسي',
  'labib.face.shape.cloud': 'سحابة', 'labib.face.shape.droplet': 'قطرة', 'labib.face.shape.square': 'مربّع',
  'labib.face.shape.diamond': 'معيّن', 'labib.face.shape.pentagon': 'خماسي',
};
const EXPR_EN: Table = {
  'labib.face.expr.own': 'Its own', 'labib.face.expr.neutral': 'Neutral', 'labib.face.expr.attentive': 'Attentive',
  'labib.face.expr.surprised': 'Surprised', 'labib.face.expr.excited': 'Excited', 'labib.face.expr.happy': 'Happy',
  'labib.face.expr.laughing': 'Laughing', 'labib.face.expr.angry': 'Angry', 'labib.face.expr.sad': 'Sad',
  'labib.face.expr.scared': 'Scared', 'labib.face.expr.suspicious': 'Suspicious', 'labib.face.expr.confused': 'Confused',
  'labib.face.expr.curious': 'Curious', 'labib.face.expr.proud': 'Proud', 'labib.face.expr.shy': 'Shy',
  'labib.face.expr.unimpressed': 'Unimpressed', 'labib.face.expr.sleepy': 'Sleepy',
};
const EXPR_AR: Table = {
  'labib.face.expr.own': 'الأصلي', 'labib.face.expr.neutral': 'محايد', 'labib.face.expr.attentive': 'منتبه',
  'labib.face.expr.surprised': 'مندهش', 'labib.face.expr.excited': 'متحمّس', 'labib.face.expr.happy': 'سعيد',
  'labib.face.expr.laughing': 'ضاحك', 'labib.face.expr.angry': 'غاضب', 'labib.face.expr.sad': 'حزين',
  'labib.face.expr.scared': 'خائف', 'labib.face.expr.suspicious': 'مرتاب', 'labib.face.expr.confused': 'محتار',
  'labib.face.expr.curious': 'فضولي', 'labib.face.expr.proud': 'فخور', 'labib.face.expr.shy': 'خجول',
  'labib.face.expr.unimpressed': 'غير مكترث', 'labib.face.expr.sleepy': 'نعسان',
};

/** English: the source, as chat-core's en.ts is for the rest. */
export const EN: Table = {
  'labib.screen.hd': 'HD view',
  'labib.screen.hdHint': 'Watch and use this computer in high definition (voxl), in your browser',
  ...SHAPES_EN,
  ...FEATURE_WORDS_EN,
  ...EXPR_EN,
  ...GENUI_EN,
  // Settings › Channels: Slack, Discord, WhatsApp, Teams
  ...CHANNELS_EN,
  ...REST_EN,
  ...NOTICES_EN,
  ...SIGN_IN_EN,
  // the bot wizard (create a bot, or edit one: name and look, instructions, skills, review)
  ...WIZARD_EN,
  // the hire-a-team wizard
  ...TEAM_EN,
  // a folder chosen with the system's picker (both wizards)
  ...FOLDER_EN,
  // the voice call (apps/desktop features/voice)
  ...CALL_EN,
  // the Marketplace (Apps, Agents, Skills)
  ...MARKET_EN,
  ...COPY_BOT_EN,
  // the Browser tab in the bot's panel
  ...BROWSER_EN,
  // cloud voice by API: Settings › Voice › Cloud voices, a bot's Voice row (voiceCloud/strings.ts)
  ...VOICE_CLOUD_EN,
  ...VOICE_SPEECH_EN,
  // workspaces: the switcher, New workspace, Join a workspace, Settings › Workspace (workspaces/strings.ts)
  ...WORKSPACES_EN,
  ...ACCOUNTS_EN,
  ...RAIL_EN,
  ...LABIB_AGENT_EN,
  ...SUPPORT_EN,
  ...CLOUD_PROMO_EN,
  ...TASKS_EN,
  ...NOTES_EN,
  ...SHARES_EN,
  ...AGENT_SHARE_EN,
  ...FOLDERS_EN,
  ...CHAT_LOOK_EN,
  ...CHAT_TABS_EN,
  ...THEME_EN,
  ...SETTINGS_WORDS_EN,
  // Settings' four sections and their tab row
  ...SETTINGS_GROUPS_EN,
  ...LIBRARY_EN,
  // first-run setup and what it shows (an agent's buttons, the pairing sign-in, the cloud pane); the plan cards and
  // permission rows it shows are Settings' (accountPages)
  ...ONBOARDING_EN,
  // what the backend and the core say themselves: progress and failure lines, error notices by code
  ...SERVER_WORDS_EN,
  // Settings › Account and management: Account, Billing, Usage, Permissions, Team (accountPages/strings.ts)
  ...ACCOUNT_PAGES_EN,
  ...APP_WORDS_EN,
  ...MORE_WORDS_EN,
  ...LAST_WORDS_EN,
  ...CHAT_WORDS_EN,
  // the window's own minimise, maximise and close on Windows and Linux
  ...WINDOW_BUTTONS_EN,
  // the last English the window drew by itself (a message on its way, toasts, confirmations)
  ...LEFTOVERS_EN,
  // the face picker
  'labib.face.tab': 'Faces',
  'labib.face.surprise': 'Surprise me',
  'labib.face.characters': 'Characters',
  'labib.face.shapes': 'Shapes',
  'labib.face.colour': 'Colour',
  'labib.face.colourN': 'Colour {n}',
  'labib.face.expression': 'Expression',
  'labib.face.eyes': 'Eye size',
  'labib.face.change': 'Change {name}’s face',
  'labib.face.preview': 'Face',
  // the entry in the sidebar, and the gallery
  'labib.hire.open': 'Hire a team',
  'labib.hire.title': 'Hire a team',
  'labib.hire.subtitle': 'Pick a ready-made team. It comes with its agents, their skills and a room that brings them together.',
  'labib.hire.search': 'Search teams',
  'labib.hire.noMatch': 'Nothing matches “{query}”.',
  'labib.hire.members_one': '{count} agent',
  'labib.hire.members_other': '{count} agents',
  'labib.hire.lead': 'Led by {name}',
  'labib.hire.room': 'Up to {hops} messages between the agents before the room pauses.',
  'labib.hire.hireTeam': 'Hire this team',
  'labib.hire.hiring': 'Hiring…',
  'labib.hire.failed': 'Could not hire: {error}',
  'labib.hire.failedClean': 'Nothing was created.',
  'labib.hire.failedLeft': 'Some of it could not be taken back: {ids}.',
  'labib.hire.single': 'Or start with a single agent',
  'labib.hire.singleHint': 'Pick a ready-made agent, or start from scratch.',
  'labib.hire.newAgent': 'New agent',
  'labib.hire.noEngine': 'No agent engine is installed and switched on yet. Set one up in Settings first.',
  // the new-agent page
  'labib.agent.title': 'New agent',
  'labib.agent.steps': 'Steps',
  'labib.agent.step.job': 'Job',
  'labib.agent.step.who': 'Who',
  'labib.agent.step.work': 'How it works',
  'labib.agent.job.heading': 'What should it do?',
  'labib.agent.job.search': 'Search ready-made agents',
  'labib.agent.job.scratch': 'Start from scratch',
  'labib.agent.job.scratchHint': 'A blank agent: you choose everything yourself.',
  'labib.agent.who.name': 'Name',
  'labib.agent.who.role': 'Role',
  'labib.agent.who.rolePlaceholder': 'What it does, in one line',
  'labib.agent.who.manner': 'Manner',
  'labib.agent.who.blank': 'No manner (a blank page)',
  'labib.agent.who.skills': 'Skills',
  'labib.agent.who.noSkills': 'No skills yet.',
  'labib.agent.who.addSkill': 'Add a skill',
  'labib.agent.who.removeSkill': 'Remove {name}',
  'labib.agent.manner.calm': 'Calm',
  'labib.agent.manner.warm': 'Warm',
  'labib.agent.manner.brisk': 'Brisk',
  'labib.agent.manner.careful': 'Careful',
  'labib.agent.work.engine': 'Agent engine',
  'labib.agent.work.engineDefault': 'The default from Settings',
  'labib.agent.work.approvals': 'Permissions',
  'labib.agent.work.auto': 'Auto',
  'labib.agent.work.full': 'Full access',
  'labib.agent.work.folder': 'Folder',
  'labib.agent.work.folderNote': 'Labib gives every agent a folder of its own on this computer, named after it.',
  'labib.agent.next': 'Next',
  'labib.agent.hire': 'Hire',
  'labib.agent.needName': 'Give it a name to hire it.',
  'labib.agent.preview': 'Preview',
  'labib.agent.unnamed': 'Unnamed',
  'labib.agent.saysFirst': 'It says first',
  // a turn stopped because its agent isn't signed in on that computer (the failure card in the chat)
  'labib.signIn.title': 'Sign in to {agent} on {computer} to continue',
  'labib.signIn.body': '{bot} can’t answer until {agent} is signed in.',
  'labib.signIn.action': 'Sign in',
  'labib.signIn.retry': 'Try again',
  'labib.cloud.creditLow.title': 'Cloud computer credit is running low',
  'labib.cloud.creditLow.body': 'The cloud provider’s prepaid credit will run out soon. Top it up so customers’ computers keep running.',
  'labib.signIn.thisAgent': 'its agent',
  'labib.billing.portalNote': 'These open Labib’s secure billing page in your browser.',
  // pairing a phone with a cloud computer (Settings › Devices, onboarding): the QR carries the computer's own address and key
  'labib.pair.cloud.description': 'Pair your phone with this cloud computer.',
  'labib.pair.cloud.steps': 'Open Labib on your phone, tap Pair, and scan this code.',
  'labib.pair.cloud.reach': 'Your phone reaches this cloud computer from anywhere, encrypted end to end.',
  'labib.pair.cloud.once': 'The code works once and expires in a few minutes. Anyone who scans it can reach this cloud computer, so don’t share it.',
  'labib.pair.cloud.copy': 'Copy pairing link',
  'labib.pair.cloud.copied': 'Link copied',
  'labib.pair.cloud.copyHint': 'No camera? Send the link to your phone and open it there.',
  'labib.pair.cloud.devices': 'Phones and computers paired with this cloud computer.',
  'labib.pair.cloud.none': 'Pair your phone with this cloud computer to chat with your bots, approve actions and watch live from anywhere.',
  // learning from conversations (Learning.tsx): the chat's line, the list under the memory, the switches
  'labib.learn.line': 'Learned: {lesson}',
  'labib.learn.skillLine': 'Learned a skill: {lesson}',
  'labib.learn.undo': 'Undo',
  'labib.learn.undone': 'Undone',
  'labib.learn.suggested': 'Suggested lesson',
  'labib.learn.suggestedSkill': 'Suggested skill',
  'labib.learn.suggestedChange': 'Suggested change to a skill',
  'labib.learn.quote': 'From your words: “{quote}”',
  'labib.learn.keep': 'Keep',
  'labib.learn.edit': 'Edit',
  'labib.learn.discard': 'Discard',
  'labib.learn.discarded': 'Discarded',
  'labib.learn.editLabel': 'What to keep',
  'labib.learn.skillNow': 'Now',
  'labib.learn.skillAfter': 'After the change',
  'labib.learn.waitingTitle': 'Waiting for you',
  'labib.learn.corrected': 'Corrected in the last 7 days: {now} of every 100 requests. In the four weeks before: {before}.',
  'labib.learn.correctedFew': 'Corrected in the last five weeks: {corrected}. Requests: {requests}. Too few yet to compare weeks.',
  'labib.learn.correctedHint': 'Counted from its chats: requests where the answer was called wrong, was asked for again, or got a 👎.',
  'labib.learn.botSwitch': 'Learn from conversations',
  'labib.learn.botHint': 'What you tell {name} about how you like things goes into its memory, with Undo in the chat. What it works out from a correction waits for you to keep it. Each time is one short request to its agent.',
  'labib.learn.offEverywhere': 'Off for every agent (Settings › Instructions).',
  'labib.learn.listTitle': 'Learned on its own',
  'labib.learn.skillItem': 'Skill: {lesson}',
  'labib.learn.remove': 'Remove',
  'labib.learn.removeItem': 'Remove “{lesson}”',
  'labib.learn.globalSwitch': 'Agents learn from conversations',
  'labib.learn.globalHint': 'When a chat goes quiet after you correct an agent or say how you like things, it saves what you said to its memory, with Undo in the chat, and asks you before it keeps a lesson it worked out itself. New skills wait for you too. Never passwords, codes or card numbers. Off: agents keep only what they choose to remember.',
  // the developer Inspector (Settings › About › Developer, and its panel)
  'labib.inspector.group': 'Developer',
  'labib.inspector.setting': 'Inspector',
  'labib.inspector.settingHint': 'Shows each bot’s raw agent traffic, its tool and gateway calls and its session, live, for debugging. Secrets are redacted. Open it with {keys}.',
  'labib.inspector.open': 'Open',
  'labib.inspector.title': 'Inspector',
  'labib.inspector.thisChat': 'This chat',
  'labib.inspector.allChats': 'All chats',
  'labib.inspector.pause': 'Pause',
  'labib.inspector.resume': 'Resume',
  'labib.inspector.paused': 'Paused',
  'labib.inspector.clear': 'Clear',
  'labib.inspector.export': 'Export',
  'labib.inspector.close': 'Close',
  'labib.inspector.search': 'Search events',
  'labib.inspector.all': 'All',
  'labib.inspector.copy': 'Copy JSON',
  'labib.inspector.copied': 'Copied',
  'labib.inspector.resize': 'Resize the Inspector',
  'labib.inspector.empty': 'Nothing yet. Send this bot a message and what passes shows here.',
  'labib.inspector.noChat': 'Open a chat to see its bot’s traffic, or look at all chats.',
  'labib.inspector.off': 'The Inspector is off. Turn it on to record what the bots do.',
  'labib.inspector.turnOn': 'Turn on',
  'labib.inspector.remote': 'The Inspector shows this computer’s bots, and the computer on screen is another one.',
  'labib.inspector.error': 'Could not read the Inspector: {error}',
  'labib.inspector.events_one': '{count} event',
  'labib.inspector.events_other': '{count} events',
  'labib.inspector.toAgent': 'To the agent',
  'labib.inspector.fromAgent': 'From the agent',
  'labib.inspector.botCalls': 'The bot calls Labib',
  'labib.inspector.gatewayAnswers': 'Labib answers the bot',
  'labib.inspector.kind.prompt': 'Prompts',
  'labib.inspector.kind.message': 'Messages',
  'labib.inspector.kind.thought': 'Thoughts',
  'labib.inspector.kind.tool': 'Tools',
  'labib.inspector.kind.plan': 'Plans',
  'labib.inspector.kind.update': 'Updates',
  'labib.inspector.kind.permission': 'Permissions',
  'labib.inspector.kind.result': 'Stops',
  'labib.inspector.kind.error': 'Errors',
  'labib.inspector.kind.rpc': 'ACP calls',
  'labib.inspector.kind.gateway': 'Gateway',
  'labib.inspector.kind.life': 'Session',
  // a connector's own interface in the chat (MCP Apps: McpAppCard)
  'labib.mcpApps.label': '{name} app',
  'labib.mcpApps.loading': 'Opening the {name} app…',
  'labib.mcpApps.ask': 'The {name} app wants to act for you in this chat: use {name}’s tools and write here as you.',
  'labib.mcpApps.allow': 'Allow in this chat',
  'labib.mcpApps.deny': 'Don’t allow',
  'labib.mcpApps.unavailable': 'This app can’t be shown here.',
  'labib.mcpApps.left': 'The app tried to leave its page, so it was stopped.',
};

/** Arabic. */
export const AR: Table = {
  'labib.screen.hd': 'عرض عالي الدقة',
  'labib.screen.hdHint': 'شاهد هذا الكمبيوتر واستخدمه بدقة عالية (voxl) في متصفحك',
  ...SHAPES_AR,
  ...FEATURE_WORDS_AR,
  ...EXPR_AR,
  ...GENUI_AR,
  ...CHANNELS_AR,
  ...REST_AR,
  ...NOTICES_AR,
  ...SIGN_IN_AR,
  ...WIZARD_AR,
  ...TEAM_AR,
  ...FOLDER_AR,
  ...CALL_AR,
  ...MARKET_AR,
  ...COPY_BOT_AR,
  ...BROWSER_AR,
  ...VOICE_CLOUD_AR,
  ...VOICE_SPEECH_AR,
  ...WORKSPACES_AR,
  ...ACCOUNTS_AR,
  ...RAIL_AR,
  ...LABIB_AGENT_AR,
  ...SUPPORT_AR,
  ...CLOUD_PROMO_AR,
  ...TASKS_AR,
  ...NOTES_AR,
  ...SHARES_AR,
  ...AGENT_SHARE_AR,
  ...FOLDERS_AR,
  ...CHAT_LOOK_AR,
  ...CHAT_TABS_AR,
  ...THEME_AR,
  ...SETTINGS_WORDS_AR,
  ...SETTINGS_GROUPS_AR,
  ...LIBRARY_AR,
  ...ONBOARDING_AR,
  ...SERVER_WORDS_AR,
  ...ACCOUNT_PAGES_AR,
  ...APP_WORDS_AR,
  ...MORE_WORDS_AR,
  ...LAST_WORDS_AR,
  ...CHAT_WORDS_AR,
  ...WINDOW_BUTTONS_AR,
  ...LEFTOVERS_AR,
  'labib.face.tab': 'الوجوه',
  'labib.face.surprise': 'فاجئني',
  'labib.face.characters': 'الشخصيات',
  'labib.face.shapes': 'الأشكال',
  'labib.face.colour': 'اللون',
  'labib.face.colourN': 'اللون {n}',
  'labib.face.expression': 'التعبير',
  'labib.face.eyes': 'حجم العينين',
  'labib.face.change': 'غيّر وجه {name}',
  'labib.face.preview': 'الوجه',
  'labib.hire.open': 'وظّف فريقا',
  'labib.hire.title': 'وظّف فريقا',
  'labib.hire.subtitle': 'اختر فريقا جاهزا. يأتيك بوكلائه ومهاراتهم وغرفة تجمعهم.',
  'labib.hire.search': 'ابحث عن فريق',
  'labib.hire.noMatch': 'لا شيء يطابق «{query}».',
  'labib.hire.members_zero': 'لا وكلاء',
  'labib.hire.members_one': 'وكيل واحد',
  'labib.hire.members_two': 'وكيلان',
  'labib.hire.members_few': '{count} وكلاء',
  'labib.hire.members_many': '{count} وكيلا',
  'labib.hire.members_other': '{count} وكيل',
  'labib.hire.lead': 'بقيادة {name}',
  'labib.hire.room': 'حتى {hops} رسائل بين الوكلاء قبل أن تتوقف الغرفة.',
  'labib.hire.hireTeam': 'وظّف هذا الفريق',
  'labib.hire.hiring': 'جار التوظيف…',
  'labib.hire.failed': 'تعذّر التوظيف: {error}',
  'labib.hire.failedClean': 'لم يُنشأ شيء.',
  'labib.hire.failedLeft': 'تعذّر التراجع عن بعضه: {ids}.',
  'labib.hire.single': 'أو ابدأ بوكيل واحد',
  'labib.hire.singleHint': 'اختر وكيلا جاهزا، أو ابدأ من الصفر.',
  'labib.hire.newAgent': 'وكيل جديد',
  'labib.hire.noEngine': 'لا يوجد محرّك مثبّت ومفعّل بعد. أعدّ واحدا من الإعدادات أولا.',
  'labib.agent.title': 'وكيل جديد',
  'labib.agent.steps': 'الخطوات',
  'labib.agent.step.job': 'الوظيفة',
  'labib.agent.step.who': 'من هو',
  'labib.agent.step.work': 'طريقة العمل',
  'labib.agent.job.heading': 'ماذا سيعمل؟',
  'labib.agent.job.search': 'ابحث عن وكيل جاهز',
  'labib.agent.job.scratch': 'ابدأ من الصفر',
  'labib.agent.job.scratchHint': 'وكيل فارغ: تختار كل شيء بنفسك.',
  'labib.agent.who.name': 'الاسم',
  'labib.agent.who.role': 'الدور',
  'labib.agent.who.rolePlaceholder': 'ما يفعله، في سطر واحد',
  'labib.agent.who.manner': 'الأسلوب',
  'labib.agent.who.blank': 'بلا أسلوب (صفحة بيضاء)',
  'labib.agent.who.skills': 'المهارات',
  'labib.agent.who.noSkills': 'لا مهارات بعد.',
  'labib.agent.who.addSkill': 'أضف مهارة',
  'labib.agent.who.removeSkill': 'أزل {name}',
  'labib.agent.manner.calm': 'هادئ',
  'labib.agent.manner.warm': 'ودود',
  'labib.agent.manner.brisk': 'سريع',
  'labib.agent.manner.careful': 'دقيق',
  'labib.agent.work.engine': 'محرّك الوكيل',
  'labib.agent.work.engineDefault': 'الافتراضي من الإعدادات',
  'labib.agent.work.approvals': 'الأذونات',
  'labib.agent.work.auto': 'تلقائي',
  'labib.agent.work.full': 'وصول كامل',
  'labib.agent.work.folder': 'المجلد',
  'labib.agent.work.folderNote': 'يمنح لبيب كل وكيل مجلدا خاصا به على هذا الكمبيوتر، باسمه.',
  'labib.agent.next': 'التالي',
  'labib.agent.hire': 'وظّف',
  'labib.agent.needName': 'أعطه اسما ليمكن توظيفه.',
  'labib.agent.preview': 'معاينة',
  'labib.agent.unnamed': 'بلا اسم',
  'labib.agent.saysFirst': 'أول ما يقوله',
  'labib.signIn.title': 'سجّل الدخول إلى {agent} على {computer} للمتابعة',
  'labib.signIn.body': 'لا يستطيع {bot} الرد قبل تسجيل الدخول إلى {agent}.',
  'labib.signIn.action': 'تسجيل الدخول',
  'labib.signIn.retry': 'حاول مرة أخرى',
  'labib.cloud.creditLow.title': 'رصيد الأجهزة السحابية يوشك على النفاد',
  'labib.cloud.creditLow.body': 'رصيد مزوّد الأجهزة السحابية المدفوع مسبقا سينفد قريبا. اشحنه لتبقى أجهزة العملاء تعمل.',
  'labib.signIn.thisAgent': 'وكيله',
  'labib.billing.portalNote': 'تفتح هذه الأزرار صفحة الفوترة الآمنة في لبيب داخل متصفحك.',
  'labib.pair.cloud.description': 'اقرن هاتفك بهذا الكمبيوتر السحابي.',
  'labib.pair.cloud.steps': 'افتح لبيب على هاتفك، واضغط اقتران، ثم امسح هذا الرمز.',
  'labib.pair.cloud.reach': 'يصل هاتفك إلى هذا الكمبيوتر السحابي من أي مكان، بتشفير من طرف إلى طرف.',
  'labib.pair.cloud.once': 'يعمل الرمز مرة واحدة وتنتهي صلاحيته بعد دقائق. كل من يمسحه يصل إلى هذا الكمبيوتر السحابي، فلا تشاركه.',
  'labib.pair.cloud.copy': 'انسخ رابط الاقتران',
  'labib.pair.cloud.copied': 'نُسخ الرابط',
  'labib.pair.cloud.copyHint': 'لا توجد كاميرا؟ أرسل الرابط إلى هاتفك وافتحه هناك.',
  'labib.pair.cloud.devices': 'الهواتف والكمبيوترات المقترنة بهذا الكمبيوتر السحابي.',
  'labib.pair.cloud.none': 'اقرن هاتفك بهذا الكمبيوتر السحابي لتتحدث مع وكلائك وتوافق على الإجراءات وتتابع العمل مباشرة من أي مكان.',
  'labib.learn.line': 'تعلّمتُ: {lesson}',
  'labib.learn.skillLine': 'تعلّمتُ مهارة: {lesson}',
  'labib.learn.undo': 'تراجع',
  'labib.learn.undone': 'أُلغي',
  'labib.learn.suggested': 'درس مقترح',
  'labib.learn.suggestedSkill': 'مهارة مقترحة',
  'labib.learn.suggestedChange': 'تعديل مقترح على مهارة',
  'labib.learn.quote': 'من كلامك: «{quote}»',
  'labib.learn.keep': 'احفظ',
  'labib.learn.edit': 'عدّل',
  'labib.learn.discard': 'تجاهل',
  'labib.learn.discarded': 'لم يُحفظ',
  'labib.learn.editLabel': 'ما الذي يُحفظ',
  'labib.learn.skillNow': 'الآن',
  'labib.learn.skillAfter': 'بعد التعديل',
  'labib.learn.waitingTitle': 'بانتظار قرارك',
  'labib.learn.corrected': 'التصحيحات في آخر 7 أيام: {now} من كل 100 طلب. وفي الأسابيع الأربعة قبلها: {before}.',
  'labib.learn.correctedFew': 'التصحيحات في آخر خمسة أسابيع: {corrected}، والطلبات: {requests}. العدد قليل للمقارنة بين الأسابيع حتى الآن.',
  'labib.learn.correctedHint': 'محسوبة من محادثاته: طلبات قيل إن جوابها خطأ، أو أُعيد طلبها، أو نالت 👎.',
  'labib.learn.botSwitch': 'التعلّم من المحادثات',
  'labib.learn.botHint': 'ما تقوله عن طريقتك المفضّلة يحفظه {name} في ذاكرته، مع زر للتراجع في المحادثة. وما يستنتجه من تصحيحك ينتظر موافقتك. كل مرة طلب قصير واحد إلى محرّكه.',
  'labib.learn.offEverywhere': 'متوقف لكل الوكلاء (الإعدادات › التعليمات).',
  'labib.learn.listTitle': 'ما تعلّمه بنفسه',
  'labib.learn.skillItem': 'مهارة: {lesson}',
  'labib.learn.remove': 'أزل',
  'labib.learn.removeItem': 'أزل «{lesson}»',
  'labib.learn.globalSwitch': 'يتعلّم الوكلاء من المحادثات',
  'labib.learn.globalHint': 'حين تهدأ محادثة بعد أن تصحّح وكيلا أو تقول كيف تحب أن تُنجز الأمور، يحفظ ما قلته في ذاكرته مع زر للتراجع في المحادثة، ويسألك قبل أن يحفظ درسا استنتجه بنفسه. والمهارات الجديدة تنتظر موافقتك أيضا. لا يحفظ أبدا كلمات المرور أو الرموز أو أرقام البطاقات. عند الإيقاف: لا يحفظ الوكلاء إلا ما يختارون تذكّره.',
  'labib.inspector.group': 'للمطوّرين',
  'labib.inspector.setting': 'المفتش',
  'labib.inspector.settingHint': 'يعرض مباشرة حركة المحرّك الخام لكل وكيل ونداءات أدواته وبوابته وجلسته، لتتبّع الأخطاء. الأسرار مخفية. افتحه بـ {keys}.',
  'labib.inspector.open': 'افتح',
  'labib.inspector.title': 'المفتش',
  'labib.inspector.thisChat': 'هذه المحادثة',
  'labib.inspector.allChats': 'كل المحادثات',
  'labib.inspector.pause': 'إيقاف مؤقت',
  'labib.inspector.resume': 'استئناف',
  'labib.inspector.paused': 'متوقف مؤقتا',
  'labib.inspector.clear': 'مسح',
  'labib.inspector.export': 'تصدير',
  'labib.inspector.close': 'إغلاق',
  'labib.inspector.search': 'ابحث في الأحداث',
  'labib.inspector.all': 'الكل',
  'labib.inspector.copy': 'انسخ JSON',
  'labib.inspector.copied': 'نُسخ',
  'labib.inspector.resize': 'غيّر عرض المفتش',
  'labib.inspector.empty': 'لا شيء بعد. أرسل رسالة إلى هذا الوكيل وسيظهر هنا ما يمر.',
  'labib.inspector.noChat': 'افتح محادثة لترى حركة وكيلها، أو اعرض كل المحادثات.',
  'labib.inspector.off': 'المفتش متوقف. شغّله ليسجّل ما يفعله الوكلاء.',
  'labib.inspector.turnOn': 'شغّل',
  'labib.inspector.remote': 'يعرض المفتش وكلاء هذا الكمبيوتر، والكمبيوتر المعروض كمبيوتر آخر.',
  'labib.inspector.error': 'تعذّرت قراءة المفتش: {error}',
  'labib.inspector.events_zero': 'لا أحداث',
  'labib.inspector.events_one': 'حدث واحد',
  'labib.inspector.events_two': 'حدثان',
  'labib.inspector.events_few': '{count} أحداث',
  'labib.inspector.events_many': '{count} حدثا',
  'labib.inspector.events_other': '{count} حدث',
  'labib.inspector.toAgent': 'إلى الوكيل',
  'labib.inspector.fromAgent': 'من الوكيل',
  'labib.inspector.botCalls': 'الوكيل ينادي لبيب',
  'labib.inspector.gatewayAnswers': 'لبيب يجيب الوكيل',
  'labib.inspector.kind.prompt': 'الطلبات',
  'labib.inspector.kind.message': 'الرسائل',
  'labib.inspector.kind.thought': 'الأفكار',
  'labib.inspector.kind.tool': 'الأدوات',
  'labib.inspector.kind.plan': 'الخطط',
  'labib.inspector.kind.update': 'التحديثات',
  'labib.inspector.kind.permission': 'الأذونات',
  'labib.inspector.kind.result': 'التوقفات',
  'labib.inspector.kind.error': 'الأخطاء',
  'labib.inspector.kind.rpc': 'نداءات ACP',
  'labib.inspector.kind.gateway': 'البوابة',
  'labib.inspector.kind.life': 'الجلسة',
  'labib.mcpApps.label': 'تطبيق {name}',
  'labib.mcpApps.loading': 'يُفتح تطبيق {name}…',
  'labib.mcpApps.ask': 'يريد تطبيق {name} أن يتصرّف عنك في هذه المحادثة: أن يستخدم أدوات {name} ويكتب هنا باسمك.',
  'labib.mcpApps.allow': 'اسمح في هذه المحادثة',
  'labib.mcpApps.deny': 'لا تسمح',
  'labib.mcpApps.unavailable': 'لا يمكن عرض هذا التطبيق هنا.',
  'labib.mcpApps.left': 'حاول التطبيق مغادرة صفحته، فأُوقف.',
};

let installed = false;
let arabicMerged = false;

async function mergeArabic(): Promise<void> {
  if (arabicMerged) return;
  const { TRANSLATIONS } = await import('@appubot/chat-core/translations');
  const ar = TRANSLATIONS.ar;
  if (!ar) return;
  Object.assign(ar, AR);
  arabicMerged = true;
  // the table is the same object `t` reads; this only tells the components to draw again
  addTranslations({ ar: ar as Messages });
}

/** Give `t()` Labib's strings (once). */
export function installTranslations(): void {
  if (installed) return;
  installed = true;
  Object.assign(en as Table, EN);
  const check = (): void => { if (getLocale() === 'ar' && hasTranslations('ar') && !arabicMerged) void mergeArabic(); };
  onLocaleChange(check);
  check();
}
