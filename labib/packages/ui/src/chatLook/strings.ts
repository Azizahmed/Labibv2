/**
 * The chat's look of wave 3 (`labib.chatLook.*`): the line over an agent's reply ("1 tool action")
 * and the button that opens its steps (#1); the chat header's icon buttons and the agent panel's title (#2). Spread into
 * i18n.ts.
 */
type Table = Record<string, string>;

export const CHAT_LOOK_EN: Table = {
  'labib.chatLook.tools_one': '{count} tool action',
  'labib.chatLook.tools_other': '{count} tool actions',
  'labib.chatLook.showSteps': 'Show the steps',
  'labib.chatLook.hideSteps': 'Hide the steps',
  'labib.chatLook.header.voice': 'Talk by voice',
  'labib.chatLook.header.screen': 'The computer’s screen',
  'labib.chatLook.header.browser': 'Browser',
  'labib.chatLook.header.openPanel': 'Open the agent panel',
  'labib.chatLook.header.closePanel': 'Close the agent panel',
  'labib.chatLook.header.openTeamPanel': 'Open the room panel',
  'labib.chatLook.header.closeTeamPanel': 'Close the room panel',
  'labib.chatLook.panel.agent': 'Agent',
  'labib.chatLook.panel.team': 'Room',
  // a team's room (RoomTalk.tsx)
  'labib.chatLook.room.talk': 'The agents’ discussion',
  'labib.chatLook.room.openAll': 'Open all messages',
  'labib.chatLook.room.foldAll': 'Fold the messages',
  'labib.chatLook.room.open': 'Open the message from {from}',
  'labib.chatLook.room.fold': 'Fold the message from {from}',
  'labib.chatLook.room.to': 'to',
  'labib.chatLook.room.everyone': 'Everyone',
  'labib.chatLook.room.toYou': 'For you',
  'labib.chatLook.room.paused_one': 'The room paused after {count} message',
  'labib.chatLook.room.paused_other': 'The room paused after {count} messages',
  'labib.chatLook.room.went': 'you asked it to go on',
  'labib.chatLook.room.goOn': 'send a message to go on',
};

export const CHAT_LOOK_AR: Table = {
  'labib.chatLook.tools_zero': 'لا إجراءات',
  'labib.chatLook.tools_one': 'إجراء واحد',
  'labib.chatLook.tools_two': 'إجراءان',
  'labib.chatLook.tools_few': '{count} إجراءات',
  'labib.chatLook.tools_many': '{count} إجراء',
  'labib.chatLook.tools_other': '{count} إجراء',
  'labib.chatLook.showSteps': 'عرض الخطوات',
  'labib.chatLook.hideSteps': 'إخفاء الخطوات',
  'labib.chatLook.header.voice': 'محادثة صوتية',
  'labib.chatLook.header.screen': 'شاشة الكمبيوتر',
  'labib.chatLook.header.browser': 'المتصفح',
  'labib.chatLook.header.openPanel': 'فتح لوحة الوكيل',
  'labib.chatLook.header.closePanel': 'إغلاق لوحة الوكيل',
  'labib.chatLook.header.openTeamPanel': 'فتح لوحة الغرفة',
  'labib.chatLook.header.closeTeamPanel': 'إغلاق لوحة الغرفة',
  'labib.chatLook.panel.agent': 'الوكيل',
  'labib.chatLook.panel.team': 'الغرفة',
  // غرفة الفريق
  'labib.chatLook.room.talk': 'نقاش الوكلاء',
  'labib.chatLook.room.openAll': 'فتح كل الرسائل',
  'labib.chatLook.room.foldAll': 'طي الرسائل',
  'labib.chatLook.room.open': 'فتح رسالة {from}',
  'labib.chatLook.room.fold': 'طي رسالة {from}',
  'labib.chatLook.room.to': 'إلى',
  'labib.chatLook.room.everyone': 'الجميع',
  'labib.chatLook.room.toYou': 'إليك',
  'labib.chatLook.room.paused_zero': 'توقفت الغرفة',
  'labib.chatLook.room.paused_one': 'توقفت الغرفة بعد رسالة واحدة',
  'labib.chatLook.room.paused_two': 'توقفت الغرفة بعد رسالتين',
  'labib.chatLook.room.paused_few': 'توقفت الغرفة بعد {count} رسائل',
  'labib.chatLook.room.paused_many': 'توقفت الغرفة بعد {count} رسالة',
  'labib.chatLook.room.paused_other': 'توقفت الغرفة بعد {count} رسالة',
  'labib.chatLook.room.went': 'طلبت أنت المتابعة',
  'labib.chatLook.room.goOn': 'أرسل رسالة للمتابعة',
};
