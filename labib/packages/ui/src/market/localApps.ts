/**
 * The Marketplace's Apps pane for a business in Saudi Arabia: the apps it uses every day first, on shelves named for
 * what they do, each with a line in Arabic and English. The directory itself is 1,500 apps, most used in the world first,
 * in English and led by developer tools, so a shop's owner met «Developer Tools» before their own email.
 *
 * Every app here can really be connected (the directory's list of apps that can't is checked by a test): an app that
 * can't, however well known, is not promised.
 */
import { getLocale } from '@appubot/chat-core';

export type LocalShelfId = 'mail' | 'calendar' | 'files' | 'money' | 'customers' | 'social' | 'work';

/** the shelves in order, each with its apps (the directory's slugs) */
export const LOCAL_SHELVES: readonly { id: LocalShelfId; apps: readonly string[] }[] = [
  { id: 'mail', apps: ['gmail', 'outlook', 'whatsapp', 'telegram', 'microsoft_teams', 'slack'] },
  { id: 'calendar', apps: ['googlecalendar', 'googlemeet', 'zoom', 'calendly'] },
  { id: 'files', apps: ['googlesheets', 'excel', 'googledrive', 'one_drive', 'googledocs', 'dropbox'] },
  { id: 'money', apps: ['zoho_books', 'quickbooks', 'odoo', 'stripe'] },
  { id: 'customers', apps: ['zoho', 'hubspot', 'salesforce', 'zendesk', 'freshdesk', 'typeform'] },
  { id: 'social', apps: ['instagram', 'facebook', 'linkedin', 'youtube', 'canva', 'metaads'] },
  { id: 'work', apps: ['notion', 'trello', 'asana', 'clickup', 'monday', 'jira'] },
];

/** everything on the shelves, asked for in one call */
export const LOCAL_APPS: readonly string[] = LOCAL_SHELVES.flatMap((s) => s.apps);

