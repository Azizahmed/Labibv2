/**
 * The account pool's strings (contract 4): the line a chat gets when its bot moves to another account, and an
 * account's automatic name. i18n.ts adds them to Labib's tables for the window; the core (labib/packages/accounts)
 * reads the same tables for the line it writes, in the computer's language. Pure: no imports, so the core can load it.
 */
export const ACCOUNTS_EN: Record<string, string> = {
  'labib.accounts.accountN': 'Account {n}',
  'labib.accounts.switched.limit': 'Switched to {to}: {from} reached its {window} limit',
  'labib.accounts.switched.error': 'Switched to {to}: {from} hit its usage limit',
  'labib.accounts.switched.unavailable': 'Switched to {to}: {from} isn’t signed in',
  'labib.accounts.window.session': '5-hour',
  'labib.accounts.window.daily': 'daily',
  'labib.accounts.window.weekly': 'weekly',
  'labib.accounts.window.monthly': 'monthly',
  'labib.accounts.window.other': 'usage',
};

export const ACCOUNTS_AR: Record<string, string> = {
  'labib.accounts.accountN': 'الحساب {n}',
  'labib.accounts.switched.limit': 'انتقلت المحادثة إلى {to}: بلغ {from} حدّ {window}',
  'labib.accounts.switched.error': 'انتقلت المحادثة إلى {to}: توقّف {from} عند حدّ استخدامه',
  'labib.accounts.switched.unavailable': 'انتقلت المحادثة إلى {to}: {from} غير مسجَّل الدخول',
  'labib.accounts.window.session': 'الساعات الخمس',
  'labib.accounts.window.daily': 'اليوم',
  'labib.accounts.window.weekly': 'الأسبوع',
  'labib.accounts.window.monthly': 'الشهر',
  'labib.accounts.window.other': 'الاستخدام',
};
