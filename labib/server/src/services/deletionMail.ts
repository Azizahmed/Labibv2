/**
 * The three emails about deleting an account (deletion.ts): it was asked for, it was called off, it is done. Someone whose
 * language isn't known gets both, Arabic first.
 */
import type { KeptMessage } from '../adapters/messaging';
import { bodyText, mailDate as date, subjectLine, type MailDoc, type MailLang, type MailPart } from '../adapters/messaging/template';

export type DeletionStep = 'asked' | 'undone' | 'deleted';
export interface DeletionMailFacts {
  accountId: string; to: string; locale: string | null; what: DeletionStep;
  /** `asked`: the day it is deleted */
  at: number;
  /** where it is called off */
  link: string;
  support: string;
}

const SAY: Record<DeletionStep, (f: DeletionMailFacts) => [MailPart, MailPart]> = {
  asked: (f) => [
    { lang: 'ar', heading: `سيُحذف حسابك في لبيب يوم ${date(f.at, 'ar')}`, blocks: [
      { p: `طلبت حذف حسابك في لبيب. في ${date(f.at, 'ar')} نحذفه مع كمبيوتره السحابي وما عليه من ملفات ووكلاء ونسخها الاحتياطية، ولا يمكن استرجاعه بعد ذلك.` },
      { p: 'حتى ذلك اليوم يعمل كل شيء كما كان، ولن تتجدد باقتك. ويبقى ما على كمبيوترك كما هو.' },
      { p: 'إن غيّرت رأيك أو لم تطلب ذلك، فألغِ الحذف من هنا:' },
      { link: { label: 'ألغِ الحذف', href: f.link } },
      { note: `إن لم تستطع تسجيل الدخول فاكتب إلى ${f.support}.` },
    ] },
    { lang: 'en', heading: `Your Labib account will be deleted on ${date(f.at, 'en')}`, blocks: [
      { p: `You asked for your Labib account to be deleted. On ${date(f.at, 'en')} we’ll delete it along with its cloud computer, files, agents and backups. After that it can’t be recovered.` },
      { p: 'Until then everything works as before, and your plan won’t renew. What is on your own computer stays there.' },
      { p: 'If you’ve changed your mind, or you didn’t ask for this, cancel it here:' },
      { link: { label: 'Cancel the deletion', href: f.link } },
      { note: `If you can’t sign in, write to ${f.support}.` },
    ] },
  ],
  undone: () => [
    { lang: 'ar', heading: 'لن يُحذف حسابك في لبيب', blocks: [{ p: 'أُلغي حذف حسابك في لبيب. يبقى كل شيء كما كان، وتتجدد باقتك كالمعتاد.' }] },
    { lang: 'en', heading: 'Your Labib account won’t be deleted', blocks: [{ p: 'The deletion of your Labib account was cancelled. Everything stays as it was, and your plan renews as before.' }] },
  ],
  deleted: (f) => [
    { lang: 'ar', heading: 'حُذف حسابك في لبيب', blocks: [
      { p: 'أُغلق حسابك في لبيب، ونحذف بياناتك الآن. نحتفظ بسجلات المدفوعات وحدها كما يلزمنا النظام، دون اسمك أو بريدك.' },
      { note: `هذه آخر رسالة بشأنه. للأسئلة: ${f.support}` },
    ] },
    { lang: 'en', heading: 'Your Labib account is deleted', blocks: [
      { p: 'Your Labib account is closed and your data is being deleted. We keep only the records of payments, as the law requires, without your name or email.' },
      { note: `This is the last email about it. Questions: ${f.support}` },
    ] },
  ],
};
const WHY = (what: DeletionStep): Record<MailLang, string> => (what === 'deleted'
  ? { ar: 'وصلتك هذه الرسالة لأن حسابك في لبيب كان يستخدم هذا البريد.', en: 'You got this because your Labib account used this email.' }
  : { ar: 'وصلتك هذه الرسالة لأن حسابك في لبيب يستخدم هذا البريد.', en: 'You got this because your Labib account uses this email.' });

export function deletionMail(f: DeletionMailFacts): KeptMessage {
  const locale = f.locale === 'ar' || f.locale === 'en' ? f.locale : null;
  const parts = SAY[f.what](f).filter((p) => !locale || p.lang === locale);
  const doc: MailDoc = { parts, preview: (parts[0]!.blocks[0] as { p: string }).p, why: WHY(f.what) };
  return { key: `deletion:${f.accountId}:${f.what}:${f.at}`, to: f.to, locale, subject: subjectLine(parts.map((p) => p.heading).join(' | ')), text: bodyText(doc), doc };
}
