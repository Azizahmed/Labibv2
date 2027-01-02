'use client';
import { useCallback, useEffect, useState } from 'react';
import { ApiClientError, fmtDateTime } from '@/lib/api';
import { MOVE_STEPS, isLive, minutesAway, moveErrorText, otherProcessor, type MoveLine, type MovesPage } from '@/lib/moves';
import { num, type Lang } from '@/lib/strings';

const COPY = {
  ar: {
    title: 'نقل الكمبيوترات بين الخوادم',
    sub: 'يتوقف كمبيوتر الشخص دقائق أثناء نقله، ثم يعود بكل ما فيه. تبقى النسخة القديمة 7 أيام على خادمها.',
    what: 'ماذا تنقل', one: 'كمبيوتر واحد', all: 'كل كمبيوترات خادم',
    computer: 'الكمبيوتر', pickComputer: 'اختر الكمبيوتر', from: 'من الخادم', pickFrom: 'اختر الخادم', to: 'إلى الخادم', toAny: 'الخادم الأوسع وقت النقل',
    room: '{n} من {max}', old: 'يحتاج إلى تحديث hostd', down: 'لا يستجيب',
    typeOwner: 'اكتب «{name}» للتأكيد', typeServer: 'اكتب اسم الخادم «{name}» للتأكيد',
    allNote: 'لن يستقبل {from} كمبيوترات جديدة بعد الآن، وستنتقل كمبيوتراته واحدا بعد الآخر.',
    arch: 'معالج الخادمين مختلف. الملفات والمحادثات تنتقل كما هي، وتعيد البرامج التي ثبتها لبيب تنزيل نفسها. ما بناه الشخص بنفسه قد يحتاج إلى إعادة بناء.',
    go: 'انقل', started: 'بدأ نقل {n}.', refused: 'لم يبدأ نقل {who}: {why}',
    list: 'عمليات النقل', none: 'لم ينقل شيء بعد.', whose: 'الكمبيوتر', route: 'من ← إلى', step: 'الحالة', away: 'مدة التوقف', when: 'بدأ في', oldCopy: 'النسخة القديمة',
    min: '{n} د', keptUntil: 'على {host} حتى {date}', copyDeleted: 'حذفت', copyLost: 'تعذر حذفها من {host}',
    cancel: 'إلغاء النقل', cancelling: 'يجري الإلغاء', back: 'العودة إلى النسخة القديمة', forget: 'حذف النسخة القديمة الآن',
    backAsk: 'سيعود كمبيوتر {who} إلى ما كان عليه لحظة النقل، ويضيع كل ما تغير بعدها. إن كان الخادم الجديد سليما فانقله مرة أخرى بدلا من ذلك.',
    force: 'الخادم الجديد انتهى أو لا يستجيب، فعد دون إيقاف الكمبيوتر عليه.',
    forgetAsk: 'بعد الحذف لا يمكن العودة إلى النسخة القديمة لكمبيوتر {who}.',
    yes: 'تأكيد', no: 'تراجع', soon: 'حسنا، يجري العمل عليه.',
  },
  en: {
    title: 'Move computers between servers',
    sub: 'A person’s computer is down for some minutes while it moves, then comes back with everything on it. The old copy stays on its server for 7 days.',
    what: 'What to move', one: 'One computer', all: 'Everything on a server',
    computer: 'Computer', pickComputer: 'Pick a computer', from: 'From server', pickFrom: 'Pick a server', to: 'To server', toAny: 'Whichever has the most room then',
    room: '{n} of {max}', old: 'needs a newer hostd', down: 'not answering',
    typeOwner: 'Type “{name}” to confirm', typeServer: 'Type the server’s name, “{name}”, to confirm',
    allNote: '{from} takes no new computers from now on, and its computers move one after another.',
    arch: 'These servers have different processors. Files and chats move as they are, and the programs Labib installed fetch themselves again. What the person built themselves may need building again.',
    go: 'Move', started: 'Started moving {n}.', refused: '{who} wasn’t started: {why}',
    list: 'Moves', none: 'Nothing has been moved yet.', whose: 'Computer', route: 'From → to', step: 'Where it is', away: 'Down for', when: 'Asked', oldCopy: 'Old copy',
    min: '{n} min', keptUntil: 'on {host} until {date}', copyDeleted: 'deleted', copyLost: 'couldn’t be deleted from {host}',
    cancel: 'Cancel the move', cancelling: 'Cancelling', back: 'Go back to the old copy', forget: 'Delete the old copy now',
    backAsk: '{who}’s computer goes back to how it was when it moved, and everything since is lost. If the new server is fine, move it again instead.',
    force: 'The new server is gone or not answering: go back without stopping the computer there.',
    forgetAsk: 'After this, {who}’s computer can’t go back to its old copy.',
    yes: 'Confirm', no: 'Back', soon: 'Done. It’s being worked on.',
  },
} as const;
const fill = (s: string, v: Record<string, string>): string => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');

