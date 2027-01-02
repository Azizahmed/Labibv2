import type { ReleaseNotes } from './whatsNew';

/**
 * What's new, newest first: shown once after an update (the desktop's sidebar card, then the dialog) and listed in
 * Settings › About's What's new part. LABIB: one entry for every day Labib was worked on (wave 5 #10), from the day it
 * began, each said as what a person can now see or do, in English and Arabic (`ar`), under that day's first release
 * (year.MMDD.1, as labib/scripts/build-appimage.sh stamps it: an installed version shows the newest notes at or below
 * it, so a day's later builds show them too; a second release the same day with news of its own has its own entry). Days of internal work only (checks, tests, restructuring) have no entry.
 * Plain words for people: no internal names, hosts or ids. The first feature is the one the card shows.
 */
export const RELEASES: readonly ReleaseNotes[] = [
  {
    version: '2027.102.2',
    features: [
      {
        id: 'plans-for-you-or-your-company',
        title: 'Plans for you, or for your company',
        description: 'Choose Individuals or Businesses, and the page shows only the plans for that choice. To start a team, write the company’s name, choose how many people you are, then invite them by email.',
        ar: { title: 'باقات للأفراد وباقات للأعمال', description: 'اختر أفراد أو أعمال، فتظهر لك باقات اختيارك وحدها. ولإنشاء فريق، اكتب اسم الشركة وحدد عدد الأشخاص، ثم ادعهم بالبريد.' },
      },
      {
        id: 'start-from-your-phone',
        title: 'Start with Labib from your phone',
        description: 'Sign in, choose a plan and open your cloud computer in the Android app, without a computer. Companies can invite their people from it too.',
        ar: { title: 'ابدأ مع لبيب من جوالك', description: 'سجّل الدخول واختر باقتك وافتح كمبيوترك السحابي من تطبيق Android، من دون كمبيوتر. ويمكن للشركات دعوة موظفيها منه أيضا.' },
      },
      {
        id: 'the-face-shows-the-work',
        title: 'The agent’s face shows what it is doing',
        description: 'It thinks, works, writes and waits for you, in place of a count of seconds.',
        ar: { title: 'وجه الوكيل يبين ما يعمله', description: 'يتحرك وجهه وهو يفكر ويعمل ويكتب وينتظر ردك، بدلا من عداد الثواني.' },
      },
    ],
  },
  {
    version: '2027.102.1',
    features: [
      {
        id: 'answers-as-written',
        title: 'Watch the answer as it is written',
        description: 'The reply appears word by word, with one plain line that says what the agent is doing now. A clear request starts straight away, and the agent marks anything it guessed.',
        ar: { title: 'تابع الرد وهو يكتب', description: 'يظهر الرد كلمة بكلمة، ومعه سطر واحد يوضح ما يعمل عليه الوكيل الآن. والطلب الواضح يبدأ فورا، ويبين لك الوكيل ما خمنه.' },
      },
      {
        id: 'agents-know-tasks',
        title: 'Ask any agent what you have today',
        description: 'Your agents read My tasks, so they can tell you what is due, what is late and what to start with.',
        ar: { title: 'اسأل أي وكيل عما لديك اليوم', description: 'صار وكلاؤك يقرؤون «مهامي»، فيخبرونك بما حان موعده وما تأخر وما تبدأ به.' },
      },
      {
        id: 'business-documents',
        title: 'Word files ready to send',
        description: 'Quotations, letters and reports come with a clean business layout, in Arabic or English. Pages your agents make now open in the browser version too.',
        ar: { title: 'ملفات Word جاهزة للإرسال', description: 'عروض الأسعار والخطابات والتقارير تأتيك بتنسيق مرتب يناسب الأعمال، بالعربية أو الإنجليزية. والصفحات التي يصنعها وكلاؤك تفتح في نسخة المتصفح أيضا.' },
      },
      {
        id: 'simpler-settings',
        title: 'Shorter settings, and a search that finds files',
        description: 'Settings are in four short groups, with the rest under Advanced. Search also finds your files by name.',
        ar: { title: 'إعدادات أقصر وبحث يجد ملفاتك', description: 'الإعدادات في أربع مجموعات قصيرة، والباقي تحت «متقدم». والبحث يجد ملفاتك بأسمائها أيضا.' },
      },
    ],
  },
  {
    version: '2027.101.1',
    features: [
      {
        id: 'agents-use-your-computer',
        title: 'Your agents can use the apps on your computer',
        description: 'Turn it on in Settings › Computer use. An agent asks you first in each chat, and a Stop button stays on your screen while it works. Agents no longer use apps on the cloud computer.',
        ar: { title: 'وكلاؤك يستخدمون تطبيقات كمبيوترك', description: 'فعّل الخيار من الإعدادات › استخدام الكمبيوتر. يستأذنك الوكيل أولا في كل محادثة، ويبقى زر الإيقاف على شاشتك أثناء عمله. ولم يعد الوكلاء يستخدمون تطبيقات على الكمبيوتر السحابي.' },
      },
      {
        id: 'team-section',
        title: 'A sidebar section for each new team',
        description: 'When you make a team, its members go together under a section with the team’s name. Members you add later join them there.',
        ar: { title: 'فاصل لكل فريق جديد', description: 'عند إنشاء فريق، يجتمع أعضاؤه في القائمة الجانبية تحت فاصل باسمه، وينضم إليهم من تضيفه لاحقا.' },
      },
      {
        id: 'stop-all-agents',
        title: 'Stop all agents',
        description: 'One button ends everything your agents are doing, and no automatic work starts until you start them again. You can also set a daily limit on automatic work.',
        ar: { title: 'إيقاف كل الوكلاء', description: 'زر واحد يوقف كل ما يعمل عليه وكلاؤك، ولا يبدأ أي عمل تلقائي حتى تعيد تشغيلهم. ويمكنك أيضا تحديد حد يومي للعمل التلقائي.' },
      },
      {
        id: 'report-a-problem',
        title: 'Report a problem from inside Labib',
        description: 'Tell Labib’s team what happened without leaving the app. You get a number for it, and the answer comes to your email.',
        ar: { title: 'الإبلاغ عن مشكلة من داخل لبيب', description: 'أخبر فريق لبيب بما حدث دون مغادرة التطبيق. يصلك رقم للبلاغ، ويأتيك الرد على بريدك.' },
      },
    ],
  },
  {
    version: '2026.1231.2',
    features: [
      {
        id: 'choose-first-screen',
        title: 'Choose your app’s first screen',
        description: 'Ask an agent for a new app and it shows two or three first screens. Pick one, mix two, or let it choose. Ready looks cover clinics, restaurants, shops, buildings, invoices and bookings.',
        ar: { title: 'اختر الشاشة الأولى لتطبيقك', description: 'اطلب من وكيلك تطبيقا جديدا، فيعرض عليك شاشتين أو ثلاثا. اختر واحدة، أو اخلط بين اثنتين، أو دعه يختار. توجد أشكال جاهزة للعيادة والمطعم والمتجر والعمارة والفواتير والحجوزات.' },
      },
      {
        id: 'jadawel-one-press',
        title: 'Jadawel in one press',
        description: 'Jadawel has its own button in the side bar and connects with your Labib account. The apps your agents make are kept there in a workspace named Labib.',
        ar: { title: 'جداول بضغطة واحدة', description: 'لجداول زر في الشريط الجانبي، ويرتبط بحسابك في لبيب. والتطبيقات التي يبنيها وكلاؤك تحفظ هناك في مساحة عمل اسمها «لبيب».' },
      },
      {
        id: 'apps-inside-labib',
        title: 'Your apps, inside Labib',
        description: 'Jadawel’s page lists all your apps. Open one in the same window, ask your agent to change it, and watch it change.',
        ar: { title: 'تطبيقاتك داخل لبيب', description: 'صفحة جداول تجمع تطبيقاتك كلها. افتح أحدها في النافذة نفسها، واطلب من وكيلك تعديله، وشاهد التعديل وهو يحدث.' },
      },
      {
        id: 'agent-checks-app',
        title: 'Your agent checks how the app looks',
        description: 'Before it says an app is ready, the agent looks at it as a computer and a phone show it, and fixes what looks wrong. In Labib on a computer.',
        ar: { title: 'وكيلك يراجع شكل التطبيق', description: 'قبل أن يقول إن التطبيق جاهز، ينظر إليه الوكيل كما يظهر على الكمبيوتر والجوال ويصلح ما فيه. في لبيب على الكمبيوتر.' },
      },
    ],
  },
  {
    version: '2026.1231.1',
    features: [
      {
        id: 'meetings-attendee',
        title: 'Meetings on computer, web and phone',
        description: 'Capture in-person meetings, online calls or shared screens locally on your device. Any agent writes minutes and turns action items into notes and tasks.',
        ar: { title: 'اجتماعات على الكمبيوتر والويب والجوال', description: 'سجّل الاجتماعات الحضورية والمكالمات أو الشاشة المشاركة محليا على جهازك. يكتب أي وكيل المحضر ويحوّل المهام إلى ملاحظات ومهام.' },
      },
      {
        id: 'live-dictation',
        title: 'Live dictation while you speak',
        description: 'Words show as you speak on computer, web and Android, with a second pass when you finish. Audio stays on your device.',
        ar: { title: 'إملاء مباشر أثناء كلامك', description: 'تظهر الكلمات أثناء تحدثك على الكمبيوتر والويب وAndroid، مع مراجعة ثانية عند الانتهاء. يبقى الصوت على جهازك.' },
      },
      {
        id: 'faster-local-hearing',
        title: 'Faster Arabic and English hearing',
        description: 'A smaller on-device speech model handles Arabic and English and tells them apart by itself, on your computer and Android.',
        ar: { title: 'استماع أسرع للعربية والإنجليزية', description: 'نموذج صوت محلي أصغر يفهم العربية والإنجليزية ويميّز بينهما تلقائيا على جهازك وعلى Android.' },
      },
    ],
  },
  {
    version: '2026.1229.3',
    features: [
      {
        id: 'cold-message-colours',
        title: 'New colours for your messages',
        description: 'Each theme gives your messages a cooler colour with white words, so they are easier to read. Mono uses a lighter black.',
        ar: { title: 'ألوان جديدة لرسائلك', description: 'لرسائلك في كل سمة لون أبرد وكلام أبيض، فالقراءة أسهل. وفي سمة «أحادي» أسود أفتح.' },
      },
      {
        id: 'team-talk-open',
        title: 'A team’s messages are open',
        description: 'In a team’s chat, every message between the agents shows in full under its title. Press a message to fold it, or fold them all at once.',
        ar: { title: 'رسائل الفريق مفتوحة', description: 'في محادثة الفريق تظهر كل رسالة بين الوكلاء كاملة تحت عنوانها. اضغط على الرسالة لطيّها، أو اطو الرسائل كلها مرة واحدة.' },
      },
      {
        id: 'hire-from-website',
        title: 'Hire a team from the website',
        description: 'Each ready team has its own page on Labib’s website, with its agents, their skills and their tasks. The hire button opens that team here, in the Marketplace.',
        ar: { title: 'توظيف فريق من الموقع', description: 'لكل فريق جاهز صفحة في موقع لبيب، فيها وكلاؤه ومهاراتهم ومهامهم. وزر التوظيف يفتح الفريق هنا في المتجر.' },
      },
      {
        id: 'quiet-greeting',
        title: 'A new agent greets you quietly',
        description: 'The black Stop square no longer shows while a new agent says hello. It shows once you have written and the agent is working.',
        ar: { title: 'ترحيب هادئ من الوكيل الجديد', description: 'لا يظهر مربع الإيقاف الأسود أثناء ترحيب الوكيل الجديد. يظهر بعد أن تكتب ويبدأ الوكيل العمل.' },
      },
    ],
  },
  {
    version: '2026.1229.2',
    features: [
      {
        id: 'dashboards-list',
        title: 'A list of your dashboards',
        description: 'The Dashboard opens on a list, and each dashboard opens in its own tab. Ask an agent for a new one in the chat box below, and it opens when it is ready.',
        ar: { title: 'قائمة بكل لوحاتك', description: 'تفتح لوحة المعلومات على قائمة، ولكل لوحة لسان. اطلب لوحة جديدة من وكيل في المحادثة أدناه، وتُفتح بعد إنشائها.' },
      },
      {
        id: 'share-with-password',
        title: 'Share a page or a dashboard by link',
        description: 'Right click a page or a dashboard to share it, with a password if you want one. A dashboard’s link always shows the latest numbers. Links come with a cloud computer.',
        ar: { title: 'مشاركة صفحة أو لوحة برابط', description: 'اضغط بالزر الأيمن على صفحة أو لوحة لمشاركتها، بكلمة مرور عند الحاجة. رابط اللوحة يعرض أحدث الأرقام. الروابط متاحة مع الكمبيوتر السحابي.' },
      },
      {
        id: 'page-menu',
        title: 'One menu for every page',
        description: 'Right click a page, or press the three dots, to open, share, save or delete it. Deleting a page also stops its link.',
        ar: { title: 'قائمة واحدة لكل صفحة', description: 'الزر الأيمن أو النقاط الثلاث تفتح قائمة الصفحة: الفتح والمشاركة والحفظ والحذف. وحذف الصفحة يوقف رابطها.' },
      },
      {
        id: 'softer-dark',
        title: 'A softer dark look',
        description: 'The dark look is a warm grey instead of black, and easier to read. Every theme’s dark side follows.',
        ar: { title: 'مظهر داكن أهدأ', description: 'صار المظهر الداكن رماديا دافئا بدل الأسود، والقراءة فيه أسهل. ويشمل ذلك كل السمات.' },
      },
    ],
  },
  {
    version: '2026.1229.1',
    features: [
      {
        id: 'opencode-accounts',
        title: 'Several accounts in OpenCode',
        description: 'OpenCode has an Accounts page, as Claude Code does. See which agents use each account, add another, and switch between them. The free models still work with no account.',
        ar: { title: 'أكثر من حساب في OpenCode', description: 'صفحة حسابات لمنصة OpenCode مثل Claude Code: الوكلاء على كل حساب، وإضافة حساب آخر، والتبديل بين الحسابات. النماذج المجانية تبقى بلا حساب.' },
      },
      {
        id: 'new-logo-and-themes',
        title: 'A new logo, and themes that colour everything',
        description: 'Labib’s logo is now charcoal with two white eyes. The theme you choose also colours your messages and what is inside them. Light Mono is the default.',
        ar: { title: 'شعار جديد وسمات تلوّن كل شيء', description: 'شعار لبيب الآن فحمي بعينين بيضاوين. والسمة المختارة تلوّن الرسائل وما بداخلها أيضا. السمة الأساسية هي «أحادي» الفاتحة.' },
      },
      {
        id: 'pages-you-asked-for',
        title: 'Only your pages in Pages',
        description: 'Pages lists the pages you asked for. A chart or table that explains an answer stays in its chat, and you can add it to Pages yourself.',
        ar: { title: 'ما تطلبه فقط في «الصفحات»', description: 'تظهر في «الصفحات» الصفحات التي طلبتها. أما الرسم أو الجدول الذي يشرح إجابة فيبقى في محادثته، ويمكن إضافته يدويا.' },
      },
      {
        id: 'steady-usage-rings',
        title: 'Usage rings that stay in place',
        description: 'Each engine you are signed in to keeps its usage ring in the side rail. Choose which ones show in Settings › Usage.',
        ar: { title: 'دوائر استخدام ثابتة', description: 'لكل منصة سجّلت الدخول إليها دائرة ثابتة في الشريط الجانبي. اختيار الدوائر الظاهرة من الإعدادات › الاستخدام.' },
      },
    ],
  },
  {
    version: '2026.1228.1',
    features: [
      {
        id: 'clear-team-room',
        title: 'A clear team chat',
        description: 'Each message between agents is one line that says who told whom, and what. Press it to read all of it. What is meant for you stands in a card of its own, with its files.',
        ar: { title: 'محادثة فريق واضحة', description: 'كل رسالة بين الوكلاء سطر واحد يبيّن من يكلم من وماذا قال، والضغط عليه يفتحها كاملة. وما يخصك يظهر في بطاقة وحده مع ملفاته.' },
      },
      {
        id: 'bigger-chat-text',
        title: 'Chats that are easier to read',
        description: 'Bigger text, and more room between lines and messages. In Arabic, agents are on the right and your messages on the left.',
        ar: { title: 'قراءة أسهل في المحادثات', description: 'خط أكبر ومسافات أوسع بين السطور والرسائل. وبالعربية صار الوكلاء على اليمين ورسائلك على اليسار.' },
      },
    ],
  },
  {
    version: '2026.1227.5',
    features: [
      {
        id: 'opencode-plans',
        title: 'Your own plan in OpenCode',
        description: 'Sign in to OpenCode with an OpenCode account, or a ChatGPT, GitHub Copilot or Grok one. Open the link and enter the code. The free models still work with no account.',
        ar: { title: 'باقتك في OpenCode', description: 'تسجيل الدخول في OpenCode بحساب OpenCode أو ChatGPT أو GitHub Copilot أو Grok: افتح الرابط وأدخل الرمز. النماذج المجانية تبقى بلا حساب.' },
      },
    ],
  },
  {
    version: '2026.1227.4',
    features: [
      {
        id: 'photos-in-chat',
        title: 'Photos in the chat',
        description: 'Ask an agent for a photo and it appears in the chat. An agent on ChatGPT or Antigravity makes it with its own image model, and the others with Labib’s.',
        ar: { title: 'صور في المحادثة', description: 'اطلب صورة من الوكيل فتظهر في المحادثة. الوكيل الذي يعمل على ChatGPT أو Antigravity يصنعها بنموذجه، وغيره بنموذج لبيب.' },
      },
      {
        id: 'photos-in-every-plan',
        title: 'Photos in every plan',
        description: 'Every account has 10 free photos, and paid plans have 100 or more a month. Billing shows how many are left.',
        ar: { title: 'صور ضمن كل باقة', description: 'لكل حساب 10 صور مجانية، وفي الباقات المدفوعة 100 صورة أو أكثر كل شهر. يظهر المتبقي منها في صفحة الفوترة.' },
      },
      {
        id: 'buy-photos-and-voice',
        title: 'More photos and voice minutes',
        description: 'Buy more photos or voice minutes from Billing. What you buy never expires.',
        ar: { title: 'صور ودقائق صوت إضافية', description: 'تُشترى الصور ودقائق الصوت الإضافية من صفحة الفوترة، ولا تنتهي صلاحيتها.' },
      },
      {
        id: 'channels-from-a-list',
        title: 'A shorter Connectivity page',
        description: 'Choose the agent from one list and the channel from another, in place of a long page of cards.',
        ar: { title: 'صفحة تواصل أقصر', description: 'اختيار الوكيل من قائمة والقناة من قائمة أخرى، بدل صفحة طويلة من البطاقات.' },
      },
    ],
  },
  {
    version: '2026.1227.3',
    features: [
      {
        id: 'sunday-to-thursday',
        title: 'Routines for the Saudi working week',
        description: 'A routine can run Sunday to Thursday in one choice. Routines already set for Monday to Friday keep their days.',
        ar: { title: 'روتين لأسبوع العمل السعودي', description: 'يعمل الروتين من الأحد إلى الخميس باختيار واحد. الروتين المضبوط من الاثنين إلى الجمعة يبقى على أيامه.' },
      },
      {
        id: 'clearer-arabic',
        title: 'Clearer Arabic across the app',
        description: 'Titles, buttons, errors and empty pages are shorter and say plainly what they do.',
        ar: { title: 'نصوص عربية أوضح', description: 'صارت العناوين والأزرار ورسائل الخطأ والصفحات الفارغة أقصر، وتقول وظيفتها مباشرة.' },
      },
    ],
  },
  {
    version: '2026.1227.2',
    features: [
      {
        id: 'faster-web-answers',
        title: 'Faster answers from the web',
        description: 'An agent now opens a page, reads it and closes it in one step, and gets ready as soon as you open its chat. Simple questions need fewer steps.',
        ar: { title: 'إجابات أسرع من الويب', description: 'صار الوكيل يفتح الصفحة ويقرؤها ويغلقها في خطوة واحدة، ويستعد حين تفتح محادثته. الأسئلة البسيطة تحتاج إلى خطوات أقل.' },
      },
      {
        id: 'web-asks-once',
        title: 'Web research stops asking again and again',
        description: 'On Auto, an agent searches and reads the web without asking. If you chose to be asked first, you approve once and the rest of that chat follows.',
        ar: { title: 'البحث في الويب لا يكرر السؤال', description: 'في الوضع التلقائي يبحث الوكيل في الويب ويقرأ دون أن يسألك. وإذا اخترت أن يسألك أولا، فموافقة واحدة تكفي للمحادثة كلها.' },
      },
      {
        id: 'details-before-adding',
        title: 'Read the details before you add a team or an agent',
        description: 'Press Details on a card to see what it does, who is in the team and which skills it has.',
        ar: { title: 'اقرأ التفاصيل قبل أن تضيف فريقا أو وكيلا', description: 'اضغط «التفاصيل» على البطاقة لترى ما يعمله، ومن في الفريق، وما عنده من مهارات.' },
      },
      {
        id: 'sections-in-the-list',
        title: 'Sections in the chat list',
        description: 'The folders in the chat list are now called sections. Right-click the list to add a section, an agent or a team.',
        ar: { title: 'فواصل في قائمة المحادثات', description: 'مجلدات قائمة المحادثات صار اسمها فواصل. اضغط على القائمة بالزر الأيمن لتضيف فاصلا أو وكيلا أو فريقا.' },
      },
    ],
  },
  {
    version: '2026.1227.1',
    features: [
      {
        id: 'clearer-words',
        title: 'Clearer words on every screen',
        description: 'The text across Labib is rewritten in plain Arabic and English. Each thing has one name everywhere, and an error says what failed and what to do next.',
        ar: { title: 'نصوص أوضح في كل الشاشات', description: 'أُعيدت كتابة نصوص لبيب بعربية وإنجليزية أبسط. لكل شيء اسم واحد في كل مكان، ورسالة الخطأ تذكر ما تعذّر والخطوة التالية.' },
      },
      {
        id: 'bigger-titles',
        title: 'Bigger titles',
        description: 'Page and section titles are larger, in the Thmanyah Serif Display typeface.',
        ar: { title: 'عناوين أكبر', description: 'صارت عناوين الصفحات والأقسام أكبر، بخط Thmanyah Serif Display.' },
      },
      {
        id: 'engines-page',
        title: 'Agents in Settings is now Engines',
        description: 'Claude Code, Codex and the others your agents run on are in Settings › Engines.',
        ar: { title: 'منصات الذكاء الاصطناعي في الإعدادات', description: 'تجد Claude Code وCodex وغيرهما مما يعمل عليه الوكلاء في الإعدادات › منصات الذكاء الاصطناعي.' },
      },
    ],
  },
  {
    version: '2026.1226.1',
    features: [
      {
        id: 'drawn-faces',
        title: 'New faces for your agents',
        description: 'Your agents wear one of 20 new drawn faces, and you choose the background colour. Agents with an older look get a new face by themselves.',
        ar: { title: 'وجوه جديدة لوكلائك', description: 'يلبس وكلاؤك واحدا من 20 وجها مرسوما، وأنت تختار لون الخلفية. الوكيل الذي كان له شكل قديم يأخذ وجها جديدا تلقائيا.' },
      },
      {
        id: 'face-suits-name',
        title: 'The face suits the name',
        description: 'An agent with a woman’s name gets a woman’s face, and one with a man’s name gets a man’s. You can still pick another face yourself.',
        ar: { title: 'الوجه يناسب الاسم', description: 'الوكيل الذي اسمه اسم امرأة يأخذ وجه امرأة، والذي اسمه اسم رجل يأخذ وجه رجل. ويمكنك دائما أن تختار وجها آخر بنفسك.' },
      },
      {
        id: 'new-agent-page',
        title: 'A new page for making an agent',
        description: 'Describe the job, or start from a ready role. The agent’s card stands beside it, and you change its model, permissions and folder there.',
        ar: { title: 'صفحة جديدة لإنشاء وكيل', description: 'صف المهمة أو ابدأ من دور جاهز. تظهر بطاقة الوكيل بجانبها، ومنها تغيّر النموذج والأذونات والمجلد.' },
      },
      {
        id: 'browse-folders',
        title: 'Choose a folder by browsing',
        description: 'Press the folder to choose where an agent works. It opens the folders of your computer, or of your cloud computer if the agent works there.',
        ar: { title: 'اختر المجلد بالتصفح', description: 'اضغط على المجلد لتختار أين يعمل الوكيل. تُفتح لك مجلدات جهازك، أو مجلدات كمبيوترك السحابي إذا كان الوكيل يعمل عليه.' },
      },
      {
        id: 'arabic-caret',
        title: 'Arabic typing starts at the right',
        description: 'When the app is in Arabic, the cursor in an empty box now stands at the right.',
        ar: { title: 'الكتابة بالعربية تبدأ من اليمين', description: 'صار المؤشر في الخانة الفارغة يقف على اليمين إذا كان التطبيق بالعربية.' },
      },
    ],
  },
  {
    version: '2026.1225.3',
    features: [
      {
        id: 'place-line',
        title: 'Messages wait when your cloud computer is full',
        description: 'Your plan sets how many agents work on your cloud computer at once. A message to an agent over that number used to fail. It now waits and starts when one finishes, and you can cancel it.',
        ar: { title: 'رسالتك تنتظر دورها حين يمتلئ كمبيوترك السحابي', description: 'تحدد باقتك عدد الوكلاء الذين يعملون على كمبيوترك السحابي في الوقت نفسه. كانت الرسالة إلى وكيل فوق هذا العدد تفشل. صارت تنتظر دورها وتبدأ تلقائيا عندما ينتهي أحد الوكلاء، ويمكنك إلغاؤها قبل ذلك.' },
      },
      {
        id: 'pages-language',
        title: 'Labib’s web pages open in the app’s language',
        description: 'Sign in, your account, billing and Labib’s website open in Arabic when the app is in Arabic, and in English when it is in English.',
        ar: { title: 'صفحات لبيب تُفتح بلغة التطبيق', description: 'صفحة الدخول وحسابك والفوترة وموقع لبيب تُفتح بالعربية إذا كان التطبيق بالعربية، وبالإنجليزية إذا كان بالإنجليزية.' },
      },
      {
        id: 'repair-arabic',
        title: 'Repair notes in Arabic',
        description: 'When the app is in Arabic, the notes Labib writes after it repairs, restarts or moves your cloud computer are in Arabic too, older ones included.',
        ar: { title: 'ملاحظات الإصلاح بالعربية', description: 'ما يكتبه لبيب بعد إصلاح كمبيوترك السحابي أو إعادة تشغيله أو نقله صار بالعربية، بما في ذلك الملاحظات القديمة.' },
      },
    ],
  },
  {
    version: '2026.1225.2',
    features: [
      {
        id: 'team-plan-again',
        title: 'Start a team’s ended plan again',
        description: 'When a team’s plan has ended, its admins can start it again from Settings › Billing. The same team comes back, with its cloud computer and files while they are still kept.',
        ar: { title: 'شغّل باقة الفريق المنتهية من جديد', description: 'إذا انتهت باقة الفريق، يستطيع مشرفوه تشغيلها من جديد من الإعدادات › الفوترة. يعود الفريق نفسه، ومعه كمبيوتره السحابي وملفاته ما دامت محفوظة.' },
      },
      {
        id: 'cloud-memory-notice',
        title: 'Know why your cloud computer restarted',
        description: 'If your cloud computer runs out of memory and restarts, Labib sends you a notice. Work that was running is cut off, and your files stay.',
        ar: { title: 'اعرف لماذا أُعيد تشغيل كمبيوترك السحابي', description: 'إذا نفدت ذاكرة كمبيوترك السحابي وأُعيد تشغيله، يرسل لك لبيب إشعارا. يتوقف العمل الجاري عليه وتبقى ملفاتك.' },
      },
      {
        id: 'recover-files',
        title: 'What Recover does with your files',
        description: 'Before you recover a cloud computer, Labib tells you what happens to your files if the server has no room for a fresh copy: they stay as they are.',
        ar: { title: 'ماذا تفعل «استعادة» بملفاتك', description: 'قبل أن تستعيد كمبيوترك السحابي، يوضح لك لبيب ما يحدث لملفاتك إن لم تكن على الخادم مساحة لنسخة جديدة: تبقى كما هي.' },
      },
      {
        id: 'one-payment-page',
        title: 'Payment pages open once',
        description: 'Choosing a plan or opening Manage billing used to open the page in two browser tabs. Now it opens in one.',
        ar: { title: 'صفحة الدفع تُفتح مرة واحدة', description: 'كان اختيار باقة أو فتح «إدارة الفوترة» يفتح الصفحة في تبويبين في المتصفح. صارت تُفتح في تبويب واحد.' },
      },
      {
        id: 'arabic-plan-word',
        title: 'One Arabic word for your plan',
        description: 'In Arabic, Labib now calls every plan you pay for باقة, in the app and on your account page.',
        ar: { title: 'كلمة واحدة لما تشترك فيه', description: 'صار لبيب يسمي كل ما تدفع اشتراكه «باقة»، في التطبيق وفي صفحة حسابك.' },
      },
    ],
  },
  {
    version: '2026.1225.1',
    features: [
      {
        id: 'founding-team',
        title: 'The Founding team',
        description: 'Eight ready agents for someone starting a business in Saudi Arabia. Raed leads them through the setup steps, the books, contracts, hiring and funding. Hire them from the Marketplace.',
        ar: { title: 'الفريق المؤسس', description: 'ثمانية وكلاء جاهزين لمن يؤسس منشأة في السعودية. يقودهم رائد في خطوات التأسيس والمحاسبة والعقود والتوظيف والتمويل. وظّفهم من المتجر.' },
      },
      {
        id: 'pages',
        title: 'Your agents’ pages in one place',
        description: 'Pages, in the side rail, lists every page your agents build. Each page opens in its own tab, and you can ask for changes in the chat beside it.',
        ar: { title: 'قسم الصفحات', description: 'تظهر في «الصفحات» بالشريط الجانبي الصفحات التي يبنيها الوكلاء. تُفتح كل صفحة في تبويب، وتطلب تعديلها من المحادثة بجانبها.' },
      },
      {
        id: 'lessons',
        title: 'You decide which lessons an agent keeps',
        description: 'After you correct an agent, it can suggest a lesson in the chat. You keep it, edit it or discard it. New skills it writes wait for your answer too.',
        ar: { title: 'أنت تقرر ما يتعلمه الوكيل', description: 'بعد أن تصحح للوكيل قد يقترح درسا في المحادثة، فتحفظه أو تعدّله أو تتجاهله. والمهارات الجديدة التي يكتبها تنتظر ردك أيضا.' },
      },
      {
        id: 'voice-day',
        title: 'Voice recordings are deleted after 24 hours',
        description: 'Your recordings and the agents’ spoken replies are deleted a day after they are made. Older ones go with this update. The words stay in the chat.',
        ar: { title: 'التسجيلات الصوتية تُحذف بعد 24 ساعة', description: 'تُحذف تسجيلاتك وردود الوكلاء المنطوقة بعد يوم من إنشائها، وتُحذف القديمة مع هذا التحديث. ويبقى الكلام مكتوبا في المحادثة.' },
      },
      {
        id: 'delete-account',
        title: 'Delete your account yourself',
        description: 'Settings › Account now leads to the page where you delete your account. It is deleted 14 days after you ask, and you can undo it until then.',
        ar: { title: 'احذف حسابك بنفسك', description: 'في الإعدادات › الحساب زر يفتح الصفحة التي تحذف منها حسابك. يُحذف الحساب بعد 14 يوما من طلبك، ويمكنك التراجع قبل ذلك.' },
      },
    ],
  },
  {
    version: '2026.1209.1',
    features: [
      {
        id: 'thread-tabs',
        title: 'Threads open as tabs',
        description: 'An agent’s threads open as tabs beside Home, and the + after the last tab starts a new one. A closed tab’s thread stays in the panel’s Threads tab, and each agent keeps its tabs after a restart.',
        ar: { title: 'المحادثات تُفتح في تبويبات', description: 'تُفتح محادثات الوكيل في تبويبات بجانب «الرئيسية»، وزر + بعد آخر تبويب يبدأ محادثة جديدة. وتبقى محادثة التبويب المغلق في تبويب «المحادثات» باللوحة، ولكل وكيل تبويباته بعد إعادة التشغيل.' },
      },
      {
        id: 'about-whats-new',
        title: 'About and Import in Settings',
        description: 'Settings › About now holds What’s new and the credits, on its own at the bottom of the list. Import asks the other assistant for a file named labib-import.json.',
        ar: { title: '«حول» و«استيراد» في الإعدادات', description: 'تضم صفحة «حول» الآن «ما الجديد» والشكر والتقدير، وتقف وحدها أسفل قائمة الإعدادات. ويطلب «استيراد» من المساعد الآخر ملفا اسمه labib-import.json.' },
      },
      {
        id: 'calls-installed',
        title: 'Voice calls work in the installed app',
        description: 'Calling an agent works again in the installed app, not only while testing.',
        ar: { title: 'المكالمات الصوتية تعمل في التطبيق المثبّت', description: 'عادت مكالمة الوكيل تعمل في التطبيق المثبّت، لا أثناء التجربة فقط.' },
      },
      {
        id: 'new-agent-permission',
        title: 'New agents start on your permission',
        description: 'New agent’s permission cards start on the choice you set for new agents in Settings, instead of always on Auto.',
        ar: { title: 'الوكيل الجديد يبدأ على صلاحيتك', description: 'تبدأ بطاقات الصلاحية في «وكيل جديد» على الخيار الذي ضبطته للوكلاء الجدد في الإعدادات، بدل «تلقائي» دائما.' },
      },
      {
        id: 'panel-small-window',
        title: 'The agent panel fits a small window',
        description: 'In a small window the agent panel’s tab bar scrolls inside the panel instead of being cut off.',
        ar: { title: 'لوحة الوكيل تتسع للنافذة الصغيرة', description: 'في النافذة الصغيرة يتمرّر شريط التبويبات داخل لوحة الوكيل بدل أن يُقصّ.' },
      },
    ],
  },
  {
    version: '2026.1208.1',
    features: [
      {
        id: 'chat-tabs',
        title: 'Home and Conversation tabs',
        description: 'An agent’s chat has a Home tab and a Conversation tab. Voice calls happen in Conversation, and their words stay there.',
        ar: { title: 'تبويبا «الرئيسية» و«المحادثة»', description: 'لمحادثة الوكيل تبويبان: «الرئيسية» و«المحادثة». تجري المكالمات الصوتية في «المحادثة» وتبقى كلماتها فيها.' },
      },
      {
        id: 'calls-remembered',
        title: 'Agents remember your calls',
        description: 'When a call ends the agent keeps what was said, as it does when you leave a chat, on the computer and the phone.',
        ar: { title: 'الوكيل يتذكر مكالماتك', description: 'حين تنتهي المكالمة يحفظ الوكيل ما قيل فيها، كما يفعل حين تغادر المحادثة، على الكمبيوتر والجوال.' },
      },
      {
        id: 'share-agent',
        title: 'Share an agent',
        description: 'Share an agent as a link or a file. Whoever receives it reads it in full before adding it.',
        ar: { title: 'شارك وكيلا', description: 'شارك وكيلا رابطا أو ملفا. ومن يستلمه يقرؤه كاملا قبل أن يضيفه.' },
      },
      {
        id: 'four-permissions',
        title: 'Four ways to let an agent work',
        description: 'Every agent offers Ask first, Accept edits, Auto and Full access, as four cards on the computer and the phone.',
        ar: { title: 'أربع طرق لعمل الوكيل', description: 'يقدّم كل وكيل «يستأذن أولا» و«قبول التعديلات» و«تلقائي» و«وصول كامل» في أربع بطاقات، على الكمبيوتر والجوال.' },
      },
      {
        id: 'files-reach-agent',
        title: 'Any file reaches the agent',
        description: 'A file you attach reaches the agent as the file itself, agents search their reference files in Arabic and English, and you can upload a skill.',
        ar: { title: 'كل ملف يصل إلى الوكيل', description: 'يصل الملف الذي ترفقه إلى الوكيل كما هو، ويبحث الوكلاء في ملفاتهم المرجعية بالعربية والإنجليزية، ويمكنك رفع مهارة.' },
      },
    ],
  },
  {
    version: '2026.1207.1',
    features: [
      {
        id: 'settings-page',
        title: 'Settings as a full page',
        description: 'Settings opens as a page of its own, with every section listed down its side.',
        ar: { title: 'الإعدادات صفحة كاملة', description: 'تفتح الإعدادات صفحة مستقلة، وكل أقسامها مسرودة على جانبها.' },
      },
      {
        id: 'chat-look',
        title: 'A calmer chat',
        description: 'Your messages sit in a quiet bubble, and an agent’s reply reads as plain text under its picture and name.',
        ar: { title: 'محادثة أهدأ', description: 'تظهر رسائلك في فقاعة هادئة، ويُقرأ رد الوكيل نصّا عاديّا تحت صورته واسمه.' },
      },
      {
        id: 'natural-arabic',
        title: 'Natural Arabic',
        description: 'In Arabic, Labib reads right to left in Noto Naskh, calls a bot an agent and a group a team, and keeps the window buttons on the left.',
        ar: { title: 'عربية طبيعية', description: 'يُقرأ لبيب بالعربية من اليمين إلى اليسار بخط Noto Naskh، ويسمّي البوت «وكيلا» والمجموعة «فريقا»، وأزرار النافذة على اليسار.' },
      },
      {
        id: 'agent-folders',
        title: 'Agents open only the folders you allow',
        description: 'On this computer an agent opens only its own folders and the ones you allow in Settings › Folders.',
        ar: { title: 'الوكيل يفتح ما تسمح به من مجلدات فقط', description: 'على هذا الكمبيوتر لا يفتح الوكيل إلا مجلداته والمجلدات التي تسمح بها في الإعدادات › المجلدات.' },
      },
      {
        id: 'agent-roles',
        title: 'A role under every agent',
        description: 'Each agent and team shows a short role under its name, and a team opens its own side panel.',
        ar: { title: 'دور تحت كل وكيل', description: 'يظهر تحت اسم كل وكيل وفريق دور قصير، ويفتح الفريق لوحته الجانبية الخاصة.' },
      },
    ],
  },
  {
    version: '2026.1206.1',
    features: [
      {
        id: 'documents',
        title: 'Word files, PDFs and decks',
        description: 'Agents on your cloud computer read Word, PowerPoint and Excel files, and make Word files, PDFs and slide decks in Arabic and English.',
        ar: { title: 'ملفات Word وPDF والعروض', description: 'يقرأ الوكلاء على كمبيوترك السحابي ملفات Word وPowerPoint وExcel، ويصنعون ملفات Word وPDF وعروضا تقديمية بالعربية والإنجليزية.' },
      },
      {
        id: 'share-page',
        title: 'Share a page as a link',
        description: 'An agent on your cloud computer can share a page it made as a link once you tap Share. Settings › Shared pages lists the links, to copy or revoke.',
        ar: { title: 'شارك صفحة رابطا', description: 'يستطيع الوكيل على كمبيوترك السحابي مشاركة صفحة صنعها رابطا بعد أن تضغط زر المشاركة. وتسرد الإعدادات › الصفحات المشتركة الروابط لتنسخها أو تلغيها.' },
      },
      {
        id: 'storage',
        title: 'Less space on disk',
        description: 'Labib keeps chats, files and caches in less space, and Settings › Storage shows what uses it.',
        ar: { title: 'مساحة أقل على القرص', description: 'يحفظ لبيب المحادثات والملفات والملفات المؤقتة في مساحة أقل، وتعرض الإعدادات › التخزين ما يشغلها.' },
      },
      {
        id: 'labib-first',
        title: 'Labib is your first agent',
        description: 'The first agent is Labib, the Office manager, with Labib’s mark beside its name. Hire a team also offers a team for the National Data Index.',
        ar: { title: 'لبيب أول وكلائك', description: 'أول وكيل هو لبيب، مدير المكتب، وبجانب اسمه علامة لبيب. وتعرض «وظّف فريقا» أيضا فريقا للمؤشر الوطني للبيانات.' },
      },
      {
        id: 'market-brief',
        title: 'A brief for everything in the Marketplace',
        description: 'Pressing an agent, a team or a skill in the Marketplace opens a short brief, on the computer and the phone.',
        ar: { title: 'نبذة عن كل ما في المتجر', description: 'الضغط على وكيل أو فريق أو مهارة في المتجر يفتح نبذة قصيرة، على الكمبيوتر والجوال.' },
      },
    ],
  },
  {
    version: '2026.1205.1',
    features: [
      {
        id: 'resize-support',
        title: 'Clearer cloud computer resizing',
        description: 'If your cloud computer can’t take its new size, it stops saying it is being resized and tells you to write to support.',
        ar: { title: 'تغيير حجم الكمبيوتر السحابي أوضح', description: 'إذا تعذّر تطبيق الحجم الجديد على كمبيوترك السحابي، يكفّ عن قول إنه يُغيَّر حجمه ويطلب منك مراسلة الدعم.' },
      },
      {
        id: 'cloud-wakes',
        title: 'A sleeping cloud computer wakes reliably',
        description: 'Your cloud computer wakes when you open it, even after maintenance on our side.',
        ar: { title: 'الكمبيوتر السحابي النائم يستيقظ دائما', description: 'يستيقظ كمبيوترك السحابي حين تفتحه، حتى بعد صيانة من جهتنا.' },
      },
    ],
  },
  {
    version: '2026.1204.1',
    features: [
      {
        id: 'arabic-everywhere',
        title: 'Labib in Arabic, end to end',
        description: 'First-run setup, Settings, billing, chat cards, notices and errors read in Arabic, right to left, when the app is in Arabic.',
        ar: { title: 'لبيب بالعربية من أوله إلى آخره', description: 'الإعداد الأول والإعدادات والفوترة وبطاقات المحادثة والتنبيهات والأخطاء كلها بالعربية من اليمين إلى اليسار حين يكون التطبيق بالعربية.' },
      },
      {
        id: 'undo-countdown',
        title: 'Undo before an agent sends',
        description: 'When an agent sends, posts, pays or deletes, a short countdown lets you undo it before it happens.',
        ar: { title: 'تراجع قبل أن يرسل الوكيل', description: 'حين يرسل الوكيل أو ينشر أو يدفع أو يحذف، يتيح لك عدّ تنازلي قصير أن تتراجع قبل أن يحدث ذلك.' },
      },
      {
        id: 'saudi-catalogue',
        title: 'Ready agents and teams for Saudi Arabia',
        description: 'Every ready agent and team is made for Saudi Arabia and arrives with what it knows, its routines and the apps it needs.',
        ar: { title: 'وكلاء وفرق جاهزة للسعودية', description: 'كل وكيل وفريق جاهز مصنوع للسعودية، ويصل ومعه ما يعرفه وروتيناته والتطبيقات التي يحتاجها.' },
      },
      {
        id: 'new-agent-start',
        title: 'Two ways to make an agent',
        description: 'New agent opens on Start from scratch or Browse the library.',
        ar: { title: 'طريقتان لصنع وكيل', description: 'يفتح «وكيل جديد» على «ابدأ من الصفر» أو «تصفّح المكتبة».' },
      },
      {
        id: 'app-icon',
        title: 'A new app icon',
        description: 'Labib has a new icon on the computer, the phone and the website.',
        ar: { title: 'أيقونة جديدة للتطبيق', description: 'للبيب أيقونة جديدة على الكمبيوتر والجوال والموقع.' },
      },
    ],
  },
  {
    version: '2026.1203.1',
    features: [
      {
        id: 'notes',
        title: 'Notes',
        description: 'My tasks has a Notes tab to write, read and search your notes, on the computer and the phone. Agents can read and write them too.',
        ar: { title: 'الملاحظات', description: 'في «مهامي» تبويب «الملاحظات» لتكتب ملاحظاتك وتقرأها وتبحث فيها، على الكمبيوتر والجوال. ويستطيع الوكلاء قراءتها وكتابتها أيضا.' },
      },
      {
        id: 'task-board',
        title: 'A board for your tasks',
        description: 'Tasks is a board: drag a card to To do, In progress or Done.',
        ar: { title: 'لوحة لمهامك', description: 'صارت المهام لوحة: اسحب البطاقة إلى «للتنفيذ» أو «قيد التنفيذ» أو «منجزة».' },
      },
      {
        id: 'note-to-task',
        title: 'From a note to a task',
        description: 'Send a checklist line from a note to Tasks, and the note keeps a mark that it is there.',
        ar: { title: 'من الملاحظة إلى المهمة', description: 'أرسل سطرا من قائمة تحقق في ملاحظة إلى المهام، وتبقى في الملاحظة علامة تدل على أنه هناك.' },
      },
    ],
  },
  {
    version: '2026.1202.1',
    features: [
      {
        id: 'labib-theme',
        title: 'The Labib theme',
        description: 'Settings › Appearance offers the Labib theme, cream and greens, in light and dark, on the computer and the phone.',
        ar: { title: 'ثيم لبيب', description: 'تقدّم الإعدادات › المظهر «ثيم لبيب» بألوانه الكريمية والخضراء، فاتحا وداكنا، على الكمبيوتر والجوال.' },
      },
      {
        id: 'task-time',
        title: 'Tasks with a day and a time',
        description: 'A task in My tasks can have a day and a time, and can sync with your calendar if you want.',
        ar: { title: 'مهام بيوم ووقت', description: 'يمكن أن يكون للمهمة في «مهامي» يوم ووقت، ويمكن مزامنتها مع تقويمك إن أردت.' },
      },
      {
        id: 'google-live',
        title: 'Google Live as a voice',
        description: 'Settings › Voice offers Google Live to hear you and read replies aloud with your own key.',
        ar: { title: 'Google Live صوتا', description: 'تقدّم الإعدادات › الصوت Google Live ليسمعك ويقرأ الردود بصوت عال بمفتاحك الخاص.' },
      },
    ],
  },
  {
    version: '2026.1201.1',
    features: [
      {
        id: 'my-tasks',
        title: 'My tasks',
        description: 'My tasks on the side rail keeps your tasks and schedule, and any agent can suggest a task for you to keep or dismiss.',
        ar: { title: 'مهامي', description: 'تحفظ «مهامي» في الشريط الجانبي مهامك وجدولك، ويستطيع أي وكيل أن يقترح مهمة تحتفظ بها أو ترفضها.' },
      },
      {
        id: 'workspaces',
        title: 'Workspaces',
        description: 'Keep a personal workspace and others side by side, join a team’s workspace with a code, and copy an agent from one to another.',
        ar: { title: 'مساحات العمل', description: 'احتفظ بمساحة عملك الشخصية وأخرى بجانبها، وانضم إلى مساحة فريق برمز، وانسخ وكيلا من مساحة إلى أخرى.' },
      },
      {
        id: 'cloud-voices',
        title: 'Cloud voices',
        description: 'ElevenLabs, Fish Audio or another speech service can hear you and read replies, and each agent can have its own voice.',
        ar: { title: 'أصوات سحابية', description: 'يمكن أن تسمعك ElevenLabs أو Fish Audio أو خدمة كلام أخرى وتقرأ الردود، ولكل وكيل أن يكون له صوته.' },
      },
      {
        id: 'browser-hands',
        title: 'Agents use web pages',
        description: 'An agent can read, click, type and scroll in its Labib browser, and is never given passwords, card details or one-time codes.',
        ar: { title: 'الوكلاء يستخدمون صفحات الويب', description: 'يستطيع الوكيل أن يقرأ وينقر ويكتب ويمرّر في متصفح لبيب، ولا تُعطى له كلمات المرور ولا بيانات البطاقات ولا الرموز لمرة واحدة.' },
      },
      {
        id: 'support-email',
        title: 'Support by email',
        description: 'Settings › About has Email support to write to Labib’s team.',
        ar: { title: 'راسل الدعم', description: 'في الإعدادات › حول خيار «راسل الدعم» لتكتب إلى فريق لبيب.' },
      },
    ],
  },
  {
    version: '2026.1130.1',
    features: [
      {
        id: 'marketplace',
        title: 'The Marketplace',
        description: 'Apps, agents and skills are in one Marketplace, on the computer and the phone.',
        ar: { title: 'المتجر', description: 'التطبيقات والوكلاء والمهارات في متجر واحد، على الكمبيوتر والجوال.' },
      },
      {
        id: 'wizards',
        title: 'Step-by-step agents and teams',
        description: 'Making an agent and hiring a team each go step by step: name and look, instructions, skills and the folder it works in, then a review.',
        ar: { title: 'وكلاء وفرق خطوة بخطوة', description: 'صنع الوكيل وتوظيف الفريق كلاهما خطوة بخطوة: الاسم والمظهر، والتعليمات، والمهارات، والمجلد الذي يعمل فيه، ثم المراجعة.' },
      },
      {
        id: 'browser-tab',
        title: 'Watch an agent browse',
        description: 'An agent’s panel has a Browser tab that shows its open web pages live.',
        ar: { title: 'شاهد الوكيل يتصفح', description: 'في لوحة الوكيل تبويب «المتصفح» يعرض صفحات الويب المفتوحة لديه مباشرة.' },
      },
      {
        id: 'rest-when-idle',
        title: 'Rest when idle',
        description: 'After two quiet hours Labib rests in a tiny program that wakes it for a routine, a message or your phone.',
        ar: { title: 'الراحة عند الخمول', description: 'بعد ساعتين من الهدوء يستريح لبيب في برنامج صغير جدّا يوقظه لروتين أو رسالة أو جوالك.' },
      },
      {
        id: 'office-pinned',
        title: 'The Office manager first',
        description: 'The Office manager is pinned first in the list, on the computer and the phone.',
        ar: { title: 'مدير المكتب أولا', description: 'يُثبَّت مدير المكتب أولا في القائمة، على الكمبيوتر والجوال.' },
      },
    ],
  },
  {
    version: '2026.1129.1',
    features: [
      {
        id: 'phone-look-voice',
        title: 'A new phone app',
        description: 'The phone app has the computer’s look in light and dark, answers agents’ cards and forms, and hears and speaks Arabic and English.',
        ar: { title: 'تطبيق جوال جديد', description: 'صار لتطبيق الجوال مظهر الكمبيوتر فاتحا وداكنا، ويجيب عن بطاقات الوكلاء ونماذجهم، ويسمع ويتكلم بالعربية والإنجليزية.' },
      },
      {
        id: 'saudi-voice',
        title: 'A Saudi voice',
        description: 'Arabic replies can be read in a natural Saudi voice, and Arabic speech is heard more accurately.',
        ar: { title: 'صوت سعودي', description: 'يمكن أن تُقرأ الردود العربية بصوت سعودي طبيعي، وصار فهم الكلام العربي أدق.' },
      },
      {
        id: 'channels',
        title: 'Slack, Discord, WhatsApp and Teams',
        description: 'Your agents can answer you in Slack, Discord, WhatsApp and Microsoft Teams, beside Telegram.',
        ar: { title: 'Slack وDiscord وWhatsApp وTeams', description: 'يستطيع وكلاؤك الرد عليك في Slack وDiscord وWhatsApp وMicrosoft Teams، إلى جانب Telegram.' },
      },
      {
        id: 'chat-cards',
        title: 'Cards in the chat',
        description: 'An agent can show tasks, tables, charts and forms in the chat, and an app’s own screen can open there too.',
        ar: { title: 'بطاقات في المحادثة', description: 'يستطيع الوكيل عرض المهام والجداول والرسوم البيانية والنماذج في المحادثة، ويمكن أن تُفتح فيها شاشة التطبيق نفسه أيضا.' },
      },
      {
        id: 'learning',
        title: 'Agents learn from your chats',
        description: 'An agent keeps what a conversation taught it, and you can see it and undo it.',
        ar: { title: 'الوكلاء يتعلمون من محادثاتك', description: 'يحفظ الوكيل ما تعلّمه من المحادثة، ويمكنك أن تراه وتتراجع عنه.' },
      },
    ],
  },
  {
    version: '2026.1128.1',
    features: [
      {
        id: 'phone-cloud-pair',
        title: 'Pair your phone with your cloud computer',
        description: 'Scan the code on the computer to pair your phone with your cloud computer.',
        ar: { title: 'اربط جوالك بكمبيوترك السحابي', description: 'امسح الرمز الظاهر على الكمبيوتر لتربط جوالك بكمبيوترك السحابي.' },
      },
      {
        id: 'cloud-wake-open',
        title: 'Your cloud computer wakes when needed',
        description: 'A sleeping cloud computer wakes when the app or Telegram reaches it.',
        ar: { title: 'كمبيوترك السحابي يستيقظ عند الحاجة', description: 'يستيقظ الكمبيوتر السحابي النائم حين يصل إليه التطبيق أو Telegram.' },
      },
      {
        id: 'arabic-blocks',
        title: 'Arabic reads the right way in chats',
        description: 'Every paragraph, list and table in a reply reads in its own language’s direction.',
        ar: { title: 'العربية تُقرأ في اتجاهها في المحادثات', description: 'كل فقرة وقائمة وجدول في الرد يُقرأ في اتجاه لغته.' },
      },
      {
        id: 'sign-in-needed',
        title: 'Clear when a sign-in is needed',
        description: 'When an agent needs you to sign in, the chat says so plainly.',
        ar: { title: 'وضوح حين يلزم تسجيل الدخول', description: 'حين يحتاج الوكيل إلى أن تسجّل الدخول، تقول المحادثة ذلك بوضوح.' },
      },
    ],
  },
  {
    version: '2026.1127.1',
    features: [
      {
        id: 'cloud-computers',
        title: 'Your cloud computer',
        description: 'The app connects to your Labib cloud computer and shows it beside this one.',
        ar: { title: 'كمبيوترك السحابي', description: 'يتصل التطبيق بكمبيوتر لبيب السحابي الخاص بك ويعرضه بجانب هذا الكمبيوتر.' },
      },
      {
        id: 'linux-local-computer',
        title: 'A computer inside your computer on Linux',
        description: 'The Linux app carries Labib’s local computer, so agents can work in a space of their own.',
        ar: { title: 'كمبيوتر داخل كمبيوترك على Linux', description: 'يحمل تطبيق Linux كمبيوتر لبيب المحلي، ليعمل الوكلاء في مساحة خاصة بهم.' },
      },
    ],
  },
  {
    version: '2026.1126.1',
    features: [
      {
        id: 'linux-install',
        title: 'Install Labib on Linux',
        description: 'Labib installs on Linux as an AppImage or a .deb package, with computer use included.',
        ar: { title: 'ثبّت لبيب على Linux', description: 'يُثبَّت لبيب على Linux ملفَّ AppImage أو حزمة ‎.deb، ومعه استخدام الكمبيوتر.' },
      },
    ],
  },
  {
    version: '2026.1125.1',
    features: [
      {
        id: 'labib-begins',
        title: 'Labib begins',
        description: 'Labib has its own name, look and faces for your agents, and speaks Arabic and English.',
        ar: { title: 'بداية لبيب', description: 'صار للبيب اسمه ومظهره ووجوه لوكلائك، ويتكلم العربية والإنجليزية.' },
      },
      {
        id: 'hire-office',
        title: 'Hire a team, with an Office manager',
        description: 'Hire a ready team of agents, with an Office manager who keeps them working together.',
        ar: { title: 'وظّف فريقا ومعه مدير مكتب', description: 'وظّف فريقا جاهزا من الوكلاء، ومعهم مدير مكتب ينسّق عملهم معا.' },
      },
      {
        id: 'phone-app',
        title: 'The phone app',
        description: 'A phone app shows your agents’ chats and approvals from your computer.',
        ar: { title: 'تطبيق الجوال', description: 'تطبيق للجوال يعرض محادثات وكلائك وطلبات الموافقة من كمبيوترك.' },
      },
    ],
  },
];
