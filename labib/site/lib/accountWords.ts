/**
 * What the subscriber's page (components/pages/AccountPortal.tsx) says, in both languages, and how it names what the
 * server answers: a computer's state, a plan, a payment. test/accountWords.test.ts holds the two languages together.
 */
import { t, type Key, type Lang } from './strings';

export type AccountPart = 'overview' | 'plan' | 'billing' | 'support' | 'profile';
export type Tone = 'ok' | 'wait' | 'bad' | 'off';

const AR = {
  title: 'الحساب',
  parts: 'أقسام الحساب',
  overview: 'الملخص',
  plan: 'الباقة',
  billing: 'المدفوعات',
  profile: 'بيانات الحساب',
  signOut: 'تسجيل الخروج',
  opening: 'يجري فتح الحساب…',
  failed: 'تعذّر فتح الحساب. أعد المحاولة بعد قليل.',
  retry: 'إعادة المحاولة',

  computer: 'الكمبيوتر السحابي',
  open: 'فتح لبيب',
  start: 'تشغيل',
  storage: 'التخزين',
  atOnce: 'الوكلاء',
  none: 'يعمل عليه الوكلاء بعد إغلاق كمبيوترك. يُنشأ مع الاشتراك في باقة.',
  plans: 'عرض الباقات',
  download: 'تنزيل لبيب',

  photos: 'الصور',
  photosOf: 'متبقية من {total}',
  photosLeft: 'الصور المتبقية: {left} من {total}',
  voiceLeft: 'الوقت المتبقي: {left} من {total}',
  extras: 'الصور ودقائق الصوت',
  extrasLine: 'ما يُشترى يُضاف إلى رصيد الباقة، ولا تنتهي صلاحيته.',
  buyPhotos: 'شراء {n} صورة · {price}',
  buyVoice: 'شراء ساعة · {price}',
  buyMore: 'شراء المزيد',
  renewsLeft: 'يتجدد رصيد الباقة في {date}.',
  voice: 'المحادثة الصوتية',
  voiceOf: 'متبقية من {total}',
  voiceRenews: 'يتجدد رصيد الباقة في {date}.',
  teams: 'الفِرق',
  noTeams: 'لا توجد فِرق. يُنشأ الفريق من إعدادات الباقة في لبيب.',
  noPlan: 'مجاني',
  noPlanLine: 'يعمل لبيب على كمبيوترك.',
  renews: 'تتجدد في {date}.',
  ends: 'تنتهي في {date}.',
  trial: 'تجربة مجانية حتى {date}.',
  due: 'التجديد لم يُدفع.',
  free: 'باقة مجانية.',
  change: 'تغيير الباقة',
  planDetails: 'تفاصيل الباقة',

  care: 'صيانة الكمبيوتر',
  update: 'التحديث',
  updateLine: 'ينقل الكمبيوتر إلى أحدث إصدار، وتبقى البيانات كما هي.',
  updated: 'على أحدث إصدار',
  updateGo: 'تحديث',
  updateAsk: 'تحديث الكمبيوتر؟',
  recover: 'الاستعادة',
  recoverLine: 'لكمبيوتر عالق أو لا يستجيب. تُحفظ الملفات، ثم يُعاد بناء الكمبيوتر وتعود إليه.',
  recoverGo: 'استعادة',
  recoverAsk: 'استعادة الكمبيوتر؟',
  pauses: 'يستغرق ذلك بضع دقائق يتوقف خلالها الوكلاء.',
  repairing: 'تجري صيانة الكمبيوتر الآن. يعود الوكلاء إلى العمل بعد دقائق.',
  repairSent: 'بدأت صيانة الكمبيوتر.',
  startSent: 'بدأ تشغيل الكمبيوتر.',
  copies: 'النسخ الاحتياطية',
  copiesLine: 'تُحفظ نسخة كل ليلة، وتبقى آخر 7 نسخ.',
  copiesGo: 'عرض',
  copiesHide: 'إخفاء',
  noCopies: 'لا توجد نسخ احتياطية. تُحفظ الأولى الليلة.',
  nightly: 'نسخة ليلية',
  manual: 'نسخة عند الطلب',
  cancel: 'إلغاء',

  teamComputers: 'كمبيوترات الفِرق',
  teamName: 'الفريق',

  current: 'باقتك الحالية',
  freeNow: 'يعمل لبيب على كمبيوترك مجانا. الكمبيوتر السحابي يأتي مع أي باقة مدفوعة.',
  payOwed: 'دفع المبلغ المستحق',
  owedLine: 'لم يُدفع التجديد. بعد الدفع تستمر الباقة كما كانت.',
  billed: 'الدفع',
  price: 'السعر',
  offerPrice: 'سعر العرض',
  offerOnce: '{price} لشهر واحد فقط، ثم {regular} شهريا',
  renewsOn: 'التجديد',
  endsOn: 'الانتهاء',
  scheduled: 'تتغير الباقة إلى «{plan}» في {date}.',
  freeHelp: 'الباقة مجانية، ولا يوجد ما يُدفع أو يُلغى. لتغييرها: {support}',
  cancelRenewal: 'إلغاء التجديد التلقائي',
  keepPlan: 'استمرار التجديد التلقائي',
  cancelLine: 'بعد الإلغاء يستمر الكمبيوتر والباقة حتى نهاية المدة المدفوعة.',
  cancelOwed: 'بعد الإلغاء لا يُخصم مبلغ من البطاقة، ويستمر الكمبيوتر والباقة حتى {date}.',
  cancelled: 'أُلغي التجديد التلقائي.',
  kept: 'عاد التجديد التلقائي.',
  choose: 'الباقات الفردية',
  monthly: 'شهري',
  yearly: 'سنوي',
  yearlyGift: 'شهران مجانا',
  yours: 'باقتك',
  subscribe: 'اشتراك',
  switchTo: 'اختيار',
  confirmTitle: 'الانتقال إلى باقة «{plan}»',
  confirmGo: 'تأكيد التغيير',
  payNow: 'المبلغ المستحق الآن: {price}.',
  payNothing: 'لا يوجد مبلغ مستحق الآن.',
  payFrom: 'يبدأ التغيير في {date}.',
  payThen: 'سعر الباقة بعد ذلك: {price}.',
  changed: 'تغيّرت الباقة.',
  changeSet: 'سُجّل تغيير الباقة، ويبدأ في موعده.',
  checkout: 'فُتحت صفحة الدفع في تبويب جديد.',
  compare: 'مقارنة الباقات',

  noPayments: 'لا توجد مدفوعات. تظهر هنا بعد أول دفعة.',
  date: 'التاريخ',
  what: 'الوصف',
  amount: 'المبلغ',
  status: 'الحالة',
  order: 'رقم الطلب',
  refunded: 'استُرجع {price}',

  name: 'الاسم الكامل',
  email: 'البريد الإلكتروني',
  phone: 'رقم الجوال (اختياري)',
  save: 'حفظ التغييرات',
  saved: 'حُفظت التغييرات.',

  invoice: 'الفاتورة {n}',

  support: 'الدعم',
  reportNew: 'بلاغ جديد',
  reportLine: 'اكتب ما حدث، ومتى حدث. لا تكتب كلمة مرور أو رقم بطاقة. ويمكن أيضا مراسلة {support}.',
  reportKind: 'النوع',
  reportText: 'ما الذي حدث؟',
  reportGo: 'إرسال البلاغ',
  reportSent: 'وصل البلاغ، ورقمه {ref}. يصل الرد إلى بريدك ويظهر هنا.',
  reportsMine: 'البلاغات السابقة',
  reportYou: 'رسالتك',
  reportUs: 'فريق لبيب',
  reportAdd: 'إضافة إلى البلاغ',
  reportAddGo: 'إرسال',
  reportAdded: 'أُضيفت رسالتك إلى البلاغ.',

  emailChange: 'تغيير البريد',
  emailChangeLine: 'نرسل رمزا إلى {email} للتأكد أنك صاحب الحساب.',
  emailCodeGo: 'إرسال الرمز',
  emailCodeSent: 'اكتب الرمز الذي وصل إلى {email}، والبريد الجديد.',
  emailNew: 'البريد الجديد',
  emailCode: 'الرمز (6 أرقام)',
  emailLinkGo: 'إرسال رابط التأكيد',
  emailLinkSent: 'أُرسل رابط التأكيد إلى {email}. يتغير البريد بعد فتح الرابط، ويجب تسجيل الدخول بعدها من جديد.',

  codeTitle: 'لديك كود خصم؟',
  codeLabel: 'كود الخصم',
  codeGo: 'تطبيق الكود',
  codeDone: 'قُبل الكود. سعر باقة أساسي بالدفع الشهري: {price}، وعدد الأشهر بهذا السعر: {n}. اختر الباقة للمتابعة.',
};

