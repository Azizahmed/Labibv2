'use client';
/**
 * What the subscriber's page is made of: the panel at its side, the house its cloud computer is shown as, and one view
 * for each section. They only show; components/pages/AccountPortal.tsx asks the server and does what is pressed.
 */
import { useState } from 'react';
import type { MarkEyes } from '@labib/brand';
import { Crest, Windows } from './Crest';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { Mark } from './Mark';
import { Sadu } from './Sadu';
import { EmailStatus } from './VerifyEmail';
import { Words } from './Words';
import { fmtDate, fmtDateTime, fmtSar } from '@/lib/api';
import {
  computerState, paymentState, planName, photosLeft, planState, purposeName, say, voiceLeft, voiceLength,
  type AccountPart, type AccountWord, type PhotoAllowance, type Tone, type VoiceAllowance,
} from '@/lib/accountWords';
import type { AccountEmail } from '@/lib/verifyEmail';
import { PERSONAL, yearly } from '@/lib/plans';
import { STRIP } from '@/lib/sadu';
import { href, WEB_APP } from '@/lib/site';
import { num, t, tn, type Lang } from '@/lib/strings';

export type Interval = 'monthly' | 'yearly';
interface Price { amount: number }
export interface Subscription {
  plan: string;
  interval: Interval;
  status: string;
  periodEnd?: number;
  cancelAtPeriodEnd?: boolean;
  /** its last renewal wasn't paid: the day it stops */
  pastDueEndsAt?: number;
  trialEndsAt?: number;
  /** given for nothing by Labib's owner: nothing to pay, cancel or change */
  free?: boolean;
  scheduledChange?: { plan: string; interval: Interval; at: number };
  offer?: { price: Price; regular: Price; monthsLeft?: number };
}
export interface Computer {
  state: string;
  /** (its `region` isn't shown: the server says "sa" of every computer, and not every one is in Saudi Arabia) */
  computer?: { id: string; shape?: { cpu: number; memory: number; disk: number }; version?: number };
  fix?: { latestVersion: number; upToDate: boolean };
  repair?: { kind: string; state: string };
}
export interface TeamItem { team: { id: string; name: string; plan?: string; members?: number }; computer?: { state: string } }
export interface Overview {
  account: AccountEmail & { id: string; name?: string | null; phone?: string | null; subscription?: Subscription | null };
  computer?: Computer;
  teams?: TeamItem[];
}
export interface Payment { id: string; at: number; purpose: string; amount: number; status: string; plan: string | null; refundedHalalas: number; /** its tax invoice, once one was issued */ invoice?: { number: string; url: string | null } | null }
export interface Backup { id: string; kind: string; createdAt: number; sizeBytes?: number }
/** what a plan change does, before it is agreed to (`POST /v1/billing/change-plan/preview`) */
export interface PlanPreview { when: 'immediate' | 'scheduled'; effectiveAt: number; chargeNow?: Price; recurring?: Price }

/** a question that just opened takes the keyboard (one function, so it runs once and not at every redraw) */
const focusIt = (el: HTMLElement | null) => el?.focus();

export const State = ({ words, tone }: { words: string; tone: Tone }) => <span className={`state ${tone}`}>{words}</span>;
const Badge = ({ icon, color, size = 18 }: { icon: IconName; color: string; size?: number }) => <span className="tint" style={{ background: color }}><Icon name={icon} size={size} /></span>;

/* ------------------------------------------------------------------------------------------------ the side panel */

const PARTS: [AccountPart, IconName, string][] = [['overview', 'cloud', '#6cb7d8'], ['plan', 'store', '#e2b948'], ['billing', 'note', '#a894e0'], ['support', 'chat', '#7cc08f'], ['profile', 'user', '#ef9a55']];

