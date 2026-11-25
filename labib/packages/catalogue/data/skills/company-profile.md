@@@ labib-catalogue-entry 1
kind: skill
id: company-profile
version: 1
tags: agency, writing, design
languages: en, ar

@@@ en
name: company-profile
title: Company profile blueprint
description: Plans and writes a client company profile with paired copy and visual cues, ready for PDF, print or a bonus web page.

@@@ en instructions
## When to use

The person needs a company or holding-group profile — a polished narrative document (PDF, printed booklet, slide deck or bonus single-page website) that explains who the company is, what it does, its milestones and why a buyer or partner should trust it.

## Workflow (copy and layout evolve together)

1. **Check the brief first.** Do not draft until you know the client's purpose (investor, enterprise buyer, tender, partner), core services, real milestones and confirmed proof. List missing facts as explicit `[ASK CLIENT: ...]` markers rather than inventing filler.
2. **Design the page map before writing prose.** Decide the exact sequence of spreads or sections and what job each page does. A strong company profile usually runs 8–16 focused pages, never a bloated brochure:
   - Cover & positioning line (who you are in one crisp statement)
   - About us & founding story (why the company exists, not corporate clichés)
   - Growth timeline / milestones (designed as a visual path, not a dry date list)
   - Group structure or business lines (for holding groups, show how units connect)
   - Services & capabilities (plain explanation of each service and who it helps — never opaque jargon)
   - Proof: key numbers, selected projects or case snapshots
   - Partners, certifications & awards (only verified ones)
   - Leadership / team (when it builds trust)
   - Contact & clear next step
3. **Turn numbers and milestones into visuals.** Never bury a headline metric (such as "18% growth" or a 10-year expansion path) inside a dense paragraph. Pull it out as a dedicated stat callout or visual cue beside a tight two-line caption.
4. **Write to the layout.** Keep every block scannable: short headline, tight body copy (40–90 words per section on a spread), and an explicit **Visual note** telling the designer what photo, diagram, path or icon supports that exact text.
5. **Respect language register.** If the profile is bilingual (Arabic and English), write each version natively with matching structure and verified numbers — never produce stiff word-for-word Arabic.
6. **Optional bonus web view.** When the person wants a web preview alongside the PDF/print version, structure the same sections into a clean, scrollable page outline (hero, proof strip, story, services grid, projects, contact) with zero extra invented claims.

Use `templates/company-profile-outline.md` to lay out the profile.

## Avoid

- Empty openings ("Since our establishment, we strive for excellence and leadership in all fields").
- Inventing client counts, percentages, years, awards or project names.
- Cramming four services onto one crowded page without hierarchy.

@@@ en file templates/company-profile-outline.md
# Company profile: [Company / Group name]

Format target: [PDF / Print / Bonus web page]
Language(s): [Arabic / English / Bilingual]
Primary reader: [e.g. Enterprise buyers / Partners / Investors]

## Page map

### Page 1 — Cover
- **Headline:** [Company name + sharp positioning line]
- **Visual cue:** [Hero visual mood, brand colour usage, logo placement]

### Page 2 — About us & story
- **Section title:** [Title]
- **Copy (60–90 words):** [Clear origin, purpose and what sets the company apart]
- **Visual cue:** [Editorial photo or clean brand graphic]

### Page 3 — Milestones & growth
- **Key milestones:** [Year — milestone, verified only]
- **Visual cue:** [Visual path / curve / milestone flow rather than a plain text list]

### Page 4–N — Services / Business units
- **Service / Unit:** [Name]
- **Plain explanation (40–60 words):** [What it solves, how it works, who it serves]
- **Proof / Stat callout:** [Single verified figure or outcome, pulled out visually]
- **Visual cue:** [Diagram, project photo or icon system]

### Track record, partners & certifications
- **Selected projects / clients:** [Verified list]
- **Awards & certifications:** [Verified list, or omit section if none]

### Closing — Contact & next step
- **Call to action:** [One clear way to start a conversation]
- **Details:** [Verified website, email, phone, locations]

## Missing client inputs to confirm
- [List every `[ASK CLIENT]` item cleanly for account management]

@@@ ar
name: ملف-شركة-تعريفي
title: مخطط ملف الشركة التعريفي
description: يخطّط ويكتب ملفًا تعريفيًا متكاملًا لشركة أو مجموعة، بمحتوى متناغم مع الإشارات البصرية للـ PDF والطباعة أو صفحة الويب.

@@@ ar instructions
## متى تُستعمل

عندما يحتاج الشخص إلى ملف تعريفي لشركة أو مجموعة قابضة — وثيقة سردية متقنة (PDF أو كتيّب مطبوع أو عرض تقديمي أو صفحة ويب إضافية) تشرح من هي الشركة، وماذا تقدّم، ومحطاتها، ولماذا يثق بها العميل أو الشريك.

## سير العمل (النص والتخطيط البصري معًا)

