/**
 * LABIB: a man's name wears a man's face and a woman's name a woman's (the owner, 2026-12-26). An agent has no gender of
 * its own, so it is read from its name: the lists below, then Arabic's feminine endings; any other Arabic name counts as a
 * man's. A name in Latin letters that is in neither list says nothing ("Scout"), and keeps whichever face it has.
 * The voice of a live call goes by the same lists (apps/desktop `voiceGender.ts`).
 */
import { PORTRAITS, isPortrait, type Portrait } from './catalog';
import { hash } from './hash';
import type { AvatarStyle } from './style';

export type AgentGender = 'female' | 'male';

const words = (text: string): string[] => text.trim().split(/\s+/);

/** women's names with no feminine ending, and the English ones (lower case, Arabic without «ال») */
const FEMALE_NAMES = new Set(words(`
  مريم زينب هند نور ريم رهف جود لين لجين شهد غدير سعاد وجدان أريج عبير أمل روان أفنان جمان حنين ميار رغد وعد دلال نوال إيمان
  ايمان منال نجود عهود تسنيم رزان سديم ديم غزل وجد لميس نسرين ياسمين شيرين جيهان سوزان بثينة هديل أسيل اسيل رتاج ملاك آلاء
  الاء وئام سلاف نوف عزيزة بيان جوري لولوة مزنة العنود عنود مشاعل أثير اثير شوق مرام سمر حنان خلود تهاني أماني اماني أحلام احلام
  أنوار انوار أفراح افراح ابتسام انتصار أم ام بشاير جواهر سماهر مضاوي بدور زهور نرمين
  وسن تالين كوثر هاجر سحر ابتهال اعتماد إلهام الهام سهام رنيم ريناد رند ليان رسيل أريام اريام أرياف ارياف هتون درر لمار رفيف
  نجوى عفاف إخلاص اخلاص رحاب رباب سوسن سهير عبق ترف وريف شروق إشراق اشراق أشواق اشواق أمجاد امجاد أضواء ميس مي
  ada sara sarah maria mia emma olivia sophia sofia lina deema dima layla leila nora noura maya lily grace alice eve luna zoe
  chloe ella anna hannah amira yasmin jasmine dana reem rania huda hind salma mona lama rana ruba dina leen lujain jood rahaf
  ghada fatima aisha mariam maryam zainab nour noor shahad haya ghala joury nouf alanoud anoud ruby iris rose julia laura kate
  claire nina elena clara waad lulwa hessa hissa mashael mashaal razan areej abeer lamia lamya asma asmaa nada maha atheer latifa
  manal amal hanan khulood kholoud shaima shayma afnan hanin haneen raghad dalal nawal iman eman njood nujood ohoud tasneem tasnim
  sadeem deem ghazal wajd lamees nisreen nesreen shereen jehan suzanne buthaina hadeel aseel ritaj malak alaa wiam sulaf aziza
  bayan mazna muzna bushra boshra munira monira shatha tahani amani samar samira sana sanaa maram mayar rawan wijdan ghadeer suad
  souad juman jumana tamara yara tala lara shoug shouq shoq reema rima
  sama juno olive hazel nourah norah sarra farah wafa hala heba hiba mai abrar lulu lulua khadija zahra zahraa layan layla rital
  amelia ava isabella charlotte emily abigail elizabeth victoria sophie lucy ellie molly jane jessica jennifer amy karen linda
  mary margaret susan helen diana eva stella violet penelope natalie nadia nadine rachel rebecca samantha vera
`));

