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
import { esc, layout, messagePage, type Lang } from './pages';

const PROOF_COOKIE = 'labib_proof';
const PROOF_MS = 10 * MINUTE;

const T = {
  title: { ar: 'حذف الحساب', en: 'Delete your account' },
  what: {
    ar: 'نحذف حسابك وكمبيوترك السحابي وما عليه من ملفات ووكلاء ونسخها. نحتفظ بسجلات المدفوعات وحدها كما يلزمنا النظام، دون اسمك أو بريدك. ما على كمبيوترك أنت يبقى كما هو.',
    en: 'We delete your account, your cloud computer with the files and agents on it, and their copies. We keep only the records of payments, as the law requires, without your name or email. What is on your own computer stays there.',
  },
  wait: { ar: 'نحذفه بعد {days} يومًا من طلبك. حتى ذلك اليوم يعمل كل شيء كما كان وتستطيع إلغاء الحذف، ولا نخصم منك شيئًا.', en: 'It is deleted {days} days after you ask. Until then everything works as before and you can call it off, and you are charged nothing.' },
  paid: { ar: 'باقتك مدفوعة حتى {date}. لا يُسترجع ما يبقى منها تلقائيًا؛ إن كانت هذه أول دفعة لك خلال آخر 14 يومًا فاكتب إلى {support} قبل الحذف لنعيد المبلغ. وإن أردت استعمال المدة كلها فألغِ التجديد من صفحة حسابك واحذف الحساب بعد انتهائها.', en: 'Your plan is paid until {date}. What is left of it isn’t refunded by itself; if it was your first payment, in the last 14 days, write to {support} before the deletion and we refund it. To use all of it, cancel the renewal on your account page instead and delete the account when it ends.' },
  teamsDeleted: { ar: 'تُحذف معه هذه الفرق، إذ لا أحد غيرك يديرها: {teams}', en: 'These teams go with it, since nobody else runs them: {teams}' },
  teamsUnpaid: { ar: 'هذه الفرق مدفوعة ببطاقتك، ولن نخصم منها بعد الآن. على مدير آخر أن يدفع ببطاقته: {teams}', en: 'These teams are paid with your card, which won’t be charged again. Another admin has to pay with theirs: {teams}' },
  blocked: { ar: 'أنت المدير الوحيد لهذه الفرق وفيها أشخاص آخرون: {teams}. عيّن مديرًا آخر أو احذف الفريق من لبيب، ثم عد إلى هنا.', en: 'You are the only admin of these teams, and other people are on them: {teams}. Make someone else an admin, or delete the team in Labib, then come back here.' },
  prove: { ar: 'أثبت أنك صاحب الحساب', en: 'Prove it’s you' },
  password: { ar: 'كلمة المرور', en: 'Password' },
  code: { ar: 'الرمز المرسل إلى بريدك', en: 'The code sent to your email' },
  sendCode: { ar: 'أرسل رمزًا إلى بريدي', en: 'Send a code to my email' },
  google: { ar: 'أثبت عبر Google', en: 'Prove it with Google' },
  proved: { ar: 'تم التحقق منك. أكمل خلال عشر دقائق.', en: 'We know it’s you. Finish within ten minutes.' },
  noWay: { ar: 'لا نستطيع التحقق منك من هنا. اكتب إلى {support} من بريد حسابك ونحذفه لك.', en: 'We can’t check that it’s you from here. Write to {support} from your account’s email and we delete it for you.' },
  confirm: { ar: 'اكتب بريد حسابك للتأكيد: {email}', en: 'Type your account’s email to confirm: {email}' },
  go: { ar: 'احذف حسابي', en: 'Delete my account' },
  waiting: { ar: 'سيُحذف حسابك يوم {date}.', en: 'Your account will be deleted on {date}.' },
  undo: { ar: 'ألغِ الحذف', en: 'Keep my account' },
  back: { ar: 'العودة إلى حسابك', en: 'Back to your account' },
  errProof: { ar: 'كلمة المرور أو الرمز غير صحيح.', en: 'The password or the code isn’t right.' },
  errConfirm: { ar: 'هذا ليس بريد حسابك.', en: 'That isn’t your account’s email.' },
  errRate: { ar: 'محاولات كثيرة. انتظر قليلًا ثم أعد المحاولة.', en: 'Too many tries. Wait a little and try again.' },
  errOther: { ar: 'لم ينجح ذلك. أعد المحاولة، أو اكتب إلى {support}.', en: 'That didn’t work. Try again, or write to {support}.' },
  googleNo: { ar: 'هذا ليس حساب Google الخاص بحسابك في لبيب.', en: 'That isn’t the Google account of your Labib account.' },
} as const;
type Key = keyof typeof T;
const tx = (k: Key, l: Lang, v: Record<string, string> = {}): string => T[k][l].replace(/\{(\w+)\}/g, (m, n: string) => v[n] ?? m);
export const deleteLinkText = (l: Lang): string => tx('title', l);

