import { num, type Lang } from './strings';

/**
 * The words of what the operators keep in the panel (complaints, costs, invoices and the rest). The kinds, their fields and
 * their statuses come from the server (`GET /v1/admin/me`, labib/server/src/ops/kinds.ts); here is only what each is called.
 * test/opsWords.test.ts reads that file, so nothing in it is left without words.
 */
type W = Record<Lang, string>;
const w = (ar: string, en: string): W => ({ ar, en });

export const OPS = {
  ar: {
    groups: { main: 'لبيب', support: 'الدعم', sales: 'المبيعات', finance: 'المالية', tech: 'التقنية', legal: 'القانونية', team: 'الإدارة' },
    roles: { owner: 'المالك', viewer: 'اطلاع فقط', support: 'الدعم', finance: 'المالية', tech: 'التقنية' },
    section: 'القسم', add: 'إضافة', save: 'حفظ', cancel: 'إلغاء', saved: 'تم الحفظ.', back: 'رجوع إلى القائمة', loading: 'جار التحميل…', empty: 'لا شيء هنا بعد.', noMatch: 'لا يوجد ما يطابق البحث.',
    showOpen: 'المفتوحة', showOver: 'المنتهية', showAll: 'الكل', search: 'ابحث بالرقم أو العنوان أو البريد', searchBtn: 'بحث', more: 'تظهر أول 200 فقط. ابحث لتصل إلى غيرها.',
    number: 'الرقم', title: 'العنوان', customer: 'العميل', customerEmail: 'بريد حساب العميل (اختياري)', status: 'الحالة', due: 'الموعد', late: 'متأخر', amount: 'المبلغ', assignee: 'المسؤول', nobody: 'بلا مسؤول', updated: 'آخر تغيير', choose: 'اختر',
    details: 'التفاصيل', story: 'ما حدث', note: 'ملاحظة داخلية', noteHint: 'يراها فريق لبيب فقط.', addNote: 'أضف الملاحظة', said: 'كلام العميل من بريد أو اتصال', addSaid: 'أضف كلام العميل',
    reply: 'الرد على العميل', replyText: 'نص الرد', replyHint: 'يصل إلى بريده، ويظهر له في صفحة حسابه.', replyGo: 'أرسل الرد', replySolved: 'أرسل الرد وأغلق الشكوى', replySent: 'أرسلنا الرد.', ready: 'رد جاهز', readyPick: 'اختر ردا جاهزا',
    copyAgent: 'انسخ الشكوى لوكيلك', copied: 'تم النسخ', agentAsk: 'اقترح ردا مهذبا وقصيرا على هذه الشكوى من عميل في لبيب، بلغة العميل. لا تعد بشيء غير مذكور هنا.',
    evIn: 'العميل', evOut: 'رد لبيب', evNote: 'ملاحظة', evChange: 'تغيير', evFields: 'عدل: {fields}', bySelf: 'العميل', byLabib: 'لبيب', to: '{from} ← {to}', none: 'لا شيء',
    renewed: 'دفعناها، انقلها إلى الموعد التالي', evidence: 'اكتب الرد على البنك', evidenceLead: 'نص جاهز بما يثبت أن العميل اشترك واستخدم الخدمة. راجعه ثم أرسله إلى بوابة الدفع.', copy: 'نسخ',
    policies: 'أضف مسودات السياسات', policiesHint: 'خمس مسودات: تسرب البيانات، وطلب جهة رسمية، وخلاف الشركاء، ووفاة صاحب الحساب، وانتحال اسم لبيب. راجعها ثم اعتمدها.', policiesAdded: 'أضفنا {n} من المسودات.',
    noticeTo: 'سيصل إلى {n} من العملاء.', noticeGo: 'أرسل الإشعار الآن', noticeConfirm: 'اكتب رقم الإشعار للتأكيد: {ref}', noticeHint: 'لا يمكن تعديله أو إيقافه بعد الإرسال. تغيير السعر يحتاج موعدا بعد 30 يوما على الأقل.', noticeSaved: 'بدأ الإرسال إلى {n} من العملاء.', noticeDone: 'وصل إلى {sent}، وتعذر إلى {failed}.',
    code: 'رمز جديد من تطبيق المصادقة', codeHint: 'انتظر رمزا جديدا إن كنت استخدمت الحالي للتو.', reason: 'السبب (يحفظ في سجل الإجراءات)', confirmEmail: 'اكتب بريد العميل للتأكيد',
    // the first page
    nowTitle: 'يحتاج انتباهك الآن', nowNone: 'لا شيء ينتظرك الآن.', since: 'منذ {date}', sinceOldest: 'أقدمها منذ {date}', dueTitle: 'المواعيد القريبة والمتأخرة', dueNone: 'لا يوجد موعد قريب ولا متأخر.', readyTitle: 'الاستعداد للإطلاق', readyLead: 'ما ينقص لبيب قبل العملاء الحقيقيين. يظهر للمالك فقط.', ok: 'تم', notYet: 'ينقص',
    // one customer
    file: 'ملف العميل', fileHint: 'وسوم وملاحظات وموعد متابعة، يراها فريق لبيب فقط.', openFile: 'افتح الملف', makeFile: 'أنشئ ملفا', theirTickets: 'شكاواه', newTicket: 'سجل شكوى',
    daysTitle: 'أيام مجانية للتعويض', daysLead: 'يتأخر موعد الدفع القادم بعدد الأيام التي تضيفها.', days: 'عدد الأيام (من 1 إلى 90)', daysGo: 'أضف الأيام', daysDone: 'صار موعد الدفع القادم {date}.',
    emailTitle: 'تغيير بريد العميل', emailLead: 'لمن فقد بريده القديم. تأكد من هويته أولا. يصل رابط التأكيد إلى البريد الجديد، ويصل تنبيه إلى القديم، ولا يتغير شيء قبل الضغط على الرابط.', emailNew: 'البريد الجديد', emailGo: 'أرسل رابط التأكيد', emailDone: 'أرسلنا رابط التأكيد إلى {email}. يعمل 24 ساعة.',
    // one team
    adminTitle: 'نقل الإشراف', adminLead: 'لفريق غاب مشرفه أو اختلف شركاؤه. اطلب مستندا رسميا أولا.', adminNew: 'المشرف الجديد', adminOld: 'يصير هذا المشرف عضوا (اختياري)', adminKeep: 'يبقى الكل كما هو', adminConfirm: 'اكتب اسم الفريق للتأكيد', adminGo: 'انقل الإشراف',
    // what is typed and not sent yet, and what a form needs
    draftKept: 'مسودة محفوظة', draftGo: 'أكمل المسودة: {title}', undoEdit: 'تراجع عن تعديلي', invoiceNeeds: 'مطلوب للفاتورة الصادرة.', costNeeds: 'مطلوب ما دامت التكلفة سارية.', fromOrder: 'إن تركته فارغا أخذناه من الطلب.',
    // deleting an account
    deleteTitle: 'حذف الحساب', deleteLead: 'لمن طلب ذلك من الدعم. تأكد من هويته أولا. ما يحدث:', deleteNow: 'الآن: يتوقف السحب من بطاقته ولا تتجدد باقته، وتصله رسالة فيها طريقة إلغاء الحذف.', deleteWait: 'مدة {days} يوما، حتى {date}: يعمل كل شيء كما كان، ويمكن إلغاء الحذف.', deleteThen: 'بعدها يحذف الحساب وبياناته وكمبيوتره السحابي بملفاته ووكلائه ونسخه الاحتياطية، ولا يمكن استرجاعها. ويحذف معه الفريق الذي لا أحد فيه غيره.', deleteKept: 'تبقى سجلات المدفوعات دون اسمه أو بريده، ولا يعود ما دفعه من نفسه. استرجعه من المدفوعات إن لزم.', deleteReason: 'السبب وكيف تأكدت من هويته (يحفظ في سجل الإجراءات)', deleteGo: 'احذف الحساب', deleteDone: 'سجلنا الطلب وأرسلنا له رسالة. يحذف الحساب في {date}.', deleteDue: 'سيحذف هذا الحساب في {date}.', deleteStarted: 'بدأ حذف هذا الحساب في {date}، ولا يمكن إلغاؤه.', deleteStaff: 'هذا الحساب يدخل لوحة لبيب. أخرجه من اللوحة أولا.', deleteLastAdmin: 'هو المشرف الوحيد على فريق فيه غيره. انقل الإشراف من صفحة الفريق أولا.',
    undoLead: 'إلغاء الحذف يبقي الحساب كما كان، وتتجدد الباقة التي أوقف الطلب تجديدها.', undoGo: 'ألغ الحذف', undoDone: 'ألغينا الحذف وأرسلنا له رسالة.', undoLate: 'لا يمكن إلغاؤه: بدأ الحذف، أو ألغي من قبل. حدث الصفحة.',
    // a payment taken and not delivered
    settleTitle: 'دفعة لم ينفذ ما دفع لأجله', settleLead: 'وصل المال ولم ينفذ ما دفع لأجله. نفذه بنفسك أولا، ثم سجله هنا.', settleReason: 'ماذا فعلت؟ (يحفظ في سجل الإجراءات)', settleGo: 'سجل أنها نفذت', settleDone: 'سجلنا أنها نفذت يدويا.',
    // refunds
    refund: 'استرجاع', refundTitle: 'استرجاع دفعة', goesBack: 'يعود إلى العميل', stays: 'يبقى', refundOnceNote: 'تسمح بوابة الدفع باسترجاع واحد لكل دفعة. بعده لا يعود الباقي، وهو {amount}، إلى البطاقة.', refundOnceTick: 'أعرف أن هذا هو الاسترجاع الوحيد لهذه الدفعة', refundWas: 'أعدنا {amount} في {date}.', refundRest: 'الباقي {amount} لا يعود إلى البطاقة. يمكن رده بتحويل بنكي أو بأيام مجانية.', refundAmount: 'المبلغ بالريال', refundConfirm: 'اكتب رقم الطلب للتأكيد', refundGo: 'أعد المبلغ', refundAll: 'سيعود المبلغ كله، وتنتهي الباقة التي دفعها إن كانت فترتها الحالية.', refundMore: 'لا يشمل هذا الطلب {id} الذي دفع بعده لتغيير الباقة. أعده وحده إن لزم.', refundPart: 'سيعود جزء من المبلغ، وتبقى الباقة كما هي.', refundNot: 'لا يمكن استرجاع هذه الدفعة: لم تدفع، أو عادت من قبل.', refundAsked: 'طلب استرجاع هذه الدفعة من قبل ولم تؤكده بوابة الدفع. راجعها هناك أولا.', refundEnded: 'انتهت الباقة. تبقى الملفات حتى {date}.',
    suspects: 'بطاقات رفضت مرات كثيرة', suspectsLead: 'قد تكون بطاقة مسروقة تجرب، أو عميلا يحتاج مساعدة. بعد 6 مرات في يوم يتوقف الدفع حتى الغد.', declined: 'مرات الرفض في 7 أيام', blockedNow: 'الدفع متوقف اليوم', lastTry: 'آخر محاولة',
    // invoices
    missing: 'مدفوعات بلا فاتورة', missingLead: 'أصدر الفاتورة من خدمة الفوترة، ثم سجل رقمها ورابطها هنا لتظهر للعميل.', write: 'سجل الفاتورة',
    // reports
    reports: 'التقارير', reportsLead: 'محسوبة من المدفوعات والتكاليف المسجلة هنا. التكاليف بالدولار محولة على 3.75 ريال.', month: 'الشهر', paid: 'المدفوع', refunded: 'المسترجع', vat: 'الضريبة', net: 'الصافي بلا ضريبة', costs: 'التكاليف', left: 'الباقي', newOnes: 'عملاء جدد', ended: 'باقات انتهت', churn: 'نسبة المغادرة', thin: 'عملاء تكلفتهم أعلى مما يدفعون', thinLead: 'نصيب كمبيوتر العميل من سعر خادمه، مقابل ما يدفعه في الشهر بلا ضريبة. يحتاج أن تكتب اسم الخادم في تكلفته.', thinNone: 'لا يوجد.', pays: 'يدفع في الشهر', costsUs: 'يكلف في الشهر', perServer: 'تكلفة كل كمبيوتر على الخوادم', each: 'عدد الكمبيوترات: {n}',
    // staff
    staff: 'الموظفون', staffLead: 'من يدخل هذه اللوحة، وما يراه. المالك يضاف من إعدادات الخادم فقط.', staffEmail: 'بريد حسابه في لبيب', staffRole: 'الدور', staffAdd: 'أضف إلى اللوحة', staffChange: 'غير الدور', staffRemove: 'أخرجه من اللوحة', staffNew: 'مفتاح مصادقة جديد', staffSaved: 'حفظته', staffFixed: 'من إعدادات الخادم', lastSeen: 'آخر دخول', never: 'لم يدخل بعد', twoStep: 'تطبيق المصادقة', password: 'كلمة المرور', staffKey: 'مفتاح تطبيق المصادقة لـ {email}. يظهر مرة واحدة: أعطه له مباشرة، ليضيفه إلى تطبيقه يدويا.', staffHow: 'يضع كلمة المرور من «نسيت كلمة المرور؟» في صفحة دخول اللوحة.', staffRoles: 'الدعم: الشكاوى والعملاء والردود. المالية: المدفوعات والفواتير والتكاليف. التقنية: الخوادم والأعطال. اطلاع فقط: يرى الكل ولا يغير شيئا.',
  },
  en: {
    groups: { main: 'Labib', support: 'Support', sales: 'Sales', finance: 'Finance', tech: 'Technical', legal: 'Legal', team: 'Management' },
    roles: { owner: 'Owner', viewer: 'View only', support: 'Support', finance: 'Finance', tech: 'Technical' },
    section: 'Section', add: 'Add', save: 'Save', cancel: 'Cancel', saved: 'Saved.', back: 'Back to the list', loading: 'Loading…', empty: 'Nothing here yet.', noMatch: 'Nothing matches the search.',
    showOpen: 'Open', showOver: 'Finished', showAll: 'All', search: 'Search by number, title or email', searchBtn: 'Search', more: 'Only the first 200 are shown. Search to reach the rest.',
    number: 'Number', title: 'Title', customer: 'Customer', customerEmail: 'Customer’s account email (optional)', status: 'Status', due: 'Due', late: 'Late', amount: 'Amount', assignee: 'Assigned to', nobody: 'Nobody', updated: 'Last change', choose: 'Choose',
    details: 'Details', story: 'What happened', note: 'Internal note', noteHint: 'Only Labib’s team sees it.', addNote: 'Add the note', said: 'What the customer said by email or phone', addSaid: 'Add what they said',
    reply: 'Answer the customer', replyText: 'Your answer', replyHint: 'It goes to their email and shows on their account page.', replyGo: 'Send the answer', replySolved: 'Send and close', replySent: 'Answer sent.', ready: 'Ready answer', readyPick: 'Pick a ready answer',
    copyAgent: 'Copy it for your agent', copied: 'Copied', agentAsk: 'Suggest a short, polite answer to this complaint from a Labib customer, in the customer’s language. Promise nothing that isn’t written here.',
    evIn: 'Customer', evOut: 'Labib’s answer', evNote: 'Note', evChange: 'Change', evFields: 'Changed: {fields}', bySelf: 'the customer', byLabib: 'Labib', to: '{from} → {to}', none: 'nothing',
    renewed: 'Paid: move it to the next date', evidence: 'Write the answer to the bank', evidenceLead: 'A ready text that shows the customer subscribed and used the service. Read it, then send it to the payment service.', copy: 'Copy',
    policies: 'Add the policy drafts', policiesHint: 'Five drafts: a data leak, an official request, partners who disagree, an owner’s death, and someone using Labib’s name. Read them, then approve them.', policiesAdded: '{n} drafts added.',
    noticeTo: 'It goes to {n} customers.', noticeGo: 'Send the notice now', noticeConfirm: 'Type the notice’s number to confirm: {ref}', noticeHint: 'It can’t be changed or stopped once it is sent. A price change needs a date at least 30 days ahead.', noticeSaved: 'Sending to {n} customers has begun.', noticeDone: 'Reached {sent}, failed for {failed}.',
    code: 'A new code from your authenticator app', codeHint: 'Wait for a new code if you have just used this one.', reason: 'Reason (kept in the audit log)', confirmEmail: 'Type the customer’s email to confirm',
    nowTitle: 'Needs your attention now', nowNone: 'Nothing is waiting for you right now.', since: 'since {date}', sinceOldest: 'the oldest since {date}', dueTitle: 'Due and late', dueNone: 'Nothing is due or late.', readyTitle: 'Ready for launch', readyLead: 'What Labib still needs before real customers. Only the owner sees this.', ok: 'Done', notYet: 'Missing',
    file: 'Customer file', fileHint: 'Tags, notes and a follow-up date. Only Labib’s team sees them.', openFile: 'Open the file', makeFile: 'Start a file', theirTickets: 'Their complaints', newTicket: 'Write down a complaint',
    daysTitle: 'Free days to make up for a problem', daysLead: 'Their next payment moves later by the days you add.', days: 'Days (1 to 90)', daysGo: 'Add the days', daysDone: 'Their next payment is now on {date}.',
    emailTitle: 'Change the customer’s email', emailLead: 'For someone who lost their old address. Make sure who they are first. A link goes to the new address and a warning to the old one, and nothing changes until the link is pressed.', emailNew: 'New email', emailGo: 'Send the link', emailDone: 'The link was sent to {email}. It works for 24 hours.',
    adminTitle: 'Hand over the team', adminLead: 'For a team whose admin is gone or whose partners disagree. Ask for an official document first.', adminNew: 'New admin', adminOld: 'This admin becomes a member (optional)', adminKeep: 'Everyone else stays as they are', adminConfirm: 'Type the team’s name to confirm', adminGo: 'Make them admin',
    draftKept: 'Draft kept', draftGo: 'Continue the draft: {title}', undoEdit: 'Undo my changes', invoiceNeeds: 'Needed once the invoice is issued.', costNeeds: 'Needed while the cost is active.', fromOrder: 'Left empty, it is taken from the order.',
    deleteTitle: 'Delete the account', deleteLead: 'For someone who asked support to. Make sure who they are first. What happens:', deleteNow: 'Now: nothing more is charged and the plan won’t renew, and they get an email that says how to call it off.', deleteWait: 'For {days} days, until {date}: everything works as before, and it can be called off.', deleteThen: 'Then the account, their details and their cloud computer with its files, agents and backups are deleted for good. A team with nobody else on it goes too.', deleteKept: 'Payment records are kept without their name or email. Money they paid doesn’t go back by itself: refund it from Payments if you should.', deleteReason: 'Why, and how you made sure it is them (kept in the audit log)', deleteGo: 'Delete the account', deleteDone: 'Done. They were sent an email, and the account is deleted on {date}.', deleteDue: 'This account will be deleted on {date}.', deleteStarted: 'Deleting this account began on {date}. It can’t be called off.', deleteStaff: 'This account gets into Labib’s panel. Take it off the panel first.', deleteLastAdmin: 'They are the only admin of a team with other people on it. Hand the team over from its page first.',
    undoLead: 'Calling it off leaves the account as it was, and a plan whose renewal the request stopped renews again.', undoGo: 'Call off the deletion', undoDone: 'The deletion was called off, and they were sent an email.', undoLate: 'It can’t be called off: it has begun, or was called off already. Reload the page.',
    settleTitle: 'A payment that wasn’t delivered', settleLead: 'The money arrived and what it paid for wasn’t done. Do it by hand first, then write it down here.', settleReason: 'What did you do? (kept in the audit log)', settleGo: 'Mark as done', settleDone: 'The payment is marked as done by hand.',
    refund: 'Refund', refundTitle: 'Refund a payment', goesBack: 'Goes back to the customer', stays: 'Stays', refundOnceNote: 'The payment service allows one refund for each payment. After this one, the rest, {amount}, can’t go back to the card.', refundOnceTick: 'I know this is the only refund for this payment', refundWas: '{amount} was given back on {date}.', refundRest: 'The rest, {amount}, can’t go back to the card. It can be returned by bank transfer or as free days.', refundAmount: 'Amount in riyals', refundConfirm: 'Type the order number to confirm', refundGo: 'Give the money back', refundAll: 'All of it goes back, and the plan ends if this paid for its current period.', refundMore: 'It doesn’t include order {id}, paid later for a plan change. Refund that one by itself if you need to.', refundPart: 'Part of it goes back, and the plan stays as it is.', refundNot: 'This payment can’t be refunded: it wasn’t paid, or it went back already.', refundAsked: 'A refund of this payment was asked for and the payment service never confirmed it. Look it up there first.', refundEnded: 'The plan ended. The files are kept until {date}.',
    suspects: 'Cards refused many times', suspectsLead: 'It may be a stolen card being tried, or a customer who needs help. After 6 refusals in a day, paying stops until tomorrow.', declined: 'Refusals in 7 days', blockedNow: 'Paying is stopped today', lastTry: 'Last try',
    missing: 'Payments with no invoice', missingLead: 'Issue the invoice in your invoicing service, then write its number and link here so the customer sees it.', write: 'Write it down',
    reports: 'Reports', reportsLead: 'Worked out from the payments and costs written here. Costs in dollars are counted at 3.75 riyals.', month: 'Month', paid: 'Paid', refunded: 'Refunded', vat: 'VAT', net: 'Net of VAT', costs: 'Costs', left: 'Left', newOnes: 'New customers', ended: 'Plans ended', churn: 'Churn', thin: 'Customers who cost more than they pay', thinLead: 'A customer’s share of their server’s price against what they pay a month without VAT. It needs the server’s name on its cost.', thinNone: 'None.', pays: 'Pays a month', costsUs: 'Costs a month', perServer: 'What each computer on the servers costs', each: 'Computers: {n}',
    staff: 'Staff', staffLead: 'Who gets into this panel and what they see. An owner is added only in the server’s settings.', staffEmail: 'Their Labib account’s email', staffRole: 'Role', staffAdd: 'Add to the panel', staffChange: 'Change the role', staffRemove: 'Take them off the panel', staffNew: 'New authenticator key', staffSaved: 'I saved it', staffFixed: 'In the server’s settings', lastSeen: 'Last here', never: 'Not yet', twoStep: 'Authenticator', password: 'Password', staffKey: 'The authenticator key for {email}. It is shown once: hand it to them directly, to type into their app.', staffHow: 'They set their password with “Forgot the password?” on the panel’s sign-in page.', staffRoles: 'Support: complaints, customers and answers. Finance: payments, invoices and costs. Technical: servers and incidents. View only: sees everything and changes nothing.',
  },
} as const;
export type OpsWords = (typeof OPS)[Lang];

