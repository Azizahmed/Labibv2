/**
 * The chat's English that an Arabic window still showed after a3af6a0 (release check 2026-12-04, Found B and the
 * leftovers list): a form card's words and the core's on it (the goal card, "Allowed: up to 3 turns"), the date
 * between messages, ⌘K's ages, the suggestion pills, the call bar's voices, the core's goal note and a question's
 * notification. English stays exactly as the core says it; the screens' sources are read so a literal that comes back
 * fails.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { STOPPED_MESSAGE, TRANSLATIONS, addTranslations, goalCardFields, setLocale, threadTitle, timeAgo } from '@appubot/chat-core';
import type { FormChange, QuestionForm } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import {
  ageWords, answerLineWords, appCardWords, coreWords, cronWords, declineWords, eyebrowWords, fieldWords, firstBotJob, formTitleWords,
  goalNoteWords, rowWords, scheduleTextWords, separatorWords, submitWords, suggestionWords, telegramStepsWords, writtenInArabic, voiceNameWords,
} from '../src/chatWords';
import { goalWhyWords, noticeWords, questionTitle, setWindowLanguage, windowLanguage } from '../src/chatWords/core';

beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });
afterEach(() => { setLocale('ar'); });

const RENDERER = join(__dirname, '../../../../apps/desktop/src/renderer/src');
const read = (f: string): string => readFileSync(join(RENDERER, f), 'utf8');
const plain = (s: string) => s.replace(/[⁨⁩]/g, '');
const ARABIC = /[؀-ۿ]/;

const goal: QuestionForm = { kind: 'goal', fields: goalCardFields('Tidy the inbox', 3), goal: { objective: 'Tidy the inbox', maxTurns: 3 } } as QuestionForm;

describe('the goal card in Arabic (Found B: Goals)', () => {
  it('says who proposes it, its question, its fields and its buttons', () => {
    expect(plain(eyebrowWords(goal, 'Labib', false))).toBe('يقترح Labib هدفا يعمل عليه وحده');
    expect(formTitleWords('Work on this until it’s done?', goal)).toBe('هل يعمل على هذا حتى يُنجزه؟');
    expect(plain(formTitleWords('Let Team A work on this until it’s done?', goal))).toBe('هل تعمل Team A على هذا حتى تُنجزه؟');
    expect(goal.fields.map((f) => fieldWords(f).label)).toEqual(['الهدف', 'أقصى عدد للدورات']);
    expect(fieldWords(goalCardFields('x', 9, 'messages')[1]!).label).toBe('أقصى عدد للرسائل بين الوكلاء');
    expect(declineWords(goal)).toBe('عدم السماح');
    // as the core's English says it: a goal card's button is "Send", a routine's "Allow"
    expect(submitWords({ kind: 'goal' })).toBe('إرسال');
    expect(submitWords({ kind: 'routine' })).toBe('السماح');
  });

  it('reads the core’s answer back: "Allowed: up to 3 turns", with Arabic plurals', () => {
    expect(answerLineWords('Allowed: up to 3 turns')).toBe('سُمح: حتى 3 دورات');
    expect(answerLineWords('Allowed: up to 1 turn')).toBe('سُمح: حتى دورة واحدة');
    expect(answerLineWords('Allowed: up to 2 turns')).toBe('سُمح: حتى دورتين');
    expect(answerLineWords('Allowed: up to 20 messages')).toBe('سُمح: حتى 20 رسالة');
    expect(answerLineWords('Allowed')).toBe('سُمح');
  });

  it('says the core’s "Stopped by you" on a paused goal', () => {
    expect(goalNoteWords('Stopped by you')).toBe('أوقفته أنت');
    expect(goalNoteWords('Waiting for the login')).toBe('Waiting for the login');
  });

  it('stays as the core says it in English', () => {
    setLocale('en');
    expect(eyebrowWords(goal, 'Labib', false)).toBe('Labib proposes a goal to work on by itself');
    expect(formTitleWords('Work on this until it’s done?', goal)).toBe('Work on this until it’s done?');
    expect(fieldWords(goal.fields[1]!).label).toBe('Turns at most');
    expect(answerLineWords('Allowed: up to 3 turns')).toBe('Allowed: up to 3 turns');
    expect(declineWords(goal)).toBe('Don’t allow');
    expect(submitWords({ kind: 'routine' })).toBe('Allow');
    expect(goalNoteWords('Stopped by you')).toBe('Stopped by you');
  });
});

describe('the other cards’ core words in Arabic', () => {
  it('says each card’s eyebrow, a name kept whole', () => {
    expect(plain(eyebrowWords({ kind: 'vault', vault: { kind: 'apiKey', saved: [] } } as never, 'Ada', false))).toBe('يحتاج Ada إلى مفتاح API');
    expect(plain(eyebrowWords({ kind: 'app', app: { name: 'Gmail' } } as never, 'Ada', true))).toBe('طلب Ada Gmail');
    expect(plain(eyebrowWords({ kind: 'routine', routine: { action: 'update', forBot: 'Bo' } } as never, 'Ada', false))).toBe('يقترح Ada تعديل روتين لـ Bo');
    expect(plain(eyebrowWords({ kind: 'bot', bot: { action: 'update', name: 'Bo', self: true } } as never, 'Ada', false))).toBe('يريد Ada تعديل نفسه');
    expect(plain(eyebrowWords({ kind: 'form' } as never, 'Ada', true))).toBe('سأل Ada');
  });

  it('says the Vault’s and routine’s fields, its choices and a bot’s rows', () => {
    expect(coreWords('Name in the Vault')).toBe('الاسم في الخزنة');
    expect(coreWords('Every day')).toBe('كل يوم');
    expect(coreWords('Mon')).toBe('الاثنين');
    expect(fieldWords({ label: 'On', hint: 'For “Certain days”.' })).toEqual({ label: 'الأيام', hint: 'لـ«أيام محددة».' });
    const row: FormChange = { label: 'Computer use', value: 'On: this Mac’s apps, mouse and keyboard', was: 'Off', grants: true };
    expect(rowWords(row)).toEqual({ label: 'استخدام الكمبيوتر', value: 'مفعّل: تطبيقات هذا الكمبيوتر والماوس ولوحة المفاتيح', was: 'متوقف', grants: true });
    expect(coreWords('Enter all 6 characters')).toBe('أدخل الخانات الـ6 كلها');
    // a bot's own label stays as it wrote it
    expect(coreWords('Your favourite colour')).toBe('Your favourite colour');
  });

  it('says an app card and a Telegram card', () => {
    expect(plain(appCardWords('turn-on', 'Gmail', 'Ada').button)).toBe('تفعيل لـ Ada');
    expect(plain(appCardWords('connect', 'Gmail', 'Ada').line)).toBe('يُفتح تسجيل الدخول إلى Gmail في المتصفح، ثم يستخدمه Ada في حدود ما تسمح به.');
    expect(telegramStepsWords().map(plain)).toEqual(['افتح Telegram وراسل @BotFather.', 'أرسل /newbot، ثم اختر اسما ومعرّفا يبدأ بـ @.', 'الصق هنا الرمز الذي يعطيك إياه.']);
  });

  it('reads the core’s other answer lines back, names kept whole', () => {
    expect(plain(answerLineWords('Saved “GitHub” to the Vault'))).toBe('حُفظ «GitHub» في الخزنة');
    expect(plain(answerLineWords('Connected Gmail'))).toBe('رُبط Gmail');
    expect(plain(answerLineWords('Allowed: Weekly digest, Weekdays at 9:00 AM'))).toBe('سُمح: Weekly digest، من الاثنين إلى الجمعة الساعة 9:00 AM');
    expect(answerLineWords('Something the bot said')).toBe('Something the bot said');
  });
});

describe('a schedule in Arabic (chat-core cronToHuman)', () => {
  it('says each shape the core writes', () => {
    expect(plain(scheduleTextWords('Sunday to Thursday at 9:00 AM'))).toBe('من الأحد إلى الخميس الساعة 9:00 AM');
    expect(plain(scheduleTextWords('Monday to Friday at 9:00 AM'))).toBe('من الاثنين إلى الجمعة الساعة 9:00 AM');
    expect(plain(answerLineWords('Allowed: Weekly digest, Sunday to Thursday at 9:00 AM'))).toBe('سُمح: Weekly digest، من الأحد إلى الخميس الساعة 9:00 AM');
    // as an older computer said it
    expect(plain(scheduleTextWords('Weekdays at 9:00 AM'))).toBe('من الاثنين إلى الجمعة الساعة 9:00 AM');
    expect(plain(scheduleTextWords('Every Thursday at 17:00'))).toBe('كل يوم الخميس الساعة 17:00');
    expect(plain(scheduleTextWords('Mon, Wed and Fri at 9:00'))).toBe('الاثنين، الأربعاء والجمعة الساعة 9:00');
    expect(scheduleTextWords('Every 2 hours')).toBe('كل ساعتين');
    expect(scheduleTextWords('Every 15 minutes')).toBe('كل 15 دقيقة');
    expect(plain(scheduleTextWords('Monthly on day 3 at 8:00'))).toBe('شهريا في اليوم 3 الساعة 8:00');
    expect(scheduleTextWords('*/7 3 * * 2-4')).toBe('*/7 3 * * 2-4');
    expect(cronWords('0 * * * *')).toBe('كل ساعة');
  });
});

