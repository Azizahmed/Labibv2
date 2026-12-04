/**
 * A bot's outward action counting down with Undo on the phone (core/outward.ts), in English and Arabic: joined into
 * strings.ts's tables, so i18n.test.ts holds the two languages to the same keys.
 */
export const outwardEn = {
  'outward.pending.send': '{bot} is about to send',
  'outward.pending.post': '{bot} is about to post',
  'outward.pending.pay': '{bot} is about to pay',
  'outward.pending.delete': '{bot} is about to delete',
  'outward.undo': 'Undo',
  'outward.left': '{n}s',
  'outward.leftLong': 'Seconds left to undo: {n}',
  'outward.done.send': 'Sent',
  'outward.done.post': 'Posted',
  'outward.done.pay': 'Paid',
  'outward.done.delete': 'Deleted',
  'outward.failed': 'It didn’t go through',
  'outward.undone': 'Undone',
  'outward.undone.send': 'Nothing was sent.',
  'outward.undone.post': 'Nothing was posted.',
  'outward.undone.pay': 'No payment was made.',
  'outward.undone.delete': 'Nothing was deleted.',
  'outward.stopped': 'Stopped before it went',
  'outward.tooLate': 'Too late to undo: it has already gone',
  'outward.undoFailed': 'Couldn’t reach the computer. Try Undo again.',
};

export const outwardAr: Record<keyof typeof outwardEn, string> = {
  'outward.pending.send': '{bot} على وشك الإرسال',
  'outward.pending.post': '{bot} على وشك النشر',
  'outward.pending.pay': '{bot} على وشك الدفع',
  'outward.pending.delete': '{bot} على وشك الحذف',
  'outward.undo': 'تراجع',
  'outward.left': '{n} ث',
  'outward.leftLong': 'الثواني المتبقية للتراجع: {n}',
  'outward.done.send': 'أُرسل',
  'outward.done.post': 'نُشر',
  'outward.done.pay': 'تم الدفع',
  'outward.done.delete': 'حُذف',
  'outward.failed': 'لم يتم التنفيذ',
  'outward.undone': 'تم التراجع',
  'outward.undone.send': 'لم يُرسل شيء.',
  'outward.undone.post': 'لم يُنشر شيء.',
  'outward.undone.pay': 'لم يُدفع شيء.',
  'outward.undone.delete': 'لم يُحذف شيء.',
  'outward.stopped': 'أُوقف قبل أن يُنفَّذ',
  'outward.tooLate': 'فات وقت التراجع، فقد نُفِّذ',
  'outward.undoFailed': 'تعذّر الوصول إلى الكمبيوتر. جرّب التراجع مرة أخرى.',
};
