// The fixed kinds of card, each drawn from its checked props (@labib/genui's schema.ts).
import { useState, type FormEvent } from 'react';
import { t } from '@appubot/chat-core';
import { invoiceTotals, type Action, type CardsProps, type InvoiceProps, type MatchProps, type StatsProps, type TableProps, type TasksProps, type TimelineProps } from '@labib/genui';
import { dirOf, formatValue, numberFormat, useCardEnv } from './context';

/** A row of buttons; the one pressed last shows as picked. */
export function ActionButtons({ actions, item, className = 'lb-gu-actions' }: { actions: readonly Action[] | undefined; item?: string; className?: string }) {
  const env = useCardEnv();
  if (!actions?.length) return null;
  const last = env.picks.at(-1);
  return (
    <div className={className}>
      {actions.map((a) => {
        const picked = !!last && last.action === a.id && last.item === item;
        return (
          <button
            key={a.id}
            type="button"
            className="lb-btn"
            data-variant={a.style === 'primary' ? 'primary' : a.style === 'danger' ? 'danger' : undefined}
            data-picked={picked || undefined}
            disabled={env.busy}
            title={picked ? t('labib.genui.chosen') : undefined}
            onClick={() => void env.send({ type: 'action', action: a.id, ...(item ? { item } : {}) }).catch(() => undefined)}
          >
            {picked ? '✓ ' : ''}{a.label}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ tasks */

const CheckMark = () => (
  <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2 5 8.7l4.6-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

export function TasksCard({ p }: { p: TasksProps }) {
  const env = useCardEnv();
  const [draft, setDraft] = useState('');
  // ticked here a moment before the computer's copy says so
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const items = p.items.map((it) => ({ ...it, done: ticked[it.id!] ?? it.done }));
  const done = items.filter((x) => x.done).length;
  const toggle = (id: string, next: boolean) => {
    setTicked((s) => ({ ...s, [id]: next }));
    void env.send({ type: 'toggle', item: id, done: next }).catch(() => undefined).finally(() => setTicked((s) => { const { [id]: _, ...rest } = s; return rest; }));
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    void env.send({ type: 'add', text }).then(() => setDraft('')).catch(() => undefined);
  };
  return (
    <div>
      {items.length > 1 && (
        <div aria-hidden="true">
          <div className="lb-gu-progress"><span style={{ inlineSize: `${(done / items.length) * 100}%` }} /></div>
        </div>
      )}
      {items.length > 1 && <div className="lb-gu-muted" style={{ fontSize: 12, marginBlockEnd: 4 }}>{t('labib.genui.done', { n: String(done), total: String(items.length) })}</div>}
      <div className="lb-gu-tasks" role="list">
        {items.map((it) => (
          <div key={it.id} className="lb-gu-task" role="listitem" data-done={it.done || undefined}>
            <button
              type="button"
              role="checkbox"
              aria-checked={it.done}
              aria-label={it.text}
              className="lb-gu-check"
              disabled={!p.editable}
              onClick={() => toggle(it.id!, !it.done)}
            >
              {it.done && <CheckMark />}
            </button>
            <div className="lb-gu-task-body">
              <div className="lb-gu-task-text" dir={dirOf(it.text)}>{it.text}</div>
              {(it.note || it.due) && <div className="lb-gu-task-note" dir={dirOf(`${it.due ?? ''} ${it.note ?? ''}`)}>{[it.due, it.note].filter(Boolean).join(' · ')}</div>}
            </div>
            {p.editable && (
              <button type="button" className="lb-gu-x" aria-label={t('labib.genui.removeTask')} title={t('labib.genui.removeTask')} onClick={() => void env.send({ type: 'remove', item: it.id! }).catch(() => undefined)}>×</button>
            )}
          </div>
        ))}
        {!items.length && <div className="lb-gu-muted" style={{ fontSize: 13, paddingBlock: 6 }}>{t('labib.genui.empty')}</div>}
      </div>
      {p.editable && (
        <form className="lb-gu-addrow" onSubmit={add}>
          <input className="lb-field" value={draft} maxLength={300} placeholder={t('labib.genui.addTask')} aria-label={t('labib.genui.addTask')} dir={dirOf(draft) ?? 'auto'} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" className="lb-btn" disabled={!draft.trim() || env.busy}>{t('labib.genui.add')}</button>
        </form>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ table */

const ROWS_SHOWN = 12;

export function TableCard({ p }: { p: TableProps }) {
  const env = useCardEnv();
  const [all, setAll] = useState(false);
  const rows = all ? p.rows : p.rows.slice(0, ROWS_SHOWN);
  const numeric = (c: TableProps['columns'][number]) => c.format === 'number' || c.format === 'currency' || c.format === 'percent';
  return (
    <div>
      <div className="lb-gu-tablewrap">
        <table className="lb-gu-table">
          <thead>
            <tr>{p.columns.map((c) => <th key={c.key} data-align={c.align ?? (numeric(c) ? 'end' : undefined)}>{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} data-hl={p.highlight?.includes(i) || undefined}>
                {p.columns.map((c) => {
                  const text = formatValue(r[c.key], env.lang, c.format, c.currency);
                  return <td key={c.key} data-align={c.align ?? (numeric(c) ? 'end' : undefined)} className={numeric(c) ? 'lb-gu-num' : undefined} dir={numeric(c) ? undefined : dirOf(text)}>{text}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {p.rows.length > ROWS_SHOWN && (
        <button type="button" className="lb-gu-more" onClick={() => setAll((x) => !x)}>
          {all ? t('labib.genui.showLess') : t('labib.genui.showAll', { n: String(p.rows.length) })}
        </button>
      )}
      {p.caption && <div className="lb-gu-caption" dir={dirOf(p.caption)}>{p.caption}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ stats */

export function StatsCard({ p }: { p: StatsProps }) {
  const env = useCardEnv();
  return (
    <div className="lb-gu-stats">
      {p.items.map((s, i) => {
        const good = s.trend && s.trend !== 'flat' ? s.trend === s.good : undefined;
        const arrow = s.trend === 'up' ? '↑' : s.trend === 'down' ? '↓' : s.trend === 'flat' ? '→' : '';
        return (
          <div key={i} className="lb-gu-stat">
            <div className="lb-gu-stat-label">{s.label}</div>
            <div className="lb-gu-stat-value lb-gu-num">
              {typeof s.value === 'number' ? numberFormat(env.lang, { maximumFractionDigits: 2 }).format(s.value) : s.value}
              {s.unit && <span className="lb-gu-stat-unit">{s.unit}</span>}
            </div>
            {(s.change || arrow) && <div className="lb-gu-stat-change" data-good={good === undefined ? undefined : String(good)}><bdi>{arrow} {s.change}</bdi></div>}
            {s.note && <div className="lb-gu-task-note">{s.note}</div>}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ where a fact came from */

/** One quiet line under a fact (item 75): the source's name as the site writes it, its date, and a mark when unconfirmed. */
export function SourceLine({ source, date, unconfirmed }: { source?: string; date?: string; unconfirmed?: boolean }) {
  if (!source && !date && !unconfirmed) return null;
  return (
    <div className="lb-gu-source">
      {source && <span>{t('labib.genui.source')} <bdi>{source}</bdi></span>}
      {date && <span><bdi>{date}</bdi></span>}
      {unconfirmed && <span className="lb-gu-badge" data-tone="warning">{t('labib.genui.unconfirmed')}</span>}
    </div>
  );
}

/* ------------------------------------------------------------------ cards */

export function CardsCard({ p }: { p: CardsProps }) {
  const env = useCardEnv();
  const last = env.picks.at(-1);
  return (
    <div className="lb-gu-items" data-layout={p.layout}>
      {p.items.map((it) => (
        <div key={it.id} className="lb-gu-item" data-picked={last?.item === it.id || undefined}>
          {it.image && <img className="lb-gu-item-img" src={it.image} alt="" loading="lazy" />}
          <div className="lb-gu-item-body">
            <div className="lb-gu-item-top">
              <span className="lb-gu-item-title" dir={dirOf(it.title)}>{it.title}</span>
              {it.badge && <span className="lb-gu-badge">{it.badge}</span>}
              {it.price && <span className="lb-gu-item-price lb-gu-num">{it.price}</span>}
            </div>
            {it.subtitle && <div className="lb-gu-item-sub" dir={dirOf(it.subtitle)}>{it.subtitle}</div>}
            {it.description && <div className="lb-gu-item-desc" dir={dirOf(it.description)}>{it.description}</div>}
            {it.fields?.length ? (
              <dl className="lb-gu-fields">
                {it.fields.map((f, k) => <div key={k}><dt>{f.label}</dt><dd><bdi>{f.value}</bdi></dd></div>)}
              </dl>
            ) : null}
            <SourceLine source={it.source} date={it.date} unconfirmed={it.unconfirmed} />
            {it.url && <button type="button" className="lb-gu-link" onClick={() => env.openUrl(it.url!)}>{t('labib.genui.open')} ↗</button>}
            <ActionButtons actions={it.actions} item={it.id} className="lb-gu-item-actions" />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ timeline */

export function TimelineCard({ p }: { p: TimelineProps }) {
  return (
    <ol className="lb-gu-steps">
      {p.items.map((s) => (
        <li key={s.id} className="lb-gu-step" data-status={s.status}>
          <span className="lb-gu-dot" aria-hidden="true" />
          <div className="lb-gu-step-body">
            <div className="lb-gu-step-top">
              <span className="lb-gu-step-title" dir={dirOf(s.title)}>{s.title}</span>
              {s.status !== 'upcoming' && <span className="lb-gu-badge" data-tone={s.status === 'done' ? 'success' : s.status === 'failed' ? 'danger' : undefined}>{t(`labib.genui.step.${s.status}`)}</span>}
              {s.time && <span className="lb-gu-step-time">{s.time}</span>}
            </div>
            {s.detail && <div className="lb-gu-step-detail" dir={dirOf(s.detail)}>{s.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/* ------------------------------------------------------------------ invoice */

export function InvoiceCard({ p }: { p: InvoiceProps }) {
  const env = useCardEnv();
  const sums = invoiceTotals(p);
  const money = (n: number) => formatValue(n, env.lang, 'currency', p.currency);
  const tone = p.status === 'paid' ? 'success' : p.status === 'overdue' ? 'danger' : p.status === 'draft' ? 'muted' : undefined;
  return (
    <div>
      {(p.number || p.date || p.due || p.status) && (
        <div className="lb-gu-fields" style={{ marginBlockEnd: 10, alignItems: 'center' }}>
          {p.number && <span>{t('labib.genui.invoiceNo', { n: p.number })}</span>}
          {p.date && <span className="lb-gu-muted">{p.date}</span>}
          {p.due && <span className="lb-gu-muted">{t('labib.genui.due', { date: p.due })}</span>}
          {p.status && <span className="lb-gu-badge" data-tone={tone}>{t(`labib.genui.status.${p.status}`)}</span>}
        </div>
      )}
      {(p.from || p.to) && (
        <div className="lb-gu-inv-parties">
          {p.from && <div><div className="lb-gu-inv-label">{t('labib.genui.from')}</div><div style={{ fontWeight: 600 }}>{p.from.name}</div>{p.from.lines?.map((l, i) => <div key={i} className="lb-gu-muted">{l}</div>)}</div>}
          {p.to && <div><div className="lb-gu-inv-label">{t('labib.genui.to')}</div><div style={{ fontWeight: 600 }}>{p.to.name}</div>{p.to.lines?.map((l, i) => <div key={i} className="lb-gu-muted">{l}</div>)}</div>}
        </div>
      )}
      <div className="lb-gu-tablewrap">
        <table className="lb-gu-table">
          <thead>
            <tr><th>{t('labib.genui.item')}</th><th data-align="end">{t('labib.genui.qty')}</th><th data-align="end">{t('labib.genui.price')}</th><th data-align="end">{t('labib.genui.amount')}</th></tr>
          </thead>
          <tbody>
            {p.lines.map((l, i) => (
              <tr key={i}>
                <td dir={dirOf(l.description)}>{l.description}</td>
                <td data-align="end" className="lb-gu-num">{formatValue(l.qty, env.lang, 'number')}</td>
                <td data-align="end" className="lb-gu-num">{money(l.unitPrice)}</td>
                <td data-align="end" className="lb-gu-num">{money(l.qty * l.unitPrice)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lb-gu-inv-sums">
        <div className="lb-gu-inv-sum"><span>{t('labib.genui.subtotal')}</span><span className="lb-gu-num">{money(sums.subtotal)}</span></div>
        {sums.discount > 0 && <div className="lb-gu-inv-sum"><span>{t('labib.genui.discount')}</span><span className="lb-gu-num">−{money(sums.discount)}</span></div>}
        {p.taxRate !== undefined && <div className="lb-gu-inv-sum"><span>{t('labib.genui.tax', { rate: String(p.taxRate) })}</span><span className="lb-gu-num">{money(sums.tax)}</span></div>}
        <div className="lb-gu-inv-sum" data-total="true"><span>{t('labib.genui.total')}</span><span className="lb-gu-num">{money(sums.total)}</span></div>
      </div>
      {p.notes && <div className="lb-gu-inv-notes" dir={dirOf(p.notes)}>{p.notes}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ match */

/** A side's badge; without one (none given, or it could not be built in), its name's first letter on a disc. */
function MatchBadge({ side }: { side: MatchProps['home'] }) {
  if (side.logo && /^(https:|data:image\/)/.test(side.logo)) return <img className="lb-gu-match-logo" src={side.logo} alt="" loading="lazy" />;
  return <span className="lb-gu-match-logo" data-empty="true" aria-hidden="true">{[...side.name.trim()][0] ?? ''}</span>;
}

/**
 * A match's score box (item 75): the home side at the start, the score in the middle, the away side at the end, so in
 * Arabic the home side sits on the right with its own score beside it; then who scored under each side, and one line
 * with when, where and the source.
 */
export function MatchCard({ p }: { p: MatchProps }) {
  const env = useCardEnv();
  const played = p.home.score !== undefined && p.away.score !== undefined;
  const tone = p.status === 'live' ? 'danger' : p.status === 'postponed' ? 'warning' : p.status === 'upcoming' ? 'muted' : 'success';
  const side = (s: MatchProps['home']) => (
    <div className="lb-gu-match-side">
      <MatchBadge side={s} />
      <div className="lb-gu-match-name" dir={dirOf(s.name)}>{s.name}</div>
    </div>
  );
  const goals = (s: MatchProps['home'], end?: boolean) => (
    <ul className="lb-gu-match-goals" data-end={end || undefined}>
      {s.scorers?.map((g, i) => (
        <li key={i}><bdi>{g.name}</bdi>{g.minute && <span className="lb-gu-num lb-gu-muted"> <bdi>{g.minute}′</bdi></span>}{g.note && <span className="lb-gu-muted"> (<bdi>{g.note}</bdi>)</span>}</li>
      ))}
    </ul>
  );
  return (
    <div className="lb-gu-match">
      <div className="lb-gu-match-top">
        {p.competition && <span className="lb-gu-muted" dir={dirOf(p.competition)}>{p.competition}</span>}
        <span className="lb-gu-badge" data-tone={tone}>{t(`labib.genui.match.${p.status}`)}{p.status === 'live' && p.minute ? <bdi>&nbsp;{p.minute}′</bdi> : null}</span>
      </div>
      <div className="lb-gu-match-row">
        {side(p.home)}
        <div className="lb-gu-match-score lb-gu-num" aria-label={played ? `${p.home.name} ${p.home.score}, ${p.away.name} ${p.away.score}` : undefined}>
          {played ? <><span>{p.home.score}</span><span className="lb-gu-match-dash" aria-hidden="true">–</span><span>{p.away.score}</span></> : <span className="lb-gu-match-dash" aria-hidden="true">–</span>}
        </div>
        {side(p.away)}
      </div>
      {p.note && <div className="lb-gu-match-note" dir={dirOf(p.note)}>{p.note}</div>}
      {(p.home.scorers?.length || p.away.scorers?.length) ? <div className="lb-gu-match-scorers">{goals(p.home)}{goals(p.away, true)}</div> : null}
      {(p.date || p.venue) && (
        <div className="lb-gu-match-meta">
          {p.date && <span><bdi>{p.date}</bdi></span>}
          {p.venue && <span><bdi>{p.venue}</bdi></span>}
        </div>
      )}
      <SourceLine source={p.source} unconfirmed={p.unconfirmed} />
      {p.url && <button type="button" className="lb-gu-link" onClick={() => env.openUrl(p.url!)}>{t('labib.genui.open')} ↗</button>}
    </div>
  );
}
