/** Settings › Appearance › Theme (`labib.theme.*`): the app's own look or the Labib theme. Spread into i18n.ts. */
type Table = Record<string, string>;

export const THEME_EN: Table = {
  'labib.theme.title': 'Theme',
  'labib.theme.desc': 'How the whole app looks: its colors, type and shapes. Light and dark follow your color scheme in either one.',
  'labib.theme.default': 'Default',
  'labib.theme.defaultAria': 'Use the app’s default look',
  'labib.theme.labib': 'Labib theme',
  'labib.theme.labibAria': 'Use the Labib theme: the brand’s cream and greens',
};

export const THEME_AR: Table = {
  'labib.theme.title': 'الثيم',
  'labib.theme.desc': 'شكل التطبيق كله: ألوانه وخطوطه وأشكاله. ويتبع الفاتح والداكن نظام الألوان الذي تختاره في كليهما.',
  'labib.theme.default': 'الافتراضي',
  'labib.theme.defaultAria': 'استخدم شكل التطبيق الافتراضي',
  'labib.theme.labib': 'ثيم لبيب',
  'labib.theme.labibAria': 'استخدم ثيم لبيب: ألوان العلامة الكريمية والخضراء',
};
