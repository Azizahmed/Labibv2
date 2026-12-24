import { markSvg } from '@labib/brand';
import type { PanelRole } from '../config';
import type { PanelAuditRow } from '../db/tables';
import { esc, type Lang } from '../http/pages';
import { PLANS } from '../plans';
import type { ComputerCell, CustomerLine, HostLine, Overview, PanelService, PaymentLine, PlanCell, RefusalKey, TeamLine } from './service';

/**
 * The operator panel's pages: plain HTML made on the server, in Arabic and English, laid out with logical properties so
 * one stylesheet serves both directions. No framework, no script at all (every action is a form), nothing fetched from
 * anywhere; every value escaped. Each word a person sees is in `P`, in both languages.
 */
const P = {
  title: { ar: 'لوحة لبيب', en: 'Labib panel' },
  navOverview: { ar: 'نظرة عامة', en: 'Overview' },
  navCustomers: { ar: 'العملاء', en: 'Customers' },
  navTeams: { ar: 'الفِرق', en: 'Teams' },
  navPayments: { ar: 'المدفوعات', en: 'Payments' },
  navServers: { ar: 'الخوادم', en: 'Servers' },
  navAudit: { ar: 'سجل الإجراءات', en: 'Audit log' },
  signOut: { ar: 'خروج من اللوحة', en: 'Leave the panel' },
  otherLang: { ar: 'English', en: 'العربية' },
  roleOwner: { ar: 'المالك', en: 'Owner' },
  roleViewer: { ar: 'اطّلاع فقط', en: 'View only' },
  // the first step: customers sign in without a password (http/pages.ts), an operator with one
  signInTitle: { ar: 'دخول لوحة لبيب', en: 'Sign in to the Labib panel' },
  signInEmail: { ar: 'البريد الإلكتروني', en: 'Email' },
  signInPassword: { ar: 'كلمة المرور', en: 'Password' },
  signInGo: { ar: 'التالي', en: 'Next' },
  signInWrong: { ar: 'البريد أو كلمة المرور غير صحيحة.', en: 'That email or password isn’t right.' },
  signInRate: { ar: 'محاولات كثيرة. انتظر قليلا ثم جرّب.', en: 'Too many tries. Wait a little, then try again.' },
  signInForgot: { ar: 'نسيت كلمة المرور؟ عيّن واحدة جديدة من لوحة الإدارة في الموقع: {url}', en: 'Forgot the password? Set a new one from the admin page on the website: {url}' },
  // the second step
  codeTitle: { ar: 'الخطوة الثانية', en: 'Second step' },
  codeLead: { ar: 'أدخل الرمز المكوّن من 6 أرقام من تطبيق المصادقة.', en: 'Enter the 6-digit code from your authenticator app.' },
  codeLabel: { ar: 'رمز المصادقة', en: 'Authenticator code' },
  codeGo: { ar: 'دخول', en: 'Continue' },
  codeNotEnrolled: { ar: 'لا يوجد تطبيق مصادقة مسجّل لهذا الحساب بعد. يُسجَّل بأمر panel-enrol على الخادم.', en: 'No authenticator is enrolled for this account yet. It is enrolled with the panel-enrol command on the server.' },
  signedInAs: { ar: 'دخلت بحساب', en: 'Signed in as' },
  // overview
  customers: { ar: 'العملاء', en: 'Customers' },
  newIn30: { ar: 'جدد في آخر 30 يوما: {n}', en: 'New in the last 30 days: {n}' },
  paying: { ar: 'العملاء الدافعون', en: 'Paying customers' },
  payingNote: { ar: 'في التجربة: {trials} · متأخرو الدفع: {due} · باقات مجانية: {free}', en: 'On trial: {trials} · Payment overdue: {due} · Free plans: {free}' },
  monthly: { ar: 'الدخل الشهري', en: 'Monthly income' },
  monthlyNote: { ar: 'شامل الضريبة. بدون الضريبة: {net}', en: 'VAT included. Without VAT: {net}' },
  received: { ar: 'المحصَّل في آخر 30 يوما', en: 'Received in the last 30 days' },
  receivedNote: { ar: 'المدفوعات المقبولة ناقص المسترد', en: 'Approved payments less refunds' },
  teams: { ar: 'الفِرق', en: 'Teams' },
  computers: { ar: 'أجهزة الكمبيوتر السحابية', en: 'Cloud computers' },
  computersNote: { ar: 'تعمل الآن: {n}', en: 'Running now: {n}' },
  suspendedCount: { ar: 'الحسابات الموقوفة', en: 'Suspended accounts' },
  privacy: { ar: 'هذه اللوحة لا تعرض المحادثات ولا ذاكرة الوكلاء ولا الأسرار: الخادم لا يحفظها أصلا.', en: 'This panel never shows chats, agent memory or secrets: the server does not keep them.' },
  // tables
  email: { ar: 'البريد الإلكتروني', en: 'Email' },
  name: { ar: 'الاسم', en: 'Name' },
  plan: { ar: 'الباقة', en: 'Plan' },
  status: { ar: 'الحالة', en: 'Status' },
  joined: { ar: 'تاريخ التسجيل', en: 'Joined' },
  created: { ar: 'تاريخ الإنشاء', en: 'Created' },
  members: { ar: 'الأعضاء', en: 'Members' },
  search: { ar: 'ابحث بالبريد أو الاسم', en: 'Search by email or name' },
  searchGo: { ar: 'بحث', en: 'Search' },
  none: { ar: 'لا شيء هنا بعد.', en: 'Nothing here yet.' },
  moreRows: { ar: 'تظهر أحدث 100 فقط. استخدم البحث للوصول إلى غيرها.', en: 'Only the newest 100 are shown. Search to reach the rest.' },
  noPlan: { ar: 'بلا باقة', en: 'No plan' },
  monthlyWord: { ar: 'شهري', en: 'monthly' },
  yearlyWord: { ar: 'سنوي', en: 'yearly' },
  seats: { ar: '{n} مقاعد', en: '{n} seats' },
  renews: { ar: 'تتجدد أو تنتهي في', en: 'Renews or ends on' },
  perMonth: { ar: 'في الشهر', en: 'a month' },
  freeWord: { ar: 'مجانية من المالك', en: 'free, given by the owner' },
  offerWord: { ar: 'عرض ما قبل الإطلاق', en: 'pre-launch offer' },
  // customer
  customer: { ar: 'العميل', en: 'Customer' },
  phone: { ar: 'الجوال', en: 'Mobile' },
  language: { ar: 'اللغة', en: 'Language' },
  timeZone: { ar: 'المنطقة الزمنية', en: 'Time zone' },
  devices: { ar: 'الجلسات المفتوحة', en: 'Open sessions' },
  emailVerified: { ar: 'البريد موثّق', en: 'Email verified' },
  yes: { ar: 'نعم', en: 'Yes' },
  no: { ar: 'لا', en: 'No' },
  id: { ar: 'المعرّف', en: 'ID' },
  computer: { ar: 'الكمبيوتر السحابي', en: 'Cloud computer' },
  noComputer: { ar: 'لا يوجد كمبيوتر سحابي.', en: 'No cloud computer.' },
  size: { ar: 'الحجم', en: 'Size' },
  sizeValue: { ar: '{cpu} أنوية · {mem} غ.ب ذاكرة · {disk} غ.ب تخزين', en: '{cpu} CPU · {mem} GB memory · {disk} GB disk' },
  server: { ar: 'الخادم', en: 'Server' },
  lastActive: { ar: 'آخر نشاط', en: 'Last active' },
  inTeams: { ar: 'فِرقه', en: 'Teams' },
  role: { ar: 'الدور', en: 'Role' },
  roleAdmin: { ar: 'مشرف', en: 'Admin' },
  roleMember: { ar: 'عضو', en: 'Member' },
  since: { ar: 'منذ', en: 'Since' },
  history: { ar: 'ما فُعل بهذا الحساب من اللوحة', en: 'What was done to this account from the panel' },
  suspendTitle: { ar: 'إيقاف الحساب', en: 'Suspend the account' },
  suspendLead: { ar: 'لن يستطيع العميل الدخول ولا استخدام جلساته حتى ترفع الإيقاف. لا يُحذف شيء، ولا يُمَسّ كمبيوتره: يتوقف وحده حين لا يتصل به أحد.', en: 'The customer can’t sign in or use their sessions until you lift it. Nothing is deleted and their computer isn’t touched: it pauses by itself once nobody is connected.' },
  unsuspendTitle: { ar: 'رفع الإيقاف', en: 'Lift the suspension' },
  unsuspendLead: { ar: 'يعود العميل إلى الدخول واستخدام حسابه.', en: 'The customer can sign in and use their account again.' },
  reason: { ar: 'السبب (يُحفظ في سجل الإجراءات)', en: 'Reason (kept in the audit log)' },
  confirmEmail: { ar: 'للتأكيد اكتب بريد العميل', en: 'To confirm, type the customer’s email' },
  suspendGo: { ar: 'أوقف الحساب', en: 'Suspend the account' },
  unsuspendGo: { ar: 'ارفع الإيقاف', en: 'Lift the suspension' },
  operatorAccount: { ar: 'هذا حساب مشغّل للّوحة؛ لا يُوقَف منها.', en: 'This is a panel operator’s account; it can’t be suspended from here.' },
  viewOnly: { ar: 'دورك للاطّلاع فقط.', en: 'Your role is view only.' },
  // team
  team: { ar: 'الفريق', en: 'Team' },
  archived: { ar: 'مؤرشف', en: 'Archived' },
  logins: { ar: 'حسابات الخدمات', en: 'Service logins' },
  loginsOwn: { ar: 'لكل عضو حساباته', en: 'Each member’s own' },
  loginsShared: { ar: 'مشتركة للفريق', en: 'Shared by the team' },
  openInvites: { ar: 'دعوات مفتوحة', en: 'Open invites' },
  // payments
  date: { ar: 'التاريخ', en: 'Date' },
  order: { ar: 'رقم الطلب', en: 'Order' },
  purpose: { ar: 'الغرض', en: 'For' },
  amount: { ar: 'المبلغ', en: 'Amount' },
  refunded: { ar: 'مستردّ: {amount}', en: 'Refunded: {amount}' },
  notApplied: { ar: 'مدفوع ولم يُنفَّذ', en: 'Paid, not delivered' },
  refundNote: { ar: 'الاسترداد يبقى بأمر refund على الخادم، وليس من هذه اللوحة.', en: 'Refunds stay on the server’s refund command, not in this panel.' },
  older: { ar: 'الأقدم', en: 'Older' },
  purposeCheckout: { ar: 'اشتراك جديد', en: 'New plan' },
  purposeRenewal: { ar: 'تجديد', en: 'Renewal' },
  purposeUpgrade: { ar: 'ترقية', en: 'Upgrade' },
  payPending: { ar: 'بانتظار الدفع', en: 'Pending' },
  payApproved: { ar: 'مقبول', en: 'Approved' },
  payDeclined: { ar: 'مرفوض', en: 'Declined' },
  // servers
  reachable: { ar: 'متصل', en: 'Reachable' },
  unreachable: { ar: 'لا يستجيب', en: 'Not answering' },
  running: { ar: 'تعمل', en: 'Running' },
  capacity: { ar: 'السعة', en: 'Capacity' },
  capacityValue: { ar: '{n} من {max}', en: '{n} of {max}' },
  freeMemory: { ar: 'الذاكرة المتاحة', en: 'Free memory' },
  gb: { ar: '{n} غ.ب', en: '{n} GB' },
  image: { ar: 'الصورة', en: 'Image' },
  imageMissing: { ar: 'غير موجودة على الخادم', en: 'missing on the server' },
  placed: { ar: 'في قاعدة البيانات', en: 'In the database' },
  noServers: { ar: 'لا توجد خوادم في إعدادات COMPUTE_HOSTS.', en: 'No servers are listed in COMPUTE_HOSTS.' },
  serversNote: { ar: 'إضافة خادم بأمر واحد، وتفريغه وإزالته، في الخطوة التالية.', en: 'Adding a server with one command, draining and removing it come in the next step.' },
  unknown: { ar: 'غير معروف', en: 'unknown' },
  // audit
  when: { ar: 'الوقت', en: 'When' },
  who: { ar: 'من', en: 'Who' },
  what: { ar: 'الإجراء', en: 'Action' },
  target: { ar: 'على', en: 'On' },
  from: { ar: 'العنوان', en: 'Address' },
  theServer: { ar: 'أمر على الخادم', en: 'A command on the server' },
  // refusals
  tooManyCodes: { ar: 'محاولات كثيرة. انتظر بضع دقائق ثم حاول.', en: 'Too many tries. Wait a few minutes, then try again.' },
  badCode: { ar: 'الرمز غير صحيح.', en: 'That code isn’t right.' },
  readOnly: { ar: 'دورك للاطّلاع فقط.', en: 'Your role is view only.' },
  noCustomer: { ar: 'لا يوجد عميل بهذا المعرّف.', en: 'There is no such customer.' },
  reasonNeeded: { ar: 'اكتب السبب (من 3 إلى 500 حرف).', en: 'Write the reason (3 to 500 characters).' },
  confirmMismatch: { ar: 'اكتب بريد العميل كما هو للتأكيد.', en: 'Type the customer’s email exactly to confirm.' },
  isOperator: { ar: 'هذا حساب مشغّل للّوحة؛ لا يُوقَف منها.', en: 'This is a panel operator’s account; it can’t be suspended from here.' },
  alreadySuspended: { ar: 'الحساب موقوف من قبل.', en: 'This account is suspended already.' },
  notSuspended: { ar: 'الحساب غير موقوف.', en: 'This account isn’t suspended.' },
  badForm: { ar: 'انتهت صلاحية هذه الصفحة. حدّثها ثم حاول.', en: 'This page went stale. Reload it and try again.' },
  notFound: { ar: 'لا توجد صفحة بهذا العنوان.', en: 'There is no such page.' },
  back: { ar: 'رجوع', en: 'Back' },
} satisfies Record<string, { ar: string; en: string }>;
export type PKey = keyof typeof P;
export const pt = (k: PKey, lang: Lang, v: Record<string, string | number> = {}): string => P[k][lang].replace(/\{(\w+)\}/g, (m, n: string) => (n in v ? String(v[n]) : m));
export const refusalText = (k: RefusalKey, lang: Lang): string => pt(k, lang);

