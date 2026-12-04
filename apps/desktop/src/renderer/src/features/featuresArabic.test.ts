// LABIB: the rest of the app in Arabic (ar-features, after the leftovers list of 2026-12-04): routines and their
// schedules, memory's count, files' kinds and progress, the launch gift, the cloud's devices dialog, its screen and
// Watching / Take control, and its chat notices. In Arabic these say no English but names and products; English stays
// word for word as AppuBot had it. The screens themselves keep no English literal where a person reads it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, controlPill, cronToHuman, setLocale, tn } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';
import { cronWords as chatCronWords } from '@labib/ui/chatWords';
import { cronWords, routineLineWords } from './routines/routineWords';
import { fileKindWords, progressWords } from './files/fileWords';
import { LAUNCH_GIFT, giftEndsWords } from './promo/giftWords';
import { deviceRows, devicesFullLine, seenText } from './cloud/devicesFull';
import { controlNoteWords, controlPillWords, screenCardWords } from './cloud/screenWords';
import { agentSetupNoticeWords, creditNoticeWords } from './cloud/noticeWords';
import { screenCard } from './cloud/screenView';
import { connectorSummary } from './apps/connectorText';
import { loginViewWords } from './providers/loginWords';
import { groupNoteWords } from '@labib/ui/groupNotes';
import { providerLogin, STOPPED_MESSAGE } from '@appubot/chat-core';
import { BUILTIN_PROVIDERS } from '@appubot/agent-runtime';
import { FREE_MODELS_ACCOUNT, FREE_MODELS_NOTE } from '@appubot/protocol';
import { engineDescriptionWords } from '@labib/ui/appWords';
import { t } from '../lib/i18n';

beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });
afterAll(() => { setLocale('en'); });

const NOW = Date.UTC(2026, 11, 4, 12);
/** the Latin words left once the allowed names are taken out (isolates dropped) */
const english = (text: string, allowed: string[] = []) => allowed.reduce((s, a) => s.split(a).join(' '), text.replace(/[⁨⁩]/g, '')).match(/[A-Za-z]{2,}/g) ?? [];

describe('a routine', () => {
  it('says its schedule in Arabic, every shape the English has', () => {
    // one source with the chat's routine card (@labib/ui/chatWords `scheduleTextWords`)
    expect(cronWords('0 9 * * 1-5')).toBe('من الإثنين إلى الجمعة الساعة ⁨9:00 ص⁩');
    expect(cronWords('0 9 * * 1-5')).toBe(chatCronWords('0 9 * * 1-5'));
    expect(cronWords('*/15 * * * *')).toBe(chatCronWords('*/15 * * * *'));
    for (const c of ['* * * * *', '0 * * * *', '15 * * * *', '0 */2 * * *', '0 7 * * *', '0 10 * * 0,6', '0 9 * * 1', '30 8 * * 1,3,5']) expect(english(cronWords(c)), c).toEqual([]);
  });
  it('says its next and last run in Arabic', () => {
    const line = routineLineWords({ enabled: true, nextRunAt: NOW + 5 * 60_000, lastRunAt: NOW - 2 * 3_600_000, deliverTo: 'notify' }, NOW);
    expect(line).toBe('التشغيل التالي بعد 5 د · آخر تشغيل منذ 2 س · يُعلمك');
  });
  it('keeps English as chat-core says it', () => {
    for (const c of ['0 9 * * 1-5', '*/15 * * * *', '0 9 1 * *']) expect(cronWords(c, 'en')).toBe(cronToHuman(c));
  });
});

describe('memory, files and apps', () => {
  it('counts memory’s entries with Arabic plurals', () => {
    expect(tn('labib.ft.mem.entries', 1)).toBe('مدخل واحد');
    expect(tn('labib.ft.mem.entries', 2)).toBe('مدخلان');
    expect(tn('labib.ft.mem.entries', 5)).toBe('5 مدخلات');
    expect(tn('labib.ft.mem.entries', 11)).toBe('11 مدخلًا');
  });
  it('names a file’s kind and progress in Arabic, an extension kept whole', () => {
    expect(fileKindWords('Spreadsheet')).toBe('جدول بيانات');
    expect(fileKindWords('PDF')).toBe('⁨PDF⁩');
    expect(progressWords('Downloading 42%')).toBe('جارٍ التنزيل 42%');
    expect(fileKindWords('Spreadsheet', 'en')).toBe('Spreadsheet');
  });
  it('sums a connector up in Arabic', () => {
    const c = { id: 'c', name: 'X', transport: 'http', args: [], headers: [], env: [], bots: 'all', status: 'connected', tools: [{ name: 'a', on: true }, { name: 'b', on: false }], createdAt: 1 } as never;
    expect(english(connectorSummary(c, 3))).toEqual([]);
  });
});

