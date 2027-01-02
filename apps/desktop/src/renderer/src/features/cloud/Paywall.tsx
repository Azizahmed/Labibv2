import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  PAYWALL_WHERE, clampMembers, getLocale, paywallCss, paywallIconPaths, stepPeople, trialDaysOf,
  type CurrentPlan, type PaywallCell, type PaywallIcon, type PaywallKind, type PaywallWhere, type PlanRow,
} from '@appubot/chat-core';
// LABIB: the plan cards in the interface's language; chat-core's English is shared with the phone and the site, so
// Arabic is said by @labib/ui (English comes back exactly as chat-core wrote it)
import {
  customCardWords, freeCardWords, paywallIntervalWords, paywallKindLine, paywallKindWords, paywallPeopleWords, paywallSpecWords, labibPaywallView,
  paywallWhereWords, planWords, teamStartSteps, type PlanOfferWords,
} from '@labib/ui/accountPages';
import { CLOUD_TEAM_MEMBERS, type CloudAccountView, type CloudInterval } from '@appubot/protocol';
import geistUrl from '../../assets/fonts/geist-latin-wght-normal.woff2?url';
import { t } from '@appubot/chat-core';
import { Segmented as SegmentedBar } from '@labib/ui/segmented'; // LABIB: the app's one bar for a row of choices (wave 4)
import { emailSupport } from '../support/support'; // LABIB: support is email only (no Crisp chat), its label through t()
import { keptChoice, paywallStart } from './cloudAccount';
import { Input } from '../../components/ui/Input'; // LABIB
// LABIB: the home: what this computer holds has to fit the plan it goes to (docs/HOME-DESIGN.md)
import { localGateway } from '../../lib/gateway';
import { IS_WEB } from '../../lib/platform';
import { dataBytes, planFitWords } from './homeView';
import { useSync } from './syncStore';
import { TooBigFiles } from './TooBigFiles';
import { SOLD_OUT_TEXT } from './names';

/**
 * The plan cards (Settings › Billing): THE paywall, appubot.com's plan cards, drawn from
 * chat-core `paywall.ts` exactly as the backend's account page draws them (`paywallView` for the cells, `paywallCss`
 * for the site's classes, colours, type and breakpoints, Geist as the site sets it). The control row (Personal | Work
 * at the left; "− 1 person +", whose steps across 1 and 2 switch Personal and Work, and Monthly | Yearly "2 months
 * free" at the right), then one bordered grid of cells: Free first, Pro's or Scale's accent top edge, Custom last on
 * Work, the launch-bonus line under it. Every price is the backend's catalog. A first plan's buttons read
 * "Start 3-day free trial" (chat-core `trialDaysOf`), with the trial's terms said once under the cards. Someone changing a plan sees theirs
 * marked "Current plan" and the others labelled Upgrade / Downgrade / Switch to yearly; what a pick does is the
 * caller's (`onPick`).
 */

export type { CurrentPlan };

export interface PlanChoice {
  kind: PaywallKind; setKind: (k: PaywallKind) => void;
  interval: CloudInterval; setInterval: (i: CloudInterval) => void;
  /** the team size the Work cards are priced for (kept while Personal shows) */
  members: number; setMembers: (n: number) => void;
  /** LABIB: the company's name, asked with a Work plan */
  company: string; setCompany: (name: string) => void;
}

export function usePlanChoice(start: { kind?: PaywallKind; interval?: CloudInterval; members?: number } = {}): PlanChoice {
  const [kept] = useState(keptChoice); // LABIB: after a payment that didn't go through
  const [kind, setKind] = useState<PaywallKind>(start.kind ?? paywallStart.kind ?? kept.kind ?? 'personal');
  const [interval, setInterval] = useState<CloudInterval>(start.interval ?? paywallStart.interval ?? kept.interval ?? 'monthly');
  const [members, setMembersRaw] = useState(() => clampMembers(start.members ?? paywallStart.members ?? kept.members ?? CLOUD_TEAM_MEMBERS.default));
  const [company, setCompany] = useState(paywallStart.company ?? kept.company ?? '');
  return { company, setCompany: (name) => setCompany(name.slice(0, 60)), kind, setKind, interval, setInterval, members, setMembers: (n) => setMembersRaw(clampMembers(n)) };
}

/**
 * LABIB: the site's CSS is written for English (`text-align:left`, the saving's `margin-left`); in an Arabic window
 * the cards start at the right like the rest of the app. Kept here, not in chat-core, which the backend's page shares.
 */
