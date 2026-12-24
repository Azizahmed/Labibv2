import type { CloudAccount, CloudAccountStatus } from '@appubot/protocol';
import { SITE_ROOT, markSvg } from '@labib/brand';

/**
 * The few pages a browser sees: sign-in and sign-up (Google, or an email and a password; the one-time code where it is served), the account page the billing portal link
 * opens, where checkout returns to, and the invite link. Arabic first when the browser asks for it, English otherwise
 * (docs/PLAN.md: two languages). Small on purpose: no framework, no external script or font, every value escaped.
 */
export type Lang = 'ar' | 'en';

export const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function pickLang(acceptLanguage: string | null | undefined, q?: string | null): Lang {
  if (q === 'ar' || q === 'en') return q;
  return /^\s*ar/i.test(acceptLanguage ?? '') ? 'ar' : 'en';
}

const T = {
  title: { ar: 'لبيب', en: 'Labib' },
  webMissing: { ar: 'نسخة الويب من لبيب غير متاحة على هذا الخادم. لبيب يعمل على جهازك.', en: 'Labib’s web version isn’t available on this server. Labib works on your computer.' },
  webDownload: { ar: 'حمّل لبيب', en: 'Download Labib' },
  signInTitle: { ar: 'تسجيل الدخول إلى لبيب', en: 'Sign in to Labib' },
  idLabel: { ar: 'البريد الإلكتروني أو رقم الجوال', en: 'Email or mobile number' },
  idHint: { ar: 'للدخول بالجوال يلزم أن يكون رقمك مسجلا في حسابك. في أول مرة استخدم بريدك.', en: 'To sign in by mobile your number must already be on your account. The first time, use your email.' },
  sendCode: { ar: 'أرسل الرمز', en: 'Send code' },
  codeLabel: { ar: 'رمز التحقق (6 أرقام)', en: 'Verification code (6 digits)' },
  verify: { ar: 'دخول', en: 'Sign in' },
  sent: { ar: 'أرسلنا الرمز إلى', en: 'We sent a code to' },
  valid: { ar: 'صلاحيته 10 دقائق.', en: 'It is good for 10 minutes.' },
  resend: { ar: 'أرسل رمزا جديدا', en: 'Send a new code' },
  resent: { ar: 'أرسلنا رمزا جديدا.', en: 'We sent a new code.' },
  changeId: { ar: 'استخدم عنوانا آخر', en: 'Use another address' },
  back: { ar: 'العودة إلى التطبيق', en: 'Back to the app' },
  openApp: { ar: 'افتح لبيب', en: 'Open Labib' },
  done: { ar: 'تم تسجيل الدخول. يمكنك إغلاق هذه الصفحة.', en: 'You are signed in. You can close this page.' },
  signedIn: { ar: 'تم تسجيل الدخول.', en: 'You are signed in.' },
  goOn: { ar: 'متابعة', en: 'Continue' },
  badLink: { ar: 'هذا الرابط غير صالح. ابدأ تسجيل الدخول من التطبيق.', en: 'This link isn’t valid. Start signing in from the app.' },
  account: { ar: 'حسابك', en: 'Your account' },
  plan: { ar: 'الباقة', en: 'Plan' },
  status: { ar: 'الحالة', en: 'Status' },
  price: { ar: 'السعر', en: 'Price' },
  priceFree: { ar: 'مجانا', en: 'Free' },
  priceMonth: { ar: '{amount} ر.س شهريا', en: 'SAR {amount} a month' },
  priceYear: { ar: '{amount} ر.س سنويا', en: 'SAR {amount} a year' },
  offer: { ar: 'عرض ما قبل الإطلاق', en: 'Pre-launch offer' },
  offerLeft: { ar: 'يبقى هذا السعر {months}، ثم {regular}.', en: 'This price holds for {months}, then {regular}.' },
  offerKept: { ar: 'يبقى هذا السعر ما دمت على هذه الباقة.', en: 'This price holds for as long as you stay on this plan.' },
  renews: { ar: 'تجدد في', en: 'Renews on' },
  ends: { ar: 'تنتهي في', en: 'Ends on' },
  none: { ar: 'لا توجد باقة بعد. اشترك من التطبيق.', en: 'No plan yet. Subscribe from the app.' },
  cancel: { ar: 'إلغاء التجديد', en: 'Cancel renewal' },
  keep: { ar: 'إبقاء الباقة', en: 'Keep my plan' },
  cancelNote: { ar: 'تبقى الباقة والجهاز حتى نهاية الفترة المدفوعة.', en: 'Your plan and computer stay until the end of the period you paid for.' },
  paymentOk: { ar: 'تم الدفع. نجهّز جهازك السحابي الآن.', en: 'Payment received. We are setting up your cloud computer.' },
  paymentFail: { ar: 'لم تكتمل عملية الدفع. لم يُخصم شيء.', en: 'The payment didn’t go through. Nothing was charged.' },
  inviteTitle: { ar: 'دعوة للانضمام إلى فريق', en: 'You are invited to a team' },
  inviteHelp: { ar: 'افتح لبيب لقبول الدعوة. سجّل الدخول بالبريد الذي وصلته عليه.', en: 'Open Labib to accept. Sign in with the email this was sent to.' },
  signOut: { ar: 'خروج', en: 'Sign out' },
  joinTitle: { ar: 'انضم إلى مساحة عمل', en: 'Join a workspace' },
  joinOpen: { ar: 'افتح لبيب على كمبيوترك من هذا الزر، وسيُكتب الرمز لك.', en: 'Open Labib on your computer with this button, and the code is filled in for you.' },
  joinType: { ar: 'أو اختر «انضم إلى مساحة عمل» في لبيب واكتب هذا الرمز:', en: 'Or choose Join a workspace in Labib and type this code:' },
  testPayTitle: { ar: 'دفع تجريبي', en: 'Test payment' },
  testPayNote: { ar: 'صفحة للتجربة فقط: لا يُخصم أي مبلغ ولا توجد بطاقة. تعمل خارج الإنتاج ولحسابات محددة فقط.', en: 'For testing only: nothing is charged and there is no card. It works outside production, for listed accounts only.' },
  testPayAmount: { ar: 'المبلغ', en: 'Amount' },
  testPayAccount: { ar: 'الحساب', en: 'Account' },
  testPayApprove: { ar: 'ادفع (تجربة)', en: 'Pay (test)' },
  testPayDecline: { ar: 'ارفض الدفع (تجربة)', en: 'Decline (test)' },
  testPayNotAllowed: { ar: 'هذا الطلب غير متاح للدفع التجريبي.', en: 'This order can’t be paid on the test page.' },
  testPayDone: { ar: 'هذا الطلب لم يعد بانتظار الدفع.', en: 'This order is no longer waiting for payment.' },
  // email and password, Google (#31)
  emailLabel: { ar: 'البريد الإلكتروني', en: 'Email' },
  passwordLabel: { ar: 'كلمة المرور', en: 'Password' },
  nameLabel: { ar: 'اسمك (اختياري)', en: 'Your name (optional)' },
  passwordHint: { ar: 'عشرة أحرف على الأقل. العبارة الطويلة أسهل في التذكّر.', en: 'At least 10 characters. A long phrase is easiest to remember.' },
  google: { ar: 'المتابعة باستخدام Google', en: 'Continue with Google' },
  or: { ar: 'أو', en: 'or' },
  signUpTitle: { ar: 'أنشئ حسابك في لبيب', en: 'Create your Labib account' },
  createAccount: { ar: 'أنشئ الحساب', en: 'Create account' },
  toSignUp: { ar: 'جديد على لبيب؟ أنشئ حسابا', en: 'New to Labib? Create an account' },
  toSignIn: { ar: 'لديك حساب؟ سجّل الدخول', en: 'Already have an account? Sign in' },
  forgot: { ar: 'نسيت كلمة المرور؟', en: 'Forgot your password?' },
  forgotTitle: { ar: 'إعادة تعيين كلمة المرور', en: 'Reset your password' },
  forgotContact: { ar: 'لإعادة تعيين كلمة المرور، راسلنا على {email} من البريد المسجّل في حسابك.', en: 'To reset your password, write to {email} from the email on your account.' },
  forgotSend: { ar: 'أرسل رابط إعادة التعيين', en: 'Send reset link' },
  forgotSent: { ar: 'إن كان لهذا البريد حساب، فرابط إعادة التعيين في طريقه إليه. صلاحيته 30 دقيقة.', en: 'If that email has an account, a reset link is on its way. It is good for 30 minutes.' },
  newPassword: { ar: 'كلمة المرور الجديدة', en: 'New password' },
  savePassword: { ar: 'احفظ كلمة المرور', en: 'Save password' },
  passwordSaved: { ar: 'حُفظت كلمة المرور. سجّل الدخول بها في لبيب.', en: 'Your password is saved. Sign in with it in Labib.' },
  codeSection: { ar: 'الدخول برمز لمرة واحدة (للتطوير فقط)', en: 'Sign in with a one-time code (development only)' },
  codeSectionMail: { ar: 'الدخول برمز يصل إلى بريدك', en: 'Sign in with a code sent to your email' },
  verifyTitle: { ar: 'أكّد بريدك الإلكتروني', en: 'Confirm your email' },
  verifyWhy: { ar: 'سنرسل رمزا إلى {email}. بعد تأكيده تصلك دعوات الفرق ويمكنك الاشتراك.', en: 'We’ll send a code to {email}. Once it is confirmed you get team invites and can subscribe.' },
  verifySent: { ar: 'أرسلنا رمزا إلى {email}. اكتبه هنا. بعد تأكيده تصلك دعوات الفرق ويمكنك الاشتراك.', en: 'We emailed a code to {email}. Type it here. Once it is confirmed you get team invites and can subscribe.' },
  emailRow: { ar: 'البريد الإلكتروني', en: 'Email' },
  emailYes: { ar: 'مؤكَّد', en: 'Verified' },
  emailNo: { ar: 'غير مؤكَّد', en: 'Not verified' },
  verifyPassword: { ar: 'كلمة مرور حسابك', en: 'Your account’s password' },
  verifyGo: { ar: 'أكّد البريد', en: 'Confirm email' },
  googleFailed: { ar: 'لم يكتمل الدخول عبر Google. حاول مرة أخرى.', en: 'Signing in with Google didn’t finish. Try again.' },
  googleUnverified: { ar: 'بريد حسابك في Google غير موثّق، فلا يمكن الدخول به.', en: 'Your Google account’s email isn’t verified, so it can’t sign in.' },
  errCredentials: { ar: 'البريد وكلمة المرور غير متطابقين.', en: 'That email and password don’t match.' },
  errWeak: { ar: 'اختر كلمة مرور من عشرة أحرف على الأقل وغير شائعة.', en: 'Choose a password of at least 10 characters that isn’t a common one.' },
  errEmail: { ar: 'أدخل بريدا إلكترونيا صحيحا.', en: 'Enter a valid email address.' },
  errRate: { ar: 'محاولات كثيرة. انتظر قليلا ثم حاول مرة أخرى.', en: 'Too many tries. Wait a little and try again.' },
  errClosed: { ar: 'التسجيل الجديد مغلق حاليا.', en: 'New sign-ups are closed for now.' },
  errSuspended: { ar: 'هذا الحساب موقوف. تواصل مع الدعم.', en: 'This account is suspended. Contact support.' },
  errCode: { ar: 'الرمز غير صحيح أو انتهت صلاحيته. تأكد منه أو اطلب رمزا جديدا.', en: 'That code isn’t right or has expired. Check it, or ask for a new one.' },
  errExpired: { ar: 'انتهت صلاحية هذا الرمز. اطلب رمزا جديدا.', en: 'That code has expired. Ask for a new one.' },
  errUndeliverable: { ar: 'لا يمكن إيصال رسائلنا إلى هذا البريد. تأكد من صحته، أو راسل الدعم: {email}', en: 'Our email can’t be delivered to this address. Check that it’s right, or write to support: {email}' },
  errPassword: { ar: 'كلمة المرور غير صحيحة.', en: 'That password isn’t right.' },
  errResetLink: { ar: 'انتهت صلاحية رابط إعادة التعيين أو استُخدم. اطلب رابطا جديدا.', en: 'This reset link has expired or was used. Ask for a new one.' },
  errGeneric: { ar: 'حدث خطأ. حاول مرة أخرى.', en: 'Something went wrong. Try again.' },
} as const;
export const tr = (k: keyof typeof T, lang: Lang, v: Record<string, string> = {}): string => T[k][lang].replace(/\{(\w+)\}/g, (m, n: string) => v[n] ?? m);

