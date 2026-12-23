'use client';
import { useState } from 'react';
import { ApiClientError, fmtDate } from '@/lib/api';
import { endOfDay, refusalText, serverBlocked, type FreePlanId, type ServerRoom } from '@/lib/freePlan';
import { PERSONAL } from '@/lib/plans';
import { num, type Lang } from '@/lib/strings';

const PLAN_NAME: Record<FreePlanId, Record<Lang, string>> = {
  starter: { ar: 'أساسي', en: 'Starter' }, pro: { ar: 'احترافي', en: 'Pro' }, max: { ar: 'متقدم', en: 'Max' }, ultra: { ar: 'قصوى', en: 'Ultra' },
};

const COPY = {
  ar: {
    title: 'إعطاء كمبيوتر مجاني',
    sub: 'اختر الشخص والخادم. لا دفع ولا بطاقة ولا تجديد مدفوع.',
    titleOne: 'كمبيوتر مجاني لهذا العميل',
    subOne: 'لا دفع ولا بطاقة ولا تجديد مدفوع.',
    now: 'باقته مجانية الآن: {plan}، {until}.',
    untilDate: 'وتنتهي في {date}',
    untilNone: 'بلا تاريخ انتهاء',
    email: 'بريد الشخص',
    emailHint: 'إن لم يكن له حساب، سننشئ له حسابا ونعطيك رابطا ترسله إليه ليختار كلمة مروره.',
    name: 'الاسم (اختياري)',
    plan: 'الباقة',
    size: '{cpu} أنوية، {memory} غ.ب ذاكرة، {disk} غ.ب تخزين',
    server: 'الخادم',
    pick: 'اختر الخادم',
    room: '{n} من {max} مشغول، {gb} غ.ب ذاكرة متاحة',
    stays: 'كمبيوتره على {server} وسيبقى عليه. النقل بين الخوادم غير متاح بعد.',
    otherServer: 'مزوّد آخر',
    until: 'ينتهي في (اختياري)',
    untilHint: 'اتركه فارغا ليبقى حتى تنهيه بنفسك. بعد الانتهاء تبقى ملفاته 60 يوما.',
    replace: 'أوافق على أن تصبح باقته المدفوعة مجانية: لن تُسحب بطاقته بعد الآن، وما دفعه لا يُسترد.',
    go: 'أعطه الكمبيوتر',
    change: 'احفظ التغيير',
    done: 'تم. كمبيوتر {email} قيد التجهيز على {server}.',
    doneKept: 'تم. باقة {email} مجانية الآن، وكمبيوتره على {server}.',
    link: 'أنشأنا حسابا لـ {email}. أرسل إليه هذا الرابط ليختار كلمة مروره. يعمل 30 دقيقة، ويمكنك توليد رابط جديد من صفحة العميل.',
    copy: 'نسخ', copied: 'تم النسخ',
    end: 'إنهاء الباقة المجانية',
    endAsk: 'سيتوقف كمبيوتره الآن وتبقى ملفاته 60 يوما. إن أعطيته الباقة مرة أخرى قبل ذلك عاد كما كان.',
    endGo: 'نعم، أنهها', endNo: 'تراجع',
    ended: 'انتهت الباقة المجانية، وكمبيوتره يتوقف الآن.',
  },
  en: {
    title: 'Give a free computer',
    sub: 'Pick the person and the server. No payment, no card, no paid renewal.',
    titleOne: 'Free computer for this customer',
    subOne: 'No payment, no card, no paid renewal.',
    now: 'Their plan is free now: {plan}, {until}.',
    untilDate: 'until {date}',
    untilNone: 'with no end date',
    email: 'Their email',
    emailHint: 'If they have no account, we make one and give you a link to send them, so they can choose a password.',
    name: 'Name (optional)',
    plan: 'Plan',
    size: '{cpu} CPU, {memory} GB memory, {disk} GB disk',
    server: 'Server',
    pick: 'Pick a server',
    room: '{n} of {max} used, {gb} GB memory free',
    stays: 'Their computer is on {server} and stays there. Moving between servers isn’t available yet.',
    otherServer: 'another provider',
    until: 'Ends on (optional)',
    untilHint: 'Leave it empty to keep it until you end it yourself. Their files are kept for 60 days after it ends.',
    replace: 'Make their paid plan free: their card won’t be charged again, and what they paid isn’t refunded.',
    go: 'Give the computer',
    change: 'Save the change',
    done: 'Done. {email}’s computer is being set up on {server}.',
    doneKept: 'Done. {email}’s plan is free now, and their computer is on {server}.',
    link: 'We made an account for {email}. Send them this link to choose a password. It works for 30 minutes, and you can make a new one from their customer page.',
    copy: 'Copy', copied: 'Copied',
    end: 'End the free plan',
    endAsk: 'Their computer stops now and their files are kept for 60 days. Give the plan again before then and it comes back as it was.',
    endGo: 'Yes, end it', endNo: 'Go back',
    ended: 'The free plan has ended, and their computer is stopping.',
  },
} satisfies Record<Lang, Record<string, string>>;
const fill = (s: string, p: Record<string, string | number>): string => s.replace(/\{(\w+)\}/g, (_, k: string) => String(p[k] ?? ''));