const SUB_STATUS: Record<string, { ar: string; en: string }> = {
  pending: { ar: 'بانتظار الدفع', en: 'Awaiting payment' }, active: { ar: 'فعّالة', en: 'Active' }, past_due: { ar: 'متأخرة الدفع', en: 'Payment overdue' }, on_hold: { ar: 'معلّقة', en: 'On hold' },
  paused: { ar: 'متوقفة مؤقتا', en: 'Paused' }, cancelled: { ar: 'ملغاة', en: 'Cancelled' }, failed: { ar: 'فشل الدفع', en: 'Payment failed' }, expired: { ar: 'منتهية', en: 'Ended' },
  cancelling: { ar: 'تنتهي بنهاية الفترة', en: 'Ends at the period’s end' }, trial: { ar: 'في التجربة', en: 'On trial' }, suspended: { ar: 'موقوف', en: 'Suspended' }, deleted: { ar: 'محذوف', en: 'Deleted' },
};
const COMPUTER_STATE: Record<ComputerCell['state'], { ar: string; en: string }> = {
  provisioning: { ar: 'يُجهَّز', en: 'Setting up' }, running: { ar: 'يعمل', en: 'Running' }, asleep: { ar: 'نائم', en: 'Asleep' }, waking: { ar: 'يستيقظ', en: 'Waking' }, stopped: { ar: 'متوقف', en: 'Stopped' },
  'on-hold': { ar: 'معلّق', en: 'On hold' }, 'export-only': { ar: 'للتصدير فقط', en: 'Export only' }, suspended: { ar: 'موقوف', en: 'Suspended' }, failed: { ar: 'فشل التجهيز', en: 'Setup failed' }, deleted: { ar: 'محذوف', en: 'Deleted' },
};
const AUDIT_ACTION: Record<string, { ar: string; en: string }> = {
  sign_in: { ar: 'دخول إلى اللوحة', en: 'Signed in to the panel' }, 'sign_in.refused': { ar: 'رمز مصادقة مرفوض', en: 'Authenticator code refused' }, sign_out: { ar: 'خروج من اللوحة', en: 'Left the panel' },
  'customer.suspend': { ar: 'إيقاف حساب', en: 'Suspended an account' }, 'customer.unsuspend': { ar: 'رفع إيقاف حساب', en: 'Lifted a suspension' },
  'customer.delete': { ar: 'طلب حذف حساب', en: 'Asked for an account to be deleted' }, 'customer.delete_undo': { ar: 'إلغاء حذف حساب', en: 'Called off a deletion' },
  'customer.free': { ar: 'إعطاء باقة مجانية', en: 'Gave a free plan' }, 'customer.free_end': { ar: 'إنهاء باقة مجانية', en: 'Ended a free plan' },
  'operator.enrol': { ar: 'تسجيل تطبيق مصادقة', en: 'Enrolled an authenticator' }, 'operator.reenrol': { ar: 'استبدال تطبيق المصادقة', en: 'Replaced an authenticator' },
};
const pick = (m: Record<string, { ar: string; en: string }>, k: string, lang: Lang): string => m[k]?.[lang] ?? k;

