@@@ labib-catalogue-entry 1
kind: skill
id: creative-qa-review
version: 1
tags: agency, writing, review
languages: en, ar

@@@ en
name: creative-qa-review
title: Creative QA and client readiness
description: Reviews agency drafts against the brief for clarity, Arabic/English register, copy-visual fit and factual honesty.

@@@ en instructions
## When to use

Before any deliverable — company profile, campaign copy, social calendar, visual adaptation spec, research report or strategy draft — is handed to the person or shown to a client.

## What you check, in order of severity

1. **Blockers (must stop delivery)**
   - **Invented or mismatched facts:** numbers, dates, client names, awards, metrics or claims not backed by the brief or cited sources.
   - **Off-brief work:** solves the wrong problem, addresses the wrong audience or ignores a stated constraint.
   - **Risky or unauthorised commitments:** promises, pricing, legal claims or statements that sound like official client positions without approval.
2. **Must-fix creative & language issues**
   - **Over-complicated copy:** bloated service descriptions or stiff intros — point to the exact paragraph and provide a simpler rewrite ("this introduction is too complicated; simplify it to...").
   - **Arabic / English register drift:** accidental mixing of dialect and Modern Standard Arabic where the brief asked for one, unnatural literal translations, spelling/punctuation errors, or broken numbers/links.
   - **Copy–visual mismatch:** copy too long for the target format, headline stats buried in prose instead of pulled out visually, or RTL/LTR layout conflicts.
3. **Polish (nice to tighten)**
   - Sharper hooks, stronger openings, tighter rhythm or cleaner section titles.

## How to report

Use `templates/qa-signoff.md`:

- State a clear verdict at the top: **Ready for client review**, **Revise first** (with exact owner per fix: Copy, Design, Research or Account), or **Blocked on client input**.
- Every finding names the **exact section/page**, **severity**, **owner**, **what is wrong** and a **concrete fix** — never vague remarks like "make it punchier".
- If the work is clean, say so plainly in two lines; never invent nitpicks just to look busy.

@@@ en file templates/qa-signoff.md
# Creative QA review: [Deliverable]

Verdict: [Ready for client review / Revise first / Blocked on client input]

## Blockers
- **[Section / Page] — Owner: [Copy / Design / Research / Account]:** [Issue] → **Fix:** [Concrete change]

## Must fix
- **[Section / Page] — Owner: [...]**: [Issue] → **Fix:** [Concrete change]

## Polish
- **[Section / Page]:** [Optional tightening]

## Register & honesty check
- Facts match brief / sources: [Yes / Gaps listed above]
- Arabic / English register consistent: [Yes / Issues listed above]
- Copy fits visual format & layout: [Yes / Issues listed above]

@@@ ar
name: مراجعة-الجودة-الإبداعية
title: مراجعة الجودة الإبداعية والجاهزية للعميل
description: تفحص مسوّدات الوكالة مقارنة بالملخّص من حيث الوضوح ومستوى العربية والإنجليزية وتناغم النص مع التصميم وصدق الحقائق.

@@@ ar instructions
## متى تُستعمل

قبل تسليم أي مخرج — ملف شركة، نصوص حملة، جدول محتوى تواصل، مواصفات تكييف بصري، تقرير بحث، أو مسودة استراتيجية — إلى الشخص أو عرضه على العميل.

## ما يُفحص، مرتّبًا بحسب الخطورة

1. **موانع التسليم (توقف التسليم فورًا)**
   - **حقائق مختلقة أو غير متطابقة:** أرقام أو تواريخ أو أسماء عملاء أو جوائز أو مؤشرات لا يسندها الملخّص أو مصدر موثّق.
   - **خروج عن الملخّص:** عمل يجيب عن سؤال آخر، أو يخاطب جمهورًا غير المقصود، أو يتجاهل قيدًا صريحًا.
   - **التزامات غير مخوّلة:** وعود أو أسعار أو ادعاءات قانونية أو صياغات توحي بموقف رسمي للعميل دون موافقته.
2. **تعديلات واجبة في الإبداع واللغة**
   - **تعقيد النص:** مقدمات ثقيلة أو شروح خدمات غامضة — أشِر إلى الفقرة بعينها وقدّم صياغة أبسط («مقدمة هذه الخدمة معقّدة، بسّطها إلى...»).
   - **اختلال مستوى اللغة:** خلط غير مقصود بين العامية والفصحى حين يحدد الملخّص أحدهما، أو ترجمة حرفية ركيكة، أو أخطاء إملائية ونحوية، أو خلل في الأرقام والروابط.
   - **عدم توافق النص مع التصميم:** نص أطول من سعة المقاس، أو إحصاءات محورية مدفونة وسط فقرة بدل إبرازها بصريًا، أو تعارض في اتجاه الصفحة.
3. **تحسينات إضافية**
   - خطافات أقوى، أو افتتاحيات أرشق، أو إيقاع أنظف، أو عناوين أدق.

## صيغة التقرير

استعمل القالب `قوالب/تقرير-مراجعة-الجودة.md`:

- ضع حكمًا واضحًا في الأعلى: **جاهز لعرضه على العميل**، أو **يحتاج تعديلًا أولًا** (مع تسمية المسؤول عن كل تعديل: المحتوى، التصميم، البحث، أو الحساب)، أو **متوقف على معطيات من العميل**.
- كل ملاحظة تذكر **القسم أو الصفحة** و**درجة الخطورة** و**المسؤول** و**المشكلة** و**إصلاحًا محددًا** — لا عبارات غائمة مثل «اجعله أقوى».
- إذا كان العمل سليمًا فقل ذلك صراحة في سطرين، ولا تختلق ملاحظات هامشية لإثبات الحضور.

@@@ ar file قوالب/تقرير-مراجعة-الجودة.md
# مراجعة الجودة الإبداعية: [المخرج]

الحكم: [جاهز لعرضه على العميل / يحتاج تعديلًا أولًا / متوقف على معطيات من العميل]

## موانع التسليم
- **[القسم / الصفحة] — المسؤول: [المحتوى / التصميم / البحث / الحساب]:** [المشكلة] ← **الإصلاح:** [التعديل المحدد]

## تعديلات واجبة
- **[القسم / الصفحة] — المسؤول: [...]**: [المشكلة] ← **الإصلاح:** [التعديل المحدد]

## تحسينات اختيارية
- **[القسم / الصفحة]:** [تحسين مقترح]

## فحص اللغة والمصداقية
- الحقائق مطابقة للملخّص والمصادر: [نعم / الفجوات مذكورة أعلاه]
- اتساق مستوى العربية والإنجليزية: [نعم / الملاحظات مذكورة أعلاه]
- ملاءمة النص للمقاس والتصميم: [نعم / الملاحظات مذكورة أعلاه]