/** an app's line: English, Arabic, and the Arabic words people search it by */
const LINES: Record<string, readonly [en: string, ar: string, find: string]> = {
  gmail: ['Read, sort and answer your Gmail.', 'قراءة بريد Gmail وترتيبه والرد عليه.', 'جيميل بريد ايميل إيميل قوقل جوجل'],
  outlook: ['Outlook mail and calendar for work.', 'بريد العمل والتقويم في Outlook.', 'اوتلوك أوتلوك بريد ايميل إيميل مايكروسوفت'],
  whatsapp: ['Message customers from your WhatsApp Business number.', 'مراسلة العملاء من رقم واتساب للأعمال.', 'واتساب واتس اب رسائل'],
  telegram: ['Send and read messages through a Telegram bot.', 'إرسال الرسائل واستقبالها عبر تيليجرام.', 'تيليجرام تلجرام تليقرام رسائل'],
  microsoft_teams: ['Chats, channels and meetings in Teams.', 'محادثات العمل وقنواته واجتماعاته في Teams.', 'تيمز مايكروسوفت اجتماعات'],
  slack: ['Your company’s channels and messages in Slack.', 'قنوات الشركة ورسائلها في Slack.', 'سلاك رسائل'],
  zoho_mail: ['Mail on your company’s own domain.', 'بريد الشركة بنطاقها الخاص.', 'زوهو بريد ايميل إيميل'],
  googlecalendar: ['See your appointments, book and move them.', 'عرض المواعيد وحجزها وتغييرها.', 'تقويم مواعيد قوقل جوجل'],
  googlemeet: ['Make meeting links and read their notes.', 'إنشاء روابط الاجتماعات وقراءة ملاحظاتها.', 'ميت اجتماع اجتماعات قوقل جوجل'],
  zoom: ['Schedule Zoom meetings and find their recordings.', 'جدولة اجتماعات Zoom والوصول إلى تسجيلاتها.', 'زوم اجتماع اجتماعات'],
  calendly: ['Let customers book a time with you.', 'صفحة يحجز منها العملاء موعدا معك.', 'كالندلي حجز مواعيد'],
  googlesheets: ['Read your tables, fill them in and total them.', 'قراءة الجداول وتعبئتها وحساب مجاميعها.', 'جداول شيت شيتس قوقل جوجل اكسل'],
  excel: ['Excel files on OneDrive: read and edit them.', 'قراءة ملفات Excel المحفوظة في OneDrive وتعديلها.', 'اكسل إكسل جداول مايكروسوفت'],
  googledrive: ['Find, open and share your files.', 'البحث في الملفات وفتحها ومشاركتها.', 'درايف ملفات قوقل جوجل'],
  one_drive: ['Your Microsoft files and folders.', 'ملفاتك ومجلداتك في مايكروسوفت.', 'ون درايف ملفات مايكروسوفت'],
  googledocs: ['Write documents and edit them.', 'كتابة المستندات وتعديلها.', 'مستندات دوكس قوقل جوجل'],
  googleslides: ['Make presentations.', 'إعداد العروض التقديمية.', 'عروض سلايدز قوقل جوجل'],
  dropbox: ['Files saved in Dropbox.', 'ملفاتك المحفوظة في Dropbox.', 'دروب بوكس ملفات'],
  zoho_books: ['Invoices, expenses and VAT.', 'الفواتير والمصروفات وضريبة القيمة المضافة.', 'زوهو محاسبة فواتير ضريبة'],
  quickbooks: ['Accounts, invoices and reports.', 'الحسابات والفواتير والتقارير المالية.', 'كويك بوكس محاسبة فواتير'],
  odoo: ['Sales, stock and accounts in Odoo.', 'المبيعات والمخزون والحسابات في Odoo.', 'اودو أودو محاسبة مخزون مبيعات'],
  stripe: ['Online payments and subscriptions.', 'المدفوعات الإلكترونية والاشتراكات.', 'سترايب دفع مدفوعات'],
  freshbooks: ['Invoices and hours for freelancers.', 'الفواتير وساعات العمل للمستقلين.', 'محاسبة فواتير'],
  zoho: ['Customers and deals in Zoho CRM.', 'العملاء والصفقات في Zoho CRM.', 'زوهو عملاء مبيعات'],
  hubspot: ['Customers, deals and follow-ups.', 'العملاء والصفقات ومتابعتها.', 'هبسبوت عملاء مبيعات'],
  salesforce: ['Customers and sales in Salesforce.', 'العملاء والمبيعات في Salesforce.', 'سيلزفورس عملاء مبيعات'],
  zendesk: ['Customer questions and support tickets.', 'استفسارات العملاء وتذاكر الدعم.', 'زندسك دعم عملاء تذاكر'],
  freshdesk: ['Support tickets and their answers.', 'تذاكر الدعم والرد عليها.', 'دعم عملاء تذاكر'],
  typeform: ['Forms and surveys, with their answers.', 'النماذج والاستبيانات وإجاباتها.', 'نماذج استبيان'],
  instagram: ['Posts, comments and numbers for a business account.', 'منشورات حساب الأعمال وتعليقاته وأرقامه.', 'انستقرام إنستغرام انستا منشورات'],
  facebook: ['Your page’s posts, comments and messages.', 'منشورات صفحتك وتعليقاتها ورسائلها.', 'فيسبوك منشورات'],
  linkedin: ['Write and publish posts on LinkedIn.', 'كتابة المنشورات ونشرها على LinkedIn.', 'لينكدإن لينكدن منشورات'],
  youtube: ['Your channel’s videos, comments and numbers.', 'مقاطع قناتك وتعليقاتها وأرقامها.', 'يوتيوب فيديو مقاطع'],
  canva: ['Designs for posts and presentations.', 'تصاميم المنشورات والعروض.', 'كانفا تصميم تصاميم'],
  metaads: ['Facebook and Instagram ads and what they cost.', 'إعلانات فيسبوك وإنستغرام وتكلفتها.', 'اعلانات إعلانات ميتا فيسبوك'],
  googleads: ['Google ads and how they are doing.', 'إعلانات Google ونتائجها.', 'اعلانات إعلانات قوقل جوجل'],
  google_analytics: ['Who visits your site, and from where.', 'زوار موقعك ومن أين يأتون.', 'تحليلات زوار قوقل جوجل'],
  mailchimp: ['Newsletters and mailing lists.', 'النشرات البريدية وقوائمها.', 'نشرة بريدية'],
  notion: ['Notes, pages and tables in one place.', 'الملاحظات والصفحات والجداول في مكان واحد.', 'نوشن ملاحظات'],
  trello: ['Boards and cards for your tasks.', 'لوحات المهام وبطاقاتها.', 'تريلو مهام'],
  asana: ['Projects, tasks and due dates.', 'المشاريع والمهام ومواعيدها.', 'اسانا أسانا مهام مشاريع'],
  clickup: ['Projects and tasks in ClickUp.', 'المشاريع والمهام في ClickUp.', 'كليك اب مهام مشاريع'],
  monday: ['Projects and work boards.', 'المشاريع ولوحات العمل.', 'مونداي مهام مشاريع'],
  jira: ['Issues and projects for software teams.', 'مهام فرق البرمجة ومشاريعها.', 'جيرا مهام برمجة'],
  airtable: ['Tables that work like a small database.', 'جداول تعمل كقاعدة بيانات صغيرة.', 'ايرتيبل جداول'],
  todoist: ['Your to-do list.', 'قائمة مهامك اليومية.', 'مهام قائمة'],
  googletasks: ['Your tasks in Google.', 'مهامك في Google.', 'مهام قوقل جوجل'],
  google_maps: ['Places, addresses and directions.', 'الأماكن والعناوين والاتجاهات.', 'خرائط قوقل جوجل'],
  googlephotos: ['Photos and albums in Google Photos.', 'الصور والألبومات في Google Photos.', 'صور قوقل جوجل'],
  share_point: ['Your company’s shared files and sites.', 'ملفات الشركة ومواقعها المشتركة.', 'شيربوينت ملفات مايكروسوفت'],
  github: ['Code, issues and pull requests.', 'الشفرة البرمجية ومشاكلها وطلبات الدمج.', 'قيت هب جيت هب برمجة كود'],
  figma: ['Designs and comments in Figma.', 'التصاميم وتعليقاتها في Figma.', 'فيجما تصميم'],
  discord: ['Messages in your Discord servers.', 'الرسائل في خوادم Discord.', 'ديسكورد رسائل'],
  paypal_direct: ['Invoices, orders and refunds in PayPal.', 'الفواتير والطلبات والاستردادات في PayPal.', 'بايبال دفع مدفوعات'],
  wordpress_direct: ['Write and edit your WordPress.com site.', 'كتابة صفحات موقعك في WordPress.com وتعديلها.', 'ووردبريس موقع'],
  zapier_direct: ['Thousands of other apps, through Zapier.', 'آلاف التطبيقات الأخرى عبر Zapier.', 'زابير'],
};

