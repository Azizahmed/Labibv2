# لبيب والمصدر الأصلي (AppuBot)

هذا الملف يسجّل علاقة لبيب بالمصدر الأصلي (القسم 8 في [PLAN.md](PLAN.md)).

## النسخة الأصلية المعتمدة

| البند | القيمة |
|---|---|
| المستودع | https://github.com/sarthakguptadev/AppuBot |
| الفرع | `main` (نسخة طبق الأصل في الفرع المحلي `upstream`) |
| آخر نسخة دُمجت | `19ea88b` (الإصدار `v2026.1128.4`) |
| تاريخها | 2026-11-28T14:15:49Z |

## سجل الملفات المعدّلة من ملفات AppuBot

أي ملف من ملفات AppuBot نعدّله أو نحذفه، أو ملف نضيفه خارج مجلداتنا (`labib/` و`apps/headless/` و`docs/`)، يجب أن يكون له سطر هنا. الفحص `node labib/scripts/upstream-guard.mjs` يرفض أي تغيير غير مسجّل.

**الاستثناء:** تغييرات سكربت الهوية `labib/scripts/rebrand.mjs` (حوالي 280 ملفًا) لا تُسجَّل هنا واحدًا واحدًا. الفحص يقبل أي ملف يطابق تمامًا ناتج السكربت على نسخته الأصلية، ويطبّق السكربت قواعده أيضًا فوق الملفات المسجّلة هنا.