describe('the date between messages and ⌘K’s ages', () => {
  const now = new Date(2026, 11, 4, 21, 0).getTime();
  it('say «اليوم» and the weekday and month in Arabic, the Gregorian calendar and Latin digits', () => {
    const today = separatorWords(new Date(2026, 11, 4, 20, 52).getTime(), null, now)!;
    expect(today.startsWith('اليوم ')).toBe(true);
    expect(today).not.toMatch(/Today|[٠-٩]/);
    const earlier = separatorWords(new Date(2026, 7, 16, 13, 54).getTime(), null, now)!;
    expect(earlier).toMatch(/^الأحد، 16 أغسطس /);
    expect(separatorWords(new Date(2025, 0, 2, 9, 0).getTime(), null, now)).toMatch(/2025/);
    // the same sitting gets none
    expect(separatorWords(now - 60_000, now - 120_000, now)).toBeNull();
  });

  it('say ⌘K’s ages with Arabic units', () => {
    expect(ageWords(now - 10_000, now)).toBe('الآن');
    expect(ageWords(now - 4 * 60_000, now)).toBe('4 د');
    expect(ageWords(now - 5 * 3_600_000, now)).toBe('5 س');
    expect(ageWords(now - 2 * 86_400_000, now)).toBe('2 ي');
    expect(ageWords(now - 30 * 86_400_000, now)).not.toMatch(/[A-Za-z]/);
  });

  it('stay as they were in English', () => {
    setLocale('en');
    expect(separatorWords(new Date(2026, 11, 4, 20, 52).getTime(), null, now)).toMatch(/^Today /);
    expect(ageWords(now - 4 * 60_000, now)).toBe(timeAgo(now - 4 * 60_000, now));
  });
});

