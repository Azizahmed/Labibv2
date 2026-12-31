'use client';
/** The account page's own ways to be helped: reports to support and what was answered, another email, a discount code. */
import { useCallback, useEffect, useState } from 'react';
import { State } from './AccountParts';
import { Words } from './Words';
import { apiFetch, fmtDate, fmtDateTime, fmtSar } from '@/lib/api';
import { REPORT_KINDS, reportKind, reportState, say, type ReportKind } from '@/lib/accountWords';
import { refusalText } from '@/lib/billingWords';
import type { Lang } from '@/lib/strings';

interface Report { ref: string; id: string; title: string; status: string; createdAt: number; updatedAt: number; messages: { at: number; mine: boolean; text: string }[] }
type Said = { ok: boolean; text: string } | null;

function useAsk(lang: Lang) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  const ask = useCallback(async (work: () => Promise<string | void>): Promise<void> => {
    setBusy(true); setSaid(null);
    try { const text = await work(); if (text) setSaid({ ok: true, text }); } catch (e) { setSaid({ ok: false, text: refusalText(e, lang) }); } finally { setBusy(false); }
  }, [lang]);
  return { busy, said, ask };
}
const Say = ({ said }: { said: Said }) => <div role="status">{said ? <p className={said.ok ? 'alert alert-ok' : 'alert alert-err'}>{said.text}</p> : null}</div>;

export function SupportView({ lang, token, heading }: { lang: Lang; token: string; heading: React.Ref<HTMLHeadingElement> }) {
  const [items, setItems] = useState<Report[] | null>(null);
  const [kind, setKind] = useState<ReportKind>('problem');
  const [text, setText] = useState('');
  const { busy, said, ask } = useAsk(lang);
  const read = useCallback(async () => { setItems((await apiFetch<{ items: Report[] }>('/v1/support/reports', { token })).items); }, [token]);
  useEffect(() => { void ask(read); }, [ask, read]);
  return (
    <>
      <h1 className="part-title" ref={heading} tabIndex={-1}>{say(lang, 'support')}</h1>
      <Say said={said} />
      <form className="box person" onSubmit={(e) => { e.preventDefault(); void ask(async () => {
        const r = await apiFetch<{ ref: string }>('/v1/support/reports', { token, body: { category: kind, text: text.trim(), channel: 'website' } });
        setText('');
        await read().catch(() => undefined);
        return say(lang, 'reportSent', { ref: r.ref });
      }); }}>
        <h2 className="act-title">{say(lang, 'reportNew')}</h2>
        <p className="act-line"><Words text={say(lang, 'reportLine')} /></p>
        <div className="field"><label htmlFor="rep-kind">{say(lang, 'reportKind')}</label><select id="rep-kind" value={kind} onChange={(e) => setKind(e.target.value as ReportKind)}>{REPORT_KINDS.map((k) => <option key={k} value={k}>{reportKind(k, lang)}</option>)}</select></div>
        <div className="field"><label htmlFor="rep-text">{say(lang, 'reportText')}</label><textarea id="rep-text" dir="auto" rows={5} required maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} /></div>
        <button type="submit" className="btn sm main" disabled={busy || !text.trim()}>{say(lang, 'reportGo')}</button>
      </form>
      {items?.length ? (
        <section className="box" aria-labelledby="reports-title">
          <h2 id="reports-title">{say(lang, 'reportsMine')}</h2>
          {items.map((r) => <OneReport key={r.id} lang={lang} token={token} r={r} onItems={setItems} />)}
        </section>
      ) : null}
    </>
  );
}