describe('an agent’s login', () => {
  it('says its status in Arabic, the account set apart', () => {
    expect(loginViewWords(providerLogin({ installed: true, authStatus: 'needs_auth' } as never)).label).toBe('غير مسجّل الدخول');
    expect(loginViewWords(providerLogin({ installed: false } as never)).label).toBe('غير مثبّت');
    const v = loginViewWords(providerLogin({ installed: true, auth: { state: 'logged_in', account: 's***@example.com', plan: 'Max' } } as never));
    expect(v.label).toBe('مسجّل الدخول');
    expect(v.detail).toBe('⁨s***@example.com · Max⁩');
    expect(loginViewWords(providerLogin({ installed: true, authStatus: 'needs_auth' } as never), 'en').label).toBe('Not logged in');
  });
  // LABIB: the free agent's line, and the built-in agents' descriptions (Settings › Agents)
  it('says the free agent’s “Free models · No account needed” in Arabic, a name beside it kept whole', () => {
    const free = providerLogin({ installed: true, auth: { state: 'logged_in', account: FREE_MODELS_ACCOUNT, plan: FREE_MODELS_NOTE } } as never);
    expect(loginViewWords(free)).toMatchObject({ label: 'جاهز', detail: 'نماذج مجانية · لا يلزم حساب' });
    expect(loginViewWords(free, 'en')).toMatchObject({ label: 'Ready', detail: 'Free models · No account needed' });
    const key = loginViewWords(providerLogin({ installed: true, auth: { state: 'logged_in', account: 'Ollama', plan: 'API key' } } as never));
    expect(key.detail).toBe('⁨Ollama⁩ · مفتاح API');
  });
  it('says every built-in agent’s description in Arabic, and a custom one as it was written', () => {
    for (const p of BUILTIN_PROVIDERS) {
      const said = engineDescriptionWords(p.description ?? '');
      expect(said, p.id).not.toBe(p.description);
      expect(english(said, ['XAI_API_KEY', 'Anthropic', 'Claude', 'API', 'OpenAI', 'ChatGPT', 'Cursor', 'Grok Build', 'Grok', 'xAI', 'GitHub', 'Copilot']), p.id).toEqual([]);
      expect(engineDescriptionWords(p.description ?? '', 'en')).toBe(p.description);
    }
    expect(engineDescriptionWords('My own agent on port 9000')).toBe('My own agent on port 9000');
  });
});

describe('the microphone and a stopped version', () => {
  it('say their own lines in Arabic', () => {
    for (const k of ['deniedMac', 'denied', 'none', 'busy', 'failed']) expect(english(t(`labib.chat.mic.${k}`)), k).toEqual([]);
    expect(t('labib.chat.mic.busy')).toBe('الميكروفون مستخدم في تطبيق آخر.');
    expect(t('labib.ft.update.stopped')).toBe('توقفت هذه النسخة من لبيب عن العمل. حدّثها لتواصل استخدامه.');
    setLocale('en');
    expect(t('labib.ft.update.stopped')).toBe(STOPPED_MESSAGE);
    expect(t('labib.chat.mic.busy')).toBe('The microphone is in use by another app.');
    setLocale('ar');
  });
});

describe('a group room’s own notes', () => {
  it('reads in Arabic, a goal’s reason as the notification says it', () => {
    expect(groupNoteWords('Goal paused: it used its 20 messages. Resume it to carry on.', 'ar')).toBe('أُوقف الهدف مؤقتًا: استنفد رسائله الـ20. استأنفه للمتابعة.');
    expect(groupNoteWords('Paused: the bots have sent each other 8 messages since you last wrote. Send a message to carry on.', 'ar')).toBe('توقف مؤقتًا: تبادل الوكلاء 8 رسائل منذ آخر ما كتبت. أرسل رسالة للمتابعة.');
    expect(groupNoteWords('Goal on hold: the group needs you', 'ar')).toBe('الهدف معلّق: المجموعة تحتاج إليك');
    expect(groupNoteWords('Stopped.', 'ar')).toBe('أُوقف.');
    expect(groupNoteWords('Stopped.', 'en')).toBe('Stopped.');
  });
});

describe('the launch gift', () => {
  it('reads in Arabic, its countdown with Arabic plurals', () => {
    expect(english(LAUNCH_GIFT.launch.title, ['Product', 'Hunt'])).toEqual([]);
    expect(giftEndsWords(NOW + 21 * 3_600_000, NOW)).toBe('ينتهي بعد 21 ساعة');
    expect(giftEndsWords(NOW + 2 * 3_600_000, NOW)).toBe('ينتهي بعد ساعتين');
  });
});