| الملف | التعديل | السبب | المرحلة |
|---|---|---|---|
| `Dockerfile.server` | ملف جديد | بناء الخادم الخلفي على CranL، الذي يبني بمجلد ملف Dockerfile نفسه سياقًا، فيلزم أن يكون في جذر المستودع | 5.6 |
| `Dockerfile.server.dockerignore` | ملف جديد | ما لا يدخل في بناء الخادم الخلفي | 5.6 |
| `Dockerfile.hostd` | ملف جديد | بناء `labib-hostd` (خدمة مضيف الكمبيوترات) على المضيف، بالنمط نفسه | ب |
| `Dockerfile.hostd.dockerignore` | ملف جديد | ما لا يدخل في بنائه | ب |
| `Dockerfile.relay` | ملف جديد (كان `labib/relay/Dockerfile`) | بناء الوسيط على CranL، للسبب نفسه | 5.6 |
| `Dockerfile.relay.dockerignore` | ملف جديد | ما لا يدخل في بناء الوسيط | 5.6 |
| `NOTICE` | إضافة فقرة "Labib" في آخره | إشعار رخصة Apache 2.0: لبيب مبني على AppuBot | 0 |
| `pnpm-workspace.yaml` | إضافة `labib/packages/*` و`labib/server` و`labib/relay` و`labib/hostd` و`labib/mobile` | ضم حزم لبيب وخادمها الخلفي والوسيط وتطبيق الجوال إلى مساحة العمل | 0، 5، 9 |
| `pnpm-lock.yaml` | مُولَّد: مدخلات حزم لبيب | يتغير كلما أضفنا حزمة. **عند التعارض في الدمج:** خذ نسخة AppuBot ثم شغّل `pnpm install` | 0 |
| `README.md` | استبدال كامل بصفحة لبيب | واجهة المستودع للبيب، مع الإشارة إلى AppuBot | 1 |
| `apps/desktop/src/renderer/src/main.tsx` | سطر استيراد `@labib/wiring/renderer` بعد `index.css` | نقطة الربط الوحيدة في الواجهة (القسم 8.4) | 1 |
| `apps/desktop/src/renderer/src/lib/i18n.ts` | حصر اللغات في العربية والإنجليزية (`OFFERED`) | القرار 12: لغتان فقط | 1 |
| `apps/desktop/package.json` | إضافة الاعتمادات `@labib/wiring` و`@labib/avatar` و`@labib/ui` (والسكربت يطبّق الهوية فوقه)؛ ومنصّات `@trycua/cua-driver` في `optionalDependencies` (كما `sherpa-onnx`)، وإلا لم تُضمَّن في حزمة Linux فتعطّل التحكم بالكمبيوتر (وبطاقات البوت: الاعتماد `@labib/genui`) | لاستيراد نقطة الربط، وصورة بوت Telegram (`@labib/avatar/core`)، وصفحات وظّف فريقًا والأفاتار | 1، 2، 3 |
| `.github/workflows/labib-ci.yml` | ملف جديد | CI لبيب (سير عمل AppuBot معطّلة على GitHub) | 1 |
| `.github/workflows/labib-platforms.yml` | ملف جديد | فحص كود الماك (حزمة Swift) وWindows (Hyper-V) على أجهزة GitHub الحقيقية | 8 |
| `apps/desktop/electron.vite.config.ts` | إضافة `@labib/avatar` إلى قائمة الحزم التي تُضمَّن في حزمة العملية الرئيسية؛ وإضافة `@labib/wiring` إلى `exclude` في `externalizeDepsPlugin` (وبطاقات البوت: `@labib/genui` في `exclude` أيضًا، وإلا حمّل التطبيق المحزوم مصدره TypeScript فتعطّل عند البدء) | الحزمة بصيغة TypeScript، والبروتوكول (وهو مضمَّن) يستوردها لقراءة `avatarStyle`؛ كود TypeScript من مساحة العمل يُضمَّن في حزمة العملية الرئيسية كبقية الحزم | 2، 4 |
| `packages/protocol/package.json` | إضافة الاعتماد `@labib/avatar` | قراءة `avatarStyle` بقواعد حزمة الأفاتار (`@labib/avatar/style`) | 2 |
| `packages/protocol/src/entities.ts` | (و#9: حقل اختياري `signIn` في جزء `system`) حقل اختياري `avatarStyle` في `BotSchema` (يُقرأ بقراءة `lenient`: ما كسر القواعد يُتجاهل) (وبطاقات البوت: جزء `component` في `PartSchema`) | وجه البوت المحفوظ | 2 |
| `packages/protocol/src/groups.ts` | حقل اختياري `hopsMax` في `GroupSchema`، والثابت `GROUP_HOPS_LIMIT` (50) | حدّ رسائل البوتات لكل غرفة بدل الحد العام الوحيد (الكتالوج فيه `hops` لكل فريق) | 3 |
| `packages/protocol/src/wire.ts` | `avatarStyle` في `bots.create` (و`bots.update` تأخذه من `BotSchema`)، و`hopsMax` في `groups.create` و`groups.update` (0 يعيد الحد العام)؛ وطريقة واحدة جديدة `agent.office` (أدوات مدير المكتب كلها تمر بها) (وبطاقات البوت: الطريقتان `agent.ui` و`chat.ui`) | تمرير الوجه وحد الرسائل عبر البوابة؛ بدونها لا يستطيع خادم MCP الخاص بالمدير الكلام مع النواة | 2، 3، 4 |
| `apps/desktop/src/main/core/services/bots.ts` | سطران في `create` و`update`: حفظ `avatarStyle` وإبقاء الوجه القديم إذا رُفض الجديد (معالج إنشاء البوت: في `renderIntroPrompt`: إن كتب المستخدم تعليمات البوت عند إنشائه يقرؤها أولًا ويضيف إليها ولا يكتب فوقها) | حفظ وجه البوت في النواة (معالج إنشاء البوت: ترحيب البوت الجديد كان يستبدل التعليمات التي كتبها المستخدم في المعالج) | 2، معالج |
| `apps/desktop/src/main/core/services/groups.ts` | قراءة `hopsMax` في `create` و`update`، وتطبيقه في `post` بدل الحد العام عند وجوده | حد الرسائل لكل غرفة | 3 |
| `apps/desktop/src/main/core/services/telegramRunner.ts` | صورة الملف الشخصي من `telegramPhoto` (وجه لبيب) بدل `botAvatarSvg` (روبوت AppuBot) (وبطاقات البوت: نص البطاقة يُرسل مع الرد) | العلامة التجارية لروبوت AppuBot لا تظهر في لبيب | 2 |
| `apps/desktop/src/main/core/services/agentCursor.ts` | يمرّر وجه لبيب (`styleSvg(avatarForBot(bot))`) إلى المؤشر، ونمط الوجه جزء من مفتاح الرسم | العلامة التجارية: لا وجه روبوت AppuBot في مؤشر التحكم | 2 |
| `apps/desktop/src/renderer/src/features/cloud/screenSession.ts` | حقل `page` في `useCloudDesktop`، وسطر في `connect` يحفظ `pageUrl` | زر العرض عالي الدقة يحتاج الرابط | 6.3 |
| `apps/desktop/src/renderer/src/features/cloud/DesktopView.tsx` | زر "عرض عالي الدقة" بجانب ✕ (مكوّن `HdView` في آخر الملف) يفتح صفحة voxl في المتصفح؛ و✕ العارض صار `CloseButton` من `@labib/ui` (`onDark`) في الجهة البعيدة عن أزرار النافذة | طريق بث voxl إلى التطبيق؛ زر إغلاق واحد (أزرار النافذة كانت بجانبه) | 6.3، إغلاق |
| `apps/desktop/src/renderer/src/lib/links.ts` | حسابات AppuBot (X، المؤسس، مجموعة Telegram) فارغة، وروابط تطبيقي الجوال إلى موقع لبيب | لا روابط لحسابات AppuBot وتطبيقاته في لبيب | 1 |
| `apps/desktop/src/renderer/src/features/settings/sections/About.tsx` | صف X يظهر فقط إن وُجد حساب، بلا سطر صانع AppuBot | نفس السبب | 1 |
| `apps/desktop/src/renderer/src/features/onboarding/Onboarding.tsx` | خطوة "تابعنا على X" تُتخطى ما دام لا حساب | نفس السبب | 1 |
| `apps/desktop/src/main/electron/agentCursorPage.ts` | `cursorLook` يرسم الوجه المُمرَّر بدل الروبوت (ويبقى الروبوت احتياطًا إن لم يُمرَّر وجه) | نفس السبب | 2 |
| `apps/desktop/src/main/core/services/channels.test.ts` | تحديث توقعات صورة Telegram إلى وجه لبيب، وإضافة اختبار لوجه محدد | السلوك تغيّر عن قصد | 2 |
| `apps/desktop/src/main/core/services/labib.test.ts` | ملف جديد: اختبارات `avatarStyle` و`hopsMax` في النواة (معالج إنشاء البوت: اختبار أن تعليمات البوت ومهاراته تصل إلى CLAUDE.md وAGENTS.md و`.claude/skills`، وأن الترحيب يبقي التعليمات) | تغطية تعديلاتنا في النواة (معالج إنشاء البوت: تغطية المعالج في النواة) | 2، 3، معالج |
| `apps/desktop/src/renderer/src/components/ui/BotAvatar.tsx` | استُبدل بسطر إعادة تصدير من `@labib/ui/BotAvatar` | نقطة الربط الوحيدة للأفاتار (نحو 30 مستخدمًا)، وروبوت AppuBot (جسم بقناع) علامة تجارية لا تظهر | 2 |
| `apps/desktop/src/renderer/src/features/bots/BotHero.tsx` | منتقي الشكل (`CharacterPicker`) استُبدل بـ `FacePicker` من `@labib/ui`، والحلقة دائرية | منتقي وجوه لبيب | 2 |
| `apps/desktop/src/renderer/src/features/bots/NewBotDialog.tsx` | الأشكال والألوان وتبويبا "Generate" و"Image" استُبدلت بـ `FacePicker` ووجه مُنتقى، ويُرسَل `avatarStyle` مع `bots.create` (معالج إنشاء البوت: صار إطارًا لمعالج `@labib/ui/BotWizard` بأربع خطوات (الاسم والشكل، التعليمات، المهارات، المراجعة)، ومع `botId` يعدّل بوتًا قائمًا) (والمتجر: مع `preset` يبدأ المعالج من وكيل الكتالوج: اسمه ووجهه وتعليماته ومهاراته، ويُرسل `job`) | بوت جديد بوجه لبيب (تبويبا التوليد والصورة يرسمان شخصيات بقناع الروبوت) (معالج إنشاء البوت: طلب المالك (2026-11-30): تعليمات ومهارات لكل بوت، مكتوبة أو مرفوعة، كمعالج) (زر إغلاق واحد: حُذف "إلغاء" من ذيل المعالج، يبقى ✕ وEsc) | 2، معالج، إغلاق، المتجر |
| `apps/desktop/src/renderer/src/components/layout/Sidebar.tsx` | زر "وظّف فريقًا" بجانب زر +، واستيراد `@labib/ui/hire` وجسر البوابة `hireBridge` (معالج إنشاء البوت: عنصر "عدّل البوت…" في قائمة البوت يفتح المعالج عليه) (والمتجر: `hireBridge` مُصدَّر ليوظّف المتجر الفريق بالجسر نفسه، وتلميح الزر السفلي «المتجر») | مدخل معرض الفرق من الشريط الجانبي (معالج إنشاء البوت: تعديل البوت يصل إلى خطوتي التعليمات والمهارات نفسيهما) | 3، معالج |
| `apps/desktop/src/renderer/src/lib/store.ts` | حقل اختياري `botId` في نافذة `new-bot` (والمتجر: `preset` في نافذة `new-bot`، والقيمتان `agents` و`skills` في `AppsView`) | المعالج نفسه يعدّل بوتًا قائمًا | معالج |
| `apps/desktop/src/renderer/src/components/layout/ModalHost.tsx` | يمرّر `botId` إلى `NewBotDialog` (والمتجر: يمرّر `preset` أيضًا) | نفس السبب | معالج |
| `apps/desktop/src/renderer/src/features/bots/BotPanel.tsx` | صف "عدّل خطوة بخطوة" في التفاصيل يفتح المعالج على البوت (و`useT` لنصّه) | تعديل البوت يصل إلى خطوتي التعليمات والمهارات من لوحته | معالج |
| `apps/desktop/src/main/core/context.ts` | واجهة `OfficeHost`، و`CoreDeps.office`، و`Services.office` (ثلاثة مواضع، كلها اختيارية)؛ وواجهة `GatewayEdge` وحقل `CoreDeps.edge` (نحو عشرة أسطر، مع `// LABIB:`)؛ و`CorePaths.agentDir` و`agentDirOf()` و`CoreDeps.agentOwn` (ب.4) (وبطاقات البوت: واجهة `GenuiHost` و`CoreDeps.genui` و`Services.genui`) | نقطة الربط: النواة تسأل المضيف ولا تستورد كود لبيب؛ تتيح لـ `apps/headless` أن يخدم `/control/*` للخادم الخلفي وقناة الشاشة على منفذ البوابة نفسه قبل قواعد النظراء، بدون أن نعدّل البوابة أكثر؛ وعلى كمبيوتر لبيب تكون مجلدات الوكلاء خارج بيانات النواة، لأن الوكلاء يعملون بمستخدم لا يقرأ بياناتها | 4، 6، ب |
| `apps/desktop/src/main/core/app.ts` | سطر واحد في `start()` بعد `ensureDefault()`: `s.office = deps.office?.(ctx)` (وبطاقات البوت: سطر `s.genui = deps.genui?.(ctx)`) | إنشاء بوت المدير بعد البوت الافتراضي، فلا يحل محله | 4 |
| `apps/desktop/src/main/core/handlers.ts` | (و#14: سطر `cloudAccount.pairPhone`) ثلاثة مواضع: `agent.office` في `AGENT_ALLOWED`، ومعالجها (**التحقق في النواة من معرّف البوت المتصل**، ويُسجَّل الرفض)، ورفض `bots.delete` لبوت المدير (و#20: سطر `cloudAccount.forgetLink`) (وبطاقات البوت: `agent.ui` في `AGENT_ALLOWED` و`chat.ui` في `LIMITED_ALLOWED` ومعالجاهما) | التحقق من الصلاحية في الكود لا في التعليمات؛ والبوت المدمج لا يُحذف (و#20 (اختبار 2026-11-28، جدول مشاكل جداول 1171)) | 4 |
| `apps/desktop/src/main/core/services/chat.ts` | (و#9، 2026-11-28: فشل الدخول يُكتب بوضوح مع `signIn` في الجزء) سطر واحد في `openSession`: إضافة خادم MCP الخاص بالمدير إلى `mcpServers` لجلساته وحدها؛ وإغلاق جلسات الوكلاء الخاملة بعد 5 دقائق (`SESSION_IDLE_MS`) وحدّ أقصى لجلسات سطح المكتب الخاملة (`DESKTOP_MAX_LIVE_SESSIONS`) (وبطاقات البوت: سطران في `buildBlocks` يضيفان ما غيّره المستخدم في البطاقات إلى رسالة البوت التالية) | أدوات المدير لا تُعرض إلا له؛ وخفض استهلاك الذاكرة في وضع السكون | 4، أداء |
| `apps/desktop/src/main/index.ts` | سطران: استيراد `labibMainOverrides` من `@labib/wiring/main` ونشره في `createCore`؛ و`safeUpdater`: خطأ في بناء المحدِّث لا يوقف تشغيل التطبيق؛ و`excludeReportNetwork()` عند البدء (#16)؛ وحصر التحميل المبكر لـ Cua على macOS وربط `session-end` بـ `onWindowCreated` | نقطة الربط الوحيدة في العملية الرئيسية (القسم 8.4)؛ وخفض استهلاك الذاكرة في وضع السكون | 4، 10، أداء |
| `apps/desktop/src/renderer/src/dev/mockHandlers.ts` | سطر واحد: `'agent.office'` في معالجات المعاينة (جدول `Handlers` شامل لكل طريقة) (وبطاقات البوت: معالجا `agent.ui` و`chat.ui` في المعاينة) | تعريف الطريقة الجديدة في البروتوكول يفرض ردًا في كل جدول معالجات | 4 |
| `apps/desktop/electron-builder.yml` | عنصر في `extraResources` لملف `office-mcp.mjs`، وفي `linux.extraResources` لمجلد `labib/vmd/dist/lib/labib` (الكمبيوتر المحلي)؛ واعتمادات `.deb` لما يحمّله Electron (`libasound2 | libasound2t64`، `libgbm1`، `libdrm2`) | شحن خادم أدوات المدير مع التطبيق بجانب `bridge.mjs` | 4 |
| `apps/desktop/src/main/core/gateway.ts` | في `listen`: سطران يستدعيان `deps.edge` قبل المعالج الأصلي (طلبات وترقيات)، وفي `hostAllowed` نطاقا `*.sandbox.cranl.net` و`*.c.labib.bot` | الجهاز السحابي على CranL أو على مضيفي لبيب، وليس agent37.app، فكان يرفض اسمه (`Host`) | 6 |
| `packages/client/src/connect.ts` | في `isCloudUrl` نطاقا `*.sandbox.cranl.net` و`*.c.labib.bot` | لتعامل التطبيق مع جهاز لبيب كجهاز سحابي (مهلات الإيقاظ، قناة `/secure`) | 6 |
| `packages/protocol/src/cloud.ts` | (و#14: `cloudAccount.pairPhone`) إضافة القيمة `sa` إلى `CloudRegion`؛ وحقل اختياري `pageUrl` في `CloudDesktopLinkSchema` (رابط العرض عالي الدقة، voxl) (و#20: `devices` في نبضة الحاسوب، و`keep` في طلب الاقتران، و`cloudAccount.forgetLink`) | منطقة الرياض (`riyadh-1`)، والخادم الخلفي يجيب بها (و#20 (اختبار 2026-11-28، جدول مشاكل جداول 1171)) | 6، 6.3 |
| `apps/desktop/src/main/core/services/acpRegistry.ts` | مجلد `agents` تحت `agentDirOf(paths)` بدل `paths.dataDir` | ب.4: الوكلاء يعملون بمستخدم `labib` ولا يدخلون مجلد بيانات النواة؛ على سطح المكتب `agentDir` غير مضبوط فلا يتغير شيء | ب |
| `apps/desktop/src/main/core/services/characters.ts` | مجلد `character-studio` تحت `agentDirOf(paths)` بدل `paths.dataDir` | ب.4: الوكلاء يعملون بمستخدم `labib` ولا يدخلون مجلد بيانات النواة؛ على سطح المكتب `agentDir` غير مضبوط فلا يتغير شيء | ب |
| `apps/desktop/src/main/core/services/freeAgent.ts` | مجلد `free-agent` تحت `agentDirOf(paths)` بدل `paths.dataDir` | ب.4: الوكلاء يعملون بمستخدم `labib` ولا يدخلون مجلد بيانات النواة؛ على سطح المكتب `agentDir` غير مضبوط فلا يتغير شيء | ب |
| `apps/desktop/src/main/core/services/limits.ts` | مجلد `agent-probe` تحت `agentDirOf(paths)` بدل `paths.dataDir` | ب.4: الوكلاء يعملون بمستخدم `labib` ولا يدخلون مجلد بيانات النواة؛ على سطح المكتب `agentDir` غير مضبوط فلا يتغير شيء | ب |
| `apps/desktop/src/main/core/services/voice.ts` | مجلد `voice-models` تحت `agentDirOf(paths)` بدل `paths.dataDir` | ب.4: الوكلاء يعملون بمستخدم `labib` ولا يدخلون مجلد بيانات النواة؛ على سطح المكتب `agentDir` غير مضبوط فلا يتغير شيء | ب |
| `apps/desktop/src/main/core/services/storage.ts` | قياس `voice-models` و`agents` تحت `agentDirOf(paths)` بدل `paths.dataDir` | ب.4: الوكلاء يعملون بمستخدم `labib` ولا يدخلون مجلد بيانات النواة؛ على سطح المكتب `agentDir` غير مضبوط فلا يتغير شيء | ب |
| `apps/desktop/src/main/core/services/providers.ts` | مجلدا `agents` و`agent-probe` وبيوت الملفات الشخصية تحت `agentDirOf(paths)`، و`agentOwn` للبيت الجديد؛ وحصر `warmChoices()` في المزوّدين المستخدَمين لدى البوتات ورفع `CHOICES_TTL_MS` إلى 7 أيام | ب.4: مجلدات الوكلاء خارج بيانات النواة؛ ومنع إطلاق وكلاء غير مستخدَمين عند التشغيل | ب، أداء |
| `apps/desktop/src/main/core/services/credit.ts` | بيت ملف AppuBot AI تحت `agentDirOf(paths)`، و`agentOwn` له | ب.4: مجلدات الوكلاء خارج بيانات النواة، وما تنشئه النواة لهم بصلاحية 0700/0600 يملكه مستخدمهم وإلا لم يفتحوه | ب |
| `apps/desktop/src/main/core/services/deviceLogin.ts` | ملتقط روابط الدخول `login-links` تحت `agentDirOf(paths)`، و`agentOwn` للمجلد والسكربت وملف الروابط | ب.4: مجلدات الوكلاء خارج بيانات النواة، وما تنشئه النواة لهم بصلاحية 0700/0600 يملكه مستخدمهم وإلا لم يفتحوه | ب |
| `apps/desktop/src/main/core/services/logins.ts` | بيوت أعضاء الفريق تحت `agentDir` عند ضبطه (مفاتيحهم تبقى عند النواة)، و`agentOwn` للبيت | ب.4: مجلدات الوكلاء خارج بيانات النواة، وما تنشئه النواة لهم بصلاحية 0700/0600 يملكه مستخدمهم وإلا لم يفتحوه | ب |
| `apps/desktop/src/renderer/index.html` | `connect-src` يضيف `wss://*.c.labib.bot` و`wss://*.sandbox.cranl.net` (والمتجر: `https://raw.githubusercontent.com` في `connect-src` لقراءة SKILL.md من رابط GitHub) | كمبيوترات لبيب السحابية على هذين النطاقين؛ بدونهما يحجب المتصفح الاتصال فلا ينتقل بوت ولا تفتح محادثة | ب |
| `apps/desktop/src/renderer/src/features/cloud/cloudClient.ts` | `connected()` يذكر آخر خطأ اتصال بدل "didn’t wake up" حين يتكرر الفشل (و#20: إعادة اقتران هذا الجهاز مرة واحدة حين يرفضه الحاسوب السحابي بوصفه ملغى) | رسالة صادقة: الاتصال المحجوب ليس جهازًا نائمًا (و#20 (اختبار 2026-11-28، جدول مشاكل جداول 1171)) | ب |
| `apps/desktop/src/renderer/src/features/settings/sections/Billing.tsx` | جملة الدفع: صفحة لبيب للفوترة بدل "Dodo Payments" | الدفع في لبيب عبر صفحته على خادمه | ب |
| `apps/desktop/src/main/core/services/chat.signIn.test.ts` | ملف اختبار جديد | #9: فشل الدخول يُكتب بوضوح ويُعلَّم (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/main/core/services/cloudAccount.ts` | `pairPhone`: رابط اقتران لهاتف مع الكمبيوتر السحابي، وسطرا استيراد (و#20: `keep` في `pairPhone`، و`forgetLink`) | #14: هاتف لبيب لا يسجّل الدخول بالحساب، فيقترن بالسحابة عبر QR من سطح المكتب (اختبار 2026-11-28، جدول مشاكل جداول 1171) (و#20 (اختبار 2026-11-28، جدول مشاكل جداول 1171)) | ب |
| `apps/desktop/src/main/core/services/cloudAccount.test.ts` | اختبار `pairPhone`، وتجاهل اقترانات `ph_` في اختبار المعرّف الثابت (و#20: اختبار `keep` و`forgetLink`) | #14 (اختبار 2026-11-28، جدول مشاكل جداول 1171) (و#20 (اختبار 2026-11-28، جدول مشاكل جداول 1171)) | ب |
| `apps/desktop/src/main/core/services/phonePairing.ts` | ملف جديد: بناء رابط `labib://pair` للهاتف مع السحابة | #14 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/main/core/services/connect.ts` | PING كل 10 ثوانٍ، وتجاهل التأخر الناتج عن انشغال التطبيق، وتسجيل سبب الإغلاق | #15: انقطاع الاتصال عبر الوسيط كل 30 إلى 60 ثانية (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/main/core/services/connect.test.ts` | اختباران للسلوك السابق | #15 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/main/core/services/connectPhone.ts` | سطر «dropping a phone (did not sign in)» يذكر ما فعله الهاتف: لا شيء بعد READY، أو آخر طلب وجوابه، أو إغلاق البوابة لمقبسه (بلا استعلام الرابط) | #19: هاتف لا يتصل بالكمبيوتر السحابي والسجل لا يفرّق بين رفض الاقتران ورمز مرفوض وهاتف صامت (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/main/core/services/connect.drop.test.ts` | ملف اختبار جديد | #19 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/main/core/services/nativeInstall.ts` | `muslLinux()` يسأل تقرير Node مرة واحدة وبلا جزئه الشبكي (`excludeReportNetwork`) | #16: تجمّد التطبيق دقائق بعد كل تشغيل: التقرير يبحث عكسيًا في DNS عن عنوان كل اتصال مفتوح على الخيط الرئيسي (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/main/core/services/nativeInstall.musl.test.ts` | ملف جديد: اختبار السلوك السابق | #16 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/main/core/services/cuaBackend.ts` | `list_apps` يُكتب من النتيجة المنظَّمة لـ Cua (`formatAppList`) ويحترم `running_only` | #21: نص Cua يذكر البرامج المشغَّلة فقط، فالبوت لا يرى المتصفح المثبَّت (Chromium على الكمبيوتر السحابي) ويستسلم (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/main/core/services/computerHelpers.ts` | `formatAppList`: المشغَّلة ثم المثبَّتة مع مسار تشغيلها | #21 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/main/core/services/computer.cua.test.ts` | اختبار السلوك السابق | #21 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `packages/mcp-bridge/src/tools.ts` | `computer_list_apps`: `running_only` افتراضيًا false، ووصف يقول ما يُمرَّر لـ open_app | #21 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/dev/mockCloud.ts` | معالج وهمي لـ`cloudAccount.pairPhone` (و#20: معالج وهمي لـ`cloudAccount.forgetLink`) | قائمة المعالجات المكتوبة تتطلبه (#14) (اختبار 2026-11-28، جدول مشاكل جداول 1171) (و#20 (اختبار 2026-11-28، جدول مشاكل جداول 1171)) | ب |
| `apps/desktop/src/renderer/src/features/chat/Composer.tsx` | `dir` لمربع الكتابة من نصه | #8: اتجاه العربي (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/features/chat/FailureCard.tsx` | "Sign in to <agent> on <computer>" مع زر تسجيل الدخول، بالعربية والإنجليزية | #9 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/features/chat/Markdown.tsx` | `dir` لكل كتلة من نصها، والكود دائمًا من اليسار | #8 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/features/chat/failureCardSignIn.test.ts` | ملف اختبار جديد | #9 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/features/chat/markdownDirection.test.ts` | ملف اختبار جديد | #8 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/features/onboarding/PairStep.tsx` | نص الوصول للسحابة، وبلا أرقام في حالة السحابة | #14 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/features/settings/PairDialog.tsx` | QR للسحابة بدل "سجّل الدخول على الهاتف"، و"this computer" بدل "this Mac" | #13 و#14 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/features/settings/PairingView.tsx` | فرع السحابة في `usePairingSession`، ونسخ الرابط | #14 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/features/settings/cloudPhonePairing.ts` | ملف جديد: جلسة اقتران الهاتف مع السحابة | #14 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/features/settings/cloudPhonePairing.test.ts` | ملف اختبار جديد | #14 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/features/settings/sections/Devices.tsx` | نصوص السحابة، وزر الاقتران في الحالة الفارغة | #14 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/index.css` | خصائص منطقية وtext-align: start لكتل markdown، والكود من اليسار دائمًا | #8 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `packages/chat-core/src/index.ts` | تصدير `firstStrongDir` | #8 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `packages/chat-core/src/textDirection.ts` | ملف جديد: `firstStrongDir` (أول حرف قوي) | #8 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `packages/chat-core/src/textDirection.test.ts` | ملف اختبار جديد | #8 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `packages/chat-core/src/turnFailure.ts` | `signInNeeded` | #9 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `packages/chat-core/src/turnFailure.test.ts` | حالات `signInNeeded` | #9 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/main/core/services/devices.ts` | `reportedToBackend`: هوية كل جهاز مقترن ووقت آخر ظهور له (بلا رموز) لنبضة الحاسوب | #20 (اختبار 2026-11-28، جدول مشاكل جداول 1171): الخادم يحتفظ بصفوف الاقتران بحسب ما يبلّغه الحاسوب، فلا يُطرد جهاز مستخدم | ب |
| `apps/desktop/src/renderer/src/features/cloud/cloudAccount.ts` | `forgetCloudLink`: نسيان رابط هذا الجهاز بالحاسوب السحابي | #20 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/lib/gateway.ts` | حقل اختياري `refusal` في `GatewayLike` | #20 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/features/cloud/cloudClient.revoked.test.ts` | ملف اختبار جديد: إعادة الاقتران مرة واحدة عند الرفض بوصفه ملغى | #20 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `packages/client/src/cloudApi.ts` | وسيط `keep` في `pair` | #20 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `packages/client/src/gatewayClient.ts` | `refusal`: التمييز بين جهاز أسقطه الحاسوب (`revoked`) وأي رفض آخر | #20 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `packages/client/src/refusal.test.ts` | ملف اختبار جديد | #20 (اختبار 2026-11-28، جدول مشاكل جداول 1171) | ب |
| `apps/desktop/src/renderer/src/components/ui/chiefBadge.test.ts` | حُذف | يختبر شارة "الرئيس" على روبوت AppuBot، ووجوه لبيب لا روبوت فيها ولا شارة (`BotAvatar` لبيب يقبل الخاصية `chief` ويتجاهلها) | دمج v2026.1128.4 |
| `apps/desktop/src/renderer/src/features/settings/PhoneApps.tsx` | نافذة "Get Labib for mobile" لا تعرض شارتي App Store وGoogle Play ما دام `PHONE_IN_STORES` (في `links.ts`) خطأ: الرمز وحده، إلى موقع لبيب | تطبيق لبيب للجوال ليس في المتجرين بعد، فالشارتان كانتا ستفتحان الموقع (قرار عزيز 2026-11-28) | دمج v2026.1128.4 |
| `apps/desktop/src/renderer/src/components/layout/accountMenuRows.test.ts` | يختبر أن النافذة بلا شارتي المتجرين، وأن رمزها إلى موقع لبيب | السبب نفسه | دمج v2026.1128.4 |
| `apps/desktop/src/renderer/src/components/layout/sidebarFoot.test.ts` | الشريط العلوي فيه ثلاثة أزرار لا اثنان: البحث و+ و"وظّف فريقًا" (والمتجر: الزر السفلي اسمه «Marketplace»، والاختبار يحمّل نصوص لبيب) | زر لبيب بجانب + | دمج v2026.1128.4 |
| `apps/desktop/src/main/core/services/bridgeEnv.ts` | `defaultBridgeLauncher()` يفضّل `node` النظام (≥ 20) بدل تشغيل ثنائي Electron بوضع `ELECTRON_RUN_AS_NODE=1` عند توفره | تقليل ذاكرة عمليات جسر MCP | أداء |
| `apps/desktop/src/main/core/services/bridgeEnv.test.ts` | ملف اختبار جديد لاختيار مشغّل جسر MCP | تغطية تحسين ذاكرة الجسر | أداء |
| `apps/desktop/src/main/core/services/chat.idle.test.ts` | ملف اختبار جديد لإغلاق الجلسات الخاملة وحدّ سطح المكتب | تغطية إغلاق الوكلاء الخاملين | أداء |
| `apps/desktop/src/main/core/services/composio.ts` | تحميل كسول لـ `composioDirectory.json` عند أول استخدام | عدم قراءة 2046 تطبيقًا في الذاكرة عند البدء | أداء |
| `apps/desktop/src/main/core/services/composio.cloud.test.ts` | تحديث لاختبار التحميل الكسول للدليل | مواءمة الاختبار مع التحميل الكسول | أداء |
| `apps/desktop/src/main/core/services/composio.lazy.test.ts` | ملف اختبار جديد للتحميل الكسول لدليل التطبيقات | تغطية التحميل الكسول | أداء |
| `apps/desktop/src/main/core/services/computer.ts` | تأجيل تحميل مشغّل Cua على Linux وWindows إلى أول استخدام فعلي | توفير ~20 MB من ذاكرة العملية الرئيسية في وضع السكون | أداء |
| `apps/desktop/src/main/core/services/computer.start.test.ts` | اختبار التحميل الكسول لمشغّل Cua على Linux/Windows | تغطية التأجيل | أداء |
| `apps/desktop/src/main/core/services/providers.test.ts` | اختبار حصر `warmChoices` في مزوّدي البوتات | تغطية تقليل استهلاك البدء | أداء |
| `apps/desktop/src/main/core/services/voiceEngine.ts` | تقصير مهلة سكون عمليات الصوت (`IDLE_MS`) إلى 30 ثانية | تحرير ذاكرة نماذج الصوت أسرع بعد الإملاء/القراءة | أداء |
| `apps/desktop/src/main/core/services/voiceEngine.test.ts` | اختبار مهلة السكون الجديدة | تغطية التعديل | أداء |
| `apps/desktop/src/main/electron/supportChat.ts` | إغلاق `WebContentsView` للدعم بعد 5 دقائق من إخفائه (`SUPPORT_IDLE_MS`) | تحرير عملية Chromium المخفية للدعم | أداء |
| `apps/desktop/src/main/electron/supportChat.test.ts` | ملف اختبار جديد لإغلاق عرض الدعم الخامل | تغطية التعديل | أداء |
| `apps/desktop/src/main/electron/window.ts` | تدمير النافذة الرئيسية بعد دقيقتين من إخفائها في شريط المهام (`HIDE_SUSPEND_MS`) وإعادة إنشائها عند الفتح | توفير ذاكرة Chromium (renderer + GPU) في وضع السكون | أداء |
| `apps/desktop/src/main/electron/window.suspend.test.ts` | ملف اختبار جديد لتعليق النافذة المخفية وإعادة إنشائها | تغطية التعديل | أداء |
| `apps/desktop/src/renderer/src/features/voice/silero.ts` | تحرير جلسة ONNX/WASM لـ Silero VAD (`releaseVad` / `scheduleReleaseVad`) وإفراغ مخزن WASM بعد التهيئة | تحرير ذاكرة VAD بعد انتهاء المكالمة الصوتية | أداء |
| `apps/desktop/src/renderer/src/features/voice/silero.test.ts` | ملف اختبار جديد لدورة حياة وتحرير Silero VAD | تغطية التعديل | أداء |
| `apps/desktop/src/renderer/src/features/voice/useVoiceConversation.ts` | جدولة تحرير Silero VAD عند إنهاء المحادثة الصوتية | تحرير ذاكرة الواجهة بعد الصوت | أداء |
| `apps/desktop/src/renderer/src/features/chat/CardPart.tsx` | ملف جديد: يرسم جزء `component` بمكوّن `ComponentCard` من `@labib/ui/genui` ويرسل نقرات المستخدم بـ `chat.ui` | بطاقات البوت في المحادثة (`show_component`) | ميزات |
| `apps/desktop/src/renderer/src/features/chat/AgentTurn.tsx` | حالة `component` في `Block`، و`threadId` و`messageId` في `Ctx` | رسم بطاقات البوت في الرد | ميزات |
| `packages/chat-core/src/conversation.ts` | حالة `component` في `transcriptText`: عنوان البطاقة ونصها | البوتات الأخرى تقرأ البطاقة كتابةً | ميزات |
| `packages/chat-core/src/suggestions.ts` | `component` في `SHOWS` | رد فيه بطاقة ليس ردًا قصيرًا | ميزات |
| `packages/mcp-bridge/src/bridge.ts` | تسجيل أدوات البطاقات (`registerGenuiTools`) باستدعاء واحد لـ `agent.ui` | أدوات `show_component` و`update_component` و`read_component` | ميزات |
| `packages/mcp-bridge/package.json` | الاعتماد `@labib/genui` | نفس السبب | ميزات |
| `apps/desktop/src/renderer/src/dev/MockGateway.ts` | فتح محادثة البطاقات مع `?thread=cards`، والمكالمة مع `?call=` (`mockCall.ts`) | عرض البطاقات ولوحة المكالمة في المعاينة | ميزات |
| `apps/desktop/src/renderer/src/dev/mockData.ts` | `cards` في خيارات المعاينة ومحادثتها | نفس السبب | ميزات |
| `apps/desktop/src/renderer/src/dev/mockIds.ts` | المعرّف `appuCards` | نفس السبب | ميزات |
| `apps/desktop/src/renderer/src/dev/mockMessages.ts` | رسائل محادثة البطاقات من `sampleCards()` | نفس السبب | ميزات |
| `packages/protocol/src/entities.ts` | حقل اختياري `learned` (`{ id, undone? }`) في جزء `system` | سطر «تعلّمتُ: …» الذي يكتبه التعلّم من المحادثات في المحادثة يعرف بنده، فتعرض الواجهة زر التراجع، ويقول بعد التراجع إنه أُلغي | ميزات |
| `packages/protocol/src/wire.ts` | `LearnedItemSchema` و`LearningStateSchema`، وثلاث طرق: `learning.get` و`learning.update` و`learning.undo` | المفتاح العام ومفتاح كل بوت للتعلّم من المحادثات، وقائمة ما تعلّمه البوت، والتراجع عن بند منها (`labib/packages/learning`) | ميزات |
| `apps/desktop/src/main/core/context.ts` | واجهة `LearningHost`، و`CoreDeps.learning`، و`Services.learning` (كلها اختيارية)، واستيراد `MethodParams` و`MethodResult` لها | نقطة الربط: النواة تسأل مضيف التعلّم (`@labib/learning` عبر `@labib/wiring/main`) ولا تستورد كوده؛ بدونه (الاختبارات، الكمبيوتر بلا واجهة) لا يتغير شيء | ميزات |
| `apps/desktop/src/main/core/app.ts` | سطر في `start()` بعد مدير المكتب: `s.learning = deps.learning?.(ctx)`، وسطر في `stop()`: `s.learning?.stop()` | المضيف يراقب المحادثات بعد أن تقوم الخدمات، ويوقف مؤقتاته عند الإغلاق | ميزات |
| `apps/desktop/src/main/core/handlers.ts` | معالجات `learning.get` و`learning.update` و`learning.undo`، ودالة `learningOf` التي ترفض بـ `unavailable` حين لا يوجد مضيف | الواجهة تقرأ المفاتيح وما تعلّمه البوت وتتراجع عنه؛ الأجهزة المحدودة لا تصل إليها | ميزات |
| `apps/desktop/src/renderer/src/dev/mockHandlers.ts` | ردود `learning.*` في المعاينة | جدول `Handlers` شامل لكل طريقة في البروتوكول | ميزات |
| `apps/desktop/src/renderer/src/features/chat/Notices.tsx` | ثلاثة أسطر استيراد وسطر في `Notice`: جزء `system` فيه `learned` يُرسم بـ `LearnedNotice` من `@labib/ui/learning` | سطر «تعلّمتُ: …» في المحادثة مع زر التراجع (التعلّم من المحادثات) | ميزات |
| `apps/desktop/src/renderer/src/features/memory/MemoryPanel.tsx` | سطر استيراد وسطر تحت محرّر الذاكرة: `LearnedList` من `@labib/ui/learning` (على هذا الكمبيوتر وحده) | ما تعلّمه البوت بنفسه، وكل بند منه قابل للإزالة، ومفتاح «التعلّم من المحادثات» للبوت، حيث تُعرض ذاكرته؛ وتُقرأ الذاكرة من جديد بعد درس أو تراجع | ميزات |
| `apps/desktop/src/renderer/src/features/settings/sections/Instructions.tsx` | ثلاثة أسطر استيراد وسطر بعد تعليمات كل البوتات: `LearningSwitch` من `@labib/ui/learning` | المفتاح العام للتعلّم من المحادثات لكل البوتات | ميزات |
| `packages/agent-runtime/src/types.ts` | حقل اختياري `trace` في `CreateSessionOptions` ونوع `AcpTrace` | المفتش (Inspector) للمطوّرين يرى رسائل ACP الخام لجلسة الوكيل كما تمر | ميزات |
| `packages/agent-runtime/src/process.ts` | `tapStream`: حين يُعطى `trace` تُعرض عليه كل رسالة JSON-RPC في الاتجاهين كما هي، وخطؤه لا يوقف الجلسة | السبب نفسه | ميزات |
| `packages/agent-runtime/src/trace.test.ts` | ملف اختبار جديد: النقرة ترى المصافحة والطلب وتحديثات الجلسة وطلب الإذن وجوابه وسبب التوقف | تغطية نقرة المفتش | ميزات |
| `packages/protocol/src/wire.ts` | `InspectorEventSchema` وطريقتان جديدتان `inspector.read` (مع انتظار المدخل التالي `waitMs`) و`inspector.set` | قراءة المفتش وتشغيله من نافذة الكمبيوتر | ميزات |
| `apps/desktop/src/main/core/context.ts` | واجهة `InspectorHost`، و`CoreDeps.inspector`، و`Services.inspector` (اختيارية) | نقطة الربط: النواة تسأل المفتش ولا تستورد كود لبيب | ميزات |
| `apps/desktop/src/main/core/app.ts` | سطر واحد قبل إنشاء وقت التشغيل: `s.inspector = deps.inspector?.(ctx)` | إنشاء المفتش قبل أن تبدأ أي جلسة | ميزات |
| `apps/desktop/src/main/core/handlers.ts` | رفض `inspector.*` في `checkRole` لكل من ليس نافذة الكمبيوتر نفسها (`owner` و`desktop`)، ومعالجا الطريقتين | المفتش للمطوّر على الكمبيوتر وحده: لا البوتات ولا الهواتف ولا هاتف مالك الكمبيوتر السحابي | ميزات |
| `apps/desktop/src/main/core/gateway.ts` | في `onReq`: نداءات دور `agent` تُعطى للمفتش (المعاملات، ثم الجواب أو الخطأ والمدة) | المفتش يرى نداءات جسر MCP للبوت | ميزات |
| `apps/desktop/src/main/core/services/chat.ts` | خمسة أسطر: نقرة ACP في خيارات الجلسة، وبدء الجلسة (المزوّد والنموذج والوضع وخوادم MCP)، وسبب إعادة التشغيل، والإغلاق للخمول، والإغلاق، والفشل | دورة حياة جلسة الوكيل في المفتش | ميزات |
| `apps/desktop/src/renderer/src/dev/mockHandlers.ts` | ردّا `inspector.read` و`inspector.set` في المعاينة | النوع يطلب كل الطرق | ميزات |
| `pnpm-lock.yaml` | مُولَّد: حزمة `labib/packages/inspector` | حزمة لبيب جديدة | ميزات |
| `apps/desktop/src/renderer/src/main.tsx` | استدعاء `connectInspector` من `@labib/ui/inspector` (عدا نافذة شريط الصوت): بوابة هذا الكمبيوتر نفسه، والمحادثة المعروضة | جسر لوحة المفتش، فلا يستورد كود لبيب ملفات واجهة AppuBot | ميزات |
| `apps/desktop/src/renderer/src/features/settings/sections/About.tsx` | مجموعة "للمطوّرين": مفتاح المفتش وزر فتحه (`useInspectorSetting`) | المفتش متوقف ما لم يُشغَّل من الإعدادات | ميزات |
| `packages/protocol/src/entities.ts` | جزء رسالة جديد `app` في آخر `PartSchema` (المعرّف `appId`، والموصل، والأداة، وعنوان `ui://`، ومدخل الأداة ونتيجتها، ونصها، و`prefersBorder`) | تطبيقات MCP (امتداد `io.modelcontextprotocol/ui`): واجهة أداة الموصل نفسها في المحادثة (`labib/packages/mcp-apps`) | ميزات |
| `packages/protocol/src/wire.ts` | أربع طرق جديدة في كتلة واحدة بعد `files.sendToDevices`: `mcpApps.view` و`mcpApps.call` و`mcpApps.message` و`mcpApps.permission` | ما يطلبه إطار التطبيق في النافذة من النواة: مكان تحميله، واستدعاء أدوات خادمه، والكتابة في المحادثة، وإذن الشخص | ميزات |
| `apps/desktop/src/main/core/context.ts` | واجهة `McpAppsHost`، و`CoreDeps.mcpApps`، و`Services.mcpApps` (اختيارية)، واستيراد النوع `MethodResult` | نقطة ربط تطبيقات MCP، كما `office` | ميزات |
| `apps/desktop/src/main/core/app.ts` | سطر واحد في `start()` بعد سطر المدير: `s.mcpApps = deps.mcpApps?.(ctx)` | إنشاء مضيف تطبيقات MCP قبل أن تخدم البوابة إطاراته | ميزات |
| `apps/desktop/src/main/core/handlers.ts` | معالجات الطرق الأربع `mcpApps.*` (ودالة `mcpApps()`)، ورفض `mcpApps.` للهاتف (`full`)، وتمرير `threadId` إلى `connectors.call` | تطبيقات MCP: إطار التطبيق في نافذة الكمبيوتر وحدها، وظهوره في محادثة البوت | ميزات |
| `apps/desktop/src/main/core/services/connectors.ts` | يعلن عميل MCP قدرة الامتداد (`capabilities.extensions`)، ويحفظ `_meta.ui` لكل أداة، ويُخفي عن الوكيل أداة لا يراها إلا التطبيق (`visibility: ["app"]`)، ويُظهر واجهة الأداة مع نتيجتها (`toolCall`)، وطريقتان جديدتان `readResource` و`appCall` (أدوات الخادم نفسه المرئية للتطبيق فقط) | تطبيقات MCP من الموصلات المخصصة | ميزات |
| `apps/desktop/src/main/core/services/connectors.apps.test.ts` | ملف اختبار جديد: إعلان القدرة، وإخفاء أدوات التطبيق، وجزء `app`، وسياسة CSP للإطار، وبوابة الإذن | تغطية تطبيقات MCP من طرف إلى طرف | ميزات |
| `packages/chat-core/src/conversation.ts` | حالة `app` في `transcriptText`: سطر واحد باسم التطبيق ونص الأداة | البوتات الأخرى ونصوص المحادثة تقرأ التطبيق سطرًا عاديًا | ميزات |
| `apps/desktop/src/renderer/src/features/chat/AgentTurn.tsx` | استيرادان وحالة واحدة `case 'app'` في `Block` ترسم `McpAppCard` من `@labib/ui` | واجهة تطبيق الموصل في المحادثة، في إطار معزول | ميزات |
| `apps/desktop/src/renderer/src/features/chat/mcpAppsBridge.ts` | ملف جديد: `mcpAppsBridge` يعطي بطاقة التطبيق طرق `mcpApps.*` وعنوان البوابة والمتصفح وسمة المحادثة | بطاقة لبيب لا تستورد أجزاء النافذة، كما `HireBridge` | ميزات |
| `apps/desktop/src/renderer/src/dev/mockHandlers.ts` | معالجات وهمية للطرق الأربع `mcpApps.*` | المعاينة بلا موصلات: بطاقة التطبيق تعرض نص الأداة | ميزات |
| `packages/chat-core/src/suggestions.ts` | `'app'` في `SHOWS` | رد فيه تطبيق موصل ليس ردًا قصيرًا، كما الصفحة | ميزات |
| `packages/protocol/src/wire.ts` | طريقة جديدة `agent.web` (أدوات WebMCP الأربع كلها تمر بها، مثل `agent.office`) | WebMCP: بدونها لا يصل نداء البوت لأدوات صفحة الويب من جسر MCP إلى النواة | ميزات |
| `apps/desktop/src/main/core/context.ts` | واجهة `WebHost`، وحقل اختياري `CoreDeps.web` (مع `// LABIB:`) | نقطة الربط: النواة تسلّم النداء لمضيف لبيب (`labib/packages/webmcp`) ولا تستورد Electron ولا كود لبيب؛ و`apps/headless` لا يعطيه، فتقول الأداة إن صفحات الويب غير متاحة هناك | ميزات |
| `apps/desktop/src/main/core/handlers.ts` | ثلاثة مواضع: `agent.web` في `AGENT_ALLOWED`، ومعالجه (يصنع المضيف عند أول نداء، أو يرد بأن الميزة غير متاحة)، واستيراد النوع `WebHost` | لا يناديها إلا جلسة وكيل؛ والمضيف يتحقق من أن التبويب لمحادثة المتصل، ومن مدخلات الأداة، ومن موافقة المستخدم على الموقع | ميزات |
| `apps/desktop/src/renderer/src/dev/mockHandlers.ts` | سطر واحد: `'agent.web'` في معالجات المعاينة | جدول `Handlers` شامل لكل طريقة، فالطريقة الجديدة تفرض ردًا فيه | ميزات |
| `packages/mcp-bridge/src/bridge.ts` | سطر استيراد `addWebTools` من `@labib/webmcp/bridge`، وسطر يسجّل `web_open` و`web_tools` و`web_call` و`web_close` (إلا على كمبيوتر AppuBot Cloud، `APPUBOT_CLOUD=1`، إذ لا نافذة هناك) | أدوات البوت لصفحات الويب التي تقدّم أدوات (WebMCP)؛ تعريفها في حزمة لبيب، والجسر يرسل كل نداء إلى `agent.web` | ميزات |
| `packages/mcp-bridge/package.json` | الاعتماد `@labib/webmcp` | يُضمَّن تعريف أدوات WebMCP في `bridge.mjs` عند البناء | ميزات |
| `pnpm-lock.yaml` | مُولَّد: مدخلات `labib/packages/webmcp` واعتماده في `packages/mcp-bridge` و`labib/packages/wiring`؛ وأعاد pnpm معه ترتيب نسخ `@babel/*` (حذف نسخ مكررة) | يتغير كلما أضفنا حزمة. **عند التعارض:** خذ نسخة AppuBot ثم شغّل `pnpm install` | ميزات |
| `packages/protocol/src/wire.ts` | `ChatPlatformSchema` و`ChatChannelSchema`، والطرق `chatChannels.list` و`chatChannels.configure` و`chatChannels.remove` | قنوات المحادثة الأخرى (Slack وDiscord وWhatsApp وTeams، الحزمة `labib/packages/channels`): إعدادها من الواجهة، وبيانات الدخول لا تُقرأ أبدًا | ميزات |
| `apps/desktop/src/main/core/context.ts` | الواجهة `ChatChannelsHost`، و`CoreDeps.chatChannels` و`Services.chatChannels` | نقطة ربط قنوات المحادثة الأخرى، كما `office` | ميزات |
| `apps/desktop/src/main/core/app.ts` | سطر ينشئ `s.chatChannels` من `deps.chatChannels` بعد مدير المكتب | تقوم القنوات بعد خدمات النواة | ميزات |
| `apps/desktop/src/main/core/services/channels.ts` | تمرير `said` و`fileSent` و`voiceSent` و`start` و`stop` و`afterWake` و`listening` إلى `s.chatChannels` | القنوات الأخرى تبدأ وتتوقف مع Telegram (وتتوقف معه في "السحابة فقط")، وما يرسله البوت أثناء الدور يصلها فورًا | ميزات |
| `apps/desktop/src/main/core/gateway.ts` | المسار `/hooks/:platform/:id` (GET وPOST) على الكمبيوتر السحابي، و`CHAT_HOOKS_PATH` ضمن ما يصله الزائر العام | WhatsApp وTeams يسلّمان الرسائل إلى عنوان عام، وكل منصة تتحقق من توقيعها في حزمة لبيب | ميزات |
| `apps/desktop/src/main/core/handlers.ts` | معالجات `chatChannels.*` (أو `unavailable` بلا مضيف)، ومنع هاتف `full` من إرسال بيانات دخول قناة | بيانات الدخول تُكتب على الكمبيوتر نفسه فقط، كمفاتيح الوكلاء | ميزات |
| `apps/desktop/src/renderer/src/dev/mockHandlers.ts` | ردود `chatChannels.*` في المعاينة (في الذاكرة) | نوع `Handlers` يطلب كل الطرق | ميزات |
| `apps/desktop/src/renderer/src/features/settings/sections/Channels.tsx` | أقسام Slack وDiscord وWhatsApp وTeams تحت Telegram (`ChatChannelsSettings` من `@labib/ui`)، تُرسم بأجزاء الإعدادات نفسها (`LABIB_KIT`) | ربطها وفصلها من الإعدادات بجانب Telegram، والواجهة نفسها في حزمة لبيب | ميزات |
| `apps/desktop/src/renderer/src/features/voice/VoiceCards.tsx` | ملف جديد: `useOpenCards` (هل في المكالمة بطاقة مفتوحة، فلا يُنهيها Escape)؛ البطاقات نفسها تُرسم في لوحة المكالمة (`CallCanvas.tsx`) | لا يلزم إنهاء المكالمة للإجابة عن نموذج أو بطاقة | ميزات |
| `apps/desktop/src/renderer/src/features/voice/voiceCards.ts` | ملف جديد: `openCards` (البطاقات غير المجاب عنها في الأدوار الجارية) | نفس السبب | ميزات |
| `apps/desktop/src/renderer/src/features/voice/voiceCards.test.ts` | ملف اختبار جديد | نفس السبب | ميزات |
| `apps/desktop/src/renderer/src/features/voice/VoiceView.tsx` | الكرة في الأعلى صغيرةً بلون وجه الوكيل وعليها وجهه، وتحتها لوحة المكالمة (`CallCanvas`) بدل `VoiceCards`، و`threadId`، وEscape لا يُنهي المكالمة ما دامت بطاقة مفتوحة، وكلمات الشاشة بالعربية والإنجليزية (`labib.call.*`) | ما يبنيه الوكيل أثناء المكالمة (جدول، رسم، موافقة) يظهر تحت وجهه وهو يتكلم | ميزات |
| `apps/desktop/src/renderer/src/features/voice/CallCanvas.tsx` | ملف جديد: لوحة المكالمة: بطاقات الوكيل منذ بدء المكالمة بمكوّنات المحادثة نفسها (`CardPart` و`McpAppCard` و`PagePart` و`FormCard` و`QuestionCard`) ثم `ApprovalBar`، الأحدث يُمرَّر إليه، وحالة فارغة قبل أول بطاقة | نفس السبب | ميزات |
| `apps/desktop/src/renderer/src/features/voice/callCanvas.ts` | ملف جديد: `callCutoff` و`canvasItems` (بطاقات المكالمة، دالة صرفة) | نفس السبب | ميزات |
| `apps/desktop/src/renderer/src/features/voice/callCanvas.test.ts` | ملف اختبار جديد | نفس السبب | ميزات |
| `apps/desktop/src/renderer/src/features/voice/callFace.ts` | ملف جديد: وجه الوكيل في مكالمته ولونه (`faceOf` من `@labib/ui`) | الكرة بلون الوكيل الذي تكلمه | ميزات |
| `apps/desktop/src/renderer/src/features/voice/callFace.test.ts` | ملف اختبار جديد | نفس السبب | ميزات |
| `apps/desktop/src/renderer/src/dev/mockCall.ts` | ملف جديد للمعاينة: `?call=1` يفتح مكالمة، و`?call=cards` يبني فيها جدولًا ورسمًا وبطاقة موافقة | لقطات شاشة المكالمة ولوحتها | ميزات |
| `apps/desktop/src/renderer/src/features/voice/voiceOrb.test.ts` | حجم الكرة الجديد في أعلى المكالمة | الكرة صغيرة فوق لوحة البطاقات | ميزات |
| `apps/desktop/src/renderer/src/features/chat/ThreadView.tsx` | `VoiceView` يأخذ كل طلبات أذونات البوت (هذه المحادثة وغيرها) و`threadId` | الأذونات كلها في المكالمة | ميزات |
| `apps/desktop/src/renderer/src/features/voice/voiceRoute.ts` | `readingVoice`: الصوت المختار للحاسوب الذي يقرأ | المكالمة تقرأ بالصوت المختار: حين يقرأ هذا الجهاز عن حاسوب آخر كان يُرسل اسم صوت ذلك الحاسوب فيرجع إلى أول صوت | ميزات |
| `apps/desktop/src/renderer/src/features/voice/voiceRoute.test.ts` | اختبار `readingVoice` | نفس السبب | ميزات |
| `apps/desktop/src/renderer/src/features/voice/macVoice.ts` | `readThrough` يأخذ الصوت من `readingVoice` | نفس السبب | ميزات |
| `apps/desktop/src/renderer/src/features/voice/speech.ts` | `readThrough` يأخذ دالة الصوت المختار، و`enqueue` يقرأ بها | نفس السبب | ميزات |
| `packages/protocol/src/voiceModelFiles.ts` | ملف جديد: ملفات نماذج الصوت (روابطها المثبّتة وsha256 لكل ملف ومجلد كل نموذج) و`VOICE_STT_ENGINES` و`voiceTtsVoice`، منقولة كما هي من `voiceModels.ts` و`voiceEngine.ts` في سطح المكتب | ليحمّل الهاتف النماذج نفسها من الروابط نفسها إلى المجلدات نفسها ويشغّلها بالطريقة نفسها، دون نسخ القائمة | ميزات |
| `packages/protocol/src/index.ts` | تصدير `voiceModelFiles` | مشاركة قائمة ملفات النماذج بين سطح المكتب والهاتف | ميزات |
| `apps/desktop/src/main/core/services/voiceModels.ts` | `VOICE_MODEL_SPECS` و`specBytes` و`fileUrl` و`markerOf` تُستورد من البروتوكول وتُعاد تصديرها بالأسماء نفسها (التنزيل نفسه لم يتغيّر) | مشاركة قائمة ملفات النماذج مع الهاتف | ميزات |
| `apps/desktop/src/main/core/services/voiceEngine.ts` | `STT_ENGINES` و`ttsVoice` تُستوردان من البروتوكول وتُعاد تصديرهما بالأسماء نفسها | يشغّل الهاتف كل نموذج بالمحرّك والمتحدّث نفسيهما | ميزات |
| `apps/desktop/src/main/index.ts` | سطر `await labibBeforeStart(core)` قبل `core.start()` مباشرة، واستيراده مع `labibMainOverrides` من `@labib/wiring/main` | الراحة عند الخمول (`labib/packages/hibernate`): إن كان `labib-sleeper` يعمل يُطلب منه الخروج ويُنتظر تحرير منفذ البوابة قبل أن تأخذه، ثم تبدأ مراقبة الخمول؛ بعد ساعتين بلا نشاط يُغلق لبيب ويبقى البرنامج الصغير (بضعة ميغابايت بدل ~640) | أداء |
| `packages/protocol/src/entities.ts` | حقل `rest` في `SettingsSchema` (`enabled` افتراضيًا مفعّل، `afterMinutes` افتراضيًا 120)، والثابت `REST_AFTER_CHOICES` | إعداد "الراحة عند الخمول" لهذا الكمبيوتر، يقرؤه `labib/packages/hibernate` وتعرضه الإعدادات | أداء |
| `apps/desktop/src/renderer/src/features/settings/sections/General.tsx` | استيراد `RestGroup` من `@labib/ui/RestSetting` ومجموعة "الذاكرة" (`LabibRestGroup`) على Linux وحده، مرسومة بأجزاء صفحة الإعدادات نفسها | مفتاح "الراحة عند الخمول" ومدّته، بالعربية والإنجليزية | أداء |
| `packages/protocol/src/groups.ts` | حقل اختياري `folder` في `GroupSchema` | المجلد الذي يعمل فيه الفريق (معالج توظيف الفريق) | ميزات |
| `packages/protocol/src/wire.ts` | `folder` في `groups.create` (مسار كامل يُنشأ إن لم يوجد) و`groups.update` (الفارغ يعيد كل عضو إلى مجلده) | اختيار مجلد عمل الفريق من معالج التوظيف | ميزات |
| `apps/desktop/src/main/core/services/groups.ts` | قراءة `folder` في `create` و`update` (`roomFolder`)، وفتح خيط العضو في الغرفة بـ `cwd` هو مجلد الغرفة، وسطر في تمهيد رسالة الغرفة (`roomFolderNote`) يقول للعضو أين يعمل الفريق وأين ذاكرته ومهاراته | وكلاء الفريق يعملون فعلًا في المجلد الذي اختاره الشخص | ميزات |
| `apps/desktop/src/main/core/services/chat.ts` | شرط واحد في `openSession`: خيط يعمل في غير مجلد البوت يأخذ تعليمات البوت في أول رسالة (كما الوكلاء الذين لا يقرؤون CLAUDE.md) | الوكيل في مجلد الفريق يقرأ CLAUDE.md ذلك المجلد لا ملف البوت، فيبقى البوت بشخصيته ووظيفته | ميزات |
| `apps/desktop/src/main/core/services/labib.test.ts` | اختبارات `folder`: يُنشأ المجلد، ويعمل العضو فيه، ويصله تمهيد المجلد وتعليماته | تغطية تعديل المجلد في النواة | ميزات |
| `apps/desktop/src/renderer/src/components/layout/Sidebar.tsx` | أربعة حقول في `hireBridge`: `bots` و`homeDir` و`teamFolders` و`pickFolder` (منتقي المجلدات فقط حين يكون الكمبيوتر المعروض هو هذا) | معالج توظيف الفريق: إضافة وكلاء الشخص واستبدالهم، واختيار مجلد العمل | ميزات |
| `apps/desktop/src/renderer/src/components/layout/RightPanel.tsx` | ✕ لوحة البوت صار `CloseButton` من `@labib/ui` (`place="away"`) بدل `Button`، وEsc يغلقها والتركيز فيها (`useCloseOnEscape`) | طلب المالك (2026-11-30): "زرّا ✕ متجاوران": ✕ اللوحة كان بجانب ✕ النافذة الذي يرسمه النظام (`titleBarOverlay`) على Windows وLinux | إغلاق |
| `apps/desktop/src/renderer/src/components/ui/Dialog.tsx` | ✕ كل نافذة حوار صار `CloseButton` من `@labib/ui`، والنافذة تبتعد عن شريط أزرار النافذة أعلى الشاشة (`--lb-modal-gap`) | زر إغلاق واحد بالشكل نفسه في كل مكان، ولا يقع ✕ الحوار تحت أزرار النافذة أو بجانبها | إغلاق |
| `apps/desktop/src/renderer/src/features/settings/SettingsView.tsx` | ✕ الإعدادات صار `CloseButton` (في طرف البطاقة المنطقي `end-2.5` بدل `right-2.5`)، والبطاقة تبتعد عن شريط أزرار النافذة (`--lb-modal-gap`) | كان ✕ الإعدادات مخفيًا تحت أزرار النافذة في نافذة غير مكبّرة على Linux، وبالعربية كان فوق حقل البحث | إغلاق |
| `apps/desktop/src/renderer/src/features/cloud/CloudWelcome.tsx` | ✕ صار `CloseButton` (`place="corner"`) في الجهة البعيدة عن أزرار النافذة، والشعار يتأخر خطوة على Windows وLinux (`left-16`) | زر إغلاق واحد بعيد عن ✕ النافذة | إغلاق |
| `apps/desktop/src/renderer/src/features/promo/LaunchGiftDialog.tsx` | ✕ الشريط العلوي صار `CloseButton` (`place="away"`) | زر إغلاق واحد بعيد عن ✕ النافذة | إغلاق |
| `packages/protocol/src/entities.ts` | حقل اختياري `folder` في `BotSchema` (مسار كامل؛ غيابه: البوت يعمل في مجلده الخاص كما كان) | مجلد عمل الوكيل المنفرد، كمجلد الفريق | ميزات |
| `packages/protocol/src/wire.ts` | `folder` في `bots.create` (و`bots.update` تأخذه من `BotSchema`؛ الفارغ يعيده إلى مجلده الخاص) | اختيار مجلد عمل الوكيل من معالج إنشاء البوت وتعديله | ميزات |
| `apps/desktop/src/main/core/services/bots.ts` | `folder` في `create` و`update` (`workFolder`: مسار كامل يُنشأ إن لم يوجد، و`agentOwn` لما أُنشئ)، ونقل محادثات البوت الخاصة من المجلد القديم إلى الجديد، و`workFolderOf` وأربعة مواضع في `renderAgentInstructions` تذكر مجلد العمل ومكان الذاكرة والمهارات والوارد بمسارات كاملة (النص بلا مجلد لم يتغير حرفًا) | الوكيل المنفرد يعمل فعلًا في المجلد الذي اختاره الشخص، ويعرف أين ذاكرته ومهاراته | ميزات |
| `apps/desktop/src/main/core/services/threads.ts` | سطر في `create`: `cwd` هو `bot.folder` حين يكون للبوت مجلد عمل | محادثات البوت تعمل في مجلده | ميزات |
| `apps/desktop/src/main/core/services/groups.ts` | `roomFolderNote` يأخذ البوت، ولا يضيف سطر المجلد حين تعمل الغرفة في مجلد عمل البوت نفسه | غرفة بلا مجلد: يعمل العضو في مجلد عمله، وتعليماته تقول ذلك | ميزات |
| `apps/desktop/src/main/core/services/labib.test.ts` | اختبارات `Bot.folder`: يُنشأ المجلد، وتعمل المحادثات فيه، وتنتقل معه، والفارغ يعيدها، ونص التعليمات بلا مجلد كما هو | تغطية مجلد عمل الوكيل في النواة | ميزات |
| `apps/desktop/src/main/electron/ipc.ts` | `createDirectory` في `appubot:pickFiles` حين يُطلب مجلد | منتقي المجلدات في النظام يتيح إنشاء مجلد جديد (طلب المالك: يختار المجلد من الكمبيوتر نفسه) | ميزات |
| `apps/desktop/src/renderer/src/features/bots/NewBotDialog.tsx` | خطوة المجلد في المعالج: مجلد البوت في المسودة، ومكان المجلد الافتراضي (`~/Labib Agents/<الاسم>`)، و`pickFolder` (منتقي هذا الجهاز، لا حين يكون الكمبيوتر المعروض سحابيًا)، و`ownFolder` للتعديل | مجلد عمل الوكيل المنفرد يُختار عند إنشائه ويُغيَّر من تعديل البوت | ميزات |
| `apps/desktop/src/renderer/src/components/layout/Sidebar.tsx` | "افتح مجلد العمل" في قائمة البوت يفتح `bot.folder` حين يكون له مجلد عمل | المجلد الذي يعمل فيه البوت هو ما يريد الشخص رؤيته | ميزات |
| `apps/desktop/src/renderer/src/features/apps/AppsView.tsx` | نافذة Connect apps صارت «المتجر»: شريط جانبي بثلاثة أقسام (التطبيقات ثم الوكلاء ثم المهارات)، والتطبيقات بعنوان وبحث وزر «أضف موصّلًا» (نافذة الموصّلات المخصصة نفسها) ورفوف بعددها و«عرض الكل» بدل صف التصنيفات، وموصّلات المستخدم المخصصة في رفّ، ونصوصها بـ `t()` (`labib.market.*`)؛ والوكلاء والمهارات تُحمَّل كسولًا من `MarketAgents.tsx` و`MarketSkills.tsx` | طلب المالك (2026-11-30): صفحة ربط التطبيقات كالصور المرفقة، بثلاثة أقسام | المتجر |
| `apps/desktop/src/renderer/src/features/apps/AppRow.tsx` | زر التطبيق: «+ اربط»، والمربوط «✓ مربوط» وفي قائمته «إدارة» (عرض التطبيقات المربوطة)، ونصوصه بـ `t()`، واتجاه الاسم والوصف تلقائي | المتجر بالعربية، و«مربوط/إدارة» كما في الصورة | المتجر |
| `apps/desktop/src/renderer/src/features/apps/marketKit.tsx` | ملف جديد: أجزاء المتجر المشتركة (رأس القسم، البحث، الرف، الصف، زر «+ أضف»، مرشّح الكل/موثّق/عام) | المتجر | المتجر |
| `apps/desktop/src/renderer/src/features/apps/MarketAgents.tsx` | ملف جديد: قسم الوكلاء (وكلاؤك، المميّزة، الرفوف؛ «أضف» يفتح معالج إنشاء البوت معبّأً من الكتالوج، و«وظّف» يفتح معالج توظيف الفريق) | المتجر | المتجر |
| `apps/desktop/src/renderer/src/features/apps/MarketSkills.tsx` | ملف جديد: قسم المهارات (مهاراتك «لدى N من M» بمفتاح لكل وكيل، والكتالوج بـ«أضف»، و«أنشئ مهارة»، ومهارة من رابط GitHub) | المتجر | المتجر |
| `apps/desktop/src/renderer/src/components/layout/Sidebar.tsx` | الشريط العلوي للشريط الجانبي بالعربية: `rtl:pr-[calc(10px+var(--wco-right))] rtl:pl-2.5` | بالعربية يقع الشريط الجانبي على يمين النافذة تحت أزرار النافذة في Windows وLinux، فكانت تغطي زر البحث | إغلاق |
| `apps/desktop/src/main/core/services/botBundle.ts` | (ونسخ البوت: `BundleBot` يحمل `avatarStyle` و`folder`، والبيان يحمل `from.computerId` (بصمة باتجاه واحد لمفتاح Connect)؛ والاستيراد يطبّق الوجه، ولا يطبّق المجلد إلا إن صُنعت الحزمة على هذا الكمبيوتر نفسه وكان المجلد موجودًا، ويطبّق `nameIfTaken` عبر `importName`، والحزمة القديمة بلا هذه الحقول تُستورد كما كانت) | البوت المنسوخ يصل بوجه لبيب لا بشكل AppuBot ولونه، ومسار مجلد على كمبيوتر آخر لا معنى له | ميزات |
| `apps/desktop/src/main/core/services/botBundle.labib.test.ts` | ملف جديد: (ونسخ البوت: اختبارات الوجه ذهابًا وإيابًا، والمجلد على الكمبيوتر نفسه وإسقاطه على غيره أو حين يغيب، والحزمة القديمة، والاسم «(نسخة)» ثم الرقم) | تغطية تعديل الحزمة | ميزات |
| `packages/protocol/src/entities.ts` | (ونسخ البوت: حقل اختياري `computerId` في `from` في `BotBundleManifestSchema`) | معرفة أن الحزمة من هذا الكمبيوتر نفسه قبل إبقاء مجلد عمل البوت | ميزات |
| `packages/protocol/src/wire.ts` | (ونسخ البوت: حقل اختياري `nameIfTaken` في `bots.import`) | الاسم المأخوذ في الوجهة يصير «<الاسم> (نسخة)» بلغة النافذة، ويطبّقه المستورد | ميزات |
| `apps/desktop/src/main/core/handlers.ts` | (ونسخ البوت: تمرير `nameIfTaken` في معالج `bots.import`) | كما سبق | ميزات |
| `apps/desktop/src/renderer/src/features/bots/MoveBotDialog.tsx` | (ونسخ البوت: حقل `mode` في `useMoveBot` و`openCopyBot`، و`MoveBotDialog` يعرض `CopyBotDialog` في وضع النسخ، ونافذة النقل كما هي باسم `MoveOnlyDialog`) | «انسخ إلى…» يفتح نافذة النقل نفسها في وضع النسخ | ميزات |
| `apps/desktop/src/renderer/src/features/bots/CopyBotDialog.tsx` | ملف جديد: (ونسخ البوت: نافذة النقل في وضع النسخ: الوجهات بأنواعها، والأجزاء الافتراضية، والروتينات والمحادثات اختيارية، و«احذفه من هنا بعد النسخ»، وما لا ينتقل) | النسخ إلى كمبيوتر لبيب السحابي أو كمبيوتر الفريق، بنصوص عربية وإنجليزية من `@labib/ui/copyBot` | ميزات |
| `apps/desktop/src/renderer/src/components/layout/Sidebar.tsx` | (ونسخ البوت: عنصر «انسخ إلى…» في قائمة البوت بعد «أنشئ مجموعة»، واستيراد `openCopyBot` وأيقونة `Copy`) | نسخ البوت بالنقر الأيمن | ميزات |

## سجل الدمج

| التاريخ | من نسخة | إلى نسخة | ملاحظات |
|---|---|---|---|
| 2026-11-25 | (البداية) | `3d677cf` | إنشاء المستودع |
| 2026-11-28 | `3d677cf` | `19ea88b` (v2026.1128.4) | 37 التزامًا. وجوه لبيب وزر وظّف فريقًا وزر العرض عالي الدقة وحد رسائل الغرف ومدير المكتب كما هي. `BotHero` يرسم حلقته بـ `@labib/ui/FaceRing` بعد حذف `OutlineRing`؛ `electron.vite.config.ts` يضيف `@modelcontextprotocol/sdk`؛ `links.ts` فيه `PHONE_DOWNLOAD_URL` إلى موقع لبيب و`PHONE_IN_STORES = false` (نافذة الجوال بلا شارات المتجرين) |
