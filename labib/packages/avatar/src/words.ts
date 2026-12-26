/**
 * LABIB: the twenty characters and the backgrounds in words, in both languages: what a picker calls each one to a screen
 * reader and in its tooltip, on the computer and on the phone.
 */
import type { Portrait } from './catalog';

export const PORTRAIT_WORDS: Readonly<Record<'en' | 'ar', Readonly<Record<Portrait, string>>>> = {
  en: {
    'man-1': 'Man in a red shemagh, short beard',
    'man-2': 'Man in a white ghutra, short beard',
    'woman-1': 'Woman in a loose black scarf',
    'woman-2': 'Woman with short hair and an earring',
    'man-3': 'Man with messy hair and glasses',
    'woman-3': 'Woman in a navy hijab and glasses',
    'man-4': 'Man in a suit, grey beard',
    'man-5': 'Young man with headphones',
    'woman-4': 'Woman in a grey hijab and glasses',
    'woman-5': 'Woman with curly hair and headphones',
    'man-6': 'Man in a white ghutra, moustache',
    'woman-6': 'Woman with short hair and a blazer',
    'man-7': 'Young man in a red shemagh',
    'woman-7': 'Woman in a black scarf, calm look',
    'man-8': 'Man in a tan jacket, short beard',
    'man-9': 'Man in a navy blazer',
    'woman-8': 'Woman with long wavy hair',
    'woman-9': 'Woman in a navy hijab',
    'man-10': 'Young man with a headset',
    'man-11': 'Older man in a red shemagh',
  },
  ar: {
    'man-1': 'رجل بشماغ أحمر ولحية قصيرة',
    'man-2': 'رجل بغترة بيضاء ولحية قصيرة',
    'woman-1': 'امرأة بطرحة سوداء',
    'woman-2': 'امرأة بشعر قصير وقرط',
    'man-3': 'رجل بنظارة وشعر مبعثر',
    'woman-3': 'امرأة بحجاب كحلي ونظارة',
    'man-4': 'رجل ببدلة رسمية ولحية رمادية',
    'man-5': 'شاب بسماعات رأس',
    'woman-4': 'امرأة بحجاب رمادي ونظارة',
    'woman-5': 'امرأة بشعر مجعد وسماعات رأس',
    'man-6': 'رجل بغترة بيضاء وشارب',
    'woman-6': 'امرأة بشعر قصير وسترة رسمية',
    'man-7': 'شاب بشماغ أحمر',
    'woman-7': 'امرأة بطرحة سوداء ونظرة هادئة',
    'man-8': 'رجل بسترة بنية ولحية قصيرة',
    'man-9': 'رجل بسترة كحلية',
    'woman-8': 'امرأة بشعر طويل متموج',
    'woman-9': 'امرأة بحجاب كحلي',
    'man-10': 'شاب بسماعة وميكروفون',
    'man-11': 'رجل كبير بشماغ أحمر',
  },
};

/** The backgrounds (`BACKDROPS`), by their swatch. */
export const BACKDROP_WORDS: Readonly<Record<'en' | 'ar', Readonly<Record<number, string>>>> = {
  en: { 13: 'Green', 14: 'Blue', 15: 'Wine', 16: 'Tan', 17: 'Purple', 18: 'Sky blue', 19: 'Dusty pink', 20: 'Sand', 21: 'Teal', 22: 'Clay', 23: 'Light grey', 12: 'Labib green' },
  ar: { 13: 'أخضر', 14: 'أزرق', 15: 'عنابي', 16: 'جملي', 17: 'بنفسجي', 18: 'سماوي', 19: 'وردي هادئ', 20: 'رملي', 21: 'فيروزي', 22: 'طيني', 23: 'رمادي فاتح', 12: 'أخضر لبيب' },
};