const EN: Record<keyof typeof AR, string> = {
  title: 'Account',
  parts: 'Account sections',
  overview: 'Overview',
  plan: 'Plan',
  billing: 'Payments',
  profile: 'Account details',
  signOut: 'Sign out',
  opening: 'Opening your account…',
  failed: 'Couldn’t open your account. Try again in a moment.',
  retry: 'Try again',

  computer: 'Cloud computer',
  open: 'Open Labib',
  start: 'Start',
  storage: 'Storage',
  atOnce: 'Agents',
  none: 'Agents keep working on it after you close your own computer. It’s set up when you subscribe to a plan.',
  plans: 'See plans',
  download: 'Download Labib',

  photos: 'Photos',
  photosOf: 'left of {total}',
  photosLeft: 'Photos left: {left} of {total}',
  voiceLeft: 'Time left: {left} of {total}',
  extras: 'Photos and voice minutes',
  extrasLine: 'What you buy is added to what your plan gives, and never expires.',
  buyPhotos: 'Buy {n} photos · {price}',
  buyVoice: 'Buy an hour · {price}',
  buyMore: 'Buy more',
  renewsLeft: 'The plan’s count starts again on {date}.',
  voice: 'Voice',
  voiceOf: 'left of {total}',
  voiceRenews: 'The plan’s hours start again on {date}.',
  teams: 'Teams',
  noTeams: 'No teams. You create one in Labib, from the plan settings.',
  noPlan: 'Free',
  noPlanLine: 'Labib runs on your own computer.',
  renews: 'Renews on {date}.',
  ends: 'Ends on {date}.',
  trial: 'Free trial until {date}.',
  due: 'The renewal wasn’t paid.',
  free: 'Free plan.',
  change: 'Change plan',
  planDetails: 'Plan details',

  care: 'Computer maintenance',
  update: 'Update',
  updateLine: 'Moves the computer to the newest version. Your data stays as it is.',
  updated: 'On the newest version',
  updateGo: 'Update',
  updateAsk: 'Update the computer?',
  recover: 'Recover',
  recoverLine: 'For a computer that’s stuck or won’t answer. Saves the files, rebuilds the computer, then puts them back.',
  recoverGo: 'Recover',
  recoverAsk: 'Recover the computer?',
  pauses: 'This takes a few minutes, and agents are paused meanwhile.',
  repairing: 'The computer is being maintained. Agents go back to work in a few minutes.',
  repairSent: 'Maintenance has started.',
  startSent: 'The computer is starting.',
  copies: 'Backups',
  copiesLine: 'A copy is saved every night, and the last 7 are kept.',
  copiesGo: 'Show',
  copiesHide: 'Hide',
  noCopies: 'No backups yet. The first is saved tonight.',
  nightly: 'Nightly copy',
  manual: 'Saved on demand',
  cancel: 'Cancel',

  teamComputers: 'Team computers',
  teamName: 'Team',

  current: 'Your current plan',
  freeNow: 'Labib runs on your own computer for free. A cloud computer comes with any paid plan.',
  payOwed: 'Pay what is due',
  owedLine: 'The renewal wasn’t paid. Once it is, the plan goes on as before.',
  billed: 'Billing',
  price: 'Price',
  offerPrice: 'Offer price',
  offerOnce: '{price} for one month only, then {regular} a month',
  renewsOn: 'Renewal',
  endsOn: 'End',
  scheduled: 'The plan changes to {plan} on {date}.',
  freeHelp: 'Your plan is free, so there’s nothing to pay or cancel. To change it: {support}',
  cancelRenewal: 'Cancel auto-renewal',
  keepPlan: 'Resume auto-renewal',
  cancelLine: 'After you cancel, the computer and the plan work until the end of the time you paid for.',
  cancelOwed: 'After you cancel, your card isn’t charged again. The computer and the plan work until {date}.',
  cancelled: 'Auto-renewal is cancelled.',
  kept: 'Auto-renewal is back on.',
  choose: 'Personal plans',
  monthly: 'Monthly',
  yearly: 'Yearly',
  yearlyGift: '2 months free',
  yours: 'Your plan',
  subscribe: 'Subscribe',
  switchTo: 'Choose',
  confirmTitle: 'Change to the {plan} plan',
  confirmGo: 'Confirm change',
  payNow: 'Due now: {price}.',
  payNothing: 'Nothing is due now.',
  payFrom: 'The change starts on {date}.',
  payThen: 'The plan’s price after that: {price}.',
  changed: 'The plan was changed.',
  changeSet: 'The change is saved and starts on its date.',
  checkout: 'The payment page opened in a new tab.',
  compare: 'Compare plans',

  noPayments: 'No payments yet. They show here after the first one.',
  date: 'Date',
  what: 'Description',
  amount: 'Amount',
  status: 'Status',
  order: 'Order',
  refunded: '{price} refunded',

  name: 'Full name',
  email: 'Email address',
  phone: 'Mobile number (optional)',
  save: 'Save changes',
  saved: 'Your changes were saved.',

  invoice: 'Invoice {n}',

  support: 'Support',
  reportNew: 'New report',
  reportLine: 'Say what happened, and when. Leave out passwords and card numbers. You can also write to {support}.',
  reportKind: 'About',
  reportText: 'What happened?',
  reportGo: 'Send the report',
  reportSent: 'We got your report. Its number is {ref}. The answer comes to your email and shows here.',
  reportsMine: 'Earlier reports',
  reportYou: 'You',
  reportUs: 'The Labib team',
  reportAdd: 'Add to this report',
  reportAddGo: 'Send',
  reportAdded: 'Your message was added.',

  emailChange: 'Change your email',
  emailChangeLine: 'We send a code to {email} to make sure the account is yours.',
  emailCodeGo: 'Send the code',
  emailCodeSent: 'Type the code sent to {email}, and your new email.',
  emailNew: 'New email',
  emailCode: 'Code (6 digits)',
  emailLinkGo: 'Send the link',
  emailLinkSent: 'A link was sent to {email}. Your email changes once you open it, and you then sign in again.',

  codeTitle: 'Have a discount code?',
  codeLabel: 'Discount code',
  codeGo: 'Use the code',
  codeDone: 'The code works. Starter, paid monthly, costs {price} a month. Months at this price: {n}. Pick the plan to go on.',
};

