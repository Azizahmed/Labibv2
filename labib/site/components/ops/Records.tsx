'use client';
import { useCallback, useEffect, useId, useState } from 'react';
import { Item, OpenLink, Pill, Table, Top } from '../AdminRecords';
import { adminErrorText, fill } from '@/lib/adminWords';
import { fmtDate, fmtDateTime, fmtSar } from '@/lib/api';
import { bodyOf, formOf, withTime, type Call, type FieldDef, type FormState, type KindDef, type RecordEvent, type RecordLine, type RecordPageData } from '@/lib/ops';
import { amountText, dueText, fieldText, kindOne, kindTab, OPS, optionText, statusText, titleText } from '@/lib/opsWords';
import type { Lang } from '@/lib/strings';

/** What every part of the operations sections is given: who asks, in which language, and the way to a customer's page. */
export interface Desk { lang: Lang; call: Call; kinds: Record<string, KindDef>; writes: string[]; staff: string[]; openCustomer: (id: string) => void }
export type Said = { ok: boolean; text: string } | null;

/** one thing asked of the server at a time, and what came of it said beside where it was asked */
export function useAsk(lang: Lang): { busy: boolean; said: Said; say: (s: Said) => void; ask: (fn: () => Promise<string | void>) => Promise<boolean> } {
  const [busy, setBusy] = useState(false);
  const [said, say] = useState<Said>(null);
  const ask = useCallback(async (fn: () => Promise<string | void>): Promise<boolean> => {
    setBusy(true); say(null);
    try { const text = await fn(); if (text) say({ ok: true, text }); return true; } catch (e) { say({ ok: false, text: adminErrorText(e, lang) }); return false; } finally { setBusy(false); }
  }, [lang]);
  return { busy, said, say, ask };
}
export const Say = ({ said }: { said: Said }) => <div aria-live="polite">{said ? <div className={`alert ${said.ok ? 'alert-ok' : 'alert-err'}`}><bdi>{said.text}</bdi></div> : null}</div>;

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint ? <span className="field-hint">{hint}</span> : null}</div>;
}
/** the line every serious act needs: the authenticator's code now, good once */
export function CodeField({ lang, value, set }: { lang: Lang; value: string; set: (v: string) => void }) {
  const o = OPS[lang];
  return <Field label={o.code} hint={o.codeHint}>{(id) => <input id={id} dir="ltr" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={value} onChange={(e) => set(e.target.value)} />}</Field>;
}
export function CopyButton({ lang, text, label }: { lang: Lang; text: string; label?: string }) {
  const o = OPS[lang];
  const [done, setDone] = useState(false);
  return <button type="button" className="button button-outline button-sm" onClick={() => void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); }, () => undefined)}>{done ? o.copied : label ?? o.copy}</button>;
}

