# لبيب والمصدر الأصلي (AppuBot)

هذا الملف يسجّل علاقة لبيب بالمصدر الأصلي (القسم 8 في [PLAN.md](PLAN.md)).

## النسخة الأصلية المعتمدة

| البند | القيمة |
|---|---|
| المستودع | https://github.com/sarthakguptadev/AppuBot |
| الفرع | `main` (نسخة طبق الأصل في الفرع المحلي `upstream`) |
| آخر نسخة دُمجت | `3d677cfd81c542565ea3897c2a286769c057617f` |
| تاريخها | 2026-11-25T20:54:17+05:30 |

## سجل الملفات المعدّلة من ملفات AppuBot

أي ملف من ملفات AppuBot نعدّله أو نحذفه، أو ملف نضيفه خارج مجلداتنا (`labib/` و`apps/headless/` و`docs/`)، يجب أن يكون له سطر هنا. الفحص `node labib/scripts/upstream-guard.mjs` يرفض أي تغيير غير مسجّل.

**الاستثناء:** تغييرات سكربت الهوية `labib/scripts/rebrand.mjs` (حوالي 280 ملفًا) لا تُسجَّل هنا واحدًا واحدًا. الفحص يقبل أي ملف يطابق تمامًا ناتج السكربت على نسخته الأصلية، ويطبّق السكربت قواعده أيضًا فوق الملفات المسجّلة هنا.

| الملف | التعديل | السبب | المرحلة |
|---|---|---|---|
| `NOTICE` | إضافة فقرة "Labib" في آخره | إشعار رخصة Apache 2.0: لبيب مبني على AppuBot | 0 |
| `pnpm-workspace.yaml` | إضافة `labib/packages/*` | ضم حزم لبيب إلى مساحة العمل | 0 |
| `pnpm-lock.yaml` | مُولَّد: مدخلات حزم لبيب | يتغير كلما أضفنا حزمة. **عند التعارض في الدمج:** خذ نسخة AppuBot ثم شغّل `pnpm install` | 0 |
| `README.md` | استبدال كامل بصفحة لبيب | واجهة المستودع للبيب، مع الإشارة إلى AppuBot | 1 |
| `apps/desktop/src/renderer/src/main.tsx` | سطر استيراد `@labib/wiring/renderer` بعد `index.css` | نقطة الربط الوحيدة في الواجهة (القسم 8.4) | 1 |
| `apps/desktop/src/renderer/src/lib/i18n.ts` | حصر اللغات في العربية والإنجليزية (`OFFERED`) | القرار 12: لغتان فقط | 1 |
| `apps/desktop/package.json` | إضافة الاعتماد `@labib/wiring` (والسكربت يطبّق الهوية فوقه) | لاستيراد نقطة الربط باسم الحزمة | 1 |
| `.github/workflows/labib-ci.yml` | ملف جديد | CI لبيب (سير عمل AppuBot معطّلة على GitHub) | 1 |
| `packages/protocol/src/wire.ts` | طريقة واحدة جديدة `agent.office` (أدوات مدير المكتب كلها تمر بها) | بدونها لا يستطيع خادم MCP الخاص بالمدير الكلام مع النواة | 4 |
| `apps/desktop/src/main/core/context.ts` | واجهة `OfficeHost`، و`CoreDeps.office`، و`Services.office` (ثلاثة مواضع، كلها اختيارية) | نقطة الربط: النواة تسأل المضيف ولا تستورد كود لبيب | 4 |
| `apps/desktop/src/main/core/app.ts` | سطر واحد في `start()` بعد `ensureDefault()`: `s.office = deps.office?.(ctx)` | إنشاء بوت المدير بعد البوت الافتراضي، فلا يحل محله | 4 |
| `apps/desktop/src/main/core/handlers.ts` | ثلاثة مواضع: `agent.office` في `AGENT_ALLOWED`، ومعالجها (**التحقق في النواة من معرّف البوت المتصل**، ويُسجَّل الرفض)، ورفض `bots.delete` لبوت المدير | التحقق من الصلاحية في الكود لا في التعليمات؛ والبوت المدمج لا يُحذف | 4 |
| `apps/desktop/src/main/core/services/chat.ts` | سطر واحد في `openSession`: إضافة خادم MCP الخاص بالمدير إلى `mcpServers` لجلساته وحدها | أدوات المدير لا تُعرض إلا له | 4 |
| `apps/desktop/src/main/index.ts` | سطران: استيراد `labibMainOverrides` من `@labib/wiring/main` ونشره في `createCore` | نقطة الربط الوحيدة في العملية الرئيسية (القسم 8.4) | 4 |
| `apps/desktop/src/renderer/src/dev/mockHandlers.ts` | سطر واحد: `'agent.office'` في معالجات المعاينة (جدول `Handlers` شامل لكل طريقة) | تعريف الطريقة الجديدة في البروتوكول يفرض ردًا في كل جدول معالجات | 4 |
| `apps/desktop/electron.vite.config.ts` | إضافة `@labib/wiring` إلى `exclude` في `externalizeDepsPlugin` | كود TypeScript من مساحة العمل يُضمَّن في حزمة العملية الرئيسية كبقية الحزم | 4 |
| `apps/desktop/electron-builder.yml` | عنصر في `extraResources` لملف `office-mcp.mjs` | شحن خادم أدوات المدير مع التطبيق بجانب `bridge.mjs` | 4 |

## سجل الدمج

| التاريخ | من نسخة | إلى نسخة | ملاحظات |
|---|---|---|---|
| 2026-11-25 | (البداية) | `3d677cf` | إنشاء المستودع |