/** a customer the free computer is for, as their page has them */
export interface FreeFor {
  id: string; email: string;
  plan: { plan: string; status: string; free?: { until: number | null } } | null;
  computer: { state: string; host: string | null } | null;
}
interface Given { accountId: string; email: string; created: boolean; server: string | null; passwordLink?: { url: string; expiresAt: number } }

/**
 * The owner gives someone a cloud computer for nothing (`POST /v1/admin/free`): with `person`, that customer; without, an
 * email that may have no account yet. A computer already made keeps its server, so there is no server to pick then.
 */
export function FreeComputer({ lang, servers, person, call, onDone }: {
  lang: Lang; servers: ServerRoom[]; person?: FreeFor;
  call: <T>(path: string, body: unknown) => Promise<T>;
  /** something changed for this account: read it again */
  onDone: (accountId: string) => Promise<void>;
}) {
  const c = COPY[lang];
  const live = person?.plan && ['active', 'past_due', 'on_hold'].includes(person.plan.status) ? person.plan : null;
  const free = live?.free;
  // one that never got a machine is made afresh, so its server is picked again
  const kept = person?.computer && !(person.computer.state === 'failed' && !person.computer.host) ? person.computer : null;

  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [plan, setPlan] = useState<FreePlanId>(PERSONAL.find((p) => p.id === live?.plan)?.id ?? 'starter');
  const [server, setServer] = useState('');
  const [until, setUntil] = useState(free?.until ? new Date(free.until + 3 * 3_600_000).toISOString().slice(0, 10) : '');
  const [pays, setPays] = useState(!!live && !free);
  const [replacePaid, setReplacePaid] = useState(false);
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const id = person ? 'free-one' : 'free-new';
  const picked = servers.find((s) => s.name === server);
  const blocked = picked ? serverBlocked(picked, plan) : null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setSaid(null);
    try { await fn(); } catch (e) {
      if (e instanceof ApiClientError && e.code === 'paysAlready') setPays(true);
      setSaid({ kind: 'err', text: e instanceof ApiClientError ? refusalText(e.code, e.message, lang) : e instanceof Error ? e.message : String(e) });
    } finally { setBusy(false); }
  };

  const give = (e: React.FormEvent) => {
    e.preventDefault();
    setLink(null);
    void run(async () => {
      const r = await call<Given>('/v1/admin/free', {
        ...(person ? { accountId: person.id } : { email: email.trim(), ...(name.trim() ? { name: name.trim() } : {}) }),
        plan, ...(kept ? {} : { server }), until: endOfDay(until), ...(pays && replacePaid ? { replacePaid: true } : {}),
      });
      setSaid({ kind: 'ok', text: fill(kept ? c.doneKept : c.done, { email: r.email, server: r.server ?? c.otherServer }) });
      if (r.passwordLink) setLink({ email: r.email, url: r.passwordLink.url });
      setEmail(''); setName(''); setServer(''); setPays(false); setReplacePaid(false);
      if (!person) setUntil('');
      await onDone(r.accountId);
    });
  };
  const end = () => void run(async () => {
    await call(`/v1/admin/customers/${encodeURIComponent(person!.id)}/free/end`, {});
    setEnding(false);
    setSaid({ kind: 'ok', text: c.ended });
    await onDone(person!.id);
  });
  const copy = async () => {
    try { await navigator.clipboard.writeText(link!.url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the link is on the page to copy by hand */ }
  };

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} style={{ fontSize: person ? 17 : 21, marginBottom: 4 }}>{person ? c.titleOne : c.title}</h2>
      <p className="field-hint" style={{ marginBottom: 14 }}>
        {free ? fill(c.now, { plan: PLAN_NAME[live!.plan as FreePlanId]?.[lang] ?? live!.plan, until: free.until ? fill(c.untilDate, { date: fmtDate(free.until, lang) }) : c.untilNone }) : person ? c.subOne : c.sub}
      </p>
      {said ? <div className={`alert ${said.kind === 'ok' ? 'alert-ok' : 'alert-err'}`} role={said.kind === 'ok' ? 'status' : 'alert'}>{said.text}</div> : null}
      {link ? (
        <div className="alert alert-warn">
          <p>{fill(c.link, { email: link.email })}</p>
          <pre className="code-box" style={{ marginBlock: 8 }}>{link.url}</pre>
          <button type="button" className="button button-outline button-sm" onClick={() => void copy()}>{copied ? c.copied : c.copy}</button>
        </div>
      ) : null}
      <form onSubmit={give}>
        <div className="panel-grid-2">
          {person ? null : (
            <>
              <div className="field">
                <label htmlFor={`${id}-email`}>{c.email}</label>
                <input id={`${id}-email`} type="email" dir="ltr" required autoComplete="off" value={email} onChange={(e) => { setEmail(e.target.value); setPays(false); setReplacePaid(false); }} aria-describedby={`${id}-email-hint`} />
                <span id={`${id}-email-hint`} className="field-hint">{c.emailHint}</span>
              </div>
              <div className="field">
                <label htmlFor={`${id}-name`}>{c.name}</label>
                <input id={`${id}-name`} dir="auto" autoComplete="off" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
            </>
          )}
          <div className="field">
            <label htmlFor={`${id}-plan`}>{c.plan}</label>
            <select id={`${id}-plan`} value={plan} onChange={(e) => setPlan(e.target.value as FreePlanId)} aria-describedby={`${id}-plan-hint`}>
              {PERSONAL.map((p) => <option key={p.id} value={p.id}>{PLAN_NAME[p.id][lang]}</option>)}
            </select>
            <span id={`${id}-plan-hint`} className="field-hint">{fill(c.size, { ...PERSONAL.find((p) => p.id === plan)!.shape })}</span>
          </div>
          <div className="field">
            {kept ? (
              <>
                <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink-2)' }}>{c.server}</span>
                <span className="field-hint">{fill(c.stays, { server: kept.host ?? c.otherServer })}</span>
              </>
            ) : (
              <>
                <label htmlFor={`${id}-server`}>{c.server}</label>
                <select id={`${id}-server`} required value={server} onChange={(e) => setServer(e.target.value)} aria-describedby={`${id}-server-hint`}>
                  <option value="" disabled>{c.pick}</option>
                  {servers.map((s) => <option key={s.name} value={s.name} disabled={!!serverBlocked(s, plan)}>{s.name}</option>)}
                </select>
                <span id={`${id}-server-hint`} className="field-hint">
                  {servers.map((s) => {
                    const no = serverBlocked(s, plan);
                    return (
                      <span key={s.name} style={{ display: 'block' }}>
                        <bdi className="mono">{s.name}</bdi>: {no ? refusalText(no, '', lang) : fill(c.room, { n: s.computers ?? '?', max: s.maxComputers ?? '?', gb: s.memAvailableMb !== null ? num(Math.floor(s.memAvailableMb / 1024)) : '?' })}
                      </span>
                    );
                  })}
                </span>
              </>
            )}
          </div>
          <div className="field">
            <label htmlFor={`${id}-until`}>{c.until}</label>
            <input id={`${id}-until`} type="date" dir="ltr" value={until} onChange={(e) => setUntil(e.target.value)} aria-describedby={`${id}-until-hint`} />
            <span id={`${id}-until-hint`} className="field-hint">{c.untilHint}</span>
          </div>
        </div>
        {pays ? (
          <label className="alert alert-warn" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
            <input type="checkbox" checked={replacePaid} onChange={(e) => setReplacePaid(e.target.checked)} style={{ marginTop: 4 }} />
            {c.replace}
          </label>
        ) : null}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <button type="submit" className="button button-sm" disabled={busy || !!blocked || (pays && !replacePaid)}>{free ? c.change : c.go}</button>
          {free && !ending ? <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => setEnding(true)}>{c.end}</button> : null}
        </div>
      </form>
      {free && ending ? (
        <div className="alert alert-warn" style={{ marginTop: 12 }}>
          <p style={{ marginBottom: 8 }}>{c.endAsk}</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="button button-danger button-sm" disabled={busy} onClick={end}>{c.endGo}</button>
            <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => setEnding(false)}>{c.endNo}</button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