/** each kind: its section's name, and one of it */
export const KIND_WORDS: Record<string, { tab: W; one: W }> = {
  profile: { tab: w('ملفات العملاء', 'Customer files'), one: w('ملف عميل', 'Customer file') },
  ticket: { tab: w('الشكاوى والبلاغات', 'Complaints'), one: w('شكوى أو بلاغ', 'Complaint') },
  lead: { tab: w('عملاء محتملون', 'Leads'), one: w('عميل محتمل', 'Lead') },
  contract: { tab: w('عقود الشركات', 'Contracts'), one: w('عقد أو عرض سعر', 'Contract or quote') },
  invoice: { tab: w('الفواتير', 'Invoices'), one: w('فاتورة', 'Invoice') },
  dispute: { tab: w('نزاعات البنوك', 'Bank disputes'), one: w('نزاع بنكي', 'Bank dispute') },
  cost: { tab: w('التكاليف والاشتراكات', 'Costs'), one: w('تكلفة أو اشتراك', 'Cost') },
  incident: { tab: w('الأعطال', 'Incidents'), one: w('عطل', 'Incident') },
  privacy: { tab: w('طلبات البيانات', 'Privacy requests'), one: w('طلب بيانات شخصية', 'Privacy request') },
  authority: { tab: w('طلبات الجهات', 'Official requests'), one: w('طلب جهة رسمية', 'Official request') },
  breach: { tab: w('تسرب بيانات', 'Data breaches'), one: w('تسرب بيانات', 'Data breach') },
  policy: { tab: w('السياسات الداخلية', 'Internal policies'), one: w('سياسة', 'Policy') },
  reply: { tab: w('الردود الجاهزة', 'Ready answers'), one: w('رد جاهز', 'Ready answer') },
  article: { tab: w('مركز المساعدة', 'Help center'), one: w('صفحة مساعدة', 'Help page') },
  code: { tab: w('أكواد الخصم', 'Discount codes'), one: w('كود خصم', 'Discount code') },
  notice: { tab: w('إشعارات العملاء', 'Notices'), one: w('إشعار', 'Notice') },
};