const RTL = '[dir="rtl"] .pw{text-align:start}[dir="rtl"] .pw-save{margin-left:0;margin-inline-start:4px}';
/** LABIB: the pre-launch offer's line under a card's price: a small "50% off" mark, then the sentence, then its last day */
const OFFER = '.pw-offer{display:block;margin-top:6px;font-size:12.5px;line-height:19px;color:var(--pw-accent)}.pw-off{display:inline-block;margin-inline-end:6px;border-radius:9999px;padding:0 8px;background:var(--pw-accent-soft);font-weight:600}.pw-until{display:block;color:var(--pw-muted)}';

/** LABIB: the plan cards in the app's font and in the colours of the theme on screen, light and dark, not the site's. */
const THEME_PW = `
.pw{font-family:var(--font-sans)}
.pw .pw-head h3{font-family:var(--font-heading);font-size:22px;line-height:30px;font-weight:500;letter-spacing:normal}
html:not(.dark) .pw,html.dark .pw{
  --pw-bg:var(--ab-tone-page);
  --pw-card:var(--ab-tone-raised);
  --pw-card-2:var(--ab-surface-2);
  --pw-seg:var(--ab-surface-2);
  --pw-border:color-mix(in srgb,var(--ab-fg) 13%,var(--ab-tone-page));
  --pw-fg:var(--ab-fg);
  --pw-muted:var(--ab-muted);
  --pw-accent:var(--ab-accent-strong);
  --pw-accent-soft:var(--ab-accent-soft);
  --pw-btn-primary:var(--ab-primary);
  --pw-btn-primary-fg:var(--ab-primary-fg);
  --pw-btn-primary-hover:color-mix(in srgb,var(--ab-primary) 90%,var(--ab-fg));
  --pw-btn-soft:var(--ab-surface-3);
  --pw-btn-soft-fg:var(--ab-fg);
  --pw-btn-soft-hover:color-mix(in srgb,var(--ab-fg) 14%,transparent);
}
.pw .pw-btn:focus-visible{box-shadow:0 0 0 2px var(--ab-tone-page),0 0 0 4px var(--ab-ring)}
`;

/** LABIB: the person's own plan, a computer with Labib, and Labib not working in the cloud already: paying moves it up */
function useMovingUp(own: boolean): boolean {
  const up = useSync((s) => s.status?.home?.where === 'cloud');
  return own && !up && !IS_WEB;
}

/** LABIB: a plan too small for what this computer holds says so under its price, with the one that fits */
const NO_FIT = '.pw-nofit{display:block;margin-top:6px;font-size:12.5px;line-height:19px;color:var(--color-warning)}.pw-bigfiles{margin-top:10px;padding:0 4px;font-size:12.5px;line-height:19px;color:var(--pw-muted)}';

/**
 * LABIB: per plan too small for what this computer holds, the line its card says. Asked only where that data would move
 * to the cloud (`ask`, `useMovingUp`).
 */
function useTooBig(view: CloudAccountView, ask: boolean): Record<string, string> {
  const [size, setSize] = useState<number>();
  useEffect(() => {
    if (!ask) return;
    let live = true;
    // unmeasured, the cards say nothing about it (the move itself says when there isn't room)
    void Promise.resolve()
      .then(() => localGateway().call('storage.summary', {}, { timeoutMs: 60_000 }))
      .then((s) => { if (live) setSize(dataBytes(s)); })
      .catch(() => {});
    return () => { live = false; };
  }, [ask]);
  return ask && size !== undefined ? planFitWords(size, view.catalog?.plans ?? [], (p) => planWords(p.id, p.name)) : {};
}

/** the shared stylesheet, once: the site's paywall CSS with the app's light/dark, and the face */
const STYLE = `@font-face{font-family:"Geist Variable";font-style:normal;font-display:swap;font-weight:100 900;src:url(${geistUrl}) format("woff2-variations");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
${paywallCss({ light: 'html:not(.dark) .pw', dark: 'html.dark .pw' })}
${RTL}
${OFFER}
${NO_FIT}
${THEME_PW}`;

