/**
 * The chat's look of wave 3 (`labib.chatLook.*`): the line over an agent's reply ("worked 3.2 sec · 1 tool action")
 * and the button that opens its steps. Spread into i18n.ts.
 */
type Table = Record<string, string>;

export const CHAT_LOOK_EN: Table = {
  'labib.chatLook.worked': 'worked {time}',
  'labib.chatLook.tools_one': '{count} tool action',
  'labib.chatLook.tools_other': '{count} tool actions',
  'labib.chatLook.showSteps': 'Show the steps',
  'labib.chatLook.hideSteps': 'Hide the steps',
  'labib.chatLook.sec': 'sec',
  'labib.chatLook.min': 'min',
  'labib.chatLook.hr': 'hr',
  'labib.chatLook.day': 'd',
  'labib.chatLook.underSecond': 'under a second',
};

export const CHAT_LOOK_AR: Table = {
  'labib.chatLook.worked': 'عمل {time}',
  'labib.chatLook.tools_zero': 'لا إجراءات',
  'labib.chatLook.tools_one': 'إجراء واحد',
  'labib.chatLook.tools_two': 'إجراءان',
  'labib.chatLook.tools_few': '{count} إجراءات',
  'labib.chatLook.tools_many': '{count} إجراءً',
  'labib.chatLook.tools_other': '{count} إجراء',
  'labib.chatLook.showSteps': 'اعرض الخطوات',
  'labib.chatLook.hideSteps': 'أخفِ الخطوات',
  'labib.chatLook.sec': 'ث',
  'labib.chatLook.min': 'د',
  'labib.chatLook.hr': 'س',
  'labib.chatLook.day': 'ي',
  'labib.chatLook.underSecond': 'أقل من ثانية',
};
