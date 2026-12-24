/**
 * LABIB: which voice a live call speaks in (feedback 2026-12-20 #8). The server's own voice is a woman's (Sulafat), so an
 * agent with a man's name sounded wrong: Labib guesses the agent's gender from what it has, its instructions first (a
 * soul written to a woman: «من أنتِ», «كيف تعملين») and then its name, and a man's gets Live's male voice, Varo. Agents
 * have no gender of their own; a name Labib can't place counts as a man's, as most agents' names are.
 */

/** Live's male voice */
export const MALE_LIVE_VOICE = 'Varo';

export type AgentGender = 'female' | 'male';

/** Arabic addressed to a woman in an agent's instructions (the catalogue's souls, soul.ts's other headings) */
const FEMININE_AR = /أنتِ|أنتي|تعملين|تفعلينه|تفعلين|تعرفينه|تجدينه|تكتبين|تساعدين|تجعلين|اكتبي|احفظي|اسألي|تأكدي/;

/** women's names with no feminine ending, and the English ones (lower case, Arabic without «ال») */
const FEMALE_NAMES = new Set([
  'مريم', 'زينب', 'هند', 'نور', 'ريم', 'رهف', 'جود', 'لين', 'لجين', 'شهد', 'غدير', 'سعاد', 'وجدان', 'أريج', 'عبير', 'أمل',
  'روان', 'أفنان', 'جمان', 'حنين', 'ميار', 'رغد', 'وعد', 'دلال', 'نوال', 'إيمان', 'ايمان', 'منال', 'نجود', 'عهود', 'تسنيم',
  'رزان', 'سديم', 'ديم', 'غزل', 'وجد', 'لميس', 'نسرين', 'ياسمين', 'شيرين', 'جيهان', 'سوزان', 'بثينة', 'هديل', 'أسيل', 'اسيل',
  'رتاج', 'ملاك', 'آلاء', 'الاء', 'وئام', 'سلاف', 'نوف', 'عزيزة', 'بيان', 'جوري', 'لولوة', 'مزنة', 'العنود', 'عنود',
  'مشاعل', 'أثير', 'اثير', 'شوق', 'مرام', 'سمر', 'حنان', 'خلود', 'تهاني', 'أماني', 'اماني', 'أحلام', 'احلام', 'أنوار', 'انوار',
  'أفراح', 'افراح', 'ابتسام', 'انتصار', 'أم', 'ام', 'بشاير', 'جواهر', 'سماهر', 'مضاوي', 'بدور', 'زهور', 'نرمين',
  'ada', 'sara', 'sarah', 'maria', 'mia', 'emma', 'olivia', 'sophia', 'sofia', 'lina', 'deema', 'dima', 'layla', 'leila', 'nora', 'noura',
  'maya', 'lily', 'grace', 'alice', 'eve', 'luna', 'zoe', 'chloe', 'ella', 'anna', 'hannah', 'amira', 'yasmin', 'jasmine',
  'dana', 'reem', 'rania', 'huda', 'hind', 'salma', 'mona', 'lama', 'rana', 'ruba', 'dina', 'leen', 'lujain', 'jood',
  'rahaf', 'ghada', 'fatima', 'aisha', 'mariam', 'maryam', 'zainab', 'nour', 'noor', 'shahad', 'haya', 'ghala', 'joury',
  'nouf', 'alanoud', 'anoud', 'ruby', 'iris', 'rose', 'julia', 'laura', 'kate', 'claire', 'nina', 'elena', 'clara',
  'waad', 'lulwa', 'hessa', 'hissa', 'mashael', 'mashaal', 'razan', 'areej', 'abeer', 'lamia', 'lamya', 'asma', 'asmaa',
  'nada', 'maha', 'atheer', 'latifa', 'manal', 'amal', 'hanan', 'khulood', 'kholoud', 'shaima', 'shayma', 'afnan', 'hanin',
  'haneen', 'raghad', 'dalal', 'nawal', 'iman', 'eman', 'njood', 'nujood', 'ohoud', 'tasneem', 'tasnim', 'sadeem', 'deem',
  'ghazal', 'wajd', 'lamees', 'nisreen', 'nesreen', 'shereen', 'jehan', 'suzanne', 'buthaina', 'hadeel', 'aseel', 'ritaj',
  'malak', 'alaa', 'wiam', 'sulaf', 'aziza', 'bayan', 'mazna', 'muzna', 'bushra', 'boshra', 'munira', 'monira', 'shatha',
  'tahani', 'amani', 'samar', 'samira', 'sana', 'sanaa', 'maram', 'mayar', 'rawan', 'wijdan', 'ghadeer', 'suad', 'souad',
  'juman', 'jumana', 'tamara', 'yara', 'tala', 'lara', 'shoug', 'shouq', 'shoq', 'reema', 'rima',
]);

/** men's names that end as most women's do (ة, ى, اء, ا) */
const MALE_NAMES = new Set([
  'حمزة', 'أسامة', 'اسامة', 'عبيدة', 'طلحة', 'عكرمة', 'معاوية', 'قتادة', 'حذيفة', 'عروة', 'جبلة', 'ميسرة', 'عطية',
  'مصطفى', 'موسى', 'عيسى', 'يحيى', 'مرتضى', 'مجتبى', 'مرتضي', 'يحيي',
  'علاء', 'بهاء', 'ضياء', 'زكريا', 'رضا', 'طه', 'لوقا', 'يوشع',
  'براء', 'زكرياء', 'خليفة', 'مثنى', 'ربيعة',
]);

/** the first word of a name, without «ال» and its marks, for the lists */
function firstName(name: string): string {
  const word = name.trim().split(/\s+/)[0] ?? '';
  return word.replace(/[\u064B-\u0652\u0640]/g, '').toLowerCase();
}

/** a name's gender by itself: its lists, then Arabic's feminine endings; undefined when it can't tell */
export function genderOfName(name: string): AgentGender | undefined {
  const n = firstName(name);
  if (!n) return undefined;
  const bare = n.startsWith('ال') && n.length > 3 ? n.slice(2) : n;
  for (const x of [n, bare]) {
    if (MALE_NAMES.has(x)) return 'male';
    if (FEMALE_NAMES.has(x)) return 'female';
  }
  if (/[\u0600-\u06FF]/.test(bare) && /(ة|ى|اء|ا)$/.test(bare) && bare.length >= 3) return 'female';
  return undefined;
}

/** the agent's gender as Labib guesses it: its instructions, then its name; a man's when neither says */
export function guessAgentGender(bot: { name: string; instructions?: string; job?: string }): AgentGender {
  const words = `${bot.instructions ?? ''}\n${bot.job ?? ''}`;
  if (FEMININE_AR.test(words)) return 'female';
  return genderOfName(bot.name) ?? 'male';
}

/** the voice a live call with this agent speaks in: a man's gets Varo, a woman's the server's own (undefined) */
export function liveVoiceFor(bot: { name: string; instructions?: string; job?: string }): string | undefined {
  return guessAgentGender(bot) === 'male' ? MALE_LIVE_VOICE : undefined;
}
