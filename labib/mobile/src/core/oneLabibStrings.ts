/** One Labib on the person's own computer and their cloud computer (core/oneLabib.ts), in English and Arabic: joined into strings.ts's tables. */
export const oneLabibEn = {
  'one.name': 'Labib',
  'one.cloud': 'Runs in the cloud now',
  'one.on': 'Runs on {name} now',
  'one.other': 'Runs on another of your computers now',
  'one.copies': 'The same agents on each. This phone uses whichever is on.',
  'one.unpair.body': 'This phone stops reaching Labib through that computer. You can pair it again any time with a new code.',
};

export const oneLabibAr: Record<keyof typeof oneLabibEn, string> = {
  'one.name': 'لبيب',
  'one.cloud': 'يعمل الآن في السحابة',
  'one.on': 'يعمل الآن على {name}',
  'one.other': 'يعمل الآن على جهاز آخر من أجهزتك',
  'one.copies': 'الوكلاء أنفسهم على كل منها، ويستخدم هذا الجوال أيها كان متاحا.',
  'one.unpair.body': 'لن يصل هذا الجوال إلى لبيب عبر ذلك الكمبيوتر. يمكنك الاقتران به من جديد في أي وقت برمز جديد.',
};