const tone = (def: KindDef | undefined, r: RecordLine): string => (r.late ? 'danger' : def?.over.includes(r.status) || r.status === 'shown' || r.status === 'approved' ? 'ok' : r.status === def?.statuses[0] ? 'warn' : 'neutral');
/** an amount in what it was written in */
export function money(r: Pick<RecordLine, 'amount' | 'data'>, lang: Lang): string {
  if (r.amount === null) return '—';
  return r.data.currency === 'USD' ? `$${(r.amount / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : fmtSar(r.amount, lang);
}

/** a kind's records: the list, one to read and write in, or a new one */
export function RecordsSection({ desk, kind, start, onChanged, children }: { desk: Desk; kind: string; /** open one at once (from the first page), or a new one with this already in it */ start?: { id?: string; draft?: FormState } | null; onChanged: () => void; children?: React.ReactNode }) {
  const { lang, call } = desk, o = OPS[lang], def = desk.kinds[kind];
  const [show, setShow] = useState<'open' | 'over' | 'all'>('open');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [list, setList] = useState<{ rows: RecordLine[]; more: boolean } | null>(null);
  const [at, setAt] = useState<string | null>(start?.id ?? null);
  const [adding, setAdding] = useState<FormState | true | null>(start?.draft ?? null);
  const { busy, said, ask } = useAsk(lang);
  const read = useCallback(() => ask(async () => { setList(await call(`/v1/admin/ops/kind/${kind}?show=${show}&q=${encodeURIComponent(q)}`)); }), [ask, call, kind, show, q]);
  useEffect(() => { if (!at) void read(); }, [read, at]);
  if (!def) return null;
  const writes = desk.writes.includes(kind), hasEnd = def.over.length > 0;

  if (at) return <RecordPage key={at} desk={desk} id={at} onBack={() => setAt(null)} onChanged={onChanged} />;
  if (adding) {
    return (
      <div className="panel-card">
        <Top back={o.back} onBack={() => setAdding(null)} title={kindOne(kind, lang)} sub={o.add} />
        <Say said={said} />
        <RecordForm desk={desk} kind={kind} start={adding === true ? undefined : adding} busy={busy} onCancel={() => setAdding(null)} onSave={(body) => void ask(async () => {
          const made = await call<RecordPageData>(`/v1/admin/ops/kind/${kind}`, body);
          setAdding(null); setAt(made.record.id); onChanged();
        })} />
      </div>
    );
  }
  const withPerson = !!def.person, withDue = !!def.due, withMoney = !!def.money;
  return (
    <>
      <div className="panel-card">
        <div className="panel-card-head">
          <h2>{kindTab(kind, lang)}</h2>
          {writes && kind !== 'profile' ? <button type="button" className="button button-sm" onClick={() => setAdding(true)}>{o.add}</button> : null}
        </div>
        {kind === 'policy' && writes ? <Policies desk={desk} onDone={() => { void read(); onChanged(); }} /> : null}
        <form role="search" className="search" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); }}>
          <div className="field"><input aria-label={o.search} dir="auto" placeholder={o.search} value={typed} onChange={(e) => setTyped(e.target.value)} /></div>
          {hasEnd ? <select className="ops-show" aria-label={o.status} value={show} onChange={(e) => setShow(e.target.value as typeof show)}><option value="open">{o.showOpen}</option><option value="over">{o.showOver}</option><option value="all">{o.showAll}</option></select> : null}
          <button type="submit" className="button" disabled={busy}>{o.searchBtn}</button>
        </form>
        <Say said={said} />
        {!list ? (busy ? <p className="field-hint">{o.loading}</p> : null) : (
          <Table lang={lang} empty={q ? o.noMatch : o.empty} head={[o.number, titleText(kind, lang), ...(withPerson ? [o.customer] : []), o.status, ...(withDue ? [dueText(kind, lang)] : []), ...(withMoney ? [o.amount] : []), o.updated]}>
            {list.rows.map((r) => (
              <tr key={r.id}>
                <td className="mono">{r.ref}</td>
                <td className="ops-title"><OpenLink id={r.id} text={r.title} open={setAt} />{r.data.priority === 'urgent' ? <> <Pill text={optionText('priority', 'urgent', lang)} tone="danger" /></> : null}{r.assignee ? <span className="sub"><bdi>{r.assignee}</bdi></span> : null}</td>
                {withPerson ? <td>{r.accountId && r.email ? <OpenLink id={r.accountId} text={r.email} open={desk.openCustomer} /> : <bdi>{r.email ?? '—'}</bdi>}</td> : null}
                <td><Pill text={statusText(kind, r.status, lang)} tone={tone(def, r)} /></td>
                {withDue ? <td>{fmtDate(r.dueAt, lang)}{r.late ? <> <Pill text={o.late} tone="danger" /></> : null}</td> : null}
                {withMoney ? <td><strong>{money(r, lang)}</strong></td> : null}
                <td>{fmtDate(r.updatedAt, lang)}</td>
              </tr>
            ))}
          </Table>
        )}
        {list?.more ? <p className="field-hint" style={{ marginTop: 10 }}>{o.more}</p> : null}
      </div>
      {children}
    </>
  );
}

function Policies({ desk, onDone }: { desk: Desk; onDone: () => void }) {
  const { lang, call } = desk, o = OPS[lang];
  const { busy, said, ask } = useAsk(lang);
  return (
    <div style={{ marginBlockEnd: 16 }}>
      <p className="field-hint">{o.policiesHint}</p>
      <button type="button" className="button button-outline button-sm" style={{ marginBlock: 8 }} disabled={busy} onClick={() => void ask(async () => { const r = await call<{ added: number }>('/v1/admin/ops/policies', { lang }); onDone(); return fill(o.policiesAdded, { n: r.added }); })}>{o.policies}</button>
      <Say said={said} />
    </div>
  );
}

function OneField({ lang, kind, name, def, value, set }: { lang: Lang; kind: string; name: string; def: FieldDef; value: string | boolean; set: (v: string | boolean) => void }) {
  const label = fieldText(kind, name, lang), o = OPS[lang];
  if (def.type === 'bool') return <label className="check ops-wide"><input type="checkbox" checked={value === true} onChange={(e) => set(e.target.checked)} />{label}</label>;
  const v = String(value), on = (e: { target: { value: string } }) => set(e.target.value);
  const long = def.type === 'long';
  const ltr = ['url', 'email', 'phone', 'number', 'slug'].includes(def.type) || name === 'orderId' || name === 'server' || /En$/.test(name);
  return (
    <div className={long ? 'ops-wide' : undefined}>
      <Field label={label}>{(id) => (
        long ? <textarea id={id} dir={ltr ? 'ltr' : 'auto'} rows={name === 'app' ? 3 : 6} maxLength={20_000} required={def.required} value={v} onChange={on} />
          : def.type === 'choice' ? <select id={id} required={def.required} value={v} onChange={on}>{def.required ? null : <option value="">{o.choose}</option>}{def.options!.map((x) => <option key={x} value={x}>{optionText(name, x, lang)}</option>)}</select>
            : <input id={id} dir={ltr ? 'ltr' : 'auto'} type={def.type === 'date' ? (withTime(name) ? 'datetime-local' : 'date') : def.type === 'number' ? 'number' : def.type === 'url' ? 'url' : def.type === 'email' ? 'email' : def.type === 'phone' ? 'tel' : 'text'} min={def.type === 'number' ? 0 : undefined} step={def.type === 'number' ? 1 : undefined} maxLength={300} autoComplete="off" required={def.required} value={v} onChange={on} />
      )}</Field>
    </div>
  );
}

/** the form of a record, made from what the server says its kind has */
export function RecordForm({ desk, kind, record, start, busy, onSave, onCancel }: { desk: Desk; kind: string; record?: RecordLine; start?: FormState; busy: boolean; onSave: (body: Record<string, unknown>) => void; onCancel?: () => void }) {
  const { lang } = desk, o = OPS[lang], def = desk.kinds[kind]!;
  const [s, setS] = useState<FormState>(() => ({ ...formOf(def, record), ...start }));
  const put = (k: string) => (v: string | boolean) => setS((p) => ({ ...p, [k]: v }));
  const text = (k: string) => ({ value: String(s[k] ?? ''), onChange: (e: { target: { value: string } }) => put(k)(e.target.value) });
  const names = Object.keys(def.fields);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave({ ...bodyOf(def, s, record), ...(start?.accountId ? { accountId: start.accountId } : {}) }); }}>
      <div className="panel-grid-2">
        <div className="ops-wide"><Field label={titleText(kind, lang)}>{(id) => <input id={id} dir="auto" required maxLength={200} autoComplete="off" {...text('title')} />}</Field></div>
        {def.person && !record?.accountId && !start?.accountId ? <Field label={o.customerEmail}>{(id) => <input id={id} dir="ltr" type="email" maxLength={254} autoComplete="off" {...text('email')} />}</Field> : null}
        {/* a notice's status changes by being sent */}
        {def.statuses.length > 1 && kind !== 'notice' ? <Field label={o.status}>{(id) => <select id={id} {...text('status')}>{def.statuses.map((x) => <option key={x} value={x}>{statusText(kind, x, lang)}</option>)}</select>}</Field> : null}
        {def.money ? <Field label={amountText(kind, lang)}>{(id) => <input id={id} dir="ltr" type="number" min={0} step="0.01" {...text('amount')} />}</Field> : null}
        {def.due ? <Field label={dueText(kind, lang)}>{(id) => <input id={id} dir="ltr" type="date" {...text('due')} />}</Field> : null}
        {desk.staff.length > 1 && !['article', 'reply', 'code', 'notice', 'policy'].includes(kind) ? <Field label={o.assignee}>{(id) => <select id={id} {...text('assignee')}><option value="">{o.nobody}</option>{desk.staff.map((x) => <option key={x} value={x}>{x}</option>)}</select>}</Field> : null}
        {names.map((n) => <OneField key={n} lang={lang} kind={kind} name={n} def={def.fields[n]!} value={s[`f.${n}`] ?? ''} set={put(`f.${n}`)} />)}
      </div>
      <div className="ops-buttons">
        <button type="submit" className="button button-sm" disabled={busy}>{o.save}</button>
        {onCancel ? <button type="button" className="button button-outline button-sm" onClick={onCancel}>{o.cancel}</button> : null}
      </div>
    </form>
  );
}

/** a complaint as text, for the owner's own Labib agent to suggest an answer from: what the customer wrote, never who they are */
export function ticketForAgent(d: RecordPageData, lang: Lang): string {
  const o = OPS[lang], r = d.record;
  const said = [...(typeof r.data.body === 'string' ? [`${o.evIn}: ${r.data.body}`] : []), ...d.events.filter((e) => e.kind === 'in' || e.kind === 'out').map((e) => `${e.kind === 'in' ? o.evIn : o.evOut}: ${e.text}`)];
  return [o.agentAsk, '', `${r.ref}: ${r.title}`, ...said].join('\n');
}

export function RecordPage({ desk, id, onBack, onChanged }: { desk: Desk; id: string; onBack: () => void; onChanged: () => void }) {
  const { lang, call } = desk, o = OPS[lang];
  const [d, setD] = useState<RecordPageData | null>(null);
  const { busy, said, ask } = useAsk(lang);
  const path = `/v1/admin/ops/record/${encodeURIComponent(id)}`;
  useEffect(() => { void ask(async () => { setD(await call(path)); }); }, [ask, call, path]);
  if (!d) return <div className="panel-card"><Say said={said} />{busy ? <p className="field-hint">{o.loading}</p> : <button type="button" className="button button-outline button-sm" onClick={onBack}>{o.back}</button>}</div>;
  const r = d.record, def = desk.kinds[r.kind]!;
  const send = (to: string, body: unknown, text: string) => ask(async () => { setD(await call(`${path}${to}`, body)); onChanged(); return text; });
  const answers = r.kind === 'ticket' || r.kind === 'privacy';
  return (
    <div className="panel-card">
      <Top back={o.back} onBack={onBack} title={r.title} sub={`${r.ref} · ${kindOne(r.kind, lang)}`} />
      <Say said={said} />
      <div className="spec-list">
        <Item k={o.status}><Pill text={statusText(r.kind, r.status, lang)} tone={tone(def, r)} /></Item>
        {def.person ? <Item k={o.customer}>{r.accountId && r.email ? <OpenLink id={r.accountId} text={r.email} open={desk.openCustomer} /> : <bdi>{r.email ?? '—'}</bdi>}</Item> : null}
        {r.dueAt ? <Item k={dueText(r.kind, lang)}>{fmtDateTime(r.dueAt, lang)}{r.late ? <> <Pill text={o.late} tone="danger" /></> : null}</Item> : null}
        {r.amount !== null ? <Item k={o.amount}>{money(r, lang)}</Item> : null}
        {typeof r.data.url === 'string' ? <Item k={fieldText(r.kind, 'url', lang)}><a className="link-btn" href={r.data.url} target="_blank" rel="noopener noreferrer"><bdi dir="ltr">{r.data.url}</bdi></a></Item> : null}
      </div>
      {typeof r.data.body === 'string' && r.kind === 'ticket' ? <blockquote className="ops-said" dir="auto">{r.data.body}</blockquote> : null}
      {answers && d.canWrite ? <Reply desk={desk} d={d} busy={busy} send={send} /> : null}
      {r.kind === 'dispute' ? <Evidence desk={desk} path={path} /> : null}
      {r.kind === 'notice' ? <SendNotice desk={desk} r={r} path={path} canWrite={d.canWrite} onSent={() => void ask(async () => { setD(await call(path)); onChanged(); })} /> : null}
      {r.kind === 'cost' && r.dueAt && r.data.every !== 'once' && d.canWrite ? <div className="ops-buttons"><button type="button" className="button button-sm" disabled={busy} onClick={() => void send('/renewed', {}, o.saved)}>{o.renewed}</button></div> : null}
      <section>
        <h3 className="part">{o.details}</h3>
        {/* what was sent to customers stays as they got it */}
        {d.canWrite && !(r.kind === 'notice' && r.status !== 'draft') ? <RecordForm key={r.updatedAt} desk={desk} kind={r.kind} record={r} busy={busy} onSave={(body) => void send('', body, o.saved)} /> : (
          <div className="spec-list">{Object.entries(def.fields).filter(([k]) => r.data[k] != null).map(([k, f]) => <Item key={k} k={fieldText(r.kind, k, lang)}><span className="ops-text" dir="auto">{shown(k, f, r.data[k], lang)}</span></Item>)}</div>
        )}
      </section>
      <section>
        <h3 className="part">{o.story}</h3>
        {d.events.length === 0 ? <p className="field-hint">{o.empty}</p> : <ol className="ops-story">{d.events.map((e) => <Event key={e.id} lang={lang} kind={r.kind} e={e} />)}</ol>}
        {d.canWrite ? <Notes lang={lang} busy={busy} withSaid={!!def.person} send={(kind, text) => send('/note', { kind, text }, o.saved)} /> : null}
      </section>
    </div>
  );
}

const shown = (name: string, f: FieldDef, v: unknown, lang: Lang): string => (f.type === 'choice' ? optionText(name, String(v), lang) : f.type === 'date' ? (withTime(name) ? fmtDateTime(v as number, lang) : fmtDate(v as number, lang)) : f.type === 'bool' ? (v ? '✓' : '—') : Array.isArray(v) ? v.join('، ') : String(v));

function Event({ lang, kind, e }: { lang: Lang; kind: string; e: RecordEvent }) {
  const o = OPS[lang];
  const names = { in: o.evIn, out: o.evOut, note: o.evNote, change: o.evChange }, by = e.by === 'customer' ? o.bySelf : e.by === 'labib' ? o.byLabib : e.by;
  const status = Array.isArray(e.data?.status) ? (e.data.status as [string, string]) : null, fields = Array.isArray(e.data?.fields) ? (e.data.fields as string[]) : [];
  const due = Array.isArray(e.data?.dueAt) ? (e.data.dueAt as (number | null)[]) : null, to = Array.isArray(e.data?.assignee) ? (e.data.assignee as (string | null)[]) : null;
  const changes = [
    ...(status ? [fill(o.to, { from: statusText(kind, status[0], lang), to: statusText(kind, status[1], lang) })] : []), ...(due ? [`${dueText(kind, lang)}: ${due[1] ? fmtDate(due[1], lang) : o.none}`] : []), ...(to ? [`${o.assignee}: ${to[1] ?? o.nobody}`] : []),
    ...(fields.length || e.data?.title || e.data?.amount ? [fill(o.evFields, { fields: [...(e.data?.title ? [titleText(kind, lang)] : []), ...(e.data?.amount ? [o.amount] : []), ...fields.map((f) => fieldText(kind, f, lang))].join('، ') })] : []),
  ];
  return (
    <li data-kind={e.kind}>
      <span className="field-hint"><strong>{names[e.kind]}</strong> · <bdi>{by}</bdi> · {fmtDateTime(e.at, lang)}</span>
      {e.text ? <p className="ops-text" dir="auto">{e.text}</p> : null}
      {changes.length ? <p className="field-hint">{changes.map((x) => <bdi key={x} style={{ display: 'block' }}>{x}</bdi>)}</p> : null}
      {typeof e.data?.accountId === 'string' ? <p className="field-hint mono">{e.data.accountId}</p> : null}
    </li>
  );
}

function Notes({ lang, busy, withSaid, send }: { lang: Lang; busy: boolean; withSaid: boolean; send: (kind: 'note' | 'in', text: string) => Promise<boolean> }) {
  const o = OPS[lang];
  const [text, setText] = useState('');
  const go = (kind: 'note' | 'in') => void send(kind, text).then((ok) => { if (ok) setText(''); });
  return (
    <form style={{ marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); go('note'); }}>
      <Field label={withSaid ? `${o.note} / ${o.said}` : o.note} hint={o.noteHint}>{(id) => <textarea id={id} dir="auto" rows={3} maxLength={20_000} required value={text} onChange={(e) => setText(e.target.value)} />}</Field>
      <div className="ops-buttons">
        <button type="submit" className="button button-sm" disabled={busy || !text.trim()}>{o.addNote}</button>
        {withSaid ? <button type="button" className="button button-outline button-sm" disabled={busy || !text.trim()} onClick={() => go('in')}>{o.addSaid}</button> : null}
      </div>
    </form>
  );
}

function Reply({ desk, d, busy, send }: { desk: Desk; d: RecordPageData; busy: boolean; send: (to: string, body: unknown, text: string) => Promise<boolean> }) {
  const { lang, call } = desk, o = OPS[lang];
  const [text, setText] = useState('');
  const [ready, setReady] = useState<RecordLine[]>([]);
  useEffect(() => { if (desk.kinds.reply) void call<{ rows: RecordLine[] }>('/v1/admin/ops/kind/reply').then((r) => setReady(r.rows), () => undefined); }, [call, desk.kinds.reply]);
  const go = (solved: boolean) => void send('/reply', { text, solved }, o.replySent).then((ok) => { if (ok) setText(''); });
  return (
    <section>
      <h3 className="part">{o.reply}</h3>
      <form onSubmit={(e) => { e.preventDefault(); go(false); }}>
        {ready.length ? (
          <Field label={o.ready}>{(id) => (
            <select id={id} value="" onChange={(e) => { const [rid, l] = e.target.value.split(' '); const v = ready.find((x) => x.id === rid)?.data[l === 'en' ? 'bodyEn' : 'bodyAr']; if (typeof v === 'string') setText((t) => (t.trim() ? `${t.trim()}\n\n${v}` : v)); }}>
              <option value="">{o.readyPick}</option>
              {ready.flatMap((x) => [<option key={x.id} value={`${x.id} ar`}>{x.title} (عربي)</option>, ...(x.data.bodyEn ? [<option key={`${x.id}e`} value={`${x.id} en`}>{x.title} (English)</option>] : [])])}
            </select>
          )}</Field>
        ) : null}
        <Field label={o.replyText} hint={d.record.kind === 'ticket' ? o.replyHint : undefined}>{(id) => <textarea id={id} dir="auto" rows={6} maxLength={20_000} required value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        <div className="ops-buttons">
          <button type="submit" className="button button-sm" disabled={busy || !text.trim()}>{o.replyGo}</button>
          {d.record.kind === 'ticket' ? <button type="button" className="button button-outline button-sm" disabled={busy || !text.trim()} onClick={() => go(true)}>{o.replySolved}</button> : null}
          {d.record.kind === 'ticket' ? <CopyButton lang={lang} text={ticketForAgent(d, lang)} label={o.copyAgent} /> : null}
        </div>
      </form>
    </section>
  );
}

function Evidence({ desk, path }: { desk: Desk; path: string }) {
  const { lang, call } = desk, o = OPS[lang];
  const [text, setText] = useState<{ ar: string; en: string } | null>(null);
  const { busy, said, ask } = useAsk(lang);
  return (
    <section>
      <h3 className="part">{o.evidence}</h3>
      <p className="field-hint" style={{ marginBottom: 10 }}>{o.evidenceLead}</p>
      <Say said={said} />
      {text ? (['ar', 'en'] as const).map((l) => <div key={l} style={{ marginBottom: 14 }}><pre className="code-box" dir={l === 'ar' ? 'rtl' : 'ltr'} style={{ whiteSpace: 'pre-wrap' }}>{text[l]}</pre><div style={{ marginTop: 8 }}><CopyButton lang={lang} text={text[l]} /></div></div>)
        : <button type="button" className="button button-sm" disabled={busy} onClick={() => void ask(async () => { setText(await call(`${path}/evidence`)); })}>{o.evidence}</button>}
    </section>
  );
}

function SendNotice({ desk, r, path, canWrite, onSent }: { desk: Desk; r: RecordLine; path: string; canWrite: boolean; onSent: () => void }) {
  const { lang, call } = desk, o = OPS[lang];
  const [count, setCount] = useState<number | null>(null);
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const { busy, said, ask } = useAsk(lang);
  const draft = r.status === 'draft';
  useEffect(() => { if (draft) void call<{ count: number }>(`${path}/readers`).then((x) => setCount(x.count), () => undefined); }, [call, path, draft, r.updatedAt]);
  if (!draft) return <><Say said={said} />{r.status === 'sent' ? <p className="ops-text">{fill(o.noticeDone, { sent: String(r.data.sent ?? 0), failed: String(r.data.failed ?? 0) })}</p> : <p className="ops-text">{fill(o.noticeSaved, { n: String(r.data.total ?? 0) })}</p>}</>;
  return (
    <section>
      <h3 className="part">{o.noticeGo}</h3>
      {count !== null ? <p><strong>{fill(o.noticeTo, { n: count })}</strong></p> : null}
      <p className="field-hint" style={{ marginBottom: 10 }}>{o.noticeHint}</p>
      <Say said={said} />
      {canWrite ? (
        <form onSubmit={(e) => { e.preventDefault(); void ask(async () => { await call(`${path}/send`, { confirm, code }); onSent(); }).finally(() => setCode('')); }}>
          <div className="panel-grid-2">
            <Field label={fill(o.noticeConfirm, { ref: r.ref })}>{(id) => <input id={id} dir="ltr" required autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
            <CodeField lang={lang} value={code} set={setCode} />
          </div>
          <button type="submit" className="button button-danger button-sm" disabled={busy || !count || confirm.trim().toUpperCase() !== r.ref}>{o.noticeGo}</button>
        </form>
      ) : null}
    </section>
  );
}