/** an app's line in the interface's language; undefined for an app with none of Labib's (the directory's own is shown) */
export const localAppLine = (slug: string, lang: string = getLocale()): string | undefined => LINES[slug]?.[lang === 'ar' ? 1 : 0];

/** the letters Arabic writes more than one way, as one, and no «ال» before a word */
const fold = (s: string): string => s.replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/(^|\s)ال(?=\S{3})/g, '$1').trim();

/** the apps an Arabic search finds (the directory is in English alone); none for a search in Latin letters */
export function localAppSearch(query: string): string[] {
  if (!/[\u0600-\u06FF]/.test(query)) return [];
  const q = fold(query);
  if (q.length < 2) return [];
  const words = q.split(/\s+/);
  const rank = (slug: string): number => {
    const [, line, find] = LINES[slug]!;
    const names = fold(find);
    if (names.startsWith(q)) return 0;
    if (names.split(/\s+/).some((w) => w.startsWith(q)) || names.includes(` ${q}`)) return 1;
    const all = `${names} ${fold(line)}`;
    return words.every((w) => all.includes(w)) ? 2 : -1;
  };
  const order = [...new Set([...LOCAL_APPS, ...Object.keys(LINES)])];
  return order.map((slug, i) => ({ slug, i, r: rank(slug) })).filter((x) => x.r >= 0).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.slug);
}

