'use client';
import { useCallback, useEffect, useState } from 'react';
import { Item, OpenLink, Pill, Table, Top, type CustomerDetail, type PaymentRow, type TeamDetail } from '../AdminRecords';
import { ADMIN, fill, purposeText } from '@/lib/adminWords';
import { fmtDate, fmtDateTime, fmtSar } from '@/lib/api';
import { DELETE_WAIT_DAYS, smallest, type Call, type FormState, type RecordLine } from '@/lib/ops';
import { kindTab, OPS, statusText } from '@/lib/opsWords';
import { num, type Lang } from '@/lib/strings';
import { CodeField, Field, Say, useAsk, type Desk } from './Records';

/**
 * An act that isn't taken lightly: why, the thing's own name typed again, a new code from the authenticator. Each is left
 * out where the server doesn't ask for it (no `confirmLabel`, `reason={false}`, `code={false}`); what wasn't asked is sent
 * empty. What came of it is the caller's to say, just after this.
 */
export function Sure({ lang, confirmLabel, reason: asksReason = true, reasonLabel, code: asksCode = true, danger, go, busy, off, children, onGo }: {
  lang: Lang; confirmLabel?: string; reason?: boolean; reasonLabel?: string; code?: boolean; danger?: boolean; go: string; busy: boolean; off?: boolean; children?: React.ReactNode;
  onGo: (b: { reason: string; confirm: string; code: string }) => Promise<boolean>;
}) {
  const o = OPS[lang];
  const [reason, setReason] = useState(''), [confirm, setConfirm] = useState(''), [code, setCode] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); void onGo({ reason, confirm, code }).then((ok) => { setCode(''); if (ok) { setReason(''); setConfirm(''); } }); }}>
      <div className="panel-grid-2">
        {children}
        {asksReason ? <Field label={reasonLabel ?? o.reason}>{(id) => <input id={id} dir="auto" required minLength={3} maxLength={500} autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)} />}</Field> : null}
        {confirmLabel ? <Field label={confirmLabel}>{(id) => <input id={id} dir="auto" required autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field> : null}
        {asksCode ? <CodeField lang={lang} value={code} set={setCode} /> : null}
      </div>
      <button type="submit" className={`button button-sm${danger ? ' button-danger' : ''}`} disabled={busy || off}>{go}</button>
    </form>
  );
}

/** the server's refusals that mean something of their own here, in the operator's words */
const inOurWords = (words: Record<string, string>) => (e: unknown): never => {
  const { code } = e as { code?: string };
  throw code && Object.hasOwn(words, code) ? new Error(words[code]) : e;
};

/** delete the account for someone who wrote to support, or call that off while it waits (labib/server/src/services/deletion.ts) */
function Deletion({ desk, person, onChanged }: { desk: Desk; person: CustomerDetail; onChanged: () => void }) {
  const { lang, call } = desk, o = OPS[lang];
  const { busy, said, ask } = useAsk(lang);
  const path = `/v1/admin/customers/${encodeURIComponent(person.line.id)}/delete`;
  const due: { deleteAt: number; started?: boolean } | null | undefined = person.deletion;
  return (
    <>
      {due ? (
        <section className="part-box">
          <h3 className="part">{o.deleteTitle}</h3>
          <p className="alert alert-warn">{fill(due.started ? o.deleteStarted : o.deleteDue, { date: fmtDate(due.deleteAt, lang) })}</p>
          {due.started ? null : (
            <>
              <p className="field-hint" style={{ marginBottom: 12 }}>{o.undoLead}</p>
              <Sure lang={lang} code={false} go={o.undoGo} busy={busy} onGo={(b) => ask(async () => { await call(`${path}/undo`, { reason: b.reason }).catch(inOurWords({ conflict: o.undoLate })); onChanged(); return o.undoDone; })} />
            </>
          )}
        </section>
      ) : (
        <details className="part-box ops-act">
          <summary>{o.deleteTitle}</summary>
          <p className="field-hint">{o.deleteLead}</p>
          <ul className="ops-effects">{[o.deleteNow, fill(o.deleteWait, { days: num(DELETE_WAIT_DAYS), date: fmtDate(Date.now() + DELETE_WAIT_DAYS * 86_400_000, lang) }), o.deleteThen, o.deleteKept].map((x) => <li key={x}>{x}</li>)}</ul>
          <Sure lang={lang} confirmLabel={o.confirmEmail} reasonLabel={o.deleteReason} go={o.deleteGo} danger busy={busy} onGo={(b) => ask(async () => {
            const r = await call<{ deletion: { deleteAt: number } }>(path, b).catch(inOurWords({ last_admin: o.deleteLastAdmin, conflict: o.deleteStaff }));
            onChanged();
            return fill(o.deleteDone, { date: fmtDate(r.deletion.deleteAt, lang) });
          })} />
        </details>
      )}
      <Say said={said} />
    </>
  );
}