1. **تحقّق من الملخّص أولًا.** لا تبدأ الصياغة قبل وضوح الغرض (مستثمر، عميل مؤسسي، مناقصة، شريك)، والخدمات الأساسية، والمحطات الحقيقية، والبراهين المؤكدة. ضع علامة صريحة `[يُسأل العميل: ...]` لكل حقيقة ناقصة ولا تملأها بحشو عام.
2. **ارسم خريطة الصفحات قبل الكتابة.** حدّد تسلسل الصفحات ووظيفة كل صفحة. الملف القوي يقع عادة بين 8 و16 صفحة مركّزة، لا كتيّبًا مترهّلًا:
   - الغلاف وعبارة التموضع (من أنتم في سطر واحد حاد)
   - من نحن وقصة التأسيس (سبب الوجود بعيدًا عن العبارات المكرورة)
   - المسار التاريخي والمحطات (بصيغة مسار بصري لا قائمة تواريخ جافة)
   - هيكل المجموعة أو قطاعات الأعمال (للشركات القابضة: كيف تتكامل الوحدات)
   - الخدمات والقدرات (شرح بسيط وواضح لكل خدمة ولمن تفيد، بلا تعقيد لفظي)
   - البراهين: أرقام رئيسية، ومشاريع مختارة، أو نماذج أثر
   - الشركاء والشهادات والجوائز (المؤكد منها فقط)
   - القيادة أو الفريق (حين يعزّز الثقة)
   - التواصل والخطوة التالية الواضحة
3. **حوّل الأرقام والمحطات إلى عناصر بصرية.** لا تدفن رقمًا محوريًا (مثل نسبة نمو 18% أو مسار توسع لعشر سنوات) داخل فقرة طويلة؛ أبرزه كعنصر بصري مستقل مع تعليق مكثّف من سطرين.
4. **اكتب على مقاس التصميم.** اجعل كل فقرة قابلة للمسح السريع: عنوان قصير، ونص مركز (40 إلى 90 كلمة لكل قسم في الصفحة)، ومعه **توجيه بصري** يبيّن للمصمّم نوع الصورة أو الرسم التوضيحي أو المسار الداعم للنص.
5. **احترم مستوى اللغة.** إذا كان الملف ثنائي اللغة (عربي وإنجليزي)، فاكتب كل نسخة بروح لغتها مع تطابق البنية والأرقام الموثّقة، وتجنب الترجمة الحرفية الثقيلة.
6. **نسخة ويب إضافية اختيارية.** إذا رغب الشخص في صفحة ويب مرافقة للـ PDF أو الطباعة، حوّل الأقسام نفسها إلى هيكل صفحة واضح ومتدرج دون اختلاق أي ادعاء إضافي.

استعمل القالب `قوالب/مخطط-ملف-الشركة.md` لتنظيم الملف.

## ما يُتجنّب

- الافتتاحيات المستهلكة («منذ تأسيسنا نسعى للريادة والتميّز في شتى المجالات»).
- اختلاق أعداد العملاء أو النسب المئوية أو السنوات أو الجوائز أو أسماء المشاريع.
- حشر أربع خدمات في صفحة مزدحمة بلا تسلسل بصري واضح.

@@@ ar file قوالب/مخطط-ملف-الشركة.md
# الملف التعريفي: [اسم الشركة / المجموعة]

الصيغة المستهدفة: [PDF / طباعة / صفحة ويب إضافية]
اللغة: [العربية / الإنجليزية / ثنائي اللغة]
القارئ الأساسي: [مثلًا: عملاء الشركات / الشركاء / المستثمرون]

## خريطة الصفحات

### الصفحة 1 — الغلاف
- **العنوان:** [اسم الشركة + عبارة تموضع دقيقة]
- **التوجيه البصري:** [روح الصورة الرئيسية، توظيف ألوان الهوية، موضع الشعار]

### الصفحة 2 — من نحن والقصة
- **عنوان القسم:** [العنوان]
- **النص (60–90 كلمة):** [النشأة، الغرض، وما يميّز الشركة فعلًا]
- **التوجيه البصري:** [صورة تحريرية أو تكوين بصري نظيف]

### الصفحة 3 — المسار والمحطات
- **المحطات المؤكدة:** [السنة — الإنجاز، المؤكد فقط]
- **التوجيه البصري:** [مسار بصري منحني أو خط زمني حيوي بدل قائمة نصية جافة]

### الصفحات 4 إلى N — الخدمات / قطاعات الأعمال
- **الخدمة / القطاع:** [الاسم]
- **شرح مبسّط (40–60 كلمة):** [ما المشكلة التي يحلّها، وكيف يعمل، ولمن يُقدَّم]
- **إبراز رقمي / برهان:** [رقم موثّق واحد يُبرز بصريًا]
- **التوجيه البصري:** [رسم توضيحي أو صورة مشروع أو نظام أيقونات]

### المشاريع والشركاء والشهادات
- **مشاريع وعملاء مختارون:** [قائمة مؤكدة]
- **الشهادات والجوائز:** [قائمة مؤكدة، أو يُحذف القسم إن لم توجد]

### الختام — التواصل والخطوة التالية
- **دعوة واضحة للفعل:** [أبسط طريقة لبدء الحديث]
- **البيانات:** [الموقع والبريد والهاتف والفروع المؤكدة]

## معطيات ناقصة للتأكيد مع العميل
- [قائمة منظّمة بكل بند يحمل `[يُسأل العميل]` لمسؤول الحساب]
