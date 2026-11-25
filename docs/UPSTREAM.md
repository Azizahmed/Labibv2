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
| `pnpm-workspace.yaml` | إضافة `labib/packages/*` و`labib/server` | ضم حزم لبيب وخادمها الخلفي إلى مساحة العمل | 0، 5 |
| `pnpm-lock.yaml` | مُولَّد: مدخلات حزم لبيب | يتغير كلما أضفنا حزمة. **عند التعارض في الدمج:** خذ نسخة AppuBot ثم شغّل `pnpm install` | 0، 6 |
| `README.md` | استبدال كامل بصفحة لبيب | واجهة المستودع للبيب، مع الإشارة إلى AppuBot | 1 |
| `apps/desktop/src/renderer/src/main.tsx` | سطر استيراد `@labib/wiring/renderer` بعد `index.css` | نقطة الربط الوحيدة في الواجهة (القسم 8.4) | 1 |
| `apps/desktop/src/renderer/src/lib/i18n.ts` | حصر اللغات في العربية والإنجليزية (`OFFERED`) | القرار 12: لغتان فقط | 1 |
| `apps/desktop/package.json` | إضافة الاعتماد `@labib/wiring` (والسكربت يطبّق الهوية فوقه) | لاستيراد نقطة الربط باسم الحزمة | 1 |
| `.github/workflows/labib-ci.yml` | ملف جديد | CI لبيب (سير عمل AppuBot معطّلة على GitHub) | 1 |
| `apps/desktop/src/main/core/context.ts` | واجهة `GatewayEdge` وحقل `CoreDeps.edge` (نحو عشرة أسطر، مع `// LABIB:`) | تتيح لـ `apps/headless` أن يخدم `/control/*` للخادم الخلفي وقناة الشاشة على منفذ البوابة نفسه قبل قواعد النظراء، بدون أن نعدّل البوابة أكثر | 6 |
| `apps/desktop/src/main/core/gateway.ts` | في `listen`: سطران يستدعيان `deps.edge` قبل المعالج الأصلي (طلبات وترقيات)، وفي `hostAllowed` نطاق `*.sandbox.cranl.net` | الجهاز السحابي على CranL وليس agent37.app، فكان يرفض اسمه (`Host`) | 6 |
| `packages/client/src/connect.ts` | في `isCloudUrl` نطاق `*.sandbox.cranl.net` | لتعامل التطبيق مع جهاز لبيب كجهاز سحابي (مهلات الإيقاظ، قناة `/secure`) | 6 |
| `packages/protocol/src/cloud.ts` | إضافة القيمة `sa` إلى `CloudRegion` | منطقة الرياض (`riyadh-1`)، والخادم الخلفي يجيب بها | 6 |

## سجل الدمج

| التاريخ | من نسخة | إلى نسخة | ملاحظات |
|---|---|---|---|
| 2026-11-25 | (البداية) | `3d677cf` | إنشاء المستودع |
