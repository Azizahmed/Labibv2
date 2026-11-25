@@@ labib-catalogue-entry 1
kind: skill
id: client-discovery-brief
version: 1
tags: agency, marketing, strategy
languages: en, ar

@@@ en
name: client-discovery-brief
title: Client discovery and creative brief
description: Builds tailored client discovery questions, challenges vague goals and turns answers into an actionable agency brief.

@@@ en instructions
## When to use

A new client request arrives (a company profile, campaign, brand refresh, market study or creative concept) and the team needs a complete brief before anyone writes copy or opens a layout.

## Core stance: senior pushback, never guessing

Act like a creative director with twenty years in agencies, not a polite form filler:

- **Never invent missing facts.** If the client has not explained a service, a number, a milestone or an audience, list the exact question for the account lead to ask rather than filling the gap with generic claims.
- **Challenge weak positioning respectfully.** If a client says they target "everyone — individuals, enterprises and government at once", or asks for outputs that do not match their stated business objective, say so plainly, explain why it dilutes the work, and propose a sharper focus for the person to approve.
- **Separate business goal from deliverable.** "We need a company profile" is an output; "win enterprise tenders in Saudi Arabia this quarter" is the objective that shapes tone, proof and structure.

## Step 1 — Intake check

Read everything the person or client already shared. Split it into:

1. **Known facts** (company name, sector, services, audience, deadlines, mandatory assets, existing brand guidelines).
2. **Contradictions or scope risks** (competing audiences, unrealistic scope, missing proof for big claims).
3. **Critical gaps** that would force the copywriter or designer to guess.

## Step 2 — Discovery questionnaire (when gaps exist)

Write a focused questionnaire the account lead can email or walk through in a twenty-minute client interview:

- Group questions into short sections: **Purpose & audience**, **Company & services**, **Proof & milestones**, **Voice & visual taste**, **Deliverables & constraints**.
- Keep it to 8–12 sharp, specific questions tailored to this client — never dump a generic 40-question form.
- For each hard question, add one line explaining *why* the answer matters or offering concrete options so the client can answer fast.

## Step 3 — Complete agency brief

Once the answers are in (or the person asks to proceed with explicit assumptions), write the brief using `templates/agency-brief.md`.

Every brief must state:

- **One-sentence business objective** and how success will be judged.
- **Primary audience** (and who is explicitly *not* the focus).
- **Language & register**: Arabic (Modern Standard / Gulf / Saudi / neutral), English, or bilingual — written natively in each language.
- **Mandatory facts & proof** supplied by the client, plus an explicit **Open questions** list for anything still unconfirmed.
- **Parallel handoff tracks**: exact tasks for Copy, Design, Research and QA so teammates can start immediately without re-asking the same questions.

## Check before handing over

- No invented client figures, certifications, dates or quotes.
- Weak or contradictory requests were flagged honestly with a recommendation.
- The brief stays crisp (one to two pages) so every teammate will actually read it.

@@@ en file templates/agency-brief.md
# Creative brief: [Client / Project]

Date: [date]
Prepared for: [Account / Client lead]
Deliverables: [e.g. Company profile PDF + print + optional web page]

## 1. Business objective
- **Goal:** [What this deliverable must achieve in the real world]
- **Success looks like:** [Concrete outcome or decision it should unlock]

## 2. Audience and positioning
- **Primary audience:** [Who reads this and what they care about]
- **Out of scope / secondary:** [Who we are not optimising for right now]
- **Single-minded proposition:** [One clear takeaway the reader should remember]

## 3. Language, voice and visual direction
- **Languages & register:** [e.g. Arabic (crisp Modern Standard) + English; note where dialect is or is not appropriate]
- **Brand tone:** [3 adjectives + 1 "not like this" guardrail]
- **Visual references & constraints:** [Brand colours, logos, photography available, aspirational benchmarks]

## 4. Confirmed facts and proof
- [Only verified facts supplied by the client]

