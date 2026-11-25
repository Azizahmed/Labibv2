# خط الأساس: اختبارات AppuBot قبل أي تعديل

التاريخ: 2026-11-25. النسخة الأصلية: `3d677cf`، أي AppuBot `main` (`docs/UPSTREAM.md`).

البيئة: Alpine Linux (musl)، ‏Node 22.23.2، و pnpm 11.25.0 عبر corepack، ومعالجان (2 CPU)، وذاكرة 7 GB.
التثبيت تم بـ `ELECTRON_SKIP_BINARY_DOWNLOAD=1`، أي بدون برنامج Electron نفسه.

## النتيجة

| الفحص | النتيجة |
|---|---|
| `pnpm install` | ✅ (‏989 حزمة) |
| `pnpm -C packages/mcp-bridge build` | ✅ |
| `pnpm typecheck` (‏9 مهام) | ✅ كلها ناجحة |
| `@appubot/protocol` | ✅ ‏118 من 118 |
| `@appubot/client` | ✅ ‏121 من 121 |
| `@appubot/agent-runtime` | ✅ ‏124، وتخطي 2 |
| `@appubot/chat-core` | ✅ ‏453 من 453 |
| `@appubot/desktop` | ⚠️ ‏1,395 ناجحة، و38 متخطاة، و**3 فاشلة**، بالإضافة إلى ملف اختبار واحد لم يبدأ |
| `@labib/brand` | ✅ ‏2 من 2 |

## الإخفاقات الأربعة: كلها من البيئة، وليست من الكود

| الاختبار | السبب |
|---|---|
| `src/main/core/services/acpRegistry.test.ts` (الملف كله) | يستدعي `/usr/bin/tar`، وهو في Alpine موجود في `/bin/tar` فقط |
| `power.test.ts`: الحارس (watchdog) | يستدعي `/usr/bin/touch`، وهو في Alpine موجود في `/bin/touch` فقط. والاختبار مكتوب لنظام الماك (pmset) |
| `gateway.lan.test.ts`: الاتصال عبر الشبكة المحلية | عنوان الشبكة في هذا الخادم عام (`eth0` = ‏76.13.5.113)، وليس عنوانًا محليًا كما يفترض الاختبار، فيرفضه البرنامج بـ 403 كما ينبغي |
| `uploadForm.test.ts`: قراءة FormData | انتهت مهلة 20 ثانية تحت الحمل الكامل. ينجح وحده (15.8 ثانية) على هذا الخادم البطيء |

**الخلاصة:** النسخة الأصلية سليمة. أي اختبار يفشل بعد تعديلاتنا، غير هذه الأربعة، سببه تعديلاتنا.

## غير مشمول

- `swift build` لأداة الماك المساعدة (`native/appubot-helper`): تحتاج macOS.
- `pnpm -C apps/desktop build` و`scripts/launch-smoke.mjs`: تحتاج برنامج Electron وشاشة. تُشغَّل في CI على Linux وmacOS (المرحلة 1).

## إعادة القياس

```sh
pnpm install
pnpm -C packages/mcp-bridge build
pnpm typecheck
pnpm exec turbo run test --continue --concurrency=1
node labib/scripts/upstream-guard.mjs
```
