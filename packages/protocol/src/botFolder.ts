/**
 * LABIB: the name of a new bot's own folder (`~/Labib/<name>`), made from the bot's name so the person can find it.
 *
 * Arabic names are written in Latin letters (رائد -> raed, حصة -> hessa) rather than kept in Arabic. Every file system
 * Labib runs on stores Arabic file names, but the agents inside the folder don't all cope: Claude Code files its chats
 * and its own memory per folder under a name where every character that isn't an ASCII letter or digit becomes `-`
 * (`~/.claude/projects/-home-x-Labib----`), so two Arabic names of the same length would share one, and one bot would
 * read another's memory. Windows tools that read paths in the system's code page break on them too. A transliteration
 * keeps the folder readable and plain ASCII, as every folder before this was.
 *
 * Only new bots are named this way: a bot's folder is fixed when it is made (`BotsService.update` keeps it), so the
 * folders of bots made before this (Arabic names were `bot`, `bot-2`, …) stay where they are.
 *
 * The result is lower-case `a-z`, `0-9` and single `-` inside, at most 40 characters, never empty (`bot`) and never a
 * name Windows reserves (`con`, `nul`, `com1`, …). Making it unique among the bots is `BotsService.uniqueSlug`'s job.
 */
import { slugify } from './util';

/** Arabic letters (and the Persian ones a name may borrow) as written in Latin; context rules are in `arabicWord` */
const LETTERS: Readonly<Record<string, string>> = {
  'ا': 'a', 'أ': 'a', 'إ': 'e', 'آ': 'a', 'ٱ': 'a', 'ء': 'a', 'ئ': 'e', 'ؤ': 'o', 'ى': 'a', 'ة': 'a',
  'ب': 'b', 'ت': 't', 'ث': 'th', 'ج': 'j', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'dh', 'ر': 'r', 'ز': 'z', 'س': 's',
  'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'a', 'غ': 'gh', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l',
  'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'w', 'ي': 'y',
  'پ': 'p', 'چ': 'ch', 'ژ': 'zh', 'گ': 'g', 'ک': 'k', 'ی': 'y', 'ە': 'a', 'ۀ': 'a',
};

/**
 * Names spelled the way their owners write them in Latin letters. Arabic script leaves short vowels out, so letters
 * alone give `hsa` for حصة; these come first. The Saudi ready agents' names are here with the catalogue's own spelling.
 */
const NAMES_SOURCE: Readonly<Record<string, string>> = {
  // the ready agents in the catalogue (`labib/packages/catalogue/data`)
  'أمين': 'amin', 'بندر': 'bandar', 'تركي': 'turki', 'جود': 'jood', 'حصة': 'hessa', 'حمد': 'hamad', 'رائد': 'raed',
  'راكان': 'rakan', 'رفيق': 'rafiq', 'ريم': 'reem', 'زيد': 'zaid', 'سالم': 'salem', 'سامي': 'sami', 'سعد': 'saad',
  'سند': 'sanad', 'فهد': 'fahad', 'فهيم': 'fahim', 'لولوة': 'lulwa', 'مشعل': 'mishal', 'نواف': 'nawaf', 'نور': 'nour',
  'نوف': 'nouf', 'هادي': 'hadi', 'لبيب': 'labib', 'راسخ': 'rasikh',
  // common Saudi names
  'محمد': 'mohammed', 'أحمد': 'ahmed', 'محمود': 'mahmoud', 'عبدالله': 'abdullah', 'عبدالرحمن': 'abdulrahman',
  'عبدالعزيز': 'abdulaziz', 'عبدالمجيد': 'abdulmajeed', 'عبدالكريم': 'abdulkareem', 'عبدالملك': 'abdulmalik',
  'خالد': 'khalid', 'فيصل': 'faisal', 'سعود': 'saud', 'سلطان': 'sultan', 'نايف': 'naif', 'ماجد': 'majed', 'عمر': 'omar',
  'علي': 'ali', 'حسن': 'hassan', 'حسين': 'hussein', 'إبراهيم': 'ibrahim', 'يوسف': 'yousef', 'عثمان': 'othman',
  'ياسر': 'yasser', 'ناصر': 'nasser', 'منصور': 'mansour', 'مشاري': 'mishari', 'راشد': 'rashed', 'وليد': 'waleed',
  'طلال': 'talal', 'بدر': 'badr', 'زياد': 'ziyad', 'هشام': 'hisham', 'عادل': 'adel', 'سليمان': 'sulaiman',
  'صالح': 'saleh', 'متعب': 'miteb', 'ثامر': 'thamer', 'تميم': 'tamim', 'يزيد': 'yazeed', 'مازن': 'mazen', 'أنس': 'anas',
  'عمار': 'ammar', 'حمزة': 'hamza', 'مساعد': 'musaed', 'سارة': 'sara', 'نورة': 'noura', 'لطيفة': 'latifa',
  'منيرة': 'munira', 'هيفاء': 'haifa', 'دانة': 'dana', 'غادة': 'ghada', 'شهد': 'shahad', 'لمى': 'lama', 'رغد': 'raghad',
  'أمل': 'amal', 'هند': 'hind', 'مريم': 'maryam', 'فاطمة': 'fatimah', 'عائشة': 'aisha', 'خديجة': 'khadija',
  'العنود': 'alanoud', 'الجوهرة': 'aljohara', 'دلال': 'dalal', 'منى': 'mona', 'هدى': 'huda', 'رنا': 'rana',
  'ليلى': 'layla', 'سلمى': 'salma', 'عبير': 'abeer', 'أسماء': 'asma', 'مها': 'maha', 'وعد': 'waad', 'بشرى': 'bushra',
  'رهف': 'rahaf', 'جواهر': 'jawaher', 'نجلاء': 'najla', 'سمر': 'samar', 'أروى': 'arwa', 'ديما': 'dima', 'لين': 'leen',
  'تالا': 'tala', 'يارا': 'yara', 'رزان': 'razan', 'شيخة': 'shaikha', 'موضي': 'modhi', 'مشاعل': 'mashael',
  'الله': 'allah', 'عبد': 'abd', 'أبو': 'abu', 'بن': 'bin',
  // words a bot is often named after, by what it does
  'مترجم': 'mutarjim', 'باحث': 'bahith', 'محاسب': 'muhasib', 'كاتب': 'katib', 'مدير': 'mudeer', 'مكتب': 'maktab',
  'ذكي': 'dhaki', 'مستشار': 'mustashar', 'معلم': 'muallim', 'مدرب': 'mudarrib', 'محلل': 'muhallil', 'مراجع': 'muraji',
  'منسق': 'munassiq', 'مخطط': 'mukhattit', 'مصمم': 'musammim', 'مطور': 'mutawwir', 'مبرمج': 'mubarmij',
  'مسوق': 'musawwiq', 'مبيعات': 'mabeeat', 'تسويق': 'taswiq', 'محامي': 'muhami', 'طبيب': 'tabeeb', 'مالية': 'maliya',
  'بيانات': 'bayanat', 'مقالات': 'maqalat', 'مواعيد': 'mawaeed', 'سكرتير': 'sekrateer', 'خبير': 'khabeer',
};

