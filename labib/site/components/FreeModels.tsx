'use client';
import { useCallback, useEffect, useState } from 'react';
import { ADMIN, adminErrorText, fill } from '@/lib/adminWords';
import { fmtDateTime } from '@/lib/api';
import type { Lang } from '@/lib/strings';

/** what the server says of it (labib/server/src/services/freeModels.ts `FreeModelsPage`) */
interface FreeModelsPage {
  /** what OpenCode offers for nothing now; null: its list can't be read */
  models: { id: string; name: string }[] | null;
  readAt: number | null;
  /** null: nobody has chosen, so the apps' own list holds (`builtIn`) */
  choice: { first: string; second: string | null; changedBy: string; changedAt: number } | null;
  builtIn: string[];
  gone: string[];
}
type Call = <T>(path: string, body?: unknown, method?: string) => Promise<T>;

/** The owner picks which of OpenCode's free models people's agents start on, and a second for when the first ends. */
export function FreeModels({ lang, call, isOwner, onSaved }: { lang: Lang; call: Call; isOwner: boolean; /** the audit log has a new line */ onSaved: () => void }) {
  const c = ADMIN[lang];
  const [page, setPage] = useState<FreeModelsPage | null>(null);
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  const show = useCallback((p: FreeModelsPage) => {
    // a model that is gone isn't offered again: its place waits for a new pick
    const still = (id: string | null | undefined): string => (id && p.models?.some((m) => m.id === id) ? id : '');
    setPage(p);
    setFirst(still(p.choice ? p.choice.first : p.builtIn[0]));
    setSecond(still(p.choice ? p.choice.second : p.builtIn[1]));
  }, []);
  const ask = useCallback(async (body?: { first: string; second: string | null }): Promise<boolean> => {
    setBusy(true); setSaid(null);
    try { show(await call<FreeModelsPage>('/v1/admin/models', body)); return true; } catch (e) { setSaid({ ok: false, text: adminErrorText(e, lang) }); return false; } finally { setBusy(false); }
  }, [call, lang, show]);
  useEffect(() => { void ask(); }, [ask]);

  const save = (e: React.FormEvent): void => {
    e.preventDefault();
    void ask({ first, second: second || null }).then((ok) => { if (ok) { setSaid({ ok: true, text: c.modelsSaved }); onSaved(); } });
  };

  const nameOf = (id: string): string => page?.models?.find((m) => m.id === id)?.name ?? id;
  const inUse = page ? (page.choice ? [page.choice.first, page.choice.second] : page.builtIn) : [];
  const line = (label: string, id: string | null | undefined) => (
    <div className="spec-item">
      <small>{label}</small>
      <strong>{id ? <bdi>{nameOf(id)}</bdi> : c.modelNoSecond}</strong>
      {id && page?.gone.includes(id) ? <span className="pill pill-danger" style={{ alignSelf: 'flex-start' }}>{c.modelGonePill}</span> : null}
    </div>
  );
  const options = (taken: string) => page?.models?.map((m) => <option key={m.id} value={m.id} disabled={m.id === taken}>{m.name}</option>);

  return (
    <section className="panel-card" aria-labelledby="models-title">
      <div className="panel-card-head">
        <div><h2 id="models-title">{c.modelsTitle}</h2><p className="field-hint" style={{ marginTop: 4 }}>{c.modelsLead}</p></div>
        <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => void ask()}>{c.modelsAgain}</button>
      </div>
      <div aria-live="polite">{said ? <div className={said.ok ? 'alert alert-ok' : 'alert alert-err'}>{said.text}</div> : null}</div>
      {!page ? null : (
        <>
          {page.gone.map((id) => <div key={id} className="alert alert-err" role="alert">{fill(c.modelGone, { name: `\u2068${id}\u2069` })}</div>)}
          {page.models === null ? <div className="alert alert-warn">{c.modelsDown}</div> : page.models.length === 0 ? <div className="alert alert-warn">{c.modelsNone}</div> : null}
          <h3 style={{ marginBottom: 8 }}>{c.modelsNow}</h3>
          <div className="spec-list">{line(c.modelFirst, inUse[0])}{line(c.modelSecond, inUse[1])}</div>
          <p className="field-hint" style={{ marginBlock: '8px 20px' }}>{page.choice ? fill(c.modelsBy, { who: `\u2068${page.choice.changedBy}\u2069`, date: fmtDateTime(page.choice.changedAt, lang) }) : c.modelsBuiltIn}</p>
          {isOwner && page.models?.length ? (
            <form onSubmit={save}>
              <div className="panel-grid-2">
                <div className="field">
                  <label htmlFor="fm-first">{c.modelFirst}</label>
                  <select id="fm-first" required value={first} onChange={(e) => setFirst(e.target.value)}><option value="">{c.modelPick}</option>{options(second)}</select>
                </div>
                <div className="field">
                  <label htmlFor="fm-second">{c.modelSecond}</label>
                  <select id="fm-second" value={second} onChange={(e) => setSecond(e.target.value)}><option value="">{c.modelNoSecond}</option>{options(first)}</select>
                </div>
              </div>
              <button type="submit" className="button" disabled={busy || !first}>{c.modelsSave}</button>
            </form>
          ) : null}
          {page.readAt ? <p className="field-hint" style={{ marginTop: 14 }}>{fill(c.modelsRead, { date: fmtDateTime(page.readAt, lang) })}</p> : null}
        </>
      )}
    </section>
  );
}
