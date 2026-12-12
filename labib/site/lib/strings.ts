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
  'nav.features': { en: 'Features', ar: 'الميزات' },
  'nav.teams': { en: 'Hire a team', ar: 'وظّف فريقًا' },
  'nav.office': { en: 'Office manager', ar: 'مدير المكتب' },
  'nav.phone': { en: 'Phone', ar: 'الجوال' },
  'nav.pricing': { en: 'Pricing', ar: 'الأسعار' },
  'nav.download': { en: 'Download', ar: 'التنزيل' },
  'nav.account': { en: 'Account', ar: 'دخول المشتركين' },
  'nav.admin': { en: 'Technical Portal', ar: 'البوابة التقنية' },
  'nav.cta': { en: 'Download Labib', ar: 'نزّل لبيب' },

  'meta.home.title': { en: 'Labib · Your AI team, working in your own apps', ar: 'لبيب · فريقك الذكي الذي ينجز أعمالك في تطبيقاتك' },
  'meta.home.description': {
    en: 'Labib gives you a dedicated team of AI agents working across 1,500+ apps on your computer or in the cloud. Built for Saudi Arabia, in Arabic and English.',
    ar: 'لبيب يمنحك فريقًا متكاملًا من وكلاء الذكاء الاصطناعي يعملون في أكثر من 1,500 تطبيق على جهازك أو على كمبيوتر سحابي. صُنع للسعودية، بالعربية والإنجليزية.',
  },
  'meta.pricing.title': { en: 'Pricing · Labib', ar: 'الأسعار · لبيب' },
  'meta.pricing.description': {
    en: 'Labib is free on your computer. Launch offer: Cloud computers from 44 SAR for your first month (then 89 SAR), VAT included.',
    ar: 'لبيب مجاني على جهازك. عرض الإطلاق: كمبيوتر سحابي بـ 44 ر.س للشهر الأول (ثم 89 ر.س) شاملة الضريبة.',
  },
  'meta.download.title': { en: 'Download · Labib', ar: 'التنزيل · لبيب' },
  'meta.download.description': {
    en: 'Download Labib for Linux and the Labib phone app for Android. Windows and Mac are coming soon.',
    ar: 'نزّل لبيب لنظام Linux، وتطبيق لبيب للجوال على Android. نسختا Windows وMac قريبًا.',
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

  // ---------- home: hero ----------
  'hero.kicker': { en: 'Built for Saudi Arabia', ar: 'صُنع في السعودية، لأعمال السعودية' },
  'hero.trial': { en: 'Launch offer · 44 SAR first month', ar: 'عرض الإطلاق · 44 ر.س للشهر الأول' },
  'hero.title1': { en: 'Your smart AI team,', ar: 'فريقك الذكي المتكامل،' },
  'hero.title2': { en: 'getting real work done in your apps.', ar: 'ينجز أعمالك الحقيقية وأنت مطمئن.' },
  'hero.sub': {
    en: 'Hire specialized Arabic & English AI agents that work across 1,500+ apps on your own machine—or on a private Saudi cloud computer that never sleeps. Direct them from desktop, mobile, or Telegram.',
    ar: 'وظّف فريقًا من وكلاء الذكاء الاصطناعي يعملون مباشرة داخل تطبيقاتك (أكثر من 1,500 تطبيق جاهز) على جهازك مجانًا، أو على كمبيوتر سحابي خاص بك يعمل 24/7. أدرهم من التطبيق أو الجوال أو Telegram.',
  },
  'hero.ctaPricing': { en: 'Explore plans', ar: 'شاهد الباقات' },
  'hero.ctaPortal': { en: 'Subscriber login', ar: 'دخول المشتركين' },
  'hero.note': { en: 'Free on your computer · 15 free voice minutes · Arabic & English.', ar: 'مجاني على جهازك · 15 دقيقة محادثة صوتية مجانية · عربي وإنجليزي من اللحظة الأولى.' },
  'hero.room': { en: 'Room', ar: 'غرفة' },
  'hero.state.working': { en: 'Working', ar: 'يعمل' },
  'hero.state.waiting': { en: 'Waiting for you', ar: 'ينتظرك' },
  'hero.state.ready': { en: 'Ready', ar: 'جاهز' },
  'hero.ask': { en: '{name} wants to send 3 meeting invites', ar: '{name} يريد إرسال 3 دعوات اجتماع' },
  'hero.allow': { en: 'Allow', ar: 'اسمح' },
  'hero.notNow': { en: 'Not now', ar: 'ليس الآن' },
  'hero.mockLabel': { en: 'An example of a room in Labib', ar: 'مثال على غرفة في لبيب' },

  // ---------- home: what Labib is ----------
  'features.kicker': { en: 'What Labib is', ar: 'ما هو لبيب' },
  'features.title': { en: 'One app, a whole team.', ar: 'تطبيق واحد، وفريق كامل.' },
  'features.sub': {
    en: 'Each agent has a name, a face and a job. They work together in a room with a lead, and every important step waits for your OK.',
    ar: 'لكل وكيل اسمه ووجهه ووظيفته. يعملون معًا في غرفة يقودها أحدهم، وكل خطوة مهمة تنتظر موافقتك.',
  },
  'features.team.title': { en: 'A whole team of agents', ar: 'فريق كامل من الوكلاء' },
  'features.team.body': {
    en: 'Each agent has its own name, face, job and skills. They share a room, and its lead hands out the work.',
    ar: 'لكل وكيل اسمه ووجهه ووظيفته ومهاراته. يجتمعون في غرفة واحدة، وقائدها يوزّع العمل.',
  },
  'features.ai.title': { en: 'The AI you already have', ar: 'بالذكاء الاصطناعي الذي تملكه' },
  'features.ai.body': {
    en: 'Agents run on your own account with an AI provider, such as Claude Code or Codex. The provider bills you directly.',
    ar: 'يعمل الوكلاء بحسابك أنت لدى مزوّد الذكاء الاصطناعي، مثل Claude Code أو Codex، والمزوّد يحاسبك مباشرة.',
  },
  'features.apps.title': { en: '1,500+ apps ready instantly', ar: 'أكثر من 1,500 تطبيق جاهز للربط الفوري' },
  'features.apps.body': {
    en: 'Excel, browser, local files, Gmail, Slack, WhatsApp, Teams and 1,500+ ready integrations—scoped strictly to the agents you pick.',
    ar: 'Excel، والمتصفح، وملفاتك، وGmail، وSlack، وWhatsApp، وTeams، وأكثر من 1,500 تطبيق جاهز للربط الفوري، وبصلاحيات محددة لكل وكيل.',
  },
  'features.computer.title': { en: 'The agents’ own computer', ar: 'كمبيوتر خاص بالوكلاء' },
  'features.computer.body': {
    en: 'An isolated virtual computer on your machine or in the cloud, so agents touch your files only when you allow it.',
    ar: 'جهاز افتراضي معزول على جهازك أو في السحابة، فلا يلمس الوكلاء ملفاتك إلا بإذنك.',
  },
  'features.approvals.title': { en: 'Nothing important without you', ar: 'لا شيء مهم من دونك' },
  'features.approvals.body': {
    en: 'Sending, paying, deleting and risky commands wait for your approval, on the computer or on your phone.',
    ar: 'الإرسال والدفع والحذف والأوامر الخطرة تنتظر موافقتك، على الكمبيوتر أو من جوالك.',
  },
  'features.data.title': { en: 'Your data stays yours', ar: 'بياناتك تبقى لك' },
  'features.data.body': {
    en: 'Chats, memory and files stay on the computer your agents run on. Our servers don’t store them, and the line to your phone is end-to-end encrypted.',
    ar: 'المحادثات والذاكرة والملفات تبقى على الكمبيوتر الذي يعمل عليه وكلاؤك. خوادمنا لا تخزنها، والاتصال بجوالك مشفّر من طرف إلى طرف.',
  },
  'saudi.arabic': { en: 'Natural Saudi Arabic & English from screen one', ar: 'عربية طبيعية واضحة وإنجليزية من أول شاشة' },
  'saudi.riyals': { en: 'Transparent SAR pricing, 15% VAT included', ar: 'أسعار واضحة بالريال السعودي شاملة الضريبة 15%' },
  'saudi.support': { en: '15 free voice minutes on every account', ar: '15 دقيقة محادثة صوتية مجانية لكل حساب' },
  'saudi.agentsBadge': { en: 'Saudi Business Agents', ar: 'وكلاء الأعمال السعوديون' },
  'saudi.agentsTitle': { en: 'Built specifically for the Saudi market.', ar: 'وكلاء جاهزون صُمّموا خصيصًا للسوق السعودي.' },
  'saudi.agentsSub': {
    en: 'From NDMO/NDI data governance teams to Saudi market research, compliance, tenders, and executive operations—ready to deploy in one click.',
    ar: 'من فرق حوكمة البيانات ومكتب البيانات الوطنية (NDI/NDMO)، إلى أبحاث السوق والمنافسات الحكومية والتشغيل التنفيذي — جاهزون للعمل بضغطة زر.',
  },

  // ---------- home: hire a team ----------
  'teams.kicker': { en: 'Hire a team', ar: 'وظّف فريقًا' },
  'teams.title': { en: 'Hire a whole team in one click.', ar: 'وظّف فريقًا كاملًا بضغطة واحدة.' },
  'teams.sub': {
    en: '14 ready teams in Arabic and English. Hiring one creates its agents, with their names, faces and skills, and a room with a lead, all at once.',
    ar: '14 فريقًا جاهزًا بالعربية والإنجليزية. توظيف فريق ينشئ وكلاءه بأسمائهم ووجوههم ومهاراتهم، وغرفة يقودها أحدهم، دفعة واحدة.',
  },
  'teams.example': {
    en: 'Hire the {team} and you get its agents and their room. Your first message goes to {lead}, {role}, who hands out the work.',
    ar: 'وظّف «{team}» فتحصل على وكلائه وغرفتهم. أول رسالة منك تصل إلى {lead}، {role}، لتوزيع المهام.',
  },
  'teams.agents_zero': { en: 'No agents', ar: 'لا وكلاء' },
  'teams.agents_one': { en: '{count} agent', ar: 'وكيل واحد' },
  'teams.agents_two': { en: '{count} agents', ar: 'وكيلان' },
  'teams.agents_few': { en: '{count} agents', ar: '{count} وكلاء' },
  'teams.agents_many': { en: '{count} agents', ar: '{count} وكيلًا' },
  'teams.agents_other': { en: '{count} agents', ar: '{count} وكيل' },
  'teams.starters': {
    en: 'Or hire one of 23 ready agents made for Saudi Arabia, each with its skills, knowledge, routines and apps, or make your own: tell the agent builder what you need, or fill in the job, who they are and how they work yourself. 50 skills are ready to add.',
    ar: 'أو وظّف واحدًا من 23 وكيلًا جاهزًا صُنعوا للسعودية، لكل منهم مهاراته ومعرفته وروتيناته وتطبيقاته، أو اصنع وكيلك: أخبر باني الوكلاء بما تحتاج، أو املأ الوظيفة ومن هو وطريقة عمله بنفسك. و50 مهارة جاهزة للإضافة.',
  },

  // ---------- home: the Office manager ----------
  'office.kicker': { en: 'The Office manager', ar: 'مدير المكتب' },
  'office.title': { en: 'An Office manager who sees the whole office.', ar: 'مدير مكتب يرى المكتب كله.' },
  'office.sub': {
    en: 'Built in and always there. Ask “what’s going on?” and it shows you every agent and what waits for you. Ask for something to get done and it asks the right agent, waits for the answer and shows it to you.',
    ar: 'مدمج في لبيب وموجود دائمًا. اسأله «إيش اللي صاير؟» فيعرض لك كل وكيل وما ينتظر قرارك. واطلب منه أي مهمة فيكلّم الوكيل المناسب، وينتظر رده، ويعرضه عليك.',
  },
  'office.sees': { en: 'Sees every chat and talks to any agent', ar: 'يرى كل المحادثات، ويكلّم أي وكيل' },
  'office.acts': {
    en: 'Changes Labib’s settings, hires teams and makes routines, each behind an approval card',
    ar: 'يضبط إعدادات لبيب، ويوظّف الفرق، وينشئ الروتينات، وكل ذلك ببطاقة موافقة',
  },
  'office.never': {
    en: 'Can never approve a request, accept a card or see a key or password',
    ar: 'لا يستطيع أبدًا الموافقة على طلب، ولا قبول بطاقة، ولا رؤية مفتاح أو كلمة مرور',
  },
  'office.voice': { en: 'Talk to it in a voice call', ar: 'تحدّث معه في مكالمة صوتية' },
  'office.mockLabel': { en: 'An example of a talk with the Office manager', ar: 'مثال على حديث مع مدير المكتب' },
  'office.q': { en: 'What’s going on?', ar: 'إيش اللي صاير؟' },
  'office.a': { en: 'Here is the office right now:', ar: 'هذا وضع المكتب الآن:' },
  'office.col.agent': { en: 'Agent', ar: 'الوكيل' },
  'office.col.status': { en: 'Status', ar: 'الحالة' },
  'office.status.working': { en: 'Working', ar: 'يعمل' },
  'office.status.waiting': { en: 'Waiting for your OK', ar: 'ينتظر موافقتك' },
  'office.status.free': { en: 'Free', ar: 'متفرّغ' },
  'office.card.label': { en: 'Needs your OK', ar: 'يحتاج موافقتك' },
  'office.card.text': { en: 'Change the default AI to Codex?', ar: 'تغيير المزوّد الافتراضي إلى Codex؟' },
  'office.card.reject': { en: 'Reject', ar: 'ارفض' },

  // ---------- home: the phone ----------
  'phone.kicker': { en: 'The phone', ar: 'الجوال' },
  'phone.title': { en: 'Your team in your pocket.', ar: 'فريقك في جيبك.' },
  'phone.sub': {
    en: 'The phone app is a screen for your computer. Pair it once with a QR code, then chat with your agents, answer their approvals and hire new ones from anywhere. Your chats stay on the computer.',
    ar: 'تطبيق الجوال شاشة لكمبيوترك. اربطه مرة واحدة برمز QR، ثم حادث وكلاءك، ورُدّ على طلبات الموافقة، ووظّف وكلاء جددًا من أي مكان. محادثاتك تبقى على الكمبيوتر.',
  },
  'phone.pair': { en: 'Pair with a QR code', ar: 'اربطه برمز QR' },
  'phone.chats': { en: 'Chats, approvals and rooms', ar: 'المحادثات والموافقات والغرف' },
  'phone.voice': { en: 'Voice calls with your agents on Android', ar: 'مكالمات صوتية مع وكلائك على Android' },
  'phone.e2e': { en: 'End-to-end encrypted, near or far', ar: 'مشفّر من طرف إلى طرف، قريبًا كنت أو بعيدًا' },
  'phone.cta': { en: 'Download for Android', ar: 'نزّل لـ Android' },
  'phone.ios': { en: 'iPhone: coming soon', ar: 'iPhone: قريبًا' },
  'phone.mockLabel': { en: 'An example of the phone app', ar: 'مثال على تطبيق الجوال' },
  'phone.mock.title': { en: 'Chats', ar: 'المحادثات' },
  'phone.mock.line1': { en: 'Tomorrow’s meetings are set.', ar: 'اجتماعات الغد جاهزة.' },
  'phone.mock.line2': { en: 'The minutes are ready for you.', ar: 'المحضر جاهز لمراجعتك.' },
  'phone.mock.line3': { en: 'This month’s budget is in the sheet.', ar: 'ميزانية الشهر في الجدول.' },
  'phone.mock.needs': { en: 'Needs you', ar: 'يحتاجك' },

  // ---------- home: where it runs ----------
  'where.kicker': { en: 'Where it runs', ar: 'أين يعمل' },
  'where.title': { en: 'On your computer, or in the cloud.', ar: 'على جهازك، أو في السحابة.' },
  'where.free.title': { en: 'On your computer: free', ar: 'على جهازك: مجانًا' },
  'where.free.body': {
    en: 'As many agents as you like on your own computer, with your own AI account, Telegram and routines.',
    ar: 'وكلاء بلا حد على جهازك، بحساب الذكاء الاصطناعي الذي تملكه، مع Telegram والروتينات.',
  },
  'where.cloud.title': { en: 'On a cloud computer: from {price} SAR a month', ar: 'على كمبيوتر سحابي: من {price} ر.س شهريًا' },
  'where.cloud.body': {
    en: 'A computer of your own in the cloud keeps your agents working while yours is off, and your phone reaches it from anywhere.',
    ar: 'كمبيوتر خاص بك في السحابة يُبقي وكلاءك يعملون وجهازك مغلق، ويصل إليه جوالك من أي مكان.',
  },
  'where.compare': { en: 'Compare plans', ar: 'قارن الباقات' },

  // ---------- home: questions ----------
  'faq.title': { en: 'Questions before you start.', ar: 'أسئلة قبل أن تبدأ.' },
  'faq.sub': { en: 'Anything else? Write to us at {email}.', ar: 'عندك سؤال آخر؟ راسلنا على {email}.' },
  'faq.free.q': { en: 'Is Labib free?', ar: 'هل لبيب مجاني؟' },
  'faq.free.a': {
    en: 'Yes. The app is free and runs on your computer with your own AI account. You pay only for a cloud computer that keeps working while yours is off.',
    ar: 'نعم. التطبيق مجاني ويعمل على جهازك بحساب الذكاء الاصطناعي الذي تملكه. تدفع فقط إذا أردت كمبيوترًا سحابيًا يواصل العمل وجهازك مغلق.',
  },
  'faq.ai.q': { en: 'Which AI does Labib use?', ar: 'أي ذكاء اصطناعي يستخدم لبيب؟' },
  'faq.ai.a': {
    en: 'Yours: your own account with an AI provider, such as Claude Code or Codex. Labib does not sell the AI itself; the provider bills you directly.',
    ar: 'حسابك أنت لدى مزوّد الذكاء الاصطناعي، مثل Claude Code أو Codex. لبيب لا يبيع الذكاء الاصطناعي نفسه، والمزوّد يحاسبك مباشرة.',
  },
  'faq.data.q': { en: 'Where are my chats and files?', ar: 'أين تُحفظ محادثاتي وملفاتي؟' },
  'faq.data.a': {
    en: 'On the computer your agents run on: yours, or your own cloud computer. Our servers do not store your chats, your agents’ memory or your files.',
    ar: 'على الكمبيوتر الذي يعمل عليه وكلاؤك: جهازك، أو كمبيوترك السحابي الخاص. خوادمنا لا تخزن محادثاتك ولا ذاكرة وكلائك ولا ملفاتك.',
  },
  'faq.os.q': { en: 'Does it run on Windows or Mac?', ar: 'هل يعمل على Windows أو Mac؟' },
  'faq.os.a': {
    en: 'Labib runs on Linux today. The Windows and Mac versions come once they are signed and tested.',
    ar: 'لبيب يعمل اليوم على Linux. ونسختا Windows وMac تأتيان بعد توقيعهما واختبارهما.',
  },
  'faq.phone.q': { en: 'Is there a phone app?', ar: 'هل يوجد تطبيق للجوال؟' },
  'faq.phone.a': {
    en: 'Yes, for Android: download it from this site and pair it with your computer. The iPhone app is coming.',
    ar: 'نعم، على Android: نزّله من هذا الموقع واربطه بكمبيوترك. وتطبيق iPhone قادم.',
  },
  'faq.arabic.q': { en: 'Does Labib speak Arabic?', ar: 'هل يدعم لبيب العربية؟' },
  'faq.arabic.a': {
    en: 'Yes. Labib comes in Arabic and English, and so do its ready-made teams, agents and skills.',
    ar: 'نعم. لبيب بالعربية والإنجليزية، وكذلك فرقه ووكلاؤه ومهاراته الجاهزة.',
  },
  'faq.cancel.q': { en: 'Can I cancel?', ar: 'هل أستطيع الإلغاء؟' },
  'faq.cancel.a': {
    en: 'Any time, from inside the app. Your first payment is fully refunded if you ask within 14 days.',
    ar: 'في أي وقت، من داخل التطبيق. ونسترجع لك أول دفعة كاملة إذا طلبت خلال 14 يومًا.',
  },

  // ---------- home: closing ----------
  'closing.title': { en: 'Your team is ready.', ar: 'فريقك جاهز.' },
  'closing.title2': { en: 'The say stays yours.', ar: 'والقرار يبقى لك.' },

  // ---------- pricing ----------
  'pricing.kicker': { en: 'Pricing', ar: 'الأسعار' },
  'pricing.title': { en: 'Prices in riyals, VAT included.', ar: 'الأسعار بالريال، شاملة الضريبة.' },
  'pricing.sub': {
    en: 'Labib is free on your computer. A cloud computer keeps your agents working around the clock, even while yours is off.',
    ar: 'لبيب مجاني على جهازك. والكمبيوتر السحابي يُبقي وكلاءك يعملون على مدار الساعة، حتى وجهازك مغلق.',
  },
  'pricing.personal': { en: 'Just you', ar: 'لك وحدك' },
  'pricing.work': { en: 'For teams', ar: 'للفرق' },
  'pricing.work.sub': {
    en: 'Everyone on the team shares the agents, routines and apps on one cloud computer.',
    ar: 'أعضاء الفريق يتشاركون الوكلاء والروتينات والتطبيقات على كمبيوتر سحابي واحد.',
  },
  'plan.free': { en: 'Free', ar: 'مجاني' },
  'plan.starter': { en: 'Starter', ar: 'أساسي' },
  'plan.pro': { en: 'Pro', ar: 'احترافي' },
  'plan.max': { en: 'Max', ar: 'متقدم' },
  'plan.ultra': { en: 'Ultra', ar: 'قصوى' },
  'plan.team': { en: 'Team', ar: 'فريق' },
  'plan.business': { en: 'Business', ar: 'مؤسسة' },
  'plan.scale': { en: 'Scale', ar: 'شركة' },
  'plan.free.where': { en: 'Your own computer', ar: 'جهازك أنت' },
  'plan.free.agents': { en: 'As many agents as you like', ar: 'أنشئ من الوكلاء ما تشاء' },
  'plan.free.channels': { en: 'Routines, Telegram, Slack and Discord', ar: 'الروتينات، وTelegram وSlack وDiscord' },
  'plan.free.ai': { en: 'AI models included, or use your own account', ar: 'نماذج ذكاء اصطناعي جاهزة، أو استخدم حسابك' },
  'plan.free.voice': { en: '15 minutes of voice', ar: '15 دقيقة من المحادثة الصوتية' },
  // each paid card opens its list with the plan it builds on
  'plan.everything': { en: 'Everything in {plan}, plus', ar: 'كل ما في «{plan}»، ومعه' },
  'plan.agents_zero': { en: 'Up to {count} agents at the same time', ar: 'حتى {count} وكيل في الوقت نفسه' },
  'plan.agents_one': { en: 'One agent at a time', ar: 'وكيل واحد في كل مرة' },
  'plan.agents_two': { en: 'Up to {count} agents at the same time', ar: 'حتى وكيلين في الوقت نفسه' },
  'plan.agents_few': { en: 'Up to {count} agents at the same time', ar: 'حتى {count} وكلاء في الوقت نفسه' },
  'plan.agents_many': { en: 'Up to {count} agents at the same time', ar: 'حتى {count} وكيلًا في الوقت نفسه' },
  'plan.agents_other': { en: 'Up to {count} agents at the same time', ar: 'حتى {count} وكيل في الوقت نفسه' },
  // the hours of spoken replies a paid plan includes each month (the server's `voiceHoursMonthly`)
  'plan.voice_zero': { en: '{count} hours of voice a month', ar: '{count} ساعة من المحادثة الصوتية شهريًا' },
  'plan.voice_one': { en: '{count} hour of voice a month', ar: 'ساعة واحدة من المحادثة الصوتية شهريًا' },
  'plan.voice_two': { en: '{count} hours of voice a month', ar: 'ساعتان من المحادثة الصوتية شهريًا' },
  'plan.voice_few': { en: '{count} hours of voice a month', ar: '{count} ساعات من المحادثة الصوتية شهريًا' },
  'plan.voice_many': { en: '{count} hours of voice a month', ar: '{count} ساعة من المحادثة الصوتية شهريًا' },
  'plan.voice_other': { en: '{count} hours of voice a month', ar: '{count} ساعة من المحادثة الصوتية شهريًا' },
  // the number and its unit are set apart (FSI … PDI) so the Arabic line shows "20 GB", not "GB 20"
  'plan.storage': { en: '{disk} GB of storage', ar: 'مساحة تخزين \u2068{disk} GB\u2069' },
  // the card's own line over the list already says whose computer it is
  'plan.starter.cloud': { en: 'Works around the clock', ar: 'يعمل على مدار الساعة' },
  'plan.starter.channels': { en: 'WhatsApp and Microsoft Teams', ar: 'WhatsApp وMicrosoft Teams' },
  'plan.starter.phone': { en: 'Your agents on your phone, even with your computer off', ar: 'وكلاؤك على جوالك، حتى وجهازك مغلق' },
  'plan.starter.share': { en: 'Share an agent with a link', ar: 'شارك وكيلك برابط' },
  'plan.pro.work': { en: 'Room for busy websites all day', ar: 'يتّسع للعمل في المواقع المزدحمة طوال اليوم' },
  'plan.max.work': { en: 'Room for heavy websites and long jobs', ar: 'يتّسع للمواقع الثقيلة والمهام الطويلة' },
  'plan.team.roles': { en: 'Admin and member roles', ar: 'صلاحيات للمشرف وللعضو' },
  'plan.team.signIn': { en: 'Each member signs in with their own account', ar: 'كل عضو يدخل بحسابه الخاص' },
  'plan.starter.blurb': { en: 'Your agents keep working in the cloud while your computer is off.', ar: 'وكلاؤك يواصلون عملهم في السحابة وجهازك مغلق.' },
  'plan.pro.blurb': { en: 'For agents that spend the day in a browser and your apps.', ar: 'لوكلاء يقضون يومهم في المتصفح وتطبيقاتك.' },
  'plan.max.blurb': { en: 'For many agents at once, heavy websites and long jobs.', ar: 'لوكلاء كثيرين يعملون معًا، ولمواقع ثقيلة ومهام طويلة.' },
  'plan.ultra.blurb': { en: 'Our largest plan, for a whole team of agents at work.', ar: 'أكبر باقاتنا، لفريق كامل من الوكلاء يعمل معًا.' },
  'plan.team.blurb': { en: 'A small team sharing agents, routines and apps.', ar: 'فريق صغير يتشارك الوكلاء والروتينات والتطبيقات.' },
  'plan.business.blurb': { en: 'A growing team whose agents are busy all day.', ar: 'فريق ينمو، ووكلاؤه مشغولون طوال اليوم.' },
  'plan.scale.blurb': { en: 'Our largest team plan, for a company with many agents at work.', ar: 'أكبر باقات الفرق، لشركة يعمل فيها وكلاء كثيرون.' },
  'plan.cloud': { en: 'A cloud computer of your own', ar: 'كمبيوتر سحابي خاص بك' },
  'plan.recommended': { en: 'Recommended', ar: 'نوصي بها' },
  'price.currency': { en: 'SAR', ar: 'ر.س' },
  'price.perMonth': { en: 'a month', ar: 'شهريًا' },
  'price.yearly': { en: 'or {price} SAR a year', ar: 'أو {price} ر.س سنويًا' },
  // the pre-launch offer on Starter (set on the server; lib/offer.ts): the later price is always said with it
  'offer.badge': { en: 'Pre-launch offer', ar: 'عرض ما قبل الإطلاق' },
  'offer.off': { en: '{percent}% off', ar: 'خصم {percent}%' },
  'offer.first_zero': { en: '{price} SAR a month at first, then {regular} SAR', ar: '{price} ر.س شهريًا في البداية، ثم {regular} ر.س' },
  'offer.first_one': { en: '{price} SAR a month for your first month, then {regular} SAR', ar: '{price} ر.س شهريًا لأول شهر، ثم {regular} ر.س' },
  'offer.first_two': { en: '{price} SAR a month for your first {count} months, then {regular} SAR', ar: '{price} ر.س شهريًا لأول شهرين، ثم {regular} ر.س' },
  'offer.first_few': { en: '{price} SAR a month for your first {count} months, then {regular} SAR', ar: '{price} ر.س شهريًا لأول {count} أشهر، ثم {regular} ر.س' },
  'offer.first_many': { en: '{price} SAR a month for your first {count} months, then {regular} SAR', ar: '{price} ر.س شهريًا لأول {count} شهرًا، ثم {regular} ر.س' },
  'offer.first_other': { en: '{price} SAR a month for your first {count} months, then {regular} SAR', ar: '{price} ر.س شهريًا لأول {count} شهر، ثم {regular} ر.س' },
  'offer.kept': { en: '{price} SAR a month for as long as you stay on this plan, in place of {regular} SAR', ar: '{price} ر.س شهريًا بدل {regular} ر.س ما دمت على هذه الباقة' },
  'offer.until': { en: 'Offer ends {date}', ar: 'ينتهي العرض في {date}' },
  'price.firstMember': { en: 'a month, the first member included', ar: 'شهريًا، شاملة العضو الأول' },
  'price.member': { en: '+ {price} SAR a month for each extra member', ar: '+ {price} ر.س شهريًا لكل عضو إضافي' },
  'price.upTo_zero': { en: 'Up to {count} members', ar: 'حتى {count} عضو' },
  'price.upTo_one': { en: 'Up to {count} member', ar: 'حتى عضو واحد' },
  'price.upTo_two': { en: 'Up to {count} members', ar: 'حتى عضوين' },
  'price.upTo_few': { en: 'Up to {count} members', ar: 'حتى {count} أعضاء' },
  'price.upTo_many': { en: 'Up to {count} members', ar: 'حتى {count} عضوًا' },
  'price.upTo_other': { en: 'Up to {count} members', ar: 'حتى {count} عضو' },
  'price.example': {
    en: 'For example, a team of {people} on {plan}: {base} + {extra} × {member} = {total} SAR a month.',
    ar: 'مثال: فريق من {people} أشخاص على باقة «{plan}»: {base} + {extra} × {member} = {total} ر.س شهريًا.',
  },
  'price.bigger': { en: 'More than {count} members? Contact us at {email}.', ar: 'أكثر من {count} عضوًا؟ تواصل معنا على {email}.' },
  'pricing.note.vat': { en: 'All prices are in Saudi riyals and include 15% VAT.', ar: 'كل الأسعار بالريال السعودي وتشمل ضريبة القيمة المضافة 15%.' },
  'pricing.note.yearly': { en: 'Paying yearly costs 10 months: two months free.', ar: 'الاشتراك السنوي بسعر 10 أشهر: شهران مجانًا.' },
  'pricing.note.refund': { en: 'Cancel any time. Full refund within 14 days of your first payment.', ar: 'ألغِ في أي وقت. واسترجاع كامل خلال 14 يومًا من أول دفعة.' },
  'pricing.note.refundLink': { en: 'Refund policy', ar: 'سياسة الاسترجاع' },
  'pricing.note.pay': { en: 'You subscribe from inside the Labib app; payments go through EdfaPay.', ar: 'تشترك من داخل تطبيق لبيب، والدفع عبر EdfaPay.' },
  'pricing.cta': { en: 'Download Labib to start', ar: 'نزّل لبيب لتبدأ' },

  // ---------- download ----------
  'download.kicker': { en: 'Download', ar: 'التنزيل' },
  'download.title': { en: 'Download Labib.', ar: 'نزّل لبيب.' },
  'download.sub': {
    en: 'Free, and always the latest version. This is a pre-launch trial: tell us what you find at {email}.',
    ar: 'مجاني، ودائمًا أحدث إصدار. هذه نسخة تجريبية قبل الإطلاق، فأخبرنا بما تجده على {email}.',
  },
  'download.computer': { en: 'For your computer', ar: 'لجهازك' },
  'download.phone': { en: 'For your phone', ar: 'لجوالك' },
  'download.linux.what': { en: 'AppImage for 64-bit PCs (x86_64)', ar: 'ملف AppImage لأجهزة 64 بت (x86_64)' },
  'download.linux.cta': { en: 'Download for Linux', ar: 'نزّل لـ Linux' },
  'download.linux.how': { en: 'Make it runnable, then open it:', ar: 'اجعله قابلًا للتشغيل، ثم افتحه:' },
  'download.android.what': { en: 'APK for recent phones (arm64)', ar: 'ملف APK للجوالات الحديثة (arm64)' },
  'download.android.cta': { en: 'Download for Android', ar: 'نزّل لـ Android' },
  'download.android.how': {
    en: 'Open the file on your phone and allow installing it when Android asks. Then scan the pairing code that Labib shows on your computer.',
    ar: 'افتح الملف في جوالك واسمح بتثبيته عندما يسألك Android، ثم امسح رمز الربط الذي يعرضه لبيب على جهازك.',
  },
  'download.soon': { en: 'Coming soon', ar: 'قريبًا' },
  'download.soon.body': { en: 'We’ll offer it once it is signed and tested.', ar: 'نوفّره بعد توقيعه واختباره.' },
  'download.ios.body': { en: 'The iPhone app is on its way.', ar: 'تطبيق iPhone في الطريق.' },
  'download.next': { en: 'What’s next', ar: 'ماذا بعد؟' },
  'download.next.body': {
    en: 'Open Labib, hire a team or make your first agent, and connect the AI account you already have.',
    ar: 'افتح لبيب، ووظّف فريقًا أو اصنع أول وكيل، واربط حساب الذكاء الاصطناعي الذي تملكه.',
  },

  // ---------- legal ----------
  'legal.terms': { en: 'Terms of use', ar: 'شروط الاستخدام' },
  'legal.privacy': { en: 'Privacy policy', ar: 'سياسة الخصوصية' },
  'legal.refunds': { en: 'Refund policy', ar: 'سياسة الاسترجاع' },
  'legal.acceptable-use': { en: 'Acceptable use', ar: 'الاستخدام المقبول' },
  'legal.nav': { en: 'Legal pages', ar: 'الصفحات القانونية' },
  'legal.otherLang': { en: 'Read it in Arabic', ar: 'اقرأها بالإنجليزية' },

  // ---------- footer ----------
  'footer.tagline': {
    en: 'A team of AI agents in your own apps, built for Saudi Arabia.',
    ar: 'فريق من الوكلاء الأذكياء في تطبيقاتك، صُنع للسعودية.',
  },
  'footer.product': { en: 'Labib', ar: 'لبيب' },
  'footer.get': { en: 'Get Labib', ar: 'احصل على لبيب' },
  'footer.portals': { en: 'Portals', ar: 'البوابات' },
  'footer.legal': { en: 'Legal', ar: 'القانونية' },
  'footer.support': { en: 'Support', ar: 'الدعم' },
  'footer.supportBody': { en: 'Write to us in Arabic or English.', ar: 'راسلنا بالعربية أو الإنجليزية.' },
  'footer.attribution': {
    en: 'Labib is based on AppuBot (Apache-2.0); it is not made or endorsed by AppuBot’s maker.',
    ar: 'لبيب مبني على AppuBot (رخصة Apache 2.0)، وليس من صنع صانعه ولا يمثله.',
  },
  'footer.font': { en: 'Set in Thmanyah & IBM Plex Sans Arabic.', ar: 'الخطوط: عائلة ثمانية وIBM Plex Sans Arabic.' },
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