describe('the suggestion pills', () => {
  it('have Arabic for every one, an ask without isolates (it is sent as the message)', () => {
    const ids = ['morning', 'inbox-bot', 'remember', 'what-can-you-do', 'plan-week', 'inbox', 'calendar', 'slack', 'github', 'notion', 'downloads', 'find-file', 'team-ask'] as const;
    for (const id of ids) {
      const said = suggestionWords(id, 'Labib')!;
      expect(said, id).toMatch(ARABIC);
      expect(said, id).not.toMatch(/[⁨⁩]/);
    }
    expect(suggestionWords('what-can-you-do', 'Labib')).toBe('ماذا يمكنك أن تفعل لي؟');
    expect(plain(suggestionWords('telegram', 'Labib')!)).toBe('تحدّث مع Labib على Telegram');
  });

  it('say agents and a team in English, and are Arabic in an English window when the chat is held in Arabic', () => {
    setLocale('en');
    expect(suggestionWords('team-ask', 'Labib')).toBe('Put my agents in a team');
    expect(suggestionWords('group', 'Labib')).toBe('Make a team of agents');
    for (const id of ['team-ask', 'group', 'import', 'cloud', 'morning', 'inbox-bot'] as const) expect(suggestionWords(id, 'Labib'), id).not.toMatch(/\bbots?\b|\bgroup\b/i);
    expect(suggestionWords('team-ask', 'Labib', 'en', true)).toBe('اجمع وكلائي في فريق');
    expect(suggestionWords('group', 'Labib', 'en', true)).toBe('إنشاء فريق وكلاء');
    expect(plain(suggestionWords('telegram', 'Labib', 'en', true)!)).toBe('تحدّث مع Labib على Telegram');
    expect(writtenInArabic('اعرض لي نتيجة المباراة')).toBe(true);
    expect(writtenInArabic('show me the score')).toBe(false);
    expect(writtenInArabic(undefined)).toBe(false);
  });
});

describe('small things', () => {
  it('say a voice’s numbered name and the first bot’s job', () => {
    expect(voiceNameWords('Female 1')).toBe('صوت نسائي 1');
    expect(voiceNameWords('Male 5')).toBe('صوت رجالي 5');
    expect(voiceNameWords('Heart')).toBe('Heart');
    expect(firstBotJob('General assistant on this Mac')).toBe('مساعد عام على هذا الجهاز');
    expect(firstBotJob('Reads my invoices')).toBeUndefined();
    setLocale('en');
    expect(firstBotJob('General assistant on this computer')).toBeUndefined();
  });
});

