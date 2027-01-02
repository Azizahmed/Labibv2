import { STRINGS, t, type Lang, type Key } from './strings';

/**
 * The words of the operators' panel (/admin/, components/pages/AdminConsole.tsx) in both languages, and what the server's
 * codes mean. test/adminWords.test.ts reads the server's source, so no refusal and no line of the audit log is left
 * without words.
 */
export const ADMIN = {
  ar: {
    title: 'لوحة لبيب', badge: 'لمشغلي لبيب فقط',
    subtitle: 'العملاء والفرق والمدفوعات والخوادم وسجل الإجراءات.',
    owner: 'المالك', viewer: 'اطلاع فقط',
    checking: 'نتحقق من جلستك…', logout: 'خروج', refresh: 'تحديث', sections: 'أقسام اللوحة',
    privacy: 'هذه اللوحة لا تعرض المحادثات ولا ذاكرة الوكلاء ولا الأسرار.',
    // signing in
    loginTitle: 'دخول المشغلين', loginSub: 'البريد وكلمة المرور، ثم الرمز من تطبيق المصادقة.',
    email: 'البريد الإلكتروني', password: 'كلمة المرور', loginBtn: 'التالي',
    totp: 'رمز تطبيق المصادقة (6 أرقام)', verifyBtn: 'دخول', otherEmail: 'الدخول ببريد آخر',
    forgot: 'نسيت كلمة المرور؟', passwordSaved: 'حفظنا كلمة المرور الجديدة. ادخل بها الآن.',
    enrolLead: 'شغل هذا الأمر على الخادم، وأضف ما يعطيك إياه إلى تطبيق المصادقة، ثم ادخل من جديد:',
    endedSignIn: 'انتهت جلستك، وهي تنتهي بعد 30 دقيقة بلا استخدام. ادخل من جديد وتكمل من حيث كنت.', loading: 'نقرأ البيانات…',
    // sections
    tabOverview: 'نظرة عامة', tabServers: 'الخوادم', tabCustomers: 'العملاء', tabTeams: 'الفرق', tabPayments: 'المدفوعات', tabModels: 'النموذج المجاني', tabAudit: 'سجل الإجراءات',
    // numbers
    kpiCustomers: 'العملاء', kpiPaying: 'العملاء الدافعون', kpiMonthly: 'الدخل الشهري', kpiServers: 'الخوادم المتصلة', kpiComputers: 'الكمبيوترات السحابية',
    kpiReceived: 'المحصل في آخر 30 يوما', receivedNote: 'المدفوعات المقبولة بعد طرح المسترد', vatIn: 'شامل الضريبة', netMonthly: 'الدخل الشهري بلا ضريبة',
    runningNow: 'تعمل الآن: {n}', payingNew: 'دافعون: {paying} · جدد في 30 يوما: {new}', newIn30: 'جدد في آخر 30 يوما',
    freePlans: 'باقات مجانية', trials: 'في التجربة', pastDue: 'متأخرو الدفع', suspendedCount: 'حسابات موقوفة', staffNotCounted: 'لا نعد موظفي لبيب: {n}',
    // servers
    capacity: 'السعة', freeMemory: 'الذاكرة المتاحة', freeDisk: 'مساحة القرص المتاحة', offsite: 'نسخ خارج الخادم', offsiteOldest: 'أقدمها: {date}', placed: 'في قاعدة البيانات', running: 'تعمل: {n}', region: 'المنطقة', domain: 'النطاق', image: 'الصورة', imageMissing: 'غير موجودة على الخادم',
    reachable: 'متصل', unreachable: 'لا يستجيب', active: 'يستقبل', draining: 'لا يستقبل كمبيوترات جديدة',
    testBtn: 'اختبر الاتصال', drainBtn: 'أوقف استقبال الجديد', activateBtn: 'استقبل من جديد', removeBtn: 'إزالة', noServers: 'لا توجد خوادم بعد.',
    room: 'الكمبيوترات: {n} من {max}', roomUnknown: 'لا نعرف سعته ما دام لا يستجيب.', back: 'تراجع',
    stopTitle: 'أتوقف استقبال {name}؟', stopBody: 'لن يستقبل كمبيوترات جديدة. الكمبيوترات التي عليه ({n}) تستمر في العمل، وتستطيع أن تعيده متى شئت.', stopYes: 'نعم، أوقفه',
    stopLast: 'هذا الخادم الوحيد الذي يستقبل كمبيوترات جديدة. بعد إيقافه لن يحصل العملاء الجدد على كمبيوتر حتى تضيف خادما أو تعيد واحدا إلى الاستقبال.',
    removeTitle: 'إزالة {name}', removeBody: 'يخرج من القائمة نهائيا ولا يستخدمه لبيب بعدها. لا يتغير شيء على الجهاز نفسه.', removeYes: 'أزله نهائيا', confirmServer: 'اكتب اسم الخادم «{name}»',
    removeBusy: 'لإزالته انقل أولا الكمبيوترات التي عليه ({n}) إلى خادم آخر.', removeLast: 'لا يزال قبل أن يستقبل خادم آخر كمبيوترات جديدة.',
    serverIs: { active: '{name} يستقبل كمبيوترات جديدة الآن.', draining: 'لن يستقبل {name} كمبيوترات جديدة.', removed: 'أزلنا {name}.' },
    testOk: '{name} متصل ويستجيب.', testBad: '{name} لا يستجيب.',
    addServerTitle: 'إضافة خادم', addServerSub: 'يستقبل كمبيوترات جديدة فور إضافته إن كان يستجيب، ورمزه يحفظ مشفرا.',
    modeDirect: 'خادم عليه hostd', modeEnrol: 'خادم جديد بأمر واحد',
    hostName: 'اسم الخادم', hostUrl: 'عنوان hostd (HTTPS)', hostToken: 'HOSTD_TOKEN (32 حرفا أو أكثر)', computerDomain: 'نطاق كمبيوتراته', provider: 'شركة الاستضافة',
    skipProbe: 'احفظه ولو لم يستجب بعد، ولن يستقبل كمبيوترات حتى تشغل استقباله', addBtn: 'اختبر الاتصال وأضف', enrolBtn: 'أعطني الأمر (يعمل 15 دقيقة)',
    added: 'أضفنا الخادم {name}.', addedWaiting: 'أضفنا الخادم {name}. لا يستجيب بعد فلا يستقبل كمبيوترات. حين يستجيب اضغط «استقبل من جديد».', addedNote: 'لم ينجح اختبار الاتصال: {why}', enrolReady: 'أمر الخادم {name} جاهز، ويعمل 15 دقيقة.', enrolFor: 'الأمر الذي يجهز {name}', enrolUntil: 'يعمل حتى {date}',
    dnsTitle: 'أضف هذين السجلين في DNS أولا:',
    // customers
    customerEmail: 'بريد العميل', name: 'الاسم', plan: 'الباقة', status: 'الحالة', joined: 'تاريخ التسجيل', none: 'لا شيء هنا بعد.', noMatch: 'لا نتيجة لهذا البحث.', noneShown: 'لا عملاء في هذه المجموعة.',
    search: 'ابحث عن عميل', searchHint: 'بالبريد أو الاسم أو رقم الطلب أو الفريق أو الكمبيوتر.', searchBtn: 'بحث', showMore: 'اعرض المزيد', notVerified: 'بريد غير مؤكد', staff: 'من فريق لبيب',
    showLabel: 'من يظهر في القائمة', shows: { all: 'الكل', paying: 'يدفعون', free: 'باقة مجانية', trial: 'في التجربة', late: 'متأخرو الدفع', cancelling: 'تنتهي باقتهم', none: 'بلا باقة', suspended: 'موقوفون' },
    via: { order: 'وجدناه برقم الطلب {text}', computer: 'وجدناه بالكمبيوتر {text}', team: 'عضو في فريق {text}' },
    paymentsHidden: 'المدفوعات والأسعار يطلع عليها المالك والمالية.',
    backCustomers: 'كل العملاء', emailVerified: 'البريد مؤكد', yes: 'نعم', no: 'لا', noPlan: 'بلا باقة', free: 'مجانية', monthly: 'شهري', yearly: 'سنوي', perMonth: '{amount} في الشهر', seats: 'المقاعد: {n}', offer: 'عرض ما قبل الإطلاق',
    renews: 'تتجدد أو تنتهي في', freeUntil: 'تنتهي في', noEnd: 'بلا تاريخ انتهاء', phone: 'الجوال', language: 'اللغة', timeZone: 'المنطقة الزمنية', sessions: 'الجلسات المفتوحة', id: 'المعرف', deletionAt: 'يحذف الحساب في',
    computer: 'الكمبيوتر السحابي', noComputer: 'لا يوجد كمبيوتر سحابي.', size: 'الحجم', sizeOf: '{cpu} أنوية · {memory} غ.ب ذاكرة · {disk} غ.ب تخزين', server: 'الخادم', lastActive: 'آخر نشاط', created: 'تاريخ الإنشاء',
    history: 'ما فعل بهذا الحساب من اللوحة', signInLink: 'رابط الدخول لترسله إلى العميل',
    suspendTitle: 'إيقاف الحساب', suspendLead: 'لن يستطيع العميل الدخول ولا استخدام جلساته حتى ترفع الإيقاف. لا يحذف شيء، ويتوقف كمبيوتره وحده حين لا يتصل به أحد.', suspendBtn: 'أوقف الحساب',
    unsuspendTitle: 'رفع الإيقاف', unsuspendLead: 'يعود العميل إلى الدخول واستخدام حسابه.', unsuspendBtn: 'ارفع الإيقاف',
    reason: 'السبب (يحفظ في سجل الإجراءات)', confirmEmail: 'اكتب بريد العميل للتأكيد', saved: 'تم، وكتبناه في سجل الإجراءات.',
    operatorAccount: 'هذا حساب مشغل، فلا يمكن إيقافه من هنا.', viewOnly: 'دورك لا يسمح بتغيير هذا.',
    // teams
    team: 'الفريق', members: 'الأعضاء', backTeams: 'كل الفرق', archived: 'مؤرشف', openInvites: 'دعوات مفتوحة', logins: 'حسابات الخدمات', loginsOwn: 'لكل عضو حساباته', loginsShared: 'مشتركة للفريق', role: 'الدور', roleAdmin: 'مشرف', roleMember: 'عضو', since: 'منذ',
    // payments
    date: 'التاريخ', order: 'رقم الطلب', purpose: 'مقابل', amount: 'المبلغ', refunded: 'المسترد: {amount}', notApplied: 'مدفوع ولم ينفذ', older: 'الأقدم', markDone: 'سجلها منفذة', handled: 'نفذت يدويا', actions: 'إجراءات',
    refundNote: 'يعيد المالك المبلغ من سطر الدفعة نفسها.',
    // the free model
    modelsTitle: 'النموذج المجاني الذي يبدأ عليه الوكلاء',
    modelsLead: 'يبدأ عليه كل وكيل اختار لبيب نموذجه، وينتقل إليه من هو على غيره في رسالته التالية. من اختار نموذجه بنفسه يبقى عليه.',
    modelsNow: 'المستخدم الآن', modelFirst: 'الأول', modelSecond: 'الثاني، إذا لم يتوفر الأول', modelNoSecond: 'بلا نموذج ثان',
    modelsBy: 'اختاره {who} في {date}', modelsBuiltIn: 'لم تختر شيئا بعد، فتستخدم الأجهزة القائمة المحفوظة في لبيب.',
    modelGone: 'لم يعد OpenCode يقدم {name} مجانا. اختر غيره.', modelGonePill: 'لم يعد متاحا',
    modelsDown: 'تعذرت قراءة قائمة OpenCode الآن. اختيارك الحالي باق كما هو. حاول بعد قليل.', modelsNone: 'لا يقدم OpenCode أي نموذج مجاني مناسب الآن.',
    modelPick: 'اختر نموذجا', modelsSave: 'احفظ الاختيار', modelsSaved: 'حفظنا اختيارك. تقرؤه الأجهزة خلال 6 ساعات أو عند تشغيل لبيب.', modelsAgain: 'اقرأ القائمة من جديد', modelsRead: 'قرأنا القائمة في {date}',
    // audit log
    when: 'الوقت', who: 'من', what: 'الإجراء', target: 'على', ip: 'عنوان IP', theServer: 'أمر على الخادم',
  },
  en: {
    title: 'Labib panel', badge: 'For Labib’s operators only',
    subtitle: 'Customers, teams, payments, servers and the audit log.',
    owner: 'Owner', viewer: 'View only',
    checking: 'Checking your session…', logout: 'Sign out', refresh: 'Refresh', sections: 'Sections of the panel',
    privacy: 'This panel never shows chats, agent memory or secrets.',
    loginTitle: 'Operators’ sign-in', loginSub: 'Your email and password, then the code from your authenticator app.',
    email: 'Email', password: 'Password', loginBtn: 'Next',
    totp: 'Code from your authenticator app (6 digits)', verifyBtn: 'Sign in', otherEmail: 'Use another email',
    forgot: 'Forgot the password?', passwordSaved: 'New password saved. Sign in with it now.',
    enrolLead: 'Run this on the server, add what it prints to your authenticator app, then sign in again:',
    endedSignIn: 'Your session ended. It ends after 30 minutes without use. Sign in again and you carry on where you were.', loading: 'Loading…',
    tabOverview: 'Overview', tabServers: 'Servers', tabCustomers: 'Customers', tabTeams: 'Teams', tabPayments: 'Payments', tabModels: 'Free model', tabAudit: 'Audit log',
    kpiCustomers: 'Customers', kpiPaying: 'Paying customers', kpiMonthly: 'Monthly income', kpiServers: 'Servers answering', kpiComputers: 'Cloud computers',
    kpiReceived: 'Received in the last 30 days', receivedNote: 'Approved payments less refunds', vatIn: 'VAT included', netMonthly: 'Monthly income without VAT',
    runningNow: 'Running now: {n}', payingNew: 'Paying: {paying} · New in 30 days: {new}', newIn30: 'New in the last 30 days',
    freePlans: 'Free plans', trials: 'On trial', pastDue: 'Payment overdue', suspendedCount: 'Suspended accounts', staffNotCounted: 'Not counted: {n} of Labib’s staff',
    capacity: 'Capacity', freeMemory: 'Free memory', freeDisk: 'Free disk space', offsite: 'Copies off the server', offsiteOldest: 'oldest: {date}', placed: 'In the database', running: 'running: {n}', region: 'Region', domain: 'Domain', image: 'Image', imageMissing: 'missing on the server',
    reachable: 'Answering', unreachable: 'Not answering', active: 'Taking computers', draining: 'Taking no new computers',
    testBtn: 'Test connection', drainBtn: 'Stop taking new ones', activateBtn: 'Take new ones again', removeBtn: 'Remove', noServers: 'No servers yet.',
    room: '{n} of {max} computers on it', roomUnknown: 'Its room isn’t known while it doesn’t answer.', back: 'Back',
    stopTitle: 'Stop {name} taking new computers?', stopBody: 'It takes no new computers. The ones on it ({n}) go on working, and you can start it again at any time.', stopYes: 'Yes, stop it',
    stopLast: 'This is the only server taking new computers. After this, new customers get no computer until you add a server or let one take new computers again.',
    removeTitle: 'Remove {name}', removeBody: 'It leaves the list for good and Labib stops using it. Nothing on the machine itself is changed.', removeYes: 'Remove for good', confirmServer: 'Type the server’s name, “{name}”',
    removeBusy: 'To remove it, first move the computers on it ({n}) to another server.', removeLast: 'It can’t be removed until another server takes new computers.',
    serverIs: { active: '{name} takes new computers now.', draining: '{name} takes no new computers.', removed: '{name} was removed.' },
    testOk: '{name} is answering.', testBad: '{name} isn’t answering.',
    addServerTitle: 'Add a server', addServerSub: 'If it answers, it takes new computers as soon as it is added. Its token is kept encrypted.',
    modeDirect: 'A server with hostd', modeEnrol: 'A new server, one command',
    hostName: 'Server name', hostUrl: 'hostd address (HTTPS)', hostToken: 'HOSTD_TOKEN (32 characters or more)', computerDomain: 'Its computers’ domain', provider: 'Hosting company',
    skipProbe: 'Save it even if it doesn’t answer yet. It takes no computers until you let it', addBtn: 'Test and add', enrolBtn: 'Give me the command (works for 15 minutes)',
    added: 'Server {name} added.', addedWaiting: 'Server {name} added. It doesn’t answer yet, so it takes no computers. When it answers, press “Take new ones again”.', addedNote: 'The connection test failed: {why}', enrolReady: 'The command for {name} is ready. It works for 15 minutes.', enrolFor: 'The command that sets up {name}', enrolUntil: 'Works until {date}',
    dnsTitle: 'Add these two DNS records first:',
    customerEmail: 'Customer email', name: 'Name', plan: 'Plan', status: 'Status', joined: 'Joined', none: 'Nothing here yet.', noMatch: 'Nothing matches that search.', noneShown: 'No customers in this group.',
    search: 'Find a customer', searchHint: 'By email, name, order number, team or computer.', searchBtn: 'Search', showMore: 'Show more', notVerified: 'Email not verified', staff: 'Labib staff',
    showLabel: 'Who is listed', shows: { all: 'All', paying: 'Paying', free: 'Free plan', trial: 'On trial', late: 'Payment overdue', cancelling: 'Ending', none: 'No plan', suspended: 'Suspended' },
    via: { order: 'Found by order {text}', computer: 'Found by computer {text}', team: 'In the team {text}' },
    paymentsHidden: 'Payments and prices are for the owner and finance.',
    backCustomers: 'All customers', emailVerified: 'Email verified', yes: 'Yes', no: 'No', noPlan: 'No plan', free: 'Free', monthly: 'monthly', yearly: 'yearly', perMonth: '{amount} a month', seats: 'Seats: {n}', offer: 'pre-launch offer',
    renews: 'Renews or ends on', freeUntil: 'Ends on', noEnd: 'No end date', phone: 'Mobile', language: 'Language', timeZone: 'Time zone', sessions: 'Open sessions', id: 'ID', deletionAt: 'Account is deleted on',
    computer: 'Cloud computer', noComputer: 'No cloud computer.', size: 'Size', sizeOf: '{cpu} CPU · {memory} GB memory · {disk} GB disk', server: 'Server', lastActive: 'Last active', created: 'Created',
    history: 'What was done to this account from the panel', signInLink: 'Sign-in link to send the customer',
    suspendTitle: 'Suspend the account', suspendLead: 'The customer can’t sign in or use their sessions until you lift it. Nothing is deleted, and their computer pauses by itself once nobody is connected.', suspendBtn: 'Suspend the account',
    unsuspendTitle: 'Lift the suspension', unsuspendLead: 'The customer can sign in and use their account again.', unsuspendBtn: 'Lift the suspension',
    reason: 'Reason (kept in the audit log)', confirmEmail: 'Type the customer’s email to confirm', saved: 'Done, and written in the audit log.',
    operatorAccount: 'This is an operator’s account. It can’t be suspended from here.', viewOnly: 'Your role can’t change this.',
    team: 'Team', members: 'Members', backTeams: 'All teams', archived: 'Archived', openInvites: 'Open invites', logins: 'Service logins', loginsOwn: 'Each member’s own', loginsShared: 'Shared by the team', role: 'Role', roleAdmin: 'Admin', roleMember: 'Member', since: 'Since',
    date: 'Date', order: 'Order', purpose: 'For', amount: 'Amount', refunded: 'Refunded: {amount}', notApplied: 'Paid, not delivered', older: 'Older', markDone: 'Mark as done', handled: 'Done by hand', actions: 'Actions',
    refundNote: 'The owner gives a payment back from its own line.',
    modelsTitle: 'The free model agents start on',
    modelsLead: 'Every agent whose model Labib picked starts on it, and one on another model moves to it with its next message. Whoever picked a model themselves stays on it.',
    modelsNow: 'In use now', modelFirst: 'First', modelSecond: 'Second, if the first isn’t available', modelNoSecond: 'No second model',
    modelsBy: 'Chosen by {who} on {date}', modelsBuiltIn: 'You haven’t chosen yet, so computers use the list that comes with Labib.',
    modelGone: 'OpenCode no longer offers {name} for free. Pick another.', modelGonePill: 'No longer offered',
    modelsDown: 'OpenCode’s list can’t be read right now. Your current choice stays as it is. Try again in a moment.', modelsNone: 'OpenCode offers no suitable free model right now.',
    modelPick: 'Pick a model', modelsSave: 'Save the choice', modelsSaved: 'Saved. Computers read it within 6 hours, or when Labib starts.', modelsAgain: 'Read the list again', modelsRead: 'List read on {date}',
    when: 'Time', who: 'Who', what: 'Action', target: 'On', ip: 'IP address', theServer: 'A command on the server',
  },
} as const;
export type AdminWords = (typeof ADMIN)[Lang];
export const fill = (s: string, v: Record<string, string | number>): string => s.replace(/\{(\w+)\}/g, (all, k: string) => (k in v ? String(v[k]) : all));