/** money as Labib's customers see it: riyals with two decimals, Western digits in both languages */
export const money = (halalas: number, lang: Lang): string => {
  const n = (halalas / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return lang === 'ar' ? `${n} ر.س` : `SAR ${n}`;
};
const when = (ms: number, lang: Lang, time = false): string => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { dateStyle: 'medium', ...(time ? { timeStyle: 'short' } : {}), timeZone: 'Asia/Riyadh' }).format(ms);

const CSS = `
:root{--navy:#192732;--card:#22333f;--line:#3a4b57;--fg:#D9DCD9;--dim:#9aa7ae;--amber:#C88840;--gold:#E8B868;--ok:#7fc8a0;--bad:#ff9d8a}
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:var(--navy);color:var(--fg);font:15px/1.6 system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif}
a{color:var(--gold)}header{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem 1.25rem;padding:.75rem 1.5rem;background:#16212a;border-block-end:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:.6rem;font-weight:700;color:var(--gold);text-decoration:none}.mark{width:1.9rem;height:auto}
nav{display:flex;flex-wrap:wrap;gap:.25rem;flex:1}nav a{padding:.35rem .8rem;border-radius:.5rem;color:var(--fg);text-decoration:none}nav a[aria-current]{background:var(--card);color:var(--gold)}
.me{display:flex;align-items:center;gap:.75rem;font-size:.85rem;color:var(--dim)}.me form{margin:0}
main{max-width:72rem;margin-inline:auto;padding:1.5rem}main.narrow{max-width:26rem;margin-block-start:10vh;padding:2rem;background:var(--card);border-radius:1rem}
h1{margin:0 0 1rem;font-size:1.4rem;color:var(--gold)}h2{margin:2rem 0 .75rem;font-size:1.05rem}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(15rem,1fr));gap:1rem}.card{padding:1rem 1.25rem;background:var(--card);border-radius:.9rem;border:1px solid var(--line)}
.card .k{color:var(--dim);font-size:.9rem}.card .v{font-size:1.9rem;font-weight:700;line-height:1.3}.card .n{color:var(--dim);font-size:.82rem}
.wrap{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:.9rem}table{width:100%;border-collapse:collapse}
th,td{padding:.55rem .9rem;text-align:start;border-block-end:1px solid var(--line);vertical-align:top;white-space:nowrap}tr:last-child td{border-block-end:0}th{color:var(--dim);font-weight:600;font-size:.85rem}
td.num,th.num{text-align:end;font-variant-numeric:tabular-nums}.sub{display:block;color:var(--dim);font-size:.8rem}
.pill{display:inline-block;padding:.05rem .6rem;border-radius:1rem;border:1px solid var(--line);font-size:.82rem}.pill.ok{color:var(--ok);border-color:var(--ok)}.pill.bad{color:var(--bad);border-color:var(--bad)}.pill.warn{color:var(--gold);border-color:var(--amber)}
dl{display:grid;grid-template-columns:max-content 1fr;gap:.35rem 1.25rem;margin:0;padding:1rem 1.25rem;background:var(--card);border:1px solid var(--line);border-radius:.9rem}dt{color:var(--dim)}dd{margin:0}
label{display:block;margin:.9rem 0 .3rem}input{width:100%;max-width:26rem;padding:.6rem .8rem;border-radius:.5rem;border:1px solid var(--line);background:#16212a;color:var(--fg);font-size:1rem}
form.row{display:flex;gap:.5rem;margin-block-end:1rem}form.row input{flex:1}
button{padding:.6rem 1.1rem;border:0;border-radius:.5rem;background:var(--amber);color:#1a1209;font-size:.95rem;font-weight:600;cursor:pointer}button.plain{background:transparent;color:var(--fg);border:1px solid var(--line);padding:.3rem .8rem;font-weight:400}
button.danger{background:#b4503c;color:#fff}.box{padding:1rem 1.25rem;background:var(--card);border:1px solid var(--line);border-radius:.9rem}.box.danger{border-color:#b4503c}
.hint{color:var(--dim);font-size:.85rem}.err{color:var(--bad)}.foot{margin-block-start:2rem;color:var(--dim);font-size:.82rem}bdi.ltr,.ltr{direction:ltr;unicode-bidi:isolate}`;
const MARK = markSvg.replace(/<title>.*?<\/title>/, '').replace(/ role="img" aria-label="[^"]*"/, ' class="mark" aria-hidden="true" focusable="false"');
const FAVICON = `data:image/svg+xml,${encodeURIComponent(markSvg)}`;

