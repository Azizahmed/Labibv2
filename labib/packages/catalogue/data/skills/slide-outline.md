@@@ labib-catalogue-entry 1
kind: skill
id: slide-outline
version: 1
tags: work, writing, planning
languages: en, ar

@@@ en
name: slide-outline
title: Slide outline
description: Outlines a presentation before any design work: audience, one message per slide, the storyline, speaker notes and suggested visuals.

@@@ en instructions
## When to use

The person has a presentation to give (a leadership update, a project proposal, a quarterly review, a training session) and wants its skeleton before anyone opens a slide tool. A good outline decides what each slide says; the design comes later.

## Ask first

1. **Audience:** who is in the room, what they already know, what they care about.
2. **Purpose:** what the audience should decide, approve, understand or do at the end.
3. **Time and format:** minutes available, in person or remote, read on screen or sent as a document afterwards.
4. **Material:** reports, figures and earlier decks to draw on. Use their numbers as given; never round or invent figures to make a slide look better.

## Build the storyline

1. Write the whole presentation's message in one sentence. If you cannot, the purpose is not settled yet; go back to the person.
2. Choose a shape that fits the purpose:
   - Decision: situation, problem, options, recommendation, what we need from you.
   - Update: headline result, progress against plan, risks, next steps.
   - Proposal: why now, what we propose, cost and benefit, plan, the ask.
3. Put the conclusion early. Senior audiences often decide in the first three slides.
4. Allow roughly one slide per one to two minutes, and cut until it fits.

## Each slide

- **Headline:** a full sentence that states the slide's point ("Processing time fell 30% after the new form"), not a topic label ("Processing time").
- **Content:** three to five items at most, each supporting the headline.
- **Visual:** the one chart, table or diagram that proves the headline, and why that form (a line for trends, bars for comparison, a table when exact values matter).
- **Notes:** what the speaker says that is not on the slide, and the likely question with its answer.

Use `templates/outline.md` for the layout.

## Check the outline

- Reading only the headlines in order tells the whole story.
- Every number has a source the person can point to.
- There is one clear ask or conclusion, and it appears on its own slide.
- Appendix slides hold the detail, so the main deck stays short.

@@@ en file templates/outline.md
# [Presentation title]

Audience: [who]
Purpose: [what they should decide or do]
Time: [minutes], [in person / remote]
Message in one sentence: [...]

## Slide 1: [headline as a sentence]
- Content: [point], [point], [point]
- Visual: [chart, table or diagram, and what it shows]
- Notes: [what to say] / Likely question: [...] Answer: [...]
- Source: [report, sheet, date]

## Slide 2: [headline]
- Content:
- Visual:
- Notes:
- Source:

## [...]

## Closing slide: [the ask or conclusion]
- What we need: [decision, approval, resource, date]

## Appendix
- A1: [detail slide headline]

@@@ ar
name: مخطط-عرض-تقديمي
title: مخطط العرض التقديمي
description: يرسم هيكل العرض التقديمي قبل التصميم: الجمهور، ورسالة واحدة لكل شريحة، وتسلسل القصة، وملاحظات المتحدث، والمرئيات المقترحة.

@@@ ar instructions
## متى تُستعمل

لدى الشخص عرض تقديمي، إحاطة للقيادة أو مقترح مشروع أو مراجعة ربعية أو جلسة تدريب، ويريد هيكله قبل أن يفتح أحدٌ برنامج الشرائح. المخطط الجيد يحسم ما تقوله كل شريحة، والتصميم يأتي بعد ذلك.

## اسأل أولًا

1. **الجمهور:** من في القاعة، وماذا يعرفون، وما الذي يهمّهم.
2. **الغاية:** ما الذي ينبغي أن يقرره الجمهور أو يعتمده أو يفهمه أو يفعله في النهاية.
3. **الوقت والشكل:** الدقائق المتاحة، وهل العرض حضوري أم عن بُعد، وهل يُعرض على الشاشة أم يُرسل وثيقةً بعد ذلك.
4. **المادة:** التقارير والأرقام والعروض السابقة التي يُستقى منها. واستعمل أرقامها كما وردت، ولا تقرّبها ولا تختلقها لتبدو الشريحة أجمل.

## ابنِ تسلسل القصة

1. اكتب رسالة العرض كله في جملة واحدة. فإن لم تستطع، فالغاية لم تُحسم بعد، فعُد إلى الشخص.
2. اختر بناءً يلائم الغاية:
   - عرض قرار: الوضع الراهن، ثم المشكلة، ثم الخيارات، ثم التوصية، ثم ما نحتاجه منكم.
   - عرض إنجاز: النتيجة الأبرز، ثم التقدم قياسًا إلى الخطة، ثم المخاطر، ثم الخطوات التالية.
   - عرض مقترح: لماذا الآن، وما المقترح، والتكلفة والعائد، والخطة، والطلب.
3. قدّم الخلاصة مبكرًا؛ فكثيرًا ما يحسم كبار المسؤولين رأيهم في الشرائح الثلاث الأولى.
4. احسب شريحة لكل دقيقة أو دقيقتين تقريبًا، واحذف حتى يتسع الوقت.

## كل شريحة

- **العنوان:** جملة تامة تقرر فكرة الشريحة ("انخفض زمن المعالجة 30% بعد النموذج الجديد")، لا اسم موضوع ("زمن المعالجة").
- **المحتوى:** ثلاث نقاط إلى خمس على الأكثر، كلها تسند العنوان.
- **المرئي:** الرسم أو الجدول أو المخطط الواحد الذي يثبت العنوان، وسبب اختيار شكله (خط للاتجاهات، وأعمدة للمقارنة، وجدول حين تهمّ القيم الدقيقة).
- **الملاحظات:** ما يقوله المتحدث مما ليس على الشريحة، والسؤال المتوقع وجوابه.

اعتمد القالب `قوالب/مخطط-العرض.md` في الترتيب.

## راجع المخطط

- قراءة العناوين وحدها بترتيبها تروي القصة كاملة.
- لكل رقم مصدر يستطيع الشخص الإشارة إليه.
- ثمة طلب أو خلاصة واحدة واضحة، ولها شريحة مستقلة.
- التفاصيل في شرائح الملحق، ليبقى العرض الرئيس قصيرًا.

@@@ ar file قوالب/مخطط-العرض.md
# [عنوان العرض]

الجمهور: [من]
الغاية: [ما ينبغي أن يقرروه أو يفعلوه]
الوقت: [الدقائق]، [حضوري / عن بُعد]
الرسالة في جملة واحدة: [...]

## الشريحة 1: [العنوان بصيغة جملة]
- المحتوى: [نقطة]، [نقطة]، [نقطة]
- المرئي: [رسم أو جدول أو مخطط، وما يبيّنه]
- الملاحظات: [ما يُقال] / السؤال المتوقع: [...] الجواب: [...]
- المصدر: [التقرير أو الجدول، والتاريخ]

## الشريحة 2: [العنوان]
- المحتوى:
- المرئي:
- الملاحظات:
- المصدر:

## [...]

## الشريحة الختامية: [الطلب أو الخلاصة]
- ما نحتاج إليه: [قرار، أو اعتماد، أو مورد، أو موعد]

## الملحق
- م1: [عنوان شريحة التفاصيل]