/** a status, by `kind.status` where the word depends on the kind, else by the status alone */
export const STATUS_WORDS: Record<string, W> = {
  open: w('مفتوح', 'Open'), waiting: w('بانتظار العميل', 'Waiting for them'), solved: w('محلول', 'Solved'), new: w('جديد', 'New'), contacted: w('تواصلنا معه', 'Contacted'), offered: w('أرسلنا عرضا', 'Offer sent'), won: w('كسبناه', 'Won'), lost: w('خسرناه', 'Lost'),
  draft: w('مسودة', 'Draft'), sent: w('أرسل', 'Sent'), active: w('ساري', 'Active'), ended: w('منتهي', 'Ended'), needed: w('مطلوبة', 'Needed'), issued: w('صدرت', 'Issued'), cancelled: w('ملغاة', 'Cancelled'), answered: w('رددنا', 'Answered'),
  looking: w('نبحث عن السبب', 'Looking into it'), found: w('عرفنا السبب', 'Cause found'), watching: w('أصلح ونراقبه', 'Fixed, watching'), over: w('انتهى', 'Over'), received: w('وصل', 'Received'), checked: w('تحققنا من الهوية', 'Identity checked'), done: w('تم', 'Done'), refused: w('رفض', 'Refused'),
  told: w('أبلغنا الهيئة', 'Authority told'), approved: w('معتمدة', 'Approved'), shown: w('منشورة', 'Shown'), sending: w('جار الإرسال', 'Sending'), 'authority.checked': w('تحققنا من الجهة', 'Body checked'),
};

