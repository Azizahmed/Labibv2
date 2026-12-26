/**
 * Deleting an account over HTTP (services/deletion.ts): the apps' routes under `/v1/account/deletion`, and the page
 * `/account/delete`, which works without the apps (both app stores ask for that) and is where someone who only ever signed
 * in with Google proves who they are.
 */
import type { Context, Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { AccountRow } from '../db/tables';
import { ApiError, E } from '../errors';
import type { Services } from '../services';
import type { DeletionInfo } from '../services/deletion';
import { MINUTE, errMessage, openPayload, signPayload } from '../util';
import { CODE_JS, GOOGLE_G, codeField, errorBox, esc, fill, layout, linkButton, mailLink, okBox, type Lang, type Shown } from './look';
import { messagePage } from './pages';

const PROOF_COOKIE = 'labib_proof';
const PROOF_MS = 10 * MINUTE;

const T = {
  title: { ar: 'حذف الحساب', en: 'Delete your account' },
  what: {
    ar: 'سيُحذف الحساب والكمبيوتر السحابي وما عليه من ملفات ووكلاء، مع نسخها الاحتياطية. وتُحفظ سجلات المدفوعات وحدها كما يلزم النظام، دون اسمك أو بريدك. ولا يتغير شيء على كمبيوترك.',
    en: 'We delete your account and your cloud computer, with its files, agents and backups. We keep only the records of payments, as the law requires, without your name or email. What is on your own computer stays there.',
  },
  wait: { ar: 'يُنفّذ الحذف بعد {days} يوما من الطلب. حتى ذلك اليوم يعمل كل شيء كما هو ويمكن إلغاء الطلب، ولا يُخصم أي مبلغ.', en: 'We delete it {days} days after you ask. Until then everything works as before, you can still cancel the deletion, and we don’t charge you.' },
  paid: { ar: 'الباقة مدفوعة حتى {date}، ولا تُعاد قيمة المتبقي منها تلقائيا. إذا كانت هذه أول دفعة لك وكانت خلال آخر 14 يوما، فراسل {support} قبل الحذف لاسترجاع المبلغ. وللاستفادة من المدة كلها، ألغِ التجديد من صفحة الحساب، ثم احذف الحساب بعد انتهائها.', en: 'Your plan is paid until {date}. We don’t refund the rest of it automatically. If this was your first payment and you made it in the last 14 days, write to {support} before the deletion and we’ll refund it. If you’d like to use the time you paid for, cancel the renewal on your account page and delete the account when the plan ends.' },
  teamsDeleted: { ar: 'ستُحذف هذه الفرق أيضا، لأنك مشرفها الوحيد: {teams}', en: 'These teams will be deleted too, because nobody else runs them: {teams}' },
  teamsUnpaid: { ar: 'هذه الفرق مدفوعة ببطاقتك، ولن يُخصم منها بعد الآن. يلزم أن يدفع مشرف آخر ببطاقته: {teams}', en: 'These teams are paid with your card, which won’t be charged again. Another admin has to pay with theirs: {teams}' },
  blocked: { ar: 'أنت المشرف الوحيد لهذه الفرق وفيها أعضاء آخرون: {teams}. عيّن مشرفا آخر أو احذف الفريق من لبيب، ثم عد إلى هنا.', en: 'You are the only admin of these teams, and other people are on them: {teams}. Make someone else an admin, or delete the team in Labib, then come back here.' },
  prove: { ar: 'التحقق من هويتك', en: 'Prove it’s you' },
  confirmFirst: { ar: 'أكّد بريد الحساب أولا، ثم عد إلى هنا. أو راسل {support} من بريد الحساب.', en: 'Confirm your account’s email first, then come back here to delete it. Or write to {support} from your account’s email.' },
  toConfirm: { ar: 'تأكيد البريد', en: 'Confirm my email' },
  codeSent: { ar: 'أُرسل رمز إلى بريدك، وصلاحيته 10 دقائق.', en: 'We sent a code to your email. It works for 10 minutes.' },
  codeRecent: { ar: 'الرمز الذي طلبته قبل لحظات ما زال صالحا. اكتبه هنا.', en: 'If you asked for a code a moment ago, it still works. Type it here.' },
  sendAgain: { ar: 'رمز جديد', en: 'Send a new code' },
  code: { ar: 'الرمز المرسل إلى بريدك', en: 'The code sent to your email' },
  sendCode: { ar: 'إرسال رمز إلى بريدي', en: 'Send a code to my email' },
  google: { ar: 'التحقق عبر Google', en: 'Prove it with Google' },
  proved: { ar: 'تم التحقق. أكمل خلال عشر دقائق.', en: 'That worked. You have ten minutes to finish.' },
  noWay: { ar: 'لا يمكن التحقق من هنا. لحذف الحساب راسل {support} من بريد الحساب.', en: 'We can’t check that it’s you from here. Write to {support} from your account’s email and we delete it for you.' },
  confirm: { ar: 'اكتب بريد حسابك للتأكيد: {email}', en: 'Type your account’s email to confirm: {email}' },
  go: { ar: 'حذف الحساب', en: 'Delete my account' },
  waiting: { ar: 'سيُحذف الحساب في {date}.', en: 'Your account will be deleted on {date}.' },
  undo: { ar: 'إلغاء الحذف', en: 'Keep my account' },
  back: { ar: 'العودة إلى الحساب', en: 'Back to your account' },
  goOn: { ar: 'متابعة', en: 'Continue' },
  errProof: { ar: 'الرمز غير صحيح أو انتهت صلاحيته. تحقق من الأرقام، أو اطلب رمزا جديدا.', en: 'That code isn’t right or has expired. Check it, or ask for a new one.' },
  errSend: { ar: 'تعذّر إرسال الرمز. أعد المحاولة بعد نصف دقيقة، أو راسل {support}.', en: 'We couldn’t send the code. Try again in half a minute, or write to {support}.' },
  errConfirm: { ar: 'البريد المكتوب لا يطابق بريد الحساب.', en: 'That isn’t your account’s email.' },
  errRate: { ar: 'تجاوزت عدد المحاولات. انتظر قليلا ثم أعد المحاولة.', en: 'Too many tries. Wait a little and try again.' },
  errOther: { ar: 'تعذّر تنفيذ الطلب. أعد المحاولة، أو راسل {support}.', en: 'That didn’t work. Try again, or write to {support}.' },
  googleNo: { ar: 'حساب Google هذا غير مربوط بحسابك في لبيب.', en: 'That isn’t the Google account of your Labib account.' },
} as const;
type Key = keyof typeof T;
const tx = (k: Key, l: Lang, v: Record<string, string> = {}): string => T[k][l].replace(/\{(\w+)\}/g, (m, n: string) => v[n] ?? m);
export const deleteLinkText = (l: Lang): string => tx('title', l);

function deletePage(at: Shown, d: { info: DeletionInfo; email: string; proved: boolean; codeSent: boolean; unconfirmed: boolean; error?: Key; note?: Key }): string {
  const l = at.lang;
  const day = (ms: number) => new Intl.DateTimeFormat(l === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Riyadh' }).format(ms);
  const names = (ts: { name: string }[]) => ts.map((t) => t.name).join(l === 'ar' ? '، ' : ', ');
  const words = (k: Key, more: Record<string, string> = {}) => fill(tx(k, l, { days: String(d.info.waitDays), ...more }), { support: mailLink(at.support), email: `<bdi dir="ltr">${esc(d.email)}</bdi>` });
  const p = (k: Key, more: Record<string, string> = {}) => `<p>${words(k, more)}</p>`;
  const button = (action: string, k: Key, cls: string) => `<form method="post" action="${action}"><button type="submit" class="${cls}">${esc(tx(k, l))}</button></form>`;
  const back = `<p><a href="/account">${esc(tx('back', l))}</a></p>`;
  const err = d.error ? errorBox(tx(d.error, l, { support: at.support })) : '';
  const h = (first = '') => `<div class="head"><h1>${esc(tx('title', l))}</h1>${first}</div>${err}`;
  const show = (body: string, eyes: 'closed' | 'end' | 'down', script = '') => layout(at, { title: tx('title', l), body, eyes, ...(script ? { script } : {}) });
  const { info } = d;
  if (info.deletion) return show(`${h(p('waiting', { date: day(info.deletion.deleteAt) }))}${p('what')}${info.deletion.started ? '' : button('/account/delete/undo', 'undo', 'btn main')}${back}`, 'closed');
  const facts = `${p('wait')}${info.paidUntil ? p('paid', { date: day(info.paidUntil) }) : ''}${info.teamsDeleted.length ? p('teamsDeleted', { teams: names(info.teamsDeleted) }) : ''}${info.teamsUnpaid.length ? p('teamsUnpaid', { teams: names(info.teamsUnpaid) }) : ''}`;
  if (info.blockedBy.length) return show(`${h(p('blocked', { teams: names(info.blockedBy) }))}${p('what')}${facts}${back}`, 'end');
  // an address nobody proved is confirmed first (the account page does it): its code would show who owns the address, not who made the account
  if (d.unconfirmed && !info.ways.length) return show(`${h(p('what'))}${facts}${p('confirmFirst')}${linkButton('/account#verify', tx('toConfirm', l))}`, 'end');
  if (!info.ways.length) return show(`${h(p('what'))}${facts}${p('noWay')}${back}`, 'end');
  const typed = d.proved ? okBox(tx('proved', l)) : d.codeSent ? `${okBox(tx(d.note ?? 'codeSent', l))}${codeField(tx('code', l))}` : '';
  const confirm = `<div class="field"><label for="confirm">${words('confirm')}</label><input id="confirm" name="confirm" type="email" autocomplete="off" autocapitalize="none" dir="ltr" required></div>`;
  const form = typed ? `<form method="post" action="/account/delete">${typed}${confirm}<button type="submit" class="btn no">${esc(tx('go', l))}</button></form>` : '';
  const ways = d.proved ? '' : `${info.ways.includes('google') && !d.codeSent ? `<a class="btn google" href="/account/delete/google?lang=${l}">${GOOGLE_G}<span>${esc(tx('google', l))}</span></a>` : ''}${info.ways.includes('code') ? button('/account/delete/code', d.codeSent ? 'sendAgain' : 'sendCode', d.codeSent ? 'quiet' : info.ways.includes('google') ? 'btn' : 'btn main') : ''}`;
  return show(`${h(p('what'))}${facts}<section class="apart">${d.proved ? '' : `<h2>${esc(tx('prove', l))}</h2>`}${form}${ways}</section>${back}`, d.codeSent ? 'down' : 'end', d.codeSent ? CODE_JS : '');
}

export interface DeletionMount {
  webAuth(c: Context<any>): Promise<{ account: AccountRow } | null>;
  codeGate(c: Context, email: string): void;
  shown(c: Context<any>): Shown;
  /** begin Google's round trip; the signed cookie carries `more` to its callback */
  startGoogle(c: Context<any>, l: Lang, more: { prove: string }): Response;
}

/** the apps' routes, beside the other `/v1/account` ones; `account`: whose bearer token it is */
export function mountDeletionApi(v1: Hono<any>, s: Services, m: { account(c: Context<any>): AccountRow; codeGate(c: Context, email: string): void }): void {
  const { ctx, deletion } = s;
  const view = async (a: AccountRow) => ({ ...(await deletion.info(a)), url: `${ctx.config.publicUrl}/account/delete` });
  v1.get('/account/deletion', async (c) => c.json(await view(m.account(c))));
  v1.post('/account/deletion', async (c) => {
    const a = m.account(c);
    const r = z.object({ confirm: z.string().min(1).max(254), code: z.string().trim().length(6) }).safeParse(await c.req.json().catch(() => null));
    if (!r.success) throw E.invalid('Send `confirm` (the account’s email) and `code` (from a code sent to it).');
    // before the proof: a mistyped email mustn't use up the code
    if (!sameEmail(r.data.confirm, a)) throw E.invalid('That isn’t this account’s email.');
    m.codeGate(c, a.email);
    await deletion.prove(a, r.data.code);
    await deletion.ask(a.id, r.data.confirm);
    return c.json(await view(a));
  });
  v1.post('/account/deletion/undo', async (c) => {
    const a = m.account(c);
    await deletion.undo(a.id);
    return c.json(await view(a));
  });
}
const sameEmail = (typed: string, a: AccountRow): boolean => typed.trim().toLowerCase() === a.email.toLowerCase();

export function mountDeletionPages(app: Hono<any>, s: Services, m: DeletionMount): { provedByGoogle(c: Context<any>, accountId: string, claims: { sub: string; email: string; emailVerified: boolean }, l: Lang): Promise<Response> } {
  const { ctx, deletion } = s;

  // `/account/*` posts are this origin's own only (app.ts)
  const page = async (c: Context<any>, a: AccountRow, o: { codeSent?: boolean; error?: Key; note?: Key } = {}) =>
    c.html(deletePage(m.shown(c), { info: await deletion.info(a), email: a.email, proved: hasProof(c, a.id), codeSent: !!o.codeSent, unconfirmed: !a.emailVerified && ctx.config.verifyByCode, ...(o.error ? { error: o.error } : {}), ...(o.note ? { note: o.note } : {}) }), o.error ? 400 : 200);
  const hasProof = (c: Context, accountId: string): boolean => {
    const p = openPayload<{ k: string; a: string; e: number }>(ctx.config.serverSecret, getCookie(c, PROOF_COOKIE) ?? '');
    return p?.k === 'prove' && p.a === accountId && p.e > ctx.clock();
  };
  const clearProof = (c: Context) => setCookie(c, PROOF_COOKIE, '', { path: '/account/delete', maxAge: 0, httpOnly: true, secure: ctx.config.secureCookies, sameSite: 'Strict' });
  const mine = (f: (c: Context<any>, a: AccountRow) => Promise<Response>) => async (c: Context<any>) => {
    const auth = await m.webAuth(c);
    if (!auth) return c.redirect(`/sign-in?next=${encodeURIComponent('/account/delete')}&lang=${m.shown(c).lang}`, 303);
    return f(c, auth.account);
  };
  const errorKey = (e: unknown): Key => {
    if (!(e instanceof ApiError)) throw e;
    return e.status === 429 ? 'errRate' : e.status === 401 || e.status === 400 ? 'errProof' : 'errOther';
  };

  app.get('/account/delete', mine((c, a) => page(c, a)));
  app.post('/account/delete', mine(async (c, a) => {
    const f = await c.req.parseBody();
    const text = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string).slice(0, 1024) : '');
    try {
      // the email first: a mistyped one mustn't use up the code
      if (!sameEmail(text('confirm'), a)) return page(c, a, { error: 'errConfirm', codeSent: !!text('code') });
      if (!hasProof(c, a.id)) { m.codeGate(c, a.email); await deletion.prove(a, text('code').trim()); }
      await deletion.ask(a.id, text('confirm'));
    } catch (e) { return page(c, a, { error: errorKey(e), codeSent: !!text('code') }); }
    clearProof(c);
    return c.redirect('/account/delete', 303);
  }));
  app.post('/account/delete/undo', mine(async (c, a) => {
    try { await deletion.undo(a.id); } catch (e) { return page(c, a, { error: errorKey(e) }); }
    return c.redirect('/account', 303);
  }));
  app.post('/account/delete/code', mine(async (c, a) => {
    if (!(await deletion.ways(a)).includes('code')) throw E.notFound();
    try { await s.auth.requestOtp(a.email, m.shown(c).lang); } catch (e) {
      if (!(e instanceof ApiError)) { ctx.log(`deletion code: ${errMessage(e)}`); return page(c, a, { error: 'errOther' }); }
      if (e.code === 'provider_error') return page(c, a, { error: 'errSend' });
      // one was sent a moment ago: it still works
      return page(c, a, e.status === 429 && (e.retryAfter ?? 0) <= 30 ? { codeSent: true, note: 'codeRecent' } : { error: errorKey(e) });
    }
    return page(c, a, { codeSent: true });
  }));
  // a link, not a form: the pages' policy lets a form end on this origin only
  app.get('/account/delete/google', mine(async (c, a) => {
    if (!ctx.google) throw E.notFound();
    return m.startGoogle(c, m.shown(c).lang, { prove: a.id });
  }));

  return {
    /** Google's callback for a proof: a short-lived mark for this account's deletion page, and nobody is signed in by it */
    async provedByGoogle(c, accountId, claims, l) {
      const at = { ...m.shown(c), lang: l };
      const link = { href: `/account/delete?lang=${l}`, label: tx('goOn', l) };
      if (!(await deletion.provedByGoogle(accountId, claims))) return c.html(messagePage(at, { title: tx('title', l), text: tx('googleNo', l), eyes: 'closed', link }), 400);
      setCookie(c, PROOF_COOKIE, signPayload(ctx.config.serverSecret, { k: 'prove', a: accountId, e: ctx.clock() + PROOF_MS }), { httpOnly: true, secure: ctx.config.secureCookies, sameSite: 'Strict', path: '/account/delete', maxAge: PROOF_MS / 1000 });
      // from our own page, so the session's cookie (Strict) comes along
      return c.html(messagePage(at, { title: tx('title', l), text: tx('proved', l), eyes: 'happy', link, auto: true }));
    },
  };
}