export function PlanCards({ view, choice, mode, current, soldOut, blocked, loadingId, onPick, onFree, freeLabel }: {
  view: CloudAccountView;
  choice: PlanChoice;
  /** `buy`: no plan yet (the Personal | Work switch, Free first); `personal`: changing one's own plan; `team`: a team's (the stepper is its seats) */
  mode: 'buy' | 'personal' | 'team';
  current?: CurrentPlan;
  soldOut?: boolean;
  /** why no card can be picked right now (a team smaller than its people), shown under the grid */
  blocked?: string;
  loadingId?: string | null;
  onPick: (card: PaywallCell, interval: CloudInterval, members: number) => void;
  /** first-run setup: the Free card's button goes on with this computer (`freeLabel`); elsewhere it only says "Your plan" */
  onFree?: () => void;
  freeLabel?: string;
}) {
  // a first plan starts with the free trial: a signed-in person's own (none once they've had a plan), else the catalog's
  const trialDays = trialDaysOf(view.catalog, view.signedIn ? (view.account ?? {}) : null);
  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
  // LABIB: the trial's button only on the plans that have one (Starter); the others say Subscribe and go to payment
  const v = labibPaywallView(view.catalog, { mode, kind: choice.kind, interval: choice.interval, members: choice.members, current: current ?? null, soldOut: !!soldOut, blocked: !!blocked, trialDays }); // LABIB
  const movingUp = useMovingUp(mode !== 'team' && v.kind === 'personal'); // LABIB
  const tooBig = useTooBig(view, movingUp); // LABIB
  // LABIB: company plans: "coming soon" until the backend sells them, and the company's name with the first one
  const company = mode === 'buy' && v.kind === 'work';
  const soon = company && !!view.catalog?.work?.soon;
  const nameBox = useRef<HTMLInputElement>(null);
  const [nameless, setNameless] = useState(false);
  const picked = (c: PaywallCell): void => {
    if (company && !choice.company.trim()) { setNameless(true); nameBox.current?.focus(); return; }
    onPick(c, v.interval, v.members);
  };
  const bounds = view.catalog?.work?.members ?? CLOUD_TEAM_MEMBERS;
  // LABIB: counting people never changes Individuals to Businesses or back: only the switch does
  const least = Math.max(v.stepper.min, bounds.min);
  const setPeople = (n: number) => {
    const next = stepPeople(mode, v.kind, n, bounds);
    if (next.kind !== v.kind) choice.setKind(next.kind);
    if (next.members !== undefined) choice.setMembers(next.members);
  };

  const stepper = (
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    <div className="pw-members" role="group" aria-label={t('labib.pw.people')}>
      <button type="button" aria-label={t('labib.pw.fewer')} disabled={v.people <= least} onClick={() => setPeople(v.people - 1)}><Icon name="minus" /></button>
      <output aria-live="off">{paywallPeopleWords(v.people)}</output>
      <button type="button" aria-label={t('labib.pw.more')} disabled={v.people >= v.stepper.max} onClick={() => setPeople(v.people + 1)}><Icon name="plus" /></button>
    </div>
  );

  return (
    <div className="pw" data-row={IS_WEB ? undefined : ''}> {/* LABIB: the desktop keeps one row at any width; a phone's browser stacks the cards */}
      <style>{STYLE}</style>
      {/* LABIB: Individuals | Businesses first, and everything under it follows (the owner, 2027-01-02) */}
      {v.showKinds ? <WhoFor value={v.kind} onChange={choice.setKind} /> : null}
      {soon ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 squircle rounded-card bg-surface-2 px-4 py-3.5 text-start">
          <div className="min-w-0 flex-1 basis-[280px]">
            <p className="text-copy font-medium text-fg">{t('labib.pw.soonTitle')}</p>
            <p className="mt-0.5 text-ui leading-relaxed text-muted">{t('labib.pw.soonLine')}</p>
          </div>
          <button type="button" className="pw-btn" style={{ width: 'auto', paddingInline: 16 }} onClick={emailSupport}>{t('labib.support.email')}</button>
        </div>
      ) : company ? (
        <div className="mb-6 grid gap-x-8 gap-y-5 squircle rounded-card bg-surface-2 px-5 py-5 text-start md:grid-cols-2">
          <div className="flex flex-col gap-4">
            <label className="block">
              <span className="text-ui font-medium text-fg">{t('labib.pw.company')}</span>
              <Input
                ref={nameBox} className="mt-1.5 bg-surface dark:bg-surface-3" value={choice.company} maxLength={60} autoComplete="organization" dir="auto"
                aria-invalid={nameless || undefined} aria-describedby="labib-company-hint"
                onChange={(e) => { choice.setCompany(e.target.value); setNameless(false); }}
              />
              <span id="labib-company-hint" role={nameless ? 'alert' : undefined} className={nameless ? 'mt-1.5 block text-ui text-danger' : 'mt-1.5 block text-ui text-muted'}>{t(nameless ? 'labib.pw.companyMissing' : 'labib.pw.companyHint')}</span>
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-ui font-medium text-fg">{t('labib.pw.peopleCount')}</span>
              {stepper}
            </div>
          </div>
          <div>
            <p className="text-ui font-medium text-fg">{t('labib.pw.how')}</p>
            <ol className="mt-2.5 flex flex-col gap-2.5">
              {teamStartSteps().map((line, i) => (
                <li key={line} className="flex items-start gap-3 text-ui leading-relaxed text-fg-2">
                  <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-surface dark:bg-surface-3 text-ui font-medium text-fg">{i + 1}</span>
                  <span className="min-w-0 flex-1">{line}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      ) : null}
      <div className="pw-controls">
        <span />
        <div className="pw-controls-end">
          {v.showStepper && v.kind === 'work' && !company ? stepper : null}
          {v.intervals.length > 1 ? (
            <Segmented
              label={t('labib.pw.billing')}
              value={v.interval}
              onChange={choice.setInterval}
              // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
              options={v.intervals.map((i) => ({ value: i, label: paywallIntervalWords(i), extra: i === 'yearly' ? <span className="pw-save">{t('labib.pw.saving')}</span> : undefined }))}
            />
          ) : null}
        </div>
      </div>

      <div className="pw-grid">
        <div className="pw-cols" data-cols={v.columns >= 4 ? 4 : v.columns}>
          {v.cells.map((c) => (
            <Cell
              key={c.id}
              name={c.name}
              where="cloud"
              // LABIB: "Everything in Starter, plus" for a plan that builds on another, in the interface's language
              specLabel={paywallSpecWords(v.kind, c.id)}
              highlight={c.highlight}
              off={c.off}
              badge={c.badge ? <span className="pw-badge" data-tone={c.badge.tone}>{c.badge.text}</span> : null}
              // LABIB: the pre-launch offer on a first plan: its line under the price says how long it lasts and what comes after
              price={<Price price={c.price} per={c.per} struck={c.struck} sub={c.sub} offer={c.offer} note={tooBig[c.id]} />}
              blurb={c.blurb}
              cta={(
                <button
                  type="button"
                  className="pw-btn"
                  data-primary={c.button.primary || undefined}
                  disabled={soon || c.button.disabled || loadingId === c.id}
                  aria-busy={loadingId === c.id || undefined}
                  aria-label={c.button.aria}
                  onClick={() => picked(c)}
                >
                  {soon ? t('labib.pw.soon') : c.button.label}
                </button>
              )}
              rows={c.rows}
            />
          ))}
          {v.custom ? <CustomCell /> : null}
        </div>
      </div>

      {movingUp ? <TooBigFiles className="pw-bigfiles" /> : null}
      {v.free ? <FreeCard onPick={onFree} label={freeLabel} /> : null}
      {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
      {blocked ? <p className="pw-warn">{blocked}</p> : soldOut && !current ? <p className="pw-warn">{getLocale() === 'ar' ? t('labib.pw.soldOut') : SOLD_OUT_TEXT}</p> : null}
    </div>
  );
}

/* ---------- the site's controls ---------- */

function Icon({ name, size = 16 }: { name: PaywallIcon; size?: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden
      dangerouslySetInnerHTML={{ __html: paywallIconPaths(name) }}
    />
  );
}

/**
 * LABIB: a radio group in the app's one bar (@labib/ui Segmented, wave 4): arrow keys (← the next one in Arabic) and one
 * tab stop; `extra` sits after an option's words (Yearly's saving).
 */
function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; extra?: ReactNode }[]; onChange: (v: T) => void }) {
  return <SegmentedBar label={label} value={value} onChange={onChange} items={options.map((o) => ({ id: o.value, label: o.label, extra: o.extra }))} />;
}

