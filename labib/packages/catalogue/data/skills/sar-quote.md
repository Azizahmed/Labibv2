@@@ labib-catalogue-entry 1
kind: skill
id: sar-quote
version: 1
tags: sales, money, saudi, tax
languages: en, ar

@@@ en
name: sar-quote
title: Quote in SAR with VAT
description: Drafts a price quotation for a Saudi customer in riyals, with VAT shown on its own line, validity, payment terms and the seller's details, in Arabic, English or both.

@@@ en instructions
## When to use

The person needs to send a customer a price quotation (عرض سعر): for a government entity, a company, or an individual in Saudi Arabia. A quotation is not a tax invoice, but customers compare it line by line with the invoice that follows, so it must add up the same way.

## The VAT rate

The standard VAT rate in Saudi Arabia was 15% when this skill was written. Before using it, check the current rate on zatca.gov.sa and note the date you checked (see `saudi-official-sources`). Some goods and services are zero-rated or exempt; if a line might be one of them, mark it and tell the person to confirm with ZATCA or their accountant. Never decide an exemption yourself.

If the seller is not registered for VAT, the quotation shows no VAT and must not look like it charges VAT.

## Gather

1. Seller: the establishment's name as on its commercial registration, CR number, VAT number if registered, address, contact person. (The person types these; do not invent or guess numbers.)
2. Customer: name, and for a business, its VAT number if they want it shown.
3. Lines: description, quantity, unit, unit price before VAT, any discount.
4. Terms: validity (for example 15 or 30 days), payment terms, delivery time and place, warranty.
5. Language: Arabic, English or both. Government entities usually expect Arabic.

## Calculate

For each line: quantity × unit price − discount = line total before VAT. Then:

- Subtotal before VAT
- VAT at the rate checked today, on the taxable subtotal
- Total including VAT

Round each amount to two decimal places (halalas) at the line level, then add. Show the arithmetic in a short note to the person (not on the quotation) so they can check it. Write amounts as `1,250.00 SAR` in English and `1,250.00 ريال` in Arabic, and add the total in words in Arabic when the customer is a government entity.

## Write

Use `templates/quotation.md`. Keep the description of each line concrete enough that the customer cannot misread what is included. Put exclusions in plain words.

## Guardrails

You draft; the person reviews and sends. Never send a quotation, and never change a price the person set without saying so. A quotation commits the seller once accepted, so remind them to check the prices, validity and terms before sending. This is not tax advice.

@@@ en file templates/quotation.md
# Price quotation

Quotation no.: [ ]   Date: [ ]   Valid until: [ ]

**From:** [establishment name] · CR [ ] · VAT no. [ ] · [address] · [contact]
**To:** [customer] · [VAT no. if shown] · [attention of]

| # | Description | Qty | Unit | Unit price (SAR) | Discount | Total before VAT (SAR) |
|---|---|---|---|---|---|---|
| 1 | | | | | | |

| | SAR |
|---|---|
| Subtotal before VAT | |
| VAT ([rate]%) | |
| **Total including VAT** | |

**Payment terms:** [ ]
**Delivery:** [time, place]
**Includes:** [ ]
**Does not include:** [ ]
**Warranty:** [ ]

This quotation is valid until [date]. Prices in Saudi riyals.

@@@ ar
name: عرض-سعر-بالريال
title: عرض سعر بالريال مع الضريبة
description: يصوغ عرض سعر لعميل في السعودية بالريال، تظهر فيه ضريبة القيمة المضافة في سطر مستقل، مع مدة السريان وشروط الدفع وبيانات البائع، بالعربية أو الإنجليزية أو بهما.

@@@ ar instructions
## متى تُستعمل

يحتاج الشخص إلى إرسال عرض سعر لعميل: جهة حكومية، أو شركة، أو فرد في السعودية. وعرض السعر ليس فاتورة ضريبية، لكن العميل يقارنه بندًا ببند بالفاتورة التي تليه، فلا بد أن تُجمع أرقامه بالطريقة نفسها.

## نسبة الضريبة

