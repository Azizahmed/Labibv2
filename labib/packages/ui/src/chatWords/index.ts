/**
 * What the core sends in English to the chat's screens, said in the window's language (the words in ./strings.ts): a
 * form card's eyebrow, fields, rows, buttons and answer line, a schedule, the date between messages, ⌘K's ages, the
 * suggestion pills and the call bar's voices. English is returned exactly as the core wrote it; in Arabic each known
 * thing is said by its key, and what Labib doesn't know (a bot's own field, a name) is kept as it came.
 */
import {
  SHORT_DAYS, clockTime, cronToHuman, formEyebrow, formSubmitLabel, getLocale, onLocaleChange, separatorLabel, t, timeAgo, tn,
  type SuggestionId,
} from '@appubot/chat-core';
import type { FormChange, FormField, QuestionForm } from '@appubot/protocol';
import { iso } from '../onboarding';
import { CHAT_WORDS_AR } from './strings'; // the pills of a chat held in Arabic in an English window
import { goalWhyWords } from './notices'; // the core's pause notes, said the same in the window and in a notification

type Lang = string;
const ar = (lang: Lang) => lang === 'ar';

/* ---------- the date between messages ---------- */

const AR_DATE = 'ar-SA-u-nu-latn-ca-gregory';

/**
 * The separator above a message (chat-core `separatorLabel`: "Today 8:52 PM", "Sun, Aug 16 1:54 PM") in the window's
 * language: in Arabic «اليوم 8:52 م», «الأحد، 16 أغسطس 1:54 م», the Gregorian calendar and Latin digits.
 */
export function separatorWords(createdAt: number, previousCreatedAt: number | null, now = Date.now(), lang: Lang = getLocale()): string | null {
  const en = separatorLabel(createdAt, previousCreatedAt, now);
  if (!en || !ar(lang)) return en;
  const d = new Date(createdAt);
  const today = new Date(now);
  const time = clockTime(createdAt);
  if (d.toDateString() === today.toDateString()) return t('labib.chat.today', { time });
  const date = d.toLocaleDateString(AR_DATE, {
    weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
  });
  return `${date} ${time}`;
}

/** Separators for messages in order (chat-core `conversationSeparators`), in the window's language. */
export function separatorsWords(messages: readonly { createdAt: number }[], now = Date.now(), lang: Lang = getLocale()): (string | null)[] {
  return messages.map((m, i) => separatorWords(m.createdAt, i === 0 ? null : messages[i - 1]!.createdAt, now, lang));
}

/* ---------- ⌘K's ages ---------- */

/** chat-core `timeAgo` ("now", "4m", "5h", "1d", "Mar 4") as ⌘K shows it: in Arabic «الآن»، «4 د»، «4 مارس». */
export function ageWords(ts: number | undefined, now = Date.now(), lang: Lang = getLocale()): string {
  const a = timeAgo(ts, now);
  if (!a || !ar(lang)) return a;
  if (a === 'now') return t('labib.chat.age.now');
  const m = /^(\d+)([mhd])$/.exec(a);
  if (m) return t(`labib.chat.age.${m[2]}`, { n: m[1]! });
  return new Date(ts!).toLocaleDateString(AR_DATE, { day: 'numeric', month: 'short' });
}

/* ---------- a schedule ---------- */

const DAY_INDEX: Record<string, number> = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6, Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const dayWord = (en: string) => (DAY_INDEX[en] !== undefined ? t(`labib.chat.day.${DAY_INDEX[en]}`) : en);

/**
 * A schedule as chat-core `cronToHuman` says it ("Sunday to Thursday at 9:00 AM", "Every Monday at 17:00", "Mon, Wed and Fri at
 * 9:00") in the window's language; a raw cron it couldn't read stays as it is.
 */