type Words = Record<string, Record<Lang, string>>;
type Tone = 'ok' | 'warn' | 'danger' | 'neutral';
const pick = (m: Words, k: string, lang: Lang): string => (Object.hasOwn(m, k) ? m[k]![lang] : k);

/** the panel's refusals, by the server's code (labib/server/src/panel/service.ts `REFUSALS`) */
export const REFUSALS: Words = {
  notEnrolled: { ar: 'لا يوجد تطبيق مصادقة لهذا الحساب بعد، فلا يمكنه الدخول.', en: 'This account has no authenticator yet, so it can’t sign in.' },
  tooManyCodes: { ar: 'محاولات كثيرة. انتظر بضع دقائق ثم حاول.', en: 'Too many tries. Wait a few minutes, then try again.' },
  badCode: { ar: 'الرمز غير صحيح. اكتب الرمز الظاهر الآن في تطبيق المصادقة.', en: 'That code isn’t right. Type the one your authenticator app shows now.' },
  readOnly: { ar: 'دورك لا يسمح بهذا.', en: 'Your role can’t do this.' },
  noCustomer: { ar: 'لا يوجد عميل بهذا المعرف.', en: 'There is no such customer.' },
  reasonNeeded: { ar: 'اكتب السبب (من 3 إلى 500 حرف).', en: 'Write the reason (3 to 500 characters).' },
  confirmMismatch: { ar: 'ما كتبته للتأكيد غير مطابق.', en: 'What you typed to confirm doesn’t match.' },
  isOperator: { ar: 'هذا حساب مشغل، فلا يمكن إيقافه من هنا.', en: 'This is an operator’s account. It can’t be suspended from here.' },
  alreadySuspended: { ar: 'الحساب موقوف من قبل.', en: 'This account is suspended already.' },
  notSuspended: { ar: 'الحساب غير موقوف.', en: 'This account isn’t suspended.' },
  modelNotFree: { ar: 'لا يقدم OpenCode هذا النموذج مجانا الآن. اختر واحدا من القائمة.', en: 'OpenCode doesn’t offer that model for free right now. Pick one from the list.' },
  modelTwice: { ar: 'اختر نموذجين مختلفين.', en: 'Pick two different models.' },
  modelListDown: { ar: 'تعذرت قراءة قائمة OpenCode الآن، فلم يتغير شيء. حاول بعد دقائق.', en: 'OpenCode’s list can’t be read right now, so nothing was changed. Try again in a few minutes.' },
  noRecord: { ar: 'لا يوجد سجل بهذا الرقم.', en: 'There is no such record.' },
  badField: { ar: 'في النموذج شيء ناقص أو غير صحيح. راجعه ثم احفظ.', en: 'Something in the form is missing or isn’t right. Check it, then save again.' },
  noAccountEmail: { ar: 'لا يوجد عميل بهذا البريد.', en: 'No customer has that email.' },
  noAddress: { ar: 'لا يوجد بريد نرسل إليه. أضف البريد أولا.', en: 'There is no email to write to. Add one first.' },
  noMail: { ar: 'هذا الخادم لا يرسل البريد بعد.', en: 'This server can’t send email yet.' },
  mailFailed: { ar: 'لم يرسل البريد. حاول بعد دقيقة.', en: 'The email didn’t go out. Try again in a minute.' },
  emailTaken: { ar: 'هذا البريد لحساب آخر.', en: 'That email belongs to another account.' },
  emailSame: { ar: 'هذا بريد العميل الحالي.', en: 'That is their email already.' },
  operatorEmail: { ar: 'هذا حساب مشغل، فلا يتغير بريده من هنا.', en: 'This is an operator’s account. Its email isn’t changed from here.' },
  noPayment: { ar: 'لا توجد دفعة بهذا الرقم.', en: 'There is no such payment.' },
  refundNot: { ar: 'لا يمكن استرجاع هذه الدفعة: لم تدفع، أو عادت من قبل.', en: 'That payment can’t be refunded: it wasn’t paid, or it was refunded already.' },
  refundAsked: { ar: 'طلب استرجاعها من قبل ولم يتأكد. راجعها عند بوابة الدفع، ثم أكملها من الخادم.', en: 'A refund was asked for and never confirmed. Look it up at the payment service, then finish it on the server.' },
  refundFailed: { ar: 'لم تؤكد بوابة الدفع الاسترجاع. راجع الدفعة عندها قبل أن تعيد المحاولة.', en: 'The payment service didn’t confirm the refund. Look the payment up there before you try again.' },
  refundAmount: { ar: 'اكتب مبلغا أكبر من صفر ولا يزيد على ما دفعه العميل.', en: 'The amount must be more than zero and no more than what was paid.' },
  notPaying: { ar: 'ليس لديه باقة مدفوعة تضاف إليها الأيام.', en: 'They have no paid plan to add days to.' },
  chargeOpen: { ar: 'توجد عملية دفع جارية على هذه الباقة. حاول بعد ساعة.', en: 'A charge on this plan is under way. Try again in an hour.' },
  badDays: { ar: 'اختر من يوم إلى 90 يوما.', en: 'Pick 1 to 90 days.' },
  noMember: { ar: 'هذا الشخص ليس في الفريق.', en: 'That person isn’t on this team.' },
  staffListed: { ar: 'هذا الشخص مضاف من إعدادات الخادم. غيره من هناك.', en: 'That person is in the server’s own list. Change them there.' },
  staffTwice: { ar: 'هذا الشخص في اللوحة من قبل.', en: 'That person is on the panel already.' },
  staffNoAccount: { ar: 'يحتاج أولا إلى حساب في لبيب ببريد مؤكد.', en: 'They need a Labib account with a confirmed email first.' },
  staffNone: { ar: 'هذا الشخص ليس في اللوحة.', en: 'That person isn’t on the panel.' },
  noticeSent: { ar: 'أرسل هذا الإشعار من قبل، أو يرسل الآن.', en: 'This notice was sent already, or is going out now.' },
  noticeEarly: { ar: 'تغيير السعر يحتاج موعدا بعد 30 يوما على الأقل من اليوم.', en: 'A price change needs a start date at least 30 days from today.' },
  noticeNobody: { ar: 'لا يوجد عميل يصل إليه هذا الإشعار.', en: 'Nobody matches who this notice is for.' },
  codeTaken: { ar: 'يوجد كود آخر بهذا الاسم.', en: 'Another code has that name.' },
  hostOwner: { ar: 'يضيف المالك الخوادم ويزيلها، لا غيره.', en: 'Only an owner adds or removes a server.' },
  hostName: { ar: 'اسم الخادم من 1 إلى 30 حرفا إنجليزيا صغيرا أو رقما أو شرطة، مثل host2.', en: 'A server’s name is 1 to 30 small letters, digits or hyphens, like host2.' },
  hostHttps: { ar: 'عنوان الخادم يجب أن يبدأ بـ https://', en: 'The server’s address must start with https://' },
  hostToken: { ar: 'رمز الخادم 32 حرفا أو أكثر.', en: 'The server’s token is 32 characters or more.' },
  hostTwice: { ar: 'يوجد خادم بهذا الاسم.', en: 'A server has that name already.' },
  hostNone: { ar: 'لا يوجد خادم بهذا الاسم.', en: 'There is no such server.' },
  hostSilent: { ar: 'الخادم لا يجيب، فلا يستقبل كمبيوترات جديدة. راجع العنوان والرمز وشهادة HTTPS.', en: 'The server doesn’t answer, so it can’t take new computers. Check its address, token and HTTPS certificate.' },
  hostBusy: { ar: 'على هذا الخادم كمبيوترات. انقلها إلى خادم آخر أولا.', en: 'There are computers on this server. Move them to another one first.' },
  hostMoving: { ar: 'تنقل الآن كمبيوترات من هذا الخادم أو إليه. انتظر حتى تنتهي.', en: 'Computers are being moved from or to this server. Wait until that ends.' },
  hostCopies: { ar: 'ما زالت على هذا الخادم نسخ قديمة لكمبيوترات منقولة. احذفها من عمليات النقل، أو انتظر موعدها.', en: 'This server still keeps old copies of moved computers. Delete them under Moves, or wait until their day.' },
  hostLast: { ar: 'هذا آخر خادم يستقبل كمبيوترات جديدة. أضف خادما آخر قبل إزالته.', en: 'This is the last server that takes new computers. Add another before you remove it.' },
  refundOnce: { ar: 'تسمح بوابة الدفع باسترجاع واحد لكل دفعة. أكد أنك تعرف أن الباقي لا يعود بعده.', en: 'The payment service allows one refund per payment. Confirm that you know the rest can’t go back after it.' },
  nothingToSettle: { ar: 'لا يوجد في هذه الدفعة ما ينتظر التنفيذ.', en: 'Nothing about this payment is waiting to be done.' },
  invoiceNumber: { ar: 'الفاتورة الصادرة تحتاج رقما ومبلغا.', en: 'An issued invoice needs its number and its amount.' },
  invoiceTwice: { ar: 'يوجد سجل آخر بهذا الرقم.', en: 'Another record has that invoice number.' },
  costAmount: { ar: 'اكتب مبلغ التكلفة.', en: 'Write what it costs.' },
  assigneeCannot: { ar: 'دور هذا الموظف لا يسمح له بهذا القسم. اختر غيره.', en: 'That person’s role can’t work on this section. Pick someone else.' },
};
const FAULTS = {
  wrong: { ar: 'البريد أو كلمة المرور غير صحيحة.', en: 'That email or password isn’t right.' },
  ended: { ar: 'انتهت جلستك. ادخل من جديد.', en: 'Your session ended. Sign in again.' },
  rate: { ar: 'محاولات كثيرة. انتظر قليلا ثم حاول.', en: 'Too many tries. Wait a little, then try again.' },
  silent: { ar: 'الخادم لا يستجيب. حاول بعد قليل.', en: 'The server isn’t answering. Try again in a moment.' },
} as const;
/** what went wrong, in the operator's language: by the server's code where it has one we know, in its own words otherwise */
export function adminErrorText(e: unknown, lang: Lang, at: 'sign-in' | 'panel' = 'panel'): string {
  const { status, code, message } = (e ?? {}) as { status?: number; code?: string; message?: string };
  if (status === undefined) return e instanceof TypeError ? FAULTS.silent[lang] : message ?? String(e);
  if (code && Object.hasOwn(REFUSALS, code)) return REFUSALS[code]![lang];
  if (status === 429) return FAULTS.rate[lang];
  if (status === 401) return at === 'sign-in' ? FAULTS.wrong[lang] : FAULTS.ended[lang];
  if (status >= 500) return FAULTS.silent[lang];
  return message ?? '';
}
/** the command that gives an operator their authenticator, to run where the server runs (labib/server/src/admin/panelEnrol.ts) */
export const enrolCommand = (email: string): string => `pnpm --filter @labib/server panel-enrol ${email.trim().toLowerCase()}`;