export type Section = 'overview' | 'customers' | 'teams' | 'payments' | 'servers' | 'audit';
/** what every signed-in page needs: the language, the style nonce, who is looking and the form token */
export interface Frame { lang: Lang; nonce: string; email: string; role: PanelRole; csrf: string }

const doc = (lang: Lang, nonce: string, title: string, body: string): string =>
  `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex">
<title>${esc(title)}</title><link rel="icon" type="image/svg+xml" href="${FAVICON}"><style nonce="${nonce}">${CSS}</style></head><body>${body}</body></html>`;

const NAV: [Section, PKey, string][] = [['overview', 'navOverview', '/panel'], ['customers', 'navCustomers', '/panel/customers'], ['teams', 'navTeams', '/panel/teams'], ['payments', 'navPayments', '/panel/payments'], ['servers', 'navServers', '/panel/servers'], ['audit', 'navAudit', '/panel/audit']];
function shell(f: Frame, at: Section, heading: string, body: string): string {
  const other = f.lang === 'ar' ? 'en' : 'ar';
  return doc(f.lang, f.nonce, `${heading} · ${pt('title', f.lang)}`, `<header><a class="brand" href="/panel">${MARK}<span>${esc(pt('title', f.lang))}</span></a>
<nav>${NAV.map(([s, k, href]) => `<a href="${href}"${s === at ? ' aria-current="page"' : ''}>${esc(pt(k, f.lang))}</a>`).join('')}</nav>
<div class="me"><bdi class="ltr">${esc(f.email)}</bdi><span class="pill">${esc(pt(f.role === 'owner' ? 'roleOwner' : 'roleViewer', f.lang))}</span><a href="?lang=${other}" lang="${other}">${esc(pt('otherLang', f.lang))}</a>
<form method="post" action="/panel/sign-out"><input type="hidden" name="csrf" value="${esc(f.csrf)}"><button class="plain" type="submit">${esc(pt('signOut', f.lang))}</button></form></div></header>
<main><h1>${esc(heading)}</h1>${body}<p class="foot">${esc(pt('privacy', f.lang))}</p></main>`);
}