export function scheduleTextWords(text: string, lang: Lang = getLocale()): string {
  if (!ar(lang)) return text;
  let m: RegExpExecArray | null;
  const time = (s: string) => iso(s, lang);
  if (text === 'Every minute') return t('labib.chat.sched.everyMinute');
  if ((m = /^Every (\d+) minutes$/.exec(text))) return t('labib.chat.sched.everyMinutes', { count: tn('labib.chat.n.minute', Number(m[1])) });
  if (text === 'Every hour') return t('labib.chat.sched.everyHour');
  if ((m = /^Every hour at :(\d{2})$/.exec(text))) return t('labib.chat.sched.everyHourAt', { minute: m[1]! });
  if ((m = /^Every (\d+) hours$/.exec(text))) return t('labib.chat.sched.everyHours', { count: tn('labib.chat.n.hour', Number(m[1])) });
  if ((m = /^Every day at (.+)$/.exec(text))) return t('labib.chat.sched.daily', { time: time(m[1]!) });
  if ((m = /^Sunday to Thursday at (.+)$/.exec(text))) return t('labib.chat.sched.workdays', { time: time(m[1]!) });
  // "Weekdays" and "Weekends": how an older computer said Monday to Friday, and Saturday and Sunday
  if ((m = /^(?:Monday to Friday|Weekdays) at (.+)$/.exec(text))) return t('labib.chat.sched.weekdays', { time: time(m[1]!) });
  if ((m = /^Weekends at (.+)$/.exec(text))) return t('labib.chat.sched.weekends', { time: time(m[1]!) });
  if ((m = /^Every (Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday) at (.+)$/.exec(text))) return t('labib.chat.sched.everyDay', { day: dayWord(m[1]!), time: time(m[2]!) });
  if ((m = /^Monthly on day (\d+) at (.+)$/.exec(text))) return t('labib.chat.sched.monthly', { day: m[1]!, time: time(m[2]!) });
  if ((m = /^((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)(?:, (?:Sun|Mon|Tue|Wed|Thu|Fri|Sat))* and (?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)) at (.+)$/.exec(text))) {
    const days = m[1]!.split(/, | and /).map(dayWord);
    return t('labib.chat.sched.days', { days: `${days.slice(0, -1).join('، ')} و${days[days.length - 1]}`, time: time(m[2]!) });
  }
  return text;
}

/** A cron as people say it (chat-core `cronToHuman`), in the window's language. */
export const cronWords = (cron: string, lang: Lang = getLocale()): string => scheduleTextWords(cronToHuman(cron), lang);

/* ---------- a form card ---------- */

type Form = Pick<QuestionForm, 'kind' | 'vault' | 'app' | 'routine' | 'bot' | 'submit'>;

/** A card's line over its title (chat-core `formEyebrow`: "Ada asks", "Ada needs a login", "Ada proposes a routine"). */
export function eyebrowWords(form: Form, botName: string, expired: boolean, lang: Lang = getLocale()): string {
  if (!ar(lang)) return formEyebrow(form, botName, expired);
  const bot = iso(botName, lang);
  const past = expired ? 'Asked' : '';
  if (form.kind === 'vault' && form.vault) return t(expired ? 'labib.chat.eyebrow.askedFor' : 'labib.chat.eyebrow.needs', { bot, what: t(`labib.chat.eyebrow.what.${form.vault.kind}`) });
  if (form.kind === 'app' && form.app) return t(expired ? 'labib.chat.eyebrow.askedFor' : 'labib.chat.eyebrow.needs', { bot, what: iso(form.app.name, lang) });
  if (form.kind === 'telegram') return t(`labib.chat.eyebrow.telegram${past}`, { bot });
  if (form.kind === 'routine') {
    const change = form.routine?.action === 'update' ? 'Change' : '';
    const forBot = form.routine?.forBot;
    return t(`labib.chat.eyebrow.routine${change}${forBot ? 'For' : ''}${past}`, { bot, for: forBot ? iso(forBot, lang) : '' });
  }
  if (form.kind === 'goal') return t(`labib.chat.eyebrow.goal${past}`, { bot });
  if (form.kind === 'bot' && form.bot) {
    if (form.bot.action === 'create') return t(`labib.chat.eyebrow.botNew${past}`, { bot });
    if (form.bot.self) return t(`labib.chat.eyebrow.botSelf${past}`, { bot });
    return t(`labib.chat.eyebrow.botChange${past}`, { bot, name: iso(form.bot.name, lang) });
  }
  return t(expired ? 'labib.chat.eyebrow.asked' : 'labib.chat.eyebrow.asks', { bot });
}

