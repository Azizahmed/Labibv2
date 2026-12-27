/**
 * Signing in on the website: an email, then the code sent to it. No password, and no separate sign-up: a new address gets
 * an account by the same step. The words match the backend's own sign-in page (labib/server/src/http/pages.ts).
 */
import { apiFetch, ApiClientError } from './api';
import type { Lang } from './strings';

/** what a refusal means for the person: `recent`, the code asked for moments ago still works */
export type SignInSaid = 'email' | 'recent' | 'rate' | 'closed' | 'send' | 'offline' | 'unreachable' | 'digits' | 'code' | 'expired' | 'stopped' | 'undeliverable' | 'failed';

/** `{support}` in a line is the address to write to */
export const SIGN_IN_WORDS = {
  ar: {
    title: 'تسجيل الدخول', lead: 'يصلك رمز الدخول على بريدك، ولا تحتاج إلى كلمة مرور.', firstTime: 'يُنشأ الحساب عند أول تسجيل دخول.',
    email: 'البريد الإلكتروني', send: 'إرسال الرمز', sending: 'يجري إرسال الرمز…', slow: 'يستغرق الإرسال وقتا أطول من المعتاد. لا تغلق الصفحة.',
    codeTitle: 'رمز الدخول', codeSent: 'أُرسل الرمز إلى {email}، وصلاحيته 10 دقائق.', code: 'رمز من 6 أرقام', go: 'دخول', checking: 'يجري التحقق من الرمز…',
    noCode: 'إذا لم يصل الرمز، فابحث في البريد غير المرغوب وتأكد من صحة العنوان. وإذا تكرر ذلك فراسل الدعم: {support}',
    again: 'إرسال رمز جديد', resent: 'أُرسل رمز جديد. استخدم آخر رمز فقط.', change: 'استخدام بريد آخر',
    stoppedTitle: 'هذا الحساب موقوف',
    in: (what: string, s: number) => (s > 90 ? `${what} بعد ${Math.ceil(s / 60)} د` : `${what} بعد ${s} ث`),
    said: {
      email: 'هذا البريد غير مكتمل. مثال: name@example.com',
      recent: 'الرمز الذي طلبته قبل قليل ما زال صالحا. اكتبه هنا.',
      rate: 'محاولات كثيرة. انتظر قليلا ثم أعد المحاولة.',
      closed: 'إنشاء الحسابات متوقف الآن. إذا كان لديك حساب، فادخل بالبريد المسجّل فيه.',
      send: 'تعذّر إرسال الرمز. أعد المحاولة بعد نصف دقيقة. وإذا تكرر ذلك فراسل الدعم: {support}',
      offline: 'لا يوجد اتصال. تحقق من الإنترنت ثم أعد المحاولة.',
      unreachable: 'تعذّر الاتصال بخادم لبيب. أعد المحاولة بعد قليل. وإذا تكرر ذلك فراسل الدعم: {support}',
      digits: 'اكتب الأرقام الستة كاملة.',
      code: 'الرمز غير صحيح. تحقق من الأرقام، أو اطلب رمزا جديدا.',
      expired: 'انتهت صلاحية الرمز. اطلب رمزا جديدا.',
      stopped: 'راسل الدعم من البريد المسجّل في الحساب: {support}',
      undeliverable: 'تعذّر إيصال الرسائل إلى هذا البريد. تأكد من صحته، أو راسل الدعم: {support}',
      failed: 'تعذّر تسجيل الدخول. أعد المحاولة. وإذا تكرر ذلك فراسل الدعم: {support}',
    } satisfies Record<SignInSaid, string>,
  },
  en: {
    title: 'Sign in', lead: 'We’ll email you a sign-in code. You don’t need a password.', firstTime: 'Your account is created the first time you sign in.',
    email: 'Email', send: 'Send code', sending: 'Sending the code…', slow: 'This is taking longer than usual. Keep this page open.',
    codeTitle: 'Sign-in code', codeSent: 'The code was sent to {email}. It works for 10 minutes.', code: 'The 6-digit code', go: 'Sign in', checking: 'Checking the code…',
    noCode: 'If the code hasn’t arrived, look in your spam folder and check the address. If it still doesn’t come, write to support: {support}',
    again: 'Send a new code', resent: 'A new code was sent. Use only the latest one.', change: 'Use another email',
    stoppedTitle: 'This account is suspended',
    in: (what: string, s: number) => (s > 90 ? `${what} in ${Math.ceil(s / 60)} min` : `${what} in ${s} s`),
    said: {
      email: 'That email looks incomplete. Example: name@example.com',
      recent: 'If you asked for a code a moment ago, it still works. Type it here.',
      rate: 'Too many tries. Wait a little, then try again.',
      closed: 'New accounts are closed for now. If you have one already, use the email on it.',
      send: 'Couldn’t send the code. Try again in half a minute. If it keeps happening, write to support: {support}',
      offline: 'There’s no connection. Check your internet, then try again.',
      unreachable: 'Couldn’t reach Labib’s server. Try again in a little while. If it keeps happening, write to support: {support}',
      digits: 'Type all six digits.',
      code: 'That code isn’t right. Check the numbers, or ask for a new one.',
      expired: 'That code has expired. Ask for a new one.',
      stopped: 'Write to support from the account’s email: {support}',
      undeliverable: 'Our email can’t be delivered to this address. Check that it’s right, or write to us: {support}',
      failed: 'Couldn’t sign you in. Try again. If it keeps happening, write to support: {support}',
    } satisfies Record<SignInSaid, string>,
  },
} satisfies Record<Lang, unknown>;

/** the code as typed or pasted: Arabic and Persian digits too, spaces and dashes dropped */
export const codeDigits = (raw: string): string => raw
  .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
  .replace(/\D/g, '').slice(0, 6);

/** the server's refusal, as something to say; `wait`: seconds before the same thing is worth trying again */
function refused(e: unknown): { said: SignInSaid; wait?: number } {
  if (!(e instanceof ApiClientError)) return { said: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'unreachable' };
  if (e.reason === 'code' || e.reason === 'expired' || e.reason === 'undeliverable') return { said: e.reason };
  if (e.status === 429) return { said: 'rate', wait: e.retryAfter ?? 30 };
  if (e.code === 'signups_closed') return { said: 'closed' };
  if (e.code === 'suspended') return { said: 'stopped' };
  // the address's own limit counts a code that didn't go out, for half a minute
  if (e.code === 'provider_error') return { said: 'send', wait: 30 };
  return { said: 'failed' };
}

/** a code to this address, its email in the page's language (`locale`). Never says whether it has an account */
export async function askSignInCode(email: string, locale: Lang): Promise<{ sent: true } | { sent: false; said: SignInSaid; wait?: number }> {
  try {
    await apiFetch('/v1/auth/otp/request', { body: { identifier: email, locale } });
    return { sent: true };
  } catch (e) {
    const r = refused(e);
    if (r.said === 'rate' && r.wait! <= 30) return { sent: false, said: 'recent', wait: r.wait! };
    return { sent: false, ...(e instanceof ApiClientError && e.code === 'invalid_request' && r.said === 'failed' ? { said: 'email' as const } : r) };
  }
}

/** the code for a session on this browser */
export async function signInWithCode(email: string, code: string): Promise<{ token: string } | { token: null; said: SignInSaid }> {
  try {
    const r = await apiFetch<{ token: string }>('/v1/auth/otp/verify', { body: { identifier: email, code, device: { name: 'Labib Web Portal', platform: 'web' } } });
    return { token: r.token };
  } catch (e) { return { token: null, said: refused(e).said }; }
}
