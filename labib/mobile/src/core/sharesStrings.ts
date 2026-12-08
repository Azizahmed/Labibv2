/**
 * Shared pages on the phone («الصفحات المشتركة», Settings › Computer on a cloud computer: pages bots shared and agents
 * shared by link), in English and Arabic: joined
 * into strings.ts's tables, so i18n.test.ts holds the two languages to the same keys. The desktop's are @labib/ui
 * `shares/strings.ts`.
 */
export const sharesEn = {
  'shares.title': 'Shared pages',
  'shares.row.hint': 'Pages and agents shared by link',
  'shares.intro': 'Anyone who has one of these links can open its page in a browser, without signing in, until it expires. Revoke a link to stop it at once.',
  'shares.empty': 'No shared links. When a bot shares a page with your OK, or you share an agent, it shows here.',
  'shares.kind.page': 'Page',
  'shares.kind.agent': 'Agent',
  'shares.revoke.bodyAgent': 'Whoever opens the link from now on finds nothing and can’t add the agent. Anyone who already added it keeps their copy.',
  'shares.loading': 'Loading…',
  'shares.unavailable': 'Shared pages come with a Labib cloud computer.',
  'shares.failed': 'Couldn’t read the shared pages. Pull down to try again.',
  'shares.by': 'By {name}',
  'shares.aBot': 'a bot',
  'shares.expires': 'Expires {date}',
  'shares.views_zero': 'Not opened yet',
  'shares.views_one': 'Opened once',
  'shares.views_other': 'Opened {count} times',
  'shares.send': 'Send link',
  'shares.revoke': 'Revoke',
  'shares.revoke.title': 'Revoke “{title}”?',
  'shares.revoke.body': 'Whoever opens the link from now on finds nothing. The page stays in the bot’s chat.',
  'shares.revoke.confirm': 'Revoke link',
  'shares.revoke.failed': 'Couldn’t revoke the link. Try again.',
};

export const sharesAr: Record<keyof typeof sharesEn | 'shares.views_two' | 'shares.views_few' | 'shares.views_many', string> = {
  'shares.title': 'الصفحات المشتركة',
  'shares.row.hint': 'صفحات ووكلاء مشتركون برابط',
  'shares.intro': 'يستطيع أي شخص لديه أحد هذه الروابط فتح صفحته في المتصفح دون تسجيل دخول حتى تنتهي صلاحيته. ألغِ الرابط لإيقافه فورًا.',
  'shares.empty': 'لا توجد روابط مشتركة. حين يشارك وكيل صفحةً بموافقتك، أو تشارك أنت وكيلًا، تظهر هنا.',
  'shares.kind.page': 'صفحة',
  'shares.kind.agent': 'وكيل',
  'shares.revoke.bodyAgent': 'من يفتح الرابط بعد الآن لن يجد شيئًا ولن يستطيع إضافة الوكيل. ومن أضافه من قبل تبقى نسخته لديه.',
  'shares.loading': 'جارٍ التحميل…',
  'shares.unavailable': 'الصفحات المشتركة متاحة مع كمبيوتر لبيب السحابي.',
  'shares.failed': 'تعذّرت قراءة الصفحات المشتركة. اسحب للأسفل لإعادة المحاولة.',
  'shares.by': 'من {name}',
  'shares.aBot': 'وكيل',
  'shares.expires': 'تنتهي في {date}',
  'shares.views_zero': 'لم تُفتح بعد',
  'shares.views_one': 'فُتحت مرة واحدة',
  'shares.views_two': 'فُتحت مرتين',
  'shares.views_few': 'فُتحت {count} مرات',
  'shares.views_many': 'فُتحت {count} مرة',
  'shares.views_other': 'فُتحت {count} مرة',
  'shares.send': 'أرسل الرابط',
  'shares.revoke': 'إلغاء',
  'shares.revoke.title': 'إلغاء رابط «{title}»؟',
  'shares.revoke.body': 'من يفتح الرابط بعد الآن لن يجد شيئًا. تبقى الصفحة في محادثة الوكيل.',
  'shares.revoke.confirm': 'ألغِ الرابط',
  'shares.revoke.failed': 'تعذّر إلغاء الرابط. حاول مرة أخرى.',
};