export function Side({ lang, account, part, onPart, onSignOut }: {
  lang: Lang; account: Overview['account']; part: AccountPart; onPart: (p: AccountPart) => void; onSignOut: () => void;
}) {
  const first = [...(account.name?.trim() || account.email)][0]!.toLocaleUpperCase();
  return (
    <aside className="side">
      <div className="me-card">
        <span className="arch" aria-hidden="true">{first}</span>
        <div>
          {account.name ? <b><bdi>{account.name}</bdi></b> : null}
          <small title={account.email} dir="ltr">{account.email}</small>
        </div>
      </div>
      <nav aria-label={say(lang, 'parts')}>
        {PARTS.map(([id, icon, color]) => (
          <button key={id} type="button" aria-current={part === id ? 'page' : undefined} onClick={() => onPart(id)}><Badge icon={icon} color={color} />{say(lang, id)}</button>
        ))}
      </nav>
      <button type="button" className="out" onClick={onSignOut}>{say(lang, 'signOut')}</button>
    </aside>
  );
}

/* ---------------------------------------------------------------------------------------------------- the house */

/** the cloud over the house: awake when the computer is ready, looking away while it is set up, else asleep */
const eyesOf = (state: string | undefined): MarkEyes => {
  const tone = computerState(state, 'en').tone;
  return tone === 'ok' ? 'open' : tone === 'wait' ? 'down' : 'closed';
};

