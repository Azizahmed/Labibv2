/**
 * Every word the site shows, in English and Arabic side by side. Pages read them with `t()` and, for counts, `tn()`
 * (Arabic's six plural forms `_zero _one _two _few _many _other`; English's `_one _other`). Digits stay Latin in both
 * languages. test/strings.test.ts holds every entry to: both languages present, the same `{params}`, no Arabic-Indic
 * digits.
 */
export type Lang = 'ar' | 'en';
export const LANGS: readonly Lang[] = ['ar', 'en'];

type Entry = { en: string; ar: string };

export const STRINGS = {
  // the language switch names the other language in its own script
  'lang.other': { en: 'العربية', ar: 'English' },
  'lang.otherLabel': { en: 'اقرأ الموقع بالعربية', ar: 'Read the site in English' },
  'brand.name': { en: 'Labib', ar: 'لبيب' },
  'brand.home': { en: 'Labib, home', ar: 'لبيب، الصفحة الرئيسية' },

  'nav.main': { en: 'Main', ar: 'القائمة الرئيسية' },
  'nav.menu': { en: 'Menu', ar: 'القائمة' },
  'nav.skip': { en: 'Skip to content', ar: 'تجاوز إلى المحتوى' },
  'nav.work': { en: 'What agents do', ar: 'أعمال الوكلاء' },
  'nav.plans': { en: 'Plans', ar: 'الباقات' },
  'nav.download': { en: 'Download', ar: 'التنزيل' },
  'nav.questions': { en: 'Common questions', ar: 'الأسئلة الشائعة' },
  'nav.account': { en: 'Sign in', ar: 'تسجيل الدخول' },
  'nav.cta': { en: 'Download Labib', ar: 'تنزيل لبيب' },

  'meta.home.title': { en: 'Labib: AI agents for work', ar: 'لبيب: وكلاء ذكاء اصطناعي للعمل' },
  'meta.home.description': {
    en: 'AI agents that prepare quotations, write to customers and organise meetings, in Arabic and English. Free on your own computer.',
    ar: 'وكلاء ذكاء اصطناعي يجهّزون عروض الأسعار ويكتبون رسائل العملاء وينظّمون الاجتماعات، بالعربية والإنجليزية. مجاني على كمبيوترك.',
  },
  'meta.pricing.title': { en: 'Plans and prices · Labib', ar: 'الباقات والأسعار · لبيب' },
  'meta.pricing.description': {
    en: 'Labib is free on your computer. A cloud computer, which works even after you close yours, starts at {price} SAR a month, VAT included.',
    ar: 'لبيب مجاني على كمبيوترك. والكمبيوتر السحابي، الذي يعمل حتى بعد إغلاق كمبيوترك، يبدأ من {price} ر.س شهريا شاملة الضريبة.',
  },
  'meta.download.title': { en: 'Download · Labib', ar: 'التنزيل · لبيب' },
  'meta.download.description': {
    en: 'Labib for Windows and Android, and in the browser for subscribers.',
    ar: 'تنزيل لبيب لنظام Windows وتطبيق Android، وفتحه من المتصفح للمشتركين.',
  },
  'meta.account.title': { en: 'My Account · Labib', ar: 'حسابي · لبيب' },
  'meta.account.description': {
    en: 'Manage your subscription, cloud computer, invoices and account security.',
    ar: 'إدارة الاشتراك والكمبيوتر السحابي والفواتير وأمان الحساب.',
  },
  'meta.admin.title': { en: 'Labib panel', ar: 'لوحة لبيب' },
  'meta.admin.description': {
    en: 'For Labib’s operators only: customers, teams, payments, servers and the audit log.',
    ar: 'لمشغلي لبيب فقط: العملاء والفرق والمدفوعات والخوادم وسجل الإجراءات.',
  },
  'meta.legal.terms': { en: 'The terms for using Labib, its phone app and its cloud computers.', ar: 'شروط استخدام لبيب وتطبيق الجوال والكمبيوتر السحابي.' },
  'meta.legal.privacy': {
    en: 'What Labib keeps, where it lives and who processes it, under the Saudi Personal Data Protection Law.',
    ar: 'البيانات التي يحفظها لبيب، وأين تُحفظ، ومن يعالجها، وفق نظام حماية البيانات الشخصية.',
  },
  'meta.legal.refunds': { en: 'How to cancel a subscription, and when a payment is refunded.', ar: 'طريقة إلغاء الاشتراك، وحالات استرجاع المبلغ.' },
  'meta.legal.acceptable-use': { en: 'What Labib, its cloud computers and your agents may not be used for.', ar: 'ما لا يجوز استخدام لبيب وكمبيوتراته السحابية ووكلائك فيه.' },
  'meta.notFound.title': { en: 'Page not found · Labib', ar: 'الصفحة غير موجودة · لبيب' },

  // ---------- home: the first screen ----------
  'hero.title': { en: 'AI agents for work', ar: 'وكلاء ذكاء اصطناعي للعمل' },
  'hero.sub': {
    en: 'Agents prepare quotations, write to customers, and organise appointments and minutes. Message them and review their work from your computer or phone.',
    ar: 'يجهّز الوكلاء عروض الأسعار، ويكتبون رسائل العملاء، وينظّمون المواعيد ومحاضر الاجتماعات. تراسلهم وتراجع عملهم من الكمبيوتر أو الجوال.',
  },
  'hero.cta': { en: 'Download for Windows', ar: 'تنزيل لنظام Windows' },
  'hero.plans': { en: 'Plans and prices', ar: 'الباقات والأسعار' },
  'hero.free': { en: 'Free on your own computer. No account or card needed.', ar: 'مجاني على كمبيوترك، ولا يحتاج إلى حساب أو بطاقة.' },

  // the app's window in the first screen: a sales team on one job, waiting for a decision. The buttons work
  'demo.label': { en: 'An example from inside Labib', ar: 'مثال من داخل لبيب' },
  'demo.hint': { en: 'An example from inside Labib. Try allowing or rejecting it.', ar: 'مثال من داخل لبيب. جرّب السماح أو الرفض.' },
  'demo.workspace': { en: 'Work', ar: 'العمل' },
  'demo.lead.line': { en: 'Hands out the work', ar: 'يوزّع العمل' },
  'demo.finder.line': { en: 'Looking for buyers', ar: 'تبحث عن عملاء' },
  'demo.writer.line': { en: 'Needs you', ar: 'يحتاج إليك' },
  'demo.quoter.line': { en: 'Finished the quotation', ar: 'جهّزت العرض' },
  'demo.keeper.line': { en: 'Free', ar: 'متفرّغ' },
  'demo.me': { en: 'We got a request for 40 office chairs. Prepare the quotation and send it today.', ar: 'وصلنا طلب 40 كرسي مكتب. جهّزوا عرض السعر وأرسلوه اليوم.' },
  'demo.lead.says': { en: '{quoter} will prepare the quotation, and {writer} will write the message.', ar: '{quoter} تجهّز العرض، و{writer} يكتب الرسالة.' },
  'demo.quoter.says': { en: 'It’s ready, with VAT on its own line.', ar: 'العرض جاهز، والضريبة في سطر مستقل.' },
  'demo.quote.title': { en: 'Quotation: 40 office chairs', ar: 'عرض سعر: 40 كرسي مكتب' },
  'demo.quote.example': { en: 'Example', ar: 'مثال' },
  'demo.quote.line': { en: '40 chairs × 450', ar: '40 كرسي × 450' },
  'demo.quote.vat': { en: 'VAT 15%', ar: 'ضريبة القيمة المضافة 15%' },
  'demo.quote.total': { en: 'Total', ar: 'الإجمالي' },
  'demo.ask': { en: '{name} wants to send the quotation to the customer', ar: 'يطلب {name} إرسال عرض السعر إلى العميل' },
  'demo.allow': { en: 'Allow once', ar: 'السماح مرة واحدة' },
  'demo.reject': { en: 'Reject', ar: 'رفض' },
  'demo.sending': { en: '{name} is sending', ar: '{name} سيرسل الآن' },
  'demo.undo': { en: 'Undo', ar: 'تراجع' },
  'demo.sent': { en: 'Sent. {name} is watching for the reply.', ar: 'أُرسل العرض. {name} يتابع الرد.' },
  'demo.rejected': { en: 'Nothing was sent. Tell {name} what to change.', ar: 'لم يُرسل شيء. أخبر {name} بما تريد تغييره.' },
  'demo.again': { en: 'Replay the example', ar: 'إعادة المثال' },

  // ---------- home: work to hand over ----------
  'work.title': { en: 'What agents do', ar: 'أعمال الوكلاء' },
  'work.sub': {
    en: 'Agents ready to add, each with an example of what to ask. Message them the way you’d message a colleague.',
    ar: 'وكلاء جاهزون للإضافة، ومع كل وكيل مثال على ما يمكن طلبه منه. تراسلهم كما تراسل زميلا.',
  },
  'work.business': { en: 'Small businesses', ar: 'المنشآت الصغيرة' },
  'work.office': { en: 'Meetings and files', ar: 'الاجتماعات والملفات' },
  'work.vat': { en: 'Check my VAT return before I file it.', ar: 'راجع إقرار الضريبة قبل أن أرفعه.' },
  'work.tenders': { en: 'Each morning, show me new Etimad tenders that fit my business.', ar: 'أعطني كل صباح المنافسات الجديدة في منصة اعتماد التي تناسب نشاطي.' },
  'work.followUp': { en: 'Write a follow-up to every customer who hasn’t replied this week.', ar: 'اكتب متابعة لكل عميل لم يرد هذا الأسبوع.' },
  'work.minutes': { en: 'Turn my notes into minutes, with each decision and who owns it.', ar: 'حوّل ملاحظاتي إلى محضر فيه القرارات والمسؤول عن كل قرار.' },
  'work.sheet': { en: 'Check this spreadsheet before the management meeting.', ar: 'دقّق هذا الجدول قبل اجتماع الإدارة.' },
  'work.day': { en: 'Plan my day every morning: meetings, tasks, and what to prepare for.', ar: 'رتّب لي يومي كل صباح: الاجتماعات والمهام وما أستعد له.' },
  'quote.of': { en: '“{text}”', ar: '«{text}»' },
  'work.teams': { en: 'Ready-made teams', ar: 'الفرق الجاهزة' },
  // the team shown first, for someone starting a business; its name, sentence and agents come from the catalogue
  'work.founding': { en: 'Starting a business in Saudi Arabia', ar: 'تأسيس منشأة في السعودية' },
  'work.founding.0': { en: 'Leads the team', ar: 'يقود الفريق' },
  'work.founding.1': { en: 'Books, zakat and VAT', ar: 'الدفاتر والزكاة والضريبة' },
  'work.founding.2': { en: 'Contracts', ar: 'العقود' },
  'work.founding.3': { en: 'Hiring and wages', ar: 'التوظيف والأجور' },
  'work.founding.4': { en: 'Cash and funding', ar: 'النقد والتمويل' },
  'work.founding.5': { en: 'The product', ar: 'المنتج' },
  'work.founding.6': { en: 'Name and marketing', ar: 'العلامة والتسويق' },
  'work.founding.7': { en: 'First customers', ar: 'أول العملاء' },
  // the counts come from the catalogue itself (lib/catalogue.ts `counts`)
  'work.counts': {
    en: 'Labib has {teams} ready-made teams, {starters} agents that work on their own, and {skills} skills. You can also create an agent from scratch.',
    ar: 'في لبيب {teams} فريقا جاهزا، و{starters} وكيلا يعمل كل منهم وحده، و{skills} مهارة. ويمكن إنشاء وكيل من البداية.',
  },
  'work.cta': { en: 'Download Labib', ar: 'تنزيل لبيب' },

  // ---------- home: who decides ----------
  'ask.title': { en: 'Agent permissions', ar: 'أذونات الوكلاء' },
  'ask.sub': {
    en: 'Each agent has a setting for when it asks you. Start with “{first}”, then allow more once you trust its work.',
    ar: 'لكل وكيل إعداد يحدد متى يستأذنك. ابدأ بـ «{first}»، ثم وسّع أذوناته عندما تثق بعمله.',
  },
  'ask.start': { en: 'Suggested to start', ar: 'الإعداد المقترح للبداية' },
  // the four choices, in the app's own words (labib/packages/ui/src/appWords/strings.ts; test/facts.test.ts holds them to it)
  'mode.default': { en: 'Ask first', ar: 'يستأذن أولا' },
  'mode.default.desc': { en: 'Asks before changing files or running commands.', ar: 'يستأذنك قبل أن يغيّر الملفات أو يشغّل الأوامر.' },
  'mode.acceptEdits': { en: 'Accept edits', ar: 'قبول التعديلات' },
  'mode.acceptEdits.desc': { en: 'Changes files freely. Asks before anything else.', ar: 'يغيّر الملفات بحرية، ويستأذنك قبل أي شيء آخر.' },
  'mode.auto': { en: 'Auto', ar: 'تلقائي' },
  'mode.auto.desc': { en: 'Goes ahead with safe actions on its own and asks you about the rest.', ar: 'يمضي في الخطوات الآمنة وحده، ويسألك عن الباقي.' },
  'mode.bypassPermissions': { en: 'Full access', ar: 'وصول كامل' },
  'mode.bypassPermissions.desc': { en: 'Runs everything without asking.', ar: 'ينفّذ كل شيء دون أن يسأل.' },
  // the countdown (labib/packages/outward): what it holds, and what it doesn't
  'undo.body': {
    en: 'Before an agent sends, posts, pays or deletes in a connected app, it waits {seconds} seconds and shows Undo on your computer and phone. You can set the wait from {min} to {max} seconds.',
    ar: 'قبل أن يرسل الوكيل أو ينشر أو يدفع أو يحذف في تطبيق مربوط، ينتظر {seconds} ثوان ويظهر زر التراجع على الكمبيوتر والجوال. يمكن ضبط المدة من {min} إلى {max} ثانية.',
  },
  'undo.limit': {
    en: 'With “{full}”, some commands on the computer itself run without this wait.',
    ar: 'مع «{full}»، قد تُنفّذ بعض الأوامر على الكمبيوتر نفسه بلا مهلة.',
  },
  'undo.left': { en: '{seconds}s', ar: '{seconds} ث' },

  // ---------- home: the tools beside the chat ----------
  'kit.title': { en: 'Labib’s tools', ar: 'أدوات لبيب' },
  'kit.label': { en: 'Labib’s tools', ar: 'أدوات لبيب' },
  'kit.office': { en: 'Office manager', ar: 'مدير المكتب' },
  'kit.office.title': { en: 'Agent status', ar: 'متابعة عمل الوكلاء' },
  'kit.office.body': {
    en: 'An agent that comes with Labib. It tells you what each agent is working on and what needs your approval, and passes requests to the right agent. It can’t approve anything for you.',
    ar: 'وكيل موجود في لبيب من البداية. يخبرك بما يعمل عليه كل وكيل وما ينتظر موافقتك، ويحوّل طلبك إلى الوكيل المناسب. لا يمكنه الموافقة بدلا منك.',
  },
  'kit.office.q': { en: 'What’s going on?', ar: 'ما الذي يجري الآن؟' },
  'kit.office.a': { en: 'One thing is waiting for you.', ar: 'أمر واحد ينتظر قرارك.' },
  'kit.office.working': { en: 'Working', ar: 'يعمل' },
  'kit.office.waiting': { en: 'Waiting for your OK', ar: 'ينتظر موافقتك' },
  'kit.office.free': { en: 'Free', ar: 'متفرّغ' },
  'kit.learn': { en: 'Learning', ar: 'التعلّم' },
  'kit.learn.title': { en: 'Agent memory', ar: 'ذاكرة الوكيل' },
  'kit.learn.body': {
    en: 'When you correct an agent or tell it how you like things done, it saves that to its memory and tells you. If it misunderstood, press Undo.',
    ar: 'عندما تصحّح للوكيل أو تخبره بطريقة العمل التي تفضلها، يحفظها في ذاكرته ويخبرك. إذا أخطأ الفهم، فاضغط «تراجع».',
  },
  'kit.learn.me': { en: 'Always write amounts in riyals, with VAT on its own line.', ar: 'اكتب المبالغ بالريال دائما، والضريبة في سطر مستقل.' },
  'kit.learn.says': { en: 'I’ve changed the quotation.', ar: 'عدّلت العرض.' },
  'kit.learn.line': { en: 'Learned: amounts in riyals, VAT on its own line', ar: 'تعلّمتُ: المبالغ بالريال، والضريبة في سطر مستقل' },
  'kit.tasks': { en: 'Tasks', ar: 'المهام' },
  'kit.tasks.title': { en: 'Tasks suggested from chats', ar: 'المهام المقترحة من المحادثات' },
  'kit.tasks.body': { en: 'Agents suggest tasks from what is said in a chat. Add each one to your list or delete it.', ar: 'يقترح الوكلاء مهام مما يرد في المحادثة. تضيف المهمة إلى قائمتك أو تحذفها.' },
  'kit.tasks.one': { en: 'Send the signed contract', ar: 'إرسال العقد الموقّع' },
  'kit.tasks.from': { en: 'Suggested by {name} from a chat', ar: 'اقترحها {name} من المحادثة' },
  'kit.tasks.keep': { en: 'Add', ar: 'إضافة' },
  'kit.tasks.dismiss': { en: 'Delete', ar: 'حذف' },
  'kit.tasks.two': { en: 'Renew the car registration', ar: 'تجديد استمارة السيارة' },
  'kit.tasks.today': { en: 'Today', ar: 'اليوم' },
  'kit.tasks.three': { en: 'Review the quarterly report', ar: 'مراجعة التقرير الربعي' },
  'kit.tasks.thursday': { en: 'Thursday', ar: 'الخميس' },
  'kit.tasks.done': { en: 'Pay the electricity bill', ar: 'سداد فاتورة الكهرباء' },
  'kit.routines': { en: 'Routines', ar: 'الروتينات' },
  'kit.routines.title': { en: 'Scheduled work', ar: 'الأعمال المجدولة' },
  'kit.routines.body': {
    en: 'Work that repeats at a set time. On your own computer, routines run while it’s on. With a subscription they run at any hour.',
    ar: 'عمل يتكرر في موعد محدد. على كمبيوترك تعمل الروتينات ما دام مفتوحا، ومع الاشتراك تعمل في أي ساعة.',
  },
  'kit.routines.brief': { en: 'Morning brief', ar: 'موجز الصباح' },
  'kit.routines.briefWhen': { en: 'Workdays, 7:00 AM', ar: 'أيام العمل 7:00 ص' },
  'kit.routines.tenders': { en: 'Tender watch', ar: 'رصد المنافسات' },
  'kit.routines.tendersWhen': { en: 'Workdays, 8:00 AM', ar: 'أيام العمل 8:00 ص' },
  'kit.routines.open': { en: 'Open items', ar: 'البنود المفتوحة' },
  'kit.routines.openWhen': { en: 'Thursdays, 1:00 PM', ar: 'كل خميس 1:00 م' },
  'kit.flows': { en: 'Workflows', ar: 'سير العمل' },
  'kit.flows.title': { en: 'Work in steps', ar: 'خطوات العمل بالترتيب' },
  'kit.flows.body': { en: 'For work that passes through several agents in the same order. Any step can wait for your approval.', ar: 'للعمل الذي يمر على أكثر من وكيل بالترتيب نفسه. ويمكن أن تنتظر أي خطوة موافقتك.' },
  'kit.flows.one': { en: 'New request', ar: 'طلب جديد' },
  'kit.flows.two': { en: '{name} prepares it', ar: '{name} تجهّز العرض' },
  'kit.flows.three': { en: 'You approve', ar: 'توافق أنت' },
  'kit.flows.four': { en: '{name} sends it', ar: '{name} يرسله' },
  'kit.notes': { en: 'Notes', ar: 'الملاحظات' },
  'kit.notes.title': { en: 'Notes agents can read', ar: 'الملاحظات المتاحة للوكلاء' },
  'kit.notes.body': { en: 'Write a note, then ask an agent to summarise or finish it.', ar: 'اكتب ملاحظة، ثم اطلب من وكيل تلخيصها أو إكمالها.' },
  'kit.notes.name': { en: 'Supplier meeting', ar: 'اجتماع المورّد' },
  'kit.notes.text': { en: 'Agreed on delivery on Sunday. Still need the account number and a copy of the registration.', ar: 'اتفقنا على التسليم يوم الأحد. ينقصنا رقم الحساب وصورة السجل.' },
  'kit.pages': { en: 'Pages', ar: 'الصفحات' },
  'kit.pages.title': { en: 'Reports and dashboards', ar: 'التقارير واللوحات' },
  'kit.pages.body': { en: 'Ask for a report or a dashboard and the agent makes it as a page. Then ask it for any change.', ar: 'اطلب تقريرا أو لوحة، فينشئها الوكيل صفحة. ثم اطلب منه أي تعديل عليها.' },
  'kit.pages.name': { en: 'This month’s sales', ar: 'مبيعات الشهر' },

  // ---------- home: what a subscription is for ----------
  'cloud.title': { en: 'Cloud computer', ar: 'الكمبيوتر السحابي' },
  'cloud.sub': {
    en: 'In the free version, agents work while your computer is on. With a subscription they work on a cloud computer, even after you close yours.',
    ar: 'في النسخة المجانية يعمل الوكلاء ما دام كمبيوترك مفتوحا. ومع الاشتراك يعملون على كمبيوتر سحابي، حتى بعد إغلاق كمبيوترك.',
  },
  'cloud.own': { en: 'Your computer', ar: 'كمبيوترك' },
  'cloud.own.on': { en: 'It’s on, and the agents on it are working.', ar: 'مفتوح، والوكلاء عليه يعملون.' },
  'cloud.own.off': { en: 'It’s off. The agents on it wait until you open it.', ar: 'مغلق، والوكلاء عليه ينتظرون حتى تفتحه.' },
  'cloud.theirs': { en: 'Cloud computer', ar: 'الكمبيوتر السحابي' },
  'cloud.theirs.line': { en: 'Works at any hour, and sleeps when there is nothing to do. Comes with a subscription.', ar: 'يعمل في أي ساعة، ويدخل في السكون عندما لا يوجد عمل. متاح مع الاشتراك.' },
  'cloud.close': { en: 'Close your computer', ar: 'إغلاق كمبيوترك' },
  'cloud.open': { en: 'Open your computer', ar: 'فتح كمبيوترك' },
  'cloud.get.computer': { en: 'A cloud computer of your own', ar: 'كمبيوتر سحابي مستقل' },
  'cloud.get.computer.body': { en: 'It isn’t shared with other customers, and agents can work on it day or night.', ar: 'لا يشاركك فيه عميل آخر، ويعمل عليه الوكلاء ليلا ونهارا.' },
  'cloud.get.open': { en: 'Open it from any device', ar: 'الفتح من أي جهاز' },
  'cloud.get.open.body': { en: 'Your computer, your phone or a browser.', ar: 'من الكمبيوتر أو الجوال أو المتصفح.' },
  'cloud.get.channels': { en: 'WhatsApp and Microsoft Teams', ar: 'WhatsApp وMicrosoft Teams' },
  'cloud.get.channels.body': { en: 'Message agents there, as well as in Telegram, Slack and Discord from the free version.', ar: 'مراسلة الوكلاء منهما، إضافة إلى Telegram وSlack وDiscord المتاحة في النسخة المجانية.' },
  'cloud.get.voice': { en: 'Monthly voice hours', ar: 'ساعات صوتية شهرية' },
  'cloud.get.voice.body': { en: 'From {min} to {max} hours of calls with agents, depending on the plan. A free account has {free} minutes to try it.', ar: 'من {min} إلى {max} ساعة من المكالمات مع الوكلاء، حسب الباقة. وفي الحساب المجاني {free} دقيقة للتجربة.' },
  'cloud.get.share': { en: 'Share an agent with a link', ar: 'مشاركة وكيل برابط' },
  'cloud.get.share.body': { en: 'Anyone you send the link to can use the agent.', ar: 'يستخدم الوكيل كل من ترسل إليه الرابط.' },
  'cloud.get.end': { en: 'After a plan ends', ar: 'بعد انتهاء الباقة' },
  'cloud.get.end.body': { en: 'What’s on the cloud computer is kept for {days} days. In that time you can download it or subscribe again.', ar: 'تبقى ملفات الكمبيوتر السحابي محفوظة {days} يوما. يمكن خلالها تنزيلها أو تجديد الاشتراك.' },
  // said only when WHOLE_LABIB_IN_CLOUD is on (lib/switches.ts)
  'whole.sub': {
    en: 'Free Labib works while your computer is on. With a subscription your whole Labib moves to the cloud and carries on when you close your computer.',
    ar: 'في النسخة المجانية يعمل لبيب ما دام كمبيوترك مفتوحا. ومع الاشتراك ينتقل لبيب كله إلى السحابة، ويستمر العمل بعد إغلاق كمبيوترك.',
  },
  'whole.get': { en: 'Your whole Labib moves to the cloud', ar: 'نقل لبيب كله إلى السحابة' },
  'whole.get.body': { en: 'Your agents, chats and files go with it. A copy comes down to your computer once a day.', ar: 'ينتقل معه الوكلاء والمحادثات والملفات. وتُنزّل نسخة إلى كمبيوترك مرة كل يوم.' },
  'whole.end.body': { en: 'Labib goes back to your computer with everything in it, and the cloud keeps its copy for {days} days.', ar: 'يعود لبيب إلى كمبيوترك بكل ما فيه، وتبقى نسخة السحابة محفوظة {days} يوما.' },
  'cloud.cta': { en: 'View plans', ar: 'عرض الباقات' },
  'cloud.from': { en: 'From {price} SAR a month, VAT included.', ar: 'من {price} ر.س شهريا، شاملة الضريبة.' },
  // the same line while the server's catalog has the offer on ({line}: lib/offer.ts)
  'cloud.offer': { en: 'Pre-launch offer on Starter: {line}.', ar: 'عرض ما قبل الإطلاق على باقة «أساسي»: {line}.' },

  // ---------- devices: home and download ----------
  'devices.title': { en: 'Supported devices', ar: 'الأجهزة المدعومة' },
  'devices.sub': {
    en: 'The phone app shows your chats and what needs your approval. The connection between it and your computer is encrypted end to end.',
    ar: 'يعرض تطبيق الجوال المحادثات وما ينتظر موافقتك. والاتصال بينه وبين كمبيوترك مشفّر من طرف إلى طرف.',
  },
  'devices.now': { en: 'Available', ar: 'متاح' },
  'devices.subscribers': { en: 'For subscribers', ar: 'للمشتركين' },
  'devices.soon': { en: 'Coming soon', ar: 'قريبا' },
  'devices.windows': { en: 'Labib and the agents run on it. Start here.', ar: 'عليه يعمل لبيب والوكلاء. ابدأ به.' },
  'devices.android': { en: 'An app you download from this site.', ar: 'تطبيق يُنزّل من هذا الموقع.' },
  'devices.web': { en: 'Web browser', ar: 'المتصفح' },
  'devices.web.line': { en: 'Opens your cloud computer, with nothing to install.', ar: 'يفتح الكمبيوتر السحابي بلا تثبيت.' },
  'devices.chrome': { en: 'Chrome extension', ar: 'إضافة Chrome' },
  'devices.chrome.line': { en: 'Shares the tab you pick with an agent.', ar: 'تشارك مع الوكيل التبويب الذي تختاره.' },
  'devices.iphone.line': { en: 'In testing.', ar: 'قيد التجربة.' },
  'devices.all': { en: 'Devices and how to install', ar: 'الأجهزة وطريقة التثبيت' },
  'devices.phoneLabel': { en: 'Labib on a phone, with {name} waiting for your approval', ar: 'لبيب على الجوال، و{name} ينتظر موافقتك' },
  'devices.chats': { en: 'Chats', ar: 'المحادثات' },

  // who hosts what, and where (the owner's decision, 2026-12-23): no price is set for hosting in Saudi Arabia
  'hosting.title': { en: 'A cloud computer inside Saudi Arabia', ar: 'كمبيوتر سحابي داخل السعودية' },
  'hosting.business': {
    en: 'Available for team plans on request, at a different price. Account data is kept in Saudi Arabia on every plan. The other cloud computers run in different countries.',
    ar: 'متاح لباقات الفرق عند الطلب، وبسعر مختلف. بيانات الحساب محفوظة في السعودية في كل الباقات. أما الكمبيوترات السحابية الأخرى فتعمل في دول مختلفة.',
  },
  'hosting.cta': { en: 'Contact Labib', ar: 'مراسلة لبيب' },

  // ---------- home: questions ----------
  'faq.title': { en: 'Common questions', ar: 'الأسئلة الشائعة' },
  'faq.sub': { en: 'For other questions: {email}', ar: 'للأسئلة الأخرى: {email}' },
  'faq.free.q': { en: 'Is Labib free?', ar: 'هل لبيب مجاني؟' },
  'faq.free.a': {
    en: 'Yes, on your own computer, with as many agents as you like. You pay only for a cloud computer that works after you close yours, or for more voice time than the free {minutes} minutes.',
    ar: 'نعم، على كمبيوترك وبأي عدد من الوكلاء. الاشتراك مطلوب فقط لكمبيوتر سحابي يعمل بعد إغلاق كمبيوترك، أو لوقت صوتي أكثر من {minutes} دقيقة المجانية.',
  },
  'faq.ai.q': { en: 'Which AI models can I use?', ar: 'ما نماذج الذكاء الاصطناعي المتاحة؟' },
  'faq.ai.a': {
    en: 'There are free models that need no account. You can also connect your account with a provider, such as Claude Code or Codex, and the provider bills you directly. A Labib plan doesn’t include those accounts.',
    ar: 'توجد نماذج مجانية لا تحتاج إلى حساب. ويمكن ربط حسابك لدى مزوّد مثل Claude Code أو Codex، ويحاسبك المزوّد مباشرة. باقة لبيب لا تشمل هذه الحسابات.',
  },
  'faq.apps.q': { en: 'Which apps can agents work in?', ar: 'ما التطبيقات التي يعمل عليها الوكلاء؟' },
  'faq.apps.a': {
    en: 'Over 1,500, including Gmail, Google Sheets, Excel and Slack. You sign in to each one through a service called Composio, and some ask for a key of your own. You can turn any app off for any agent.',
    ar: 'أكثر من 1,500 تطبيق، منها Gmail وGoogle Sheets وExcel وSlack. تسجّل الدخول إلى كل تطبيق عبر خدمة Composio، وبعض التطبيقات يطلب مفتاحا خاصا بك. ويمكن إيقاف أي تطبيق عن أي وكيل.',
  },
  'faq.data.q': { en: 'Where are chats and files kept?', ar: 'أين تُحفظ المحادثات والملفات؟' },
  'faq.data.a': {
    en: 'On the computer the agents run on, either yours or your cloud computer. The account servers don’t store chats, agents’ memory or files. What an agent works on is sent to the AI model it uses.',
    ar: 'على الكمبيوتر الذي يعمل عليه الوكلاء، سواء كان كمبيوترك أو كمبيوترك السحابي. خوادم الحسابات لا تخزّن المحادثات ولا ذاكرة الوكلاء ولا الملفات. لكن ما يعمل عليه الوكيل يُرسل إلى نموذج الذكاء الاصطناعي الذي يستخدمه.',
  },
  'faq.hosting.q': { en: 'Is the data kept in Saudi Arabia?', ar: 'هل البيانات محفوظة في السعودية؟' },
  'faq.hosting.a': {
    en: 'Account data is: your name, email, plan and payment records. Cloud computers run in different countries, so what’s on yours may be outside the Kingdom. One inside Saudi Arabia is available for team plans on request, at a different price.',
    ar: 'بيانات الحساب نعم، وهي الاسم والبريد والباقة وسجل المدفوعات. أما الكمبيوترات السحابية فتعمل في دول مختلفة، وقد تكون ملفات كمبيوترك السحابي خارج المملكة. ويتوفر كمبيوتر داخل السعودية لباقات الفرق عند الطلب، وبسعر مختلف.',
  },
  'faq.arabic.q': { en: 'Does it work in Arabic?', ar: 'هل يدعم لبيب العربية؟' },
  'faq.arabic.a': {
    en: 'Yes. The app, the ready-made teams and the skills come in Arabic and English, and you can write to agents in either.',
    ar: 'نعم. التطبيق والفرق الجاهزة والمهارات متاحة بالعربية والإنجليزية، ويمكن مراسلة الوكلاء بأي منهما.',
  },
  'faq.os.q': { en: 'Is there a version for Mac or iPhone?', ar: 'هل توجد نسخة لـ Mac أو iPhone؟' },
  'faq.os.a': {
    en: 'Not now. Labib runs on Windows, on Android phones and, for subscribers, in a web browser. The iPhone app is in testing.',
    ar: 'ليس الآن. يعمل لبيب على Windows وجوالات Android، ومن المتصفح للمشتركين. تطبيق iPhone قيد التجربة.',
  },
  'faq.cancel.q': { en: 'Can I cancel a subscription?', ar: 'هل يمكن إلغاء الاشتراك؟' },
  'faq.cancel.a': {
    en: 'Yes, at any time, from the app or your account page. If you ask within {days} days of your first payment, you get all of it back.',
    ar: 'نعم، في أي وقت من التطبيق أو صفحة الحساب. ويُعاد المبلغ كاملا إذا طلبته خلال {days} يوما من أول دفعة.',
  },

  'closing.title': { en: 'Download Labib', ar: 'تنزيل لبيب' },
  'closing.free': { en: 'Free on your own computer.', ar: 'مجاني على كمبيوترك.' },

  // ---------- pricing ----------
  'pricing.title': { en: 'Plans and prices, from {price} SAR a month', ar: 'الباقات والأسعار، من {price} ر.س شهريا' },
  'pricing.sub': {
    en: 'Prices include VAT. You can cancel at any time, and your first payment is refunded in full if you ask within {days} days.',
    ar: 'الأسعار شاملة ضريبة القيمة المضافة. يمكن الإلغاء في أي وقت، وتُعاد أول دفعة كاملة إذا طلبتها خلال {days} يوما.',
  },
  'pricing.compare': { en: 'Free and subscription', ar: 'المجاني والاشتراك' },
  'pricing.free': { en: 'Free', ar: 'المجاني' },
  'pricing.free.on': { en: 'On your own computer', ar: 'على كمبيوترك' },
  'pricing.paid': { en: 'With a subscription', ar: 'مع الاشتراك' },
  'pricing.paid.on': { en: 'On a separate cloud computer', ar: 'على كمبيوتر سحابي مستقل' },
  'row.when': { en: 'When your agents work', ar: 'وقت عمل الوكلاء' },
  'row.when.free': { en: 'While your computer is on', ar: 'ما دام كمبيوترك مفتوحا' },
  'row.when.paid': { en: 'At any hour, even with your computer off', ar: 'في أي ساعة، حتى بعد إغلاق كمبيوترك' },
  'row.where': { en: 'Devices for using Labib', ar: 'أجهزة استخدام لبيب' },
  'row.where.free': { en: 'Your computer, and your phone while the computer is on', ar: 'كمبيوترك، وجوالك ما دام كمبيوترك مفتوحا' },
  'row.where.paid': { en: 'Your computer, your phone and a browser, at any time', ar: 'كمبيوترك وجوالك والمتصفح، في أي وقت' },
  'row.channels': { en: 'Apps for messaging agents', ar: 'تطبيقات مراسلة الوكلاء' },
  'row.channels.free': { en: 'Telegram, Slack and Discord', ar: 'Telegram وSlack وDiscord' },
  'row.channels.paid': { en: 'WhatsApp and Microsoft Teams, as well as the free ones', ar: 'WhatsApp وMicrosoft Teams، إضافة إلى تطبيقات المجاني' },
  'row.agents': { en: 'Number of agents', ar: 'عدد الوكلاء' },
  'row.agents.free': { en: 'No limit', ar: 'بلا حد' },
  'row.agents.paid': { en: 'No limit. From {min} to {max} work at the same time, depending on the plan', ar: 'بلا حد. يعمل منهم من {min} إلى {max} في الوقت نفسه، حسب الباقة' },
  'row.voice': { en: 'Voice calls', ar: 'المكالمات الصوتية' },
  'row.voice.free': { en: '{free} minutes, once for each account', ar: '{free} دقيقة مرة واحدة لكل حساب' },
  'row.voice.paid': { en: 'From {min} to {max} hours every month, depending on the plan', ar: 'من {min} إلى {max} ساعة كل شهر، حسب الباقة' },
  'row.ai': { en: 'The AI', ar: 'الذكاء الاصطناعي' },
  'row.ai.free': { en: 'Free models, or your own account with a provider', ar: 'نماذج مجانية، أو حسابك لدى مزوّد' },
  'row.ai.paid': { en: 'The same. Your plan doesn’t include accounts with AI providers', ar: 'كما في المجاني. الباقة لا تشمل حسابات مزوّدي الذكاء الاصطناعي' },
  'row.whole': { en: 'Data', ar: 'البيانات' },
  'row.whole.free': { en: 'On your computer', ar: 'على كمبيوترك' },
  'row.whole.paid': { en: 'Your whole Labib in the cloud, with a copy sent to your computer once a day', ar: 'لبيب كله في السحابة، وتُنزّل نسخة إلى كمبيوترك مرة كل يوم' },

  'pricing.choose': { en: 'Plans', ar: 'الباقات' },
  'pricing.for': { en: 'Plan type', ar: 'نوع الباقة' },
  'pricing.me': { en: 'Personal', ar: 'فردية' },
  'pricing.team': { en: 'Team', ar: 'للفرق' },
  'pricing.billing': { en: 'Billing', ar: 'مدة الدفع' },
  'pricing.monthly': { en: 'Monthly', ar: 'شهري' },
  'pricing.yearly': { en: 'Yearly', ar: 'سنوي' },
  'pricing.yearly.gift': { en: '2 months free', ar: 'شهران مجانا' },
  'pricing.team.sub': { en: 'Everyone on the team shares the agents, routines and apps on one cloud computer.', ar: 'يتشارك أعضاء الفريق الوكلاء والروتينات والتطبيقات على كمبيوتر سحابي واحد.' },
  // team plans are bought in the app (labib/packages/ui accountPages, "Start a team"); the account page sells personal ones only
  'pricing.team.how': { en: 'Create the team in Labib, from the plan settings, and invite members there.', ar: 'يُنشأ الفريق من إعدادات الباقة في لبيب، ومنها يُدعى الأعضاء.' },
  'pricing.good': { en: 'Paying, cancelling and refunds', ar: 'الدفع والإلغاء والاسترجاع' },
  'pricing.subscribe': { en: 'Subscribe', ar: 'اشتراك' },
  'pricing.subscribeTo': { en: 'Subscribe to {plan}', ar: 'الاشتراك في باقة «{plan}»' },
  'people.label': { en: 'Team members', ar: 'عدد أعضاء الفريق' },
  'people.fewer': { en: 'One fewer', ar: 'أقل بواحد' },
  'people.more': { en: 'One more', ar: 'أكثر بواحد' },
  'people.count_zero': { en: '{count} people', ar: '{count} شخص' },
  'people.count_one': { en: '1 person', ar: 'شخص واحد' },
  'people.count_two': { en: '{count} people', ar: 'شخصان' },
  'people.count_few': { en: '{count} people', ar: '{count} أشخاص' },
  'people.count_many': { en: '{count} people', ar: '{count} شخصا' },
  'people.count_other': { en: '{count} people', ar: '{count} شخص' },
  'people.tooMany': { en: 'This is more members than the plan allows.', ar: 'عدد الأعضاء أكبر من حد هذه الباقة.' },
  'plan.starter': { en: 'Starter', ar: 'أساسي' },
  'plan.pro': { en: 'Pro', ar: 'احترافي' },
  'plan.max': { en: 'Max', ar: 'متقدم' },
  'plan.ultra': { en: 'Ultra', ar: 'قصوى' },
  'plan.team': { en: 'Team', ar: 'فريق' },
  'plan.business': { en: 'Business', ar: 'مؤسسة' },
  'plan.scale': { en: 'Scale', ar: 'شركة' },
  'plan.free': { en: 'Free', ar: 'مجاني' },
  // each paid card opens its list with the plan it builds on
  'plan.everythingFree': { en: 'Everything in Free, plus', ar: 'كل ما في المجاني، ومعه' },
  'plan.everything': { en: 'Everything in {plan}, plus', ar: 'كل ما في «{plan}»، ومعه' },
  'plan.agents_zero': { en: 'Up to {count} agents at the same time', ar: 'حتى {count} وكيل في الوقت نفسه' },
  'plan.agents_one': { en: 'One agent at a time', ar: 'وكيل واحد في كل مرة' },
  'plan.agents_two': { en: 'Up to {count} agents at the same time', ar: 'حتى وكيلين في الوقت نفسه' },
  'plan.agents_few': { en: 'Up to {count} agents at the same time', ar: 'حتى {count} وكلاء في الوقت نفسه' },
  'plan.agents_many': { en: 'Up to {count} agents at the same time', ar: 'حتى {count} وكيلا في الوقت نفسه' },
  'plan.agents_other': { en: 'Up to {count} agents at the same time', ar: 'حتى {count} وكيل في الوقت نفسه' },
  // the hours of spoken replies a paid plan includes each month (the server's `voiceHoursMonthly`)
  'plan.voice_zero': { en: '{count} hours of voice a month', ar: '{count} ساعة من المحادثة الصوتية شهريا' },
  'plan.voice_one': { en: '{count} hour of voice a month', ar: 'ساعة واحدة من المحادثة الصوتية شهريا' },
  'plan.voice_two': { en: '{count} hours of voice a month', ar: 'ساعتان من المحادثة الصوتية شهريا' },
  'plan.voice_few': { en: '{count} hours of voice a month', ar: '{count} ساعات من المحادثة الصوتية شهريا' },
  'plan.voice_many': { en: '{count} hours of voice a month', ar: '{count} ساعة من المحادثة الصوتية شهريا' },
  'plan.voice_other': { en: '{count} hours of voice a month', ar: '{count} ساعة من المحادثة الصوتية شهريا' },
  // the number and its unit are set apart (FSI … PDI) so the Arabic line shows "20 GB", not "GB 20"
  'plan.storage': { en: '{disk} GB of storage', ar: 'مساحة تخزين \u2068{disk} GB\u2069' },
  'plan.starter.channels': { en: 'WhatsApp and Microsoft Teams', ar: 'WhatsApp وMicrosoft Teams' },
  'plan.starter.share': { en: 'Share an agent with a link', ar: 'مشاركة وكيل برابط' },
  'plan.pro.work': { en: 'Enough capacity for busy websites all day', ar: 'سعة تكفي للعمل في المواقع المزدحمة طوال اليوم' },
  'plan.max.work': { en: 'Enough capacity for heavy websites and long jobs', ar: 'سعة تكفي للمواقع الثقيلة والمهام الطويلة' },
  'plan.team.roles': { en: 'Admin and member roles', ar: 'صلاحيات للمشرف وللعضو' },
  'plan.team.signIn': { en: 'Each member signs in with their own account', ar: 'دخول كل عضو بحسابه' },
  'plan.starter.blurb': { en: 'Agents keep working in the cloud after you close your computer.', ar: 'يستمر عمل الوكلاء في السحابة بعد إغلاق كمبيوترك.' },
  'plan.pro.blurb': { en: 'For agents that work all day in the browser and in apps.', ar: 'لوكلاء يعملون طوال اليوم في المتصفح والتطبيقات.' },
  'plan.max.blurb': { en: 'For more agents at the same time, heavy websites and long jobs.', ar: 'لعدد أكبر من الوكلاء في الوقت نفسه، وللمواقع الثقيلة والمهام الطويلة.' },
  'plan.ultra.blurb': { en: 'The largest personal plan, for a whole team of agents.', ar: 'أكبر باقة فردية، لفريق كامل من الوكلاء.' },
  'plan.team.blurb': { en: 'For a small team sharing agents, routines and apps.', ar: 'لفريق صغير يتشارك الوكلاء والروتينات والتطبيقات.' },
  'plan.business.blurb': { en: 'For a larger team whose agents work all day.', ar: 'لفريق أكبر يعمل وكلاؤه طوال اليوم.' },
  'plan.scale.blurb': { en: 'The largest team plan, for a company with many agents.', ar: 'أكبر باقة للفرق، لشركة لديها وكلاء كثيرون.' },
  'plan.recommended': { en: 'Recommended', ar: 'مقترحة' },
  'price.currency': { en: 'SAR', ar: 'ر.س' },
  'price.perMonth': { en: 'a month', ar: 'شهريا' },
  'price.perYear': { en: 'a year', ar: 'سنويا' },
  'price.insteadOf': { en: 'Instead of {price} SAR paid monthly.', ar: 'بدلا من {price} ر.س إذا دفعت كل شهر.' },
  'price.renews': { en: 'Renews every month until you cancel.', ar: 'تتجدد كل شهر حتى إلغائها.' },
  // the pre-launch offer on Starter (set on the server; lib/offer.ts): the later price is always said with it
  'offer.badge': { en: 'Pre-launch offer', ar: 'عرض ما قبل الإطلاق' },
  'offer.off': { en: '{percent}% off', ar: 'خصم {percent}%' },
  'offer.first_zero': { en: '{price} SAR a month at first, then {regular} SAR', ar: '{price} ر.س شهريا في البداية، ثم {regular} ر.س' },
  'offer.first_one': { en: '{price} SAR a month for your first month, then {regular} SAR', ar: '{price} ر.س شهريا لأول شهر، ثم {regular} ر.س' },
  'offer.first_two': { en: '{price} SAR a month for your first {count} months, then {regular} SAR', ar: '{price} ر.س شهريا لأول شهرين، ثم {regular} ر.س' },
  'offer.first_few': { en: '{price} SAR a month for your first {count} months, then {regular} SAR', ar: '{price} ر.س شهريا لأول {count} أشهر، ثم {regular} ر.س' },
  'offer.first_many': { en: '{price} SAR a month for your first {count} months, then {regular} SAR', ar: '{price} ر.س شهريا لأول {count} شهرا، ثم {regular} ر.س' },
  'offer.first_other': { en: '{price} SAR a month for your first {count} months, then {regular} SAR', ar: '{price} ر.س شهريا لأول {count} شهر، ثم {regular} ر.س' },
  'offer.kept': { en: '{price} SAR a month for as long as you stay on this plan, in place of {regular} SAR', ar: '{price} ر.س شهريا بدل {regular} ر.س ما دمت على هذه الباقة' },
  'offer.until': { en: 'Offer ends {date}', ar: 'ينتهي العرض في {date}' },
  'price.member': { en: 'The price includes the first member. Each extra member is {price} SAR a month.', ar: 'السعر يشمل العضو الأول. كل عضو إضافي {price} ر.س شهريا.' },
  'price.memberYear': { en: 'The price includes the first member. Each extra member is {price} SAR a year.', ar: 'السعر يشمل العضو الأول. كل عضو إضافي {price} ر.س سنويا.' },
  'price.upTo_zero': { en: 'Up to {count} members', ar: 'حتى {count} عضو' },
  'price.upTo_one': { en: 'Up to {count} member', ar: 'حتى عضو واحد' },
  'price.upTo_two': { en: 'Up to {count} members', ar: 'حتى عضوين' },
  'price.upTo_few': { en: 'Up to {count} members', ar: 'حتى {count} أعضاء' },
  'price.upTo_many': { en: 'Up to {count} members', ar: 'حتى {count} عضوا' },
  'price.upTo_other': { en: 'Up to {count} members', ar: 'حتى {count} عضو' },

  'fact.cancel': { en: 'Cancelling', ar: 'الإلغاء' },
  'fact.cancel.body': { en: 'From the app or your account page. The plan works until the end of the time you paid for.', ar: 'من التطبيق أو صفحة الحساب. تستمر الباقة حتى نهاية المدة المدفوعة.' },
  'fact.refund': { en: 'Refunds', ar: 'استرجاع المبلغ' },
  'fact.refund.body': { en: 'Your first payment is refunded in full if you ask within {days} days. Renewals aren’t refunded.', ar: 'تُعاد أول دفعة كاملة إذا طلبتها خلال {days} يوما. مبالغ التجديد لا تُسترجع.' },
  'fact.refund.link': { en: 'Refund policy', ar: 'سياسة الاسترجاع' },
  'fact.yearly': { en: 'Paying yearly', ar: 'الدفع السنوي' },
  'fact.yearly.body': { en: 'You pay for {months} months and use the plan for a year.', ar: 'قيمة {months} أشهر مقابل استخدام الباقة سنة كاملة.' },
  'fact.end': { en: 'After a plan ends', ar: 'بعد انتهاء الباقة' },
  'fact.end.body': { en: 'The account goes back to free Labib. What’s on the cloud computer is kept for {days} days, and you can download it in that time.', ar: 'يعود الحساب إلى لبيب المجاني، وتبقى ملفات الكمبيوتر السحابي محفوظة {days} يوما يمكن تنزيلها خلالها.' },
  'fact.bigger': { en: 'Teams of more than {count} people', ar: 'الفرق الأكبر من {count} شخصا' },
  'fact.bigger.body': { en: 'Write to {email} for a price.', ar: 'يُحدد السعر بالتواصل على {email}.' },
  'fact.pay': { en: 'How you pay', ar: 'طريقة الدفع' },
  'fact.pay.body': { en: 'By card, through the EdfaPay payment gateway, in Saudi riyals. It issues a VAT invoice for every payment.', ar: 'بالبطاقة عبر بوابة الدفع EdfaPay، بالريال السعودي. وتصدر فاتورة ضريبية عن كل دفعة.' },

  // ---------- download ----------
  'download.title': { en: 'Download Labib', ar: 'تنزيل لبيب' },
  'download.sub': {
    en: 'Labib is in a trial before its launch. These links are for the latest version. To report a problem: {email}',
    ar: 'لبيب في فترة تجريبية قبل الإطلاق، والروابط هنا لأحدث نسخة. للإبلاغ عن مشكلة: {email}',
  },
  'download.file': { en: 'File', ar: 'الملف' },
  'download.size': { en: 'about {mb} MB', ar: 'نحو \u2068{mb} MB\u2069' },
  'download.needs': { en: 'Requirements', ar: 'المتطلبات' },
  'download.windows.body': { en: 'Labib and the agents run here. After installing, add a team and give it its first job. No account needed.', ar: 'عليه يعمل لبيب والوكلاء. بعد التثبيت أضف فريقا وأعطه أول عمل. لا يحتاج إلى حساب.' },
  'download.windows.needs': { en: '64-bit Windows (x64)', ar: 'Windows بمعالج 64 بت (x64)' },
  'download.windows.how': {
    en: 'Windows may ask whether you trust the file, because it isn’t digitally signed yet. If you downloaded it from this page, choose “More info”, then “Run anyway”.',
    ar: 'قد يسألك Windows هل تثق بالملف، لأنه غير موقّع رقميا بعد. إذا نزّلته من هذه الصفحة، فاختر «مزيد من المعلومات» (More info) ثم «التشغيل على أي حال» (Run anyway).',
  },
  'download.android.body': { en: 'Chats, approvals and voice calls with agents. Connect it once by scanning the code Labib shows on your computer.', ar: 'المحادثات والموافقات والمكالمات الصوتية مع الوكلاء. يُربط مرة واحدة بمسح الرمز الظاهر في لبيب على الكمبيوتر.' },
  'download.android.cta': { en: 'Download for Android', ar: 'تنزيل لنظام Android' },
  'download.android.needs': { en: 'A recent Android phone (arm64), and Labib on a computer', ar: 'جوال Android حديث (arm64)، ولبيب على كمبيوتر' },
  'download.android.how': { en: 'Android will ask you to allow an app from outside its store. Allow it, then open the file.', ar: 'سيطلب Android إذنك لتثبيت تطبيق من خارج المتجر. اسمح بذلك، ثم افتح الملف.' },
  'download.web.body': { en: 'Opens your cloud computer from any computer, in a page that looks like the app, with nothing to install.', ar: 'يفتح الكمبيوتر السحابي من أي كمبيوتر، في صفحة تشبه التطبيق وبلا تثبيت.' },
  'download.web.cta': { en: 'Open Labib in the browser', ar: 'فتح لبيب في المتصفح' },
  'download.web.needs': { en: 'A subscription', ar: 'اشتراك في إحدى الباقات' },
  'download.chrome.body': { en: 'Opens agents beside the page, and shares only the tab you pick. It asks before passwords, payments and sign-ins.', ar: 'تفتح الوكلاء بجانب الصفحة، وتشارك معهم التبويب الذي تختاره فقط. وتستأذنك قبل كلمات المرور والدفع وتسجيل الدخول.' },
  'download.chrome.says': { en: 'I read the page. Their lowest price is 430 a chair, delivered within a week.', ar: 'قرأت الصفحة. أقل سعر عندهم 430 للكرسي، والتوصيل خلال أسبوع.' },
  'download.chrome.sees': { en: 'Sees this tab only', ar: 'يرى هذا التبويب فقط' },
  'download.iphone.body': { en: 'The app is being tested before release. Until then you can message agents from an iPhone in Telegram.', ar: 'التطبيق قيد التجربة قبل نشره. وحتى ذلك الوقت يمكن مراسلة الوكلاء من iPhone عبر Telegram.' },
  'download.mini.me': { en: 'Where is the chairs quotation?', ar: 'أين وصل عرض الكراسي؟' },
  'download.mini.says': { en: 'It’s ready, and waiting for your OK to send.', ar: 'جاهز، وينتظر موافقتك على الإرسال.' },
  'download.others': { en: 'Mac and Linux', ar: 'Mac وLinux' },
  'download.others.body': { en: 'There’s no version for either right now. With a subscription you can use Labib on them in a browser.', ar: 'لا توجد نسخة لأي منهما الآن. ومع الاشتراك يمكن استخدام لبيب عليهما من المتصفح.' },
  'download.next': { en: 'First steps', ar: 'خطوات البداية' },
  'download.next.1': { en: 'Open Labib and add a ready-made team, or create an agent.', ar: 'افتح لبيب وأضف فريقا جاهزا، أو أنشئ وكيلا.' },
  'download.next.2': { en: 'Choose a free AI model, or connect your account with a provider.', ar: 'اختر نموذجا مجانيا، أو اربط حسابك لدى مزوّد ذكاء اصطناعي.' },
  'download.next.3': { en: 'Give the team a real job, such as a quotation due today.', ar: 'أعط الفريق عملا فعليا، مثل عرض سعر مطلوب اليوم.' },

  // ---------- legal ----------
  'legal.terms': { en: 'Terms of use', ar: 'شروط الاستخدام' },
  'legal.privacy': { en: 'Privacy policy', ar: 'سياسة الخصوصية' },
  'legal.refunds': { en: 'Refund policy', ar: 'سياسة الاسترجاع' },
  'legal.acceptable-use': { en: 'Acceptable use', ar: 'الاستخدام المقبول' },
  'legal.nav': { en: 'Legal pages', ar: 'الصفحات القانونية' },
  'legal.otherLang': { en: 'Read it in Arabic', ar: 'اقرأها بالإنجليزية' },

  // ---------- footer ----------
  'footer.label': { en: 'Site links', ar: 'روابط الموقع' },
  'footer.attribution': {
    en: 'Labib is based on AppuBot (Apache-2.0). It is not made or endorsed by AppuBot’s maker.',
    ar: 'لبيب مبني على AppuBot (رخصة Apache 2.0)، وليس من صنع صانعه ولا يمثله.',
  },
  'footer.font': { en: 'Font: IBM Plex Sans Arabic', ar: 'الخط: IBM Plex Sans Arabic' },
  'footer.copyright': { en: '© {year} Labib', ar: '© {year} لبيب' },

  // ---------- not found ----------
  'notFound.title': { en: 'This page isn’t here.', ar: 'هذه الصفحة غير موجودة.' },
  'notFound.back': { en: 'Back to Labib', ar: 'العودة إلى لبيب' },
} as const satisfies Record<string, Entry>;

export type Key = keyof typeof STRINGS;
type PluralBase<K> = K extends `${infer B}_other` ? B : never;
export type PluralKey = PluralBase<Key>;
export type Params = Record<string, string | number>;

/** Numbers as the site writes them: Latin digits in both languages, grouped the English way (1,700). */
export const num = (n: number): string => n.toLocaleString('en-US');

function fill(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (all, name: string) => {
    const v = params[name];
    return v === undefined ? all : typeof v === 'number' ? num(v) : v;
  });
}

export function t(lang: Lang, key: Key, params?: Params): string {
  return fill(STRINGS[key][lang], params);
}

const RULES: Record<Lang, Intl.PluralRules> = { ar: new Intl.PluralRules('ar'), en: new Intl.PluralRules('en') };

/** A count in words: `<key>_<form>` by the language's plural rules, falling back to `<key>_other`. */
export function tn(lang: Lang, key: PluralKey, count: number, params?: Params): string {
  const form = RULES[lang].select(count);
  const exact = `${key}_${form}` as Key;
  const chosen = exact in STRINGS ? exact : (`${key}_other` as Key);
  return t(lang, chosen, { count, ...params });
}
