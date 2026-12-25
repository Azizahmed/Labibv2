import type { Lang } from './strings';

/** Moving computers between servers (labib/server/src/panel/moves.ts): what the console gets, and its words. */
export type MoveStep = 'queued' | 'reserving' | 'waiting' | 'closing' | 'saving' | 'copying' | 'filling' | 'checking' | 'switching' | 'opening' | 'retiring' | 'returning' | 'done' | 'failed' | 'cancelled' | 'backing' | 'undone';
export interface MoveHost { name: string; answers: boolean; state: string | null; moves: boolean; arch: string | null; computers: number | null; maxComputers: number | null; diskFreeMb: number | null; memAvailableMb: number | null }
export interface MoveComputer { id: string; owner: string; host: string; state: string; moving: boolean }
export interface MoveLine {
  id: string; computerId: string; owner: string; from: string; to: string | null; step: MoveStep; error: { code: string; message: string } | null; askedBy: string; batch: string | null;
  createdAt: number; stepAt: number; closedAt: number | null; backAt: number | null; finishedAt: number | null; sizeBytes: number | null;
  cancelling: boolean; canCancel: boolean; copy: 'kept' | 'deleted' | 'lost' | null; copyOn: string | null; keepUntil: number | null; canGoBack: boolean;
}
export interface MovesPage { hosts: MoveHost[]; computers: MoveComputer[]; moves: MoveLine[] }

/** where a move is, and whether its person can use the computer meanwhile */
export const MOVE_STEPS: Record<MoveStep, { ar: string; en: string; tone: 'neutral' | 'warn' | 'ok' | 'danger' }> = {
  queued: { ar: 'ينتظر دوره', en: 'Waiting its turn', tone: 'neutral' },
  reserving: { ar: 'يجهز مكانه على الخادم الجديد', en: 'Getting its place ready', tone: 'neutral' },
  waiting: { ar: 'ينتظر أن ينهي الوكيل عمله', en: 'Waiting for an agent to finish', tone: 'neutral' },
  closing: { ar: 'يوقف الكمبيوتر', en: 'Stopping the computer', tone: 'warn' },
  saving: { ar: 'يحفظ نسخة كاملة', en: 'Saving a full copy', tone: 'warn' },
  copying: { ar: 'ينقل النسخة إلى الخادم الجديد', en: 'Copying to the new server', tone: 'warn' },
  filling: { ar: 'يضع الملفات ويقارنها', en: 'Putting the files in and comparing them', tone: 'warn' },
  checking: { ar: 'يتأكد أن الكمبيوتر الجديد هو نفسه ويعمل', en: 'Checking the new computer', tone: 'warn' },
  switching: { ar: 'يحول إلى الخادم الجديد', en: 'Switching over', tone: 'warn' },
  opening: { ar: 'يعيده إلى صاحبه', en: 'Giving it back', tone: 'warn' },
  retiring: { ar: 'يعمل على الخادم الجديد، ونبلغ القديم', en: 'Working on the new server; telling the old one', tone: 'ok' },
  returning: { ar: 'لم ينجح النقل، ويعود كما كان', en: 'It didn’t work; putting it back', tone: 'danger' },
  done: { ar: 'اكتمل النقل', en: 'Moved', tone: 'ok' },
  failed: { ar: 'لم ينجح، وبقي على خادمه', en: 'Failed; it stayed where it was', tone: 'danger' },
  cancelled: { ar: 'ألغي، وبقي على خادمه', en: 'Cancelled; it stayed where it was', tone: 'neutral' },
  backing: { ar: 'يعود إلى النسخة القديمة', en: 'Going back to the old copy', tone: 'warn' },
  undone: { ar: 'عاد إلى النسخة القديمة', en: 'Went back to the old copy', tone: 'neutral' },
};

