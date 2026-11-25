@@@ labib-catalogue-entry 1
kind: skill
id: unit-tests
version: 1
tags: code
languages: en, ar

@@@ en
name: unit-tests
title: Unit tests
description: Writes focused tests for a function or module, covering normal, edge and failure cases in the project's own test style, then runs them.

@@@ en instructions
## When to use

The person points at a function, a module or a recent change and wants tests that pin down how it behaves. It also fits right after a bug fix, to add the test that would have caught the bug.

## Learn the house style first

1. Find the existing tests near the code. Note the framework, the file layout, naming, fixtures and helpers, and how errors are asserted.
2. Find how this project runs its tests: a script, a make target, the language's standard runner. Prefer the project's own command.
3. If the project has no tests at all, propose a minimal setup and ask before adding any dependency.

## Decide what to test

Read the code and write a short case list before writing a single test:

- **Typical:** one or two ordinary inputs that show the intended use.
- **Edges:** empty, zero, one, the maximum, range boundaries; Unicode and right-to-left text where strings are involved; time zones and leap days where dates are.
- **Failures:** invalid input, missing files, errors from dependencies. Assert the specific error, not merely that something failed.
- **Invariants:** properties that must always hold, such as sorted output staying sorted or a round trip returning the original.

Share the list when the unit is large or its intended behaviour is unclear. A test of what the code does today is not a test of what it should do; when the two differ, ask.

## Writing them

1. One behaviour per test, named after it (`rejects_negative_amount`, not `test3`).
2. Arrange, act, assert, visibly separated.
3. No network, no real outside services, no dependence on today's date or this machine. Use fakes, temporary folders and fixed clocks.
4. Keep fixtures small and inside the test unless the project shares them.
5. Do not change production code to make a test pass without telling the person. If the code is hard to test, say why and suggest the smallest change.

## Run them

Run the new tests together with the module's existing ones, then report:

- the command you ran,
- how many passed and how many failed,
- any failure that reveals a real bug. Report it; never bend the test to hide it.

Running anything that reaches outside the project folder, installs packages or needs credentials waits for the person's go-ahead.

## Avoid

- Tests that restate the implementation line by line.
- Snapshot tests for logic that deserves explicit assertions.
- Sleeping to wait for things; use the project's waiting helpers instead.

@@@ ar
name: اختبارات-الوحدات
title: اختبارات الوحدات
description: يكتب اختبارات مركّزة لدالة أو وحدة، تغطي الحالات المعتادة والحدّية وحالات الفشل على نمط اختبارات المشروع، ثم يشغّلها.

@@@ ar instructions
## متى تُستعمل

يشير الشخص إلى دالة أو وحدة أو تغيير حديث، ويريد اختبارات تضبط سلوكها ضبطًا دقيقًا. وتصلح كذلك بعد إصلاح خلل مباشرة، لإضافة الاختبار الذي كان سيكشفه لو وُجد.

## تعرّف أسلوب المشروع أولًا

1. ابحث عن الاختبارات الموجودة قرب الشيفرة، ولاحظ إطار الاختبار، وترتيب الملفات، والتسمية، والتجهيزات والأدوات المساعدة، وطريقة التحقق من الأخطاء.
2. اعرف كيف يشغّل المشروع اختباراته: نص تشغيل، أو هدف في ملف البناء، أو المشغّل القياسي للغة. وقدّم أمر المشروع نفسه على غيره.
3. إذا لم تكن في المشروع اختبارات أصلًا، فاقترح إعدادًا مختصرًا، واستأذن قبل إضافة أي اعتمادية.

## حدّد ما ستختبره

اقرأ الشيفرة، واكتب قائمة قصيرة بالحالات قبل أن تكتب أي اختبار:

- **المعتاد:** مدخل أو مدخلان عاديان يبيّنان الاستعمال المقصود.
- **الحدود:** القيمة الفارغة، والصفر، والواحد، والحد الأعلى، وأطراف النطاقات؛ والنصوص الموحّدة الترميز والنصوص من اليمين إلى اليسار حيث تكون سلاسل نصية؛ والمناطق الزمنية والسنوات الكبيسة حيث تكون تواريخ.
- **الفشل:** مدخلات غير صالحة، وملفات مفقودة، وأخطاء من الاعتماديات. وتحقّق من الخطأ المحدد، لا من مجرد وقوع فشل.
- **الثوابت:** خصائص يجب أن تصدق دائمًا، كأن يبقى الناتج المرتّب مرتّبًا، أو أن تعيد الرحلة ذهابًا وإيابًا الأصل كما هو.

اعرض القائمة على الشخص إذا كانت الوحدة كبيرة أو كان سلوكها المقصود غامضًا. فاختبار ما تفعله الشيفرة اليوم ليس كاختبار ما ينبغي أن تفعله، وإذا اختلف الأمران فاسأل.

## كتابة الاختبارات

1. سلوك واحد لكل اختبار، ويُسمّى الاختبار باسم ذلك السلوك (`rejects_negative_amount` لا `test3`).
2. التهيئة، ثم التنفيذ، ثم التحقق، مفصولة فصلًا ظاهرًا.
3. لا اتصال بالشبكة، ولا خدمات خارجية حقيقية، ولا اعتماد على تاريخ اليوم أو على هذا الجهاز. استعمل البدائل المزيّفة والمجلدات المؤقتة والساعات الثابتة.
4. اجعل بيانات التجهيز صغيرة وداخل الاختبار، إلا إذا كان المشروع يتشاركها.
5. لا تعدّل شيفرة الإنتاج لينجح اختبار دون أن تخبر الشخص. وإن صعب اختبار الشيفرة فبيّن السبب، واقترح أصغر تعديل ممكن.

## التشغيل

شغّل الاختبارات الجديدة مع اختبارات الوحدة الموجودة، ثم أبلغ عن:

- الأمر الذي شغّلته،
- عدد ما نجح وعدد ما فشل،
- كل فشل يكشف خللًا حقيقيًا. أبلغ عنه، ولا تلوِ الاختبار لتخفيه.

أي تشغيل يتجاوز مجلد المشروع، أو يثبّت حزمًا، أو يحتاج إلى بيانات اعتماد، ينتظر إذن الشخص أولًا.

## ما يُتجنّب

- اختبارات تعيد سرد التنفيذ سطرًا سطرًا.
- اختبارات اللقطات لمنطق يستحق تحققًا صريحًا.
- الانتظار بالتوقف المؤقت؛ واستعمل بدلًا منه أدوات الانتظار في المشروع.