/** the first step, for operators alone. A wrong password and an address that isn't an operator's get the same answer */
export function signInPage(lang: Lang, nonce: string, o: { adminUrl: string; error?: 'signInWrong' | 'signInRate' }): string {
  const other = lang === 'ar' ? 'en' : 'ar';
  return doc(lang, nonce, pt('signInTitle', lang), `<main class="narrow">${MARK}<h1>${esc(pt('signInTitle', lang))}</h1>
<form method="post" action="/panel/sign-in"><label for="email">${esc(pt('signInEmail', lang))}</label><input id="email" name="email" type="email" autocomplete="username" maxlength="254" required dir="ltr">
<label for="password">${esc(pt('signInPassword', lang))}</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="1024" required dir="ltr">
${o.error ? `<p class="err" role="alert">${esc(pt(o.error, lang))}</p>` : ''}<p><button type="submit">${esc(pt('signInGo', lang))}</button></p></form>
<p class="hint">${esc(pt('signInForgot', lang, { url: o.adminUrl }))}</p>
<p class="hint"><a href="?lang=${other}" lang="${other}">${esc(pt('otherLang', lang))}</a></p></main>`);
}

/** the second step: one field, no hint of what else is behind it */
export function codePage(lang: Lang, nonce: string, o: { email: string; csrf: string; enrolled: boolean; error?: RefusalKey }): string {
  const other = lang === 'ar' ? 'en' : 'ar';
  return doc(lang, nonce, `${pt('codeTitle', lang)} · ${pt('title', lang)}`, `<main class="narrow">${MARK}<h1>${esc(pt('codeTitle', lang))}</h1>
<p class="hint">${esc(pt('signedInAs', lang))} <bdi class="ltr">${esc(o.email)}</bdi></p>
${o.enrolled ? `<p>${esc(pt('codeLead', lang))}</p><form method="post" action="/panel/verify"><input type="hidden" name="csrf" value="${esc(o.csrf)}">
<label for="code">${esc(pt('codeLabel', lang))}</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required autofocus dir="ltr">
${o.error ? `<p class="err" role="alert">${esc(pt(o.error, lang))}</p>` : ''}<p><button type="submit">${esc(pt('codeGo', lang))}</button></p></form>` : `<p>${esc(pt('codeNotEnrolled', lang))}</p>`}
<p class="hint"><a href="?lang=${other}" lang="${other}">${esc(pt('otherLang', lang))}</a></p></main>`);
}

export function refusalPage(f: Frame, key: RefusalKey | 'notFound', back: string): string {
  return shell(f, 'overview', pt('title', f.lang), `<p class="err" role="alert">${esc(pt(key, f.lang))}</p><p><a href="${esc(back)}">${esc(pt('back', f.lang))}</a></p>`);
}