/** LABIB: Individuals or Businesses, asked before any price, with a line that says who the plans below are for */
function WhoFor({ value, onChange }: { value: PaywallKind; onChange: (k: PaywallKind) => void }) {
  return (
    <div className="mb-6 flex flex-col items-center gap-3 text-center">
      <div className="w-full max-w-[420px]">
        <SegmentedBar size="lg" fill label={t('labib.pw.plansFor')} value={value} onChange={onChange} items={(['personal', 'work'] as const).map((k) => ({ id: k, label: paywallKindWords(k) }))} />
      </div>
      <p aria-live="polite" className="max-w-[560px] text-copy leading-relaxed text-fg-2">{paywallKindLine(value)}</p>
    </div>
  );
}

/* ---------- one plan's cell ---------- */

function Price({ price, per, struck, sub, forever, offer, note }: { price: string; per?: string; struck?: string; sub: string; forever?: boolean; offer?: PlanOfferWords; /** LABIB: this computer's data doesn't fit */ note?: string }) {
  return (
    <>
      <div className="pw-price" data-forever={forever || undefined}>
        {struck ? <span className="pw-struck" aria-hidden="true">{struck}</span> : null}
        <span className="pw-amount">{price}</span>
        {per ? <span className="pw-per">{per}</span> : null}
      </div>
      {/* LABIB: the offer says its later price itself, so the struck-through one above can stay hidden from a screen reader.
          It sits inside the line under the price: the cards share seven rows, and a row of its own would push the list out. */}
      <p className="pw-sub">{sub}{offer ? <span className="pw-offer"><span className="pw-off">{offer.off}</span>{offer.line}{offer.until ? <span className="pw-until">{offer.until}</span> : null}</span> : null}{note ? <span className="pw-nofit">{note}</span> : null}</p>
    </>
  );
}

