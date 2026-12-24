/**
 * Signing in on the website: an email, then the code sent to it. No password, and no separate sign-up: a new address gets
 * an account by the same step. The words match the backend's own sign-in page (labib/server/src/http/pages.ts).
 */
import { apiFetch, ApiClientError } from './api';
import type { Lang } from './strings';

/** what a refusal means for the person: `recent`, the code asked for moments ago still works */
export type SignInSaid = 'email' | 'recent' | 'rate' | 'closed' | 'send' | 'offline' | 'digits' | 'code' | 'expired' | 'stopped' | 'undeliverable' | 'failed';

/** `{support}` in a line is the address to write to */
export const SIGN_IN_WORDS = {
  ar: {
    title: 'سجّل دخولك إلى لبيب', lead: 'اكتب بريدك ونرسل إليه رمز الدخول. لا تحتاج إلى كلمة مرور.', firstTime: 'جديد على لبيب؟ ننشئ حسابك عند أول دخول.',
    email: 'البريد الإلكتروني', send: 'أرسل لي رمز الدخول', sending: 'نرسل الرمز…', slow: 'يأخذ الإرسال وقتا أطول من المعتاد. أبق الصفحة مفتوحة.',
    codeTitle: 'اكتب الرمز', codeSent: 'أرسلناه إلى {email}، ويعمل لمدة 10 دقائق.', code: 'الرمز من 6 أرقام', go: 'ادخل', checking: 'نتحقق من الرمز…',
    noCode: 'إن لم يصلك فابحث في البريد غير المرغوب، وتأكد أن العنوان صحيح. وإذا تكرر ذلك فراسلنا: {support}',
    again: 'أرسل رمزا جديدا', resent: 'أرسلنا رمزا جديدا. استخدم الأخير فقط.', change: 'استخدم بريدا آخر',
    stoppedTitle: 'هذا الحساب موقوف',
    in: (what: string, s: number) => (s > 90 ? `${what} بعد ${Math.ceil(s / 60)} د` : `${what} بعد ${s} ث`),
    said: {
      email: 'هذا البريد غير مكتمل. مثال: name@example.com',
      recent: 'إذا طلبت رمزا قبل لحظات فهو ما زال يعمل. اكتبه هنا.',
      rate: 'محاولات كثيرة. انتظر قليلا ثم جرّب.',
      closed: 'التسجيل الجديد مغلق الآن. إذا كان لك حساب، ادخل بالبريد المسجّل فيه.',
      send: 'لم نستطع إرسال الرمز. جرّب بعد نصف دقيقة. إذا تكرر فراسلنا: {support}',
      offline: 'لا يوجد اتصال. تأكد من الإنترنت ثم جرّب.',
      digits: 'اكتب الأرقام الستة كلها.',
      code: 'الرمز غير صحيح. راجع الأرقام، أو اطلب رمزا جديدا.',
      expired: 'انتهى وقت هذا الرمز. اطلب رمزا جديدا.',
      stopped: 'راسلنا من بريد الحساب ونراجعه معك: {support}',
      undeliverable: 'لا تصل رسائلنا إلى هذا البريد. تأكد من صحته، أو راسلنا: {support}',
      failed: 'لم ينجح ذلك. جرّب مرة أخرى. إذا تكرر فراسلنا: {support}',
    } satisfies Record<SignInSaid, string>,
  },
  en: {
    title: 'Sign in to Labib', lead: 'Type your email and we’ll send you a code. You don’t need a password.', firstTime: 'New here? We create your account the first time you sign in.',
    email: 'Email', send: 'Email me a code', sending: 'Sending the code…', slow: 'This is taking longer than usual. Keep this page open.',
    codeTitle: 'Enter the code', codeSent: 'We sent it to {email}. It works for 10 minutes.', code: 'The 6-digit code', go: 'Sign in', checking: 'Checking the code…',
    noCode: 'If it hasn’t arrived, look in your spam folder and check that the address is right. If it still doesn’t come, write to us: {support}',
    again: 'Send a new code', resent: 'We sent a new code. Use only the latest one.', change: 'Use another email',
    stoppedTitle: 'This account is suspended',
    in: (what: string, s: number) => (s > 90 ? `${what} in ${Math.ceil(s / 60)} min` : `${what} in ${s} s`),
    said: {
      email: 'That email looks incomplete. Example: name@example.com',
      recent: 'If you asked for a code a moment ago, it still works. Type it here.',
      rate: 'Too many tries. Wait a little, then try again.',
      closed: 'New accounts are closed for now. If you have one already, use the email on it.',
      send: 'We couldn’t send the code. Try again in half a minute. If it keeps happening, write to us: {support}',
      offline: 'There’s no connection. Check your internet, then try again.',
      digits: 'Type all six digits.',
      code: 'That code isn’t right. Check the numbers, or ask for a new one.',
      expired: 'That code has expired. Ask for a new one.',
      stopped: 'Write to us from the account’s email and we’ll look at it with you: {support}',
      undeliverable: 'Our email can’t be delivered to this address. Check that it’s right, or write to us: {support}',
      failed: 'That didn’t work. Try again. If it keeps happening, write to us: {support}',
    } satisfies Record<SignInSaid, string>,
  },
} satisfies Record<Lang, unknown>;

/** the code as typed or pasted: Arabic and Persian digits too, spaces and dashes dropped */
export const codeDigits = (raw: string): string => raw
  .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
  .replace(/\D/g, '').slice(0, 6);

/** the server's refusal, as something to say; `wait`: seconds before the same thing is worth trying again */
function refused(e: unknown): { said: SignInSaid; wait?: number } {
  if (!(e instanceof ApiClientError)) return { said: 'offline' };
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
