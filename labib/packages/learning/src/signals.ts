/**
 * The signals that a conversation taught the bot something, read from the chat itself: cheap, deterministic, no model.
 * A signal only says "look at this chat once it goes quiet"; the reflection decides what, if anything, is worth keeping.
 *
 *  - correction: the user corrects the bot ("no, I meant…", "don't…", "لا، قصدي…", "لا تكتب…")
 *  - preference: the user states how they want things ("always…", "next time…", "I prefer…", "دايما…", "المرة الجاية…")
 *  - negative_reaction: a 👎 (or another unhappy reaction) on a reply
 *  - rephrase: the user sends their message again, reworded (or as it was after a reply that failed or was stopped)
 *  - recovered: a turn failed, the user said something, and the next one worked
 *  - repeated: the same instruction given in another chat of the bot's before
 *
 * Patterns are matched on the folded text (`fold`: Arabic letters as people type them), so they are written folded
 * here: ا for أ إ آ, ي for ى and ئ, ه for ة. Pure.
 */
import { fold, similarity, containment, words, clip, oneLine } from './text';

export type SignalKind = 'correction' | 'preference' | 'negative_reaction' | 'rephrase' | 'recovered' | 'repeated';
export const SIGNAL_KINDS: readonly SignalKind[] = ['correction', 'preference', 'negative_reaction', 'rephrase', 'recovered', 'repeated'];

export interface Signal {
  kind: SignalKind;
  /** the message it was seen on */
  messageId?: string;
  at: number;
  /** what was said, short (for the reflection's prompt and the log) */
  evidence: string;
}

/** A message as the signals read it. */
export interface MessageView {
  id: string;
  role: 'user' | 'agent';
  text: string;
  /** the reply failed: it ended in an error, was stopped, or a step of it failed and it said nothing after */
  failed?: boolean;
  /** a person wrote it (the app, the phone, Telegram), not a routine, another bot or the app itself */
  byPerson?: boolean;
  createdAt: number;
}

// a letter of Arabic's block
const AR = '[\\u0600-\\u06FF]';
// before and after an Arabic word: \b is ASCII's alone
const S = '(?:^|[\\s،,.!?؟:;"\'«(])';
const E = '(?=$|[\\s،,.!?؟:;"\'»)])';
const ar = (alts: string): RegExp => new RegExp(`${S}(?:${alts})${E}`, 'u');

/** after لا: "no problem", "no worries", "you're welcome" */
const NOT_NO = '[\\s،,.!]*(?:باس|مشكله|شكر|عليك|تقلق|يهمك|بالعكس)';
/** "no, …" at the start: a correction, unless it only answers what the bot asked (`isCorrection`) */
const NO: RegExp[] = [
  /^(?:no|nope|nah)\b(?!\s*,?\s*(?:problem|worries|need|thanks|thank you|rush|hurry|doubt|idea|matter|one|more|longer)\b)/,
  // Arabic: "no" alone, "no, …", "no the other…"; not "no problem", "no worries", "thanks", nor "don't …" (لا ت…)
  new RegExp(`^لا(?=$|\\s*[،,.!؟]|\\sال)(?!${NOT_NO})`, 'u'),
];