/** every action the server writes in `panel_audit` */
export const AUDIT_ACTIONS: Words = {
  sign_in: { ar: 'دخل إلى اللوحة', en: 'Signed in to the panel' },
  'sign_in.web': { ar: 'دخل بلا تطبيق مصادقة', en: 'Signed in without an authenticator' },
  'sign_in.refused': { ar: 'رفض دخوله', en: 'Sign-in refused' },
  sign_out: { ar: 'خرج من اللوحة', en: 'Left the panel' },
  'customer.suspend': { ar: 'أوقف حسابا', en: 'Suspended an account' },
  'customer.unsuspend': { ar: 'رفع إيقاف حساب', en: 'Lifted a suspension' },
  'customer.reset_link': { ar: 'أخذ رابط دخول لعميل', en: 'Took a customer’s sign-in link' },
  'customer.delete': { ar: 'طلب حذف حساب', en: 'Asked for an account to be deleted' },
  'customer.delete_undo': { ar: 'ألغى حذف حساب', en: 'Called off a deletion' },
  'customer.free': { ar: 'أعطى باقة مجانية', en: 'Gave a free plan' },
  'customer.free_end': { ar: 'أنهى باقة مجانية', en: 'Ended a free plan' },
  'models.free_default': { ar: 'غير النموذج المجاني', en: 'Changed the free model' },
  'operator.enrol': { ar: 'أضاف تطبيق مصادقة', en: 'Enrolled an authenticator' },
  'operator.reenrol': { ar: 'استبدل تطبيق المصادقة', en: 'Replaced an authenticator' },
  'server.add': { ar: 'أضاف خادما', en: 'Added a server' },
  'server.enrol_token': { ar: 'أخذ أمر تجهيز خادم', en: 'Took the command for a new server' },
  'server.enrol': { ar: 'انضم خادم بالأمر', en: 'A server joined with the command' },
  'server.active': { ar: 'أعاد خادما إلى الاستقبال', en: 'Let a server take new computers' },
  'server.draining': { ar: 'أوقف استقبال خادم', en: 'Stopped a server taking new computers' },
  'server.removed': { ar: 'أزال خادما', en: 'Removed a server' },
  'server.move_all': { ar: 'نقل كل ما على خادم', en: 'Moved everything off a server' },
  'computer.move': { ar: 'نقل كمبيوترا', en: 'Moved a computer' },
  'computer.move_cancel': { ar: 'ألغى نقلا', en: 'Cancelled a move' },
  'computer.move_back': { ar: 'أعاد كمبيوترا إلى نسخته القديمة', en: 'Took a computer back to its old copy' },
  'computer.move_copy_delete': { ar: 'حذف نسخة قديمة', en: 'Deleted an old copy' },
  'record.add': { ar: 'أضاف سجلا', en: 'Added a record' },
  'record.change': { ar: 'غير سجلا', en: 'Changed a record' },
  'notice.send': { ar: 'أرسل إشعارا للعملاء', en: 'Sent a notice to customers' },
  'payment.refund': { ar: 'أعاد مبلغا', en: 'Gave a payment back' },
  'payment.settled': { ar: 'نفذ يدويا ما دفع العميل ثمنه', en: 'Did by hand what a payment was for' },
  'payment.refund_failed': { ar: 'لم يكتمل استرجاع', en: 'A refund didn’t go through' },
  'customer.compensate': { ar: 'أعطى أياما مجانية', en: 'Gave free days' },
  'customer.email': { ar: 'بدأ تغيير بريد عميل', en: 'Began a change of a customer’s email' },
  'team.admin': { ar: 'نقل الإشراف على فريق', en: 'Handed a team over' },
  'staff.add': { ar: 'أضاف موظفا إلى اللوحة', en: 'Added someone to the panel' },
  'staff.role': { ar: 'غير دور موظف', en: 'Changed someone’s role' },
  'staff.remove': { ar: 'أخرج موظفا من اللوحة', en: 'Took someone off the panel' },
};
export const actionText = (action: string, lang: Lang): string => pick(AUDIT_ACTIONS, action, lang);

