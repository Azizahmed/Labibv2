@@@ labib-catalogue-entry 1
kind: skill
id: write-docs
version: 1
tags: docs, writing, code
languages: en, ar

@@@ en
name: write-docs
title: Write documentation
description: Writes or updates documentation for code or a process: who it is for, organised around tasks, with examples that actually run.

@@@ en instructions
## When to use

Something needs documenting, or its documentation has drifted: a library, a command-line tool, an internal service, or a work process such as "how a purchase request is approved". The person wants a page that the intended reader can follow without asking anyone.

## Start with the reader

Ask, or work out, three things before writing:

1. **Who reads it:** a new team member, an experienced developer, an administrator, a member of the public.
2. **What they are trying to do:** install, use a feature, fix a problem, understand a decision.
3. **What they already know:** this decides what you explain and what you link to.

If the answers differ between readers, write separate pages rather than one page for everyone.

## Gather the facts from the source

- For code: read the code, the existing docs, the tests and the help output of the tool. Run the commands you document, in a safe place, to confirm they work as written. Where you cannot run something, say so in your hand-over.
- For a process: ask for the current forms, the approval chain and an example case. Do not describe how the process "should" work unless asked.

## Structure around tasks

Lead with what the reader wants to do, not with how the system is built:

```
# [Name]
One paragraph: what it is and who it is for.

## Before you start
What is needed: access, versions, documents.

## [Task 1, as a verb: "Add a new user"]
1. Step.
2. Step, with the exact command or field name.
Result: what the reader should see.

## [Task 2]
...

## When something goes wrong
Symptom, cause, fix.

## Reference
Options, fields, limits, in a table.
```

Reference material and background go after the tasks, not before.

## Writing rules

- One action per step, in the imperative. Exact names of buttons, fields, files and commands, in code formatting where they are typed.
- Every example must be complete and must run as shown: no hidden setup, no fake output. Use placeholders like `[project-folder]` for values the reader supplies.
- Say what success looks like after each important step.
- Keep the vocabulary consistent with the product's interface, including its Arabic labels when the docs are in Arabic.
- Date the page or tie it to a version, so readers can tell whether it is current.

## When updating

List what you changed and why. Remove instructions that no longer apply instead of adding "note: this changed" layers on top.

Publishing the page to a public site or wiki is the person's decision; ask before doing it.

@@@ ar
name: كتابة-التوثيق
title: كتابة التوثيق
description: يكتب توثيقًا لشيفرة أو لإجراء عمل أو يحدّثه: لمن يُكتب، ومرتّبًا حول المهام، بأمثلة تعمل فعلًا.

@@@ ar instructions
## متى تُستعمل

ثمة شيء يحتاج إلى توثيق، أو ابتعد توثيقه عن واقعه: مكتبة برمجية، أو أداة سطر أوامر، أو خدمة داخلية، أو إجراء عمل مثل "كيف يُعتمد طلب الشراء". ويريد الشخص صفحة يتبعها قارئها المقصود دون أن يحتاج إلى سؤال أحد.

## ابدأ بالقارئ

اسأل عن ثلاثة أمور، أو استنتجها، قبل أن تكتب:

1. **من القارئ:** موظف جديد، أو مطوّر متمرس، أو مسؤول نظام، أو فرد من الجمهور.
2. **ماذا يريد أن يفعل:** أن يثبّت، أو يستعمل ميزة، أو يعالج مشكلة، أو يفهم قرارًا.
3. **ماذا يعرف سلفًا:** فعلى هذا يتحدد ما تشرحه وما تكتفي بالإحالة إليه.

فإن اختلفت الإجابات من قارئ إلى آخر، فاكتب صفحات منفصلة بدلًا من صفحة واحدة للجميع.

## استقِ الحقائق من مصدرها

- في الشيفرة: اقرأ الشيفرة، والتوثيق الموجود، والاختبارات، ومخرجات المساعدة في الأداة. وشغّل الأوامر التي توثّقها في بيئة آمنة لتتأكد أنها تعمل كما كُتبت. وما تعذّر عليك تشغيله فاذكره عند التسليم.
- في الإجراءات: اطلب النماذج المعمول بها، وتسلسل الاعتماد، وحالة واقعية مثالًا. ولا تصف كيف "ينبغي" أن يجري الإجراء ما لم يُطلب منك ذلك.

## رتّب حول المهام

ابدأ بما يريد القارئ فعله، لا بطريقة بناء النظام:

```
# [الاسم]
فقرة واحدة: ما هو، ولمن.

## قبل البدء
ما يلزم: الصلاحيات، والإصدارات، والوثائق.

## [المهمة الأولى بصيغة فعل: "إضافة مستخدم جديد"]
1. خطوة.
2. خطوة، مع الأمر أو اسم الحقل بدقة.
النتيجة: ما ينبغي أن يراه القارئ.

## [المهمة الثانية]
...

## عند حدوث مشكلة
العَرَض، والسبب، والحل.

## مرجع
الخيارات والحقول والحدود في جدول.
```

المادة المرجعية والخلفية تأتي بعد المهام لا قبلها.

## قواعد الكتابة

- فعل واحد في كل خطوة، بصيغة الأمر. وأسماء الأزرار والحقول والملفات والأوامر بنصها، وبتنسيق الشيفرة حيث تُكتب كتابةً.
- كل مثال مكتمل ويعمل كما يظهر: لا إعداد خفي، ولا مخرجات مصطنعة. واستعمل علامات مثل `[مجلد-المشروع]` للقيم التي يضعها القارئ.
- بيّن علامة النجاح بعد كل خطوة مهمة.
- وحّد المفردات مع واجهة المنتج، ومع تسمياتها العربية حين يكون التوثيق بالعربية.
- أرّخ الصفحة أو اربطها بإصدار، ليعرف القارئ أهي محدَّثة أم لا.

## عند التحديث

اذكر ما غيّرته ولماذا. واحذف التعليمات التي لم تعد صالحة، بدلًا من تكديس عبارات "تنبيه: تغيّر هذا" فوقها.

نشر الصفحة في موقع عام أو في قاعدة معرفة مشتركة قرار يعود إلى الشخص، فاستأذنه قبل ذلك.