/** a field, by `kind.field` where it is called something else there */
export const FIELD_WORDS: Record<string, W> = {
  tags: w('وسوم، بينها فاصلة', 'Tags, with commas between'), company: w('الشركة', 'Company'), about: w('ملاحظات', 'Notes'), category: w('النوع', 'Type'), priority: w('الأولوية', 'Priority'), channel: w('وصلت عبر', 'Came by'), email: w('البريد', 'Email'), body: w('النص', 'Text'), app: w('معلومات التطبيق', 'About the app'),
  phone: w('الجوال', 'Mobile'), source: w('عرفنا من', 'Heard of us from'), seats: w('عدد المستخدمين', 'Users'), crNumber: w('السجل التجاري', 'Commercial registration'), vatNumber: w('الرقم الضريبي', 'VAT number'), startsAt: w('يبدأ في', 'Starts on'), payment: w('طريقة الدفع', 'Pays by'), url: w('رابط', 'Link'),
  what: w('المطلوب', 'What'), orderId: w('رقم الطلب', 'Order number'), number: w('رقم الفاتورة', 'Invoice number'), issuedAt: w('تاريخ الإصدار', 'Issued on'), reason: w('السبب', 'Reason'), currency: w('العملة', 'Currency'), every: w('يدفع كل', 'Paid every'), server: w('اسم الخادم في اللوحة، مثل host1', 'The server’s name in the panel, such as host1'), holder: w('من يملك الحساب ويدخل إليه', 'Who holds the account'),
  shown: w('يظهر في صفحة حالة الخدمة', 'Shown on the status page'), part: w('المتأثر', 'What is affected'), sayAr: w('ما يقرؤه العملاء بالعربية', 'What customers read, in Arabic'), sayEn: w('ما يقرؤه العملاء بالإنجليزية', 'What customers read, in English'), startedAt: w('بدأ في', 'Began on'), cause: w('السبب والحل، للفريق فقط', 'Cause and fix, for the team only'),
  reference: w('رقم المعاملة', 'Case number'), given: w('ما سلمناه', 'What was given'), people: w('عدد المتأثرين', 'People affected'), toldAuthority: w('أبلغنا سدايا', 'SDAIA was told'), toldPeople: w('أبلغنا المتأثرين', 'The people were told'), bodyAr: w('النص بالعربية', 'Text in Arabic'), bodyEn: w('النص بالإنجليزية', 'Text in English'),
  slug: w('عنوان الصفحة بأحرف إنجليزية، مثل first-steps', 'Page address, such as first-steps'), titleEn: w('العنوان بالإنجليزية', 'Title in English'), code: w('الكود بأحرف إنجليزية، مثل eid25', 'The code, such as eid25'), months: w('عدد الأشهر بهذا السعر', 'Months at this price'), uses: w('أقصى عدد من العملاء (فارغ: بلا حد)', 'Most customers who may use it (empty: no limit)'), to: w('يصل إلى', 'Goes to'), from: w('يبدأ العمل به في', 'Holds from'), subjectAr: w('العنوان بالعربية', 'Subject in Arabic'), subjectEn: w('العنوان بالإنجليزية', 'Subject in English'),
  'authority.body': w('الجهة', 'The body that asks'), 'breach.what': w('ما الذي تسرب وكيف', 'What got out, and how'), 'notice.about': w('الموضوع', 'About'), 'ticket.body': w('ما كتبه العميل', 'What the customer wrote'), 'dispute.reason': w('السبب عند البنك', 'The bank’s reason'), 'profile.about': w('نبذة وملاحظات', 'About them'),
};
/** the title's and the amount's own names in some kinds */
export const TITLE_WORDS: Record<string, W> = { lead: w('الاسم', 'Name'), profile: w('العنوان', 'Title'), article: w('العنوان بالعربية', 'Title in Arabic'), code: w('الوصف، للفريق فقط', 'What it is for, for the team only'), notice: w('الوصف، للفريق فقط', 'What it is for, for the team only'), incident: w('الوصف، للفريق فقط', 'What it is, for the team only') };
export const AMOUNT_WORDS: Record<string, W> = { code: w('سعر الشهر بالكود، بالريال', 'Price a month with the code, in riyals'), lead: w('القيمة المتوقعة بالريال', 'Expected value, in riyals'), cost: w('المبلغ بعملته', 'Amount in its currency'), other: w('المبلغ بالريال', 'Amount in riyals') };
export const DUE_WORDS: Record<string, W> = { profile: w('موعد المتابعة', 'Follow up on'), ticket: w('يرد عليه قبل', 'Answer by'), lead: w('موعد المتابعة', 'Follow up on'), contract: w('ينتهي في', 'Ends on'), dispute: w('آخر يوم للرد', 'Last day to answer'), cost: w('الدفعة القادمة', 'Next payment'), privacy: w('آخر يوم للرد', 'Last day to answer'), authority: w('آخر يوم للرد', 'Last day to answer'), breach: w('آخر موعد لإبلاغ سدايا', 'Tell SDAIA by'), code: w('آخر يوم للكود', 'The code’s last day') };

