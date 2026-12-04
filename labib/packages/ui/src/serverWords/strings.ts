/**
 * What Labib's backend and the computer's core say themselves, in Arabic: a cloud computer's progress and failure
 * lines (labib/server computers.ts `progress`, `message`) and the refusals behind an error notice, by their `code`
 * (protocol `CloudErrorCode`, the core's RPC codes). English is the backend's own text, kept here so both tables match;
 * the window shows the backend's English as it comes. Spread into i18n.ts; read by ./index.ts.
 */
type Table = Record<string, string>;

export const SERVER_WORDS_EN: Table = {
  // a cloud computer being made (`computer.progress`)
  'labib.server.progress.creating': 'Creating your computer',
  'labib.server.progress.starting': 'Starting Labib',
  // why a cloud computer can't be used (`computer.message`)
  'labib.server.message.setupFailed': 'Setting up didn’t finish. We’re on it; write to support if it takes more than a day.',
  'labib.server.message.wakeFailed': 'Waking your computer didn’t work this time. Try again in a moment.',
  // the backend's refusals (labib/server errors.ts), by code
  'labib.server.error.unauthorized': 'Sign in again.',
  'labib.server.error.rate_limited': 'Too many requests. Wait a moment and try again.',
  'labib.server.error.signups_closed': 'Labib Cloud is sold out for now.',
  'labib.server.error.no_subscription': 'There’s no cloud computer on this account yet.',
  'labib.server.error.not_ready': 'Your cloud computer is still being set up.',
  'labib.server.error.on_hold': 'Your payment is on hold; update your card from Manage billing.',
  'labib.server.error.export_only': 'This plan has ended, so your cloud computer is stopped. Subscribe again from Settings › Billing to bring it back.',
  'labib.server.error.suspended': 'This computer is paused; contact support.',
  'labib.server.error.internal': 'Something went wrong on our side.',
  'labib.server.error.not_admin': 'Only an admin of this team can do that.',
  'labib.server.error.seat_limit': 'The team doesn’t have enough seats for that. Change its seats in Settings › Billing.',
  'labib.server.error.plan_limit': 'More people are on the team than its plan takes. Pick a bigger plan.',
  'labib.server.error.last_admin': 'A team always keeps one admin: make someone else an admin first.',
  'labib.server.error.invite_invalid': 'This invite is gone or has expired. Ask an admin to send a new one.',
  'labib.server.error.repair_running': 'A fix is already running on your cloud computer. Wait for it to finish, then try again.',
  'labib.server.error.email_unverified': 'Verify your email first.',
  'labib.server.error.invalid_code': 'That code isn’t a Labib workspace’s. Check it and try again.',
  'labib.server.error.expired': 'That code has run out. Ask the workspace’s admin for a new one.',
  'labib.server.error.already_member': 'You’re in that workspace already.',
  'labib.server.error.provider_error': 'The service behind Labib Cloud didn’t answer. Try again in a moment.',
  'labib.server.error.catalog_missing': 'The plans couldn’t be loaded right now. Try again in a moment.',
  // the core's own refusals and a lost connection, by code
  'labib.server.error.cloud_unreachable': 'Labib’s account service can’t be reached. Check your internet connection and try again.',
  'labib.server.error.closed': 'The connection to the computer closed. Try again in a moment.',
  'labib.server.error.disconnected': 'The connection to the computer dropped. Try again in a moment.',
  'labib.server.error.not_connected': 'The computer isn’t connected yet. Try again in a moment.',
  'labib.server.error.connect_failed': 'Couldn’t connect to the computer. Try again in a moment.',
  'labib.server.error.timeout': 'It took too long to answer. Try again.',
  'labib.server.error.sign_in_required': 'Sign in to Labib first.',
  'labib.server.error.not_signed_in': 'Sign in to Labib first.',
  'labib.server.error.update_required': 'This needs a newer Labib. Update it, then try again.',
  'labib.server.error.unknown_method': 'That computer doesn’t know how to do this yet. Update Labib on it.',
  'labib.server.error.busy': 'It’s busy right now. Try again in a moment.',
};