const isAllow = (form: Pick<QuestionForm, 'kind'>) => form.kind === 'routine' || form.kind === 'bot' || form.kind === 'goal';

/** A card's submit button (chat-core `formSubmitLabel`); a bot's own word for it is kept. */
export function submitWords(form: Pick<QuestionForm, 'kind' | 'submit'>, lang: Lang = getLocale()): string {
  if (!ar(lang) || form.submit?.trim()) return formSubmitLabel(form);
  switch (form.kind) {
    case 'vault': return t('labib.chat.form.submit.vault');
    case 'telegram': return t('labib.chat.form.submit.connect');
    case 'routine': case 'bot': return t('labib.chat.form.submit.allow');
    default: return t('labib.chat.form.submit.send');
  }
}

/** "Don't allow" / "Decline" (chat-core `formDeclineLabel`). */
export const declineWords = (form: Pick<QuestionForm, 'kind'>): string => t(isAllow(form) ? 'labib.chat.form.dontAllow' : 'labib.chat.form.decline');

/** "Not allowed" / "Declined" (chat-core `formDeclinedText`). */
export const declinedWords = (form: Pick<QuestionForm, 'kind'>): string => t(isAllow(form) ? 'labib.chat.form.notAllowed' : 'labib.chat.form.declined');

/** An app card's button and line (chat-core `appCardText`), the app's and bot's names kept whole. */
export function appCardWords(state: 'sign-in' | 'connect' | 'turn-on' | 'ready', appName: string, botName: string, lang: Lang = getLocale()): { button: string; line: string } {
  const p = { app: iso(appName, lang), bot: iso(botName, lang) };
  switch (state) {
    case 'sign-in': return { button: t('labib.chat.app.signIn'), line: t('labib.chat.app.signInLine', p) };
    case 'connect': return { button: t('labib.chat.app.connect', p), line: t('labib.chat.app.connectLine', p) };
    case 'turn-on': return { button: t('labib.chat.app.turnOn', p), line: t('labib.chat.app.turnOnLine', p) };
    case 'ready': return { button: t('labib.chat.form.connected'), line: t('labib.chat.app.readyLine', p) };
  }
}

/** How to get a Telegram bot's token (chat-core `TELEGRAM_CARD_STEPS`), @BotFather and /newbot kept whole. */
export function telegramStepsWords(lang: Lang = getLocale()): string[] {
  const botFather = iso('@BotFather', lang);
  return [t('labib.chat.tg.step1', { botFather }), t('labib.chat.tg.step2', { command: iso('/newbot', lang) }), t('labib.chat.tg.step3')];
}

/** A card's title (chat-core `formTitle`): the core's own questions in the window's language, the bot's as written. */
export function formTitleWords(title: string, form: Pick<QuestionForm, 'kind'> | undefined, lang: Lang = getLocale()): string {
  if (!ar(lang) || !form) return title;
  if (form.kind === 'telegram' && title === 'A Telegram bot') return t('labib.chat.tg.title');
  if (form.kind === 'goal') {
    if (title === 'Work on this until it’s done?') return t('labib.chat.goal.title');
    const m = /^Let (.+) work on this until it’s done\?$/s.exec(title);
    if (m) return t('labib.chat.goal.titleGroup', { group: iso(m[1]!, lang) });
  }
  return title;
}