/** a choice, by `field.option` */
export const OPTION_WORDS: Record<string, W> = {
  'category.complaint': w('شكوى', 'Complaint'), 'category.problem': w('مشكلة تقنية', 'Technical problem'), 'category.billing': w('الدفع والباقة', 'Payment or plan'), 'category.account': w('الحساب والدخول', 'Account or sign-in'), 'category.suggestion': w('اقتراح', 'Suggestion'), 'category.abuse': w('إساءة استخدام', 'Abuse'),
  'category.server': w('خادم', 'Server'), 'category.hosting': w('استضافة', 'Hosting'), 'category.email': w('بريد', 'Email'), 'category.models': w('نماذج الذكاء', 'AI models'), 'category.domain': w('نطاق', 'Domain'), 'category.store': w('متجر تطبيقات', 'App store'), 'category.office': w('عمل ومكتب', 'Office'), 'category.other': w('غير ذلك', 'Other'),
  'priority.normal': w('عادية', 'Normal'), 'priority.urgent': w('عاجلة', 'Urgent'),
  'channel.email': w('البريد', 'Email'), 'channel.app': w('التطبيق', 'The app'), 'channel.website': w('الموقع', 'The website'), 'channel.phone': w('اتصال', 'Phone'), 'channel.whatsapp': w('واتساب', 'WhatsApp'), 'channel.social': w('التواصل الاجتماعي', 'Social media'),
  'source.website': w('الموقع', 'The website'), 'source.referral': w('توصية', 'A friend'), 'source.social': w('التواصل الاجتماعي', 'Social media'), 'source.event': w('فعالية', 'An event'), 'source.search': w('محرك بحث', 'A search engine'), 'source.other': w('غير ذلك', 'Other'),
  'payment.card': w('بطاقة', 'Card'), 'payment.transfer': w('تحويل بنكي', 'Bank transfer'), 'currency.SAR': w('ريال', 'Riyal'), 'currency.USD': w('دولار', 'US dollar'), 'every.month': w('شهر', 'Month'), 'every.year': w('سنة', 'Year'), 'every.once': w('مرة واحدة', 'Once'),
  'what.invoice': w('فاتورة', 'Invoice'), 'what.credit_note': w('إشعار دائن', 'Credit note'), 'what.access': w('معرفة بياناته', 'See their data'), 'what.copy': w('نسخة من بياناته', 'A copy of their data'), 'what.correct': w('تصحيح بياناته', 'Correct their data'), 'what.delete': w('حذف بياناته', 'Delete their data'), 'what.withdraw': w('سحب الموافقة', 'Withdraw consent'),
  'part.all': w('كل شيء', 'Everything'), 'part.app': w('التطبيق', 'The app'), 'part.computers': w('الكمبيوتر السحابي', 'Cloud computers'), 'part.signin': w('تسجيل الدخول', 'Signing in'), 'part.payments': w('الدفع', 'Payments'), 'part.website': w('الموقع', 'The website'), 'part.relay': w('ربط الجوال', 'The phone’s connection'),
  'about.price': w('تغيير السعر', 'A price change'), 'about.terms': w('تغيير الشروط', 'A change of terms'), 'about.service': w('تنبيه عن الخدمة', 'About the service'), 'to.paying': w('كل من يدفع', 'Everyone who pays'), 'to.all': w('كل الحسابات', 'Every account'), 'to.starter': w('باقة أساسي', 'Starter'), 'to.pro': w('باقة احترافي', 'Pro'), 'to.max': w('باقة متقدم', 'Max'), 'to.ultra': w('باقة قصوى', 'Ultra'), 'to.teams': w('مشرفو الفرق', 'Team admins'),
};

