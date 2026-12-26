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
  'shares.empty': 'No shared links yet. Pages and agents show here once they’re shared.',
  'shares.kind.page': 'Page',
  'shares.kind.agent': 'Agent',
  'shares.revoke.bodyAgent': 'Whoever opens the link from now on finds nothing and can’t add the agent. Anyone who already added it keeps their copy.',
  'shares.loading': 'Loading…',
  'shares.unavailable': 'Shared pages come with a Labib cloud computer.',
  'shares.failed': 'Couldn’t read the shared pages. Pull down to try again.',
  'shares.by': 'By {name}',
  'shares.aBot': 'an agent',
  'shares.expires': 'Expires {date}',
  'shares.views_zero': 'Not opened yet',
  'shares.views_one': 'Opened once',
  'shares.views_other': 'Opened {count} times',
  'shares.send': 'Send link',
  'shares.revoke': 'Revoke',
  'shares.revoke.title': 'Revoke “{title}”?',
  'shares.revoke.body': 'Whoever opens the link from now on finds nothing. The page stays in the agent’s chat.',
  'shares.revoke.confirm': 'Revoke link',
  'shares.revoke.failed': 'Couldn’t revoke the link. Try again.',
};

export const sharesAr: Record<keyof typeof sharesEn | 'shares.views_two' | 'shares.views_few' | 'shares.views_many', string> = {
  'shares.title': 'الصفحات المشتركة',
  'shares.row.hint': 'صفحات ووكلاء مشتركون برابط',
  'shares.intro': 'يستطيع أي شخص لديه الرابط فتح صفحته في المتصفح دون تسجيل دخول حتى تنتهي صلاحيته. الإلغاء يوقف الرابط فورا.',
  'shares.empty': 'لا توجد روابط مشتركة بعد. تظهر هنا الصفحات والوكلاء بعد مشاركتهم.',
  'shares.kind.page': 'صفحة',
  'shares.kind.agent': 'وكيل',
  'shares.revoke.bodyAgent': 'سيتوقف الرابط. وتبقى النسخ التي أُضيفت منه سابقا.',
  'shares.loading': 'يجري التحميل…',
  'shares.unavailable': 'الصفحات المشتركة متاحة مع الكمبيوتر السحابي.',
  'shares.failed': 'تعذّر عرض الصفحات المشتركة. اسحب للأسفل لإعادة المحاولة.',
  'shares.by': 'من {name}',
  'shares.aBot': 'وكيل',
  'shares.expires': 'تنتهي في {date}',
  'shares.views_zero': 'لم تُفتح بعد',
  'shares.views_one': 'فُتحت مرة واحدة',
  'shares.views_two': 'فُتحت مرتين',
  'shares.views_few': 'فُتحت {count} مرات',
  'shares.views_many': 'فُتحت {count} مرة',
  'shares.views_other': 'فُتحت {count} مرة',
  'shares.send': 'إرسال الرابط',
  'shares.revoke': 'إلغاء',
  'shares.revoke.title': 'إلغاء رابط «{title}»؟',
  'shares.revoke.body': 'سيتوقف الرابط. وتبقى الصفحة في محادثة الوكيل.',
  'shares.revoke.confirm': 'إلغاء الرابط',
  'shares.revoke.failed': 'تعذّر إلغاء الرابط. أعد المحاولة.',
};
