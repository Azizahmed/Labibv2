import type { Lang } from './strings';
import { PERSONAL, type CloudPlan } from './plans';

/**
 * A computer given for nothing from the admin website: which servers can take it, when it ends, and what a refusal says.
 * The server decides (labib/server/src/panel/service.ts, `giveFree`); this only saves the owner a refused try, and says
 * the refusal in their language. test/freePlan.test.ts reads the server's list of refusals, so none is left without words.
 */
export type FreePlanId = CloudPlan['id'];

/** what the choice needs of a server (`GET /v1/admin/servers`) */
export interface ServerRoom {
  name: string; state: 'active' | 'draining' | 'removed'; reachable: boolean; computers: number | null; maxComputers: number | null;
  memAvailableMb: number | null; imagePresent: boolean | null; maxCpus?: number | null; maxMemoryMb?: number | null; maxDiskGb?: number | null;
}

export const FREE_REFUSALS = {
  readOnly: { ar: 'دورك للاطّلاع فقط، فلا يمكنك إعطاء كمبيوتر مجاني.', en: 'Your role is view only, so you can’t give a free computer.' },
  noCustomer: { ar: 'لم يعد هذا العميل موجودا.', en: 'That customer is no longer there.' },
  closed: { ar: 'هذا الحساب مغلق.', en: 'That account was closed.' },
  unverified: { ar: 'سجّل أحدهم حسابا بهذا البريد ولم يؤكّده، فقد لا يكون الشخص المقصود. اطلب منه تأكيد بريده أولا، أو أعطه الكمبيوتر من صفحة العميل إن كنت متأكدا.', en: 'Someone made an account with this email but never confirmed it, so it may not be them. Ask them to confirm their email first, or give it from their customer page if you are sure.' },
  suspended: { ar: 'هذا الحساب موقوف. ارفع الإيقاف أولا.', en: 'That account is suspended. Lift the suspension first.' },
  badPlan: { ar: 'اختر باقة من القائمة.', en: 'Pick a plan from the list.' },
  badDate: { ar: 'اختر تاريخا بعد اليوم، خلال ثلاث سنوات.', en: 'Pick a date after today, within three years.' },
  paysAlready: { ar: 'هذا الشخص يدفع لباقة الآن. أكّد أدناه لتصبح مجانية.', en: 'This person pays for a plan now. Confirm below to make it free.' },
  settingUp: { ar: 'كمبيوتره قيد التجهيز الآن. حاول بعد بضع دقائق.', en: 'Their computer is being set up right now. Try again in a few minutes.' },
  setupFailed: { ar: 'لم يكتمل تجهيز كمبيوتره، وجزء منه باقٍ على خادمه. يجب إصلاح ذلك أولا.', en: 'Setting up their computer didn’t finish, and part of it is still on its server. That needs fixing first.' },
  elsewhere: { ar: 'لهذا الشخص كمبيوتر على خادم آخر. انقله أولا من قسم الخوادم، أو افتح صفحته لإعطائه الباقة حيث هو.', en: 'This person has a computer on another server. Move it first under Servers, or open their page to give them the plan where it is.' },
  pickServer: { ar: 'اختر الخادم.', en: 'Pick a server.' },
  noServer: { ar: 'لم يعد هذا الخادم موجودا. حدّث الصفحة.', en: 'That server is no longer there. Refresh the page.' },
  serverDraining: { ar: 'هذا الخادم لا يستقبل كمبيوترات جديدة.', en: 'That server isn’t taking new computers.' },
  serverDown: { ar: 'هذا الخادم لا يستجيب.', en: 'That server isn’t answering.' },
  serverNoImage: { ar: 'لا توجد صورة كمبيوتر لبيب على هذا الخادم بعد.', en: 'That server doesn’t have the Labib computer’s image yet.' },
  serverFull: { ar: 'هذا الخادم ممتلئ.', en: 'That server is full.' },
  tooBig: { ar: 'الباقة أكبر مما يعطيه هذا الخادم.', en: 'The plan is larger than this server gives.' },
  notFree: { ar: 'ليست لديه باقة مجانية لإنهائها.', en: 'They have no free plan to end.' },
} as const satisfies Record<string, Record<Lang, string>>;
export type FreeRefusalCode = keyof typeof FREE_REFUSALS;

/** a refusal in the operator's language, or the server's own words for anything else */
export const refusalText = (code: string, message: string, lang: Lang): string => (Object.hasOwn(FREE_REFUSALS, code) ? FREE_REFUSALS[code as FreeRefusalCode][lang] : message);

/** why a server can't take a new computer of this plan now; null: it can */
export function serverBlocked(s: ServerRoom, plan: FreePlanId): FreeRefusalCode | null {
  const shape = PERSONAL.find((p) => p.id === plan)!.shape;
  if (s.state !== 'active') return 'serverDraining';
  if (!s.reachable) return 'serverDown';
  if (s.imagePresent === false) return 'serverNoImage';
  if (shape.cpu > (s.maxCpus ?? Infinity) || shape.memory * 1024 > (s.maxMemoryMb ?? Infinity) || shape.disk > (s.maxDiskGb ?? Infinity)) return 'tooBig';
  if (s.computers !== null && s.maxComputers !== null && s.computers >= s.maxComputers) return 'serverFull';
  return null;
}

/** a date picked as `2027-01-20` lasts to that day's end in Riyadh; empty: no end date */
export function endOfDay(date: string): number | null {
  if (!date) return null;
  const at = Date.parse(`${date}T23:59:59+03:00`);
  return Number.isNaN(at) ? null : at;
}