describe('a chat without a title of its own (chat-core threadTitle, ⌘K and the threads list)', () => {
  it('is «محادثة جديدة»-style Arabic, and exactly "New thread" in English', () => {
    expect(threadTitle(undefined)).toMatch(/[؀-ۿ]/);
    expect(threadTitle({ title: '' })).toBe(threadTitle(undefined));
    expect(threadTitle({ title: 'Invoices' })).toBe('Invoices');
    setLocale('en');
    expect(threadTitle(undefined)).toBe('New thread');
  });
});

describe('a question’s system notification (main, agentBridge `open`)', () => {
  it('says its title in the window’s language, English until the window says Arabic', () => {
    expect(windowLanguage()).toBe('en');
    expect(questionTitle('Ada', undefined)).toBe('Ada has a question');
    expect(questionTitle('Ada', { kind: 'app', app: { name: 'Gmail' } } as never)).toBe('Ada needs Gmail');
    expect(questionTitle('Ada', { kind: 'goal' } as never)).toBe('Ada needs a few details');
    expect(setWindowLanguage('ar')).toBe(true);
    expect(plain(questionTitle('Ada', undefined))).toBe('لدى Ada سؤال');
    expect(plain(questionTitle('Ada', { kind: 'routine', routine: { action: 'update' } } as never))).toBe('يقترح Ada تعديل روتين');
    expect(plain(questionTitle('Ada', { kind: 'vault' } as never))).toBe('يحتاج Ada إلى شيء من خزنتك');
    expect(setWindowLanguage('fr')).toBe(true);
    expect(windowLanguage()).toBe('en');
  });

  it('is what agentBridge sends, not its own English', () => {
    const src = readFileSync(join(__dirname, '../../../../apps/desktop/src/main/core/services/agentBridge.ts'), 'utf8');
    expect(src).toMatch(/title: questionTitle\(bot\.name, q\.form\)/);
    expect(src).not.toMatch(/'has a question'/);
  });
});