describe('the cloud', () => {
  it('lists the devices to remove in Arabic', () => {
    expect(seenText(undefined, NOW)).toBe('لم يُستخدم قط');
    expect(seenText(NOW - 3 * 86_400_000, NOW)).toBe('آخر استخدام ⁨منذ 3 ي⁩');
    expect(deviceRows([{ id: 'x', name: '', platform: 'ios' } as never], NOW)[0]!.name).toBe('جهاز');
    expect(english(devicesFullLine(3, 3, 'كمبيوتر لبيب الخاص بك', 'هذا الجهاز'))).toEqual([]);
    // English as it was
    expect(seenText(undefined, NOW, 'en')).toBe('Never used');
    expect(devicesFullLine(2, 3, 'Your Labib computer', 'this Mac', 'en')).toBe('Your Labib computer keeps 3 devices at most, 2 of them paired. Remove one to connect this Mac; it can be paired again later.');
  });
  it('says its screen’s state and who has control in Arabic', () => {
    for (const o of [{ cloud: 'asleep', conn: 'connected', phase: 'idle' }, { cloud: 'running', conn: 'closed', phase: 'idle' }, { cloud: 'running', conn: 'connected', phase: 'paused' }, { cloud: 'waking', conn: 'connected', phase: 'idle' }]) {
      const card = screenCardWords(screenCard(o as never));
      expect(english(`${card.title} ${card.line ?? ''}`), JSON.stringify(o)).toEqual([]);
    }
    const watching = controlPill({ control: null, mine: false, canControl: true, now: NOW });
    expect(controlPillWords(watching, undefined)).toMatchObject({ label: 'تشاهد', action: { label: 'تولَّ التحكم' } });
    const other = controlPill({ control: { name: 'Sara', left: 100_000 } as never, mine: false, canControl: true, now: NOW });
    expect(controlPillWords(other, 'Sara').label).toBe('يتحكم ⁨Sara⁩ الآن');
    expect(controlNoteWords(other, 'Their bots wait until they give it back.')).toBe('ينتظر وكلاؤهم حتى يعيدوا التحكم.');
    expect(controlPillWords(watching, undefined, 'en')).toBe(watching);
  });
  it('says its chat notices in Arabic', () => {
    const credit = creditNoticeWords({ exhausted: true, resetsAt: NOW + 5 * 86_400_000 } as never, NOW);
    expect(english(`${credit.title} ${credit.detail}`)).toEqual([]);
    const setup = agentSetupNoticeWords({ providerId: 'claude-code', state: 'retrying', attempt: 1, retryAt: NOW + 30_000 }, 'claude-code', NOW);
    expect(english(`${setup!.title} ${setup!.detail}`, ['Claude'])).toEqual([]);
  });
});

describe('the screens keep no English where a person reads it', () => {
  // the code, its comments taken out (they quote the English they replaced)
  const src = (p: string) => readFileSync(join(__dirname, p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
  it.each([
    ['routines/RoutinesPanel.tsx', ['Notifies you', '>New routine<']],
    ['memory/MemoryPanel.tsx', ['} entr{']],
    ['cloud/CloudDevicesDialog.tsx', ['Remove a device to connect', 'Reading its devices…', '>Not now<']],
    ['cloud/CloudStateNotice.tsx', ['Payment on hold', 'Your plan has ended']],
    ['cloud/ComputerPanel.tsx', ['>Wake<', '>Keep watching<', '>Try again<']],
    ['cloud/DesktopView.tsx', ['aria-label="Watching or in control"', '> Reconnecting…']],
    ['cloud/ComputerPromo.tsx', ['CLOUD_PROMO.title', 'Your bots there have a screen of their own']],
    ['bots/BotHero.tsx', ['"Add what it does"', 'label="Name"']],
    ['groups/GroupView.tsx', ['conversationSeparators(', 'text-muted">{m.text}</span>']],
    ['whatsNew/WhatsNew.tsx', ["'All updates'", '>Close<']],
    // LABIB: a group's row menu, the microphone's errors, a built-in agent's description, a stopped version's line
    ['../components/layout/Sidebar.tsx', ["'Edit group'", "'Delete group'"]],
    ['voice/audio.ts', ['No microphone found', 'in use by another app', 'open the microphone', 'Allow the microphone', 'Allow Labib to use']],
    ['settings/sections/Providers.tsx', ['{p.description || command}']],
    ['../components/layout/UpdateRequired.tsx', ['>{update.required.message}<']],
  ])('%s', (file, gone) => {
    const text = src(file);
    for (const g of gone) expect(text.includes(g), `${file}: ${g}`).toBe(false);
  });
});