function Cell({ name, badge, where, specLabel, highlight, off, price, blurb, cta, rows }: {
  name: string; badge?: ReactNode; where: PaywallWhere; specLabel?: string; highlight?: boolean; off?: boolean;
  price: ReactNode; blurb: string; cta: ReactNode; rows: PlanRow[];
}) {
  const w = { ...PAYWALL_WHERE[where], label: paywallWhereWords(where) }; // LABIB
  return (
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    <article className="pw-cell" data-highlight={highlight || undefined} data-off={off || undefined} aria-label={t('labib.pw.planAria', { name })}>
      <div className="pw-head">
        <h3>{name}</h3>
        <span className="pw-tags">
          {badge}
          <span role="img" aria-label={w.label} title={w.label} className="pw-where"><Icon name={w.icon} /></span>
        </span>
      </div>
      {price}
      <p className="pw-blurb">{blurb}</p>
      <div className="pw-cta">{cta}</div>
      {specLabel ? <p className="pw-spec">{specLabel}</p> : null}
      <ul className="pw-rows" data-top={specLabel ? undefined : ''}>
        {rows.map((r) => <li key={r.text}><Icon name={r.icon} />{r.text}</li>)}
      </ul>
    </article>
  );
}

/** Free, as a wide card under the plans: bots on this computer, no account or card. The person's plan until they pick another. */
function FreeCard({ onPick, label }: { onPick?: () => void; label?: string }) {
  const w = { ...PAYWALL_WHERE.own, label: paywallWhereWords('own') }; // LABIB
  const FREE_CARD = freeCardWords(); // LABIB
  return (
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    <section className="pw-free" aria-label={t('labib.pw.planAria', { name: FREE_CARD.name })}>
      <div>
        <div className="pw-head">
          <h3>{FREE_CARD.name}</h3>
          <span className="pw-tags">
            {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
            <span className="pw-badge">{t('labib.pw.current')}</span>
            <span role="img" aria-label={w.label} title={w.label} className="pw-where"><Icon name={w.icon} /></span>
          </span>
        </div>
        <Price price={FREE_CARD.price} per={FREE_CARD.per} sub={FREE_CARD.sub} forever />
        <p className="pw-blurb">{FREE_CARD.blurb}</p>
      </div>
      <ul className="pw-rows">
        {FREE_CARD.rows.map((r) => <li key={r.text}><Icon name={r.icon} />{r.text}</li>)}
      </ul>
      {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
      <div className="pw-free-cta"><button type="button" className="pw-btn" disabled={!onPick} onClick={onPick}>{onPick && label ? label : t('labib.pw.yours')}</button></div>
    </section>
  );
}

/** Custom: bigger or unusual teams, priced in a conversation. */
function CustomCell() {
  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
  const CUSTOM_CARD = customCardWords(); // LABIB
  return (
    <Cell
      name={CUSTOM_CARD.name}
      where="cloud"
      price={<Price price={CUSTOM_CARD.price} sub={CUSTOM_CARD.sub} forever />}
      blurb={CUSTOM_CARD.blurb}
      cta={(
        <div className="pw-cta-stack">
          {/* LABIB: one way to reach Labib's team: email, in place of Crisp's chat */}
          <button type="button" className="pw-btn" onClick={emailSupport}>{t('labib.support.email')}</button>
        </div>
      )}
      rows={CUSTOM_CARD.rows}
    />
  );
}