/** The reply was wrong, in so many words: what the corrections counter counts (corrections.ts). */
const STRONG: RegExp[] = [
  /^(?:wrong|incorrect|not quite|not that|not what i|that'?s (?:not (?!bad|a problem|necessary)|wrong)|that is (?:not (?!bad|a problem|necessary)|wrong))/,
  /\b(?:i meant|what i meant|i said|i asked (?:for|you)|i told you|not what i (?:asked|meant|wanted|said))\b/,
  /\byou (?:forgot|missed|misunderstood|got (?:it|that|this) wrong|ignored)\b/,
  ar('مو كذا|مب كذا|مش كذا|مو هذا|مب هذا|مش هذا|ليس هذا|ليس كذلك|مو صحيح|مب صحيح|مش صحيح|غير صحيح|ما قصدت|مو قصدي|مب قصدي|مش قصدي'),
  ar('قصدت|اقصد|قصدي|كنت اقصد|اعني|قلت لك|قلتلك|طلبت منك|ترا قلت|تري قلت'),
  ar('غلط|غلطان'),
  ar('ما فهمتني|ما فهمت علي|فهمتني غلط'),
];

/**
 * How the user wants it, or what they changed their mind about: worth a reflection, but as often a new request as a
 * complaint ("don't send it yet", "use the other folder instead"), so the counter leaves these out.
 */
const SOFT: RegExp[] = [
  /^(?:no|nope|nah|that'?s not|that is not)\b/,
  /\b(?:i mean|i wanted)\b/,
  /\b(?:don'?t|do not|never|stop|quit)\s+[a-z]+/,
  /\b(?:instead|rather than)\b/,
  /\byou (?:didn'?t|did not)\b/,
  /^actually\b/,
  new RegExp(`^لا(?=$|[\\s،,.!؟])(?!${NOT_NO})`, 'u'),
  ar('خطا|خطاء'),
  // "don't …": لا تكتب، لا تستخدم، لا ترسل
  new RegExp(`${S}لا ت${AR}{2,}`, 'u'),
  ar('ما ابغي|ما ابي|ما بدي|لا اريد|ما اريد|لا ابغي|لا ابي|بلاش|ما له داعي|ماله داعي'),
  ar('بدل|بدال|بدلا من|بدلا عن|عوضا عن|عوض'),
  ar('نسيت'),
];

const CORRECTION: RegExp[] = [...NO, ...STRONG, ...SOFT];

const PREFERENCE: RegExp[] = [
  /\b(?:always|from now on|next time|in (?:the )?future|going forward|every time|by default|whenever)\b/,
  /\bi(?:'d| would)? (?:prefer|like it when|like my|like you to|want you to|hate it when|don'?t like|do not like|love it when)\b/,
  /\b(?:remember|keep in mind|note|never forget) that\b/,
  /\b(?:my name is|call me|i'?m called)\b/,
  ar('دايما|دوما|دايم|على طول|علي طول|كل مره'),
  ar('من الان|من الحين|من اليوم|من هنا ورايح|من الان فصاعدا|بعد كذا|بعدين خل'),
  ar('المره الجايه|المره القادمه|المره الياي|المرات الجايه|المرات القادمه|في المستقبل|مستقبلا|المره الثانيه'),
  ar('انا افضل|افضل ان|افضل لو|افضل انك|احب ان|احب انك|احب لما|ابغاك|ابيك|اريدك ان|بدي اياك|ودي انك'),
  ar('تذكر ان|تذكر اني|احفظ ان|احفظ اني|خلك فاكر|لا تنسي ان|لا تنس ان|سجل عندك'),
  ar('اسمي|ناديني|سمني|نادني'),
];

/** Which of the text-borne signals a message from the user carries (`correction`, `preference`), in order. */
export function textSignals(text: string): ('correction' | 'preference')[] {
  const t = fold(text);
  if (!t) return [];
  const out: ('correction' | 'preference')[] = [];
  if (CORRECTION.some((r) => r.test(t))) out.push('correction');
  if (PREFERENCE.some((r) => r.test(t))) out.push('preference');
  return out;
}

/**
 * The message says the reply before it was wrong: the strict reading the counter uses. `asked`: that reply ended in a
 * question, so a bare "no" answers it and corrects nothing.
 */
export function isCorrection(text: string, o: { asked?: boolean } = {}): boolean {
  const t = fold(text);
  return !!t && (STRONG.some((r) => r.test(t)) || (!o.asked && NO.some((r) => r.test(t))));
}

/** Reactions that say a reply missed (skin tones and variation selectors aside). */
const NEGATIVE = ['👎', '😠', '😡', '🤬', '😞', '😕', '🙁', '☹', '😒', '🤦', '❌', '😤', '🙄', '😩', '😫', '💢'];

export function isNegativeReaction(emoji: string): boolean {
  const e = emoji.replace(/[\u{1F3FB}-\u{1F3FF}️‍♀♂]/gu, '');
  return NEGATIVE.some((n) => e.includes(n));
}

/** A message reads as an instruction worth noticing twice: a few words at least. */
const instructionLike = (text: string): boolean => words(text).length >= 4;

/** Two messages of the user's say the same thing (a resend, a rewording). */
export function sameRequest(a: string, b: string): boolean {
  if (words(a).length < 3 || words(b).length < 3) return fold(a) === fold(b) && fold(a).length >= 6;
  return similarity(a, b) >= 0.6;
}

/** An instruction given before in another chat: the same words, or one says all of the other. */
export function repeatOf(text: string, others: readonly string[]): string | undefined {
  if (!instructionLike(text)) return undefined;
  return others.find((o) => instructionLike(o) && (similarity(text, o) >= 0.7 || (Math.min(words(text).length, words(o).length) >= 5 && containment(text, o) >= 0.85)));
}

const evidenceOf = (text: string): string => clip(oneLine(text), 160);

/**
 * The signals the latest exchange of a chat carries: its newest reply (just ended), the user's message it answered,
 * and the exchange before. `messages` is the chat in order, oldest first (a recent stretch is enough); `others` the
 * user's messages in the bot's other chats, for `repeated` (a function: read only when the message could be one).
 */
export function turnSignals(messages: readonly MessageView[], o: { others?: readonly string[] | (() => readonly string[]) } = {}): Signal[] {
  let a = messages.length - 1;
  while (a >= 0 && messages[a]!.role !== 'agent') a--;
  if (a < 0) return [];
  let u = a - 1;
  while (u >= 0 && messages[u]!.role !== 'user') u--;
  if (u < 0) return [];
  const user = messages[u]!;
  const reply = messages[a]!;
  if (!user.byPerson) return [];
  // the exchange before: the reply before this message, and the user's message before that
  let pa = u - 1;
  while (pa >= 0 && messages[pa]!.role !== 'agent') pa--;
  let pu = pa - 1;
  while (pu >= 0 && messages[pu]!.role !== 'user') pu--;
  const prevReply = pa >= 0 ? messages[pa] : undefined;
  const prevUser = pu >= 0 ? messages[pu] : undefined;

  const out: Signal[] = [];
  const add = (kind: SignalKind, m: MessageView) => { if (!out.some((s) => s.kind === kind)) out.push({ kind, messageId: m.id, at: m.createdAt, evidence: evidenceOf(m.text) }); };
  for (const kind of textSignals(user.text)) {
    // "no, …" with nothing of the bot's before it corrects nothing; a "don't …" is still how they want things
    if (kind === 'correction' && !prevReply) { add('preference', user); continue; }
    add(kind, user);
  }
  if (prevUser?.byPerson && prevReply && sameRequest(user.text, prevUser.text)) add('rephrase', user);
  if (prevReply?.failed && !reply.failed) add('recovered', user);
  // the other chats are read only for a message that could be an instruction (it costs a look at each)
  const others = o.others && instructionLike(user.text) ? (typeof o.others === 'function' ? o.others() : o.others) : undefined;
  const again = others ? repeatOf(user.text, others) : undefined;
  if (again !== undefined) add('repeated', user);
  return out;
}

/** What each signal means, for the reflection's prompt. */
export const SIGNAL_WORDS: Record<SignalKind, string> = {
  correction: 'the user corrected you',
  preference: 'the user said how they want things done',
  negative_reaction: 'the user reacted unhappily to a reply',
  rephrase: 'the user had to send their request again, reworded',
  recovered: 'a turn failed and worked after the user’s hint',
  repeated: 'the user gave an instruction they had already given in another chat',
};
