/** Settings' page in the main area: its column's title, back, search and four group headings (`labib.settings.*`). Spread into i18n.ts. */
type Table = Record<string, string>;

export const SETTINGS_GROUPS_EN: Table = {
  'labib.settings.group.general': 'General settings & info',
  'labib.settings.group.account': 'Account & administration',
  'labib.settings.group.agents': 'Agent capabilities',
  'labib.settings.group.integrations': 'Integrations & data',
  // the folded group at the end: everything people rarely open
  'labib.settings.group.advanced': 'Advanced',
  // the thing a browser runs on, in the sentences that name this computer (lib/i18n.ts `machineParams`)
  'labib.machine.device': 'device',
  'labib.machine.thisDevice': 'this device',
  // the column's title, and its back control (to where the person was before Settings)
  'labib.settings.title': 'Settings',
  'labib.settings.back': 'Back',
  // the search field's placeholder and name
  'labib.settings.search': 'Search settings',
  // the list of pages, for a screen reader
  'labib.settings.nav': 'Settings pages',
  // a page's dot: What's new after an update, Usage running low, Permissions still to allow
  'labib.settings.news': 'Something new here',
};

export const SETTINGS_GROUPS_AR: Table = {
  'labib.settings.group.general': 'الإعدادات العامة والمعلومات',
  'labib.settings.group.account': 'الحساب والإدارة',
  'labib.settings.group.agents': 'قدرات الوكلاء',
  'labib.settings.group.integrations': 'التكامل والبيانات',
  'labib.settings.group.advanced': 'إعدادات متقدمة',
  'labib.machine.device': 'الجهاز',
  'labib.machine.thisDevice': 'هذا الجهاز',
  'labib.settings.title': 'الإعدادات',
  'labib.settings.back': 'رجوع',
  'labib.settings.search': 'البحث في الإعدادات',
  'labib.settings.nav': 'صفحات الإعدادات',
  'labib.settings.news': 'فيها جديد',
};
