/**
 * Spoken replies and hearing, as people see them (logged items 76 and 77, 2026-12-09): Labib's server reads replies
 * aloud within the account's minutes, and one hearing model nobody picks hears on the device. Plain data with no
 * window, so the main process words its notices from the same table (`notice.ts`).
 */
export const VOICE_SPEECH_EN: Record<string, string> = {
  // why a reply isn't spoken (`VoiceSpeechWhy`)
  'labib.speech.why.signed_out': 'Sign in to Labib to hear replies aloud.',
  'labib.speech.why.allowance': 'Your voice minutes are used up.',
  'labib.speech.why.unreachable': 'The voice can’t be reached right now.',
  'labib.speech.why.off': 'Spoken replies aren’t available yet.',
  'labib.speech.why.failed': 'The voice isn’t available right now.',
  // the call board, when a reply isn't spoken
  'labib.speech.board.notice': '{why} The reply is written here.',
  'labib.speech.board.reply': '{name}’s reply',
  // Settings › Voice
  'labib.speech.title': 'Spoken replies',
  'labib.speech.about': 'In a call, Labib reads the agent’s replies aloud. Every account gets 15 free minutes once; when they run out, replies arrive as text.',
  'labib.speech.left': 'Minutes left: {n}',
  'labib.speech.free': 'Free minutes used: {used} of {total}',
  'labib.speech.plan': 'Your plan’s minutes used this month: {used} of {total}',
  'labib.speech.bought': 'Bought minutes used: {used} of {total}',
  'labib.speech.ended': 'Your voice minutes are used up. Replies arrive as text until you add an hour.',
  'labib.speech.signIn': 'Sign in to Labib to hear replies aloud. Until then, replies arrive as text.',
  'labib.speech.signIn.go': 'Sign in',
  'labib.speech.buy': 'Add an hour · {price}',
  'labib.speech.buy.opened': 'The payment page opened in your browser. Your hour shows here once it is paid.',
  'labib.speech.buy.failed': 'Couldn’t open the payment page.',
  'labib.speech.refresh': 'Refresh',
  'labib.speech.price.sar': 'SAR {n}',
  // hearing
  'labib.hearing.title': 'Hearing',
  'labib.hearing.about': 'Labib hears you on this device. What you say is turned into text here and never leaves it.',
  'labib.hearing.ready': 'Ready',
  'labib.hearing.missing': 'Needs a one-time download ({size}).',
  'labib.hearing.download': 'Download',
  'labib.hearing.language': 'The language you speak',
  'labib.hearing.language.about': 'Labib listens for this language. Pick the one you speak most in calls.',
  'labib.hearing.language.app': 'Same as Labib ({name})',
};

export const VOICE_SPEECH_AR: Record<string, string> = {
  'labib.speech.why.signed_out': 'سجّل الدخول إلى لبيب لتسمع الردود بالصوت.',
  'labib.speech.why.allowance': 'انتهت دقائق الصوت لديك.',
  'labib.speech.why.unreachable': 'تعذّر الوصول إلى الصوت الآن.',
  'labib.speech.why.off': 'الردود الصوتية غير متاحة بعد.',
  'labib.speech.why.failed': 'الصوت غير متاح الآن.',
  'labib.speech.board.notice': '{why} الرد مكتوب هنا.',
  'labib.speech.board.reply': 'رد {name}',
  'labib.speech.title': 'الردود الصوتية',
  'labib.speech.about': 'في المكالمة يقرأ لبيب ردود الوكيل بالصوت. لكل حساب 15 دقيقة مجانية مرة واحدة، وبعد انتهائها تصلك الردود نصًّا.',
  'labib.speech.left': 'الدقائق المتبقية: {n}',
  'labib.speech.free': 'المستخدم من الدقائق المجانية: {used} من {total}',
  'labib.speech.plan': 'المستخدم من دقائق خطتك هذا الشهر: {used} من {total}',
  'labib.speech.bought': 'المستخدم من الدقائق المشتراة: {used} من {total}',
  'labib.speech.ended': 'انتهت دقائق الصوت لديك. تصلك الردود نصًّا إلى أن تضيف ساعة.',
  'labib.speech.signIn': 'سجّل الدخول إلى لبيب لتسمع الردود بالصوت. وإلى ذلك الحين تصلك الردود نصًّا.',
  'labib.speech.signIn.go': 'تسجيل الدخول',
  'labib.speech.buy': 'أضف ساعة · {price}',
  'labib.speech.buy.opened': 'فُتحت صفحة الدفع في المتصفح. تظهر ساعتك هنا بعد إتمام الدفع.',
  'labib.speech.buy.failed': 'تعذّر فتح صفحة الدفع.',
  'labib.speech.refresh': 'تحديث',
  'labib.speech.price.sar': '{n} ر.س',
  'labib.hearing.title': 'السماع',
  'labib.hearing.about': 'يسمعك لبيب على هذا الجهاز. يتحوّل ما تقوله إلى نص هنا ولا يغادره.',
  'labib.hearing.ready': 'جاهز',
  'labib.hearing.missing': 'يحتاج إلى تنزيل لمرة واحدة ({size}).',
  'labib.hearing.download': 'تنزيل',
  'labib.hearing.language': 'اللغة التي تتحدث بها',
  'labib.hearing.language.about': 'يستمع لبيب إلى هذه اللغة. اختر اللغة التي تتحدث بها غالبًا في المكالمات.',
  'labib.hearing.language.app': 'مثل لغة لبيب ({name})',
};