const card = (k: string, v: string, n = ''): string => `<div class="card"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div>${n ? `<div class="n">${esc(n)}</div>` : ''}</div>`;
export function overviewPage(f: Frame, o: Overview): string {
  const l = f.lang;
  return shell(f, 'overview', pt('navOverview', l), `<div class="cards">
${card(pt('customers', l), String(o.customers), pt('newIn30', l, { n: o.newCustomers30 }))}
${card(pt('paying', l), String(o.payingCustomers), pt('payingNote', l, { trials: o.trials, due: o.pastDue, free: o.freePlans }))}
${card(pt('monthly', l), money(o.monthlyHalalas, l), pt('monthlyNote', l, { net: money(o.monthlyNetHalalas, l) }))}
${card(pt('received', l), money(o.received30Halalas, l), pt('receivedNote', l))}
${card(pt('teams', l), String(o.teams))}
${card(pt('computers', l), String(o.computers), pt('computersNote', l, { n: o.computersRunning }))}
${card(pt('suspendedCount', l), String(o.suspended))}</div>`);
}

const planName = (p: PlanCell, lang: Lang): string => (lang === 'ar' ? PLANS[p.plan].nameAr : PLANS[p.plan].name);
function planHtml(p: PlanCell | null, lang: Lang): string {
  if (!p) return `<span class="sub">${esc(pt('noPlan', lang))}</span>`;
  if (p.free) return `${esc(planName(p, lang))}<span class="sub">${esc(pt('freeWord', lang))}</span>`;
  return `${esc(planName(p, lang))}<span class="sub">${esc(pt(p.interval === 'yearly' ? 'yearlyWord' : 'monthlyWord', lang))}${p.seats ? ` · ${esc(pt('seats', lang, { n: p.seats }))}` : ''} · ${esc(money(p.monthlyHalalas, lang))} ${esc(pt('perMonth', lang))}${p.offer ? ` · ${esc(pt('offerWord', lang))}` : ''}</span>`;
}
const pill = (text: string, tone: 'ok' | 'bad' | 'warn' | '' = ''): string => `<span class="pill${tone ? ` ${tone}` : ''}">${esc(text)}</span>`;
function planStatus(p: PlanCell | null, lang: Lang): string {
  if (!p) return '';
  const k = p.status === 'active' ? (p.trial ? 'trial' : p.cancelling ? 'cancelling' : 'active') : p.status;
  return pill(pick(SUB_STATUS, k, lang), k === 'active' ? 'ok' : ['past_due', 'on_hold', 'failed'].includes(k) ? 'bad' : k === 'trial' || k === 'cancelling' ? 'warn' : '');
}
const customerStatus = (c: CustomerLine, lang: Lang): string => (c.deleted ? pill(pick(SUB_STATUS, 'deleted', lang)) : c.suspended ? pill(pick(SUB_STATUS, 'suspended', lang), 'bad') : planStatus(c.plan, lang));
const table = (lang: Lang, head: (string | [string, 'num'])[], rows: string[]): string => (rows.length
  ? `<div class="wrap"><table><thead><tr>${head.map((h) => (typeof h === 'string' ? `<th>${esc(h)}</th>` : `<th class="num">${esc(h[0])}</th>`)).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
  : `<p class="hint">${esc(pt('none', lang))}</p>`);

export function customersPage(f: Frame, d: { rows: CustomerLine[]; more: boolean }, q: string): string {
  const l = f.lang;
  return shell(f, 'customers', pt('navCustomers', l), `<form class="row" method="get" action="/panel/customers" role="search"><input name="q" value="${esc(q)}" placeholder="${esc(pt('search', l))}" aria-label="${esc(pt('search', l))}" dir="auto"><button type="submit">${esc(pt('searchGo', l))}</button></form>
${table(l, [pt('email', l), pt('name', l), pt('plan', l), pt('status', l), pt('joined', l)], d.rows.map((c) => `<tr><td><a href="/panel/customers/${encodeURIComponent(c.id)}"><bdi class="ltr">${esc(c.email)}</bdi></a></td><td><bdi>${esc(c.name ?? '')}</bdi></td><td>${planHtml(c.plan, l)}</td><td>${customerStatus(c, l)}</td><td>${esc(when(c.createdAt, l))}</td></tr>`))}
${d.more ? `<p class="hint">${esc(pt('moreRows', l))}</p>` : ''}`);
}

function computerHtml(c: ComputerCell | null, lang: Lang): string {
  if (!c) return `<p class="hint">${esc(pt('noComputer', lang))}</p>`;
  return `<dl><dt>${esc(pt('status', lang))}</dt><dd>${pill(pick(COMPUTER_STATE, c.state, lang), c.state === 'running' ? 'ok' : ['failed', 'suspended', 'on-hold'].includes(c.state) ? 'bad' : '')}</dd>
<dt>${esc(pt('size', lang))}</dt><dd>${esc(pt('sizeValue', lang, { cpu: c.cpu, mem: c.memoryGb, disk: c.diskGb }))}</dd>
<dt>${esc(pt('server', lang))}</dt><dd><bdi class="ltr">${esc(c.host ?? c.region)}</bdi></dd>
<dt>${esc(pt('lastActive', lang))}</dt><dd>${esc(when(c.lastActiveAt, lang, true))}</dd><dt>${esc(pt('created', lang))}</dt><dd>${esc(when(c.createdAt, lang))}</dd><dt>${esc(pt('id', lang))}</dt><dd><bdi class="ltr">${esc(c.id)}</bdi></dd></dl>`;
}
const paymentRows = (rows: PaymentLine[], lang: Lang, withCustomer: boolean): string[] => rows.map((p) => `<tr><td>${esc(when(p.at, lang, true))}</td><td><bdi class="ltr">${esc(p.id)}</bdi></td>
${withCustomer ? `<td><a href="/panel/customers/${encodeURIComponent(p.accountId)}"><bdi class="ltr">${esc(p.email ?? p.accountId)}</bdi></a></td>` : ''}
<td>${esc(pt(p.purpose === 'renewal' ? 'purposeRenewal' : p.purpose === 'upgrade' ? 'purposeUpgrade' : 'purposeCheckout', lang))}${p.plan && p.plan in PLANS ? `<span class="sub">${esc(lang === 'ar' ? PLANS[p.plan as keyof typeof PLANS].nameAr : PLANS[p.plan as keyof typeof PLANS].name)}</span>` : ''}</td>
<td class="num">${esc(money(p.amount, lang))}${p.refundedHalalas ? `<span class="sub">${esc(pt('refunded', lang, { amount: money(p.refundedHalalas, lang) }))}</span>` : ''}</td>
<td>${pill(pt(p.status === 'approved' ? 'payApproved' : p.status === 'declined' ? 'payDeclined' : 'payPending', lang), p.status === 'approved' ? 'ok' : p.status === 'declined' ? 'bad' : '')}${p.notApplied ? ` ${pill(pt('notApplied', lang), 'warn')}` : ''}</td></tr>`);
const paymentHead = (lang: Lang, withCustomer: boolean): (string | [string, 'num'])[] => [pt('date', lang), pt('order', lang), ...(withCustomer ? [pt('customer', lang)] : []), pt('purpose', lang), [pt('amount', lang), 'num'], pt('status', lang)];

const auditRows = (rows: PanelAuditRow[], lang: Lang, full: boolean): string[] => rows.map((a) => `<tr><td>${esc(when(a.at, lang, true))}</td><td><bdi class="ltr">${esc(a.operator === 'cli' ? pt('theServer', lang) : a.operator)}</bdi></td><td>${esc(pick(AUDIT_ACTION, a.action, lang))}${typeof a.detail?.reason === 'string' ? `<span class="sub"><bdi>${esc(a.detail.reason)}</bdi></span>` : ''}</td>
${full ? `<td>${a.targetKind === 'account' && a.targetId ? `<a href="/panel/customers/${encodeURIComponent(a.targetId)}"><bdi class="ltr">${esc(a.targetId)}</bdi></a>` : `<bdi class="ltr">${esc(a.targetId ?? '')}</bdi>`}</td><td><bdi class="ltr">${esc(a.ip ?? '')}</bdi></td>` : ''}</tr>`);

export function customerPage(f: Frame, d: NonNullable<Awaited<ReturnType<PanelService['customer']>>>, canSuspend: boolean): string {
  const l = f.lang, c = d.line;
  const yn = (b: boolean) => pt(b ? 'yes' : 'no', l);
  const act = c.deleted ? '' : d.isOperator && !c.suspended ? `<p class="hint">${esc(pt('operatorAccount', l))}</p>` : !canSuspend ? `<p class="hint">${esc(pt('viewOnly', l))}</p>`
    : `<form class="box danger" method="post" action="/panel/customers/${encodeURIComponent(c.id)}/${c.suspended ? 'unsuspend' : 'suspend'}"><input type="hidden" name="csrf" value="${esc(f.csrf)}">
<p>${esc(pt(c.suspended ? 'unsuspendLead' : 'suspendLead', l))}</p><label for="reason">${esc(pt('reason', l))}</label><input id="reason" name="reason" required minlength="3" maxlength="500" dir="auto">
<label for="confirm">${esc(pt('confirmEmail', l))}</label><input id="confirm" name="confirm" required autocomplete="off" dir="ltr">
<p><button class="${c.suspended ? '' : 'danger'}" type="submit">${esc(pt(c.suspended ? 'unsuspendGo' : 'suspendGo', l))}</button></p></form>`;
  return shell(f, 'customers', c.email, `<dl><dt>${esc(pt('email', l))}</dt><dd><bdi class="ltr">${esc(c.email)}</bdi></dd><dt>${esc(pt('name', l))}</dt><dd><bdi>${esc(c.name ?? '')}</bdi></dd>
<dt>${esc(pt('phone', l))}</dt><dd><bdi class="ltr">${esc(d.phone ?? '')}</bdi></dd><dt>${esc(pt('status', l))}</dt><dd>${customerStatus(c, l) || esc(pt('noPlan', l))}</dd>
<dt>${esc(pt('plan', l))}</dt><dd>${planHtml(c.plan, l)}</dd>${c.plan ? `<dt>${esc(pt('renews', l))}</dt><dd>${esc(when(c.plan.periodEnd, l))}</dd>` : ''}
<dt>${esc(pt('joined', l))}</dt><dd>${esc(when(c.createdAt, l))}</dd><dt>${esc(pt('emailVerified', l))}</dt><dd>${esc(yn(d.emailVerified))}</dd><dt>${esc(pt('devices', l))}</dt><dd>${d.devices}</dd>
<dt>${esc(pt('language', l))}</dt><dd><bdi class="ltr">${esc(d.locale ?? '')}</bdi></dd><dt>${esc(pt('timeZone', l))}</dt><dd><bdi class="ltr">${esc(d.timeZone ?? '')}</bdi></dd><dt>${esc(pt('id', l))}</dt><dd><bdi class="ltr">${esc(c.id)}</bdi></dd></dl>
<h2>${esc(pt('computer', l))}</h2>${computerHtml(d.computer, l)}
<h2>${esc(pt('inTeams', l))}</h2>${table(l, [pt('team', l), pt('role', l)], d.teams.map((t) => `<tr><td><a href="/panel/teams/${encodeURIComponent(t.id)}"><bdi>${esc(t.name)}</bdi></a></td><td>${esc(pt(t.role === 'admin' ? 'roleAdmin' : 'roleMember', l))}</td></tr>`))}
<h2>${esc(pt('navPayments', l))}</h2>${table(l, paymentHead(l, false), paymentRows(d.payments, l, false))}
<h2>${esc(pt(c.suspended ? 'unsuspendTitle' : 'suspendTitle', l))}</h2>${act}
<h2>${esc(pt('history', l))}</h2>${table(l, [pt('when', l), pt('who', l), pt('what', l)], auditRows(d.history, l, false))}`);
}

export function teamsPage(f: Frame, rows: TeamLine[]): string {
  const l = f.lang;
  return shell(f, 'teams', pt('navTeams', l), table(l, [pt('team', l), [pt('members', l), 'num'], pt('plan', l), pt('status', l), pt('created', l)],
    rows.map((t) => `<tr><td><a href="/panel/teams/${encodeURIComponent(t.id)}"><bdi>${esc(t.name)}</bdi></a></td><td class="num">${t.members}</td><td>${planHtml(t.plan, l)}</td><td>${t.archived ? pill(pt('archived', l)) : planStatus(t.plan, l)}</td><td>${esc(when(t.createdAt, l))}</td></tr>`)));
}

export function teamPage(f: Frame, d: NonNullable<Awaited<ReturnType<PanelService['team']>>>): string {
  const l = f.lang, t = d.team;
  return shell(f, 'teams', t.name, `<dl><dt>${esc(pt('name', l))}</dt><dd><bdi>${esc(t.name)}</bdi></dd><dt>${esc(pt('status', l))}</dt><dd>${t.archived ? pill(pt('archived', l)) : planStatus(t.plan, l) || esc(pt('noPlan', l))}</dd>
<dt>${esc(pt('plan', l))}</dt><dd>${planHtml(t.plan, l)}</dd>${t.plan ? `<dt>${esc(pt('renews', l))}</dt><dd>${esc(when(t.plan.periodEnd, l))}</dd>` : ''}
<dt>${esc(pt('logins', l))}</dt><dd>${esc(pt(d.logins === 'shared' ? 'loginsShared' : 'loginsOwn', l))}</dd><dt>${esc(pt('openInvites', l))}</dt><dd>${d.openInvites}</dd>
<dt>${esc(pt('created', l))}</dt><dd>${esc(when(t.createdAt, l))}</dd><dt>${esc(pt('id', l))}</dt><dd><bdi class="ltr">${esc(t.id)}</bdi></dd></dl>
<h2>${esc(pt('members', l))}</h2>${table(l, [pt('email', l), pt('name', l), pt('role', l), pt('since', l)], d.members.map((m) => `<tr><td><a href="/panel/customers/${encodeURIComponent(m.accountId)}"><bdi class="ltr">${esc(m.email)}</bdi></a>${m.suspended ? ` ${pill(pick(SUB_STATUS, 'suspended', l), 'bad')}` : ''}</td><td><bdi>${esc(m.name ?? '')}</bdi></td><td>${esc(pt(m.role === 'admin' ? 'roleAdmin' : 'roleMember', l))}</td><td>${esc(when(m.since, l))}</td></tr>`))}
<h2>${esc(pt('computer', l))}</h2>${computerHtml(d.computer, l)}`);
}

export function paymentsPage(f: Frame, d: { rows: PaymentLine[]; next: number | null }): string {
  const l = f.lang;
  return shell(f, 'payments', pt('navPayments', l), `<p class="hint">${esc(pt('refundNote', l))}</p>${table(l, paymentHead(l, true), paymentRows(d.rows, l, true))}
${d.next ? `<p><a href="/panel/payments?before=${d.next}">${esc(pt('older', l))}</a></p>` : ''}`);
}

export function serversPage(f: Frame, hosts: HostLine[]): string {
  const l = f.lang;
  const u = `<span class="sub">${esc(pt('unknown', l))}</span>`;
  const n = (v: number | null): string => (v === null ? u : String(v));
  const body = hosts.length ? table(l, [pt('server', l), pt('status', l), [pt('running', l), 'num'], [pt('capacity', l), 'num'], [pt('freeMemory', l), 'num'], [pt('placed', l), 'num'], pt('image', l)],
    hosts.map((h) => `<tr><td><bdi class="ltr">${esc(h.name)}</bdi></td><td>${pill(pt(h.reachable ? 'reachable' : 'unreachable', l), h.reachable ? 'ok' : 'bad')}</td><td class="num">${n(h.running)}</td>
<td class="num">${h.computers === null || h.maxComputers === null ? u : esc(pt('capacityValue', l, { n: h.computers, max: h.maxComputers }))}</td>
<td class="num">${h.memAvailableMb === null ? u : esc(pt('gb', l, { n: (h.memAvailableMb / 1024).toFixed(1) }))}</td><td class="num">${h.placed}</td>
<td>${h.image === null ? u : `<bdi class="ltr">${esc(h.image)}</bdi>`}${h.imagePresent === false ? ` ${pill(pt('imageMissing', l), 'bad')}` : ''}</td></tr>`)) : `<p class="hint">${esc(pt('noServers', l))}</p>`;
  return shell(f, 'servers', pt('navServers', l), `${body}<p class="hint">${esc(pt('serversNote', l))}</p>`);
}

export function auditPage(f: Frame, rows: PanelAuditRow[]): string {
  const l = f.lang;
  return shell(f, 'audit', pt('navAudit', l), table(l, [pt('when', l), pt('who', l), pt('what', l), pt('target', l), pt('from', l)], auditRows(rows, l, true)));
}