/** why a move was refused or failed: every code of the server's (`MoveErrorCode`), and the two of the panel's a move can meet */
export const MOVE_ERRORS: Record<string, Record<Lang, string>> = {
  cantMove: { ar: 'هذه الكمبيوترات ليست على خوادمنا، فلا يمكن نقلها.', en: 'These computers aren’t on servers of ours, so they can’t be moved.' },
  noComputer: { ar: 'لا يوجد كمبيوتر بهذا الاسم.', en: 'There is no such computer.' },
  notMovable: { ar: 'لا يمكن نقل الكمبيوتر وهو في حالته هذه.', en: 'The computer can’t be moved in the state it is in.' },
  already: { ar: 'يجري نقل هذا الكمبيوتر الآن.', en: 'This computer is being moved already.' },
  sameServer: { ar: 'هو على هذا الخادم الآن. اختر خادما آخر.', en: 'It is on that server already. Pick another one.' },
  noServer: { ar: 'لا يوجد خادم آخر يتسع له الآن.', en: 'No other server can take it now.' },
  draining: { ar: 'الخادم لا يستقبل كمبيوترات جديدة. فعّله أو اختر غيره.', en: 'That server isn’t taking computers. Activate it or pick another one.' },
  serverDown: { ar: 'أحد الخادمين لا يستجيب.', en: 'One of the two servers isn’t answering.' },
  oldServer: { ar: 'برنامج labib-hostd على أحد الخادمين قديم. حدّثه أولا.', en: 'One server’s labib-hostd is too old to move computers. Update it first.' },
  noImage: { ar: 'صورة كمبيوتر لبيب ليست على الخادم الجديد بعد.', en: 'The new server doesn’t have the Labib computer’s image yet.' },
  full: { ar: 'الخادم الجديد ممتلئ.', en: 'The new server is full.' },
  tooBig: { ar: 'الخادم الجديد لا يعطي كمبيوترا بهذا الحجم.', en: 'The new server doesn’t give a computer this large.' },
  noMemory: { ar: 'الذاكرة المتاحة على الخادم الجديد لا تكفي.', en: 'The new server doesn’t have enough memory free.' },
  noDisk: { ar: 'مساحة القرص على الخادم الجديد لا تكفي.', en: 'The new server doesn’t have enough disk free.' },
  sameAddress: { ar: 'الخادمان يعطيان الكمبيوترات العنوان نفسه. غيّر COMPUTER_DOMAIN على أحدهما.', en: 'Both servers give computers the same address. Change COMPUTER_DOMAIN on one of them.' },
  idTaken: { ar: 'على الخادم الجديد كمبيوتر آخر بالمعرّف نفسه.', en: 'The new server has another computer by the same id.' },
  noAnswer: { ar: 'عنوان الكمبيوتر الجديد لا يستجيب. راجع DNS والشهادة وnginx على الخادم الجديد.', en: 'The new address doesn’t answer. Check DNS, the certificate and nginx on the new server.' },
  busy: { ar: 'كان الكمبيوتر مشغولا بإصلاح أو تغيير طوال الوقت. حاول لاحقا.', en: 'The computer was being repaired or changed all the while. Try later.' },
  changed: { ar: 'تغيّر الكمبيوتر أو حُذف أثناء النقل.', en: 'The computer was changed or deleted meanwhile.' },
  stopFailed: { ar: 'لم يتوقف الكمبيوتر على الخادم القديم.', en: 'The computer didn’t stop on the old server.' },
  saveFailed: { ar: 'لم ينجح حفظ النسخة على الخادم القديم.', en: 'Saving the copy on the old server didn’t work.' },
  copyFailed: { ar: 'لم ينجح نقل النسخة بين الخادمين.', en: 'Copying between the two servers didn’t work.' },
  fillFailed: { ar: 'لم تطابق الملفات على الخادم الجديد النسخة.', en: 'The files on the new server didn’t match the copy.' },
  unhealthy: { ar: 'الكمبيوتر الجديد لم يعمل كما يجب.', en: 'The new computer didn’t work as it should.' },
  notSame: { ar: 'الكمبيوتر الجديد ليس نفسه (مفتاحه أو أجهزته مختلفة).', en: 'The new computer isn’t the same one (its key or its devices differ).' },
  oldImage: { ar: 'صورة الكمبيوتر على الخادم الجديد أقدم. حدّثها أولا.', en: 'The new server’s computer image is older. Update it first.' },
  sourceRan: { ar: 'شُغّل الكمبيوتر على الخادم القديم أثناء النقل.', en: 'The computer was started on the old server during the move.' },
  cancelled: { ar: 'أُلغي النقل.', en: 'The move was cancelled.' },
  leaving: { ar: 'حساب صاحبه يُحذف الآن، والكمبيوتر معه.', en: 'Its account is being deleted, and the computer with it.' },
  batchStopped: { ar: 'لم يبدأ، لأن النقل الذي قبله لم ينجح.', en: 'Not started, because the move before it failed.' },
  noMove: { ar: 'لا يوجد نقل بهذا المعرّف.', en: 'There is no such move.' },
  tooLate: { ar: 'فات وقت الإلغاء.', en: 'It is too late to cancel.' },
  noCopy: { ar: 'لم تعد النسخة القديمة موجودة.', en: 'The old copy is gone.' },
  newDown: { ar: 'الخادم الجديد لا يستجيب، فلا يمكن إيقاف الكمبيوتر عليه. إن كان الخادم قد انتهى فأعد المحاولة مع تأكيد ذلك.', en: 'The new server doesn’t answer, so the computer there can’t be stopped. If that server is gone, try again and say so.' },
  failed: { ar: 'لم ينجح النقل.', en: 'The move didn’t work.' },
  readOnly: { ar: 'دورك للعرض فقط.', en: 'Your role is view only.' },
  confirmMismatch: { ar: 'ما كتبته لا يطابق المطلوب.', en: 'What you typed doesn’t match.' },
};
/** in Arabic by its code, with the server's own English detail left out; an unknown one as it came */
export const moveErrorText = (code: string | undefined, message: string, lang: Lang): string => (lang === 'en' ? message || (code && MOVE_ERRORS[code]?.en) || '' : (code && Object.hasOwn(MOVE_ERRORS, code) ? MOVE_ERRORS[code]!.ar : message));

export const isLive = (m: Pick<MoveLine, 'step'>): boolean => !['done', 'failed', 'cancelled', 'undone'].includes(m.step);
/** the minutes its person was without the computer; null: never closed */
export const minutesAway = (m: Pick<MoveLine, 'closedAt' | 'backAt'>, now: number): number | null => (m.closedAt ? Math.max(1, Math.round(((m.backAt ?? now) - m.closedAt) / 60_000)) : null);
/** the agents' programs are made for one processor: said before a move between two kinds */
export const otherProcessor = (hosts: MoveHost[], from: string, to: string): boolean => {
  const a = hosts.find((h) => h.name === from)?.arch, b = hosts.find((h) => h.name === to)?.arch;
  return !!a && !!b && a !== b;
};