describe('the core’s other notices (NotificationsService.notify), in the window’s language', () => {
  const ar = (title: string, body?: string) => { const n = noticeWords({ title, body }, 'ar'); return { title: plain(n.title), body: plain(n.body) }; };

  it('says each notice the core writes, names kept whole', () => {
    expect(ar('Ada reached its goal', 'File the GST return')).toEqual({ title: 'حقّق Ada هدفه', body: 'File the GST return' });
    expect(ar('Team A needs you for its goal').title).toBe('يحتاجك Team A لإكمال هدفه');
    expect(ar('Ada paused its goal', 'It used its 8 turns. Resume it to keep going.')).toEqual({ title: 'أوقف Ada هدفه مؤقتا', body: 'استنفد دوراته الـ8. استأنفه للمتابعة.' });
    expect(ar('Team A paused its goal', 'It out of time. Resume it to keep going.').body).toBe('نفد وقته. استأنفه للمتابعة.');
    expect(ar('Approval needed: Run npm test', 'Ada')).toEqual({ title: 'مطلوب إذنك: Run npm test', body: 'Ada' });
    expect(ar('Ada sent a file', 'report.pdf - the numbers')).toEqual({ title: 'أرسل Ada ملفا', body: 'report.pdf - the numbers' });
    expect(ar('Labib 2026.1204.1 is ready', 'Labib restarts by itself to install it once your bots are idle, and they carry on where they left off.').title).toBe('لبيب 2026.1204.1 جاهز');
    expect(ar('Updating Labib to 2026.1204.1', 'Back in a moment.')).toEqual({ title: 'يجري تحديث لبيب إلى 2026.1204.1', body: 'يعود بعد لحظة.' });
    expect(ar('Gmail connected', 'Your bots can use it now.')).toEqual({ title: 'رُبط Gmail', body: 'يمكن لوكلائك استخدامه الآن.' });
    expect(ar('Gmail wasn\'t connected', 'The sign-in page was left unfinished. Add it again to try once more.').title).toBe('لم يُربط Gmail');
    expect(ar('Gmail isn\'t connected', 'The sign-in did not finish: timeout').body).toBe('لم يكتمل تسجيل الدخول: timeout');
    expect(ar('Another Gmail account connected').title).toBe('رُبط حساب آخر في Gmail');
    expect(ar('Notion needs connecting again', 'Its sign-in ended. Connect it again in Apps.').body).toBe('انتهت جلسة الدخول. أعد الربط من صفحة التطبيقات.');
    expect(ar('Telegram paired', 'Sara can now message Ada (@ada_bot).')).toEqual({ title: 'رُبط Telegram', body: 'يمكن لـSara الآن مراسلة Ada (@ada_bot).' });
    expect(ar('WhatsApp paired', 'Someone can now message your bot.').body).toBe('يمكن لـشخص ما الآن مراسلة وكيلك.');
    expect(ar('Device paired', 'iPhone can now control Labib.')).toEqual({ title: 'رُبط جهاز', body: 'يمكن لـiPhone الآن التحكم في لبيب.' });
    expect(ar('Ada', 'Done').body).toBe('انتهى');
    expect(ar('Ada', 'Error: the agent crashed').body).toBe('خطأ: the agent crashed');
    expect(ar('Your cloud computer ran out of memory and restarted', 'What was running there was cut off. The files are still there.')).toEqual({ title: 'نفدت ذاكرة كمبيوترك السحابي فأُعيد تشغيله', body: 'توقف ما كان يعمل عليه. الملفات باقية كما هي.' });
    expect(ar('Acme Cloud Computer ran out of memory and restarted', '').title).toBe('نفدت ذاكرة كمبيوتر Acme السحابي فأُعيد تشغيله');
    expect(ar('Ada finished · Acme Cloud Computer', 'On Acme Cloud Computer')).toEqual({ title: 'أنهى Ada عمله · كمبيوتر Acme السحابي', body: 'على كمبيوتر Acme السحابي' });
    expect(ar('Ada needs you').title).toBe('يحتاجك Ada');
    expect(ar('Ada couldn’t finish · My Cloud Computer').title).toBe('لم يستطع Ada الإنهاء · كمبيوتري السحابي');
    expect(ar('Ada · Bo’s chat').title).toBe('Ada · محادثة Bo');
    expect(ar('Labib is still running', 'Labib keeps running in the system tray. To quit, use its icon there or press Ctrl+Q in its window.').body).toBe('يبقى لبيب يعمل في علبة النظام. لإنهائه استخدم أيقونته هناك أو اضغط Ctrl+Q في نافذته.');
    expect(ar('Labib', 'Notifications are working.').body).toBe('الإشعارات تعمل.');
    // a stopped version with no message of the policy's own: chat-core STOPPED_MESSAGE
    expect(ar('Labib needs an update', STOPPED_MESSAGE)).toEqual({ title: 'يحتاج لبيب إلى تحديث', body: 'لم يعد هذا الإصدار من لبيب مدعوما. حدّثه للمتابعة.' });
  });

  it('says the skipped routines with Arabic plurals', () => {
    const one = 'A routine didn’t run while your Labib computer was paused: “Digest”. It runs again on schedule from now.';
    const many = '8 routines didn’t run while your Labib computer was paused: “A”, “B”, “C”, “D”, “E”, “F” and 2 more. They run again on schedule from now.';
    expect(ar('Routines paused while Labib Cloud was paused', one)).toEqual({ title: 'توقفت الروتينات أثناء إيقاف لبيب السحابي مؤقتا', body: 'لم يعمل روتين أثناء إيقاف كمبيوتر لبيب مؤقتا: «Digest». يعود للعمل في موعده من الآن.' });
    expect(ar('x', many).body).toBe('لم تعمل 8 روتينات أثناء إيقاف كمبيوتر لبيب مؤقتا: «A»، «B»، «C»، «D»، «E»، «F» و2 غيرها. تعود للعمل في مواعيدها من الآن.');
  });

  it('keeps a bot’s own words, and English as the core wrote it', () => {
    expect(ar('Ada', 'On it! I’ll book the hotel.')).toEqual({ title: 'Ada', body: 'On it! I’ll book the hotel.' });
    expect(noticeWords({ title: 'Ada reached its goal', body: 'Done' }, 'en')).toEqual({ title: 'Ada reached its goal', body: 'Done' });
    expect(goalWhyWords('used its 1 turn', 'ar')).toBe('استنفد دورته الوحيدة');
    expect(goalWhyWords('used its 20 messages', 'en')).toBe('used its 20 messages');
  });

  it('is what every notice passes through, and the still-running notice too', () => {
    const main = join(__dirname, '../../../../apps/desktop/src/main');
    const svc = readFileSync(join(main, 'core/services/notifications.ts'), 'utf8');
    expect(svc).toMatch(/const said = noticeWords\(o\);[^\n]*\n\s*const payload = \{ id: newId\('ntf'\), title: said\.title, body: said\.body/);
    expect(readFileSync(join(main, 'electron/quit.ts'), 'utf8')).toMatch(/new Notification\(noticeWords\(\{ title: 'Labib is still running'/);
  });

  it('a goal bar’s pause note in Arabic (GoalBar goalNoteWords)', () => {
    expect(goalNoteWords('used its 8 turns')).toBe('استنفد دوراته الـ8');
    expect(goalNoteWords('It hit an error: 503')).toBe('واجه خطأ: 503');
  });
});

/** Literals that were on the screens in English (the leftovers list) and must not come back. */
const NO_LITERAL: [string, RegExp[]][] = [
  ['features/chat/FormCard.tsx', [/'Change'/, /'Choose a file…'/, /aria-label="Remove file"/, /aria-label="Grants more"/, />Decline</, /Connected<\//, /'Open the page again'/, /This ended without an answer\./, /Proposed: \{/, /It will send \{botName\}/, /'Add a new one'/, /Adjust the schedule…</, /never sees it\./, /'Use this one'/, /formEyebrow\(/, /formSubmitLabel\(/]],
  ['features/chat/Markdown.tsx', [/'Copied'/, /'Show diagram'/, /'Enable soft wrap'/, /Couldn’t draw this diagram</, /\{alert\.label\}/]],
  ['features/chat/Suggestions.tsx', [/"Hide suggestions"/, /`Not now: \$\{label\}`/, /-right-1\.5/, /pr-3\.5 pl-3/]],
  ['features/chat/ThreadView.tsx', [/"Make your first bot"/, /"Turn on notifications"/, /`Let \$\{botName\}/, />New bot</]],
  ['features/chat/Transcript.tsx', [/conversationSeparators\(/]],
  ['features/chat/MentionMenu.tsx', [/"Mention a bot"/, />Ask \{/]],
  ['features/chat/MentionChip.tsx', [/>everyone</]],
  ['features/chat/SlashMenu.tsx', [/"Commands"/, /text-left/, /text-right/]],
  ['features/chat/Notices.tsx', [/Plan · \{done\}/]],
  ['features/chat/PagePart.tsx', [/>This page can’t be shown here\.</]],
  ['features/voice/bar/CallBar.tsx', [/label="Voice"/, /"Reasoning effort"/, /'Nothing said yet\.'|>Nothing said yet\.</, /aria-label="Transcript"/, />End</, /'Connecting…'/, /ml-auto/]],
  ['features/voice/Dictation.tsx', [/"Throw it away"/, /'Send'/, /'Couldn’t open the microphone'/]],
  ['features/voice/VoiceNote.tsx', [/'Voice reply'/, /'This recording can’t be played'/]],
  ['features/voice/DownloadNotice.tsx', [/>Cancel</, /`Downloading the speech models/]],
  ['components/rare/VoiceNote.tsx', [/"Pause voice message"/, /`Playback speed/]],
  ['components/rare/DeleteButton.tsx', [/'Deleted'/, /label="Cancel"/, /`\$\{label\}: yes`/]],
  ['components/rare/PasswordInput.tsx', [/>Password strength</, /'Hide' : 'Show'/, /label: 'Weak'/]],
  ['components/rare/EmojiReaction.tsx', [/"Pick a reaction"/, /`React \$\{emoji\}`/]],
  ['components/layout/Sidebar.tsx', [/aria-label="Unread"/]],
  ['lib/events.ts', [/title: 'Approval needed'/, /title: 'A run failed'/, /title: 'Skill saved'/, /title: 'Teaching failed'/]],
  ['components/ui/TimeDate.tsx', [/label: 'Hr\.'/, /label: 'Yr\.'/, /\['AM', 'PM'\]/, /editLabel="Change the date"/]],
  ['components/layout/QuickSwitcher.tsx', [/\{timeAgo\(r\.time\)\}/]],
  ['features/update/UpdateRow.tsx', [/>Labib \{version\}</, /title="Downloading update"/, /title="Update ready"/, />Restart</]],
];

describe('the screens’ sources', () => {
  for (const [file, literals] of NO_LITERAL) {
    it(`${file} has none of its English literals left`, () => {
      const src = read(file);
      for (const re of literals) expect(src, `${file} ${re}`).not.toMatch(re);
    });
  }
});
