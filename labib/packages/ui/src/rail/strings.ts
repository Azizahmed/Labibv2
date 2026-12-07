/** The sidebar's icon rail (`labib.rail.*`). Spread into i18n.ts. */
type Table = Record<string, string>;

export const RAIL_EN: Table = {
  'labib.rail.label': 'Quick actions',
  'labib.rail.account': 'Account, Usage and Settings',
  'labib.rail.mark': 'Labib',
  'labib.rail.chats': 'Chats',
  'labib.rail.chats.hide': 'Hide chats',
  'labib.rail.chats.show': 'Show chats',
  // the + beside the workspace switcher (its menu: Search, New agent, Hire a team; Search and Hire a team are the app's words)
  'labib.rail.plus': 'Search and add',
  'labib.rail.newAgent': 'New agent',
  // Routines' own entry, after Tasks (wave 3, #5), and its page in the main area
  'labib.rail.routines': 'Routines',
  'labib.routines.desc': 'What your agents do on a schedule, even while you’re away.',
  'labib.routines.newFor': 'New routine for {name}',
  // Settings' own entry at the rail's foot, between Usage and the account (wave 3, #5)
  'labib.rail.settings': 'Settings',
};

export const RAIL_AR: Table = {
  'labib.rail.label': 'الإجراءات السريعة',
  'labib.rail.account': 'الحساب والاستخدام والإعدادات',
  'labib.rail.mark': 'لبيب',
  'labib.rail.chats': 'المحادثات',
  'labib.rail.chats.hide': 'إخفاء المحادثات',
  'labib.rail.chats.show': 'إظهار المحادثات',
  'labib.rail.plus': 'البحث والإضافة',
  'labib.rail.newAgent': 'وكيل جديد',
  'labib.rail.routines': 'الروتينات',
  'labib.routines.desc': 'ما يفعله وكلاؤك في مواعيد محددة، حتى وأنت بعيد.',
  'labib.routines.newFor': 'روتين جديد للوكيل {name}',
  'labib.rail.settings': 'الإعدادات',
};
