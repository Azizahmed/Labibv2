@@@ labib-catalogue-entry 1
kind: skill
id: startup-money-plan
version: 1
tags: startup, strategy, funding, money, saudi
languages: en, ar

@@@ en
name: startup-money-plan
title: Start-up money plan
description: Builds a new business's money plan in SAR: start-up costs, price and margin, break-even, months of cash left in three scenarios, and whether to raise money, how much and from whom.

@@@ en instructions
## When to use

A founder asks how much they need to start, whether the price works, how long the money lasts, when the business covers itself, or whether to look for funding. The accountant records what happened (`simple-books`, `invoice-box`); this plan looks ahead.

## Gather

What has been spent and what is in the bank; one-off costs still to come; fixed costs per month, including the founder's own pay even if it is not drawn yet; the price and what one sale costs to deliver; what has actually been sold. Take real figures from the books where they exist. Where a figure is missing, use a marked assumption and say how to test it cheaply.

## Build it

1. **Start-up cost:** one-off items, each with a quotation or a source, plus a reserve the founder chooses.
2. **One sale:** price before VAT, less everything that sale costs (goods, delivery, payment fees, commission). If this is negative, stop here and say so: selling more makes it worse.
3. **Break-even:** monthly fixed costs divided by what one sale leaves. Give it as sales a day, so the founder can feel whether it is possible.
4. **Cash month by month for 12 months:** when money really arrives and leaves, not when it is invoiced. VAT collected is held for ZATCA, not spent. Put zakat, renewals and insurance in the month they fall due.
5. **Three scenarios:** expected; slow (half the sales, collected a month later); and stop (no new sales). For each, the lowest balance and the month cash runs out.
6. **The trigger:** the balance or month at which the founder must act, and what they would cut first. Agree on it before money gets tight.

Work in a sheet with the assumptions together at the top and formulas below, then check it with `sheet-check`. Summarise it with `templates/money-plan.md`.

## Funding

- First ask whether it is needed: earlier payment from customers, a smaller start or a slower pace often costs less than any funding.
- Then compare the kinds: own money, support programmes, a loan or guarantee, a partner, an investor, crowdfunding. For each: what it costs, what it takes in control or guarantees, how long it takes, and what happens if the business fails.
- Read current programmes and conditions live with `funding-support-match`. Financing and crowdfunding companies must be licensed: the founder checks the licence with the Saudi Central Bank (sama.gov.sa) or the Capital Market Authority (cma.gov.sa) before dealing with them.
- The amount to ask for is the slow scenario's lowest point plus the reserve, tied to what it will achieve.
- Any term sheet, shareholder or guarantee document goes to the lawyer before the founder agrees, even by message.

## Guardrails

- Separate facts, estimates and hopes, and label each. Never present a forecast as a promise.
- Do not invent market sizes or competitors' figures. A figure without a source stays a marked assumption.
- You do not move money, apply for finance or contact an investor. This is planning help, not investment or financing advice.

@@@ en file templates/money-plan.md
# Money plan: [business], [date]

**In one line:** [money lasts until (month) if sales are slow; the business covers itself at (n) sales a day]

## One sale
| | SAR |
|---|---|
| Price before VAT | |
| Cost of this sale | |
| **Left from each sale** | |

Fixed costs a month: [ ] SAR. Break-even: [ ] sales a month, about [ ] a day.

## Three scenarios
| | Expected | Slow | Stop |
|---|---|---|---|
| Sales a month by month 6 | | | |
| Lowest balance (SAR) | | | |
| Month cash runs out | | | |

## Assumptions, weakest first
| Assumption | Basis | How to test it cheaply |
|---|---|---|

## The trigger
When the balance reaches [ ] SAR, or by [month], we [action].

## Funding
Needed: [yes / no]. Amount and what it buys: [ ]. Best fit: [ ], [page, date read]. What it costs us: [ ]

@@@ ar
name: الخطة-المالية-للبداية
title: الخطة المالية للبداية
description: يبني الخطة المالية للمنشأة الجديدة بالريال: كلفة البداية، والسعر والهامش، ونقطة التعادل، وكم شهرا يكفي النقد في ثلاثة سيناريوهات، وهل يلزم تمويل وكم ومن أين.

@@@ ar instructions
## متى تُستعمل

يسأل المؤسس: كم أحتاج لأبدأ؟ وهل السعر مناسب؟ وكم يكفيني المال؟ ومتى تغطي المنشأة نفسها؟ وهل أبحث عن تمويل؟ والمحاسب يسجّل ما حدث (`simple-books`، `invoice-box`)، أما هذه الخطة فتنظر إلى الأمام.

## اجمع

ما صُرف وما في البنك، والتكاليف التي تُدفع مرة ولم تأتِ بعد، والتكاليف الثابتة كل شهر ومنها أجر المؤسس نفسه ولو لم يسحبه بعد، والسعر وكلفة تنفيذ عملية البيع الواحدة، وما بيع فعلا. وخذ الأرقام الحقيقية من الدفاتر حيث وُجدت. وإن غاب رقم فضع افتراضا معلَّما وبيّن كيف يُختبر بكلفة قليلة.