/** the labels, hints and choices the core puts on a card, by their English (chat-core forms.ts, goals.ts) */
const FIXED: Record<string, string> = {
  'Name in the Vault': 'field.vaultName', 'Website or app': 'field.site', 'Username or email': 'field.username', Password: 'field.password',
  'Name on card': 'field.cardholder', 'Card number': 'field.number', Expiry: 'field.expiry', 'Security code': 'field.cvc',
  'Variable name': 'field.envName', 'The bot reads the key from this variable, never in the chat.': 'field.envHint', Key: 'field.key',
  'Full name': 'field.fullName', Email: 'field.email', Phone: 'field.phone', Company: 'field.company', Address: 'field.address1',
  'Address line 2': 'field.address2', City: 'field.city', 'State or region': 'field.region', 'Postal code': 'field.postalCode', Country: 'field.country',
  Name: 'form.name', 'Schedule (cron)': 'field.cron', 'Minute, hour, day of month, month, day of week.': 'field.cronHint', Repeat: 'field.repeat',
  'At minute': 'field.atMinute', '0 to 59': 'field.minuteHint', At: 'field.at', 'For “Certain days”.': 'field.daysHint',
  'Day of the month': 'field.dayOfMonth', 'For “Monthly”: 1 to 31.': 'field.dayHint', Results: 'field.results',
  'Every hour': 'opt.everyHour', 'Every day': 'opt.everyDay', 'Sunday to Thursday': 'opt.workdays', Weekdays: 'opt.weekdays', 'Certain days': 'opt.certainDays', Monthly: 'opt.monthly',
  'Notify me when done': 'opt.notify', 'Keep them in the chat': 'opt.thread',
  Goal: 'goal.objective', 'Turns at most': 'goal.turns', 'Messages between the bots, at most': 'goal.messages',
  'Bot token': 'tg.token',
  // the rows of a bot or routine card (chat-core `botCardSetup`, agentBridge's changes)
  'Runs on': 'row.runsOn', 'Computer use': 'row.computerUse', Job: 'row.job', Instructions: 'row.instructions', Apps: 'row.apps',
  Permissions: 'row.permissions', Chief: 'row.chief', 'It will send': 'row.willSend', When: 'row.when', 'Turned on': 'row.turnedOn',
  'Off': 'row.off', '(none)': 'row.none', Yes: 'form.yes', No: 'form.no',
  'Full access: runs everything without asking': 'row.fullAccess', 'Yes: messages every bot at once and leads its groups': 'row.chiefYes',
  // the permission choices on a change card (agentBridge's `CHOICE_ROW`, `CHOICE_NAME`)
  'Accept edits: changes files freely and asks before anything else': 'row.acceptEdits', 'Auto: goes ahead with safe actions and asks about the rest': 'row.auto',
  // what the form says is wrong (chat-core forms.ts `fieldProblem`, agentBridge's goal checks)
  Required: 'problem.required', 'Not an email address': 'problem.email', 'Not a web address': 'problem.url', 'Not a number': 'problem.number',
  'Not a phone number': 'problem.phone', 'Pick a date': 'problem.date', 'Pick a time': 'problem.time', 'Pick one': 'problem.pickOne',
  'Pick from the list': 'problem.list', 'On or off': 'problem.toggle', 'Pick a file': 'problem.file',
  'A card number has 12 to 19 digits': 'problem.cardNumber', 'Write it as MM/YY': 'problem.expiry', '3 or 4 digits': 'problem.cvc',
  'Letters, digits and _ only': 'problem.envName', 'Say what it should get done': 'goal.sayWhat', 'Say what the group should get done': 'goal.sayWhatGroup',
};

/**
 * One of the core's words on a card (a field's label, hint or choice, a row's label or value, a problem) in the
 * window's language; a bot's own words, a name or a schedule it can't read come back as they were.
 */
