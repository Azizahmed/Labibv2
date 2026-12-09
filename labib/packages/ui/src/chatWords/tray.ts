/**
 * The menu bar / tray menu's words (apps/desktop/src/main/electron/tray.ts), for main's process (no `t()` there), in
 * the window's language (`windowLanguage`): English as the menu always said it, Arabic in an Arabic window. The menu
 * is drawn again when the window's language changes (`onWindowLanguage`). Names (an agent's, the app's, an address)
 * stay whole and in their own order inside an Arabic line.
 */
import { windowLanguage, type WindowLanguage } from './core';

/** first strong isolate … pop: a Latin name kept in its own order inside an Arabic line */
const iso = (s: string) => `⁨${s}⁩`;

export type LidState = 'on' | 'off' | 'setup' | 'paused-battery' | 'paused-heat' | 'error';

export interface TrayWords {
  tooltip: string;
  /** the status line's title: "Labib: Idle", "Labib: 2 bots working" */
  status: (app: string, working: number) => string;
  lid: (state: LidState) => string;
  updateRequired: string;
  /** a bot's step waits for an app's window to be in front */
  waitingFor: (app: string | undefined) => string;
  talkTo: string;
  onCall: string;
  endCall: (name: string | undefined) => string;
  moreBots: string;
  pauseComputerUse: string;
  background: string;
  /** "Keep Mac Awake"; `machine` is protocol `machineName` */
  keepAwake: (machine: string) => string;
  open: (app: string) => string;
  quickSettings: string;
  settings: string;
  about: (app: string) => string;
  support: string;
  email: (address: string) => string;
  whatsNew: string;
  restartToUpdate: (version: string | undefined) => string;
  quit: (app: string) => string;
}

const EN: TrayWords = {
  tooltip: 'Labib',
  status: (app, n) => `${app}: ${n ? `${n} bot${n === 1 ? '' : 's'} working` : 'Idle'}`,
  lid: (s) => ({
    on: 'Lid closed: stays awake',
    off: 'Lid closed: sleeps',
    setup: 'Lid closed: set up in Settings',
    'paused-battery': 'Lid closed: paused, battery low',
    'paused-heat': 'Lid closed: paused, Mac is hot',
    error: 'Lid closed: needs attention',
  })[s],
  updateRequired: 'Update required to keep working',
  waitingFor: (app) => `A bot needs ${app ?? 'its window'} in front: waiting for you to pause`,
  talkTo: 'Talk to:',
  onCall: 'On a Call:',
  endCall: (name) => `End Call${name ? ` with ${name}` : ''}`,
  moreBots: 'More Bots',
  pauseComputerUse: 'Pause Computer Use',
  background: 'Work in the Background',
  keepAwake: (machine) => `Keep ${machine} Awake`,
  open: (app) => `Open ${app}`,
  quickSettings: 'Quick Settings',
  settings: 'Settings…',
  about: (app) => `About ${app}`,
  support: 'Feedback & Support',
  email: (address) => `Email ${address}`,
  whatsNew: "What's New",
  restartToUpdate: (v) => `Restart to Update to ${v ?? 'the New Version'}`,
  quit: (app) => `Quit ${app}`,
};

/** "وكيل واحد يعمل", "وكيلان يعملان", "3 وكلاء يعملون", "11 وكيلًا يعملون" */
function agentsWorking(n: number): string {
  if (n === 1) return 'وكيل واحد يعمل';
  if (n === 2) return 'وكيلان يعملان';
  if (n % 100 >= 3 && n % 100 <= 10) return `${n} وكلاء يعملون`;
  return `${n} وكيلًا يعملون`;
}

const AR: TrayWords = {
  tooltip: 'لبيب',
  status: (app, n) => `${iso(app)}: ${n ? agentsWorking(n) : 'لا عمل الآن'}`,
  lid: (s) => ({
    on: 'الغطاء مغلق: يبقى مستيقظًا',
    off: 'الغطاء مغلق: ينام',
    setup: 'الغطاء مغلق: اضبطه في الإعدادات',
    'paused-battery': 'الغطاء مغلق: متوقف، البطارية منخفضة',
    'paused-heat': 'الغطاء مغلق: متوقف، الجهاز ساخن',
    error: 'الغطاء مغلق: يحتاج إلى انتباهك',
  })[s],
  updateRequired: 'يلزم التحديث لمواصلة العمل',
  waitingFor: (app) => `يحتاج وكيل إلى ${app ? iso(app) : 'نافذته'} في المقدمة: بانتظار أن توقفه مؤقتًا`,
  talkTo: 'تحدّث إلى:',
  onCall: 'في مكالمة:',
  endCall: (name) => (name ? `أنهِ المكالمة مع ${iso(name)}` : 'أنهِ المكالمة'),
  moreBots: 'وكلاء آخرون',
  pauseComputerUse: 'أوقف استخدام الكمبيوتر مؤقتًا',
  background: 'اعمل في الخلفية',
  keepAwake: (machine) => (machine === 'Mac' ? `أبقِ ${iso('Mac')} مستيقظًا` : 'أبقِ الكمبيوتر مستيقظًا'),
  open: () => 'افتح لبيب',
  quickSettings: 'إعدادات سريعة',
  settings: 'الإعدادات…',
  about: () => 'حول لبيب',
  support: 'الملاحظات والدعم',
  email: (address) => `راسل ${iso(address)}`,
  whatsNew: 'ما الجديد',
  restartToUpdate: (v) => (v ? `أعد التشغيل للتحديث إلى ${iso(v)}` : 'أعد التشغيل للتحديث إلى الإصدار الجديد'),
  quit: () => 'أغلق لبيب',
};

/** The tray menu's words in `lang` (the window's language unless given). */
export function trayWords(lang: WindowLanguage = windowLanguage()): TrayWords {
  return lang === 'ar' ? AR : EN;
}