/** the customer's own file, their complaints, and what the owner can put right for them */
export function CustomerDesk({ desk, person, canCompensate, canEmail, canDelete, openRecord, newRecord, onChanged }: {
  desk: Desk; person: CustomerDetail; canCompensate: boolean; canEmail: boolean; canDelete: boolean;
  openRecord: (kind: string, id: string) => void; newRecord: (kind: string, draft: FormState) => void; onChanged: () => void;
}) {
  const { lang, call } = desk, o = OPS[lang];
  const { id, email, plan } = person.line;
  const [rows, setRows] = useState<RecordLine[] | null>(null);
  const [days, setDays] = useState('7');
  const [to, setTo] = useState('');
  const kept = useAsk(lang), given = useAsk(lang), moved = useAsk(lang);
  const readKept = kept.ask;
  useEffect(() => {
    // everything kept about them that this role reads, newest first
    const kinds = Object.keys(desk.kinds).filter((k) => desk.kinds[k]!.person);
    void readKept(async () => {
      const all = await Promise.all(kinds.map((k) => call<{ rows: RecordLine[] }>(`/v1/admin/ops/kind/${k}?show=all&account=${encodeURIComponent(id)}`).then((r) => r.rows)));
      setRows(all.flat().sort((a, b) => b.updatedAt - a.updatedAt));
    });
  }, [call, desk.kinds, id, readKept]);
  const file = rows?.find((r) => r.kind === 'profile'), others = rows?.filter((r) => r.kind !== 'profile') ?? [];
  const tags = Array.isArray(file?.data.tags) ? (file.data.tags as string[]) : [];
  return (
    <>
      {desk.kinds.profile ? (
        <section>
          <h3 className="part">{o.file}</h3>
          <p className="field-hint" style={{ marginBottom: 10 }}>{o.fileHint}</p>
          <Say said={kept.said} />
          {file ? <div style={{ marginBottom: 10 }}>{tags.map((t) => <span key={t} style={{ marginInlineEnd: 6 }}><Pill text={t} tone="neutral" /></span>)}{file.dueAt ? <Pill text={fmtDate(file.dueAt, lang)} tone={file.late ? 'danger' : 'neutral'} /> : null}{typeof file.data.about === 'string' ? <p className="ops-text" dir="auto">{file.data.about}</p> : null}</div> : null}
          <div className="ops-buttons">
            {file ? <button type="button" className="button button-outline button-sm" onClick={() => openRecord('profile', file.id)}>{o.openFile}</button> : desk.writes.includes('profile') && rows ? <button type="button" className="button button-outline button-sm" onClick={() => newRecord('profile', { title: email, accountId: id })}>{o.makeFile}</button> : null}
            {desk.writes.includes('ticket') ? <button type="button" className="button button-outline button-sm" onClick={() => newRecord('ticket', { accountId: id })}>{o.newTicket}</button> : null}
          </div>
          {others.length ? <div style={{ marginTop: 14 }}><Table lang={lang} head={[o.number, o.section, o.title, o.status, o.updated]}>{others.map((r) => <tr key={r.id}><td className="mono">{r.ref}</td><td>{kindTab(r.kind, lang)}</td><td className="ops-title"><OpenLink id={r.id} text={r.title} open={() => openRecord(r.kind, r.id)} /></td><td><Pill text={statusText(r.kind, r.status, lang)} tone={r.late ? 'danger' : r.closedAt ? 'ok' : 'warn'} /></td><td>{fmtDate(r.updatedAt, lang)}</td></tr>)}</Table></div> : null}
        </section>
      ) : null}
      {canCompensate && plan && !plan.free ? (
        <details className="part-box ops-act">
          <summary>{o.daysTitle}</summary>
          <p className="field-hint">{o.daysLead}</p>
          <Sure lang={lang} confirmLabel={o.confirmEmail} go={o.daysGo} busy={given.busy} onGo={(b) => given.ask(async () => { const r = await call<{ nextChargeAt?: number; periodEnd?: number }>(`/v1/admin/customers/${encodeURIComponent(id)}/days`, { ...b, days: Number(days) }); onChanged(); return fill(o.daysDone, { date: fmtDate(r.periodEnd ?? r.nextChargeAt, lang) }); })}>
            <Field label={o.days}>{(field) => <input id={field} dir="ltr" type="number" min={1} max={90} required value={days} onChange={(e) => setDays(e.target.value)} />}</Field>
          </Sure>
          <Say said={given.said} />
        </details>
      ) : null}
      {canEmail ? (
        <details className="part-box ops-act">
          <summary>{o.emailTitle}</summary>
          <p className="field-hint">{o.emailLead}</p>
          <Sure lang={lang} confirmLabel={o.confirmEmail} go={o.emailGo} busy={moved.busy} onGo={(b) => moved.ask(async () => { const r = await call<{ sentTo: string }>(`/v1/admin/customers/${encodeURIComponent(id)}/email`, { ...b, email: to }); return fill(o.emailDone, { email: r.sentTo }); })}>
            <Field label={o.emailNew}>{(field) => <input id={field} dir="ltr" type="email" required maxLength={254} autoComplete="off" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
          </Sure>
          <Say said={moved.said} />
        </details>
      ) : null}
      {canDelete ? <Deletion desk={desk} person={person} onChanged={onChanged} /> : null}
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
      <Sure lang={lang} confirmLabel={o.adminConfirm} go={o.adminGo} danger busy={busy} onGo={(b) => ask(async () => { await call(`/v1/admin/teams/${encodeURIComponent(d.team.id)}/admin`, { ...b, memberId: to, instead: instead || null }); onChanged(); return o.saved; })}>
        <Field label={o.adminNew}>{(id) => <select id={id} required value={to} onChange={(e) => setTo(e.target.value)}><option value="">{o.choose}</option>{members.map((m) => <option key={m.accountId} value={m.accountId}>{m.email || m.accountId}</option>)}</select>}</Field>
        <Field label={o.adminOld}>{(id) => <select id={id} value={instead} onChange={(e) => setInstead(e.target.value)}><option value="">{o.adminKeep}</option>{admins.map((m) => <option key={m.accountId} value={m.accountId}>{m.email || m.accountId}</option>)}</select>}</Field>
      </Sure>
      <Say said={said} />
    </details>
  );
}

interface Means { can: 'all' | 'part' | 'none' | 'asked'; most: number; /** what it does, in the server's English; the orders it leaves out are named in it */ means: string | null; mayRefund: boolean; /** what went back already, and when */ refunded: { halalas: number; at: number } | null }
/** one payment given back, whole or in part: what that does is said before it is done, and what is left after */
export function RefundPage({ lang, call, p, onBack, onChanged }: { lang: Lang; call: Call; p: PaymentRow; onBack: () => void; onChanged: () => void }) {
  const o = OPS[lang], c = ADMIN[lang];
  const [m, setM] = useState<Means | null>(null);
  const [amount, setAmount] = useState('');
  /** that the rest can't go back to the card after this, ticked */
  const [once, setOnce] = useState(false);
  /** the plan ended with this refund: the day its files are kept until */
  const [keptUntil, setKeptUntil] = useState<number | null>(null);
  const { busy, said, ask } = useAsk(lang);
  const path = `/v1/admin/payments/${encodeURIComponent(p.id)}/refund`;
  const read = useCallback(() => ask(async () => { const x = await call<Means>(path); setM(x); setAmount(String(x.most / 100)); }), [ask, call, path]);
  useEffect(() => { void read(); }, [read]);
  const typed = smallest(amount);
  const halalas = m && typed && typed <= m.most ? typed : null;
  const part = !!halalas && halalas < m!.most;
  const back = m?.refunded;
  return (
    <div className="panel-card">
      <Top back={o.back} onBack={onBack} title={o.refundTitle} sub={p.id} />
      <div className="spec-list" style={{ marginBottom: 16 }}>
        <Item k={c.customerEmail}><bdi>{p.email ?? '—'}</bdi></Item><Item k={c.date}>{fmtDateTime(p.at, lang)}</Item><Item k={c.amount}>{fmtSar(p.amount, lang)}</Item>
      </div>
      <div aria-live="polite">
        {back ? (
          <div className="alert alert-ok">
            <p>{fill(o.refundWas, { amount: fmtSar(back.halalas, lang), date: fmtDate(back.at, lang) })}</p>
            {keptUntil ? <p>{fill(o.refundEnded, { date: fmtDate(keptUntil, lang) })}</p> : null}
            {back.halalas < p.amount ? <p>{fill(o.refundRest, { amount: fmtSar(p.amount - back.halalas, lang) })}</p> : null}
          </div>
        ) : null}
      </div>
      {!m ? (busy ? <p className="field-hint">{o.loading}</p> : null) : back ? null : m.can === 'none' ? <p className="field-hint">{o.refundNot}</p> : m.can === 'asked' ? <p className="alert alert-warn">{o.refundAsked}</p> : !m.mayRefund ? <p className="field-hint">{c.viewOnly}</p> : (
        <>
          <p className="field-hint" style={{ marginBottom: 12 }}>{part ? o.refundPart : halalas ? (lang === 'en' && m.means ? <span className="ops-text">{m.means}</span> : o.refundAll) : null}</p>
          {halalas && !part && lang === 'ar' ? [...(m.means ?? '').matchAll(/Not refunded with it: order (\S+),/g)].map((x) => <p key={x[1]} className="alert alert-warn">{fill(o.refundMore, { id: x[1]! })}</p>) : null}
          <Sure lang={lang} confirmLabel={o.refundConfirm} go={o.refundGo} danger busy={busy} off={!halalas || (part && !once)} onGo={(b) => ask(async () => {
            const r = await call<{ amountHalalas: number; ended: boolean; keptUntil: number | null }>(path, { ...b, halalas, ...(part ? { once: true } : {}) });
            setKeptUntil(r.ended ? r.keptUntil : null);
            setM({ ...m, can: 'none', refunded: { halalas: r.amountHalalas, at: Date.now() } });
            onChanged();
          })}>
            {/* another amount leaves another rest behind: it is ticked again */}
            <Field label={o.refundAmount}>{(id) => <input id={id} dir="ltr" type="number" min={0.01} max={m.most / 100} step="0.01" required value={amount} onChange={(e) => { setAmount(e.target.value); setOnce(false); }} />}</Field>
            {halalas ? <div className="spec-list ops-wide" style={{ marginBlock: 0 }}><Item k={o.goesBack}>{fmtSar(halalas, lang)}</Item><Item k={o.stays}>{fmtSar(m.most - halalas, lang)}</Item></div> : null}
            {part ? (
              <div className="alert alert-warn ops-wide" style={{ marginBlockEnd: 0 }}>
                <p style={{ marginBlockEnd: 8 }}>{fill(o.refundOnceNote, { amount: fmtSar(m.most - halalas, lang) })}</p>
                <label className="check" style={{ marginBlockEnd: 0 }}><input type="checkbox" required checked={once} onChange={(e) => setOnce(e.target.checked)} />{o.refundOnceTick}</label>
              </div>
            ) : null}
          </Sure>
        </>
      )}
      <Say said={said} />
    </div>
  );
}

/** a payment that was taken and not delivered, once an operator has done by hand what it was for */
export function SettlePayment({ lang, call, p, onBack, onChanged }: { lang: Lang; call: Call; p: PaymentRow; onBack: () => void; onChanged: () => void }) {
  const o = OPS[lang], c = ADMIN[lang];
  const [done, setDone] = useState(false);
  const { busy, said, ask } = useAsk(lang);
  return (
    <div className="panel-card">
      <Top back={o.back} onBack={onBack} title={o.settleTitle} sub={p.id} />
      <div className="spec-list" style={{ marginBottom: 16 }}>
        <Item k={c.customerEmail}><bdi>{p.email ?? '—'}</bdi></Item><Item k={c.date}>{fmtDateTime(p.at, lang)}</Item><Item k={c.purpose}>{purposeText(p.purpose, lang)}</Item><Item k={c.amount}>{fmtSar(p.amount, lang)}</Item>
      </div>
      {done ? null : (
        <>
          <p className="field-hint" style={{ marginBottom: 12 }}>{o.settleLead}</p>
          <Sure lang={lang} reasonLabel={o.settleReason} code={false} go={o.settleGo} busy={busy} onGo={(b) => ask(async () => {
            await call(`/v1/admin/payments/${encodeURIComponent(p.id)}/settled`, { reason: b.reason });
            setDone(true);
            onChanged();
            return o.settleDone;
          })} />
        </>
      )}
      <Say said={said} />
    </div>
  );
}

interface Suspect { accountId: string; email: string | null; declined: number; lastAt: number; blocked: boolean }
export function Suspects({ lang, call, openCustomer }: { lang: Lang; call: Call; openCustomer: (id: string) => void }) {
  const o = OPS[lang];
  const [rows, setRows] = useState<Suspect[]>([]);
  const { said, ask } = useAsk(lang);
  useEffect(() => { void ask(async () => { setRows((await call<{ items: Suspect[] }>('/v1/admin/payments/suspects')).items); }); }, [ask, call]);
  if (!rows.length && !said) return null;
  return (
    <div className="panel-card">
      <div className="panel-card-head"><div><h2>{o.suspects}</h2><p className="field-hint" style={{ marginTop: 4 }}>{o.suspectsLead}</p></div></div>
      <Say said={said} />
      {rows.length ? <Table lang={lang} head={[o.customer, o.declined, o.lastTry]}>{rows.map((r) => <tr key={r.accountId}><td><OpenLink id={r.accountId} text={r.email ?? r.accountId} open={openCustomer} />{r.blocked ? <> <Pill text={o.blockedNow} tone="danger" /></> : null}</td><td>{num(r.declined)}</td><td>{fmtDateTime(r.lastAt, lang)}</td></tr>)}</Table> : null}
    </div>
  );
}
