/**
 * Copy to… on the phone (6B): a long press on a bot in Threads or the Team grid, then another workspace on the computer.
 * In English and Arabic, joined into strings.ts's tables, so i18n.test.ts holds the two languages to the same keys.
 */
export const copyBotEn = {
  'copy.actions': '{name}',
  'copy.settings': 'Agent settings',
  'copy.menu': 'Copy to…',
  'copy.title': 'Copy {name}',
  'copy.moveTitle': 'Move {name}',
  'copy.to': 'To another workspace on {computer}',
  'copy.personal': 'Personal',
  'copy.none': '{computer} has no other workspace to copy it to.',
  'copy.cloudLine': 'Copying to a cloud computer is done from the computer’s window, which carries the agent between computers.',
  'copy.goes': 'Its setup, face, memory, skills and files go. Vault keys, connected apps and Telegram stay here.',
  'copy.routines': 'Its routines (they arrive switched off)',
  'copy.chats': 'Its chats',
  'copy.removeAfter': 'Remove it from here after copying',
  'copy.copy': 'Copy',
  'copy.move': 'Move',
  'copy.done': 'Copied to {workspace}. It’s there when you open it.',
  'copy.doneMove': 'Moved to {workspace}. It’s there when you open it, and no longer here.',
  'copy.failed': 'Couldn’t copy it: {reason}',
  'copy.viewOnly': 'This phone can only look: copying an agent is for a phone with full access.',
  'copy.nameIfTaken': '{name} (copy)',
} as const;

export const copyBotAr: Record<keyof typeof copyBotEn, string> = {
  'copy.actions': '{name}',
  'copy.settings': 'إعدادات الوكيل',
  'copy.menu': 'نسخ إلى…',
  'copy.title': 'نسخ {name}',
  'copy.moveTitle': 'نقل {name}',
  'copy.to': 'إلى مساحة عمل أخرى على {computer}',
  'copy.personal': 'مساحة العمل الشخصية',
  'copy.none': 'لا توجد مساحة عمل أخرى على {computer} للنسخ إليها.',
  'copy.cloudLine': 'النسخ إلى كمبيوتر سحابي متاح من لبيب على الكمبيوتر.',
  'copy.goes': 'يُنسخ إعداده ووجهه وذاكرته ومهاراته وملفاته. ولا تُنسخ مفاتيح الخزنة والتطبيقات المربوطة وTelegram.',
  'copy.routines': 'روتيناته (تصل متوقفة)',
  'copy.chats': 'محادثاته',
  'copy.removeAfter': 'احذفه من هنا بعد النسخ',
  'copy.copy': 'نسخ',
  'copy.move': 'نقل',
  'copy.done': 'تم النسخ إلى {workspace}.',
  'copy.doneMove': 'نُقل إلى {workspace}، ولم يعد موجودا هنا.',
  'copy.failed': 'تعذّر نسخه: {reason}',
  'copy.viewOnly': 'هذا الجوال للعرض فقط. نسخ الوكيل يحتاج إلى صلاحية كاملة.',
  'copy.nameIfTaken': '{name} (نسخة)',
};
