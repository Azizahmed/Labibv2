/**
 * The emails about a computer kept after its plan ended (docs/HOME-PLAN.md, part 1): one when it stops, then 30, 7 and 1
 * days before it is deleted. The words are here, so an email service only has to send them (`KeptMailer`).
 * Someone whose language isn't known gets both, Arabic first.
 */
import type { KeptMessage } from '../adapters/messaging';
import { bodyText, mailDate as date, named, subjectLine, type MailDoc, type MailLang, type MailPart } from '../adapters/messaging/template';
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

function english(f: KeptMailFacts, days: number): MailPart {
  const what = f.team ? `${named(f.team)}’s agents and files` : 'Your agents and files';
  const left = f.reminder === 1 ? 'tomorrow' : `in ${days} days`;
  return {
    lang: 'en',
    heading: f.reminder === FIRST ? `${what} are kept until ${date(f.deleteAt, 'en')}` : `${what} will be deleted ${left}`,
    blocks: [
      { p: f.onHold ? 'The payment for your plan didn’t go through, so its cloud computer is stopped.' : 'Your plan has ended, so its cloud computer is stopped.' },
      { p: `${what} are kept until ${date(f.deleteAt, 'en')}, and nothing is deleted before then.` },
      { p: f.movesBack
        ? 'To keep them, open Labib on your computer and sign in. Everything moves back to it automatically, and your agents work there for free. You can also start your plan again, and everything carries on where it was.'
        : 'To keep them, open Labib on your computer and go to Settings › Billing. You can download them there, or start your plan again so that everything carries on where it was.' },
      { link: { label: 'Open your account', href: f.link } },
    ],
  };
}

function arabic(f: KeptMailFacts, days: number): MailPart {
  const what = f.team ? `وكلاء ${named(f.team)} وملفاته` : 'وكلاؤك وملفاتك';
  const left = f.reminder === 1 ? 'غدا' : days <= 10 ? `بعد ${days} أيام` : `بعد ${days} يوما`;
  return {
    lang: 'ar',
    heading: f.reminder === FIRST ? `${what} محفوظة حتى ${date(f.deleteAt, 'ar')}` : `${what} ستُحذف ${left}`,
    blocks: [
      { p: f.onHold ? 'تعذّرت دفعة الباقة، لذلك توقف كمبيوترها السحابي.' : 'انتهت الباقة، لذلك توقف كمبيوترها السحابي.' },
      { p: `تبقى البيانات محفوظة حتى ${date(f.deleteAt, 'ar')}، ولا يُحذف شيء قبل ذلك.` },
      { p: f.movesBack
        ? 'للاحتفاظ بها، افتح لبيب على كمبيوترك وسجّل الدخول، فتعود إليه البيانات تلقائيا ويعمل عليه الوكلاء مجانا. ويمكن أيضا تفعيل الباقة من جديد ليعود العمل من حيث توقف.'
        : 'للاحتفاظ بها، افتح لبيب على كمبيوترك واذهب إلى الإعدادات › الفوترة. يمكن تنزيلها من هناك، أو تفعيل الباقة من جديد ليعود العمل من حيث توقف.' },
      { link: { label: 'فتح صفحة الحساب', href: f.link } },
    ],
  };
}

const WHY: Record<MailLang, string> = {
  ar: 'وصلتك هذه الرسالة لأن حسابك في لبيب كانت له باقة بكمبيوتر سحابي.',
  en: 'You got this because your Labib account had a plan with a cloud computer.',
};

export function keptMail(f: KeptMailFacts): KeptMessage {
  const days = Math.max(1, Math.round((f.deleteAt - f.now) / DAY));
  const parts = f.locale === 'en' ? [english(f, days)] : f.locale === 'ar' ? [arabic(f, days)] : [arabic(f, days), english(f, days)];
  const doc: MailDoc = { parts, preview: (parts[0]!.blocks[0] as { p: string }).p, why: WHY };
  return { key: `kept:${f.computerId}:${f.deleteAt}:${f.reminder}`, to: f.to, locale: f.locale, subject: subjectLine(parts.map((p) => p.heading).join(' | ')), text: bodyText(doc), doc };
}
