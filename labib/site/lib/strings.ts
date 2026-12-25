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
  'nav.skip': { en: 'Skip to content', ar: 'تخطَّ إلى المحتوى' },
  'nav.work': { en: 'What agents do', ar: 'ماذا يعمل الوكلاء' },
  'nav.plans': { en: 'Plans', ar: 'الباقات' },
  'nav.download': { en: 'Download', ar: 'التنزيل' },
  'nav.questions': { en: 'Questions', ar: 'الأسئلة' },
  'nav.account': { en: 'Sign in', ar: 'دخول' },
  'nav.cta': { en: 'Get Labib', ar: 'نزّل لبيب' },

  'meta.home.title': { en: 'Labib: a team of AI agents that works for you', ar: 'لبيب: فريق من وكلاء الذكاء الاصطناعي يعمل لك' },
  'meta.home.description': {
    en: 'Hire AI agents that prepare quotations, write to your customers and keep your meetings in order, in Arabic and English. Free on your own computer.',
    ar: 'وظّف وكلاء ذكاء اصطناعي يجهّزون عروض الأسعار ويكتبون لعملائك ويرتبون اجتماعاتك، بالعربية والإنجليزية. مجاني على كمبيوترك.',
  },
  'meta.pricing.title': { en: 'Plans and prices · Labib', ar: 'الباقات والأسعار · لبيب' },
  'meta.pricing.description': {
    en: 'Labib is free on your computer. A cloud computer that carries on while yours is off costs from {price} SAR a month, VAT included.',
    ar: 'لبيب مجاني على كمبيوترك. والكمبيوتر السحابي الذي يكمل العمل وكمبيوترك مغلق يبدأ من {price} ر.س شهريا، شاملة الضريبة.',
  },
  'meta.download.title': { en: 'Download · Labib', ar: 'التنزيل · لبيب' },
  'meta.download.description': {
    en: 'Download Labib for Windows, add the Android app, or open Labib in your browser with a subscription.',
    ar: 'نزّل لبيب لنظام Windows، وأضف تطبيق Android لجوالك، أو افتح لبيب من المتصفح إذا كنت مشتركا.',
  },
  'meta.account.title': { en: 'My Account · Labib', ar: 'حسابي · لبيب' },
  'meta.account.description': {
    en: 'Sign in to manage your Labib subscription, cloud computers, plan upgrades, billing history, and account security.',
    ar: 'سجّل الدخول لإدارة اشتراكك في لبيب، وكمبيوتراتك السحابية، وترقية الباقة، وسجل الفواتير، وأمان حسابك.',
  },
  'meta.admin.title': { en: 'Technical Console · Labib', ar: 'البوابة التقنية · لبيب' },
  'meta.admin.description': {
    en: 'Labib technical operations console for authorized operators: VPS servers, customers, billing, and audit logs.',
    ar: 'لوحة العمليات التقنية لمشغّلي لبيب المصرّح لهم: إدارة الخوادم السحابية، والعملاء، والمدفوعات، وسجل الإجراءات.',
  },
  'meta.legal.terms': { en: 'The terms for using Labib, its phone app and its cloud computers.', ar: 'شروط استخدام لبيب وتطبيق الجوال والكمبيوتر السحابي.' },
  'meta.legal.privacy': {
    en: 'What Labib keeps, where it lives and who processes it, under the Saudi Personal Data Protection Law.',
    ar: 'ما يحفظه لبيب من بياناتك، وأين تُحفظ، ومن يعالجها، وفق نظام حماية البيانات الشخصية.',
  },
  'meta.legal.refunds': { en: 'How to cancel a Labib plan, and when you get your money back.', ar: 'كيف تلغي اشتراكك في لبيب، ومتى تسترد ما دفعته.' },
  'meta.legal.acceptable-use': { en: 'What Labib, its cloud computers and your agents may not be used for.', ar: 'ما لا يجوز استخدام لبيب وكمبيوتراته السحابية ووكلائك فيه.' },
  'meta.notFound.title': { en: 'Page not found · Labib', ar: 'الصفحة غير موجودة · لبيب' },

  // ---------- home: the first screen ----------
  'hero.title': { en: 'A whole team works for you, and you make the calls', ar: 'فريق كامل يعمل لك، والقرار لك' },
  'hero.sub': {
    en: 'Hire AI agents, each with a name and a job. They prepare quotations, write to your customers, and keep your calendar and minutes in order. Message them from your computer or phone, then look over what they’ve done.',
    ar: 'وظّف وكلاء ذكاء اصطناعي، لكل واحد منهم اسم ووظيفة. يجهّزون عروض الأسعار، ويكتبون لعملائك، ويرتبون مواعيدك ومحاضر اجتماعاتك. راسلهم من الكمبيوتر أو الجوال، ثم راجع ما أنجزوه.',
  },
  'hero.cta': { en: 'Download for Windows', ar: 'نزّل لبيب لـ Windows' },
  'hero.plans': { en: 'Plans and prices', ar: 'الباقات والأسعار' },
  'hero.free': { en: 'Free on your own computer. You can start without a card or an account.', ar: 'مجاني على كمبيوترك، وتبدأ بلا حساب ولا بطاقة.' },

  // the app's window in the first screen: a sales team on one job, waiting for a decision. The buttons work
  'demo.label': { en: 'An example from inside Labib', ar: 'مثال من داخل لبيب' },
  'demo.hint': { en: 'This is an example from inside Labib. Try allowing it, or rejecting it.', ar: 'هذا مثال من داخل لبيب. جرّب أن توافق أو ترفض.' },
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
  'demo.ask': { en: '{name} wants to send the quotation to the customer', ar: 'يريد {name} أن يرسل عرض السعر إلى العميل' },
  'demo.allow': { en: 'Allow once', ar: 'السماح مرة واحدة' },
  'demo.reject': { en: 'Reject', ar: 'رفض' },
  'demo.sending': { en: '{name} is about to send', ar: '{name} على وشك الإرسال' },
  'demo.undo': { en: 'Undo', ar: 'تراجع' },
  'demo.sent': { en: 'Sent. {name} is watching for the reply.', ar: 'أُرسل العرض. {name} يتابع الرد.' },
  'demo.rejected': { en: 'Nothing was sent. Tell {name} what to change.', ar: 'لم يُرسل شيء. أخبر {name} بما تريد تغييره.' },
  'demo.again': { en: 'Start over', ar: 'من البداية' },

  // ---------- home: work to hand over ----------
  'work.title': { en: 'Work you can hand over today', ar: 'أعمال يمكنك تسليمها اليوم' },
  'work.sub': {
    en: 'Write to them the way you’d message a colleague. These agents are ready to hire, and beside each one is something you might ask it.',
    ar: 'اكتب لهم كما تكتب لزميلك. هؤلاء وكلاء جاهزون للتوظيف، وبجانب كل واحد منهم مثال على ما تطلبه منه.',
  },
  'work.business': { en: 'You run a small business', ar: 'عندك منشأة صغيرة' },
  'work.office': { en: 'Your day is meetings and files', ar: 'يومك اجتماعات وملفات' },
  'work.vat': { en: 'Check my VAT return before I file it.', ar: 'راجع إقرار الضريبة قبل أن أرفعه.' },
  'work.tenders': { en: 'Each morning, show me new Etimad tenders that fit my business.', ar: 'أعطني كل صباح المنافسات الجديدة في منصة اعتماد التي تناسب نشاطي.' },
  'work.followUp': { en: 'Write a follow-up to every customer who hasn’t replied this week.', ar: 'اكتب متابعة لكل عميل لم يرد هذا الأسبوع.' },
  'work.minutes': { en: 'Turn my notes into minutes, with each decision and who owns it.', ar: 'حوّل ملاحظاتي إلى محضر فيه القرارات والمسؤول عن كل قرار.' },
  'work.sheet': { en: 'Check this spreadsheet before the management meeting.', ar: 'دقّق هذا الجدول قبل اجتماع الإدارة.' },
  'work.day': { en: 'Plan my day every morning: meetings, tasks, and what to prepare for.', ar: 'رتّب لي يومي كل صباح: الاجتماعات والمهام وما أستعد له.' },
  'quote.of': { en: '“{text}”', ar: '«{text}»' },
  'work.teams': { en: 'Hire a whole team at once', ar: 'وظّف فريقا كاملا دفعة واحدة' },
  // the team shown first, for someone starting a business; its name, sentence and agents come from the catalogue
  'work.founding': { en: 'Starting a business in Saudi Arabia', ar: 'تبدأ منشأة جديدة في السعودية' },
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
    en: 'Labib comes with {teams} ready teams, {starters} agents that work on their own, and {skills} skills to add. You can also make your own agent.',
    ar: 'مع لبيب {teams} فريقا جاهزا، و{starters} وكيلا يعمل كل منهم وحده، و{skills} مهارة تضيفها لمن تشاء. ويمكنك أيضا أن تصنع وكيلك بنفسك.',
  },
  'work.cta': { en: 'Get Labib and hire a team', ar: 'نزّل لبيب ووظّف فريقا' },

  // ---------- home: who decides ----------
  'ask.title': { en: 'You choose when each agent has to ask you', ar: 'أنت تحدد متى يستأذنك كل وكيل' },
  'ask.sub': {
    en: 'Every agent has its own setting. Start with “{first}”, and give it more room once you trust its work.',
    ar: 'لكل وكيل إعداد خاص به. ابدأ بـ «{first}»، وأعطه مساحة أكبر بعد أن تطمئن إلى عمله.',
  },
  'ask.start': { en: 'Start here', ar: 'ابدأ من هنا' },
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
    en: 'Before an agent sends, posts, pays or deletes in an app you connected, it waits {seconds} seconds with Undo in front of you, on your computer and your phone. You can make that anything from {min} to {max} seconds.',
    ar: 'قبل أن يرسل الوكيل أو ينشر أو يدفع أو يحذف في تطبيق ربطته، ينتظر {seconds} ثوان وزر التراجع أمامك على الكمبيوتر والجوال. ويمكنك ضبط المدة من {min} إلى {max} ثانية.',
  },
  'undo.limit': {
    en: 'With “{full}”, some commands an agent runs on the computer itself go ahead without this wait.',
    ar: 'مع «{full}»، قد ينفّذ الوكيل بعض الأوامر على الكمبيوتر نفسه بلا انتظار.',
  },
  'undo.left': { en: '{seconds}s', ar: '{seconds} ث' },

  // ---------- home: the tools beside the chat ----------
  'kit.title': { en: 'Your tasks and notes sit next to your team', ar: 'مهامك وملاحظاتك بجانب فريقك' },
  'kit.label': { en: 'Labib’s tools', ar: 'أدوات لبيب' },
  'kit.office': { en: 'Office manager', ar: 'مدير المكتب' },
  'kit.office.title': { en: 'Ask the Office manager how things are going', ar: 'اسأل مدير المكتب عن سير العمل' },
  'kit.office.body': {
    en: 'This agent comes with Labib. It tells you what each agent is doing and what’s waiting for you, and it passes your request to the right one. It can’t approve anything in your place.',
    ar: 'وكيل يأتي مع لبيب. يخبرك بما يعمل عليه كل وكيل وما ينتظر قرارك، ويوصل طلبك إلى الوكيل المناسب. ولا يستطيع أن يوافق على شيء بدلا منك.',
  },
  'kit.office.q': { en: 'What’s going on?', ar: 'ما الذي يجري الآن؟' },
  'kit.office.a': { en: 'One thing is waiting for you.', ar: 'أمر واحد ينتظر قرارك.' },
  'kit.office.working': { en: 'Working', ar: 'يعمل' },
  'kit.office.waiting': { en: 'Waiting for your OK', ar: 'ينتظر موافقتك' },
  'kit.office.free': { en: 'Free', ar: 'متفرّغ' },
  'kit.learn': { en: 'Learns from you', ar: 'يتعلّم منك' },
  'kit.learn.title': { en: 'Correct it once and it remembers', ar: 'صحّح له مرة فيتذكّر' },
  'kit.learn.body': {
    en: 'When you correct an agent or tell it how you like things done, it saves what you said to its memory and tells you so. If it misunderstood, press Undo.',
    ar: 'إذا صحّحت لوكيل أو أخبرته كيف تحب أن يعمل، حفظ كلامك في ذاكرته وأخبرك بذلك. وإن فهمك خطأ، فاضغط «تراجع».',
  },
  'kit.learn.me': { en: 'Always write amounts in riyals, with VAT on its own line.', ar: 'اكتب المبالغ بالريال دائما، والضريبة في سطر مستقل.' },
  'kit.learn.says': { en: 'I’ve changed the quotation.', ar: 'عدّلت العرض.' },
  'kit.learn.line': { en: 'Learned: amounts in riyals, VAT on its own line', ar: 'تعلّمتُ: المبالغ بالريال، والضريبة في سطر مستقل' },
  'kit.tasks': { en: 'Tasks', ar: 'المهام' },
  'kit.tasks.title': { en: 'What you say in a chat can become a task', ar: 'ما تقوله في المحادثة يصير مهمة' },
  'kit.tasks.body': { en: 'Agents pick up tasks from what you say and suggest them. You add each one to your list or delete it.', ar: 'يلتقط الوكلاء المهام من كلامك ويقترحونها عليك، وأنت تدرجها في قائمتك أو تحذفها.' },
  'kit.tasks.one': { en: 'Send the signed contract', ar: 'إرسال العقد الموقّع' },
  'kit.tasks.from': { en: '{name} picked it up from a chat', ar: 'التقطها {name} من المحادثة' },
  'kit.tasks.keep': { en: 'Add', ar: 'إدراج' },
  'kit.tasks.dismiss': { en: 'Delete', ar: 'حذف' },
  'kit.tasks.two': { en: 'Renew the car registration', ar: 'تجديد استمارة السيارة' },
  'kit.tasks.today': { en: 'Today', ar: 'اليوم' },
  'kit.tasks.three': { en: 'Review the quarterly report', ar: 'مراجعة التقرير الربعي' },
  'kit.tasks.thursday': { en: 'Thursday', ar: 'الخميس' },
  'kit.tasks.done': { en: 'Pay the electricity bill', ar: 'سداد فاتورة الكهرباء' },
  'kit.routines': { en: 'Routines', ar: 'الروتينات' },
  'kit.routines.title': { en: 'Repeat work, on a schedule you set', ar: 'عمل يتكرر في الموعد الذي تحدده' },
  'kit.routines.body': {
    en: 'Set the time once. On your own computer, routines run while it’s on. With a subscription they run at any hour.',
    ar: 'حدّد الموعد مرة واحدة. على كمبيوترك تعمل الروتينات ما دام مفتوحا، ومع الاشتراك تعمل في أي ساعة.',
  },
  'kit.routines.brief': { en: 'Morning brief', ar: 'موجز الصباح' },
  'kit.routines.briefWhen': { en: 'Workdays, 7:00 AM', ar: 'أيام العمل 7:00 ص' },
  'kit.routines.tenders': { en: 'Tender watch', ar: 'رصد المنافسات' },
  'kit.routines.tendersWhen': { en: 'Workdays, 8:00 AM', ar: 'أيام العمل 8:00 ص' },
  'kit.routines.open': { en: 'Open items', ar: 'البنود المفتوحة' },
  'kit.routines.openWhen': { en: 'Thursdays, 1:00 PM', ar: 'كل خميس 1:00 م' },
  'kit.flows': { en: 'Workflows', ar: 'سير العمل' },
  'kit.flows.title': { en: 'Set steps, each with its own agent', ar: 'خطوات ثابتة، ولكل خطوة وكيل' },
  'kit.flows.body': { en: 'For work that passes through several hands in the same order every time. A step can stop and wait for your approval.', ar: 'للعمل الذي يمر على أكثر من وكيل بالترتيب نفسه كل مرة. وتستطيع أن تجعل خطوة منه تنتظر موافقتك.' },
  'kit.flows.one': { en: 'New request', ar: 'طلب جديد' },
  'kit.flows.two': { en: '{name} prepares it', ar: '{name} تجهّز العرض' },
  'kit.flows.three': { en: 'You approve', ar: 'توافق أنت' },
  'kit.flows.four': { en: '{name} sends it', ar: '{name} يرسله' },
  'kit.notes': { en: 'Notes', ar: 'الملاحظات' },
  'kit.notes.title': { en: 'Notes your agents can read', ar: 'ملاحظات يقرؤها وكلاؤك' },
  'kit.notes.body': { en: 'Write down what you need, then ask an agent to summarise a note or finish it.', ar: 'اكتب ما تحتاج إليه، ثم اطلب من وكيل أن يلخّص الملاحظة أو يكملها.' },
  'kit.notes.name': { en: 'Supplier meeting', ar: 'اجتماع المورّد' },
  'kit.notes.text': { en: 'Agreed on delivery on Sunday. Still need the account number and a copy of the registration.', ar: 'اتفقنا على التسليم يوم الأحد. ينقصنا رقم الحساب وصورة السجل.' },
  'kit.pages': { en: 'Pages', ar: 'الصفحات' },
  'kit.pages.title': { en: 'A report that opens as a page', ar: 'تقرير يُفتح لك كصفحة' },
  'kit.pages.body': { en: 'Ask an agent for a dashboard or a report. It builds a page, and you change it by saying what you want different.', ar: 'اطلب من وكيل لوحة أو تقريرا، فيبني لك صفحة تعدّلها بالكلام.' },
  'kit.pages.name': { en: 'This month’s sales', ar: 'مبيعات الشهر' },

  // ---------- home: what a subscription is for ----------
  'cloud.title': { en: 'Your computer is off and your team is still working', ar: 'كمبيوترك مغلق وفريقك يعمل' },
  'cloud.sub': {
    en: 'Free Labib works while your computer is on. A subscription gives you a computer in the cloud, and the agents on it carry on when you close yours.',
    ar: 'لبيب المجاني يعمل ما دام كمبيوترك مفتوحا. ومع الاشتراك يصير لك كمبيوتر في السحابة، يكمل الوكلاء عليه عملهم بعد أن تغلق كمبيوترك.',
  },
  'cloud.own': { en: 'Your computer', ar: 'كمبيوترك' },
  'cloud.own.on': { en: 'It’s on, and the agents on it are working.', ar: 'مفتوح، والوكلاء عليه يعملون.' },
  'cloud.own.off': { en: 'It’s off. The agents on it wait until you open it.', ar: 'مغلق، والوكلاء عليه ينتظرون حتى تفتحه.' },
  'cloud.theirs': { en: 'Your cloud computer', ar: 'كمبيوترك السحابي' },
  'cloud.theirs.line': { en: 'Works at any hour, and rests when there’s nothing to do. This is what a subscription gives you.', ar: 'يعمل في أي ساعة، ويرتاح إذا لم يكن عنده عمل. وهذا ما يمنحك إياه الاشتراك.' },
  'cloud.close': { en: 'Close your computer', ar: 'أغلق كمبيوترك' },
  'cloud.open': { en: 'Open your computer', ar: 'افتح كمبيوترك' },
  'cloud.get.computer': { en: 'A cloud computer of your own', ar: 'كمبيوتر في السحابة لك وحدك' },
  'cloud.get.computer.body': { en: 'You don’t share it with other customers, and your agents can work on it day or night.', ar: 'لا يشاركك فيه عميل آخر، ويعمل عليه وكلاؤك ليلا ونهارا.' },
  'cloud.get.open': { en: 'Open it from any device', ar: 'تفتحه من أي جهاز' },
  'cloud.get.open.body': { en: 'Your computer, your phone or a browser.', ar: 'من الكمبيوتر أو الجوال أو المتصفح.' },
  'cloud.get.channels': { en: 'WhatsApp and Microsoft Teams', ar: 'WhatsApp وMicrosoft Teams' },
  'cloud.get.channels.body': { en: 'Talk to your agents there, on top of Telegram, Slack and Discord from the free version.', ar: 'تكلّم وكلاءك منهما، إضافة إلى Telegram وSlack وDiscord التي في المجاني.' },
  'cloud.get.voice': { en: 'Voice hours every month', ar: 'ساعات صوتية كل شهر' },
  'cloud.get.voice.body': { en: 'Between {min} and {max} hours of talking with your agents, depending on the plan. A free account has {free} minutes to try it.', ar: 'من {min} إلى {max} ساعة من المكالمات مع وكلائك، بحسب الباقة. وفي الحساب المجاني {free} دقيقة للتجربة.' },
  'cloud.get.share': { en: 'Share an agent with a link', ar: 'شارك وكيلك برابط' },
  'cloud.get.share.body': { en: 'Send the link to anyone you want to use it.', ar: 'أرسل الرابط لمن تريد أن يستخدمه.' },
  'cloud.get.end': { en: 'If your plan ends', ar: 'إذا انتهت باقتك' },
  'cloud.get.end.body': { en: 'What’s on your cloud computer is kept for {days} days. You can download it in that time, or subscribe again and carry on.', ar: 'نحفظ ما على كمبيوترك السحابي {days} يوما. تستطيع أن تنزّله خلالها، أو تشترك من جديد وتكمل.' },
  // said only when WHOLE_LABIB_IN_CLOUD is on (lib/switches.ts)
  'whole.sub': {
    en: 'Free Labib works while your computer is on. With a subscription your whole Labib moves to the cloud and carries on when you close your computer.',
    ar: 'لبيب المجاني يعمل ما دام كمبيوترك مفتوحا. ومع الاشتراك ينتقل لبيب كله إلى السحابة، ويكمل العمل بعد أن تغلق كمبيوترك.',
  },
  'whole.get': { en: 'Your whole Labib moves to the cloud', ar: 'لبيب كله ينتقل إلى السحابة' },
  'whole.get.body': { en: 'Your agents, chats and files go with it. A copy comes down to your computer once a day.', ar: 'ومعه وكلاؤك ومحادثاتك وملفاتك. وتنزل نسخة إلى كمبيوترك مرة كل يوم.' },
  'whole.end.body': { en: 'Labib goes back to your computer with everything in it, and the cloud keeps its copy for {days} days.', ar: 'يرجع لبيب إلى كمبيوترك بكل ما فيه، ونحفظ نسخة السحابة {days} يوما.' },
  'cloud.cta': { en: 'See the plans', ar: 'شاهد الباقات' },
  'cloud.from': { en: 'From {price} SAR a month, VAT included.', ar: 'من {price} ر.س شهريا، شاملة الضريبة.' },
  // the same line while the server's catalog has the offer on ({line}: lib/offer.ts)
  'cloud.offer': { en: 'Pre-launch offer on Starter: {line}.', ar: 'عرض ما قبل الإطلاق على باقة «أساسي»: {line}.' },

  // ---------- devices: home and download ----------
  'devices.title': { en: 'Approve from your phone when you’re out', ar: 'وافق من جوالك وأنت خارج المكتب' },
  'devices.sub': {
    en: 'The phone app is a screen for the same team, with your chats and the approvals waiting for you. What passes between it and your computer is encrypted end to end.',
    ar: 'تطبيق الجوال شاشة للفريق نفسه، فيها محادثاتك وما ينتظر موافقتك. وكل ما يمر بينه وبين كمبيوترك مشفّر من طرف إلى طرف.',
  },
  'devices.now': { en: 'Available', ar: 'متاح' },
  'devices.subscribers': { en: 'For subscribers', ar: 'للمشتركين' },
  'devices.soon': { en: 'Coming soon', ar: 'قريبا' },
  'devices.windows': { en: 'Start here: Labib and your agents run on it.', ar: 'ابدأ منه: عليه يعمل لبيب ووكلاؤك.' },
  'devices.android': { en: 'An app you download from this site.', ar: 'تطبيق تنزّله من هذا الموقع.' },
  'devices.web': { en: 'Web browser', ar: 'المتصفح' },
  'devices.web.line': { en: 'Opens your cloud computer, with nothing to install.', ar: 'يفتح لك كمبيوترك السحابي بلا تنزيل.' },
  'devices.chrome': { en: 'Chrome extension', ar: 'إضافة Chrome' },
  'devices.chrome.line': { en: 'Shares the tab you pick with an agent.', ar: 'تشارك مع وكيلك التبويب الذي تختاره.' },
  'devices.iphone.line': { en: 'We’re still testing it.', ar: 'ما زلنا نجرّبه.' },
  'devices.all': { en: 'All devices, and how to install', ar: 'كل الأجهزة وطريقة التثبيت' },
  'devices.phoneLabel': { en: 'Labib on a phone, with {name} waiting for your approval', ar: 'لبيب على الجوال، و{name} ينتظر موافقتك' },
  'devices.chats': { en: 'Chats', ar: 'المحادثات' },

  // who hosts what, and where (the owner's decision, 2026-12-23): no price is set for hosting in Saudi Arabia
  'hosting.title': { en: 'Does your business need a cloud computer inside Saudi Arabia?', ar: 'هل تحتاج منشأتك إلى كمبيوتر سحابي داخل السعودية؟' },
  'hosting.business': {
    en: 'We offer one for team plans on request, at a different price. Your account data is kept in Saudi Arabia on every plan. The other cloud computers run in different countries.',
    ar: 'نوفّره لباقات الفرق عند الطلب، وبسعر مختلف. وبيانات حسابك محفوظة في السعودية في كل الباقات، أما الكمبيوترات السحابية الأخرى فموزّعة في دول مختلفة.',
  },
  'hosting.cta': { en: 'Write to us', ar: 'راسلنا' },

  // ---------- home: questions ----------
  'faq.title': { en: 'Before you start', ar: 'قبل أن تبدأ' },
  'faq.sub': { en: 'For anything else, write to us at {email}.', ar: 'لأي سؤال آخر، راسلنا على {email}.' },
  'faq.free.q': { en: 'Is Labib free?', ar: 'هل لبيب مجاني؟' },
  'faq.free.a': {
    en: 'Yes, on your own computer, with as many agents as you like. You pay only if you want a cloud computer that keeps working while yours is off, or more voice time than the free {minutes} minutes.',
    ar: 'نعم، على كمبيوترك، وبأي عدد من الوكلاء. تدفع فقط إذا أردت كمبيوترا في السحابة يعمل وكمبيوترك مغلق، أو وقتا صوتيا أكثر من {minutes} دقيقة المجانية.',
  },
  'faq.ai.q': { en: 'Which AI does it use?', ar: 'أي ذكاء اصطناعي يستخدم؟' },
  'faq.ai.a': {
    en: 'You can start on free models that need no account. If you already have an account with a provider, such as Claude Code or Codex, connect it and the provider bills you directly. Your Labib plan doesn’t include those accounts.',
    ar: 'تبدأ بنماذج مجانية لا تحتاج إلى حساب. وإذا كان عندك حساب لدى مزوّد مثل Claude Code أو Codex، فاربطه والمزوّد يحاسبك مباشرة. وباقة لبيب لا تشمل هذه الحسابات.',
  },
  'faq.apps.q': { en: 'Which apps can my agents work in?', ar: 'ما التطبيقات التي يعمل عليها وكلائي؟' },
  'faq.apps.a': {
    en: 'There are over 1,500 to connect, among them Gmail, Google Sheets, Excel and Slack. You sign in to each app you add, through a service called Composio, and some ask for a key of your own. You can turn any app off for any agent.',
    ar: 'عندك أكثر من 1,500 تطبيق تربطه، منها Gmail وGoogle Sheets وExcel وSlack. تسجّل الدخول إلى كل تطبيق تضيفه عبر خدمة اسمها Composio، وبعضها يطلب مفتاحا خاصا بك. وتستطيع إيقاف أي تطبيق عن أي وكيل.',
  },
  'faq.data.q': { en: 'Where are my chats and files kept?', ar: 'أين تُحفظ محادثاتي وملفاتي؟' },
  'faq.data.a': {
    en: 'On the computer your agents run on, which is yours or your own cloud computer. Our account servers don’t store your chats, your agents’ memory or your files. What an agent works on does go to the AI model it uses.',
    ar: 'على الكمبيوتر الذي يعمل عليه وكلاؤك: كمبيوترك، أو كمبيوترك السحابي. وخوادم الحسابات عندنا لا تخزّن محادثاتك ولا ذاكرة وكلائك ولا ملفاتك. لكن ما يعمل عليه الوكيل يصل إلى نموذج الذكاء الاصطناعي الذي يستخدمه.',
  },
  'faq.hosting.q': { en: 'Is my data in Saudi Arabia?', ar: 'هل بياناتي في السعودية؟' },
  'faq.hosting.a': {
    en: 'Your account data is: your name, email, plan and payment records. Cloud computers run in different countries, so what’s on yours may be outside the Kingdom. If your business needs one inside Saudi Arabia, we offer it for team plans on request, at a different price.',
    ar: 'بيانات حسابك نعم، وهي اسمك وبريدك وباقتك وسجل مدفوعاتك. أما الكمبيوترات السحابية فموزّعة في دول مختلفة، وقد يكون ما على كمبيوترك خارج المملكة. وإذا احتاجت منشأتك إلى كمبيوتر داخل السعودية، فنوفّره لباقات الفرق عند الطلب، وبسعر مختلف.',
  },
  'faq.arabic.q': { en: 'Does it work in Arabic?', ar: 'هل يفهم العربية؟' },
  'faq.arabic.a': {
    en: 'Yes. The app, the ready teams and their skills come in Arabic and English, and you can write to your agents in either.',
    ar: 'نعم. التطبيق والفرق الجاهزة ومهاراتها بالعربية والإنجليزية، وتكتب لوكلائك باللغة التي تريدها.',
  },
  'faq.os.q': { en: 'Is there a version for Mac or iPhone?', ar: 'هل توجد نسخة لـ Mac أو iPhone؟' },
  'faq.os.a': {
    en: 'Not now. Today Labib runs on Windows, on Android phones and, for subscribers, in a web browser. We’re testing the iPhone app.',
    ar: 'ليس الآن. لبيب اليوم على Windows وعلى جوالات Android، ومن المتصفح للمشتركين. وتطبيق iPhone ما زلنا نجرّبه.',
  },
  'faq.cancel.q': { en: 'Can I cancel?', ar: 'هل أستطيع الإلغاء؟' },
  'faq.cancel.a': {
    en: 'Yes, whenever you like, from the app or your account page. If you ask within {days} days of your first payment, we return all of it.',
    ar: 'نعم، متى أردت، من التطبيق أو من صفحة حسابك. وإذا طلبت خلال {days} يوما من أول دفعة، نعيد لك المبلغ كاملا.',
  },

  'closing.title': { en: 'Hire your first team today', ar: 'وظّف أول فريق اليوم' },
  'closing.free': { en: 'Free on your own computer.', ar: 'مجاني على كمبيوترك.' },

  // ---------- pricing ----------
  'pricing.title': { en: 'Free on your computer, and from {price} SAR a month in the cloud', ar: 'مجاني على كمبيوترك، ومن {price} ر.س شهريا في السحابة' },
  'pricing.sub': {
    en: 'Prices include VAT. You can cancel whenever you like, and your first payment comes back in full if you ask within {days} days.',
    ar: 'الأسعار شاملة ضريبة القيمة المضافة. تلغي متى أردت، ونعيد لك أول دفعة كاملة إذا طلبت خلال {days} يوما.',
  },
  'pricing.compare': { en: 'What a subscription adds', ar: 'ماذا يضيف لك الاشتراك' },
  'pricing.free': { en: 'Free', ar: 'المجاني' },
  'pricing.free.on': { en: 'On your own computer', ar: 'على كمبيوترك' },
  'pricing.paid': { en: 'With a subscription', ar: 'مع الاشتراك' },
  'pricing.paid.on': { en: 'On a cloud computer of your own', ar: 'على كمبيوتر سحابي خاص بك' },
  'row.when': { en: 'When your agents work', ar: 'متى يعمل وكلاؤك' },
  'row.when.free': { en: 'While your computer is on', ar: 'ما دام كمبيوترك مفتوحا' },
  'row.when.paid': { en: 'At any hour, even with your computer off', ar: 'في أي ساعة، حتى وكمبيوترك مغلق' },
  'row.where': { en: 'Where you open Labib', ar: 'أين تفتح لبيب' },
  'row.where.free': { en: 'Your computer, and your phone while the computer is on', ar: 'كمبيوترك، وجوالك ما دام كمبيوترك مفتوحا' },
  'row.where.paid': { en: 'Your computer, your phone and a browser, at any time', ar: 'كمبيوترك وجوالك والمتصفح، في أي وقت' },
  'row.channels': { en: 'Apps you can talk to them in', ar: 'تكلّمهم من' },
  'row.channels.free': { en: 'Telegram, Slack and Discord', ar: 'Telegram وSlack وDiscord' },
  'row.channels.paid': { en: 'WhatsApp and Microsoft Teams, and the free ones too', ar: 'WhatsApp وMicrosoft Teams، ومعهما ما في المجاني' },
  'row.agents': { en: 'How many agents', ar: 'عدد الوكلاء' },
  'row.agents.free': { en: 'As many as you like', ar: 'أي عدد تريد' },
  'row.agents.paid': { en: 'As many as you like. Between {min} and {max} work at the same time, depending on the plan', ar: 'أي عدد تريد، ويعمل منهم في الوقت نفسه من {min} إلى {max} بحسب الباقة' },
  'row.voice': { en: 'Voice calls', ar: 'المكالمات الصوتية' },
  'row.voice.free': { en: '{free} minutes, once for each account', ar: '{free} دقيقة مرة واحدة لكل حساب' },
  'row.voice.paid': { en: 'Between {min} and {max} hours every month, depending on the plan', ar: 'من {min} إلى {max} ساعة كل شهر بحسب الباقة' },
  'row.ai': { en: 'The AI', ar: 'الذكاء الاصطناعي' },
  'row.ai.free': { en: 'Free models, or your own account with a provider', ar: 'نماذج مجانية، أو حسابك لدى مزوّد' },
  'row.ai.paid': { en: 'The same. Your plan doesn’t include accounts with AI providers', ar: 'كما في المجاني. والباقة لا تشمل حسابات مزوّدي الذكاء الاصطناعي' },
  'row.whole': { en: 'Your data', ar: 'بياناتك' },
  'row.whole.free': { en: 'On your computer', ar: 'على كمبيوترك' },
  'row.whole.paid': { en: 'Your whole Labib in the cloud, with a copy sent to your computer once a day', ar: 'لبيب كله في السحابة، وتنزل نسخة إلى كمبيوترك مرة كل يوم' },

  'pricing.choose': { en: 'Choose a plan', ar: 'اختر باقتك' },
  'pricing.for': { en: 'Who it’s for', ar: 'لمن الباقة' },
  'pricing.me': { en: 'For me', ar: 'لي' },
  'pricing.team': { en: 'For a team', ar: 'لفريق' },
  'pricing.billing': { en: 'Billing', ar: 'مدة الدفع' },
  'pricing.monthly': { en: 'Monthly', ar: 'شهري' },
  'pricing.yearly': { en: 'Yearly', ar: 'سنوي' },
  'pricing.yearly.gift': { en: '2 months free', ar: 'شهران مجانا' },
  'pricing.team.sub': { en: 'Everyone on the team shares the agents, routines and apps on one cloud computer.', ar: 'يتشارك أعضاء الفريق الوكلاء والروتينات والتطبيقات على كمبيوتر سحابي واحد.' },
  // team plans are bought in the app (labib/packages/ui accountPages, "Start a team"); the account page sells personal ones only
  'pricing.team.how': { en: 'You start your team inside Labib, from the plan settings, and invite the others from there.', ar: 'تنشئ فريقك من داخل لبيب، من إعدادات الباقة، ومنها تدعو بقية الأعضاء.' },
  'pricing.good': { en: 'Paying, cancelling and refunds', ar: 'الدفع والإلغاء والاسترجاع' },
  'pricing.subscribe': { en: 'Subscribe', ar: 'اشترك' },
  'pricing.subscribeTo': { en: 'Subscribe to {plan}', ar: 'اشترك في باقة «{plan}»' },
  'people.label': { en: 'People on your team', ar: 'عدد أعضاء فريقك' },
  'people.fewer': { en: 'One fewer', ar: 'أقل بواحد' },
  'people.more': { en: 'One more', ar: 'أكثر بواحد' },
  'people.count_zero': { en: '{count} people', ar: '{count} شخص' },
  'people.count_one': { en: '1 person', ar: 'شخص واحد' },
  'people.count_two': { en: '{count} people', ar: 'شخصان' },
  'people.count_few': { en: '{count} people', ar: '{count} أشخاص' },
  'people.count_many': { en: '{count} people', ar: '{count} شخصا' },
  'people.count_other': { en: '{count} people', ar: '{count} شخص' },
  'people.tooMany': { en: 'Your team is larger than this plan takes.', ar: 'فريقك أكبر من سعة هذه الباقة.' },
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
  'plan.starter.share': { en: 'Share an agent with a link', ar: 'شارك وكيلك برابط' },
  'plan.pro.work': { en: 'Room for busy websites all day', ar: 'يتّسع للعمل في المواقع المزدحمة طوال اليوم' },
  'plan.max.work': { en: 'Room for heavy websites and long jobs', ar: 'يتّسع للمواقع الثقيلة والمهام الطويلة' },
  'plan.team.roles': { en: 'Admin and member roles', ar: 'صلاحيات للمشرف وللعضو' },
  'plan.team.signIn': { en: 'Each member signs in with their own account', ar: 'كل عضو يدخل بحسابه الخاص' },
  'plan.starter.blurb': { en: 'Your agents keep working in the cloud while your computer is off.', ar: 'يكمل وكلاؤك عملهم في السحابة وكمبيوترك مغلق.' },
  'plan.pro.blurb': { en: 'For agents that spend the day in a browser and your apps.', ar: 'لوكلاء يقضون يومهم في المتصفح وتطبيقاتك.' },
  'plan.max.blurb': { en: 'For many agents at once, heavy websites and long jobs.', ar: 'لوكلاء كثيرين يعملون معا، ولمواقع ثقيلة ومهام طويلة.' },
  'plan.ultra.blurb': { en: 'Our largest plan, for a whole team of agents at work.', ar: 'أكبر باقاتنا، لفريق كامل من الوكلاء يعمل معا.' },
  'plan.team.blurb': { en: 'A small team sharing agents, routines and apps.', ar: 'فريق صغير يتشارك الوكلاء والروتينات والتطبيقات.' },
  'plan.business.blurb': { en: 'A growing team whose agents are busy all day.', ar: 'فريق ينمو، ووكلاؤه مشغولون طوال اليوم.' },
  'plan.scale.blurb': { en: 'Our largest team plan, for a company with many agents at work.', ar: 'أكبر باقات الفرق، لشركة يعمل فيها وكلاء كثيرون.' },
  'plan.recommended': { en: 'Recommended', ar: 'نوصي بها' },
  'price.currency': { en: 'SAR', ar: 'ر.س' },
  'price.perMonth': { en: 'a month', ar: 'شهريا' },
  'price.perYear': { en: 'a year', ar: 'سنويا' },
  'price.insteadOf': { en: 'Instead of {price} SAR paid monthly.', ar: 'بدلا من {price} ر.س إذا دفعت كل شهر.' },
  'price.renews': { en: 'Paid every month until you cancel.', ar: 'تُدفع كل شهر إلى أن تلغيها.' },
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
  'price.member': { en: 'The first member is included. Each one after that is {price} SAR a month.', ar: 'العضو الأول ضمن السعر، وكل عضو بعده {price} ر.س شهريا.' },
  'price.memberYear': { en: 'The first member is included. Each one after that is {price} SAR a year.', ar: 'العضو الأول ضمن السعر، وكل عضو بعده {price} ر.س سنويا.' },
  'price.upTo_zero': { en: 'Up to {count} members', ar: 'حتى {count} عضو' },
  'price.upTo_one': { en: 'Up to {count} member', ar: 'حتى عضو واحد' },
  'price.upTo_two': { en: 'Up to {count} members', ar: 'حتى عضوين' },
  'price.upTo_few': { en: 'Up to {count} members', ar: 'حتى {count} أعضاء' },
  'price.upTo_many': { en: 'Up to {count} members', ar: 'حتى {count} عضوا' },
  'price.upTo_other': { en: 'Up to {count} members', ar: 'حتى {count} عضو' },

  'fact.cancel': { en: 'Cancelling', ar: 'الإلغاء' },
  'fact.cancel.body': { en: 'From the app or your account page. The plan keeps working until the end of the time you paid for.', ar: 'من التطبيق أو من صفحة حسابك. وتبقى الباقة تعمل إلى نهاية المدة التي دفعتها.' },
  'fact.refund': { en: 'Refunds', ar: 'استرجاع المبلغ' },
  'fact.refund.body': { en: 'Your first payment comes back in full if you ask within {days} days. Renewals aren’t refunded.', ar: 'نعيد لك أول دفعة كاملة إذا طلبت خلال {days} يوما. أما التجديد فلا يُسترجع.' },
  'fact.refund.link': { en: 'Refund policy', ar: 'سياسة الاسترجاع' },
  'fact.yearly': { en: 'Paying yearly', ar: 'الدفع السنوي' },
  'fact.yearly.body': { en: 'You pay for {months} months and use the plan for a year.', ar: 'تدفع قيمة {months} أشهر وتستخدم الباقة سنة كاملة.' },
  'fact.end': { en: 'After a plan ends', ar: 'بعد انتهاء الباقة' },
  'fact.end.body': { en: 'You go back to free Labib. What’s on your cloud computer is kept for {days} days, and you can download it in that time.', ar: 'ترجع إلى لبيب المجاني، ونحفظ ما على كمبيوترك السحابي {days} يوما تستطيع أن تنزّله خلالها.' },
  'fact.bigger': { en: 'More than {count} people', ar: 'فريق أكبر من {count} شخصا' },
  'fact.bigger.body': { en: 'Write to us at {email} and we’ll work out a price with you.', ar: 'راسلنا على {email} لنتفق معك على السعر.' },
  'fact.pay': { en: 'How you pay', ar: 'طريقة الدفع' },
  'fact.pay.body': { en: 'By card, through the EdfaPay payment gateway, in Saudi riyals. It sends you a VAT invoice for every payment.', ar: 'بالبطاقة عبر بوابة الدفع EdfaPay، وبالريال السعودي. وتصدر لك فاتورة ضريبية عن كل دفعة.' },

  // ---------- download ----------
  'download.title': { en: 'Get Labib on your computer, then on your phone', ar: 'نزّل لبيب على كمبيوترك، ثم على جوالك' },
  'download.sub': {
    en: 'Labib is in a trial before its launch, and these links always give you the latest version. If something doesn’t work, tell us at {email}.',
    ar: 'لبيب في فترة تجريبية قبل الإطلاق، وهذه الروابط تعطيك أحدث نسخة دائما. وإذا لم يعمل شيء، أخبرنا على {email}.',
  },
  'download.file': { en: 'File', ar: 'الملف' },
  'download.size': { en: 'about {mb} MB', ar: 'نحو \u2068{mb} MB\u2069' },
  'download.needs': { en: 'Needs', ar: 'يحتاج إلى' },
  'download.windows.body': { en: 'This is where Labib and your agents run. Install it, hire a team and give it its first job. You don’t need an account.', ar: 'عليه يعمل لبيب ووكلاؤك. ثبّته، ووظّف فريقا، وسلّمه أول عمل. ولا تحتاج إلى حساب.' },
  'download.windows.needs': { en: '64-bit Windows (x64)', ar: 'Windows بمعالج 64 بت (x64)' },
  'download.windows.how': {
    en: 'Windows may ask whether you trust the file, because we haven’t signed it digitally yet. If you downloaded it from this page, choose “More info”, then “Run anyway”.',
    ar: 'قد يسألك Windows هل تثق بالملف، لأننا لم نوقّعه رقميا بعد. إذا نزّلته من هذه الصفحة، فاختر «مزيد من المعلومات» (More info) ثم «التشغيل على أي حال» (Run anyway).',
  },
  'download.android.body': { en: 'Your chats and approvals, and voice calls with your agents. Connect it once, by scanning the code Labib shows on your computer.', ar: 'محادثاتك وموافقاتك ومكالماتك الصوتية مع وكلائك. تربطه مرة واحدة بمسح الرمز الذي يعرضه لبيب على كمبيوترك.' },
  'download.android.cta': { en: 'Download for Android', ar: 'نزّل تطبيق Android' },
  'download.android.needs': { en: 'A recent Android phone (arm64), and Labib on a computer', ar: 'جوال Android حديث (arm64)، ولبيب على كمبيوتر' },
  'download.android.how': { en: 'Android will ask you to allow an app from outside its store. Allow it, then open the file.', ar: 'سيطلب Android إذنك لتثبيت تطبيق من خارج متجره. اسمح بذلك ثم افتح الملف.' },
  'download.web.body': { en: 'Open your cloud computer in a page that looks just like the app, from any computer and with nothing to install.', ar: 'افتح كمبيوترك السحابي من أي كمبيوتر، في صفحة بشكل التطبيق نفسه وبلا تثبيت.' },
  'download.web.cta': { en: 'Open Labib in the browser', ar: 'افتح لبيب في المتصفح' },
  'download.web.needs': { en: 'It needs a subscription', ar: 'يحتاج إلى اشتراك' },
  'download.chrome.body': { en: 'It opens your agents beside the page you’re on, and shares with them only the tab you pick. Each site needs your permission first.', ar: 'تفتح وكلاءك بجانب الصفحة التي أمامك، وتشارك معهم التبويب الذي تختاره وحده. وكل موقع يحتاج إلى إذنك أولا.' },
  'download.chrome.says': { en: 'I read the page. Their lowest price is 430 a chair, delivered within a week.', ar: 'قرأت الصفحة. أقل سعر عندهم 430 للكرسي، والتوصيل خلال أسبوع.' },
  'download.chrome.sees': { en: 'Sees this tab only', ar: 'يرى هذا التبويب فقط' },
  'download.iphone.body': { en: 'The app is written and we’re testing it before we release it. Until then you can talk to your agents from your iPhone in Telegram.', ar: 'التطبيق مكتوب، ونجرّبه قبل أن ننشره. وإلى ذلك الوقت تستطيع أن تكلّم وكلاءك من iPhone عبر Telegram.' },
  'download.mini.me': { en: 'Where is the chairs quotation?', ar: 'أين وصل عرض الكراسي؟' },
  'download.mini.says': { en: 'It’s ready, and waiting for your OK to send.', ar: 'جاهز، وينتظر موافقتك على الإرسال.' },
  'download.others': { en: 'Mac and Linux', ar: 'Mac وLinux' },
  'download.others.body': { en: 'There’s no version for either right now. With a subscription you can use Labib on them in a browser.', ar: 'لا توجد نسخة لأي منهما الآن. ومع الاشتراك تستخدم لبيب عليهما من المتصفح.' },
  'download.next': { en: 'Your first steps', ar: 'خطواتك الأولى' },
  'download.next.1': { en: 'Open Labib and hire a ready team, or make one agent.', ar: 'افتح لبيب ووظّف فريقا جاهزا، أو اصنع وكيلا واحدا.' },
  'download.next.2': { en: 'Choose a free AI model, or connect your account with a provider.', ar: 'اختر نموذجا مجانيا، أو اربط حسابك لدى مزوّد ذكاء اصطناعي.' },
  'download.next.3': { en: 'Give the team a real job, such as a quotation you owe someone today.', ar: 'سلّم الفريق عملا حقيقيا، مثل عرض سعر مطلوب منك اليوم.' },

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