/** what the sign-in pages' script says for a refusal, in the page's language (the server's `reason`, else the status) */
const errorTexts = (lang: Lang): string => JSON.stringify({
  credentials: tr('errCredentials', lang), weak: tr('errWeak', lang), email: tr('errEmail', lang), rate: tr('errRate', lang), closed: tr('errClosed', lang),
  suspended: tr('errSuspended', lang), code: tr('errCode', lang), expired: tr('errExpired', lang), password: tr('errPassword', lang), undeliverable: tr('errUndeliverable', lang, { email: `support@${SITE_ROOT}` }), reset: tr('errResetLink', lang), generic: tr('errGeneric', lang),
}).replace(/</g, '\\u003c');
const POST_JS = `async function post(u,b){const r=await fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});const j=await r.json().catch(()=>({}));if(!r.ok){const e=j.error||{};const k=e.reason||(r.status===429?'rate':e.code==='signups_closed'?'closed':e.code==='suspended'?'suspended':r.status===401?'credentials':'generic');throw new Error(ERR[k]||ERR.generic)}return j}`;

const STATUS_TEXT: Record<CloudAccountStatus | 'none', { ar: string; en: string }> = {
  active: { ar: 'فعّالة', en: 'Active' }, past_due: { ar: 'متأخرة الدفع', en: 'Payment overdue' }, on_hold: { ar: 'معلّقة', en: 'On hold' },
  cancelling: { ar: 'ستنتهي في نهاية الفترة', en: 'Ends at the period’s end' }, ended: { ar: 'منتهية', en: 'Ended' }, suspended: { ar: 'موقوفة', en: 'Suspended' },
  deleted: { ar: 'محذوفة', en: 'Deleted' }, none: { ar: 'بلا باقة', en: 'No plan' },
};
export const statusText = (s: CloudAccountStatus | undefined, lang: Lang): string => STATUS_TEXT[s ?? 'none'][lang];

