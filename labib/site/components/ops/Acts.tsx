'use client';
import { useCallback, useEffect, useState } from 'react';
import { Item, OpenLink, Pill, Table, Top, type PaymentRow, type TeamDetail } from '../AdminRecords';
import { ADMIN, fill } from '@/lib/adminWords';
import { fmtDate, fmtDateTime, fmtSar } from '@/lib/api';
import { smallest, type Call, type FormState, type RecordLine } from '@/lib/ops';
import { kindTab, OPS, statusText } from '@/lib/opsWords';
import { num, type Lang } from '@/lib/strings';
import { CodeField, Field, Say, useAsk, type Desk } from './Records';

/** What an owner does for one customer, team or payment. Each asks for a reason, the name typed again and a new code. */
function Sure({ lang, confirmLabel, danger, go, busy, off, children, onGo }: { lang: Lang; confirmLabel: string; go: string; danger?: boolean; busy: boolean; off?: boolean; children?: React.ReactNode; onGo: (b: { reason: string; confirm: string; code: string }) => Promise<boolean> }) {
  const o = OPS[lang];
  const [reason, setReason] = useState(''), [confirm, setConfirm] = useState(''), [code, setCode] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); void onGo({ reason, confirm, code }).then((ok) => { setCode(''); if (ok) { setReason(''); setConfirm(''); } }); }}>
      <div className="panel-grid-2">
        {children}
        <Field label={o.reason}>{(id) => <input id={id} dir="auto" required minLength={3} maxLength={500} autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        <Field label={confirmLabel}>{(id) => <input id={id} dir="auto" required autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
        <CodeField lang={lang} value={code} set={setCode} />
      </div>
      <button type="submit" className={`button button-sm${danger ? ' button-danger' : ''}`} disabled={busy || off}>{go}</button>
    </form>
  );
}

