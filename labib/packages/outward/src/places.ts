/**
 * What a person reads while a message waits for a free place on the cloud computer: a plan runs a number of agents there
 * at the same time (`Thread.place` in the protocol, apps/desktop core chat.ts). The window, the web app, the phone and the
 * chat channels (Telegram, Slack and the others) all say it with these words.
 */
import type { RefusalLang } from './refusals';

export interface PlaceWords {
  /** in a list, in place of the chat's last line */
  short: string;
  title: string;
  /** a team's member, or an agent a task was handed to, in place of "… is working" */
  agent(bot: string): string;
  /** why it waits and that it starts by itself; `ahead`: other chats before it */
  body(o: { atOnce: number; ahead: number }): string;
  cancel: string;
  upgrade: string;
  /** what a chat channel is told; `stop`: what cancels it there */
  channel(o: { bot: string; atOnce: number; stop?: string }): string;
}

/** first-strong isolates around a name or a command inside a sentence of the other direction */
const iso = (s: string): string => `\u2068${s}\u2069`;

const aheadEn = (n: number): string => (n <= 0 ? '' : n === 1 ? ' One other chat is before it.' : ` ${n} other chats are before it.`);
/** the number and the noun as Arabic counts: one, two, 3 to 10, 11 and more (by the last two digits) */
const aheadAr = (n: number): string => {
  if (n <= 0) return '';
  if (n === 1) return ' قبلها محادثة واحدة.';
  if (n === 2) return ' قبلها محادثتان.';
  const last = n % 100;
  return last >= 3 && last <= 10 ? ` قبلها ${n} محادثات.` : ` قبلها ${n} محادثة.`;
};
const fullEn = (n: number): string => (n === 1 ? 'One agent is already working on your cloud computer, which is as many as your plan allows at once.' : `${n} agents are already working on your cloud computer, which is as many as your plan allows at once.`);
const fullAr = (n: number): string => (n === 1 ? 'يعمل الآن وكيل واحد على كمبيوترك السحابي، وهذا أقصى ما تتيحه باقتك في الوقت نفسه.' : `عدد الوكلاء العاملين الآن على كمبيوترك السحابي ${n}، وهذا أقصى ما تتيحه باقتك في الوقت نفسه.`);

const EN: PlaceWords = {
  short: 'Waiting for a free place',
  title: 'Waiting for a free place',
  agent: (bot) => `${iso(bot)} is waiting for a free place`,
  body: ({ atOnce, ahead }) => `${atOnce > 0 ? `${fullEn(atOnce)} ` : ''}This message starts by itself when one finishes.${aheadEn(ahead)}`,
  cancel: 'Cancel',
  upgrade: 'See larger plans',
  channel: ({ bot, atOnce, stop }) => `Your message to ${bot} is waiting. ${atOnce > 0 ? `${fullEn(atOnce)} ` : ''}It starts by itself when one finishes.${stop ? ` Send ${stop} to cancel it.` : ''}`,
};

const AR: PlaceWords = {
  short: 'رسالة تنتظر دورها',
  title: 'الرسالة تنتظر دورها',
  agent: (bot) => `${iso(bot)} ينتظر دوره`,
  body: ({ atOnce, ahead }) => `${atOnce > 0 ? `${fullAr(atOnce)} ` : ''}تبدأ هذه الرسالة تلقائيا عندما ينتهي أحدهم.${aheadAr(ahead)}`,
  cancel: 'إلغاء',
  upgrade: 'عرض الباقات الأكبر',
  channel: ({ bot, atOnce, stop }) => `رسالتك إلى ${iso(bot)} تنتظر دورها. ${atOnce > 0 ? `${fullAr(atOnce)} ` : ''}تبدأ تلقائيا عندما ينتهي أحدهم.${stop ? ` أرسل ${iso(stop)} لإلغائها.` : ''}`,
};

export const placeWords = (lang: RefusalLang): PlaceWords => (lang === 'ar' ? AR : EN);