/** spellings a name is typed in interchangeably (hamza on alef, final ى or ي, ة or ه) all find the same entry */
const nameKey = (w: string): string => w.replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ی/g, 'ي').replace(/ک/g, 'ك');
const NAMES: ReadonlyMap<string, string> = new Map(Object.entries(NAMES_SOURCE).map(([ar, en]) => [nameKey(ar), en]));

/** runs of Arabic letters (the Arabic block's letters, past the digits and marks) */
const ARABIC_RUN = /([\u0621-\u063A\u0641-\u064A\u0671-\u06D3\u06D5\u06FA-\u06FF]+)/;
/** harakat, shadda, Quranic marks and tatweel: a name reads the same without them */
const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
/** direction marks and zero-width characters, invisible in a name */
const INVISIBLE = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
/** names Windows reserves for devices, whatever follows them */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/;

const isVowel = (unit: string): boolean => /^[aeiou]/.test(unit);

/** one Arabic word in Latin letters: a known name as its owners spell it, otherwise letter by letter */
function arabicWord(word: string): string {
  const key = nameKey(word);
  const known = NAMES.get(key);
  if (known) return known;
  // the article: الراشد -> al + rashed
  if (key.startsWith('ال') && key.length > 2) {
    const rest = NAMES.get(key.slice(2));
    if (rest) return `al${rest}`;
  }
  const chars = [...word];
  const units: string[] = [];
  chars.forEach((c, i) => {
    const prev = chars[i - 1];
    const next = chars[i + 1];
    const last = i === chars.length - 1;
    const nearAlef = prev === 'ا' || next === 'ا';
    // و and ي are consonants at the start of a word and beside an alef, and long vowels elsewhere
    if (c === 'و') units.push(i === 0 || nearAlef ? 'w' : last ? 'u' : 'ou');
    else if (c === 'ي' || c === 'ی') units.push(i === 0 || nearAlef || next === 'و' ? 'y' : last ? 'i' : 'ee');
    else if (c === 'ة') units.push(prev === 'ا' ? 'h' : 'a');
    else units.push(LETTERS[c] ?? '');
  });
  // two consonants to start a word read as one syllable with a short a between them (فهد -> fahd, نواف -> nawaf)
  if (units.length > 2 && units[0] && units[1] && !isVowel(units[0]) && !isVowel(units[1])) units.splice(1, 0, 'a');
  return units.join('');
}

/** a new bot's folder name, from its name: see the file's comment */
export function botFolderName(name: string): string {
  const clean = name
    .normalize('NFKC') // presentation forms and ligatures (ﻻ, ﷲ) to plain letters, full-width Latin to ASCII
    .replace(INVISIBLE, '')
    .replace(MARKS, '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  const latin = clean.split(ARABIC_RUN).map((part, i) => (i % 2 ? `-${arabicWord(part)}-` : part)).join('');
  // a name written in both scripts (Raed رائد) is one word, not two
  const words = latin.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036F]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  // `slugify` cuts at 40 characters, which can leave a `-` at the end
  const slug = slugify(words.filter((w, i) => w !== words[i - 1]).join('-')).replace(/-+$/, '') || 'bot';
  return WINDOWS_RESERVED.test(slug) ? `${slug}-bot` : slug;
}