const PURPOSES: Words = {
  checkout: { ar: 'اشتراك جديد', en: 'New plan' }, renewal: { ar: 'تجديد', en: 'Renewal' }, upgrade: { ar: 'ترقية', en: 'Upgrade' }, voice_hour: { ar: 'ساعات صوت', en: 'Voice hours' }, photo_pack: { ar: 'صور إضافية', en: 'Extra photos' },
};
export const purposeText = (purpose: string, lang: Lang): string => pick(PURPOSES, purpose, lang);
const PAYMENTS: Words = { pending: { ar: 'بانتظار الدفع', en: 'Pending' }, approved: { ar: 'مقبول', en: 'Approved' }, declined: { ar: 'مرفوض', en: 'Declined' } };
export const paymentStatus = (status: string, lang: Lang): { text: string; tone: Tone } => ({ text: pick(PAYMENTS, status, lang), tone: status === 'approved' ? 'ok' : status === 'declined' ? 'danger' : 'neutral' });

export const planName = (plan: string, lang: Lang): string => (`plan.${plan}` in STRINGS ? t(lang, `plan.${plan}` as Key) : plan);

/** a plan as the server tells it (service.ts `PlanCell`); an older server leaves out what is optional here */
export interface AdminPlan { plan: string; interval?: string; seats?: number | null; status?: string; periodEnd?: number; cancelling?: boolean; trial?: boolean; offer?: boolean | null; /** null: this role doesn't see the money */ monthlyHalalas: number | null; free?: { until: number | null } }
const PLAN_STATES: Record<string, Record<Lang, string> & { tone: Tone }> = {
  pending: { ar: 'بانتظار الدفع', en: 'Awaiting payment', tone: 'neutral' }, active: { ar: 'فعالة', en: 'Active', tone: 'ok' }, past_due: { ar: 'متأخرة الدفع', en: 'Payment overdue', tone: 'danger' },
  on_hold: { ar: 'معلقة', en: 'On hold', tone: 'danger' }, paused: { ar: 'متوقفة مؤقتا', en: 'Paused', tone: 'neutral' }, cancelled: { ar: 'ملغاة', en: 'Cancelled', tone: 'neutral' }, failed: { ar: 'فشل الدفع', en: 'Payment failed', tone: 'danger' },
  expired: { ar: 'منتهية', en: 'Ended', tone: 'neutral' }, cancelling: { ar: 'تنتهي بنهاية الفترة', en: 'Ends with its period', tone: 'warn' }, trial: { ar: 'في التجربة', en: 'On trial', tone: 'warn' },
  suspended: { ar: 'موقوف', en: 'Suspended', tone: 'danger' }, deleted: { ar: 'محذوف', en: 'Deleted', tone: 'neutral' }, archived: { ar: 'مؤرشف', en: 'Archived', tone: 'neutral' }, none: { ar: 'بلا باقة', en: 'No plan', tone: 'neutral' },
};
/** where a customer or a team stands: closed or suspended before anything their plan says */
export function standing(x: { deleted?: boolean; suspended?: boolean; archived?: boolean; plan: AdminPlan | null }, lang: Lang): { text: string; tone: Tone } {
  const p = x.plan;
  const key = x.deleted ? 'deleted' : x.suspended ? 'suspended' : x.archived ? 'archived' : !p ? 'none' : p.status && p.status !== 'active' ? p.status : p.trial ? 'trial' : p.cancelling ? 'cancelling' : 'active';
  const s = PLAN_STATES[key];
  return s ? { text: s[lang], tone: s.tone } : { text: key, tone: 'neutral' };
}

const COMPUTERS: Words = {
  provisioning: { ar: 'يجهز', en: 'Setting up' }, running: { ar: 'يعمل', en: 'Running' }, asleep: { ar: 'نائم', en: 'Asleep' }, waking: { ar: 'يستيقظ', en: 'Waking' }, stopped: { ar: 'متوقف', en: 'Stopped' },
  'on-hold': { ar: 'معلق', en: 'On hold' }, 'export-only': { ar: 'للتصدير فقط', en: 'Export only' }, suspended: { ar: 'موقوف', en: 'Suspended' }, failed: { ar: 'فشل التجهيز', en: 'Setup failed' }, deleted: { ar: 'محذوف', en: 'Deleted' },
};
export const computerState = (state: string, lang: Lang): { text: string; tone: Tone } => ({ text: pick(COMPUTERS, state, lang), tone: state === 'running' ? 'ok' : ['failed', 'suspended', 'on-hold'].includes(state) ? 'danger' : 'neutral' });