type Call = <T>(path: string, body?: unknown, method?: string) => Promise<T>;

/** the owner moves one computer or empties a server, and sees how each move goes; a viewer sees the list */
export function MoveComputers({ lang, call, isOwner }: { lang: Lang; call: Call; isOwner: boolean }) {
  const c = COPY[lang];
  const [page, setPage] = useState<MovesPage | null>(null);
  const [mode, setMode] = useState<'one' | 'all'>('one');
  const [computerId, setComputerId] = useState('');
  const [fromPick, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string }[]>([]);
  const [asking, setAsking] = useState<{ id: string; what: 'back' | 'forget' } | null>(null);
  const [askTyped, setAskTyped] = useState('');
  const [force, setForce] = useState(false);

  const load = useCallback(async () => { try { setPage(await call<MovesPage>('/v1/admin/moves')); } catch (e) { setSaid([{ ok: false, text: e instanceof Error ? e.message : String(e) }]); } }, [call]);
  useEffect(() => { void load(); }, [load]);
  const live = !!page?.moves.some(isLive);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => void load(), 5_000);
    return () => clearInterval(t);
  }, [live, load]);

  const words = (e: unknown): string => (e instanceof ApiClientError ? moveErrorText(e.code, e.message, lang) : e instanceof Error ? e.message : String(e));
  const act = async (f: () => Promise<{ ok: boolean; text: string }[]>): Promise<boolean> => {
    setBusy(true); setSaid([]);
    try { setSaid(await f()); return true; } catch (e) { setSaid([{ ok: false, text: words(e) }]); return false; } finally { setBusy(false); await load(); }
  };

  if (!page) return null;
  const computer = page.computers.find((x) => x.id === computerId);
  const from = mode === 'one' ? computer?.host ?? '' : fromPick;
  const wanted = mode === 'one' ? computer?.owner ?? '' : fromPick;
  const others = page.hosts.filter((h) => h.name !== from);

  const start = (e: React.FormEvent): void => {
    e.preventDefault();
    void act(async () => {
      if (mode === 'one') {
        await call('/v1/admin/moves', { computerId, to: to || null, confirm: typed });
        return [{ ok: true, text: fill(c.started, { n: wanted }) }];
      }
      const r = await call<{ started: number; refused: { owner: string; code: string; message: string }[] }>(`/v1/admin/servers/${encodeURIComponent(from)}/move-all`, { to: to || null, confirm: typed });
      return [{ ok: true, text: fill(c.started, { n: num(r.started) }) }, ...r.refused.map((x) => ({ ok: false, text: fill(c.refused, { who: x.owner, why: moveErrorText(x.code, x.message, lang) }) }))];
    }).then((ok) => { if (ok) { setTyped(''); setComputerId(''); } });
  };
  const change = (m: MoveLine, what: 'cancel' | 'back' | 'forget'): void => {
    void act(async () => {
      await call(`/v1/admin/moves/${encodeURIComponent(m.id)}/${what}`, what === 'cancel' ? {} : { confirm: askTyped, ...(what === 'back' && force ? { force: true } : {}) });
      return [{ ok: true, text: c.soon }];
    }).then((ok) => { if (ok) { setAsking(null); setAskTyped(''); setForce(false); } });
  };

  return (
    <section className="panel-card" aria-labelledby="moves-title">
      <div className="panel-card-head"><div><h2 id="moves-title">{c.title}</h2><p className="field-hint" style={{ marginTop: 4 }}>{c.sub}</p></div></div>
      <div aria-live="polite">{said.map((s, i) => <div key={i} className={s.ok ? 'alert alert-ok' : 'alert alert-err'}><bdi>{s.text}</bdi></div>)}</div>

      {isOwner ? (
        <form onSubmit={start}>
          <div className="auth-tabs" role="group" aria-label={c.what} style={{ maxWidth: 420 }}>
            {(['one', 'all'] as const).map((k) => <button key={k} type="button" className="auth-tab" aria-selected={mode === k} aria-pressed={mode === k} onClick={() => { setMode(k); setTyped(''); }}>{c[k]}</button>)}
          </div>
          <div className="panel-grid-2">
            {mode === 'one' ? (
              <div className="field">
                <label htmlFor="mv-pc">{c.computer}</label>
                <select id="mv-pc" required value={computerId} onChange={(e) => { setComputerId(e.target.value); setTo(''); setTyped(''); }}>
                  <option value="">{c.pickComputer}</option>
                  {page.computers.map((x) => <option key={x.id} value={x.id} disabled={x.moving}>{x.owner} ({x.host})</option>)}
                </select>
              </div>
            ) : (
              <div className="field">
                <label htmlFor="mv-from">{c.from}</label>
                <select id="mv-from" required value={fromPick} onChange={(e) => { setFrom(e.target.value); setTo(''); setTyped(''); }}>
                  <option value="">{c.pickFrom}</option>
                  {page.hosts.map((h) => <option key={h.name} value={h.name}>{h.name}</option>)}
                </select>
              </div>
            )}
            <div className="field">
              <label htmlFor="mv-to">{c.to}</label>
              <select id="mv-to" value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">{c.toAny}</option>
                {others.map((h) => <option key={h.name} value={h.name} disabled={!h.answers || !h.moves || h.state !== 'active'}>{h.name} ({!h.answers ? c.down : !h.moves ? c.old : fill(c.room, { n: num(h.computers ?? 0), max: num(h.maxComputers ?? 0) })})</option>)}
              </select>
            </div>
          </div>
          {mode === 'all' && from ? <p className="alert alert-warn">{fill(c.allNote, { from })}</p> : null}
          {from && (to ? otherProcessor(page.hosts, from, to) : others.some((h) => otherProcessor(page.hosts, from, h.name))) ? <p className="alert alert-warn">{c.arch}</p> : null}
          {wanted ? (
            <div className="field">
              <label htmlFor="mv-ok">{fill(mode === 'one' ? c.typeOwner : c.typeServer, { name: `\u2068${wanted}\u2069` })}</label>
              <input id="mv-ok" dir="auto" autoComplete="off" required value={typed} onChange={(e) => setTyped(e.target.value)} />
            </div>
          ) : null}
          <button type="submit" className="button" disabled={busy || !wanted || typed.trim().toLowerCase() !== wanted.trim().toLowerCase()}>{c.go}</button>
        </form>
      ) : null}

      <h3 style={{ marginBlock: '22px 8px' }}>{c.list}</h3>
      {page.moves.length === 0 ? <p className="field-hint">{c.none}</p> : (
        <div className="data-table-wrap" tabIndex={0} role="group" aria-label={c.list}>
          <table className="data-table">
            <thead><tr><th>{c.whose}</th><th>{c.route}</th><th>{c.step}</th><th>{c.away}</th><th>{c.when}</th><th>{c.oldCopy}</th>{isOwner ? <th /> : null}</tr></thead>
            <tbody>
              {page.moves.map((m) => {
                const s = MOVE_STEPS[m.step] ?? { ar: m.step, en: m.step, tone: 'neutral' };
                const min = minutesAway(m, Date.now());
                return (
                  <tr key={m.id}>
                    <td><bdi>{m.owner}</bdi></td>
                    <td className="mono" dir="ltr">{m.from} → {m.to ?? '?'}</td>
                    <td>
                      <span className={`pill pill-${s.tone}`}>{m.cancelling ? c.cancelling : s[lang]}</span>
                      {m.error ? <div className="field-hint" style={{ marginTop: 4, maxWidth: 360 }}><bdi>{moveErrorText(m.error.code, m.error.message, lang)}</bdi></div> : null}
                    </td>
                    <td>{min === null ? '—' : fill(c.min, { n: num(min) })}</td>
                    <td>{fmtDateTime(m.createdAt, lang)}</td>
                    <td>{m.copy === 'kept' ? fill(c.keptUntil, { host: m.copyOn ?? '?', date: fmtDateTime(m.keepUntil, lang) }) : m.copy === 'deleted' ? c.copyDeleted : m.copy === 'lost' ? fill(c.copyLost, { host: m.copyOn ?? '?' }) : '—'}</td>
                    {isOwner ? (
                      <td>
                        <div className="server-actions">
                          {m.canCancel ? <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => change(m, 'cancel')}>{c.cancel}</button> : null}
                          {m.canGoBack ? <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => { setAsking({ id: m.id, what: 'back' }); setAskTyped(''); setForce(false); }}>{c.back}</button> : null}
                          {m.copy === 'kept' && !isLive(m) ? <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => { setAsking({ id: m.id, what: 'forget' }); setAskTyped(''); }}>{c.forget}</button> : null}
                        </div>
                        {asking?.id === m.id ? (
                          <form onSubmit={(e) => { e.preventDefault(); change(m, asking.what); }} style={{ marginTop: 10, minWidth: 260 }}>
                            <p className="alert alert-warn"><bdi>{fill(asking.what === 'back' ? c.backAsk : c.forgetAsk, { who: `\u2068${m.owner}\u2069` })}</bdi></p>
                            {asking.what === 'back' ? <label style={{ display: 'flex', gap: 8, marginBottom: 10 }}><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />{c.force}</label> : null}
                            <div className="field">
                              <label htmlFor={`mv-ask-${m.id}`}>{fill(c.typeOwner, { name: `\u2068${m.owner}\u2069` })}</label>
                              <input id={`mv-ask-${m.id}`} dir="auto" autoComplete="off" required value={askTyped} onChange={(e) => setAskTyped(e.target.value)} />
                            </div>
                            <div className="server-actions">
                              <button type="submit" className="button button-danger button-sm" disabled={busy || askTyped.trim().toLowerCase() !== m.owner.trim().toLowerCase()}>{c.yes}</button>
                              <button type="button" className="button button-outline button-sm" onClick={() => setAsking(null)}>{c.no}</button>
                            </div>
                          </form>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