/** men's names that end as most women's do (ة, ه, ى, اء, ا), and the English ones (lower case) */
const MALE_NAMES = new Set(words(`
  حمزة أسامة اسامة عبيدة طلحة عكرمة معاوية قتادة حذيفة عروة جبلة ميسرة عطية خزيمة رفاعة عمارة جمعة عبادة سلامة ثعلبة
  حمزه أسامه اسامه عبيده طلحه عكرمه معاويه قتاده حذيفه عروه ميسره عطيه خزيمه رفاعه عماره جمعه عباده سلامه خليفه ربيعه نزيه وجيه عبده
  مصطفى موسى عيسى يحيى مرتضى مجتبى مرتضي يحيي علاء بهاء ضياء زكريا رضا طه لوقا يوشع براء زكرياء خليفة مثنى ربيعة
  mohammed mohamed muhammad mohammad mohamad ahmed ahmad khalid khaled fahad fahd faisal saud sultan turki nasser naser nawaf bandar
  majed majid saad saeed saed said salem salim sami rami rakan raed raid rayan talal tariq tarek thamer omar umar ali hassan hasan
  hussein hussain ibrahim yousef yusuf youssef yazeed yazid zaid zayd ziyad ziad waleed walid hamad hamed hamza hadi hisham hani
  hatem adel adil amin ameen anas ayman badr bader basel basil bassam fares faris fawaz firas ghazi ismail jaber jamal kareem karim
  mishal meshal mishari meshari yasir sulayman ibraheem abdul fahid faysal saif rayyan yousuf mansour mansoor marwan mazen mubarak muhannad mohannad musab mutaz naif nayef osama qasim rashid rashed salman samir
  sanad saleh sattam suhail suliman sulaiman wael yasser yahya fahim rafiq mustafa musa mousa issa laith loay haitham nabil emad imad
  mohsen muneer munir ammar azzam bilal hazem ihab jassim khalifa labib luay malik meqdad murad nayif obaid othman uthman qais riyadh
  adam james john jack david daniel michael mike tom thomas william henry george charles charlie oliver leo max ben noah liam lucas
  ethan jacob joseph joe peter paul mark matthew robert bob richard steve steven kevin brian eric simon oscar otto hugo felix arthur
  harry milo atlas basilio alexander andrew anthony benjamin edward frank gary jason jeff kenneth nathan patrick philip ryan scott
`));

/** the first word of a name, without «ال» and its marks, for the lists */
function firstName(name: string): string {
  const word = name.trim().split(/\s+/)[0] ?? '';
  return word.replace(/[\u064B-\u0652\u0640]/g, '').toLowerCase();
}

/** Whose name it is; undefined when it can't tell (no name yet, or Latin letters in neither list). */
export function genderOfName(name: string): AgentGender | undefined {
  const n = firstName(name);
  if (!n) return undefined;
  const bare = n.startsWith('ال') && n.length > 3 ? n.slice(2) : n;
  for (const x of [n, bare]) {
    if (MALE_NAMES.has(x)) return 'male';
    if (FEMALE_NAMES.has(x)) return 'female';
  }
  if (/^(abd|abu)[a-z-]{2,}$/.test(n)) return 'male';
  if (!/^[\u0621-\u064A]{3,}$/.test(bare)) return undefined;
  // عبدالله, نصرالله: a man's, though it ends in ه
  return /(ة|ه|ى|اء|ا)$/.test(bare) && !/الله$/.test(bare) && !bare.startsWith('عبد') ? 'female' : 'male';
}

export const genderOfPortrait = (p: Portrait): AgentGender => (p.startsWith('woman') ? 'female' : 'male');

/** The characters a name may wear: its gender's, or all twenty when it says nothing. */
export const portraitsFor = (gender: AgentGender | undefined): readonly Portrait[] =>
  (gender ? PORTRAITS.filter((p) => genderOfPortrait(p) === gender) : PORTRAITS);

/** `style` for an agent called `name`: a character of the other gender becomes one of the name's, always the same one, on the background picked for it. */
export function suitName(style: AvatarStyle, name: string | undefined): AvatarStyle {
  const gender = name ? genderOfName(name) : undefined;
  if (!gender || !isPortrait(style.character) || genderOfPortrait(style.character) === gender) return style;
  const those = portraitsFor(gender);
  return { ...style, character: those[(hash(`${style.character}:${firstName(name!)}`) >>> 3) % those.length]! };
}

/**
 * The face once a new agent's name changed from `was` to `name`: it follows the name when the name's gender did, starting
 * from `chosen` (the face drawn or picked last). While the gender stays, a face the person picked stays too.
 */
export function followName(face: AvatarStyle, chosen: AvatarStyle, was: string, name: string): AvatarStyle {
  const gender = genderOfName(name);
  return !gender || gender === genderOfName(was) ? face : suitName(chosen, name);
}