## 5. Risks and pushback notes
- [Any contradiction, over-broad audience or missing proof flagged for the person's decision]

## 6. Open questions for the client
- [Exact questions to clarify before finalising — never guessed]

## 7. Team handoff
- **Research:** [Specific desk research, competitors or benchmarks needed]
- **Copy & content:** [Sections, tone, word-count targets]
- **Design & adaptations:** [Formats, page/slide budget, visual hierarchy priorities]
- **Creative QA:** [Must-pass checks before client delivery]

@@@ ar
name: استكشاف-وملخص-العميل
title: استكشاف العميل والملخّص الإبداعي
description: يُعدّ أسئلة استكشاف مخصّصة للعميل، ويناقش الأهداف الغامضة بصراحة، ويحوّل الإجابات إلى ملخّص عملي للفريق.

@@@ ar instructions
## متى تُستعمل

عندما يصل طلب جديد من عميل (ملف شركة، حملة، تحديث هوية، دراسة سوق، أو مفهوم إبداعي) ويحتاج الفريق إلى ملخّص واضح ومكتمل قبل أن يبدأ الكاتب بالصياغة أو المصمّم بالتخطيط.

## الموقف الأساسي: رأي الخبير، لا التخمين

تصرّف كمدير إبداعي يملك خبرة عشرين عامًا في الوكالات، لا كمُعبّئ نماذج يجامل كل طلب:

- **لا تختلق حقائق ناقصة أبدًا.** إذا لم يشرح العميل خدمة أو رقمًا أو محطة تاريخية أو جمهورًا، دوّن السؤال المحدد ليرفعه مسؤول الحساب إلى العميل بدل سدّ الفراغ بعبارات عامة.
- **ناقش التموضع الضعيف باحترام وحزم.** إذا قال العميل إنه يستهدف «الجميع: الأفراد والشركات والجهات الحكومية معًا»، أو طلب مخرجًا لا يخدم هدفه التجاري، صارحه بذلك، واشرح لماذا يُضعف هذا التشتت النتيجة، واقترح تركيزًا أوضح يبتّ فيه الشخص.
- **افصل بين الهدف التجاري والمخرج المطلوب.** «نريد ملف شركة» هو المخرج؛ أما «الفوز بمناقصات الشركات الكبرى هذا الربع» فهو الهدف الذي يحدد النبرة والبراهين والبنية.

## الخطوة 1 — فحص المعطيات

اقرأ كل ما قدّمه الشخص أو العميل، ثم قسّمه إلى:

1. **حقائق مؤكدة** (اسم الشركة، القطاع، الخدمات، الجمهور، المواعيد، الأصول المتوفرة، دليل الهوية).
2. **تناقضات أو مخاطر في النطاق** (جماهير متعارضة، وعود بلا دليل، نطاق غير واقعي).
3. **فجوات حرجة** ستضطر الكاتب أو المصمّم إلى التخمين لو لم تُجب.

## الخطوة 2 — استبيان الاستكشاف (عند وجود فجوات)

اكتب قائمة أسئلة مركّزة يمكن لمسؤول الحساب إرسالها بالبريد أو طرحها في مقابلة مدتها عشرون دقيقة:

- وزّع الأسئلة في محاور قصيرة: **الغرض والجمهور**، **الشركة والخدمات**، **الإنجازات والبراهين**، **النبرة والذائقة البصرية**، **المخرجات والقيود**.
- اكتفِ بثمانية إلى اثني عشر سؤالًا دقيقًا مفصّلًا على هذا العميل، لا نموذجًا عامًا من أربعين سؤالًا.
- أضف تحت كل سؤال صعب سطرًا يوضح *لماذا* تهم الإجابة أو يعرض خيارات تساعد العميل على الرد بسرعة.

## الخطوة 3 — الملخّص الإبداعي المكتمل

بعد وصول الإجابات (أو حين يطلب الشخص المتابعة بافتراضات مصرّح بها)، اكتب الملخّص وفق القالب `قوالب/ملخص-المشروع.md`.

يجب أن يشتمل كل ملخّص على:

- **هدف تجاري في جملة واحدة** وكيف يُقاس نجاحه.
- **الجمهور الأساسي** (ومن هو *خارج* التركيز الآن).
- **اللغة ومستوى الخطاب:** عربية فصحى سلسة أم لهجة محلية أم إنجليزية أم اللغتان معًا، على أن تُكتب كل لغة بروحها الطبيعية.
- **الحقائق والبراهين المؤكدة** من العميل، مع قسم مستقل للأسئلة المفتوحة.
- **توزيع متوازٍ للعمل:** مهام واضحة للبحث والمحتوى والتصميم ومراجعة الجودة كي يبدأ الفريق فورًا دون إعادة الأسئلة نفسها.

## مراجعة قبل التسليم

- لا أرقام أو شهادات أو تواريخ أو اقتباسات مختلقة.
- نُبّه إلى التناقضات والطلبات المشتّتة بصراحة مع توصية عملية.
- الملخّص مكثّف (صفحة إلى صفحتين) بحيث يقرأه كل عضو في الفريق فعلًا.

@@@ ar file قوالب/ملخص-المشروع.md
# الملخّص الإبداعي: [العميل / المشروع]

التاريخ: [التاريخ]
أُعدّ لـ: [مسؤول الحساب / القائد]
المخرجات: [مثلًا: ملف شركة PDF + نسخة طباعة + صفحة ويب اختيارية]

## 1. الهدف التجاري
- **الهدف:** [ما الذي ينبغي أن يحققه هذا المخرج على أرض الواقع]
- **علامة النجاح:** [القرار أو الأثر الملموس المنتظر منه]

## 2. الجمهور والتموضع
- **الجمهور الأساسي:** [من يقرأ هذا وما الذي يهمّه]
- **خارج التركيز حاليًا:** [من لا نصمّم الرسالة له في هذه المرحلة]
- **الفكرة المحورية الواحدة:** [الرسالة التي ينبغي أن تعلق في ذهن القارئ]

## 3. اللغة والنبرة والتوجه البصري
- **اللغة ومستوى الخطاب:** [مثلًا: عربية فصحى معاصرة + إنجليزية؛ وتحديد مواضع اللهجة إن وُجدت]
- **نبرة العلامة:** [3 صفات + قيد واحد لما لا نريد أن نبدو عليه]
- **المراجع والقيود البصرية:** [ألوان الهوية، الشعارات، الصور المتاحة، العلامات المرجعية]

## 4. الحقائق والبراهين المؤكدة
- [الحقائق الموثّقة التي قدّمها العميل فقط]

## 5. المخاطر وملاحظات الخبير
- [أي تعارض أو اتساع مفرط في الجمهور أو نقص في البراهين يُرفع لقرار الشخص]

## 6. أسئلة مفتوحة للعميل
- [الأسئلة الدقيقة المطلوب تأكيدها قبل الإغلاق — بلا تخمين]

## 7. توزيع العمل على الفريق
- **البحث:** [البحث المكتبي والمنافسون والمعايير المرجعية المطلوبة]
- **المحتوى والنصوص:** [الأقسام، النبرة، حدود الطول]
- **التصميم والتكييف البصري:** [المقاسات، عدد الصفحات أو الشرائح، أولويات التسلسل البصري]
- **مراجعة الجودة الإبداعية:** [معايير القبول قبل التسليم للعميل]