كانت النسبة الأساسية لضريبة القيمة المضافة في السعودية 15% حين كُتبت هذه المهارة. وقبل استعمالها تحقق من النسبة الحالية في zatca.gov.sa واذكر تاريخ تحققك (انظر مهارة `saudi-official-sources`). وبعض السلع والخدمات خاضعة لنسبة الصفر أو معفاة؛ فإن احتمل بندٌ ذلك فعلّمه، واطلب من الشخص أن يتأكد من الهيئة أو من محاسبه. ولا تقرر الإعفاء بنفسك أبدًا.

وإن لم يكن البائع مسجلًا في ضريبة القيمة المضافة فلا يُظهر العرض ضريبة، ولا يجوز أن يبدو كأنه يحتسبها.

## اجمع

1. البائع: اسم المنشأة كما في سجلها التجاري، ورقم السجل، والرقم الضريبي إن كانت مسجلة، والعنوان، والشخص المسؤول. (الشخص يكتب هذه البيانات، ولا تخترع رقمًا ولا تخمّنه.)
2. العميل: اسمه، والرقم الضريبي للمنشأة إن أرادت إظهاره.
3. البنود: الوصف، والكمية، والوحدة، وسعر الوحدة قبل الضريبة، وأي خصم.
4. الشروط: مدة السريان (مثل 15 أو 30 يومًا)، وشروط الدفع، ومدة التسليم ومكانه، والضمان.
5. اللغة: العربية أو الإنجليزية أو كلتاهما. والجهات الحكومية تتوقع العربية في الغالب.

## احسب

لكل بند: الكمية × سعر الوحدة − الخصم = إجمالي البند قبل الضريبة. ثم:

- المجموع قبل الضريبة
- ضريبة القيمة المضافة بالنسبة التي تحققت منها اليوم، على المجموع الخاضع للضريبة
- الإجمالي شاملًا الضريبة

قرّب كل مبلغ إلى منزلتين عشريتين (الهللات) على مستوى البند، ثم اجمع. واعرض طريقة الحساب في ملاحظة قصيرة للشخص (لا في العرض نفسه) ليراجعها. واكتب المبالغ هكذا: `1,250.00 ريال` بالعربية و`1,250.00 SAR` بالإنجليزية، وأضف الإجمالي كتابةً بالعربية حين يكون العميل جهة حكومية.

## اكتب

استعمل `قوالب/عرض-سعر.md`. واجعل وصف كل بند محددًا بما يكفي لئلا يُساء فهم ما يشمله، واذكر ما لا يشمله بكلام صريح.

## الضوابط

أنت تصوغ، والشخص يراجع ويرسل. فلا ترسل عرض سعر أبدًا، ولا تغيّر سعرًا حدده الشخص دون أن تقول ذلك. وعرض السعر يُلزم البائع إذا قُبل، فذكّره بمراجعة الأسعار ومدة السريان والشروط قبل الإرسال. وهذا ليس استشارة ضريبية.

@@@ ar file قوالب/عرض-سعر.md
# عرض سعر

رقم العرض: [ ]   التاريخ: [ ]   ساري حتى: [ ]

**من:** [اسم المنشأة] · السجل التجاري [ ] · الرقم الضريبي [ ] · [العنوان] · [المسؤول]
**إلى:** [العميل] · [الرقم الضريبي إن أُظهر] · [عناية]

| # | الوصف | الكمية | الوحدة | سعر الوحدة (ريال) | الخصم | الإجمالي قبل الضريبة (ريال) |
|---|---|---|---|---|---|---|
| 1 | | | | | | |

| | ريال |
|---|---|
| المجموع قبل الضريبة | |
| ضريبة القيمة المضافة ([النسبة]%) | |
| **الإجمالي شاملًا الضريبة** | |

**شروط الدفع:** [ ]
**التسليم:** [المدة، والمكان]
**يشمل:** [ ]
**لا يشمل:** [ ]
**الضمان:** [ ]

هذا العرض ساري المفعول حتى [التاريخ]. والأسعار بالريال السعودي.
