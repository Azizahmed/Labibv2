// The fixed kinds of card, each drawn from its checked props (@labib/genui's schema.ts).
import { useState, type FormEvent } from 'react';
import { t } from '@appubot/chat-core';
import { invoiceTotals, type Action, type AppProps, type CardsProps, type InvoiceProps, type MatchProps, type StatsProps, type TableProps, type TasksProps, type TimelineProps } from '@labib/genui';
import { JADAWEL_LOGO } from '@labib/jadawel';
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

/** An app an agent made in Jadawel: its name and the way to it, in the browser. The words are the window's own. */
export function AppCard({ p }: { p: AppProps }) {
  const env = useCardEnv();
  return (
    <div className="lb-gu-app">
      <span className="lb-gu-app-pair" aria-hidden="true">
        <span className="lb-gu-app-logo"><svg viewBox="0 0 256 256"><rect width="256" height="256" fill="#2e3136" /><rect x="43" y="73" width="36.6" height="91.6" rx="18.3" fill="#fff" /><rect x="176.4" y="73" width="36.6" height="91.6" rx="18.3" fill="#fff" /></svg></span>
        <span className="lb-gu-app-logo"><img src={JADAWEL_LOGO} alt="" draggable={false} /></span>
      </span>
      <div className="lb-gu-app-words">
        <h3 className="lb-gu-title"><bdi>{p.name}</bdi></h3>
        <p className="lb-gu-sub">{t('labib.genui.app')}</p>
      </div>
      <button type="button" className="lb-btn" data-variant="primary" aria-label={t('labib.genui.app.open', { name: p.name })} onClick={() => env.openUrl(p.url)}>{t('labib.genui.open')}</button>
      {p.approval ? <p className="lb-gu-app-note">{t('labib.genui.app.approval')}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ match */

interface ClubTheme {
  primary: string;
  secondary: string;
  ink: string;
  accent?: string;
  pattern?: 'stripe' | 'sash' | 'crescent' | 'solid';
  code?: string;
}

const CLUB_THEMES: { match: RegExp; theme: ClubTheme }[] = [
  { match: /الهلال|al[\s-]*hilal|hilal/i, theme: { primary: '#0054A6', secondary: '#0A3673', ink: '#FFFFFF', accent: '#60A5FA', pattern: 'crescent', code: 'هـ' } },
  { match: /الخلود|al[\s-]*kholood|kholood|khulood/i, theme: { primary: '#A61C2B', secondary: '#74111C', ink: '#FFF8EC', accent: '#EAB308', pattern: 'sash', code: 'خ' } },
  { match: /النصر|al[\s-]*nassr|nassr/i, theme: { primary: '#F5C400', secondary: '#0047AB', ink: '#0A2558', accent: '#0047AB', pattern: 'sash', code: 'ن' } },
  { match: /الاتحاد|al[\s-]*ittihad|ittihad/i, theme: { primary: '#18181B', secondary: '#F5B800', ink: '#FFFFFF', accent: '#F5B800', pattern: 'stripe', code: 'ات' } },
  { match: /الأهلي|الاهلي|al[\s-]*ahli|ahli/i, theme: { primary: '#007A3D', secondary: '#00542A', ink: '#FFFFFF', accent: '#E2F5EA', pattern: 'sash', code: 'أ' } },
  { match: /الشباب|al[\s-]*shabab|shabab/i, theme: { primary: '#1E1E22', secondary: '#F26522', ink: '#FFFFFF', accent: '#F26522', pattern: 'sash', code: 'ش' } },
  { match: /الاتفاق|al[\s-]*ettifaq|ettifaq/i, theme: { primary: '#0A7B3E', secondary: '#B91C1C', ink: '#FFFFFF', accent: '#FCA5A5', pattern: 'stripe', code: 'إت' } },
  { match: /القادسية|القادسيه|al[\s-]*qadsiah|qadsiah|qadisiyah/i, theme: { primary: '#C8102E', secondary: '#8E0B20', ink: '#FFFBEB', accent: '#FACC15', pattern: 'sash', code: 'ق' } },
  { match: /التعاون|al[\s-]*taawoun|taawoun/i, theme: { primary: '#EAB308', secondary: '#1D4ED8', ink: '#1E293B', accent: '#1D4ED8', pattern: 'stripe', code: 'ت' } },
  { match: /الفتح|al[\s-]*fateh|fateh/i, theme: { primary: '#1D4ED8', secondary: '#15803D', ink: '#FFFFFF', accent: '#86EFAC', pattern: 'sash', code: 'ف' } },
  { match: /الفيحاء|al[\s-]*fayha|fayha/i, theme: { primary: '#EA580C', secondary: '#1D4ED8', ink: '#FFFFFF', accent: '#FED7AA', pattern: 'sash', code: 'في' } },
  { match: /الرائد|al[\s-]*raed|raed/i, theme: { primary: '#DC2626', secondary: '#18181B', ink: '#FFFFFF', accent: '#FCA5A5', pattern: 'stripe', code: 'ر' } },
  { match: /ضمك|damac/i, theme: { primary: '#B91C1C', secondary: '#CA8A04', ink: '#FFFFFF', accent: '#FDE047', pattern: 'sash', code: 'ض' } },
  { match: /الوحدة|الوحده|al[\s-]*wehda|wehda/i, theme: { primary: '#B91C1C', secondary: '#7F1D1D', ink: '#FFFFFF', accent: '#FECACA', pattern: 'solid', code: 'و' } },
  { match: /الرياض|al[\s-]*riyadh|riyadh/i, theme: { primary: '#991B1B', secondary: '#18181B', ink: '#FFFFFF', accent: '#FCA5A5', pattern: 'stripe', code: 'ري' } },
  { match: /الأخدود|الاخدود|al[\s-]*okhdood|al[\s-]*akhdoud|okhdood|akhdoud/i, theme: { primary: '#1E40AF', secondary: '#1E3A8A', ink: '#FFFFFF', accent: '#93C5FD', pattern: 'solid', code: 'أخ' } },
  { match: /العروبة|العروبه|al[\s-]*orobah|orobah/i, theme: { primary: '#CA8A04', secondary: '#15803D', ink: '#FFFFFF', accent: '#FEF08A', pattern: 'sash', code: 'ع' } },
  { match: /الحزم|al[\s-]*hazem|hazem|hazm/i, theme: { primary: '#1D4ED8', secondary: '#CA8A04', ink: '#FFFFFF', accent: '#FDE047', pattern: 'stripe', code: 'ح' } },
  { match: /ريال مدريد|real madrid/i, theme: { primary: '#F8FAFC', secondary: '#1D4ED8', ink: '#1E293B', accent: '#D97706', pattern: 'sash', code: 'RM' } },
  { match: /برشلونة|برشلونه|barcelona|fc barcelona/i, theme: { primary: '#004D98', secondary: '#A50044', ink: '#FFED02', accent: '#EDBB00', pattern: 'stripe', code: 'FCB' } },
  { match: /ليفربول|liverpool/i, theme: { primary: '#C8102E', secondary: '#8A0B20', ink: '#FFFFFF', accent: '#00B2A9', pattern: 'solid', code: 'LFC' } },
  { match: /أرسنال|ارسنال|arsenal/i, theme: { primary: '#EF0107', secondary: '#9C0D12', ink: '#FFFFFF', accent: '#FACC15', pattern: 'sash', code: 'ARS' } },
  { match: /مانشستر سيتي|manchester city|man city/i, theme: { primary: '#6CABDD', secondary: '#1C2C5B', ink: '#FFFFFF', accent: '#FFC659', pattern: 'sash', code: 'MCI' } },
];

const FALLBACK_PALETTES: ClubTheme[] = [
  { primary: '#2F5F7E', secondary: '#1E3F54', ink: '#FFFFFF', accent: '#93C5FD', pattern: 'sash' },
  { primary: '#2E3136', secondary: '#14161A', ink: '#FFFFFF', accent: '#DFE1E4', pattern: 'sash' },
  { primary: '#8A5A0B', secondary: '#664006', ink: '#FFFBEB', accent: '#FDE68A', pattern: 'stripe' },
  { primary: '#A3402B', secondary: '#782B1B', ink: '#FFF7ED', accent: '#FDBA74', pattern: 'sash' },
  { primary: '#4F46E5', secondary: '#3730A3', ink: '#FFFFFF', accent: '#C7D2FE', pattern: 'solid' },
  { primary: '#0F766E', secondary: '#115E59', ink: '#FFFFFF', accent: '#99F6E4', pattern: 'sash' },
];

function clubMonogram(name: string): string {
  const clean = name.trim().replace(/^نادي\s+/i, '').replace(/^(fc|sc|cf|ac|al[\s-]+)\s*/i, '');
  const arStripped = clean.replace(/^ال(?=[أإآابتثجحخدذرزسشصضطظعغفقكلمنهوي])/, '');
  const src = arStripped || clean || name.trim();
  const chars = [...src];
  if (!chars.length) return '';
  if (/[\u0600-\u06FF]/.test(chars[0]!)) return chars[0]!;
  const words = src.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0]![0] ?? ''}${words[1]![0] ?? ''}`.toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

function clubThemeFor(name: string): ClubTheme {
  const found = CLUB_THEMES.find((c) => c.match.test(name));
  if (found) return found.theme;
  let hash = 0;
  for (const ch of name.trim()) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return FALLBACK_PALETTES[hash % FALLBACK_PALETTES.length]!;
}

/** A bespoke heraldic shield crest when no real club logo image could be loaded. */
function ClubCrest({ name }: { name: string }) {
  const theme = clubThemeFor(name);
  const label = theme.code ?? clubMonogram(name);
  const clipId = `crest-${name.replace(/[^a-zA-Z0-9\u0600-\u06FF]/g, '').slice(0, 12)}-${label.codePointAt(0) ?? 0}`;
  return (
    <span className="lb-gu-match-crest" aria-hidden="true">
      <svg viewBox="0 0 56 62" fill="none">
        <defs>
          <clipPath id={clipId}>
            <path d="M28 3 50 11v18.5C50 44.2 39.8 54.4 28 59 16.2 54.4 6 44.2 6 29.5V11L28 3Z" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect width="56" height="62" fill={theme.primary} />
          {theme.pattern === 'stripe' && (
            <>
              <rect x="14" y="0" width="9" height="62" fill={theme.secondary} opacity="0.88" />
              <rect x="33" y="0" width="9" height="62" fill={theme.secondary} opacity="0.88" />
            </>
          )}
          {theme.pattern === 'sash' && (
            <path d="M-4 46 54 -6v16L-4 62Z" fill={theme.secondary} opacity="0.55" />
          )}
          {theme.pattern === 'crescent' && (
            <path d="M40 16a13 13 0 1 0 0 24 10 10 0 1 1 0-24Z" fill={theme.accent ?? '#FFFFFF'} opacity="0.22" />
          )}
          <rect x="0" y="0" width="56" height="22" fill="#FFFFFF" opacity="0.08" />
        </g>
        <path
          d="M28 3 50 11v18.5C50 44.2 39.8 54.4 28 59 16.2 54.4 6 44.2 6 29.5V11L28 3Z"
          stroke={theme.accent ?? 'rgba(255,255,255,0.45)'}
          strokeWidth="2"
        />
        <text
          x="28"
          y="36"
          textAnchor="middle"
          fill={theme.ink}
          fontSize={label.length > 2 ? '14' : '19'}
          fontWeight="800"
          fontFamily="inherit"
        >
          {label}
        </text>
      </svg>
    </span>
  );
}

/** A side's badge: official logo image when available, with graceful fallback to a bespoke club crest shield. */
function MatchBadge({ side }: { side: MatchProps['home'] }) {
  const [failed, setFailed] = useState(false);
  if (!failed && side.logo && /^(https:|data:image\/)/.test(side.logo)) {
    return (
      <span className="lb-gu-match-logo-wrap">
        <img className="lb-gu-match-logo" src={side.logo} alt={side.name} loading="lazy" onError={() => setFailed(true)} />
      </span>
    );
  }
  return <ClubCrest name={side.name} />;
}

/**
 * A match's score box (item 75): the home side at the start, the score in the middle, the away side at the end, so in
 * Arabic the home side sits on the right with its own score beside it; then who scored under each side, and a footer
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
  const hasFooter = !!(p.date || p.venue || p.source || p.unconfirmed || p.url);
  return (
    <div className="lb-gu-match">
      <div className="lb-gu-match-top">
        {p.competition && <span className="lb-gu-muted" dir={dirOf(p.competition)}>{p.competition}</span>}
        <span className="lb-gu-badge" data-tone={tone}>{t(`labib.genui.match.${p.status}`)}{p.status === 'live' && p.minute ? <bdi>&nbsp;{p.minute}′</bdi> : null}</span>
      </div>
      <div className="lb-gu-match-row">
        {side(p.home)}
        <div className="lb-gu-match-score-box">
          <div className="lb-gu-match-score lb-gu-num" aria-label={played ? `${p.home.name} ${p.home.score}, ${p.away.name} ${p.away.score}` : undefined}>
            {played ? <><span>{p.home.score}</span><span className="lb-gu-match-dash" aria-hidden="true">–</span><span>{p.away.score}</span></> : <span className="lb-gu-match-dash" aria-hidden="true">–</span>}
          </div>
          {p.note && <div className="lb-gu-match-note" dir={dirOf(p.note)}>{p.note}</div>}
        </div>
        {side(p.away)}
      </div>
      {(p.home.scorers?.length || p.away.scorers?.length) ? <div className="lb-gu-match-scorers">{goals(p.home)}{goals(p.away, true)}</div> : null}
      {hasFooter && (
        <div className="lb-gu-match-foot">
          <div>
            {(p.date || p.venue) && (
              <div className="lb-gu-match-meta">
                {p.date && <span><bdi>{p.date}</bdi></span>}
                {p.venue && <span><bdi>{p.venue}</bdi></span>}
              </div>
            )}
            <SourceLine source={p.source} unconfirmed={p.unconfirmed} />
          </div>
          {p.url && <button type="button" className="lb-gu-link" onClick={() => env.openUrl(p.url!)}>{t('labib.genui.open')} ↗</button>}
        </div>
      )}
    </div>
  );
}
