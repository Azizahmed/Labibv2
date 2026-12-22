/**
 * The emails about a computer kept after its plan ended (docs/HOME-PLAN.md, part 1): one when it stops, then 30, 7 and 1
 * days before it is deleted. The words are here, so an email service only has to send them (`KeptMailer`).
 * Someone whose language isn't known gets both, Arabic first.
 */
import type { KeptMessage } from '../adapters/messaging';
import { DAY } from '../util';

/** what a reminder is for: the days left it is sent at; `FIRST` when the computer stopped */
export const FIRST = 1000;
export const REMIND_DAYS = [30, 7, 1] as const;

/** the reminder that is due with this long left */
export function dueReminder(msLeft: number): number {
  for (const d of [...REMIND_DAYS].reverse()) if (msLeft <= d * DAY) return d;
  return FIRST;
}

export interface KeptMailFacts {
  /** the computer it is about */
  computerId: string;
  to: string; locale: 'ar' | 'en' | null; reminder: number; deleteAt: number; now: number;
  /** stopped by a payment that didn't go through, not by an ended plan */
  onHold: boolean;
  /** a team's computer: its name */
  team?: string;
  /** Labib moves back to the person's computer by itself once it is open there (docs/HOME-DESIGN.md) */
  movesBack?: boolean;
  link: string;
}

const date = (at: number, locale: 'ar' | 'en'): string =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Riyadh' }).format(at);

function english(f: KeptMailFacts, days: number): { subject: string; text: string } {
  const what = f.team ? `${f.team}’s agents and files` : 'Your agents and files';
  const left = f.reminder === 1 ? 'tomorrow' : `in ${days} days`;
  const why = f.onHold ? 'The payment for your plan didn’t go through, so its cloud computer is stopped.' : 'Your plan has ended, so its cloud computer is stopped.';
  return {
    subject: f.reminder === FIRST ? `${what} are kept until ${date(f.deleteAt, 'en')}` : `${what} will be deleted ${left}`,
    text: [
      why,
      `${what} are kept until ${date(f.deleteAt, 'en')}, and nothing is deleted before then.`,
      f.movesBack
        ? 'To keep them, open Labib on your computer and sign in: everything moves back to it by itself, and your agents work there for free. Or start your plan again and everything carries on where it was.'
        : 'To keep them, open Labib on your computer, then Settings › Billing: you can download them there, or start your plan again and everything carries on where it was.',
      f.link,
    ].join('\n\n'),
  };
}

function arabic(f: KeptMailFacts, days: number): { subject: string; text: string } {
  const what = f.team ? `وكلاء ${f.team} وملفاته` : 'وكلاؤك وملفاتك';
  const left = f.reminder === 1 ? 'غدًا' : days <= 10 ? `بعد ${days} أيام` : `بعد ${days} يومًا`;
  const why = f.onHold ? 'لم تنجح عملية الدفع لخطتك، لذلك توقف كمبيوترها السحابي.' : 'انتهت خطتك، لذلك توقف كمبيوترها السحابي.';
  return {
    subject: f.reminder === FIRST ? `${what}: محفوظة حتى ${date(f.deleteAt, 'ar')}` : `${what}: تُحذف ${left}`,
    text: [
      why,
      `نحفظ كل شيء حتى ${date(f.deleteAt, 'ar')}، ولا نحذف شيئًا قبل ذلك.`,
      f.movesBack
        ? 'للاحتفاظ بها، افتح لبيب على كمبيوترك وسجّل الدخول: يعود إليه كل شيء من تلقاء نفسه، ويعمل وكلاؤك عليه مجانا. أو شغّل خطتك من جديد ليكمل كل شيء من حيث توقف.'
        : 'للاحتفاظ بها، افتح لبيب على كمبيوترك ثم الإعدادات › الفوترة: يمكنك تنزيلها من هناك، أو تشغيل خطتك من جديد ليكمل كل شيء من حيث توقف.',
      f.link,
    ].join('\n\n'),
  };
}

export function keptMail(f: KeptMailFacts): KeptMessage {
  const days = Math.max(1, Math.round((f.deleteAt - f.now) / DAY));
  const key = `kept:${f.computerId}:${f.deleteAt}:${f.reminder}`;
  if (f.locale === 'en') return { key, to: f.to, locale: 'en', ...english(f, days) };
  if (f.locale === 'ar') return { key, to: f.to, locale: 'ar', ...arabic(f, days) };
  const [ar, en] = [arabic(f, days), english(f, days)];
  return { key, to: f.to, locale: null, subject: `${ar.subject} | ${en.subject}`, text: `${ar.text}\n\n---\n\n${en.text}` };
}