function OneReport({ lang, token, r, onItems }: { lang: Lang; token: string; r: Report; onItems: (items: Report[]) => void }) {
  const [text, setText] = useState('');
  const { busy, said, ask } = useAsk(lang);
  return (
    <details className="report">
      <summary><span><b><bdi>{r.title}</bdi></b><small><bdi dir="ltr">{r.ref}</bdi> · {fmtDate(r.updatedAt, lang)}</small></span><State {...reportState(r.status, lang)} /></summary>
      <ol>{r.messages.map((m, i) => <li key={i} data-mine={m.mine}><small>{say(lang, m.mine ? 'reportYou' : 'reportUs')} · {fmtDateTime(m.at, lang)}</small><p dir="auto">{m.text}</p></li>)}</ol>
      <Say said={said} />
      <form onSubmit={(e) => { e.preventDefault(); void ask(async () => { onItems((await apiFetch<{ items: Report[] }>(`/v1/support/reports/${encodeURIComponent(r.id)}/reply`, { token, body: { text: text.trim() } })).items); setText(''); return say(lang, 'reportAdded'); }); }}>
        <div className="field"><label htmlFor={`add-${r.id}`}>{say(lang, 'reportAdd')}</label><textarea id={`add-${r.id}`} dir="auto" rows={3} required maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} /></div>
        <button type="submit" className="btn sm" disabled={busy || !text.trim()}>{say(lang, 'reportAddGo')}</button>
      </form>
    </details>
  );
}

/** another email for the account: a code to the address it has, then a link to the new one. Nothing changes until that is pressed */
export function ChangeEmail({ lang, token, email }: { lang: Lang; token: string; email: string }) {
  const [step, setStep] = useState<'closed' | 'code' | 'sent'>('closed');
  const [to, setTo] = useState(''), [code, setCode] = useState('');
  const { busy, said, ask } = useAsk(lang);
  if (step === 'sent') return <section className="box person"><h2 className="act-title">{say(lang, 'emailChange')}</h2><Say said={said} /></section>;
  return (
    <section className="box person" aria-labelledby="mail-title">
      <h2 id="mail-title" className="act-title">{say(lang, 'emailChange')}</h2>
      <p className="act-line">{say(lang, step === 'code' ? 'emailCodeSent' : 'emailChangeLine', { email })}</p>
      <Say said={said} />
      {step === 'closed' ? <button type="button" className="btn sm" disabled={busy} onClick={() => void ask(async () => { await apiFetch('/v1/account/email/code', { method: 'POST', token }); setStep('code'); })}>{say(lang, 'emailCodeGo')}</button> : (
        <form onSubmit={(e) => { e.preventDefault(); void ask(async () => { await apiFetch('/v1/account/email', { token, body: { email: to.trim(), code: code.trim() } }); setStep('sent'); return say(lang, 'emailLinkSent', { email: to.trim() }); }); }}>
          <div className="field"><label htmlFor="mail-to">{say(lang, 'emailNew')}</label><input id="mail-to" type="email" dir="ltr" autoComplete="email" required maxLength={254} value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="field"><label htmlFor="mail-code">{say(lang, 'emailCode')}</label><input id="mail-code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></div>
          <div className="pair"><button type="submit" className="btn sm main" disabled={busy}>{say(lang, 'emailLinkGo')}</button><button type="button" className="btn sm" onClick={() => { setStep('closed'); setCode(''); }}>{say(lang, 'cancel')}</button></div>
        </form>
      )}
    </section>
  );
}

/** a discount code: kept for this person's next checkout */
export function DiscountCode({ lang, token }: { lang: Lang; token: string }) {
  const [code, setCode] = useState('');
  const { busy, said, ask } = useAsk(lang);
  return (
    <details className="box report code">
      <summary>{say(lang, 'codeTitle')}</summary>
      <Say said={said} />
      <form className="person" onSubmit={(e) => { e.preventDefault(); void ask(async () => { const r = await apiFetch<{ priceHalalas: number; months: number }>('/v1/billing/code', { token, body: { code: code.trim() } }); return say(lang, 'codeDone', { price: fmtSar(r.priceHalalas, lang), n: String(r.months) }); }); }}>
        <div className="field"><label htmlFor="disc-code">{say(lang, 'codeLabel')}</label><input id="disc-code" dir="ltr" autoComplete="off" autoCapitalize="none" required maxLength={60} value={code} onChange={(e) => setCode(e.target.value)} /></div>
        <button type="submit" className="btn sm" disabled={busy || !code.trim()}>{say(lang, 'codeGo')}</button>
      </form>
    </details>
  );
}
