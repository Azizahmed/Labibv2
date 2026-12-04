/** Settings' four sections and their tab row (`labib.settings.*`). Spread into i18n.ts. */
type Table = Record<string, string>;

export const SETTINGS_GROUPS_EN: Table = {
  'labib.settings.group.general': 'General settings & info',
  'labib.settings.group.account': 'Account & administration',
  'labib.settings.group.agents': 'Agent capabilities',
  'labib.settings.group.integrations': 'Integrations & data',
  // the tab row's name for a screen reader: "Account & administration pages"
  'labib.settings.tabs': '{section} pages',
};

export const SETTINGS_GROUPS_AR: Table = {
  'labib.settings.group.general': 'الإعدادات العامة والمعلومات',
  'labib.settings.group.account': 'الحساب والإدارة',
  'labib.settings.group.agents': 'قدرات الوكلاء',
  'labib.settings.group.integrations': 'التكامل والبيانات',
  'labib.settings.tabs': 'صفحات {section}',
};
