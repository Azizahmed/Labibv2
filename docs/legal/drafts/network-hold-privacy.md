<!--
  DRAFT approved by the owner on 2026-12-04; next, the lawyer's review with the rest of privacy.md. Not on the site: labib/site
  reads only the files named in docs/legal/README.md. It describes the network hold's level 2 (docs/design/network-hold.md
  §3.2, §5 and §11), built on Azizahmed/nh-level2 and live on no computer yet; it goes into privacy.md only when that
  ships. Proposed place: a new bullet at the end of §5 "ما لا نجمعه" / "What we don't collect", or a short section of its
  own after §5. Every sentence is what the code does today: the services are net-rules.json's level 2 list, "in memory,
  never written" is labib-egress (checked by the canary test), the certificate is ca.rs.
-->
# مسودة: فقرة الإيقاف المؤقت على الشبكة في سياسة الخصوصية

> **مسودة** وافق عليها المالك في 2026-12-04، وتنتظر مراجعة المحامي مع بقية سياسة الخصوصية.

**ما يقرؤه لبيب من طلبات وكلائك ليمسك الإرسال.** على الكمبيوتر السحابي، يمسك لبيب ما يرسله وكلاؤك أو ينشرونه أو يدفعونه أو يحذفونه في خدمات محددة (GitHub وGmail وOutlook وSlack وDiscord وTelegram وStripe وX) مدة عدٍّ تنازلي تستطيع خلاله التراجع. ليفرّق بين القراءة والإرسال، يقرأ برنامج لبيب على ذلك الكمبيوتر نوع الطلب وعنوانه في طلبات وكلائك إلى هذه الخدمات وحدها، ولطلبات GraphQL في GitHub كلمة العملية من أول 4 كيلوبايت من الطلب. يجري ذلك في الذاكرة على كمبيوترك فقط: لا يُحفظ محتوى الطلب ولا الرموز ولا الرسائل ولا الملفات في أي سجل أو ملف، ولا يصلنا شيء منها. البطاقة التي تراها تذكر الخدمة والإجراء، واسم المستودع حين تسمح القاعدة بذلك، ولا تذكر نص ما يُرسل. لهذا تثق برامج الوكلاء وحدها على ذلك الكمبيوتر بشهادة ينشئها لبيب من جديد عند كل تشغيل، لا تصلح إلا لهذه الخدمات، ومدتها سبعة أيام على الأكثر، ومفتاحها في الذاكرة فقط ولا يُكتب على القرص. البرنامج الذي يرفض هذه الشهادة يُمسك اتصاله كله بدل قراءته. لا يقرأ لبيب شيئًا من متصفحك أو طرفيتك أو من حركة لبيب نفسه.

---

# Draft: the network hold's paragraph for the privacy policy (English)

> **DRAFT** approved by the owner on 2026-12-04, awaiting the lawyer's review with the rest of the privacy policy.

**What Labib reads of your agents' requests to hold sending.** On your cloud computer, Labib holds what your agents send, post, pay or delete on a short list of services (GitHub, Gmail, Outlook, Slack, Discord, Telegram, Stripe and X) for a countdown you can undo. To tell a read from a send, Labib's software on that computer reads the method and address of your agents' requests to those services only, and for GitHub's GraphQL requests, the operation word in the first 4 KB of the request. This happens in memory on your computer only: no request content, token, message or file is written to any log or file, and none of it reaches us. The card you see names the service and the action, and the repository where the rule allows it, never the text being sent. For this, your agents' programs on that computer, and nothing else, trust a certificate Labib makes fresh each time it starts, which works only for those services, lasts at most seven days, and whose key is kept in memory and never written to disk. A program that refuses that certificate has its whole connection held instead of read. Labib reads nothing from your browser, your terminals or Labib's own traffic.
