/**
 * The voice call's words on the computer (apps/desktop features/voice: VoiceView, CallCanvas), English and Arabic, joined
 * into i18n.ts's tables. The phone's are in labib/mobile/src/core/voiceStrings.ts, with the same meaning.
 */
type Table = Record<string, string>;

export const CALL_EN: Table = {
  'labib.call.region': 'Voice call with {name}',
  'labib.call.interrupt': 'Interrupt',
  'labib.call.tapToInterrupt': 'Tap to interrupt',
  'labib.call.mute': 'Mute',
  'labib.call.unmute': 'Unmute',
  'labib.call.end': 'End call',
  'labib.call.retry': 'Retry',
  'labib.call.stopped': 'Voice stopped',
  'labib.call.downloading': 'Downloading voice models · {percent}',
  'labib.call.downloadingLabel': 'Downloading voice models',
  'labib.call.phase.starting': 'Connecting…',
  'labib.call.phase.listening': 'Listening',
  'labib.call.phase.muted': 'Muted',
  'labib.call.phase.thinking': '{name} is thinking…',
  'labib.call.phase.speaking': '{name} is speaking',
  'labib.call.phase.offline': 'Reconnecting…',
  'labib.call.canvas': 'What {name} made in this call',
  'labib.call.empty.title': 'What {name} builds shows up here',
  'labib.call.empty.hint': 'Ask for a table, a chart or something to approve, and it appears as you talk.',
  'labib.call.newest': 'Newest',
};

export const CALL_AR: Table = {
  'labib.call.region': 'مكالمة صوتية مع {name}',
  'labib.call.interrupt': 'مقاطعة',
  'labib.call.tapToInterrupt': 'اضغط للمقاطعة',
  'labib.call.mute': 'كتم',
  'labib.call.unmute': 'إلغاء كتم الصوت',
  'labib.call.end': 'إنهاء المكالمة',
  'labib.call.retry': 'إعادة المحاولة',
  'labib.call.stopped': 'توقّف الصوت',
  'labib.call.downloading': 'تنزيل نماذج الصوت · {percent}',
  'labib.call.downloadingLabel': 'تنزيل نماذج الصوت',
  'labib.call.phase.starting': 'جارٍ الاتصال…',
  'labib.call.phase.listening': 'أستمع إليك',
  'labib.call.phase.muted': 'الميكروفون مكتوم',
  'labib.call.phase.thinking': '{name} يفكّر…',
  'labib.call.phase.speaking': '{name} يتحدث',
  'labib.call.phase.offline': 'جارٍ إعادة الاتصال…',
  'labib.call.canvas': 'ما صنعه {name} في هذه المكالمة',
  'labib.call.empty.title': 'ما يبنيه {name} يظهر هنا',
  'labib.call.empty.hint': 'اطلب جدولًا أو رسمًا بيانيًا أو شيئًا توافق عليه، فيظهر وأنت تتحدث.',
  'labib.call.newest': 'الأحدث',
};