/** what the first page says is waiting (server: src/ops, `now`), in each language's own counting: Arabic has a form for one, two, 3 to 10, 11 to 99 and the hundreds */
type Counted = Record<Lang, Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }>;
export const NOW_WORDS: Record<string, Counted> = {
  incident: { ar: { one: 'يوجد عطل واحد مفتوح', two: 'يوجد عطلان مفتوحان', few: '{n} أعطال مفتوحة', many: '{n} عطلا مفتوحا', other: '{n} عطل مفتوح' }, en: { one: '{n} incident is open', other: '{n} incidents are open' } },
  serverDown: { ar: { one: 'خادم واحد لا يستجيب', two: 'خادمان لا يستجيبان', few: '{n} خوادم لا تستجيب', many: '{n} خادما لا يستجيب', other: '{n} خادم لا يستجيب' }, en: { one: '{n} server isn’t answering', other: '{n} servers aren’t answering' } },
  noServer: { ar: { other: 'لا يوجد خادم يستقبل كمبيوترات جديدة' }, en: { other: 'No server is taking new computers' } },
  notDelivered: { ar: { one: 'دفعة واحدة مدفوعة ولم تنفذ', two: 'دفعتان مدفوعتان ولم تنفذا', few: '{n} دفعات مدفوعة ولم تنفذ', many: '{n} دفعة مدفوعة ولم تنفذ', other: '{n} دفعة مدفوعة ولم تنفذ' }, en: { one: '{n} payment was taken and not delivered', other: '{n} payments were taken and not delivered' } },
  refundStuck: { ar: { one: 'استرجاع واحد لم تؤكده بوابة الدفع', two: 'استرجاعان لم تؤكدهما بوابة الدفع', few: '{n} عمليات استرجاع لم تؤكدها بوابة الدفع', many: '{n} عملية استرجاع لم تؤكدها بوابة الدفع', other: '{n} عملية استرجاع لم تؤكدها بوابة الدفع' }, en: { one: '{n} refund was never confirmed by the payment service', other: '{n} refunds were never confirmed by the payment service' } },
  declines: { ar: { one: 'عميل واحد ترفض بطاقته مرارا', two: 'عميلان ترفض بطاقاتهما مرارا', few: '{n} عملاء ترفض بطاقاتهم مرارا', many: '{n} عميلا ترفض بطاقاتهم مرارا', other: '{n} عميل ترفض بطاقاتهم مرارا' }, en: { one: '{n} customer’s card keeps being refused', other: '{n} customers’ cards keep being refused' } },
  ticket: { ar: { one: 'شكوى واحدة تنتظر ردنا', two: 'شكويان تنتظران ردنا', few: '{n} شكاوى تنتظر ردنا', many: '{n} شكوى تنتظر ردنا', other: '{n} شكوى تنتظر ردنا' }, en: { one: '{n} complaint is waiting for our answer', other: '{n} complaints are waiting for our answer' } },
  noInvoice: { ar: { one: 'دفعة واحدة بلا فاتورة', two: 'دفعتان بلا فاتورة', few: '{n} دفعات بلا فاتورة', many: '{n} دفعة بلا فاتورة', other: '{n} دفعة بلا فاتورة' }, en: { one: '{n} payment has no invoice', other: '{n} payments have no invoice' } },
};
const PLURALS: Record<Lang, Intl.PluralRules> = { ar: new Intl.PluralRules('ar'), en: new Intl.PluralRules('en') };
export function nowText(key: string, count: number, l: Lang): string {
  const forms = Object.hasOwn(NOW_WORDS, key) ? NOW_WORDS[key]![l] : undefined;
  return forms ? (forms[PLURALS[l].select(count)] ?? forms.other).replace('{n}', num(count)) : `${key}: ${num(count)}`;
}

