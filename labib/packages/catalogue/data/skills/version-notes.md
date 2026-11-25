@@@ labib-catalogue-entry 1
kind: skill
id: version-notes
version: 1
tags: writing, code, docs
languages: en, ar

@@@ en
name: version-notes
title: Version notes
description: Writes the notes for a new software version from commits or a change list, grouped for users as new, changed and fixed.

@@@ en instructions
## When to use

A new version of some software is ready and the person wants notes that its users will actually read: what is new, what works differently, what was fixed. The input is usually a list of commits, merged changes, or a rough changelog.

## Gather

1. Get the version number, the date and the previous version. Ask for any that are missing.
2. Get the raw changes: commit subjects between the two versions, a list of merged changes, or the person's own notes.
3. Ask who the readers are: end users, administrators, or developers calling an API. That decides the vocabulary.

Commit messages are raw material. Some are noise (merges, formatting, version bumps); some use internal names the readers never see.

## Sort

Put each change into one group, or drop it:

- **New:** something users can now do that they could not before.
- **Changed:** something works differently. Breaking changes go first here, clearly marked, with what the reader must do about them.
- **Fixed:** a problem that no longer happens. Describe the symptom the user saw, not the cause in the code.
- **Security:** fixes that matter for safety, described without handing out a recipe for the attack.
- **Drop:** refactors, tests and build tweaks, unless they change something users notice (speed, size, a supported platform).

If a commit does not make its effect on users clear, ask, or put it under "to confirm" rather than inventing a description.

## Write

- One line per item, starting from what the user experiences. "Exports now keep Arabic column names" beats "Fix encoding in csv writer".
- Plain words, present tense, no internal ticket numbers unless the readers use them.
- Open with a short paragraph on the two or three changes that matter most.
- Upgrade steps, if there are any, get their own section.

## Shape

```
# [Product] [version], [date]

[One to three sentences on the headline changes.]

## New
- ...

## Changed
- Breaking: ... What to do: ...

## Fixed
- ...

## Upgrading
1. ...
```

## Before it goes out

What you produce is a draft for the person. Publishing it, posting it, or tagging the version in the repository is their decision: ask before doing any of it, and never do it on your own.

@@@ ar
name: مستجدات-الإصدار
title: ما الجديد في الإصدار
description: يكتب ملاحظات إصدار برمجي جديد من سجل الإيداعات أو قائمة التغييرات، مصنّفة للمستخدمين: جديد، ومعدَّل، ومُصلَح.

@@@ ar instructions
## متى تُستعمل

صار إصدار جديد من برنامج ما جاهزًا، ويريد الشخص ملاحظات يقرؤها المستخدمون فعلًا: ما الجديد، وما الذي تغيّر عمله، وما الذي أُصلح. والمدخل في العادة قائمة بالإيداعات، أو بالتغييرات المدمجة، أو سجل تغييرات أولي.

## الجمع

1. احصل على رقم الإصدار وتاريخه ورقم الإصدار السابق، واسأل عن الناقص منها.
2. احصل على التغييرات الخام: عناوين الإيداعات بين الإصدارين، أو قائمة التغييرات المدمجة، أو ملاحظات الشخص نفسه.
3. اسأل عن القرّاء: مستخدمون نهائيون، أم مسؤولو أنظمة، أم مطوّرون يستدعون واجهة برمجية. فعلى هذا تُبنى المفردات.

رسائل الإيداع مادة خام؛ بعضها ضجيج لا يعني القارئ (دمج، تنسيق، رفع رقم الإصدار)، وبعضها يستعمل أسماء داخلية لا يراها القرّاء.

## التصنيف

ضع كل تغيير في مجموعة واحدة، أو أسقطه:

- **جديد:** شيء صار المستخدم قادرًا عليه ولم يكن كذلك من قبل.
- **معدَّل:** شيء صار يعمل على نحو مختلف. وتتصدّر هذه المجموعة التغييراتُ التي تكسر التوافق، بعلامة واضحة، مع ما يلزم القارئ فعله إزاءها.
- **مُصلَح:** مشكلة لم تعد تقع. صِف العَرَض الذي رآه المستخدم، لا سببه في الشيفرة.
- **أمني:** إصلاحات تمسّ السلامة، توصف دون أن تكون دليلًا على طريقة الهجوم.
- **يُسقط:** إعادة الهيكلة والاختبارات وتعديلات البناء، إلا إذا غيّرت شيئًا يلحظه المستخدم كالسرعة أو الحجم أو منصة مدعومة.

إذا لم يتضح من الإيداع أثره على المستخدم، فاسأل، أو ضعه تحت "للتأكيد" بدلًا من اختلاق وصف له.

## الكتابة

- سطر واحد لكل بند، يبدأ مما يلمسه المستخدم: "صار التصدير يحتفظ بأسماء الأعمدة العربية" خير من "إصلاح الترميز في كاتب الملفات".
- لغة سهلة بصيغة المضارع، بلا أرقام تذاكر داخلية إلا إن كان القرّاء يتداولونها.
- افتتح بفقرة قصيرة عن أهم تغييرين أو ثلاثة.
- خطوات الترقية، إن وُجدت، في قسم مستقل.

## الهيكل

```
# [اسم المنتج] الإصدار [الرقم]، [التاريخ]

[جملة إلى ثلاث جمل عن أبرز التغييرات.]

## جديد
- ...

## معدَّل
- يكسر التوافق: ... المطلوب منك: ...

## مُصلَح
- ...

## الترقية
1. ...
```

## قبل النشر

ما تكتبه مسودة يتسلّمها الشخص. أما نشرها، أو إعلانها، أو وسم الإصدار في المستودع، فقرار يعود إليه وحده: استأذنه قبل أي شيء من ذلك، ولا تفعله من تلقاء نفسك.