const CSS = `
:root{--navy:#192732;--fg:#D9DCD9;--amber:#C88840;--gold:#E8B868;--rust:#B06030}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--navy);color:var(--fg);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif}
main{width:min(92vw,26rem);padding:2rem;border-radius:1rem;background:#22333f;box-shadow:0 8px 30px #0006}
h1{margin:0 0 1rem;font-size:1.35rem;color:var(--gold)}label{display:block;margin:1rem 0 .3rem}
input{width:100%;padding:.7rem .8rem;border-radius:.5rem;border:1px solid #4a5b66;background:#16212a;color:var(--fg);font-size:1rem}
button,a.btn{display:inline-block;margin-top:1rem;padding:.7rem 1.2rem;border:0;border-radius:.5rem;background:var(--amber);color:#1a1209;font-size:1rem;font-weight:600;text-decoration:none;cursor:pointer}
.after{margin-top:1.5rem}.code{margin:.4rem 0 0;font:600 1.5rem/1.3 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.08em;color:var(--gold)}
button.secondary{background:transparent;color:var(--fg);border:1px solid #4a5b66}a{color:var(--gold)}a.btn.google{display:block;text-align:center;background:#fff;color:#1f1f1f}.or{text-align:center;margin:.6rem 0 0}summary{cursor:pointer}.hint{font-size:.85rem;opacity:.75}.err{color:#ff9d8a;min-height:1.4em}
dl{display:grid;grid-template-columns:auto 1fr;gap:.4rem 1rem}dt{opacity:.7}dd{margin:0}[hidden]{display:none!important}
.mark{display:block;width:3rem;height:auto;margin-block-end:1.25rem}`;