/** the customer's own file, their complaints, and what the owner can put right for them */
export function CustomerDesk({ desk, person, canCompensate, canEmail, openRecord, newRecord, onChanged }: {
  desk: Desk; person: { id: string; email: string; pays: boolean }; canCompensate: boolean; canEmail: boolean;
  openRecord: (kind: string, id: string) => void; newRecord: (kind: string, draft: FormState) => void; onChanged: () => void;
}) {
  const { lang, call } = desk, o = OPS[lang];
  const [rows, setRows] = useState<RecordLine[] | null>(null);
  const [days, setDays] = useState('7');
  const [to, setTo] = useState('');
  const given = useAsk(lang), moved = useAsk(lang);
  useEffect(() => {
    // everything kept about them that this role reads, newest first
    const kinds = Object.keys(desk.kinds).filter((k) => desk.kinds[k]!.person);
    void Promise.all(kinds.map((k) => call<{ rows: RecordLine[] }>(`/v1/admin/ops/kind/${k}?show=all&account=${encodeURIComponent(person.id)}`).then((r) => r.rows, () => []))).then((all) => setRows(all.flat().sort((a, b) => b.updatedAt - a.updatedAt)));
  }, [call, desk.kinds, person.id]);
  const file = rows?.find((r) => r.kind === 'profile'), others = rows?.filter((r) => r.kind !== 'profile') ?? [];
  const tags = Array.isArray(file?.data.tags) ? (file.data.tags as string[]) : [];
  return (
    <>
      {desk.kinds.profile ? (
        <section>
          <h3 className="part">{o.file}</h3>
          <p className="field-hint" style={{ marginBottom: 10 }}>{o.fileHint}</p>
          {file ? <div style={{ marginBottom: 10 }}>{tags.map((t) => <span key={t} style={{ marginInlineEnd: 6 }}><Pill text={t} tone="neutral" /></span>)}{file.dueAt ? <Pill text={fmtDate(file.dueAt, lang)} tone={file.late ? 'danger' : 'neutral'} /> : null}{typeof file.data.about === 'string' ? <p className="ops-text" dir="auto">{file.data.about}</p> : null}</div> : null}
          <div className="ops-buttons">
            {file ? <button type="button" className="button button-outline button-sm" onClick={() => openRecord('profile', file.id)}>{o.openFile}</button> : desk.writes.includes('profile') && rows ? <button type="button" className="button button-outline button-sm" onClick={() => newRecord('profile', { title: person.email, accountId: person.id })}>{o.makeFile}</button> : null}
            {desk.writes.includes('ticket') ? <button type="button" className="button button-outline button-sm" onClick={() => newRecord('ticket', { accountId: person.id })}>{o.newTicket}</button> : null}
          </div>
          {others.length ? <div style={{ marginTop: 14 }}><Table lang={lang} head={[o.number, o.section, o.title, o.status, o.updated]}>{others.map((r) => <tr key={r.id}><td className="mono">{r.ref}</td><td>{kindTab(r.kind, lang)}</td><td className="ops-title"><OpenLink id={r.id} text={r.title} open={() => openRecord(r.kind, r.id)} /></td><td><Pill text={statusText(r.kind, r.status, lang)} tone={r.late ? 'danger' : r.closedAt ? 'ok' : 'warn'} /></td><td>{fmtDate(r.updatedAt, lang)}</td></tr>)}</Table></div> : null}
        </section>
      ) : null}
      {canCompensate && person.pays ? (
        <details className="part-box ops-act">
          <summary>{o.daysTitle}</summary>
          <p className="field-hint">{o.daysLead}</p>
          <Say said={given.said} />
          <Sure lang={lang} confirmLabel={o.confirmEmail} go={o.daysGo} busy={given.busy} onGo={(b) => given.ask(async () => { const r = await call<{ nextChargeAt?: number; periodEnd?: number }>(`/v1/admin/customers/${encodeURIComponent(person.id)}/days`, { ...b, days: Number(days) }); onChanged(); return fill(o.daysDone, { date: fmtDate(r.periodEnd ?? r.nextChargeAt, lang) }); })}>
            <Field label={o.days}>{(id) => <input id={id} dir="ltr" type="number" min={1} max={90} required value={days} onChange={(e) => setDays(e.target.value)} />}</Field>
          </Sure>
        </details>
      ) : null}
      {canEmail ? (
        <details className="part-box ops-act">
          <summary>{o.emailTitle}</summary>
          <p className="field-hint">{o.emailLead}</p>
          <Say said={moved.said} />
          <Sure lang={lang} confirmLabel={o.confirmEmail} go={o.emailGo} busy={moved.busy} onGo={(b) => moved.ask(async () => { const r = await call<{ sentTo: string }>(`/v1/admin/customers/${encodeURIComponent(person.id)}/email`, { ...b, email: to }); return fill(o.emailDone, { email: r.sentTo }); })}>
            <Field label={o.emailNew}>{(id) => <input id={id} dir="ltr" type="email" required maxLength={254} autoComplete="off" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
          </Sure>
        </details>
      ) : null}
    </>
  );
}

/** a team whose admin is gone, or whose owners disagree: another of its members runs it */
export function TeamAdmin({ lang, call, d, onChanged }: { lang: Lang; call: Call; d: TeamDetail; onChanged: () => void }) {
  const o = OPS[lang];
  const [to, setTo] = useState(''), [instead, setInstead] = useState('');
  const { busy, said, ask } = useAsk(lang);
  const members = d.members.filter((m) => m.role !== 'admin'), admins = d.members.filter((m) => m.role === 'admin');
  if (!members.length) return null;
  return (
    <details className="part-box ops-act">
      <summary>{o.adminTitle}</summary>
      <p className="field-hint">{o.adminLead}</p>
      <Say said={said} />
      <Sure lang={lang} confirmLabel={o.adminConfirm} go={o.adminGo} danger busy={busy} onGo={(b) => ask(async () => { await call(`/v1/admin/teams/${encodeURIComponent(d.team.id)}/admin`, { ...b, memberId: to, instead: instead || null }); onChanged(); return o.saved; })}>
        <Field label={o.adminNew}>{(id) => <select id={id} required value={to} onChange={(e) => setTo(e.target.value)}><option value="">{o.choose}</option>{members.map((m) => <option key={m.accountId} value={m.accountId}>{m.email || m.accountId}</option>)}</select>}</Field>
        <Field label={o.adminOld}>{(id) => <select id={id} value={instead} onChange={(e) => setInstead(e.target.value)}><option value="">{o.adminKeep}</option>{admins.map((m) => <option key={m.accountId} value={m.accountId}>{m.email || m.accountId}</option>)}</select>}</Field>
      </Sure>
    </details>
  );
}

interface Means { can: 'all' | 'part' | 'none' | 'asked'; most: number; /** what it does, in the server's English; the orders it leaves out are named in it */ means: string | null; mayRefund: boolean }
/** one payment given back, whole or in part: what that does to the plan is said before it is done */
export function RefundPage({ lang, call, p, onBack, onChanged }: { lang: Lang; call: Call; p: PaymentRow; onBack: () => void; onChanged: () => void }) {
  const o = OPS[lang], c = ADMIN[lang];
  const [m, setM] = useState<Means | null>(null);
  const [amount, setAmount] = useState('');
  const { busy, said, ask } = useAsk(lang);
  const path = `/v1/admin/payments/${encodeURIComponent(p.id)}/refund`;
  const read = useCallback(() => ask(async () => { const x = await call<Means>(path); setM(x); setAmount(String(x.most / 100)); }), [ask, call, path]);
  useEffect(() => { void read(); }, [read]);
  const halalas = smallest(amount), whole = halalas === m?.most;
  return (
    <div className="panel-card">
      <Top back={o.back} onBack={onBack} title={o.refundTitle} sub={p.id} />
      <div className="spec-list" style={{ marginBottom: 16 }}>
        <Item k={c.customerEmail}><bdi>{p.email ?? '—'}</bdi></Item><Item k={c.date}>{fmtDateTime(p.at, lang)}</Item><Item k={c.amount}>{fmtSar(p.amount, lang)}</Item>{p.refundedHalalas ? <Item k={o.refunded}>{fmtSar(p.refundedHalalas, lang)}</Item> : null}
      </div>
      <Say said={said} />
      {!m ? (busy ? <p className="field-hint">{o.loading}</p> : null) : m.can === 'none' ? <p className="field-hint">{o.refundNot}</p> : m.can === 'asked' ? <p className="alert alert-warn">{o.refundAsked}</p> : !m.mayRefund ? <p className="field-hint">{c.viewOnly}</p> : (
        <>
          <p className="field-hint" style={{ marginBottom: 12 }}>{whole ? (lang === 'en' && m.means ? <span className="ops-text">{m.means}</span> : o.refundAll) : o.refundPart}</p>
          {whole && lang === 'ar' ? [...(m.means ?? '').matchAll(/Not refunded with it: order (\S+),/g)].map((x) => <p key={x[1]} className="alert alert-warn">{fill(o.refundMore, { id: x[1]! })}</p>) : null}
          <Sure lang={lang} confirmLabel={o.refundConfirm} go={o.refundGo} danger busy={busy} off={!halalas || halalas > m.most} onGo={async (b) => {
            let done = '';
            const ok = await ask(async () => {
              const r = await call<{ amountHalalas: number; ended: boolean; keptUntil: number | null }>(path, { ...b, halalas });
              done = r.ended ? fill(o.refundEnded, { amount: fmtSar(r.amountHalalas, lang), date: fmtDate(r.keptUntil, lang) }) : fill(o.refundDone, { amount: fmtSar(r.amountHalalas, lang) });
              setM({ ...m, can: 'none' }); onChanged();
              return done;
            });
            return ok;
          }}>
            <Field label={o.refundAmount}>{(id) => <input id={id} dir="ltr" type="number" min={0.01} max={m.most / 100} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
          </Sure>
        </>
      )}
    </div>
  );
}

interface Suspect { accountId: string; email: string | null; declined: number; lastAt: number; blocked: boolean }
export function Suspects({ lang, call, openCustomer }: { lang: Lang; call: Call; openCustomer: (id: string) => void }) {
  const o = OPS[lang];
  const [rows, setRows] = useState<Suspect[]>([]);
  useEffect(() => { void call<{ items: Suspect[] }>('/v1/admin/payments/suspects').then((r) => setRows(r.items), () => undefined); }, [call]);
  if (!rows.length) return null;
  return (
    <div className="panel-card">
      <div className="panel-card-head"><div><h2>{o.suspects}</h2><p className="field-hint" style={{ marginTop: 4 }}>{o.suspectsLead}</p></div></div>
      <Table lang={lang} head={[o.customer, o.declined, o.lastTry]}>{rows.map((r) => <tr key={r.accountId}><td><OpenLink id={r.accountId} text={r.email ?? r.accountId} open={openCustomer} />{r.blocked ? <> <Pill text={o.blockedNow} tone="danger" /></> : null}</td><td>{num(r.declined)}</td><td>{fmtDateTime(r.lastAt, lang)}</td></tr>)}</Table>
    </div>
  );
}
