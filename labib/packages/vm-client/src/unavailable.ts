/**
 * Why the computer cannot be used here, in words for the person (docs/PLAN.md, phases 7 and 8). `labib-vmd` says a kind
 * (`status.unavailable`, an error's `data.kind`); the app shows the text in the person's language, by key
 * (`computer.unavailable.<kind>`) when its own string table has it, else from here. English and Arabic only, as the app.
 *
 * `cloudInstead` is the app's cue to offer the cloud computer: nothing the person can do on this computer makes the
 * local one run (Windows Home has no Hyper-V; a Mac too old; a kind of computer with no hypervisor of ours).
 */
import type { UnavailableKind } from './types';

export interface UnavailableText {
  /** the string-table key the app translates: `computer.unavailable.<kind>` */
  key: string;
  en: string;
  ar: string;
  /** offer "use the cloud computer instead" */
  cloudInstead: boolean;
}

export const KEY_PREFIX = 'computer.unavailable.';

type Entry = Omit<UnavailableText, 'key'>;

/** The kinds `labib-vmd` reports (Rust: `Unavailable::kind`) and the ones the client itself raises. */
export const UNAVAILABLE_TEXTS: Record<UnavailableKind | 'not_set_up' | 'setting_up' | 'turned_off' | 'missing_binary' | 'not_available', Entry> = {
  no_kvm: {
    en: "This computer cannot run Labib's local computer: virtualization is turned off in its firmware (BIOS or UEFI), or it is not supported.",
    ar: 'لا يستطيع هذا الجهاز تشغيل كمبيوتر لبيب المحلي: خاصية المحاكاة الافتراضية (Virtualization) مطفأة في إعدادات الجهاز (BIOS أو UEFI) أو غير مدعومة.',
    cloudInstead: false,
  },
  kvm_denied: {
    en: "Labib may not use virtualization on this computer. Add your account to the 'kvm' group, then sign in again.",
    ar: "لا يملك لبيب إذن استخدام المحاكاة الافتراضية على هذا الجهاز. أضف حسابك إلى مجموعة 'kvm' ثم سجّل الدخول من جديد.",
    cloudInstead: false,
  },
  missing_tool: {
    en: "A file that Labib's local computer needs is missing from this copy of Labib. Install Labib again.",
    ar: 'ينقص هذه النسخة من لبيب ملف يحتاجه الكمبيوتر المحلي. ثبّت لبيب من جديد.',
    cloudInstead: false,
  },
  not_this_platform: {
    en: "Labib's local computer does not run on this kind of computer. Use the cloud computer instead.",
    ar: 'لا يعمل الكمبيوتر المحلي من لبيب على هذا النوع من الأجهزة. استخدم الكمبيوتر السحابي بدلًا منه.',
    cloudInstead: true,
  },
  macos_too_old: {
    en: "Labib's local computer needs macOS 13 (Ventura) or newer. Update macOS, or use the cloud computer instead.",
    ar: 'يحتاج الكمبيوتر المحلي من لبيب إلى macOS 13 (Ventura) أو أحدث. حدّث نظام ماك، أو استخدم الكمبيوتر السحابي بدلًا منه.',
    cloudInstead: true,
  },
  virtualization_unsupported: {
    en: 'This Mac cannot run virtual machines. Use the cloud computer instead.',
    ar: 'لا يستطيع هذا الماك تشغيل الأجهزة الافتراضية. استخدم الكمبيوتر السحابي بدلًا منه.',
    cloudInstead: true,
  },
  not_entitled: {
    en: 'This copy of Labib is not signed to run virtual machines. Install Labib again from the official site.',
    ar: 'هذه النسخة من لبيب غير موقّعة لتشغيل الأجهزة الافتراضية. ثبّت لبيب من جديد من الموقع الرسمي.',
    cloudInstead: false,
  },
  windows_home: {
    en: "This edition of Windows (Home) has no Hyper-V, so Labib's local computer cannot run here. Use the cloud computer instead.",
    ar: 'إصدار ويندوز هذا (Home) لا يتضمن Hyper-V، فلا يعمل الكمبيوتر المحلي من لبيب هنا. استخدم الكمبيوتر السحابي بدلًا منه.',
    cloudInstead: true,
  },
  hyperv_off: {
    en: "Hyper-V is turned off. Turn it on in Windows Features, restart the computer, and make sure virtualization is on in the firmware.",
    ar: 'خاصية Hyper-V مطفأة. فعّلها من «ميزات ويندوز» ثم أعد تشغيل الجهاز، وتأكد أن المحاكاة الافتراضية مفعّلة في إعدادات الجهاز (BIOS).',
    cloudInstead: false,
  },
  hyperv_denied: {
    en: "Labib may not manage virtual machines on this computer. Add your Windows account to the 'Hyper-V Administrators' group, then sign out and in again.",
    ar: "لا يملك لبيب إذن إدارة الأجهزة الافتراضية على هذا الجهاز. أضف حسابك في ويندوز إلى مجموعة «Hyper-V Administrators» ثم اخرج من حسابك وادخل من جديد.",
    cloudInstead: false,
  },
  not_set_up: {
    en: "Labib's computer is not set up yet. Set it up in Settings > Computer.",
    ar: 'لم يُجهَّز كمبيوتر لبيب بعد. جهّزه من الإعدادات > الكمبيوتر.',
    cloudInstead: false,
  },
  setting_up: {
    en: "Labib's computer is being set up. Wait until it finishes.",
    ar: 'يجري تجهيز كمبيوتر لبيب. انتظر حتى ينتهي.',
    cloudInstead: false,
  },
  turned_off: {
    en: "Labib's computer is turned off in Settings.",
    ar: 'كمبيوتر لبيب مطفأ في الإعدادات.',
    cloudInstead: false,
  },
  missing_binary: {
    en: "The program that runs Labib's computer is not with this copy of Labib. Install Labib again.",
    ar: 'البرنامج الذي يشغّل كمبيوتر لبيب غير موجود في هذه النسخة من لبيب. ثبّت لبيب من جديد.',
    cloudInstead: false,
  },
  not_available: {
    en: "Labib's local computer is not available on this computer.",
    ar: 'الكمبيوتر المحلي من لبيب غير متاح على هذا الجهاز.',
    cloudInstead: false,
  },
};

/** The text for a kind; an unknown kind (a newer labib-vmd) reads as the general one, never as nothing. */
export function describeUnavailable(kind: string | undefined): UnavailableText {
  const known = kind !== undefined && Object.prototype.hasOwnProperty.call(UNAVAILABLE_TEXTS, kind);
  const k = known ? (kind as keyof typeof UNAVAILABLE_TEXTS) : 'not_available';
  return { key: KEY_PREFIX + k, ...UNAVAILABLE_TEXTS[k] };
}

/** The sentence in a language (`ar` or `en`; anything else is English). */
export function unavailableText(kind: string | undefined, lang: string = 'en'): string {
  const t = describeUnavailable(kind);
  return lang.toLowerCase().startsWith('ar') ? t.ar : t.en;
}
