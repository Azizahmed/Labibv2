/**
 * The words a card's text version adds of its own (Jadawel 1171 #49): what Telegram, a phone on an older version and
 * other bots read for a card. The card's own content is the bot's, in whatever language it wrote; these are the few
 * words around it, in the computer's language (the core's system language, given to the host).
 */
export type CardLang = 'ar' | 'en';

export const CARD_WORDS = {
  en: {
    loading: 'Working on it…',
    failed: 'This card could not be filled in.',
    empty: '(empty)',
    number: (n: string) => `No. ${n}`,
    due: (d: string) => `due ${d}`,
    from: 'From',
    to: 'To',
    columns: ['Item', 'Qty', 'Price', 'Amount'],
    subtotal: 'Subtotal',
    discount: 'Discount',
    tax: (rate: number) => `Tax (${rate}%)`,
    total: 'Total',
    source: 'Source',
    unconfirmed: 'Unconfirmed',
    match: { upcoming: 'Not played yet', live: 'Live', finished: 'Full time', postponed: 'Postponed' },
    app: { made: 'An app from Labib and Jadawel', approval: 'Before it shows or saves data, open it and approve it once in Jadawel.' },
    screens: 'Reply with the number of the one you want, or “you choose”.',
  },
  ar: {
    loading: 'يجري العمل عليها…',
    failed: 'تعذّر ملء هذه البطاقة.',
    empty: '(فارغة)',
    number: (n: string) => `رقم ${n}`,
    due: (d: string) => `تستحق في ${d}`,
    from: 'من',
    to: 'إلى',
    columns: ['البند', 'الكمية', 'السعر', 'المبلغ'],
    subtotal: 'المجموع الفرعي',
    discount: 'الخصم',
    tax: (rate: number) => `الضريبة (${rate}%)`,
    total: 'الإجمالي',
    source: 'المصدر',
    unconfirmed: 'غير مؤكد',
    match: { upcoming: 'لم تُلعب بعد', live: 'مباشر', finished: 'انتهت', postponed: 'مؤجلة' },
    app: { made: 'تطبيق من لبيب وجداول', approval: 'قبل أن يعرض البيانات أو يحفظها، افتحه ووافق عليه مرة واحدة في جداول.' },
    screens: 'اكتب رقم الشاشة التي تريدها، أو «اختر لي».',
  },
} as const;

/** The computer's language from a system language tag: Arabic when it is, else English. */
export const cardLangOf = (systemLanguage: string | undefined): CardLang => (/^ar\b/i.test(systemLanguage ?? '') ? 'ar' : 'en');