/** what still has to be put right before real customers come (server: src/ops/reports.ts `readiness`) */
export const READY_WORDS: Record<string, W> = {
  mail: w('خدمة بريد ترسل الرسائل', 'An email service that sends'), mailTwo: w('خدمة بريد ثانية إذا توقفت الأولى', 'A second email service for when the first stops'), alerts: w('بريد يستقبل التنبيهات', 'An address that gets the alerts'), alertsElsewhere: w('بريد للتنبيهات خارج labib.bot', 'An alert address outside labib.bot'), secondOwner: w('شخص ثان موثوق بصلاحية المالك', 'A second trusted person with the owner’s role'),
  payments: w('بوابة دفع حقيقية', 'A real payment service'), offsite: w('نسخ احتياطية خارج الخوادم', 'Copies off the servers'), policies: w('اعتماد السياسات الداخلية الخمس', 'The five internal policies approved'), costs: w('تسجيل تكاليف الخوادم والاشتراكات', 'The costs of servers and services written down'),
};

const own = (m: Record<string, W>, k: string): W | undefined => (Object.hasOwn(m, k) ? m[k] : undefined);
export const kindTab = (k: string, l: Lang): string => (Object.hasOwn(KIND_WORDS, k) ? KIND_WORDS[k]!.tab[l] : k);
export const kindOne = (k: string, l: Lang): string => (Object.hasOwn(KIND_WORDS, k) ? KIND_WORDS[k]!.one[l] : k);
export const statusText = (kind: string, s: string, l: Lang): string => (own(STATUS_WORDS, `${kind}.${s}`) ?? own(STATUS_WORDS, s))?.[l] ?? s;
export const fieldText = (kind: string, f: string, l: Lang): string => (own(FIELD_WORDS, `${kind}.${f}`) ?? own(FIELD_WORDS, f))?.[l] ?? f;
export const optionText = (field: string, o: string, l: Lang): string => own(OPTION_WORDS, `${field}.${o}`)?.[l] ?? o;
export const titleText = (kind: string, l: Lang): string => own(TITLE_WORDS, kind)?.[l] ?? OPS[l].title;
export const amountText = (kind: string, l: Lang): string => (own(AMOUNT_WORDS, kind) ?? AMOUNT_WORDS.other!)[l];
export const dueText = (kind: string, l: Lang): string => own(DUE_WORDS, kind)?.[l] ?? OPS[l].due;
export const readyText = (key: string, l: Lang): string => own(READY_WORDS, key)?.[l] ?? key;