export function coreWords(text: string | undefined, lang: Lang = getLocale()): string {
  if (!text || !ar(lang)) return text ?? '';
  const key = FIXED[text];
  if (key) return t(`labib.chat.${key}`);
  if (text === 'On') return t('labib.chat.row.on');
  // a choice's name (an older card's "Approve for me" is Auto by its earlier name)
  if (text === 'Approve for me' || text === 'Auto') return t('labib.app.mode.auto');
  if (text === 'Ask first') return t('labib.app.mode.default');
  if (text === 'Accept edits') return t('labib.app.mode.acceptEdits');
  if (text === 'Full access') return t('labib.app.mode.bypassPermissions');
  if (/^On: this (Mac|PC|computer)['’]s apps, mouse and keyboard$/.test(text)) return t('labib.chat.row.computerOn');
  if (DAY_INDEX[text] !== undefined && (SHORT_DAYS as readonly string[]).includes(text)) return dayWord(text);
  let m: RegExpExecArray | null;
  if ((m = /^Enter all (\d+) characters$/.exec(text))) return t('labib.chat.problem.code', { count: m[1]! });
  if ((m = /^1 to (\d+)$/.exec(text))) return t('labib.chat.goal.range', { max: m[1]! });
  return scheduleTextWords(text, lang);
}

/** A field as the card shows it: its label, hint and placeholder in the window's language (its id and choices' values unchanged). */
export function fieldWords<F extends Pick<FormField, 'label' | 'hint'>>(f: F, lang: Lang = getLocale()): F {
  if (!ar(lang)) return f;
  // a routine's days field is labelled "On", the same word as a row's value
  return { ...f, label: f.label === 'On' ? t('labib.chat.field.on') : coreWords(f.label, lang), ...(f.hint ? { hint: coreWords(f.hint, lang) } : {}) };
}

/** A row of a bot or routine card (label, was → value) in the window's language. */
export function rowWords(r: FormChange, lang: Lang = getLocale()): FormChange {
  if (!ar(lang)) return r;
  return { ...r, label: coreWords(r.label, lang), value: coreWords(r.value, lang), ...(r.was !== undefined ? { was: coreWords(r.was, lang) } : {}) };
}

/**
 * The line an answered card leaves, as the core wrote it ("Allowed: up to 3 turns", "Saved “GitHub” to the Vault",
 * "Connected Gmail", "Allowed: Weekly digest, every Thursday at 17:00") in the window's language; what it doesn't
 * know (an answer in the bot's own words) stays as it came.
 */
export function answerLineWords(line: string, lang: Lang = getLocale()): string {
  if (!ar(lang)) return line;
  let m: RegExpExecArray | null;
  if ((m = /^Allowed: up to (\d+) (turns?|messages?)$/.exec(line))) {
    return t('labib.chat.form.allowedUpTo', { count: tn(m[2]!.startsWith('turn') ? 'labib.app.obj.turn' : 'labib.app.obj.message', Number(m[1])) });
  }
  if (line === 'Allowed') return t('labib.chat.form.allowed');
  if ((m = /^Allowed: (.+?), ((?:Every|Sunday to Thursday|Monday to Friday|Weekdays|Weekends|Monthly|(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b).*)$/s.exec(line))) {
    return t('labib.chat.form.allowedWhat', { what: `${iso(m[1]!, lang)}، ${scheduleTextWords(m[2]!, lang)}` });
  }
  if ((m = /^Allowed: (.+)$/s.exec(line))) return t('labib.chat.form.allowedWhat', { what: iso(m[1]!, lang) });
  if ((m = /^Saved “(.+)” to the Vault$/s.exec(line))) return t('labib.chat.form.savedNamed', { name: iso(m[1]!, lang) });
  if ((m = /^Chose “(.+)” from the Vault$/s.exec(line))) return t('labib.chat.form.chose', { name: iso(m[1]!, lang) });
  if (line === 'Connected') return t('labib.chat.form.connectedDone');
  if ((m = /^Connected (.+)$/s.exec(line))) return t('labib.chat.form.connectedApp', { app: iso(m[1]!, lang) });
  if (line === 'Sent') return t('labib.chat.form.sent');
  return line;
}

/** A goal's note the core writes ("Stopped by you", GoalsService and groups' `stop`), in the window's language. */
export function goalNoteWords(note: string | undefined, lang: Lang = getLocale()): string | undefined {
  if (!note || !ar(lang)) return note;
  if (note === 'Stopped by you') return t('labib.chat.goal.stoppedByYou');
  return goalWhyWords(note, 'ar'); // "used its 8 turns", "out of time", "It hit an error: …" (goals.ts)
}

/* ---------- the suggestion pills ---------- */

/** Arabic letters in what a person wrote: their chat is held in Arabic whatever the window's language. */
export const writtenInArabic = (text: string | undefined): boolean => !!text && /[\u0600-\u06FF]/.test(text);

/**
 * A pill's words (chat-core suggestions.ts `say`), Labib's own in both languages (agents and a team, never bots and a
 * group); an ask is sent as it reads. They are Arabic in an Arabic window, and also when the chat itself is held in
 * Arabic (`arabicChat`: the person's latest message there) in an English window, whose table has no Arabic loaded.
 */
export function suggestionWords(id: SuggestionId, botName: string, lang: Lang = getLocale(), arabicChat = false): string | undefined {
  const key = `labib.chat.suggest.${id}`;
  const to = ar(lang) || arabicChat ? 'ar' : lang;
  // an ask is sent to the bot as its message: no isolates in it
  const bot = id === 'telegram' || id === 'voice' || id === 'teach' ? iso(botName, to) : botName;
  if (arabicChat && !ar(lang)) {
    const words = CHAT_WORDS_AR[key];
    if (words) return words.replace(/\{bot\}/g, bot);
  }
  const said = t(key, { bot });
  return said === key ? undefined : said; // a pill Labib has no words for keeps the core's
}

/* ---------- the call bar ---------- */

/** A voice's name in a voice model ("Female 1", "Male 5") in the window's language; a named voice keeps its name. */
export function voiceNameWords(name: string, lang: Lang = getLocale()): string {
  if (!ar(lang)) return name;
  const m = /^(Female|Male) (\d+)$/.exec(name);
  return m ? t(m[1] === 'Female' ? 'labib.chat.voice.female' : 'labib.chat.voice.male', { n: m[2]! }) : name;
}

/* ---------- the first bot ---------- */

/** what the core makes the first bot's job (apps/desktop bots.ts `DEFAULT_BOT`) */
const FIRST_BOT_JOB = /^General assistant on this (Mac|PC|computer)$/;
/** Labib Office manager's built-in capability description in EN & AR */
const MANAGER_JOBS = new Set([
  'Sees every conversation, talks to any agent, sets Labib up with your approval',
  'يرى كل المحادثات، ويكلّم أي وكيل، ويضبط لبيب بموافقتك',
]);

/** The first bot's job in Arabic while it still has the core's own, or undefined to leave it (and always in English). */
export function firstBotJob(job: string | undefined, lang: Lang = getLocale()): string | undefined {
  return ar(lang) && job && FIRST_BOT_JOB.test(job) ? t('labib.chat.firstBotJob') : undefined;
}

/** A bot's job line as a row shows it: the core's or Office manager's default in the window's language, the person's as written. */
export const jobWords = (job: string, lang: Lang = getLocale()): string => {
  if (MANAGER_JOBS.has(job.trim())) return t('labib.labibAgent.job');
  return firstBotJob(job, lang) ?? job;
};

/* ---------- the window's language, for main ---------- */

/**
 * Tell main the window's language now and at each change (`send`: the preload's `language`), so what main says by
 * itself (a bot's question as a system notification, ./core.ts `questionTitle`) reads in it. Returns the unsubscribe.
 */
export function watchWindowLanguage(send: (lang: string) => void): () => void {
  let last = '';
  const say = () => { const lang = getLocale(); if (lang !== last) { last = lang; send(lang); } };
  say();
  return onLocaleChange(say);
}