/** the directory's categories in Arabic; in this order, a business's own before the ones for developers */
const CATEGORIES: readonly (readonly [id: string, ar: string])[] = [
  ['email', 'البريد'], ['calendar', 'التقويم'], ['accounting', 'المحاسبة'], ['proposal-&-invoice-management', 'العروض والفواتير'], ['payment-processing', 'المدفوعات'], ['taxes', 'الضرائب'],
  ['ecommerce', 'المتاجر الإلكترونية'], ['commerce', 'التجارة'], ['crm', 'إدارة العملاء'], ['sales-&-crm', 'المبيعات والعملاء'], ['customer-support', 'خدمة العملاء'], ['contact-management', 'جهات الاتصال'],
  ['communication', 'التواصل'], ['phone-&-sms', 'الهاتف والرسائل النصية'], ['team-chat', 'محادثات العمل'], ['team-collaboration', 'العمل المشترك'], ['video-conferencing', 'الاجتماعات المرئية'],
  ['spreadsheets', 'الجداول'], ['documents', 'المستندات'], ['file-management-&-storage', 'حفظ الملفات'], ['content-&-files', 'المحتوى والملفات'], ['signatures', 'التوقيع الإلكتروني'], ['notes', 'الملاحظات'],
  ['productivity', 'الإنتاجية'], ['task-management', 'المهام'], ['project-management', 'المشاريع'], ['scheduling-&-booking', 'الحجوزات والمواعيد'], ['time-tracking-software', 'ساعات العمل'], ['forms-&-surveys', 'النماذج والاستبيانات'],
  ['human-resources', 'الموارد البشرية'], ['hr-talent-&-recruitment', 'التوظيف'], ['marketing', 'التسويق'], ['social-media-accounts', 'حسابات التواصل الاجتماعي'], ['social-media-marketing', 'التسويق عبر التواصل الاجتماعي'],
  ['ads-&-conversion', 'الإعلانات'], ['email-newsletters', 'النشرات البريدية'], ['marketing-automation', 'أتمتة التسويق'], ['drip-emails', 'الرسائل المتسلسلة'], ['transactional-email', 'رسائل الإشعارات البريدية'],
  ['images-&-design', 'الصور والتصميم'], ['video-&-audio', 'الفيديو والصوت'], ['website-builders', 'بناء المواقع'], ['website-&-app-building', 'بناء المواقع والتطبيقات'], ['event-management', 'الفعاليات'], ['webinars', 'الندوات عبر الإنترنت'],
  ['education', 'التعليم'], ['online-courses', 'الدورات'], ['reviews', 'التقييمات'], ['customer-appreciation', 'ولاء العملاء'], ['fundraising', 'جمع التبرعات'], ['call-tracking', 'تتبع المكالمات'], ['places-&-weather', 'الأماكن والطقس'],
  ['analytics', 'التحليلات'], ['business-intelligence', 'تقارير الأعمال'], ['dashboards', 'لوحات المتابعة'], ['market-data', 'بيانات الأسواق'], ['company-data', 'بيانات الشركات'], ['people-&-contact-data', 'بيانات الأشخاص'],
  ['news-&-lifestyle', 'الأخبار والحياة'], ['lifestyle-&-entertainment', 'الحياة والترفيه'], ['fitness', 'اللياقة'], ['gaming', 'الألعاب'], ['bookmark-managers', 'حفظ الروابط'], ['url-shortener', 'اختصار الروابط'], ['notifications', 'الإشعارات'],
  ['transcription', 'تفريغ الصوت'], ['audio-&-speech', 'الصوت والكلام'], ['documents-&-ocr', 'قراءة المستندات المصورة'], ['ai-meeting-assistants', 'مساعدو الاجتماعات'], ['ai-document-extraction', 'استخراج بيانات المستندات'],
  ['ai-content-generation', 'كتابة المحتوى بالذكاء الاصطناعي'], ['media-generation', 'إنشاء الوسائط'], ['video-generation', 'إنشاء الفيديو'], ['ai-sales-tools', 'أدوات المبيعات الذكية'], ['ai-assistants', 'المساعدون الأذكياء'], ['ai-chatbots', 'روبوتات المحادثة'],
  ['artificial-intelligence', 'الذكاء الاصطناعي'], ['ai-agents', 'وكلاء الذكاء الاصطناعي'], ['ai-models', 'نماذج الذكاء الاصطناعي'], ['ai-safety-compliance-detection', 'سلامة الذكاء الاصطناعي'],
  ['seo-&-ai-visibility', 'الظهور في محركات البحث'], ['web-search-&-research', 'البحث في الويب'], ['social-&-creator-data', 'بيانات صناع المحتوى'], ['legal-&-public-records', 'السجلات القانونية والعامة'], ['support', 'الدعم'],
  ['product-management', 'إدارة المنتجات'], ['app-builder', 'بناء التطبيقات'], ['databases', 'قواعد البيانات'], ['web-scraping-&-browser', 'جمع بيانات المواقع'], ['ai-web-scraping', 'جمع بيانات المواقع بالذكاء الاصطناعي'],
  ['internet-of-things', 'الأجهزة المتصلة'], ['it-operations', 'تشغيل الأنظمة'], ['server-monitoring', 'مراقبة الخوادم'], ['security-&-identity-tools', 'الأمان والهوية'], ['developer-tools', 'أدوات المطورين'], ['model-context-protocol', 'خوادم MCP'],
];
const CATEGORY_AR = new Map(CATEGORIES);
const CATEGORY_ORDER = new Map(CATEGORIES.map(([id], i) => [id, i]));

/** a category's name in the interface's language */
export const categoryWords = (c: { id: string; name: string }, lang: string = getLocale()): string => (lang === 'ar' ? CATEGORY_AR.get(c.id) ?? c.name : c.name);

/** the directory's categories, a business's own first and the developers' last (one Labib does not know, last of all) */
export const orderedCategories = <C extends { id: string }>(list: readonly C[]): C[] =>
  list.map((c, i) => ({ c, i, o: CATEGORY_ORDER.get(c.id) ?? Number.MAX_SAFE_INTEGER })).sort((a, b) => a.o - b.o || a.i - b.i).map((x) => x.c);
