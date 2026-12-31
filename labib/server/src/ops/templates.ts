import type { MailLang } from '../adapters/messaging/template';

/**
 * Drafts of what the team does in the rare, serious cases (`policy` records): general steps, to be read, changed and
 * approved by the owner, and by a lawyer where the law decides. The team's own names, numbers and passwords never go here:
 * this file is public.
 */
interface Draft { id: string; title: Record<MailLang, string>; body: Record<MailLang, string> }

const DRAFTS: Draft[] = [
  {
    id: 'breach',
    title: { ar: 'تسرّب بيانات شخصية', en: 'Personal data got out' },
    body: {
      ar: `1. أوقف التسرّب: أغلق الطريق الذي خرجت منه البيانات، وغيّر المفاتيح وكلمات المرور المتأثرة.
2. افتح سجل «تسرّب بيانات» في اللوحة فورا. من لحظة العلم به تبدأ مهلة 72 ساعة.
3. اكتب ما حدث: متى، وأي بيانات، وكم شخصا تأثر، وكيف عُرف الأمر. لا تنسخ البيانات نفسها.
4. أبلغ الهيئة السعودية للبيانات والذكاء الاصطناعي (سدايا) خلال 72 ساعة، ولو لم تكتمل الصورة. تُضاف التفاصيل لاحقا.
5. إذا كان في الأمر ضرر على أصحاب البيانات فأخبرهم دون تأخير: ماذا حدث، وماذا فعلنا، وماذا عليهم أن يفعلوا.
6. احتفظ بالسجلات والأدلة كما هي، ولا تحذف شيئا.
7. بعد انتهاء الأمر، اكتب السبب وما تغيّر حتى لا يتكرر.`,
      en: `1. Stop it: close the way the data got out, and change the keys and passwords involved.
2. Open a “Data breach” record in the panel at once. The 72 hours start when we learn of it.
3. Write down what happened: when, which data, how many people, and how we found out. Don’t copy the data itself.
4. Tell the Saudi Data and AI Authority (SDAIA) within 72 hours, even if not everything is known yet. Details can follow.
5. If people may be harmed, tell them without delay: what happened, what we did, and what they should do.
6. Keep the logs and the evidence as they are. Delete nothing.
7. When it is over, write down the cause and what changed so it doesn’t happen again.`,
    },
  },
  {
    id: 'authority',
    title: { ar: 'جهة رسمية تطلب بيانات عميل', en: 'An official body asks for a customer’s data' },
    body: {
      ar: `1. لا تعط أي معلومة بالهاتف أو برسالة. اطلب خطابا رسميا فيه اسم الجهة ورقم المعاملة والسند النظامي.
2. تحقق من الجهة باتصال على رقمها المعلن، لا على الرقم المكتوب في الخطاب.
3. افتح سجل «طلب جهة رسمية» في اللوحة، واكتب الرقم والتاريخ والمهلة.
4. اعرض الطلب على المالك والمحامي قبل الرد.
5. أعط ما طُلب بالضبط ولا تزد عليه. المحادثات وملفات العميل ليست في خادم الحسابات، بل على كمبيوتره أو كمبيوتره السحابي.
6. أخبر العميل بالطلب ما لم يمنع النظام ذلك.
7. اكتب في السجل ما سُلّم ومتى ولمن.`,
      en: `1. Give nothing by phone or in a chat. Ask for an official letter with the body’s name, a case number and the legal ground.
2. Check that it is real by calling the number the body publishes, not the one in the letter.
3. Open an “Official request” record in the panel with the number, the date and the deadline.
4. Show it to the owner and the lawyer before answering.
5. Give exactly what was asked for and nothing more. Chats and files are not on the accounts server: they are on the customer’s own computer or cloud computer.
6. Tell the customer, unless the law forbids it.
7. Write down what was given, when and to whom.`,
    },
  },
  {
    id: 'partners',
    title: { ar: 'خلاف بين شركاء على حساب شركة', en: 'Partners disagree over a company’s account' },
    body: {
      ar: `1. لا تنحز لأحد، ولا تنقل الملكية بطلب هاتفي أو برسالة بريد وحدها.
2. اطلب السجل التجاري الساري وما يثبت صفة الطالب: عقد التأسيس أو تفويضا موثقا.
3. إذا اتفق المشرف الحالي على النقل، ينقل هو الإشراف من صفحة الفريق.
4. إذا اختلفوا، فأبق الحساب كما هو ولا تحذف شيئا، وأخبر الطرفين أن النقل يحتاج مستندا رسميا أو حكما.
5. بعد وصول المستند، غيّر المشرف من صفحة الفريق في اللوحة واكتب السبب، وأخبر المشرف السابق بالبريد.
6. إذا كان أحدهم يضر بالبيانات الآن، فاعرض الأمر على المالك ليقرر إيقاف الحساب مؤقتا.`,
      en: `1. Take no side, and never hand over an account on a phone call or an email alone.
2. Ask for the current commercial registration and proof of the person’s role: the articles of association or a notarised authorisation.
3. If the current admin agrees, they hand over the role themselves on the team’s page.
4. If they disagree, leave the account as it is, delete nothing, and tell both sides that a change needs an official document or a ruling.
5. When the document comes, change the admin on the team’s page in the panel with the reason, and tell the former admin by email.
6. If someone is damaging the data now, take it to the owner, who decides whether to suspend the account for a while.`,
    },
  },
  {
    id: 'death',
    title: { ar: 'وفاة صاحب حساب', en: 'An account’s owner has died' },
    body: {
      ar: `1. عزّ أهله أولا، واكتب لهم بلطف واختصار.
2. أوقف تجديد الباقة حتى لا يُخصم شيء، ولا تحذف الحساب.
3. اطلب شهادة الوفاة وصك حصر الورثة، ومن يمثلهم بوكالة.
4. لا تفتح محادثاته أو ملفاته لأحد قبل ذلك. فيها ما قد يخص أشخاصا آخرين.
5. بعد التحقق، يختار الورثة: نسخة من الملفات، أو حذف الحساب، أو كلاهما.
6. إذا دُفعت باقة بعد الوفاة فأعد المبلغ.
7. اكتب ما تم في السجل، واحذف نسخ المستندات بعد انتهاء الطلب.`,
      en: `1. Offer condolences first, and write kindly and briefly.
2. Stop the plan’s renewal so nothing is charged. Don’t delete the account.
3. Ask for the death certificate, the deed that names the heirs, and who represents them.
4. Open no chats or files to anyone before that. Some of what is there may be about other people.
5. Once checked, the heirs choose: a copy of the files, the account’s deletion, or both.
6. If a plan was paid after the death, give the money back.
7. Write down what was done, and delete the copies of the documents when it is finished.`,
    },
  },
  {
    id: 'impersonation',
    title: { ar: 'شخص ينتحل اسم لبيب', en: 'Someone pretends to be Labib' },
    body: {
      ar: `1. احفظ الدليل: صورة من الصفحة أو الرسالة، والرابط، والتاريخ.
2. بلّغ المنصة التي ظهر فيها الحساب أو الموقع المنتحل، وبلّغ مسجّل النطاق إن كان موقعا.
3. إن كان فيه احتيال مالي فبلّغ الجهات الأمنية من تطبيق «كلنا أمن».
4. راجع صفحة «القنوات الرسمية» في الموقع، وتأكد أنها تذكر كل حساباتنا.
5. إذا تواصل المنتحل مع عملائنا، فاكتب لهم تنبيها قصيرا: لبيب لا يطلب رمز الدخول ولا رقم البطاقة في رسالة.
6. إذا دفع عميل للمنتحل، فساعده في مخاطبة بنكه سريعا.`,
      en: `1. Keep the evidence: a picture of the page or message, its address and the date.
2. Report it to the platform it is on, and to the domain’s registrar if it is a website.
3. If money was taken, report it to the police with the “Kollona Amn” app.
4. Check that the “Official channels” page on the website lists all our accounts.
5. If they wrote to our customers, send a short warning: Labib never asks for a sign-in code or a card number in a message.
6. If a customer paid them, help the customer reach their bank quickly.`,
    },
  },
];

export const policyDrafts = (lang: MailLang): { id: string; title: string; body: string }[] => DRAFTS.map((d) => ({ id: d.id, title: d.title[lang], body: d.body[lang] }));
