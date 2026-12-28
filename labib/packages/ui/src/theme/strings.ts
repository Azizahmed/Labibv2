/** Settings › Appearance › Font (`labib.font.*`). Spread into i18n.ts. */
type Table = Record<string, string>;

export const THEME_EN: Table = {
  'labib.font.title': 'Font',
  'labib.font.desc': 'The typeface used across the interface and chats. Thmanyah Sans is the default system font, tuned for crisp Arabic and Latin reading.',
  'labib.font.descWeb': 'The typeface used across the interface and chats.',
  'labib.font.specimenGlyph': 'Aa أب',
  'labib.font.specimenSample': 'Labib · لبيب',
  'labib.font.thmanyah': 'Thmanyah Sans',
  'labib.font.thmanyahAria': 'Use Thmanyah Sans as the system font (default)',
  'labib.font.thmanyahSerif': 'Thmanyah Serif',
  'labib.font.thmanyahSerifAria': 'Use Thmanyah Serif for an editorial reading feel',
  'labib.font.naskh': 'Noto Naskh',
  'labib.font.naskhAria': 'Use Noto Naskh Arabic with Geist',
  'labib.font.plex': 'IBM Plex',
  'labib.font.plexAria': 'Use IBM Plex Sans Arabic',
  'labib.font.system': 'System',
  'labib.font.systemAria': 'Use your computer’s built-in system font',
};

export const THEME_AR: Table = {
  'labib.font.title': 'الخط',
  'labib.font.desc': 'خط الواجهة والمحادثات. الافتراضي خط ثمانية.',
  'labib.font.descWeb': 'الخط المستخدم في الواجهة والمحادثات.',
  'labib.font.specimenGlyph': 'أب',
  'labib.font.specimenSample': 'لبيب: فريقك الذكي',
  'labib.font.thmanyah': 'ثمانية سانس',
  'labib.font.thmanyahAria': 'استخدم خط ثمانية سانس كخط أساسي للنظام (الافتراضي)',
  'labib.font.thmanyahSerif': 'ثمانية سيريف',
  'labib.font.thmanyahSerifAria': 'استخدم خط ثمانية سيريف بطابع تحريري أنيق',
  'labib.font.naskh': 'نسخ نوتو',
  'labib.font.naskhAria': 'خط نوتو نسخ للعربية',
  'labib.font.plex': 'آي بي إم بلكس',
  'labib.font.plexAria': 'استخدم خط آي بي إم بلكس العربي',
  'labib.font.system': 'خط النظام',
  'labib.font.systemAria': 'خط نظام التشغيل',
};