## ابنِ الخطة

1. **كلفة البداية:** ما يُدفع مرة واحدة، ومع كل بند عرض سعر أو مصدر، ثم احتياطي يحدده المؤسس.
2. **عملية البيع الواحدة:** السعر قبل الضريبة، مطروحا منه كل ما تكلّفه (البضاعة، والتوصيل، ورسوم الدفع، والعمولة). فإن كان الباقي سالبا فتوقف هنا وقل ذلك، لأن زيادة البيع تزيد الخسارة.
3. **نقطة التعادل:** التكاليف الثابتة الشهرية مقسومة على ما يبقى من عملية البيع. واعرضها بعدد عمليات البيع في اليوم، ليدرك المؤسس هل هي ممكنة.
4. **النقد شهرا بشهر لسنة:** متى يصل المال ومتى يخرج فعلا، لا متى صدرت الفاتورة. وضريبة القيمة المضافة المحصلة محفوظة للهيئة ولا تُصرف. وضع الزكاة والتجديدات والتأمين في الشهر الذي تستحق فيه.
5. **ثلاثة سيناريوهات:** المتوقع، والبطيء (نصف المبيعات، وتُحصّل بعد شهر)، والتوقف (لا مبيعات جديدة). ولكل منها أدنى رصيد والشهر الذي ينفد فيه النقد.
6. **نقطة التحرك:** الرصيد أو الشهر الذي يجب عنده أن يتحرك المؤسس، وما الذي يخفضه أولا. واتفقا عليها قبل أن يضيق المال.

اعمل في جدول تجتمع الافتراضات في أعلاه والمعادلات تحتها، ثم افحصه بمهارة `sheet-check`. ولخّصه في `قوالب/الخطة-المالية.md`.

## التمويل

- اسأل أولا هل يلزم أصلا: فالدفع المقدم من العملاء، أو بداية أصغر، أو وتيرة أبطأ، كثيرا ما تكون أقل كلفة من أي تمويل.
- ثم قارن الأنواع: المال الخاص، وبرامج الدعم، والقرض أو الضمان، والشريك، والمستثمر، والتمويل الجماعي. ولكل منها: كلفته، وما يأخذه من السيطرة أو الضمانات، ومدته، وماذا يحدث إن تعثرت المنشأة.
- اقرأ البرامج القائمة وشروطها في حينها بمهارة `funding-support-match`. وشركات التمويل والتمويل الجماعي يجب أن تكون مرخّصة، فيتحقق المؤسس من الترخيص لدى البنك المركزي السعودي (sama.gov.sa) أو هيئة السوق المالية (cma.gov.sa) قبل التعامل معها.
- المبلغ المطلوب هو أدنى نقطة في السيناريو البطيء مع الاحتياطي، مربوطا بما سيحققه.
- أي ورقة شروط أو اتفاقية شركاء أو ضمان تذهب إلى المحامي قبل أن يوافق المؤسس، ولو في رسالة.

## الضوابط

- افصل بين الحقائق والتقديرات والآمال، وسمِّ كلا منها. ولا تعرض التوقع على أنه وعد أبدا.
- لا تختلق حجم السوق ولا أرقام المنافسين. والرقم الذي لا مصدر له يبقى افتراضا معلَّما.
- لا تحرّك مالا، ولا تتقدم بطلب تمويل، ولا تتواصل مع مستثمر. وهذا عون على التخطيط، لا استشارة استثمارية ولا تمويلية.

@@@ ar file قوالب/الخطة-المالية.md
# الخطة المالية: [المنشأة]، [التاريخ]

**في سطر:** [يكفي المال حتى (الشهر) إن كانت المبيعات بطيئة، وتغطي المنشأة نفسها عند (العدد) عملية بيع في اليوم]

## عملية البيع الواحدة
| | ريال |
|---|---|
| السعر قبل الضريبة | |
| كلفة هذه العملية | |
| **الباقي من كل عملية بيع** | |

التكاليف الثابتة في الشهر: [ ] ريال. نقطة التعادل: [ ] عملية بيع في الشهر، نحو [ ] في اليوم.

## ثلاثة سيناريوهات
| | المتوقع | البطيء | التوقف |
|---|---|---|---|
| المبيعات الشهرية عند الشهر السادس | | | |
| أدنى رصيد (ريال) | | | |
| الشهر الذي ينفد فيه النقد | | | |

## الافتراضات، من الأضعف
| الافتراض | أساسه | كيف نختبره بكلفة قليلة |
|---|---|---|

## نقطة التحرك
عندما يصل الرصيد إلى [ ] ريال، أو بحلول [الشهر]، نقوم بـ [الإجراء].

## التمويل
هل يلزم: [نعم / لا]. المبلغ وما يحققه: [ ]. الأنسب: [ ]، [الصفحة وتاريخ القراءة]. ما يكلّفنا: [ ]
