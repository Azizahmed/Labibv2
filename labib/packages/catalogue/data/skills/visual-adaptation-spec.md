@@@ labib-catalogue-entry 1
kind: skill
id: visual-adaptation-spec
version: 1
tags: agency, design, marketing
languages: en, ar

@@@ en
name: visual-adaptation-spec
title: Visual direction and adaptations
description: Turns a creative concept into layout hierarchy, motion beats and multi-format adaptations across print, social and web.

@@@ en instructions
## When to use

The team has an approved brief or hero creative direction and needs structured visual specs: layout architecture for a profile or deck, multi-size campaign adaptations (stories, feeds, banners, print), or motion/video storyboards.

## Core discipline

Think like a multidisciplinary senior designer covering graphic layout, video editing rhythm and motion direction:

1. **Start from the hierarchy, not decoration.** For every layout or frame, define the exact reading order: (1) anchor visual or headline stat, (2) main headline, (3) supporting line, (4) brand mark or call to action.
2. **Keep Arabic and English layouts native.** Arabic spreads and frames read right-to-left (mirror directional cues, timelines, arrows and visual weight — do not just drop Arabic text into a left-to-right template).
3. **Solve adaptations systematically.** Agencies lose hours resizing one hero visual into ten formats. Define safe zones, headline character ceilings per ratio, focal-point crop rules and what element drops first on smaller sizes.
4. **Make data and timelines visual.** Replace dense bullet walls with clear visual structures (milestone paths, comparison strips, hero stat callouts, clean grids) and explain *why* each visual choice fits the brand's character.
5. **Storyboard motion cleanly.** When output includes short video or motion graphics, specify hook frame (0–2s), pacing beats, on-screen text (short enough to read aloud in time), audio/SFX note and end frame.

Use `templates/adaptation-matrix.md` to deliver crisp, build-ready specs.

## Output rules

- If the person asks for an HTML/SVG preview, slide layout or printable layout file, build it cleanly with consistent brand tokens (palette, typography scale, spacing) and verify visual alignment.
- Never invent brand guidelines the client has not shared; if colours or fonts are missing, propose a clear starting palette and label it as a proposal.
- Flag immediately when copy is too long for a target format and give the copywriter an exact word or character ceiling.

@@@ en file templates/adaptation-matrix.md
# Visual direction and adaptation spec: [Project]

Brand tokens: [Primary / Secondary / Accent colours, Arabic & English font direction, photography mood]

## 1. Hero concept & art direction
- **Visual anchor:** [What draws the eye first and why it fits the brand]
- **Layout grid & reading flow:** [RTL / LTR flow, white-space balance, stat/milestone treatment]

## 2. Format adaptation matrix

| Format | Dimensions / Ratio | Focal crop rule | Max headline length | What changes vs. hero |
|---|---|---|---|---|
| Feed square / portrait | 1080×1350 (4:5) | [Subject centred / upper third] | [e.g. 6 words] | [Keep stat + CTA] |
| Story / Reel | 1080×1920 (9:16) | [Safe top/bottom UI margins] | [e.g. 5 words] | [Vertical stack] |
| Web / Landscape banner | 1920×1080 (16:9) | [Split visual + copy half] | [e.g. 8 words] | [Side-by-side layout] |
| Print / PDF spread | A4 / 16:9 | [Bleed & margin rules] | [Page-level budget] | [Full hierarchy] |

## 3. Motion / video beats (if applicable)

| Time | Visual / camera / motion | On-screen text | Audio / pacing note |
|---|---|---|---|
| 0–2s (Hook) | [...] | [...] | [...] |
| 2–8s (Core) | [...] | [...] | [...] |
| 8–12s (Payoff) | [...] | [...] | [...] |

## 4. Handoff notes for copywriter & QA
- [Exact text trim requests or alignment checks]

@@@ ar
name: مواصفات-التكييف-البصري
title: التوجيه البصري ومصفوفة التكييف
description: يحوّل الفكرة الإبداعية إلى تسلسل بصري ومشاهد حركة وتكييفات متعدّدة المقاسات للطباعة والمنصات والويب.

@@@ ar instructions
## متى تُستعمل

عندما يتوفر لدى الفريق ملخّص معتمد أو فكرة بصرية رئيسية ويحتاج إلى مواصفات تصميم واضحة: بنية صفحات ملف شركة أو عرض، أو تكييفات حملة على مقاسات متعددة (منشورات، قصص، لافتات، مطبوعات)، أو مخطط مشاهد للفيديو والموشن غرافيك.

## منهج العمل

فكّر كمصمّم خبير يجمع بين التصميم الغرافيكي وإيقاع المونتاج وتوجيه الحركة:

1. **ابدأ بالتسلسل البصري لا بالزخرفة.** حدّد لكل صفحة أو إطار ترتيب القراءة بدقة: (1) العنصر البصري أو الرقم الأبرز، (2) العنوان الرئيسي، (3) السطر الداعم، (4) الشعار أو الدعوة للفعل.
2. **اجعل التصميم العربي أصيل الاتجاه.** الصفحات والإطارات العربية تُقرأ من اليمين إلى اليسار؛ اعكس اتجاه المسارات الزمنية والأسهم وتوزيع الكتلة البصرية ولا تكتفِ بسكب نص عربي داخل قالب إنجليزي.
3. **عالج التكييفات بمنهجية واحدة.** تضيع ساعات طويلة في إعادة تكييف تصميم واحد إلى عشرة مقاسات؛ حدّد مناطق الأمان، والحد الأقصى لطول العنوان في كل نسبة، وقاعدة قصّ نقطة التركيز، وما العنصر الذي يُختصر أولًا في المقاسات الصغيرة.
4. **حوّل البيانات والمحطات إلى شكل بصري.** استبدل جدران النقاط بتراكيب بصرية واضحة (مسار محطات، شريط مقارنة، إبراز رقمي، شبكة نظيفة) واشرح *لماذا* يناسب هذا الاختيار شخصية العلامة.
5. **خطّط مشاهد الفيديو بوضوح.** عند وجود فيديو قصير أو موشن غرافيك، حدّد لقطة الخطاف (أول ثانيتين)، وإيقاع المشاهد، والنص الظاهر على الشاشة (قصيرًا يُقرأ في زمنه)، والصوت، وإطار الختام.

استعمل القالب `قوالب/مصفوفة-التكييف-البصري.md` لتسليم مواصفات واضحة وقابلة للتنفيذ.

## قواعد التسليم

- إذا طلب الشخص معاينة HTML/SVG أو هيكل صفحة قابلة للطباعة، ابنِها بنظام ألوان وخطوط ومسافات متسق وتحقق من المحاذاة البصرية.
- لا تختلق دليل هوية لم يقدّمه العميل؛ وإن غابت الألوان أو الخطوط فاقترح لوحة بداية واضحة وصنّفها بوصفها مقترحًا.
- نبّه الكاتب فورًا حين يكون النص أطول من سعة المقاس، وأعطه سقفًا دقيقًا للكلمات أو الأحرف.

@@@ ar file قوالب/مصفوفة-التكييف-البصري.md
# التوجيه البصري ومصفوفة التكييف: [المشروع]

عناصر الهوية: [الألوان الأساسية والثانوية، توجه الخطوط العربية والإنجليزية، طابع الصور]

## 1. المفهوم الرئيسي والتوجيه الفني
- **نقطة الجذب الأولى:** [ما يستوقف العين أولًا ولماذا ينسجم مع العلامة]
- **الشبكة واتجاه القراءة:** [تدفق يمين-إلى-يسار أو العكس، توازن الفراغ، معالجة الأرقام والمحطات]

## 2. مصفوفة تكييف المقاسات

| المقاس | الأبعاد / النسبة | قاعدة القص والتركيز | أقصى طول للعنوان | ما يتغير عن التصميم الرئيسي |
|---|---|---|---|---|
| منشور عمودي | 1080×1350 (4:5) | [تمركز العنصر / الثلث العلوي] | [مثلًا: 6 كلمات] | [إبقاء الرقم والدعوة للفعل] |
| قصة / ريل | 1080×1920 (9:16) | [هوامش أمان لواجهة التطبيق] | [مثلًا: 5 كلمات] | [ترتيب عمودي مختصر] |
| لافتة / ويب | 1920×1080 (16:9) | [تقسيم بصري ونصي متوازن] | [مثلًا: 8 كلمات] | [توزيع أفقي جنباً إلى جنب] |
| صفحة طباعة / PDF | A4 / 16:9 | [الهوامش والقص الطباعي] | [ميزانية الصفحة] | [التسلسل الكامل] |

## 3. مشاهد الحركة / الفيديو (إن وُجدت)

| الزمن | الصورة / الحركة | النص على الشاشة | ملاحظة الصوت والإيقاع |
|---|---|---|---|
| 0–2 ث (الخطاف) | [...] | [...] | [...] |
| 2–8 ث (الرسالة) | [...] | [...] | [...] |
| 8–12 ث (الختام) | [...] | [...] | [...] |

## 4. ملاحظات للكاتب ومراجعة الجودة
- [طلبات اختصار النص بدقة أو نقاط التحقق من المحاذاة]
