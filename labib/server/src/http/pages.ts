import type { CloudAccountStatus } from '@appubot/protocol';

/**
 * The few pages a browser sees: sign-in (email or mobile + one-time code), the account page the billing portal link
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
  signInTitle: { ar: 'تسجيل الدخول إلى لبيب', en: 'Sign in to Labib' },
  idLabel: { ar: 'البريد الإلكتروني أو رقم الجوال', en: 'Email or mobile number' },
  idHint: { ar: 'للدخول بالجوال يلزم أن يكون رقمك مسجلًا في حسابك. في أول مرة استخدم بريدك.', en: 'To sign in by mobile your number must already be on your account. The first time, use your email.' },
  sendCode: { ar: 'أرسل الرمز', en: 'Send code' },
  codeLabel: { ar: 'رمز التحقق (6 أرقام)', en: 'Verification code (6 digits)' },
  verify: { ar: 'دخول', en: 'Sign in' },
  sent: { ar: 'أرسلنا الرمز إلى', en: 'We sent a code to' },
  valid: { ar: 'صلاحيته 10 دقائق.', en: 'It is good for 10 minutes.' },
  resend: { ar: 'أرسل رمزًا جديدًا', en: 'Send a new code' },
  resent: { ar: 'أرسلنا رمزًا جديدًا.', en: 'We sent a new code.' },
  changeId: { ar: 'استخدم عنوانًا آخر', en: 'Use another address' },
  back: { ar: 'العودة إلى التطبيق', en: 'Back to the app' },
  openApp: { ar: 'افتح لبيب', en: 'Open Labib' },
  done: { ar: 'تم تسجيل الدخول. يمكنك إغلاق هذه الصفحة.', en: 'You are signed in. You can close this page.' },
  badLink: { ar: 'هذا الرابط غير صالح. ابدأ تسجيل الدخول من التطبيق.', en: 'This link isn’t valid. Start signing in from the app.' },
  account: { ar: 'حسابك', en: 'Your account' },
  plan: { ar: 'الباقة', en: 'Plan' },
  status: { ar: 'الحالة', en: 'Status' },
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
} as const;
export const tr = (k: keyof typeof T, lang: Lang): string => T[k][lang];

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
button.secondary{background:transparent;color:var(--fg);border:1px solid #4a5b66}.hint{font-size:.85rem;opacity:.75}.err{color:#ff9d8a;min-height:1.4em}
dl{display:grid;grid-template-columns:auto 1fr;gap:.4rem 1rem}dt{opacity:.7}dd{margin:0}[hidden]{display:none!important}`;

export function layout(lang: Lang, title: string, body: string, nonce: string, script = ''): string {
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>${esc(title)}</title><style nonce="${nonce}">${CSS}</style></head><body><main>${body}</main>${script ? `<script nonce="${nonce}">${script}</script>` : ''}</body></html>`;
}

/** the sign-in page: step 1 asks for the address, step 2 the code; the app's PKCE values ride along unchanged */
export function signInPage(lang: Lang, nonce: string, ctx: { challenge?: string; state?: string; redirect?: string; next?: string }): string {
  const body = `<h1>${esc(tr('signInTitle', lang))}</h1>
<form id="f1"><label for="id">${esc(tr('idLabel', lang))}</label><input id="id" name="id" autocomplete="username" inputmode="email" required dir="ltr">
<p class="hint">${esc(tr('idHint', lang))}</p><button type="submit">${esc(tr('sendCode', lang))}</button></form>
<form id="f2" hidden><p class="hint">${esc(tr('sent', lang))} <bdi id="to" dir="ltr"></bdi>. ${esc(tr('valid', lang))}</p><label for="code">${esc(tr('codeLabel', lang))}</label>
<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required dir="ltr"><button type="submit">${esc(tr('verify', lang))}</button>
<p><button type="button" class="secondary" id="resend">${esc(tr('resend', lang))}</button> <button type="button" class="secondary" id="change">${esc(tr('changeId', lang))}</button></p></form>
<p class="hint" id="note" role="status"></p>
<p class="err" id="err" role="alert"></p>
<p id="ok" hidden>${esc(tr('done', lang))} <a class="btn" id="open" href="#">${esc(tr('openApp', lang))}</a></p>`;
  const cfg = JSON.stringify({ challenge: ctx.challenge ?? null, state: ctx.state ?? null, redirect: ctx.redirect ?? null, next: ctx.next ?? null }).replace(/</g, '\\u003c');
  const script = `const C=${cfg};const $=i=>document.getElementById(i);const err=m=>{$('err').textContent=m||''};
async function post(u,b){const r=await fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error&&j.error.message||'Error');return j}
const note=m=>{$('note').textContent=m||''};
$('f1').addEventListener('submit',async e=>{e.preventDefault();err('');note('');try{await post('/sign-in/otp/request',{identifier:$('id').value});$('to').textContent=$('id').value.trim();$('f1').hidden=true;$('f2').hidden=false;$('code').focus()}catch(x){err(x.message)}});
$('resend').addEventListener('click',async()=>{err('');note('');try{await post('/sign-in/otp/request',{identifier:$('id').value});$('code').value='';note(${JSON.stringify(tr('resent', lang))});$('code').focus()}catch(x){err(x.message)}});
$('change').addEventListener('click',()=>{err('');note('');$('code').value='';$('f2').hidden=true;$('f1').hidden=false;$('id').focus()});
$('f2').addEventListener('submit',async e=>{e.preventDefault();err('');try{const j=await post('/sign-in/otp/complete',{identifier:$('id').value,code:$('code').value,challenge:C.challenge,state:C.state,redirect:C.redirect,next:C.next});$('f2').hidden=true;$('ok').hidden=false;$('open').href=j.redirectUrl;location.href=j.redirectUrl}catch(x){err(x.message)}});`;
  return layout(lang, tr('signInTitle', lang), body, nonce, script);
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

export interface AccountPageData {
  heading: string; planName: string | null; status: CloudAccountStatus | undefined; periodEnd: number | null; cancelling: boolean; canManage: boolean; action: string;
}
export function accountPage(lang: Lang, nonce: string, d: AccountPageData): string {
  const date = (ms: number) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Riyadh' }).format(ms);
  const rows = d.planName
    ? `<dl><dt>${esc(tr('plan', lang))}</dt><dd>${esc(d.planName)}</dd><dt>${esc(tr('status', lang))}</dt><dd>${esc(statusText(d.status, lang))}</dd>${d.periodEnd ? `<dt>${esc(d.cancelling ? tr('ends', lang) : tr('renews', lang))}</dt><dd>${esc(date(d.periodEnd))}</dd>` : ''}</dl>`
    : `<p>${esc(tr('none', lang))}</p>`;
  const act = d.planName && d.canManage
    ? `<form method="post" action="${esc(d.action)}"><input type="hidden" name="do" value="${d.cancelling ? 'keep' : 'cancel'}"><button type="submit" class="${d.cancelling ? '' : 'secondary'}">${esc(d.cancelling ? tr('keep', lang) : tr('cancel', lang))}</button></form><p class="hint">${esc(tr('cancelNote', lang))}</p>`
    : '';
  return layout(lang, d.heading, `<h1>${esc(d.heading)}</h1>${rows}${act}`, nonce);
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
