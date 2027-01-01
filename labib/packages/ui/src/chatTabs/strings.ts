/**
 * The chat's tabs (wave 4, `labib.chatTabs.*`): Home, the agent's chat as before, and Conversation, its voice
 * conversation in a thread of its own (the call, and what was said in earlier calls); the agent panel's row that opens
 * it again. Wave 5: Home reads the agent's name, a "+" opens a new thread in a tab, and each thread tab closes.
 * Spread into i18n.ts.
 */
type Table = Record<string, string>;

export const CHAT_TABS_EN: Table = {
  'labib.chatTabs.list': 'Tabs of {name}’s chat',
  'labib.chatTabs.home': 'Home',
  'labib.chatTabs.conversation': 'Conversation',
  'labib.chatTabs.close': 'Close the Conversation tab',
  'labib.chatTabs.live': 'A call is on',
  'labib.chatTabs.unread': 'New reply',
  'labib.chatTabs.openFailed': 'Couldn’t open the conversation',
  'labib.chatTabs.panelRow': 'Voice conversation',
  'labib.chatTabs.delete': 'Delete the voice conversation',
  'labib.chatTabs.region': 'Voice conversation with {name}',
  'labib.chatTabs.empty.title': 'Talk with {name}',
  'labib.chatTabs.empty.body': 'What you say in a voice call, and what {name} answers, stays here.',
  'labib.chatTabs.start': 'Start a voice call',
  'labib.chatTabs.noVoice': 'Talking by voice isn’t available on this computer yet.',
  // wave 5: the agent's threads as tabs
  'labib.chatTabs.homeOf': '{name}, Home',
  'labib.chatTabs.newTab': 'New thread',
  'labib.chatTabs.closeTab': 'Close {name}',
};

export const CHAT_TABS_AR: Table = {
  'labib.chatTabs.list': 'تبويبات المحادثة مع {name}',
  'labib.chatTabs.home': 'الرئيسية',
  'labib.chatTabs.conversation': 'المحادثة',
  'labib.chatTabs.close': 'إغلاق تبويب المحادثة',
  'labib.chatTabs.live': 'مكالمة جارية',
  'labib.chatTabs.unread': 'ردّ جديد',
  'labib.chatTabs.openFailed': 'تعذّر فتح المحادثة',
  'labib.chatTabs.panelRow': 'المحادثة الصوتية',
  'labib.chatTabs.delete': 'حذف المحادثة الصوتية',
  'labib.chatTabs.region': 'المحادثة الصوتية مع {name}',
  'labib.chatTabs.empty.title': 'مكالمات {name}',
  'labib.chatTabs.empty.body': 'يظهر هنا نص المكالمات الصوتية مع {name}.',
  'labib.chatTabs.start': 'بدء مكالمة صوتية',
  'labib.chatTabs.noVoice': 'المحادثة الصوتية غير متاحة على هذا الكمبيوتر بعد.',
  'labib.chatTabs.homeOf': '{name}، الرئيسية',
  'labib.chatTabs.newTab': 'محادثة جديدة',
  'labib.chatTabs.closeTab': 'إغلاق {name}',
};