function House({ lang, computer, plan, faces, busy, onStart, onPlans, heading }: {
  lang: Lang; computer?: Computer; plan?: string; faces: string[]; busy: boolean; onStart: () => void; onPlans: () => void; heading: React.Ref<HTMLHeadingElement>;
}) {
  const c = computer?.computer;
  const state = computerState(computer?.state, lang);
  const agents = c ? PERSONAL.find((p) => p.id === plan)?.agents : undefined;
  const none = !computer || computer.state === 'none' || computer.state === 'deleted';
  const repairing = !!computer?.repair && !['done', 'failed'].includes(computer.repair.state);
  // lit windows for the agents that may work at once; a dark house when there is no computer
  const lit = state.tone === 'ok' ? agents ?? 0 : 0;
  return (
    <section className="home-card" aria-labelledby="acct-title">
      <Sadu grid={STRIP} cell={3} id="acct-strip" />
      <div className="words">
        <div className="title"><h1 id="acct-title" ref={heading} tabIndex={-1}>{say(lang, 'computer')}</h1><State {...state} /></div>
        {none ? <p>{say(lang, 'none')}</p> : repairing ? <p>{say(lang, 'repairing')}</p> : null}
        {c ? (
          <dl>
            {agents ? <div><dt>{say(lang, 'atOnce')}</dt><dd>{tn(lang, 'plan.agents', agents)}</dd></div> : null}
            {c.shape ? <div><dt>{say(lang, 'storage')}</dt><dd><bdi dir="ltr">{num(c.shape.disk)} GB</bdi></dd></div> : null}
          </dl>
        ) : null}
        <div className="go">
          {none ? (
            <><button type="button" className="btn main" onClick={onPlans}>{say(lang, 'plans')}</button><a className="btn quiet" href={href(lang, '/download/')}>{say(lang, 'download')}</a></>
          ) : computer!.state === 'stopped' ? (
            <button type="button" className="btn main" disabled={busy} onClick={onStart}>{say(lang, 'start')}</button>
          ) : state.tone === 'ok' ? (
            <a className="btn main" href={WEB_APP.url}>{say(lang, 'open')}</a>
          ) : null}
        </div>
      </div>
      <div className="scene-house" aria-hidden="true">
        <Mark kind="cloud" eyes={eyesOf(computer?.state)} />
        <div className="front" data-lit={lit > 0}>
          <Crest id="home" />
          <div className="rooms" style={{ '--room': `${lit > 12 ? 32 : lit > 6 ? 48 : lit > 2 ? 60 : 84}px` } as React.CSSProperties}>
            {lit ? Array.from({ length: lit }, (_, i) => <img key={i} src={faces[i % faces.length]} alt="" width={58} height={58} decoding="async" />) : [0, 1, 2].map((i) => <i key={i} />)}
          </div>
          <div className="ground" />
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------------------------------------- the first view */

/** when the plan renews, ends or is owed, in one line */
function planLine(lang: Lang, s: Subscription): string {
  const at = (ms?: number) => ({ date: fmtDate(ms, lang) });
  if (s.cancelAtPeriodEnd) return say(lang, 'ends', at((s.status === 'past_due' && s.pastDueEndsAt) || s.periodEnd));
  if (s.free) return say(lang, 'free');
  if (s.status === 'past_due') return say(lang, 'due');
  if (s.status !== 'active') return `${planState(s.status, lang).words}.`;
  return s.trialEndsAt ? say(lang, 'trial', at(s.trialEndsAt)) : say(lang, 'renews', at(s.periodEnd));
}

/** one thing that can be done to the computer; it asks before it pauses the agents */
function Care({ lang, icon, color, title, line, go, ask, done, busy, onGo }: {
  lang: Lang; icon: IconName; color: string; title: AccountWord; line: AccountWord; go: AccountWord; ask: AccountWord; done?: string; busy: boolean; onGo: () => void;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <li>
      <Badge icon={icon} color={color} />
      <div><h3>{asking ? say(lang, ask) : say(lang, title)}</h3><p>{say(lang, asking ? 'pauses' : line)}</p></div>
      {done ? <State words={done} tone="ok" /> : asking ? (
        <div className="pair"><button type="button" className="btn sm main" autoFocus onClick={() => { setAsking(false); onGo(); }}>{say(lang, go)}</button><button type="button" className="btn sm" onClick={() => setAsking(false)}>{say(lang, 'cancel')}</button></div>
      ) : <button type="button" className="btn sm" disabled={busy} onClick={() => setAsking(true)}>{say(lang, go)}</button>}
    </li>
  );
}

export function OverviewView({ lang, data, voice, photos, faces, backups, busy, heading, onPart, onStart, onRepair, onBackups }: {
  lang: Lang; data: Overview; voice: VoiceAllowance | null; photos: PhotoAllowance | null; faces: string[]; backups: Backup[] | null; busy: boolean; heading: React.Ref<HTMLHeadingElement>;
  onPart: (p: AccountPart) => void; onStart: () => void; onRepair: (kind: 'update' | 'recover') => void; onBackups: () => void;
}) {
  const sub = data.account.subscription;
  const teams = data.teams ?? [];
  const spoken = voice ? voiceLeft(voice) : null;
  const made = photos?.available ? photosLeft(photos) : null;
  return (
    <>
      <House lang={lang} computer={data.computer} plan={sub?.plan} faces={faces} busy={busy} onStart={onStart} onPlans={() => onPart('plan')} heading={heading} />
      <div className="trio">
        <section aria-labelledby="sum-plan">
          <h2 id="sum-plan">{say(lang, 'plan')}</h2>
          <p className="big">{sub ? planName(sub.plan, lang) : say(lang, 'noPlan')}</p>
          <p>{sub ? planLine(lang, sub) : say(lang, 'noPlanLine')}</p>
          <button type="button" className="link" onClick={() => onPart('plan')}>{say(lang, !sub ? 'plans' : sub.free ? 'planDetails' : 'change')}</button>
        </section>
        {spoken ? (
          <section aria-labelledby="sum-voice">
            <h2 id="sum-voice">{say(lang, 'voice')}</h2>
            <p className="big nums">{voiceLength(spoken.left, lang)}</p>
            <p className="nums">{say(lang, 'voiceOf', { total: voiceLength(spoken.total, lang) })}</p>
            <div className="woven" aria-hidden="true"><span style={{ width: `${Math.round(spoken.share * 100)}%` }}><Sadu grid={STRIP} cell={1.5} id="voice-strip" /></span></div>
            {voice?.plan ? <p className="fine">{say(lang, 'voiceRenews', { date: fmtDate(voice.plan.renewsAt, lang) })}</p> : null}
            {voice?.available && voice.extraHour ? <button type="button" className="link" onClick={() => onPart('plan')}>{say(lang, 'buyMore')}</button> : null}
          </section>
        ) : null}
        {made ? (
          <section aria-labelledby="sum-photos">
            <h2 id="sum-photos">{say(lang, 'photos')}</h2>
            <p className="big nums">{num(made.left)}</p>
            <p className="nums">{say(lang, 'photosOf', { total: num(made.total) })}</p>
            <div className="woven" aria-hidden="true"><span style={{ width: `${Math.round(made.share * 100)}%` }}><Sadu grid={STRIP} cell={1.5} id="photos-strip" /></span></div>
            {photos?.plan ? <p className="fine">{say(lang, 'renewsLeft', { date: fmtDate(photos.plan.renewsAt, lang) })}</p> : null}
            <button type="button" className="link" onClick={() => onPart('plan')}>{say(lang, 'buyMore')}</button>
          </section>
        ) : null}
        <section aria-labelledby="sum-teams">
          <h2 id="sum-teams">{say(lang, 'teams')}</h2>
          <p className="big nums">{num(teams.length)}</p>
          {teams.length ? <ul>{teams.slice(0, 3).map((x) => <li key={x.team.id}><bdi>{x.team.name}</bdi></li>)}</ul> : <p>{say(lang, 'noTeams')}</p>}
        </section>
      </div>
      {data.computer?.computer && ['ok', 'off'].includes(computerState(data.computer.state, lang).tone) ? (
        <section className="box" aria-labelledby="care-title">
          <h2 id="care-title">{say(lang, 'care')}</h2>
          <ul className="care">
            <Care lang={lang} icon="download" color="#6cb7d8" title="update" line="updateLine" go="updateGo" ask="updateAsk" done={data.computer.fix?.upToDate ? say(lang, 'updated') : undefined} busy={busy} onGo={() => onRepair('update')} />
            <Care lang={lang} icon="undo" color="#e98390" title="recover" line="recoverLine" go="recoverGo" ask="recoverAsk" busy={busy} onGo={() => onRepair('recover')} />
            <li>
              <Badge icon="disk" color="#a894e0" />
              <div><h3>{say(lang, 'copies')}</h3><p>{say(lang, 'copiesLine')}</p></div>
              <button type="button" className="btn sm" disabled={busy} aria-expanded={!!backups} onClick={onBackups}>{say(lang, backups ? 'copiesHide' : 'copiesGo')}</button>
              {backups ? (
                <div className="copies">
                  {backups.length ? <ul className="nums">{backups.map((b) => <li key={b.id}><b>{fmtDateTime(b.createdAt, lang)}</b><span>{say(lang, b.kind === 'nightly' ? 'nightly' : 'manual')}</span>{b.sizeBytes ? <bdi dir="ltr">{num(Math.max(1, Math.round(b.sizeBytes / 1e6)))} MB</bdi> : null}</li>)}</ul> : <p>{say(lang, 'noCopies')}</p>}
                </div>
              ) : null}
            </li>
          </ul>
        </section>
      ) : null}
      {teams.length ? (
        <section className="box" aria-labelledby="teams-title">
          <h2 id="teams-title">{say(lang, 'teamComputers')}</h2>
          <table className="sheet">
            <thead><tr><th scope="col">{say(lang, 'teamName')}</th><th scope="col">{say(lang, 'plan')}</th><th scope="col">{say(lang, 'status')}</th></tr></thead>
            <tbody>{teams.map((x) => <tr key={x.team.id}><td><b><bdi>{x.team.name}</bdi></b></td><td data-h={say(lang, 'plan')}>{x.team.plan ? planName(x.team.plan, lang) : '—'}</td><td data-h={say(lang, 'status')}><State {...computerState(x.computer?.state, lang)} /></td></tr>)}</tbody>
          </table>
        </section>
      ) : null}
    </>
  );
}

/* ----------------------------------------------------------------------------------------------------- the plan */

/** the photos and the voice time that are left, and buying more of either; one the server doesn't offer isn't shown */
function Extras({ lang, voice, photos, busy, onBuy }: { lang: Lang; voice: VoiceAllowance | null; photos: PhotoAllowance | null; busy: boolean; onBuy: (what: 'photos' | 'voice') => void }) {
  const row = (what: 'photos' | 'voice', icon: IconName, color: string, left: string, share: number, renewsAt: number | undefined, buy: string) => (
    <li>
      <Badge icon={icon} color={color} />
      <div>
        <h3>{say(lang, what)}</h3>
        <p className="nums">{left}</p>
        <div className="woven" aria-hidden="true"><span style={{ width: `${Math.round(share * 100)}%` }}><Sadu grid={STRIP} cell={1.5} id={`${what}-left`} /></span></div>
        {renewsAt ? <p className="nums">{say(lang, 'renewsLeft', { date: fmtDate(renewsAt, lang) })}</p> : null}
      </div>
      <button type="button" className="btn sm" disabled={busy} onClick={() => onBuy(what)}>{buy}</button>
    </li>
  );
  const p = photos?.available ? photosLeft(photos) : null;
  const v = voice?.available && voice.extraHour ? voiceLeft(voice) : null;
  if (!p && !v) return null;
  return (
    <section className="box" aria-labelledby="extras-title">
      <h2 id="extras-title">{say(lang, 'extras')}</h2>
      <p>{say(lang, 'extrasLine')}</p>
      <ul className="care">
        {p ? row('photos', 'image', '#7ba7e6', say(lang, 'photosLeft', { left: num(p.left), total: num(p.total) }), p.share, photos!.plan?.renewsAt, say(lang, 'buyPhotos', { n: num(photos!.pack.photos), price: fmtSar(photos!.pack.price.amount, lang) })) : null}
        {v ? row('voice', 'voice', '#a894e0', say(lang, 'voiceLeft', { left: voiceLength(v.left, lang), total: voiceLength(v.total, lang) }), v.share, voice!.plan?.renewsAt, say(lang, 'buyVoice', { price: fmtSar(voice!.extraHour!.amount, lang) })) : null}
      </ul>
    </section>
  );
}

/** `code`: where a discount code is typed, above the plans */
export function PlanView({ code, lang, sub, voice, photos, faces, interval, preview, busy, heading, onInterval, onPick, onConfirm, onBack, onRenewal, onOwed, onBuy }: {
  code?: React.ReactNode; lang: Lang; sub?: Subscription | null; voice: VoiceAllowance | null; photos: PhotoAllowance | null; faces: string[]; interval: Interval; preview: { plan: string; data: PlanPreview } | null; busy: boolean; heading: React.Ref<HTMLHeadingElement>;
  onInterval: (i: Interval) => void; onPick: (plan: string) => void; onConfirm: () => void; onBack: () => void; onRenewal: (cancel: boolean) => void;
  onOwed: () => void; onBuy: (what: 'photos' | 'voice') => void;
}) {
  const free = !!sub?.free && sub.status === 'active';
  const status = sub ? planState(sub.cancelAtPeriodEnd ? 'cancelling' : sub.status, lang) : null;
  const owed = sub?.status === 'past_due' && sub.pastDueEndsAt ? sub.pastDueEndsAt : undefined;
  /** a plan that ended is not theirs any more: they are on the free one */
  const ended = !sub || ['expired', 'cancelled', 'failed', 'pending'].includes(sub.status);
  const mustPay = !!sub && !free && ['past_due', 'on_hold'].includes(sub.status);
  const holds = PERSONAL.find((p) => p.id === sub?.plan);
  const cell = (label: AccountWord, value: React.ReactNode) => <div><dt>{say(lang, label)}</dt><dd>{value}</dd></div>;
  return (
    <>
      <h1 className="part-title" ref={heading} tabIndex={-1}>{say(lang, 'plan')}</h1>
      {sub ? (
        <section className="box now" aria-labelledby="now-title">
          <div className="top-row"><h2 id="now-title">{say(lang, 'current')}</h2><State {...status!} /></div>
          <dl className="cells">
            {cell('plan', planName(sub.plan, lang))}
            {holds && !ended ? cell('atOnce', tn(lang, 'plan.agents', holds.agents)) : null}
            {free ? cell('price', say(lang, 'noPlan')) : cell('billed', say(lang, sub.interval))}
            {!free || sub.cancelAtPeriodEnd ? cell(sub.cancelAtPeriodEnd ? 'endsOn' : 'renewsOn', fmtDate((sub.cancelAtPeriodEnd && owed) || sub.periodEnd, lang)) : null}
            {sub.offer ? cell('offerPrice', sub.offer.monthsLeft === 1
              ? say(lang, 'offerOnce', { price: fmtSar(sub.offer.price.amount, lang), regular: fmtSar(sub.offer.regular.amount, lang) })
              : fmtSar(sub.offer.price.amount, lang)) : null}
          </dl>
          {sub.scheduledChange ? <p>{say(lang, 'scheduled', { plan: planName(sub.scheduledChange.plan, lang), date: fmtDate(sub.scheduledChange.at, lang) })}</p> : null}
          {mustPay ? <div className="renewal"><button type="button" className="btn sm main" disabled={busy} onClick={onOwed}>{say(lang, 'payOwed')}</button><p>{say(lang, 'owedLine')}</p></div> : null}
          {ended ? null : free ? <p><Words text={say(lang, 'freeHelp')} /></p> : (
            <div className="renewal">
              <button type="button" className={sub.cancelAtPeriodEnd ? 'btn sm main' : 'btn sm'} disabled={busy} onClick={() => onRenewal(!sub.cancelAtPeriodEnd)}>{say(lang, sub.cancelAtPeriodEnd ? 'keepPlan' : 'cancelRenewal')}</button>
              {sub.cancelAtPeriodEnd ? null : <p>{owed ? say(lang, 'cancelOwed', { date: fmtDate(owed, lang) }) : say(lang, 'cancelLine')}</p>}
            </div>
          )}
        </section>
      ) : (
        <section className="box now" aria-labelledby="now-title">
          <div className="top-row"><h2 id="now-title">{say(lang, 'current')}</h2><State words={say(lang, 'noPlan')} tone="ok" /></div>
          <p>{say(lang, 'freeNow')}</p>
        </section>
      )}
      <Extras lang={lang} voice={voice} photos={photos} busy={busy} onBuy={onBuy} />
      {preview ? (
        <section className="box agree" aria-labelledby="agree-title">
          <h2 id="agree-title" tabIndex={-1} ref={focusIt}>{say(lang, 'confirmTitle', { plan: planName(preview.plan, lang) })}</h2>
          <p>
            {preview.data.when === 'scheduled' ? say(lang, 'payFrom', { date: fmtDate(preview.data.effectiveAt, lang) }) : preview.data.chargeNow?.amount ? say(lang, 'payNow', { price: fmtSar(preview.data.chargeNow.amount, lang) }) : say(lang, 'payNothing')}
            {preview.data.recurring ? ` ${say(lang, 'payThen', { price: fmtSar(preview.data.recurring.amount, lang) })}` : ''}
          </p>
          <div className="pair"><button type="button" className="btn sm main" disabled={busy} onClick={onConfirm}>{say(lang, 'confirmGo')}</button><button type="button" className="btn sm" onClick={onBack}>{say(lang, 'cancel')}</button></div>
        </section>
      ) : null}
      {ended ? code : null}
      <section className="lb choose" aria-labelledby="choose-title">
        <div className="top-row">
          <h2 id="choose-title">{say(lang, 'choose')}</h2>
          <fieldset className="seg"><legend className="sr">{say(lang, 'billed')}</legend>
            {(['monthly', 'yearly'] as const).map((i) => <label key={i}><input type="radio" name="interval" checked={interval === i} onChange={() => onInterval(i)} />{say(lang, i)}{i === 'yearly' ? <> <small>{say(lang, 'yearlyGift')}</small></> : null}</label>)}
          </fieldset>
        </div>
        <ul className="plans">
          {PERSONAL.map((p) => {
            const held = !ended && sub?.plan === p.id;
            const mine = held && (free || sub.interval === interval);
            return (
              <li key={p.id} className={held ? 'plan pick held' : 'plan'} aria-current={held || undefined}>
                <Windows id={p.id} count={p.agents} faces={faces} />
                <h3>{t(lang, `plan.${p.id}`)}{held ? <span className="chip">{say(lang, 'yours')}</span> : null}</h3>
                <p className="price nums"><b>{num(interval === 'yearly' ? yearly(p.monthly) : p.monthly)}</b><span>{t(lang, 'price.currency')}</span><small>{t(lang, interval === 'yearly' ? 'price.perYear' : 'price.perMonth')}</small></p>
                <ul>
                  <li><Icon name="user" size={17} /><span>{tn(lang, 'plan.agents', p.agents)}</span></li>
                  <li><Icon name="voice" size={17} /><span>{tn(lang, 'plan.voice', p.voiceHours)}</span></li>
                  <li><Icon name="image" size={17} /><span>{tn(lang, 'plan.photos', p.photos)}</span></li>
                  <li><Icon name="disk" size={17} /><span>{t(lang, 'plan.storage', { disk: p.shape.disk })}</span></li>
                </ul>
                {mine || free ? null : <button type="button" className={p.recommended ? 'btn main' : 'btn'} disabled={busy} onClick={() => onPick(p.id)} aria-label={`${say(lang, sub ? 'switchTo' : 'subscribe')}: ${t(lang, `plan.${p.id}`)}`}>{say(lang, sub ? 'switchTo' : 'subscribe')}</button>}
              </li>
            );
          })}
        </ul>
        <p className="after"><a className="link" href={href(lang, '/pricing/')}>{say(lang, 'compare')}</a></p>
      </section>
    </>
  );
}

/* ------------------------------------------------------------------------------------- the payments, the person */

export function PaymentsView({ lang, payments, heading }: { lang: Lang; payments: Payment[]; heading: React.Ref<HTMLHeadingElement> }) {
  return (
    <>
      <h1 className="part-title" ref={heading} tabIndex={-1}>{say(lang, 'billing')}</h1>
      {payments.length ? (
        <section className="box" aria-label={say(lang, 'billing')}>
          <table className="sheet nums">
            <thead><tr>{(['what', 'plan', 'date', 'amount', 'status'] as const).map((k) => <th key={k} scope="col">{say(lang, k)}</th>)}</tr></thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td><b>{purposeName(p.purpose, lang)}</b><small>{say(lang, 'order')} <bdi dir="ltr">{p.id}</bdi></small>{p.invoice ? <small>{p.invoice.url ? <a className="link" href={p.invoice.url} target="_blank" rel="noopener noreferrer">{say(lang, 'invoice', { n: p.invoice.number })}</a> : say(lang, 'invoice', { n: p.invoice.number })}</small> : null}</td>
                  <td data-h={say(lang, 'plan')}>{p.plan ? planName(p.plan, lang) : '—'}</td>
                  <td data-h={say(lang, 'date')}>{fmtDate(p.at, lang)}</td>
                  <td data-h={say(lang, 'amount')}><b>{fmtSar(p.amount, lang)}</b>{p.refundedHalalas > 0 ? <small>{say(lang, 'refunded', { price: fmtSar(p.refundedHalalas, lang) })}</small> : null}</td>
                  <td data-h={say(lang, 'status')}><State {...paymentState(p.status, lang)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : <div className="box empty"><Mark eyes="closed" /><p>{say(lang, 'noPayments')}</p></div>}
    </>
  );
}

export function ProfileView({ lang, account, busy, heading, onSave }: { lang: Lang; account: Overview['account']; busy: boolean; heading: React.Ref<HTMLHeadingElement>; onSave: (name: string, phone: string) => void }) {
  const [name, setName] = useState(account.name ?? '');
  const [phone, setPhone] = useState(account.phone ?? '');
  return (
    <>
      <h1 className="part-title" ref={heading} tabIndex={-1}>{say(lang, 'profile')}</h1>
      <form className="box person" onSubmit={(e) => { e.preventDefault(); onSave(name.trim(), phone.trim()); }}>
        <div className="field"><label htmlFor="prof-name">{say(lang, 'name')}</label><input id="prof-name" dir="auto" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></div>
        <div className="field"><label htmlFor="prof-phone">{say(lang, 'phone')}</label><input id="prof-phone" type="tel" dir="ltr" autoComplete="tel" placeholder="05xxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} /></div>
        <div className="field"><span className="lab">{say(lang, 'email')}</span><p className="mail"><bdi dir="ltr">{account.email}</bdi><EmailStatus lang={lang} account={account} /></p></div>
        <button type="submit" className="btn sm main" disabled={busy}>{say(lang, 'save')}</button>
      </form>
    </>
  );
}