function deletePage(l: Lang, nonce: string, d: { info: DeletionInfo; email: string; support: string; proved: boolean; codeSent: boolean; error?: Key }): string {
  const day = (ms: number) => new Intl.DateTimeFormat(l === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Riyadh' }).format(ms);
  const v = { support: d.support, email: d.email, days: String(d.info.waitDays) };
  const p = (k: Key, more: Record<string, string> = {}) => `<p>${esc(tx(k, l, { ...v, ...more }))}</p>`;
  const names = (ts: { name: string }[]) => ts.map((t) => t.name).join(l === 'ar' ? '، ' : ', ');
  const button = (action: string, k: Key, cls = '') => `<form method="post" action="${action}"><button type="submit"${cls ? ` class="${cls}"` : ''}>${esc(tx(k, l))}</button></form>`;
  const back = `<p><a href="/account">${esc(tx('back', l))}</a></p>`;
  const err = d.error ? `<p role="alert"><strong>${esc(tx(d.error, l, v))}</strong></p>` : '';
  const h = `<h1>${esc(tx('title', l))}</h1>`;
  const { info } = d;
  if (info.deletion) return layout(l, tx('title', l), `${h}${err}${p('waiting', { date: day(info.deletion.deleteAt) })}${p('what')}${info.deletion.started ? '' : button('/account/delete/undo', 'undo')}${back}`, nonce);
  const facts = `${p('what')}${p('wait')}${info.paidUntil ? p('paid', { date: day(info.paidUntil) }) : ''}${info.teamsDeleted.length ? p('teamsDeleted', { teams: names(info.teamsDeleted) }) : ''}${info.teamsUnpaid.length ? p('teamsUnpaid', { teams: names(info.teamsUnpaid) }) : ''}`;
  if (info.blockedBy.length) return layout(l, tx('title', l), `${h}${p('blocked', { teams: names(info.blockedBy) })}${facts}${back}`, nonce);
  if (!info.ways.length) return layout(l, tx('title', l), `${h}${facts}${p('noWay')}${back}`, nonce);
  const field = (name: string, k: Key, attrs: string) => `<label for="${name}">${esc(tx(k, l, v))}</label><input id="${name}" name="${name}" ${attrs}>`;
  const withPassword = info.ways.includes('password') && !d.codeSent;
  const typed = d.proved ? p('proved') : withPassword ? field('password', 'password', 'type="password" autocomplete="current-password" required') : d.codeSent ? field('code', 'code', 'inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr" required') : '';
  const others = d.proved ? '' : `${info.ways.includes('code') && !d.codeSent ? button('/account/delete/code', 'sendCode', 'secondary') : ''}${info.ways.includes('google') ? `<p><a class="btn google" href="/account/delete/google?lang=${l}">${esc(tx('google', l))}</a></p>` : ''}`;
  const form = typed ? `<form method="post" action="/account/delete">${typed}${field('confirm', 'confirm', 'type="email" autocomplete="off" dir="ltr" required')}<button type="submit">${esc(tx('go', l))}</button></form>` : '';
  return layout(l, tx('title', l), `${h}${err}${facts}${d.proved ? '' : `<h2>${esc(tx('prove', l))}</h2>`}${form}${others}${back}`, nonce);
}

export interface DeletionMount {
  webAuth(c: Context<any>): Promise<{ account: AccountRow } | null>;
  passwordGate(c: Context, email: unknown): void;
  lang(c: Context): Lang;
  /** begin Google's round trip; the signed cookie carries `more` to its callback */
  startGoogle(c: Context<any>, l: Lang, more: { prove: string }): Response;
}

/** the apps' routes, beside the other `/v1/account` ones; `account`: whose bearer token it is */
export function mountDeletionApi(v1: Hono<any>, s: Services, m: { account(c: Context<any>): AccountRow; passwordGate(c: Context, email: unknown): void }): void {
  const { ctx, deletion } = s;
  const view = async (a: AccountRow) => ({ ...(await deletion.info(a)), url: `${ctx.config.publicUrl}/account/delete` });
  v1.get('/account/deletion', async (c) => c.json(await view(m.account(c))));
  v1.post('/account/deletion', async (c) => {
    const a = m.account(c);
    const r = z.object({ confirm: z.string().min(1).max(254), password: z.string().min(1).max(1024).optional(), code: z.string().trim().length(6).optional() }).safeParse(await c.req.json().catch(() => null));
    if (!r.success) throw E.invalid('Send `confirm` (the account’s email) and `password` or `code`.');
    // before the proof: a mistyped email mustn't use up the code
    if (!sameEmail(r.data.confirm, a)) throw E.invalid('That isn’t this account’s email.');
    m.passwordGate(c, a.email);
    await deletion.prove(a, r.data);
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
  const page = async (c: Context<any>, a: AccountRow, o: { codeSent?: boolean; error?: Key } = {}) =>
    c.html(deletePage(m.lang(c), c.get('nonce'), { info: await deletion.info(a), email: a.email, support: ctx.config.SUPPORT_EMAIL, proved: hasProof(c, a.id), codeSent: !!o.codeSent, ...(o.error ? { error: o.error } : {}) }), o.error ? 400 : 200);
  const hasProof = (c: Context, accountId: string): boolean => {
    const p = openPayload<{ k: string; a: string; e: number }>(ctx.config.serverSecret, getCookie(c, PROOF_COOKIE) ?? '');
    return p?.k === 'prove' && p.a === accountId && p.e > ctx.clock();
  };
  const clearProof = (c: Context) => setCookie(c, PROOF_COOKIE, '', { path: '/account/delete', maxAge: 0, httpOnly: true, secure: ctx.config.secureCookies, sameSite: 'Strict' });
  const mine = (f: (c: Context<any>, a: AccountRow) => Promise<Response>) => async (c: Context<any>) => {
    const auth = await m.webAuth(c);
    if (!auth) return c.redirect(`/sign-in?next=${encodeURIComponent('/account/delete')}&lang=${m.lang(c)}`, 303);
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
      if (!hasProof(c, a.id)) { m.passwordGate(c, a.email); await deletion.prove(a, { password: text('password') || undefined, code: text('code').trim() || undefined }); }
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
    try { await s.auth.requestOtp(a.email); } catch (e) {
      if (!(e instanceof ApiError)) { ctx.log(`deletion code: ${errMessage(e)}`); return page(c, a, { error: 'errOther' }); }
      // one was sent a moment ago: it still works
      if (e.status !== 429) return page(c, a, { error: errorKey(e) });
    }
    return page(c, a, { codeSent: true });
  }));
  // a link, not a form: the pages' policy lets a form end on this origin only
  app.get('/account/delete/google', mine(async (c, a) => {
    if (!ctx.google) throw E.notFound();
    return m.startGoogle(c, m.lang(c), { prove: a.id });
  }));

  return {
    /** Google's callback for a proof: a short-lived mark for this account's deletion page, and nobody is signed in by it */
    async provedByGoogle(c, accountId, claims, l) {
      const link = { href: '/account/delete', label: tx('title', l) };
      if (!(await deletion.provedByGoogle(accountId, claims))) return c.html(messagePage(l, c.get('nonce'), tx('title', l), tx('googleNo', l), link), 400);
      setCookie(c, PROOF_COOKIE, signPayload(ctx.config.serverSecret, { k: 'prove', a: accountId, e: ctx.clock() + PROOF_MS }), { httpOnly: true, secure: ctx.config.secureCookies, sameSite: 'Strict', path: '/account/delete', maxAge: PROOF_MS / 1000 });
      // from our own page, so the session's cookie (Strict) comes along
      return c.html(messagePage(l, c.get('nonce'), tx('title', l), tx('proved', l), link, true));
    },
  };
}
