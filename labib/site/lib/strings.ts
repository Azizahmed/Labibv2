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
  'nav.teams': { en: 'Teams', ar: 'الفرق' },
  'nav.plans': { en: 'Plans', ar: 'الباقات' },
  'nav.download': { en: 'Download', ar: 'التنزيل' },
  'nav.questions': { en: 'Common questions', ar: 'الأسئلة الشائعة' },
  'nav.account': { en: 'Sign in', ar: 'تسجيل الدخول' },
  'nav.mine': { en: 'Account', ar: 'الحساب' },
  'nav.cta': { en: 'Download Labib', ar: 'تنزيل لبيب' },
  'nav.look': { en: 'Switch between light and dark', ar: 'التبديل بين الفاتح والداكن' },

  'meta.home.title': { en: 'Labib: AI agents for work', ar: 'لبيب: وكلاء ذكاء اصطناعي للعمل' },
  'meta.home.description': {
    en: 'AI agents that prepare quotations, meeting minutes and customer messages, in Arabic and English. Free on your own computer.',
    ar: 'وكلاء ذكاء اصطناعي يجهّزون عروض الأسعار ومحاضر الاجتماعات ورسائل العملاء، بالعربية والإنجليزية. مجاني على كمبيوترك.',
  },
  'meta.pricing.title': { en: 'Plans and prices · Labib', ar: 'الباقات والأسعار · لبيب' },
  'meta.pricing.description': {
    en: 'Labib is free on your computer. A cloud computer, which works even after you close yours, starts at {price} SAR a month, VAT included.',
    ar: 'لبيب مجاني على كمبيوترك. والكمبيوتر السحابي، الذي يعمل حتى بعد إغلاق كمبيوترك، يبدأ من {price} ر.س شهريا شاملة الضريبة.',
  },
  'meta.download.title': { en: 'Download · Labib', ar: 'التنزيل · لبيب' },
  'meta.download.description': {
    en: 'Labib for Windows, Mac, Linux and Android, and in the browser for subscribers.',
    ar: 'تنزيل لبيب لأنظمة Windows وMac وLinux وتطبيق Android، وفتحه من المتصفح للمشتركين.',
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
  'meta.licences.title': { en: 'Licences · Labib', ar: 'التراخيص · لبيب' },
  'meta.licences.description': { en: 'The open source projects Labib is built with, and the licence of each.', ar: 'المشاريع مفتوحة المصدر المستخدمة في لبيب، وترخيص كل منها.' },
  'meta.notFound.title': { en: 'Page not found · Labib', ar: 'الصفحة غير موجودة · لبيب' },

  // ---------- home: the first screen ----------
  'hero.title': { en: 'AI agents for work', ar: 'وكلاء ذكاء اصطناعي للعمل' },
  // the title as it is seen: this line, then the kind of work, which changes (components/Cast.tsx). Read aloud, it is hero.title
  'hero.line': { en: 'AI agents', ar: 'وكلاء ذكاء اصطناعي' },
  'hero.work.1': { en: 'for accounting', ar: 'للمحاسبة' },
  'hero.work.2': { en: 'for contracts', ar: 'للعقود' },
  'hero.work.3': { en: 'for hiring', ar: 'للتوظيف' },
  'hero.work.4': { en: 'for finance', ar: 'للتمويل' },
  'hero.work.6': { en: 'for marketing', ar: 'للتسويق' },
  'hero.work.7': { en: 'for sales', ar: 'للمبيعات' },
  // what each of the Founding team's eight says beside the title, in the catalogue's order: examples
  'hero.say.0': { en: 'Next step: the commercial registration.', ar: 'الخطوة التالية: إصدار السجل التجاري.' },
  'hero.say.1': { en: 'I checked the VAT return. Two invoices are missing.', ar: 'راجعت إقرار الضريبة. تنقصه فاتورتان.' },
  'hero.say.2': { en: 'One clause in the contract needs changing.', ar: 'في العقد بند يحتاج إلى تعديل.' },
  'hero.say.3': { en: 'Three interviews on Thursday.', ar: 'ثلاث مقابلات يوم الخميس.' },
  'hero.say.4': { en: 'The cash plan is ready to review.', ar: 'جدول النقد جاهز للمراجعة.' },
  'hero.say.5': { en: 'Customer notes are sorted in a table.', ar: 'ملاحظات العملاء مرتبة في جدول.' },
  'hero.say.6': { en: 'The opening post is ready to review.', ar: 'منشور الافتتاح جاهز للمراجعة.' },
  'hero.say.7': { en: 'Two new tenders on Etimad.', ar: 'منافستان جديدتان في منصة اعتماد.' },
  'hero.sub': {
    en: 'For business owners and their staff. An agent prepares the quotation, the minutes or the customer message, and you review it before it goes out.',
    ar: 'لأصحاب المنشآت وموظفيها. يجهّز الوكيل عرض السعر أو محضر الاجتماع أو رسالة العميل، وتراجعه قبل إرساله.',
  },
  'hero.cta': { en: 'Download for Windows', ar: 'تنزيل لنظام Windows' },
  'hero.plans': { en: 'Plans and prices', ar: 'الباقات والأسعار' },
  'hero.free': { en: 'Free on your own computer. No account or card needed.', ar: 'مجاني على كمبيوترك، بلا حساب أو بطاقة.' },

  // the app's window in the first screen: a sales team on one job, waiting for a decision. The buttons work
  'demo.label': { en: 'An example from inside Labib', ar: 'مثال من داخل لبيب' },
  'demo.hint': { en: 'An example from inside Labib. Allow and reject both work here.', ar: 'مثال من داخل لبيب. زر السماح وزر الرفض يعملان هنا.' },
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
  // ---------- home: how it works, one step beside its picture ----------
  'how.title': { en: 'How it works', ar: 'طريقة العمل' },
  'how.sub': {
    en: 'From one message to an agent, to a team that shares out the work and waits for your approval.',
    ar: 'من رسالة إلى وكيل واحد، إلى فريق يوزّع العمل وينتظر موافقتك.',
  },
  'how.1': { en: 'Messaging an agent', ar: 'مراسلة وكيل' },
  'how.1.body': {
    en: 'Each agent has a name, a job and a memory. Write the request the way you would to a colleague.',
    ar: 'لكل وكيل اسم وعمل وذاكرة. اكتب له الطلب كما تكتبه لزميل في العمل.',
  },
  'how.1.me': { en: 'Check my VAT return before I file it.', ar: 'راجع إقرار الضريبة قبل أن أرفعه.' },
  'how.1.says': { en: 'Checked. Two purchase invoices have no VAT number:', ar: 'راجعته. فاتورتان من المشتريات بلا رقم ضريبي:' },
  'how.1.row1': { en: 'Printing invoice', ar: 'فاتورة المطبوعات' },
  'how.1.row2': { en: 'Office furniture invoice', ar: 'فاتورة الأثاث المكتبي' },
  'how.1.state': { en: 'VAT number missing', ar: 'الرقم الضريبي ناقص' },
  'how.2': { en: 'Setting up a team', ar: 'تكوين فريق' },
  'how.2.body': {
    en: 'A team is one chat with several agents in it. One of them leads. Add a ready-made team, or choose the members.',
    ar: 'الفريق محادثة واحدة فيها أكثر من وكيل، ويقودها أحدهم. أضف فريقا جاهزا، أو اختر الأعضاء.',
  },
  'how.2.lead': { en: 'Leads', ar: 'القائد' },
  'how.3': { en: 'Sharing out the work', ar: 'توزيع العمل' },
  'how.3.body': {
    en: 'The lead gives each member a part of the request. Their status shows beside their name.',
    ar: 'يعطي القائد كل عضو جزءا من الطلب. وتظهر حالة العضو بجانب اسمه.',
  },
  'how.3.me': { en: 'A supplier sent a contract and three invoices. Review them.', ar: 'أرسل المورّد عقدا وثلاث فواتير. راجعوها.' },
  'how.3.says': { en: '{lawyer} will review the contract, and {books} will review the invoices.', ar: '{lawyer} يراجع العقد، و{books} يراجع الفواتير.' },
  'how.3.done': { en: 'Finished', ar: 'انتهى' },
  'how.4': { en: 'Approving from your phone', ar: 'الموافقة من الجوال' },
  'how.4.body': {
    en: 'What needs your approval appears on your phone and your computer. Allow it, or reject it and say what to change.',
    ar: 'يظهر ما ينتظر موافقتك على الجوال والكمبيوتر. وافق عليه، أو ارفضه واكتب التعديل المطلوب.',
  },

  // ---------- home: work to hand over ----------
  'work.title': { en: 'What agents do', ar: 'أعمال الوكلاء' },
  'work.sub': {
    en: 'Examples of requests, each with the agent that handles it. All of these agents are ready to add.',
    ar: 'أمثلة على طلبات، ومع كل طلب الوكيل الذي ينفّذه. هؤلاء الوكلاء جاهزون للإضافة.',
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
    en: '{teams} teams, {starters} agents that work on their own, and {skills} skills. You can also create an agent from scratch.',
    ar: '{teams} فريقا، و{starters} وكيلا يعمل كل منهم وحده، و{skills} مهارة. ويمكن إنشاء وكيل من البداية.',
  },
  'work.cta': { en: 'Download Labib', ar: 'تنزيل لبيب' },

  // ---------- home: who decides ----------
  'ask.title': { en: 'Agent permissions', ar: 'أذونات الوكلاء' },
  'ask.sub': {
    en: 'Each agent has a setting for when it asks you. The suggested one to start with is “{first}”.',
    ar: 'لكل وكيل إعداد يحدد متى يستأذنك. الإعداد المقترح للبداية هو «{first}».',
  },
  'ask.start': { en: 'Suggested', ar: 'المقترح' },
  // the four choices, in the app's own words (labib/packages/ui/src/appWords/strings.ts; test/facts.test.ts holds them to it)
  'mode.default': { en: 'Ask first', ar: 'يستأذن أولا' },
  'mode.default.desc': { en: 'Asks before changing files or running commands.', ar: 'يستأذنك قبل أن يغيّر الملفات أو يشغّل الأوامر.' },
  'mode.acceptEdits': { en: 'Accept edits', ar: 'قبول التعديلات' },
  'mode.acceptEdits.desc': { en: 'Changes files freely. Asks before anything else.', ar: 'يغيّر الملفات بحرية، ويستأذنك قبل أي شيء آخر.' },
  'mode.auto': { en: 'Auto', ar: 'تلقائي' },
  'mode.auto.desc': { en: 'Goes ahead with safe actions on its own and asks you about the rest.', ar: 'يمضي في الخطوات الآمنة وحده، ويسألك عن الباقي.' },
  'mode.bypassPermissions': { en: 'Full access', ar: 'وصول كامل' },
  'mode.bypassPermissions.desc': { en: 'Runs everything without asking.', ar: 'ينفّذ كل شيء دون أن يسأل.' },
  'undo.title': { en: 'Time to undo', ar: 'مهلة التراجع' },
  // the countdown (labib/packages/outward): what it holds, and what it doesn't
  'undo.body': {
    en: 'Before an agent sends, posts, pays or deletes in a connected app, it waits {seconds} seconds and shows Undo. You can set the wait from {min} to {max} seconds.',
    ar: 'قبل الإرسال أو النشر أو الدفع أو الحذف في تطبيق مربوط، ينتظر الوكيل {seconds} ثوان ويظهر زر «تراجع». يمكن ضبط المدة من {min} إلى {max} ثانية.',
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
  'kit.office.title': { en: 'Agent status', ar: 'متابعة الوكلاء' },
  'kit.office.body': {
    en: 'An agent that comes with Labib. It shows what each agent is doing and what needs your approval, and passes requests to the right agent. It can’t approve for you.',
    ar: 'وكيل موجود في لبيب من البداية. يعرض عمل كل وكيل وما ينتظر موافقتك، ويحوّل الطلب إلى الوكيل المناسب. ولا يوافق بدلا منك.',
  },
  'kit.office.q': { en: 'What’s going on?', ar: 'ما الذي يجري الآن؟' },
  'kit.office.a': { en: 'One thing is waiting for you.', ar: 'أمر واحد ينتظر قرارك.' },
  'kit.office.working': { en: 'Working', ar: 'يعمل' },
  'kit.office.waiting': { en: 'Waiting for your OK', ar: 'ينتظر موافقتك' },
  'kit.office.free': { en: 'Free', ar: 'متفرّغ' },
  'kit.learn': { en: 'Learning', ar: 'التعلّم' },
  'kit.learn.title': { en: 'Agent memory', ar: 'ذاكرة الوكيل' },
  'kit.learn.body': {
    en: 'An agent saves your corrections and how you like the work done, and tells you what it saved. If it got it wrong, press Undo.',
    ar: 'يحفظ الوكيل تصحيحاتك وطريقة العمل التي تفضلها، ويخبرك بما حفظ. إذا أخطأ، فاضغط «تراجع».',
  },
  'kit.learn.me': { en: 'Always write amounts in riyals, with VAT on its own line.', ar: 'اكتب المبالغ بالريال دائما، والضريبة في سطر مستقل.' },
  'kit.learn.says': { en: 'I’ve changed the quotation.', ar: 'عدّلت العرض.' },
  'kit.learn.line': { en: 'Learned: amounts in riyals, VAT on its own line', ar: 'تعلّمتُ: المبالغ بالريال، والضريبة في سطر مستقل' },
  'kit.tasks': { en: 'Tasks', ar: 'المهام' },
  'kit.tasks.title': { en: 'Suggested tasks', ar: 'المهام المقترحة' },
  'kit.tasks.body': {
    en: 'Agents suggest tasks from what is said in chats. Add each one to your list or delete it.',
    ar: 'يقترح الوكلاء مهام مما يرد في المحادثات. أضف المهمة إلى القائمة أو احذفها.',
  },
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
    en: 'Work that repeats at a set time. In the free version your computer has to be on. With a subscription it runs at any hour.',
    ar: 'عمل يتكرر في موعد محدد. في النسخة المجانية يجب أن يكون كمبيوترك مفتوحا، ومع الاشتراك يعمل في أي ساعة.',
  },
  'kit.routines.brief': { en: 'Morning brief', ar: 'موجز الصباح' },
  'kit.routines.briefWhen': { en: 'Workdays, 7:00 AM', ar: 'أيام العمل 7:00 ص' },
  'kit.routines.tenders': { en: 'Tender watch', ar: 'رصد المنافسات' },
  'kit.routines.tendersWhen': { en: 'Workdays, 8:00 AM', ar: 'أيام العمل 8:00 ص' },
  'kit.routines.open': { en: 'Open items', ar: 'البنود المفتوحة' },
  'kit.routines.openWhen': { en: 'Thursdays, 1:00 PM', ar: 'كل خميس 1:00 م' },
  'kit.flows': { en: 'Workflows', ar: 'سير العمل' },
  'kit.flows.title': { en: 'Workflows', ar: 'سير العمل' },
  'kit.flows.body': {
    en: 'Work that passes through several agents in the same order. Any step can wait for your approval.',
    ar: 'عمل يمر على أكثر من وكيل بالترتيب نفسه. ويمكن أن تنتظر أي خطوة موافقتك.',
  },
  'kit.flows.one': { en: 'New request', ar: 'طلب جديد' },
  'kit.flows.two': { en: '{name} prepares it', ar: '{name} تجهّز العرض' },
  'kit.flows.three': { en: 'You approve', ar: 'توافق أنت' },
  'kit.flows.four': { en: '{name} sends it', ar: '{name} يرسله' },
  'kit.notes': { en: 'Notes', ar: 'الملاحظات' },
  'kit.notes.title': { en: 'Notes', ar: 'الملاحظات' },
  'kit.notes.body': { en: 'Agents can read a note, and summarise or finish it when you ask.', ar: 'يقرأ الوكيل الملاحظة، ويلخصها أو يكملها عند الطلب.' },
  'kit.notes.name': { en: 'Supplier meeting', ar: 'اجتماع المورّد' },
  'kit.notes.text': { en: 'Agreed on delivery on Sunday. Still need the account number and a copy of the registration.', ar: 'اتفقنا على التسليم يوم الأحد. ينقصنا رقم الحساب وصورة السجل.' },
  'kit.pages': { en: 'Pages', ar: 'الصفحات' },
  'kit.pages.title': { en: 'Reports and dashboards', ar: 'التقارير واللوحات' },
  'kit.pages.body': { en: 'The agent makes the report as a page, and changes it when you ask.', ar: 'ينشئ الوكيل التقرير في صفحة، ويعدّله عند الطلب.' },
  'kit.pages.name': { en: 'This month’s sales', ar: 'مبيعات الشهر' },
  'kit.apps.title': { en: 'Connected apps', ar: 'التطبيقات المربوطة' },
  'kit.apps.body': {
    en: 'Over 1,500 apps. You sign in to each one, and can turn it off for any agent.',
    ar: 'أكثر من 1,500 تطبيق. تسجّل الدخول إلى كل تطبيق، ويمكن إيقافه عن أي وكيل.',
  },
  'kit.models.title': { en: 'AI models', ar: 'نماذج الذكاء الاصطناعي' },
  'kit.models.body': {
    en: 'Free models that need no account, or your own account with a provider.',
    ar: 'نماذج مجانية لا تحتاج إلى حساب، أو حسابك لدى أحد المزوّدين.',
  },
  'kit.models.free': { en: 'Free models', ar: 'نماذج مجانية' },

  // ---------- home: what a subscription is for ----------
  'cloud.title': { en: 'Free and subscription', ar: 'النسخة المجانية والاشتراك' },
  'cloud.sub': {
    en: 'The free version works on your own computer while it is on. A subscription adds a cloud computer that carries on after you close yours.',
    ar: 'تعمل النسخة المجانية على كمبيوترك ما دام مفتوحا. ويضيف الاشتراك كمبيوترا سحابيا يستمر في العمل بعد إغلاق كمبيوترك.',
  },
  'cloud.own': { en: 'Your computer', ar: 'كمبيوترك' },
  'cloud.own.on': { en: 'Your computer is on, and the agents on it are working.', ar: 'كمبيوترك مفتوح، والوكلاء يعملون عليه.' },
  'cloud.own.off': { en: 'Your computer is off. The agents on it wait until you open it.', ar: 'كمبيوترك مغلق، والوكلاء ينتظرون حتى تفتحه.' },
  'cloud.theirs': { en: 'Cloud computer', ar: 'الكمبيوتر السحابي' },
  'cloud.theirs.line': { en: 'A cloud computer works at any hour.', ar: 'كمبيوتر سحابي يعمل في أي ساعة.' },
  'cloud.close': { en: 'Close your computer', ar: 'إغلاق كمبيوترك' },
  'cloud.open': { en: 'Open your computer', ar: 'فتح كمبيوترك' },
  'cloud.get.computer': { en: 'A cloud computer of your own', ar: 'كمبيوتر سحابي مستقل' },
  'cloud.get.computer.body': { en: 'It isn’t shared with other customers.', ar: 'لا يشاركك فيه عميل آخر.' },
  'cloud.get.open': { en: 'Open it from any device', ar: 'الفتح من أي جهاز' },
  'cloud.get.open.body': { en: 'Your computer, your phone or a browser.', ar: 'من الكمبيوتر أو الجوال أو المتصفح.' },
  'cloud.get.channels': { en: 'WhatsApp and Microsoft Teams', ar: 'WhatsApp وMicrosoft Teams' },
  'cloud.get.channels.body': {
    en: 'For messaging agents, as well as Telegram, Slack and Discord from the free version.',
    ar: 'لمراسلة الوكلاء، إضافة إلى Telegram وSlack وDiscord المتاحة في النسخة المجانية.',
  },
  'cloud.get.voice': { en: 'Monthly voice hours', ar: 'ساعات صوتية شهرية' },
  'cloud.get.voice.body': { en: 'From {min} to {max} hours of calls with agents, depending on the plan. A free account has {free} minutes to try it.', ar: 'من {min} إلى {max} ساعة من المكالمات مع الوكلاء، حسب الباقة. وفي الحساب المجاني {free} دقيقة للتجربة.' },
  'cloud.get.photos': { en: 'Monthly photos', ar: 'صور شهرية' },
  'cloud.get.photos.body': { en: 'From {min} to {max} photos made by the agents, depending on the plan. A free account has {free} photos to try it.', ar: 'من {min} إلى {max} صورة يصنعها الوكلاء، حسب الباقة. وفي الحساب المجاني {free} صور للتجربة.' },
  'cloud.get.share': { en: 'Share an agent with a link', ar: 'مشاركة وكيل برابط' },
  'cloud.get.share.body': { en: 'Anyone with the link can use the agent.', ar: 'يستخدم الوكيل كل من لديه الرابط.' },
  'cloud.get.end': { en: 'After a plan ends', ar: 'بعد انتهاء الباقة' },
  'cloud.get.end.body': { en: 'What’s on the cloud computer is kept for {days} days. In that time you can download it or subscribe again.', ar: 'تبقى ملفات الكمبيوتر السحابي محفوظة {days} يوما. يمكن خلالها تنزيلها أو تجديد الاشتراك.' },
  'cloud.zero': { en: '0 SAR', ar: '0 ر.س' },
  'cloud.free.note': { en: 'For as long as you like, with no account or card.', ar: 'بلا مدة محددة، وبلا حساب أو بطاقة.' },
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
    en: 'Labib runs on your computer, and your phone connects to it. The connection between them is encrypted end to end.',
    ar: 'يعمل لبيب على الكمبيوتر، ويتصل به الجوال. والاتصال بينهما مشفّر من طرف إلى طرف.',
  },
  'devices.now': { en: 'Available', ar: 'متاح' },
  'devices.subscribers': { en: 'For subscribers', ar: 'للمشتركين' },
  'devices.soon': { en: 'Coming soon', ar: 'قريبا' },
  'devices.run': { en: 'Labib runs on these', ar: 'يعمل عليها لبيب' },
  'devices.run.line': { en: 'Install Labib on one of them, and the agents work there.', ar: 'ثبّت لبيب على أحدها، وعليه يعمل الوكلاء.' },
  'devices.join': { en: 'These connect to it', ar: 'تتصل بلبيب' },
  'devices.join.line': { en: 'Follow the agents from any of them.', ar: 'تابع الوكلاء من أي منها.' },
  'devices.windows': { en: '64-bit (x64)', ar: 'بمعالج 64 بت (x64)' },
  'devices.linux': { en: 'Ubuntu, Debian and others', ar: 'Ubuntu وDebian وغيرهما' },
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
    en: 'Yes, on your own computer, with as many agents as you like. A subscription is only for a cloud computer that works after you close yours, or for more voice time than the free {minutes} minutes.',
    ar: 'نعم، على كمبيوترك وبأي عدد من الوكلاء. الاشتراك لمن يحتاج إلى كمبيوتر سحابي يعمل بعد إغلاق كمبيوتره، أو إلى وقت صوتي أكثر من {minutes} دقيقة المجانية.',
  },
  'faq.ai.q': { en: 'Which AI models can I use?', ar: 'ما نماذج الذكاء الاصطناعي المتاحة؟' },
  'faq.ai.a': {
    en: 'There are free models that need no account. You can also connect your account with a provider, such as Claude Code or Codex, and the provider bills you directly. A Labib plan doesn’t include those accounts.',
    ar: 'توجد نماذج مجانية لا تحتاج إلى حساب. ويمكن ربط حسابك لدى مزوّد مثل Claude Code أو Codex، ويحاسبك المزوّد مباشرة. باقة لبيب لا تشمل هذه الحسابات.',
  },
  'faq.apps.q': { en: 'Which apps can agents work in?', ar: 'ما التطبيقات التي يعمل عليها الوكلاء؟' },
  'faq.apps.a': {
    en: 'Over 1,500, including Gmail, Google Sheets, Excel and Slack. You sign in to each one through a service called Composio, and some ask for a key of your own. You can turn any app off for any agent.',
    ar: 'أكثر من 1,500 تطبيق، منها Gmail وGoogle Sheets وExcel وSlack. تسجّل الدخول إلى كل تطبيق عبر خدمة Composio، وبعضها يطلب مفتاحا من حسابك فيه. ويمكن إيقاف أي تطبيق عن أي وكيل.',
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
  'faq.os.q': { en: 'Is there a version for Mac and iPhone?', ar: 'هل توجد نسخة لـ Mac وiPhone؟' },
  'faq.os.a': {
    en: 'For Mac, yes. Labib also runs on Windows and Linux, on Android phones and, for subscribers, in a web browser. The iPhone app is in testing.',
    ar: 'نسخة Mac متاحة. ويعمل لبيب أيضا على Windows وLinux وجوالات Android، ومن المتصفح للمشتركين. تطبيق iPhone قيد التجربة.',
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
  // the title as it is seen, its second line on a colour; the whole of it is 'pricing.title'
  'pricing.from': { en: 'from {price} SAR a month', ar: 'من {price} ر.س شهريا' },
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
  'row.photos': { en: 'Making photos', ar: 'صنع الصور' },
  'row.photos.free': { en: '{free} photos, once for each account', ar: '{free} صور مرة واحدة لكل حساب' },
  'row.photos.paid': { en: 'From {min} to {max} photos every month, depending on the plan. {pack} more cost SAR {sar}', ar: 'من {min} إلى {max} صورة كل شهر، حسب الباقة. وكل {pack} صورة إضافية بسعر {sar} ر.س' },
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
  // the photos a paid plan includes each month (the server's `photosMonthly`)
  'plan.photos_zero': { en: '{count} photos a month', ar: '{count} صورة شهريا' },
  'plan.photos_one': { en: '{count} photo a month', ar: 'صورة واحدة شهريا' },
  'plan.photos_two': { en: '{count} photos a month', ar: 'صورتان شهريا' },
  'plan.photos_few': { en: '{count} photos a month', ar: '{count} صور شهريا' },
  'plan.photos_many': { en: '{count} photos a month', ar: '{count} صورة شهريا' },
  'plan.photos_other': { en: '{count} photos a month', ar: '{count} صورة شهريا' },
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
  // beside an offer that is for one month only, in place of "a month"
  'price.firstMonth': { en: 'first month', ar: 'لأول شهر' },
  'price.perYear': { en: 'a year', ar: 'سنويا' },
  'price.insteadOf': { en: 'Instead of {price} SAR paid monthly.', ar: 'بدلا من {price} ر.س إذا دفعت كل شهر.' },
  'price.renews': { en: 'Renews every month until you cancel.', ar: 'تتجدد كل شهر حتى إلغائها.' },
  // the pre-launch offer on Starter (set on the server; lib/offer.ts): the later price is always said with it
  'offer.badge': { en: 'Pre-launch offer', ar: 'عرض ما قبل الإطلاق' },
  'offer.off': { en: '{percent}% off', ar: 'خصم {percent}%' },
  'offer.first_zero': { en: '{price} SAR a month at first, then {regular} SAR a month', ar: '{price} ر.س شهريا في البداية، ثم {regular} ر.س شهريا' },
  'offer.first_one': { en: '{price} SAR for your first month, then {regular} SAR a month', ar: '{price} ر.س لأول شهر، ثم {regular} ر.س شهريا' },
  'offer.first_two': { en: '{price} SAR a month for your first {count} months, then {regular} SAR a month', ar: '{price} ر.س شهريا لأول شهرين، ثم {regular} ر.س شهريا' },
  'offer.first_few': { en: '{price} SAR a month for your first {count} months, then {regular} SAR a month', ar: '{price} ر.س شهريا لأول {count} أشهر، ثم {regular} ر.س شهريا' },
  'offer.first_many': { en: '{price} SAR a month for your first {count} months, then {regular} SAR a month', ar: '{price} ر.س شهريا لأول {count} شهرا، ثم {regular} ر.س شهريا' },
  'offer.first_other': { en: '{price} SAR a month for your first {count} months, then {regular} SAR a month', ar: '{price} ر.س شهريا لأول {count} شهر، ثم {regular} ر.س شهريا' },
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
  'download.pick': { en: 'Devices', ar: 'الأجهزة' },
  'download.sub': {
    en: 'Labib is in a trial before its launch. These links are for the latest version. To report a problem: {email}',
    ar: 'لبيب في فترة تجريبية قبل الإطلاق، والروابط هنا لأحدث نسخة. للإبلاغ عن مشكلة: {email}',
  },
  'download.file': { en: 'File', ar: 'الملف' },
  'download.size': { en: 'about {mb} MB', ar: 'نحو \u2068{mb} MB\u2069' },
  'download.needs': { en: 'Requirements', ar: 'المتطلبات' },
  'download.computers': { en: 'On your computer', ar: 'على الكمبيوتر' },
  'download.computers.line': { en: 'Labib and the agents run here. After installing, add a team and give it its first job. No account needed.', ar: 'عليه يعمل لبيب والوكلاء. بعد التثبيت أضف فريقا وأعطه أول عمل. لا يحتاج إلى حساب.' },
  'download.windows.body': { en: 'One installer. Open it and follow the steps.', ar: 'ملف تثبيت واحد. افتحه واتبع الخطوات.' },
  'download.windows.needs': { en: '64-bit Windows (x64)', ar: 'Windows بمعالج 64 بت (x64)' },
  'download.windows.how': {
    en: 'Windows may ask whether you trust the file, because it isn’t digitally signed yet. If you downloaded it from this page, choose “More info”, then “Run anyway”.',
    ar: 'قد يسألك Windows هل تثق بالملف، لأنه غير موقّع رقميا بعد. إذا نزّلته من هذه الصفحة، فاختر «مزيد من المعلومات» (More info) ثم «التشغيل على أي حال» (Run anyway).',
  },
  'download.mac.body': { en: 'One file for Macs with an Apple chip (M1 and later), and one for Macs with an Intel processor.', ar: 'ملف لأجهزة Mac بمعالج Apple (M1 وما بعده)، وملف للأجهزة بمعالج Intel.' },
  'download.mac.cta': { en: 'Download for Apple chip', ar: 'تنزيل لمعالج Apple' },
  'download.mac.other': { en: 'Download for Intel', ar: 'تنزيل لمعالج Intel' },
  'download.mac.needs': { en: 'macOS 13 or later', ar: 'نظام macOS 13 أو أحدث' },
  'download.mac.how': {
    en: 'macOS stops Labib the first time, because Apple hasn’t verified it yet. If you downloaded it from this page, try to open it once, then open System Settings, choose Privacy & Security, and press “Open Anyway”.',
    ar: 'يمنع macOS فتح لبيب في المرة الأولى، لأن Apple لم تتحقق منه بعد. إذا نزّلته من هذه الصفحة، فحاول فتحه مرة، ثم افتح «إعدادات النظام» (System Settings) واختر «الخصوصية والأمن» (Privacy & Security) ثم «فتح على أي حال» (Open Anyway).',
  },
  'download.mac.updates': { en: 'On a Mac, Labib doesn’t update itself yet. New versions are downloaded from this page.', ar: 'لا يحدّث لبيب نفسه على Mac حتى الآن. النسخ الجديدة تُنزّل من هذه الصفحة.' },
  'download.linux.body': { en: 'The deb package is for Ubuntu and Debian, and AppImage is for other distributions.', ar: 'حزمة deb لنظامي Ubuntu وDebian، وملف AppImage لبقية التوزيعات.' },
  'download.linux.cta': { en: 'Download for Ubuntu and Debian', ar: 'تنزيل لنظامي Ubuntu وDebian' },
  'download.linux.other': { en: 'AppImage', ar: 'ملف AppImage' },
  'download.linux.needs': { en: '64-bit Linux (x64) with a desktop', ar: 'Linux بمعالج 64 بت (x64) وواجهة رسومية' },
  'download.linux.how': { en: 'Before opening the AppImage, allow it to run in the file’s properties. It needs FUSE 2 on the computer.', ar: 'قبل فتح ملف AppImage، فعّل السماح بتشغيله من خصائص الملف. ويحتاج إلى وجود FUSE 2 على الكمبيوتر.' },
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
  'download.next': { en: 'First steps', ar: 'خطوات البداية' },
  'download.next.1': { en: 'Open Labib and add a ready-made team, or create an agent.', ar: 'افتح لبيب وأضف فريقا جاهزا، أو أنشئ وكيلا.' },
  'download.next.2': { en: 'Choose a free AI model, or connect your account with a provider.', ar: 'اختر نموذجا مجانيا، أو اربط حسابك لدى مزوّد ذكاء اصطناعي.' },
  'download.next.3': { en: 'Give the team a real job, such as a quotation due today.', ar: 'أعط الفريق عملا فعليا، مثل عرض سعر مطلوب اليوم.' },

  // ---------- legal ----------
  'legal.terms': { en: 'Terms of use', ar: 'شروط الاستخدام' },
  'legal.privacy': { en: 'Privacy policy', ar: 'سياسة الخصوصية' },
  'legal.refunds': { en: 'Refund policy', ar: 'سياسة الاسترجاع' },
  'legal.acceptable-use': { en: 'Acceptable use', ar: 'الاستخدام المقبول' },
  'legal.nav': { en: 'Legal pages and licences', ar: 'الصفحات القانونية والتراخيص' },
  'legal.otherLang': { en: 'Read it in Arabic', ar: 'اقرأها بالإنجليزية' },

  // ---------- licences ----------
  'licences.title': { en: 'Licences', ar: 'التراخيص' },
  'licences.sub': { en: 'Labib is built with other people’s work. Here is who made it, what Labib uses it for and its licence.', ar: 'بُني لبيب بالاستفادة من أعمال آخرين. هذه أسماء أصحابها، وفيم يستخدمها لبيب، وترخيص كل منها.' },
  'licences.notice': { en: 'The notice, in full', ar: 'نص الإشعار كاملا (بالإنجليزية)' },
  'licences.apache': { en: 'The Apache License 2.0, in full', ar: 'نص ترخيص Apache 2.0 كاملا (بالإنجليزية)' },

  // ---------- footer ----------
  'footer.label': { en: 'Site links', ar: 'روابط الموقع' },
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
