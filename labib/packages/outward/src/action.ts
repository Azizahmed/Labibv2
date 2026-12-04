/**
 * What an outward action does, as parts a person's language can put back together: the app (or site, or program) in
 * its own words, what it does to what, and where it goes. The core sends these with each countdown (`OutwardHold`
 * `actions`), so the computer and the phone can say "Gmail · إرسال بريد إلكتروني" in Arabic where the tool's own name
 * only gives "Gmail · send email".
 *
 * The words sit here, English and Arabic side by side, rather than in each window's string tables: the core picks them
 * (a verb and an object from these lists), and both the computer and the phone read them from this one place, so a
 * word added for one can't be missing on the other.
 */
export type ActionLang = 'en' | 'ar';

export interface OutwardAction {
  /** the app, site or program, as it names itself (`Gmail`, `mail.example.com`, `curl`); never translated */
  app: string;
  /** what it does: a key of `ACTION_VERBS` */
  verb: string;
  /** what it does it to, when known: a key of `ACTION_OBJECTS` */
  object?: string;
  /** where it goes, as it is (a site, a Telegram group's name, an address) */
  to?: string;
}

interface Word { en: string; ar: string; /** the Arabic with no object after it, where it differs (`رد على` → `رد`) */ arAlone?: string }

/** The verbs, as nouns of action in Arabic ("إرسال", "حذف") so an object can follow ("إرسال رسالة"). */
export const ACTION_VERBS: Record<string, Word> = {
  send: { en: 'send', ar: 'إرسال' },
  reply: { en: 'reply to', ar: 'الرد على', arAlone: 'رد' },
  forward: { en: 'forward', ar: 'إعادة توجيه' },
  invite: { en: 'invite', ar: 'دعوة' },
  share: { en: 'share', ar: 'مشاركة' },
  post: { en: 'post', ar: 'نشر' },
  repost: { en: 'repost', ar: 'إعادة نشر' },
  comment: { en: 'comment on', ar: 'التعليق على', arAlone: 'تعليق' },
  publish: { en: 'publish', ar: 'نشر' },
  push: { en: 'push', ar: 'رفع' },
  upload: { en: 'upload', ar: 'رفع' },
  merge: { en: 'merge', ar: 'دمج' },
  review: { en: 'review', ar: 'مراجعة' },
  close: { en: 'close', ar: 'إغلاق' },
  create: { en: 'create', ar: 'إنشاء' },
  add: { en: 'add', ar: 'إضافة' },
  submit: { en: 'submit', ar: 'تقديم' },
  pay: { en: 'pay', ar: 'دفع' },
  charge: { en: 'charge', ar: 'تحصيل', arAlone: 'تحصيل مبلغ' },
  payout: { en: 'pay out', ar: 'صرف', arAlone: 'صرف مبلغ' },
  refund: { en: 'refund', ar: 'استرداد', arAlone: 'استرداد مبلغ' },
  transfer: { en: 'transfer', ar: 'تحويل', arAlone: 'تحويل مبلغ' },
  buy: { en: 'buy', ar: 'شراء' },
  delete: { en: 'delete', ar: 'حذف' },
  edit: { en: 'edit', ar: 'تعديل' },
  click: { en: 'click', ar: 'الضغط على', arAlone: 'ضغط' },
};

/** The things acted on, indefinite in Arabic ("رسالة", not "الرسالة"): the action is about one, not a known one. */
export const ACTION_OBJECTS: Record<string, Word> = {
  email: { en: 'email', ar: 'بريد إلكتروني' },
  message: { en: 'message', ar: 'رسالة' },
  sms: { en: 'text message', ar: 'رسالة نصية' },
  voice: { en: 'voice message', ar: 'رسالة صوتية' },
  chat: { en: 'chat', ar: 'محادثة' },
  post: { en: 'post', ar: 'منشور' },
  tweet: { en: 'tweet', ar: 'تغريدة' },
  comment: { en: 'comment', ar: 'تعليق' },
  reply: { en: 'reply', ar: 'رد' },
  status: { en: 'status', ar: 'حالة' },
  draft: { en: 'draft', ar: 'مسودة' },
  payment: { en: 'payment', ar: 'دفعة' },
  charge: { en: 'charge', ar: 'رسوم' },
  payout: { en: 'payout', ar: 'دفعة' },
  transfer: { en: 'transfer', ar: 'حوالة' },
  refund: { en: 'refund', ar: 'مبلغ مسترد' },
  order: { en: 'order', ar: 'طلب شراء' },
  invoice: { en: 'invoice', ar: 'فاتورة' },
  file: { en: 'file', ar: 'ملف' },
  folder: { en: 'folder', ar: 'مجلد' },
  photo: { en: 'photo', ar: 'صورة' },
  document: { en: 'document', ar: 'مستند' },
  event: { en: 'event', ar: 'موعد' },
  contact: { en: 'contact', ar: 'جهة اتصال' },
  user: { en: 'member', ar: 'عضو' },
  channel: { en: 'channel', ar: 'قناة' },
  page: { en: 'page', ar: 'صفحة' },
  record: { en: 'record', ar: 'سجل' },
  task: { en: 'task', ar: 'مهمة' },
  note: { en: 'note', ar: 'ملاحظة' },
  issue: { en: 'issue', ar: 'بلاغ' },
  pullRequest: { en: 'pull request', ar: 'طلب دمج' },
  repo: { en: 'repository', ar: 'مستودع' },
  release: { en: 'release', ar: 'إصدار' },
  package: { en: 'package', ar: 'حزمة' },
  commits: { en: 'commits', ar: 'التعديلات' },
  request: { en: 'request', ar: 'طلب' },
  button: { en: 'button', ar: 'زر' },
};

// Unicode's first-strong isolate: a Latin app name, a site or a group's name keeps its own order inside Arabic text
// (`<bdi>` as plain text, since the cards and the phone show these as plain strings)
const FSI = '⁨';
const PDI = '⁩';

/** An action as a person reads it: `Gmail · send email`, and in Arabic `Gmail · إرسال بريد إلكتروني`. */
export function actionLabel(a: OutwardAction, lang: ActionLang = 'en'): string {
  const verb = ACTION_VERBS[a.verb];
  const object = a.object ? ACTION_OBJECTS[a.object] : undefined;
  if (lang === 'ar') {
    const what = verb ? (object ? `${verb.ar} ${object.ar}` : verb.arAlone ?? verb.ar) : object?.ar ?? '';
    const to = a.to ? ` (${FSI}${a.to}${PDI})` : '';
    return `${FSI}${a.app}${PDI}${what ? ` · ${what}` : ''}${to}`;
  }
  const what = [verb?.en ?? a.verb, object?.en].filter(Boolean).join(' ');
  return `${a.app}${what ? ` · ${what}` : ''}${a.to ? ` (${a.to})` : ''}`;
}