export const ACCOUNT_WORDS = { ar: AR, en: EN } satisfies Record<Lang, Record<keyof typeof AR, string>>;
export type AccountWord = keyof typeof AR;

/** a line with its {params} filled in */
export function say(lang: Lang, key: AccountWord, params: Record<string, string> = {}): string {
  return ACCOUNT_WORDS[lang][key].replace(/\{(\w+)\}/g, (all, k: string) => params[k] ?? all);
}

type Named = [ar: string, en: string, tone: Tone];

/** what a report to support is about, and where it stands (labib/server/src/ops/kinds.ts, `ticket`) */
export const REPORT_KINDS = ['problem', 'complaint', 'billing', 'account', 'suggestion', 'abuse'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
const KIND: Record<ReportKind, [string, string]> = {
  problem: ['مشكلة تقنية', 'A technical problem'], complaint: ['شكوى', 'A complaint'], billing: ['الدفع والباقة', 'Payment or plan'],
  account: ['الحساب والدخول', 'Account or signing in'], suggestion: ['اقتراح', 'A suggestion'], abuse: ['إساءة استخدام', 'Abuse of Labib'],
};
export const reportKind = (k: ReportKind, lang: Lang): string => KIND[k][lang === 'ar' ? 0 : 1];
const REPORT: Record<string, Named> = { open: ['وصل البلاغ', 'With us', 'wait'], waiting: ['بانتظار ردك', 'Waiting for you', 'ok'], solved: ['مغلق', 'Closed', 'off'] };
export const reportState = (id: string, lang: Lang): { words: string; tone: Tone } => name(REPORT, id, lang);

/**
 * A computer as its owner sees it. One that is resting is ready like one at work: it answers by itself the moment an
 * agent, a routine or its owner needs it, so both read as active (the owner's call, 2026-12-27).
 */
const COMPUTER: Record<string, Named> = {
  running: ['مفعّل', 'Active', 'ok'],
  asleep: ['مفعّل', 'Active', 'ok'],
  waking: ['مفعّل', 'Active', 'ok'],
  stopped: ['متوقف', 'Stopped', 'off'],
  provisioning: ['يجري التجهيز', 'Being set up', 'wait'],
  'on-hold': ['معلّق', 'On hold', 'bad'],
  'export-only': ['متاح لنسخ الملفات فقط', 'Open for copying files only', 'wait'],
  suspended: ['موقوف', 'Suspended', 'bad'],
  failed: ['تعذّر التجهيز', 'Setup didn’t finish', 'bad'],
  none: ['غير مفعّل', 'Not active', 'off'],
};
const PLAN: Record<string, Named> = {
  active: ['فعّالة', 'Active', 'ok'],
  cancelling: ['تنتهي بنهاية المدة', 'Ends with the period', 'wait'],
  pending: ['بانتظار الدفع', 'Waiting for payment', 'wait'],
  paused: ['متوقفة', 'Paused', 'off'],
  past_due: ['متأخرة الدفع', 'Past due', 'bad'],
  on_hold: ['معلّقة', 'On hold', 'bad'],
  cancelled: ['ملغاة', 'Cancelled', 'off'],
  failed: ['لم يكتمل الدفع', 'Payment didn’t finish', 'bad'],
  expired: ['منتهية', 'Ended', 'off'],
};
const PAYMENT: Record<string, Named> = {
  approved: ['مدفوع', 'Paid', 'ok'],
  pending: ['قيد التأكيد', 'Being confirmed', 'wait'],
  declined: ['مرفوض', 'Declined', 'bad'],
};
const PURPOSE: Record<string, [string, string]> = {
  checkout: ['اشتراك جديد', 'New subscription'],
  renewal: ['تجديد', 'Renewal'],
  upgrade: ['ترقية', 'Upgrade'],
  voice_hour: ['ساعة صوت إضافية', 'Extra voice hour'],
  photo_pack: ['صور إضافية', 'Extra photos'],
};

const name = (table: Record<string, Named>, id: string, lang: Lang): { words: string; tone: Tone } => {
  const n = table[id];
  return n ? { words: n[lang === 'ar' ? 0 : 1], tone: n[2] } : { words: id, tone: 'off' };
};
export const computerState = (id: string | undefined, lang: Lang) => name(COMPUTER, id && id !== 'deleted' ? id : 'none', lang);
export const planState = (id: string, lang: Lang) => name(PLAN, id, lang);
export const paymentState = (id: string, lang: Lang) => name(PAYMENT, id, lang);
export const purposeName = (id: string, lang: Lang): string => PURPOSE[id]?.[lang === 'ar' ? 0 : 1] ?? id;

const PLANS = ['starter', 'pro', 'max', 'ultra', 'team', 'business', 'scale'];
/** a plan's name as the plans page says it */
export const planName = (id: string, lang: Lang): string => (PLANS.includes(id) ? t(lang, `plan.${id}` as Key) : id);

/** a length of speech, short enough for a tile: "10 h 15 min" */
export function voiceLength(seconds: number, lang: Lang): string {
  const all = Math.max(0, Math.round(seconds / 60));
  const [h, m] = [Math.floor(all / 60), all % 60];
  const [hour, min] = lang === 'ar' ? ['س', 'د'] : ['h', 'min'];
  return [h ? `${h} ${hour}` : '', m || !h ? `${m} ${min}` : ''].filter(Boolean).join(' ');
}

export interface VoiceAllowance {
  /** the server speaks replies now (false: no hour is sold either) */
  available?: boolean;
  extraHour?: { amount: number };
  remainingSeconds: number;
  free?: { seconds: number; usedSeconds: number };
  plan?: { seconds: number; usedSeconds: number; renewsAt: number };
  bought?: { seconds: number; usedSeconds: number };
}
export interface PhotoAllowance {
  available: boolean;
  remaining: number;
  free: { photos: number; used: number };
  plan?: { photos: number; used: number; renewsAt: number };
  bought: { photos: number; used: number };
  pack: { photos: number; price: { amount: number } };
}
/** the photos left and what they are left of */
export function photosLeft(p: PhotoAllowance): { left: number; total: number; share: number } {
  const left = Math.max(0, p.remaining);
  const total = Math.max(left, p.free.photos + (p.plan?.photos ?? 0) + p.bought.photos);
  return { left, total, share: total > 0 ? left / total : 0 };
}
/** what is left to speak and what it is left of */
export function voiceLeft(v: VoiceAllowance): { left: number; total: number; share: number } {
  const total = [v.free, v.plan, v.bought].reduce((n, x) => n + (x?.seconds ?? 0), 0);
  const left = Math.max(0, v.remainingSeconds);
  return { left, total: Math.max(total, left), share: total > 0 ? Math.min(1, left / Math.max(total, left)) : 0 };
}