export const SERVER_WORDS_AR: Table = {
  'labib.server.progress.creating': 'يجري إنشاء كمبيوترك',
  'labib.server.progress.starting': 'يجري تشغيل لبيب عليه',
  'labib.server.message.setupFailed': 'لم يكتمل الإعداد. نحن نتابع الأمر، وراسل الدعم إن تأخر أكثر من يوم.',
  'labib.server.message.wakeFailed': 'لم ينجح إيقاظ كمبيوترك هذه المرة. حاول مجددًا بعد لحظة.',
  'labib.server.error.unauthorized': 'سجّل الدخول من جديد.',
  'labib.server.error.rate_limited': 'طلبات كثيرة. انتظر لحظة ثم حاول مجددًا.',
  'labib.server.error.signups_closed': 'نفدت كمبيوترات لبيب السحابية حاليًا.',
  'labib.server.error.no_subscription': 'لا يوجد كمبيوتر سحابي في هذا الحساب بعد.',
  'labib.server.error.not_ready': 'لا يزال كمبيوترك السحابي قيد الإعداد.',
  'labib.server.error.on_hold': 'دفعتك معلّقة، فحدّث بطاقتك من إدارة الفوترة.',
  'labib.server.error.export_only': 'انتهت هذه الخطة، فأُوقف كمبيوترك السحابي. اشترك من جديد من الإعدادات › الفوترة لتعيده.',
  'labib.server.error.suspended': 'هذا الكمبيوتر موقوف مؤقتًا، فتواصل مع الدعم.',
  'labib.server.error.internal': 'حدث خطأ من جهتنا.',
  'labib.server.error.not_admin': 'لا يستطيع ذلك إلا مشرف في هذا الفريق.',
  'labib.server.error.seat_limit': 'مقاعد الفريق لا تكفي لذلك. غيّر عدد المقاعد من الإعدادات › الفوترة.',
  'labib.server.error.plan_limit': 'في الفريق أشخاص أكثر مما تتّسع له خطته. اختر خطة أكبر.',
  'labib.server.error.last_admin': 'يبقى للفريق مشرف واحد دائمًا: اجعل شخصًا آخر مشرفًا أولًا.',
  'labib.server.error.invite_invalid': 'هذه الدعوة لم تعد متاحة أو انتهت صلاحيتها. اطلب من أحد المشرفين دعوة جديدة.',
  'labib.server.error.repair_running': 'يجري إصلاح على كمبيوترك السحابي الآن. انتظر حتى ينتهي ثم حاول مجددًا.',
  'labib.server.error.email_unverified': 'أكّد بريدك الإلكتروني أولًا.',
  'labib.server.error.invalid_code': 'هذا الرمز ليس لمساحة عمل في لبيب. تحقّق منه وحاول مجددًا.',
  'labib.server.error.expired': 'انتهت صلاحية هذا الرمز. اطلب رمزًا جديدًا من مشرف مساحة العمل.',
  'labib.server.error.already_member': 'أنت في مساحة العمل هذه بالفعل.',
  'labib.server.error.provider_error': 'لم تستجب الخدمة التي يعمل عليها لبيب السحابي. حاول مجددًا بعد لحظة.',
  'labib.server.error.catalog_missing': 'تعذّر تحميل الخطط الآن. حاول مجددًا بعد لحظة.',
  'labib.server.error.cloud_unreachable': 'تعذّر الوصول إلى خدمة حسابات لبيب. تحقّق من اتصالك بالإنترنت وحاول مجددًا.',
  'labib.server.error.closed': 'انقطع الاتصال بالكمبيوتر. حاول مجددًا بعد لحظة.',
  'labib.server.error.disconnected': 'انقطع الاتصال بالكمبيوتر. حاول مجددًا بعد لحظة.',
  'labib.server.error.not_connected': 'لم يتصل الكمبيوتر بعد. حاول مجددًا بعد لحظة.',
  'labib.server.error.connect_failed': 'تعذّر الاتصال بالكمبيوتر. حاول مجددًا بعد لحظة.',
  'labib.server.error.timeout': 'تأخر الرد كثيرًا. حاول مجددًا.',
  'labib.server.error.sign_in_required': 'سجّل الدخول إلى لبيب أولًا.',
  'labib.server.error.not_signed_in': 'سجّل الدخول إلى لبيب أولًا.',
  'labib.server.error.update_required': 'يحتاج هذا إلى إصدار أحدث من لبيب. حدّثه ثم حاول مجددًا.',
  'labib.server.error.unknown_method': 'لا يعرف ذلك الكمبيوتر كيف يفعل هذا بعد. حدّث لبيب عليه.',
  'labib.server.error.busy': 'مشغول الآن. حاول مجددًا بعد لحظة.',
};