/**
 * Labib's mark (the app icon, @labib/brand) at the top of every page: the sign-in is the first of Labib a person meets,
 * before any look is picked in the app, and the icon is the mark for everyone. Inline, so the page still loads nothing;
 * decorative (each page's heading says what it is), so screen readers skip it. The tab's icon is the same vector.
 */
const MARK = markSvg.replace(/<title>.*?<\/title>/, '').replace(/ role="img" aria-label="[^"]*"/, ' class="mark" aria-hidden="true" focusable="false"');
const FAVICON = `data:image/svg+xml,${encodeURIComponent(markSvg)}`;

export function layout(lang: Lang, title: string, body: string, nonce: string, script = ''): string {
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>${esc(title)}</title><link rel="icon" type="image/svg+xml" href="${FAVICON}"><style nonce="${nonce}">${CSS}</style></head><body><main>${MARK}${body}</main>${script ? `<script nonce="${nonce}">${script}</script>` : ''}</body></html>`;
}

/** what the app (PKCE) or the web page (`next`) started: carried through every step unchanged */
export interface SignInFlow { challenge?: string; state?: string; redirect?: string; next?: string }
const flowQuery = (f: SignInFlow, lang: Lang): string => {
  const q = new URLSearchParams();
  for (const k of ['challenge', 'state', 'redirect', 'next'] as const) if (f[k]) q.set(k, f[k]!);
  q.set('lang', lang);
  return q.toString();
};

/**
 * Sign in or sign up: Google (when configured), or an email and a password; where it is served, also the one-time code. The
 * app's PKCE values (or the web page's `next`) ride along unchanged, and every way ends at the same place.
 */
export function signInPage(lang: Lang, nonce: string, ctx: SignInFlow, o: { mode?: 'sign-in' | 'sign-up'; google?: boolean; otp?: boolean; /** codes go to emails alone, for real (OTP_SENDER=email) */ otpByMail?: boolean } = {}): string {
  const up = o.mode === 'sign-up';
  const q = esc(flowQuery(ctx, lang));
  const google = o.google ? `<a class="btn google" id="google" href="/auth/google/start?${q}">${esc(tr('google', lang))}</a><p class="hint or">${esc(tr('or', lang))}</p>` : '';
  const pw = `<form id="pw">${up ? `<label for="name">${esc(tr('nameLabel', lang))}</label><input id="name" name="name" autocomplete="name" maxlength="120">` : ''}
<label for="email">${esc(tr('emailLabel', lang))}</label><input id="email" name="email" type="email" autocomplete="${up ? 'email' : 'username'}" required dir="ltr">
<label for="password">${esc(tr('passwordLabel', lang))}</label><input id="password" name="password" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" ${up ? 'minlength="10" ' : ''}maxlength="256" required dir="ltr">
${up ? `<p class="hint">${esc(tr('passwordHint', lang))}</p>` : ''}<button type="submit">${esc(tr(up ? 'createAccount' : 'verify', lang))}</button></form>
<p class="hint">${up ? `<a href="/sign-in?${q}">${esc(tr('toSignIn', lang))}</a>` : `<a href="/sign-up?${q}">${esc(tr('toSignUp', lang))}</a> · <a href="/forgot-password?lang=${lang}">${esc(tr('forgot', lang))}</a>`}</p>`;
  const otp = o.otp && !up ? `<details class="after"><summary class="hint">${esc(tr(o.otpByMail ? 'codeSectionMail' : 'codeSection', lang))}</summary>
<form id="f1"><label for="id">${esc(tr(o.otpByMail ? 'emailLabel' : 'idLabel', lang))}</label><input id="id" name="id" autocomplete="username" inputmode="email" required dir="ltr">
${o.otpByMail ? '' : `<p class="hint">${esc(tr('idHint', lang))}</p>`}<button type="submit">${esc(tr('sendCode', lang))}</button></form>
<form id="f2" hidden><p class="hint">${esc(tr('sent', lang))} <bdi id="to" dir="ltr"></bdi>. ${esc(tr('valid', lang))}</p><label for="code">${esc(tr('codeLabel', lang))}</label>
<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required dir="ltr"><button type="submit">${esc(tr('verify', lang))}</button>
<p><button type="button" class="secondary" id="resend">${esc(tr('resend', lang))}</button> <button type="button" class="secondary" id="change">${esc(tr('changeId', lang))}</button></p></form></details>` : '';
  const body = `<h1>${esc(tr(up ? 'signUpTitle' : 'signInTitle', lang))}</h1>${google}${pw}${otp}
<p class="hint" id="note" role="status"></p>
<p class="err" id="err" role="alert"></p>
<p id="ok" hidden>${esc(tr('done', lang))} <a class="btn" id="open" href="#">${esc(tr('openApp', lang))}</a></p>`;
  const cfg = JSON.stringify({ challenge: ctx.challenge ?? null, state: ctx.state ?? null, redirect: ctx.redirect ?? null, next: ctx.next ?? null }).replace(/</g, '\\u003c');
  const script = `const C=${cfg};const ERR=${errorTexts(lang)};const $=i=>document.getElementById(i);const err=m=>{$('err').textContent=m||''};
${POST_JS}
const note=m=>{$('note').textContent=m||''};
const done=j=>{$('ok').hidden=false;$('open').href=j.redirectUrl;location.href=j.redirectUrl};
$('pw').addEventListener('submit',async e=>{e.preventDefault();err('');try{const b={email:$('email').value,password:$('password').value,challenge:C.challenge,state:C.state,redirect:C.redirect,next:C.next};${up ? "b.name=$('name').value;" : ''}done(await post('${up ? '/sign-up/password' : '/sign-in/password'}',b))}catch(x){err(x.message)}});
${otp ? `$('f1').addEventListener('submit',async e=>{e.preventDefault();err('');note('');try{await post('/sign-in/otp/request',{identifier:$('id').value});$('to').textContent=$('id').value.trim();$('f1').hidden=true;$('f2').hidden=false;$('code').focus()}catch(x){err(x.message)}});
$('resend').addEventListener('click',async()=>{err('');note('');try{await post('/sign-in/otp/request',{identifier:$('id').value});$('code').value='';note(${JSON.stringify(tr('resent', lang))});$('code').focus()}catch(x){err(x.message)}});
$('change').addEventListener('click',()=>{err('');note('');$('code').value='';$('f2').hidden=true;$('f1').hidden=false;$('id').focus()});
$('f2').addEventListener('submit',async e=>{e.preventDefault();err('');try{done(await post('/sign-in/otp/complete',{identifier:$('id').value,code:$('code').value,challenge:C.challenge,state:C.state,redirect:C.redirect,next:C.next}))}catch(x){err(x.message)}});` : ''}`;
  return layout(lang, tr(up ? 'signUpTitle' : 'signInTitle', lang), body, nonce, script);
}

/** forgot the password: the form when a reset email can be sent, otherwise where to write */
export function forgotPage(lang: Lang, nonce: string, o: { mailer: boolean; supportEmail: string }): string {
  if (!o.mailer) {
    const [before, after] = tr('forgotContact', lang).split('{email}');
    const body = `<h1>${esc(tr('forgotTitle', lang))}</h1><p>${esc(before)}<a href="mailto:${esc(o.supportEmail)}" dir="ltr">${esc(o.supportEmail)}</a>${esc(after)}</p>`;
    return layout(lang, tr('forgotTitle', lang), body, nonce);
  }
  const body = `<h1>${esc(tr('forgotTitle', lang))}</h1><form id="f"><label for="email">${esc(tr('emailLabel', lang))}</label><input id="email" type="email" autocomplete="email" required dir="ltr">
<button type="submit">${esc(tr('forgotSend', lang))}</button></form><p class="hint" id="note" role="status"></p><p class="err" id="err" role="alert"></p>`;
  const script = `const ERR=${errorTexts(lang)};const $=i=>document.getElementById(i);${POST_JS}
$('f').addEventListener('submit',async e=>{e.preventDefault();$('err').textContent='';try{await post('/forgot-password',{email:$('email').value});$('f').hidden=true;$('note').textContent=${JSON.stringify(tr('forgotSent', lang))}}catch(x){$('err').textContent=x.message}});`;
  return layout(lang, tr('forgotTitle', lang), body, nonce, script);
}

/** a reset link's page: a new password */
export function resetPage(lang: Lang, nonce: string, token: string): string {
  const body = `<h1>${esc(tr('forgotTitle', lang))}</h1><form id="f"><label for="password">${esc(tr('newPassword', lang))}</label><input id="password" type="password" autocomplete="new-password" minlength="10" maxlength="256" required dir="ltr">
<p class="hint">${esc(tr('passwordHint', lang))}</p><button type="submit">${esc(tr('savePassword', lang))}</button></form><p class="hint" id="note" role="status"></p><p class="err" id="err" role="alert"></p>`;
  const script = `const T=${JSON.stringify(token).replace(/</g, '\\u003c')};const ERR=${errorTexts(lang)};const $=i=>document.getElementById(i);${POST_JS}
$('f').addEventListener('submit',async e=>{e.preventDefault();$('err').textContent='';try{await post('/reset-password',{t:T,password:$('password').value});$('f').hidden=true;$('note').textContent=${JSON.stringify(tr('passwordSaved', lang))}}catch(x){$('err').textContent=x.message}});`;
  return layout(lang, tr('forgotTitle', lang), body, nonce, script);
}

export function messagePage(lang: Lang, nonce: string, title: string, message: string, link?: { href: string; label: string }, auto = false): string {
  const body = `<h1>${esc(title)}</h1><p>${esc(message)}</p>${link ? `<a class="btn" id="open" href="${esc(link.href)}">${esc(link.label)}</a>` : ''}`;
  const script = auto && link ? `setTimeout(function(){location.href=${JSON.stringify(link.href).replace(/</g, '\\u003c')}},300)` : '';
  return layout(lang, title, body, nonce, script);
}

/**
 * A workspace's join link (`/j/<code>`): a button that opens Labib with the code filled in (`labib://cloud/join`), and
 * the code itself to type in Join a workspace, for a computer where the button does nothing (no Labib there yet, or a
 * browser that won't open apps).
 */
export function joinPage(lang: Lang, nonce: string, code: string, appLink: string): string {
  const body = `<h1>${esc(tr('joinTitle', lang))}</h1><p>${esc(tr('joinOpen', lang))}</p>
<a class="btn" id="open" href="${esc(appLink)}">${esc(tr('openApp', lang))}</a>
<p class="hint after">${esc(tr('joinType', lang))}</p><p class="code" dir="ltr"><bdi>${esc(code)}</bdi></p>`;
  return layout(lang, tr('joinTitle', lang), body, nonce);
}

/** "3 more months" as a person reads it («لـ3 أشهر أخرى», the count agreeing) */
export function monthsMore(n: number, lang: Lang): string {
  if (lang === 'en') return `${n} more month${n === 1 ? '' : 's'}`;
  return n === 1 ? 'لشهر واحد آخر' : n === 2 ? 'لشهرين آخرين' : n <= 10 ? `لـ${n} أشهر أخرى` : `لـ${n} شهرا آخر`;
}
const sarText = (halalas: number): string => { const v = halalas / 100; return Number.isInteger(v) ? String(v) : v.toFixed(2); };

export interface AccountPageData {
  /** a link at the foot of the page (deleting the account) */
  more?: { href: string; label: string };
  /** what the plan is charged each period, in halalas; `offer`: at an offer's price for now, the plan's own (`regular`) struck through beside it */
  price?: { /** given for nothing by Labib's owner */ free?: boolean; amount: number; interval: 'monthly' | 'yearly'; offer?: { regular: number; monthsLeft: number | null } };
  heading: string; planName: string | null; status: CloudAccountStatus | undefined; periodEnd: number | null; cancelling: boolean; canManage: boolean; action: string;
  /** the person's own account's; `confirm`: it isn't confirmed and a code can be sent to it (`confirmEmailOf`) */
  email?: { address: string; verified: boolean; confirm: CloudAccount['confirmEmail'] };
}
/** confirm the account's email: send a code (a new account's went by itself), then give it back */
function verifySection(lang: Lang, email: string, v: NonNullable<CloudAccount['confirmEmail']>): { body: string; script: string } {
  const line = (key: 'verifyWhy' | 'verifySent') => { const [before, after] = tr(key, lang).split('{email}'); return `${esc(before)}<bdi dir="ltr">${esc(email)}</bdi>${esc(after)}`; };
  const sent = !!v.codeUntil;
  return {
    body: `<section class="after"><h1>${esc(tr('verifyTitle', lang))}</h1><p id="ask"${sent ? ' hidden' : ''}>${line('verifyWhy')}</p><p id="went"${sent ? '' : ' hidden'}>${line('verifySent')}</p>
<form id="v1"${sent ? ' hidden' : ''}><button type="submit">${esc(tr('sendCode', lang))}</button></form>
<form id="v2"${sent ? '' : ' hidden'}><label for="code">${esc(tr('codeLabel', lang))}</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required dir="ltr">
${v.password ? `<label for="password">${esc(tr('verifyPassword', lang))}</label><input id="password" type="password" autocomplete="current-password" maxlength="256" required dir="ltr">` : ''}<button type="submit">${esc(tr('verifyGo', lang))}</button>
<p><button type="button" class="secondary" id="resend">${esc(tr('resend', lang))}</button></p></form><p class="hint" id="note" role="status"></p><p class="err" id="err" role="alert"></p></section>`,
    script: `const ERR=${errorTexts(lang)};const $=i=>document.getElementById(i);${POST_JS}
const say=(n,e)=>{$('note').textContent=n||'';$('err').textContent=e||''};
const send=async()=>{say();try{await post('/account/verify-email/request',{});$('v1').hidden=$('ask').hidden=true;$('v2').hidden=$('went').hidden=false;$('code').value='';say(${JSON.stringify(tr('resent', lang))});$('code').focus()}catch(x){say('',x.message)}};
$('v1').addEventListener('submit',e=>{e.preventDefault();send()});$('resend').addEventListener('click',send);
$('v2').addEventListener('submit',async e=>{e.preventDefault();say();try{await post('/account/verify-email',{code:$('code').value${v.password ? ",password:$('password').value" : ''}});location.reload()}catch(x){say('',x.message)}});`,
  };
}
export function accountPage(lang: Lang, nonce: string, d: AccountPageData): string {
  const date = (ms: number) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Riyadh' }).format(ms);
  const per = (halalas: number): string => tr(d.price?.interval === 'yearly' ? 'priceYear' : 'priceMonth', lang, { amount: sarText(halalas) });
  const o = d.price?.offer;
  // under an offer: the plan's own price struck through beside what is charged, and for how long, so the later price is known
  const price = !d.price ? '' : `<dt>${esc(tr('price', lang))}</dt><dd>${o
    ? `<s>${esc(per(o.regular))}</s> <strong>${esc(per(d.price.amount))}</strong><br><span class="hint">${esc(tr('offer', lang))}: ${esc(o.monthsLeft === null ? tr('offerKept', lang) : tr('offerLeft', lang, { months: monthsMore(o.monthsLeft, lang), regular: per(o.regular) }))}</span>`
    : esc(d.price.free ? tr('priceFree', lang) : per(d.price.amount))}</dd>`;
  const rows = d.planName
    ? `<dl><dt>${esc(tr('plan', lang))}</dt><dd>${esc(d.planName)}</dd>${price}<dt>${esc(tr('status', lang))}</dt><dd>${esc(statusText(d.status, lang))}</dd>${d.periodEnd && (d.cancelling || !d.price?.free) ? `<dt>${esc(d.cancelling ? tr('ends', lang) : tr('renews', lang))}</dt><dd>${esc(date(d.periodEnd))}</dd>` : ''}</dl>`
    : `<p>${esc(tr('none', lang))}</p>`;
  // nothing is said of an unconfirmed email where it can't be confirmed
  const email = d.email && (d.email.verified || d.email.confirm)
    ? `<dl><dt>${esc(tr('emailRow', lang))}</dt><dd><bdi dir="ltr">${esc(d.email.address)}</bdi><br><span class="hint">${esc(tr(d.email.verified ? 'emailYes' : 'emailNo', lang))}</span></dd></dl>`
    : '';
  const more = d.more ? `<p class="hint"><a href="${esc(d.more.href)}">${esc(d.more.label)}</a></p>` : '';
  const act = !(d.planName && d.canManage) ? more : d.planName
    ? `<form method="post" action="${esc(d.action)}"><input type="hidden" name="do" value="${d.cancelling ? 'keep' : 'cancel'}"><button type="submit" class="${d.cancelling ? '' : 'secondary'}">${esc(d.cancelling ? tr('keep', lang) : tr('cancel', lang))}</button></form><p class="hint">${esc(tr('cancelNote', lang))}</p>${more}`
    : '';
  const verify = d.email?.confirm ? verifySection(lang, d.email.address, d.email.confirm) : null;
  return layout(lang, d.heading, `<h1>${esc(d.heading)}</h1>${email}${rows}${act}${verify?.body ?? ''}`, nonce, verify?.script ?? '');
}

/** the test checkout (fake payments only, outside production, listed accounts only): approve or decline an order */
export function testCheckoutPage(lang: Lang, nonce: string, d: { action: string; token: string; planName: string; amountHalalas: number; email: string }): string {
  const sar = (d.amountHalalas / 100).toFixed(2);
  const form = (result: 'approve' | 'decline', label: string, cls = '') => `<form method="post" action="${esc(d.action)}"><input type="hidden" name="token" value="${esc(d.token)}"><input type="hidden" name="result" value="${result}"><button type="submit"${cls ? ` class="${cls}"` : ''}>${esc(label)}</button></form>`;
  const body = `<h1>${esc(tr('testPayTitle', lang))}</h1><p class="hint">${esc(tr('testPayNote', lang))}</p>
<dl><dt>${esc(tr('plan', lang))}</dt><dd>${esc(d.planName)}</dd><dt>${esc(tr('testPayAmount', lang))}</dt><dd dir="ltr">${esc(sar)} SAR</dd><dt>${esc(tr('testPayAccount', lang))}</dt><dd dir="ltr">${esc(d.email)}</dd></dl>
${form('approve', tr('testPayApprove', lang))}${form('decline', tr('testPayDecline', lang), 'secondary')}`;
  return layout(lang, tr('testPayTitle', lang), body, nonce);
}
