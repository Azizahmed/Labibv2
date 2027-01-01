import { useState, type ReactNode } from 'react';
import type { CloudAccountView, CloudInterval, CloudPlanChangePreview, CloudTeamView } from '@appubot/protocol';
import { CLOUD_ENDED_KEEP_DAYS, CLOUD_KEEP_DAYS } from '@appubot/chat-core';
import { t, tn } from '@appubot/chat-core'; // LABIB: the billing page's line in both languages
// LABIB: every line of the page through t() in both languages; prices, dates and counts in the interface's language,
// set apart from the Arabic around them so "SAR 199 + 4 extra seats × SAR 75" keeps its order right to left
import { computerWords, dateWords, intervalWords, keepDaysWords, peopleWords, planWords, priceAWord, priceWords, question, subscriptionOfferWords } from '@labib/ui/accountPages';
import { ChevronRight, CreditCard, Download, ExternalLink, FileText, MoreHorizontal, Users, X } from '../../../components/ui/icons';
import { heading } from '@labib/ui/kashida'; // LABIB: a heading's مدة
import { Badge, Button, Dialog, Icon, Menu, SETTINGS_SECTION_TITLE, SettingsCard, type MenuItem } from '../../../components/ui';
import { useNow } from '../../../lib/hooks';
import { machineParams } from '../../../lib/i18n'; // LABIB: "this Mac" in the interface's language
import { ui } from '../../../lib/store';
import { buyCloud, busyKey, cancelPlanChange, changePlan, openBilling, previewPlanChange, startTakeout, startTeamAgain, useCloud } from '../../cloud/cloudAccount';
import { CloudSignIn } from '../../cloud/CloudSignIn';
import { InviteCard, SeatsDialog } from '../../cloud/CloudTeams';
import { canTakeOut, DeleteNow, TakeoutButton, TakeoutLine } from '../../cloud/KeptComputer'; // LABIB
import { TooBigLeft } from '../../cloud/TooBigFiles'; // LABIB
import { ExtrasCard } from '../../cloud/Extras'; // LABIB: photos and voice minutes
import { PlanCards, usePlanChoice, type CurrentPlan } from '../../cloud/Paywall';
import { Band, CloudTile, LinkRow, MacTile, PlanCardBox, QuietLink, RowIcon, TeamTile, type Fact } from '../../cloud/PlanParts';
import {
  cloudPhase, creditFact, endingText, hasPersonalPlan, ownComputerName, perText, phaseWords, planCard, planMove, planName, planStatus, seatsBreakdown, seatsFree,
  teamAsView, teamCard, yearlySaving, type CloudPhase, type PaywallCard, type PlanMove,
} from '../../cloud/cloudView';
// LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
import { exportOnlyText, onHoldText, teamComputerLong } from '../../cloud/names';
import { useAgentsComeBack } from '../../cloud/home'; // LABIB
import { useCloudRefresh } from '../../cloud/useCloudRefresh';
import { BILLING_EXTRAS_TITLE, BILLING_PLAN_TITLE, BILLING_PLANS_TITLE, BILLING_TEAMS_TITLE, settingAnchorId } from '../nav';
import { SectionLoading, SettingsEmptyState } from './shared';

/*
 * Settings › Billing (the 2026-11-05 revamp, direction A "Plan cards", after Vercel's and Cursor's billing pages):
 *  - invites waiting for this person on top, each a card with Decline / Join;
 *  - Your plan(s): a card per computer: the person's own ("Sarthak’s Cloud Computer") and each team's with a cloud tile (a team's in its colour), or Free
 *    on this Mac. A card has a status badge, one action (Change plan) and a ⋯ menu, a coloured band when something
 *    needs the person (a failed payment: Update card; ending: Keep my plan; a downgrade waiting: Keep <plan>), and a
 *    strip of facts: price (a team's as base + extra seats), next charge, seats with a meter, the launch bonus with one;
 *  - Change plan opens the site's plan cards under the list; picking one previews the change, then makes it;
 *  - no plan of their own: the plan cards (a team member gets one quiet row that opens them); on Free (no team) the
 *    plan cards come first and "Your plan · Free" under them;
 *  - Payments: payment method and invoices, both on Dodo's secure page; Teams: Start a team (Start another team once on one: a person may run several). Cancel plan lives in each plan card's ⋯ menu.
 */

/** which plan's cards are open under the list: the person's own, a team's (its id), or a new team's */
type Chooser = { kind: 'own' } | { kind: 'team'; team: string } | { kind: 'new-team' } | null;

/** what a plan change will do, asked before it's made */
interface Pending { title: string; confirm: string; preview: CloudPlanChangePreview; run: () => Promise<unknown> }

const scrollTo = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));

function Section({ id, title, description, action, children }: { id?: string; title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section id={id ?? settingAnchorId(title)} className="flex scroll-mt-24 flex-col gap-3">
      <div>
        <div className="flex min-h-7 items-center justify-between gap-4">
          {/* LABIB: drawn with its مدة, read out without it, as SettingsGroup's */}
          <h2 className={SETTINGS_SECTION_TITLE} {...heading(title)} />
          {action}
        </div>
        {description ? <p className="text-ui leading-5 text-muted">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

function MoreMenu({ items, label }: { items: (MenuItem | 'separator')[]; label: string }) {
  if (!items.length) return null;
  return <Menu align="end" items={items} trigger={(p) => <Button {...p} size="icon-sm" variant="ghost" icon={MoreHorizontal} aria-label={label} />} />;
}

/** The band, the badge and the second fact for a computer's phase (the person's own or a team's). */
function phaseParts(phase: CloudPhase, opts: { plan: string; periodEnd?: number; /** on its free trial until then */ trialEndsAt?: number; /** LABIB: no saved card to renew with */ noCard?: boolean; pastDueEndsAt?: number; exportUntil?: number; team?: string; scheduled?: string[]; onKeep?: () => void; keepLoading?: boolean; portalLoading: boolean; /** LABIB: pays again with a new card (the account page can't change one); a team's goes to its page */ onPay?: () => void; payLoading?: boolean; /** LABIB: the agents come back to their computer (features/cloud/home.ts) */ back?: boolean; /** LABIB: a team's ended plan this person may start again (`gone`: its computer isn't kept any more) */ again?: { run: () => void; loading: boolean; gone: boolean } }, now: number) {
  const fix = (label: string) => <Button size="xs" variant="primary" loading={opts.portalLoading} onClick={() => void openBilling(opts.team)}>{label}</Button>;
  const pay = () => (opts.onPay ? <Button size="xs" variant="primary" loading={opts.payLoading} onClick={opts.onPay}>{t('labib.acct.updateCard')}</Button> : fix(t('labib.acct.updateCard'))); // LABIB
  const who = opts.team ? 'team' : 'own'; // LABIB: whose computer the sentences name
  let band: ReactNode = null;
  let fact: Fact | null = null;
  switch (phase) {
    case 'past-due':
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      band = <Band tone="danger" action={pay()}>{opts.pastDueEndsAt ? t(`labib.acct.band.pastDueBy.${who}`, { date: dateWords(opts.pastDueEndsAt, now) }) : t(`labib.acct.band.pastDue.${who}`)}</Band>;
      fact = { label: t('labib.acct.fact.payment'), value: t('labib.acct.fact.failed'), tone: 'danger', sub: opts.pastDueEndsAt ? t('labib.acct.fact.pauses', { date: dateWords(opts.pastDueEndsAt, now) }) : t('labib.acct.fact.retrying') };
      break;
    case 'on-hold':
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      band = <Band tone="danger" action={pay()}>{opts.back ? onHoldText(opts.exportUntil, now, true) : opts.exportUntil ? t(`labib.acct.band.onHoldUntil.${who}`, { date: dateWords(opts.exportUntil, now) }) : t(`labib.acct.band.onHoldFor.${who}`, { days: keepDaysWords(CLOUD_KEEP_DAYS) })}</Band>;
      fact = { label: t('labib.acct.fact.payment'), value: t('labib.acct.fact.onHold'), tone: 'danger', sub: t('labib.acct.fact.pausedUntilPaid') };
      break;
    case 'ending':
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      band = <Band tone="warning" action={fix(t('labib.acct.keepMyPlan'))}>{opts.back ? endingText(opts.periodEnd, now) : t(`labib.acct.band.ending.${who}`, { plan: opts.plan, date: opts.periodEnd ? dateWords(opts.periodEnd, now) : t('labib.acct.theRenewal'), days: keepDaysWords(CLOUD_ENDED_KEEP_DAYS) })}</Band>;
      fact = { label: t('labib.acct.fact.endsOn'), value: opts.periodEnd ? dateWords(opts.periodEnd, now) : t('labib.acct.fact.atRenewal'), tone: 'warning', sub: t('labib.acct.fact.noMoreCharges') };
      break;
    case 'export-only': case 'suspended':
      band = <Band tone="neutral" action={opts.again ? <Button size="xs" variant="primary" loading={opts.again.loading} onClick={opts.again.run}>{t('labib.acct.startTeamAgain')}</Button> : undefined}>{opts.again?.gone ? t('labib.acct.teamGone') : phase === 'export-only' ? exportOnlyText(opts.plan, opts.exportUntil, now, opts.back) : phaseWords(phase).line}</Band>;
      break;
    default:
      if (opts.scheduled?.length) {
        band = <Band tone="neutral" action={opts.onKeep ? <Button size="xs" variant="outline" loading={opts.keepLoading} onClick={opts.onKeep}>{t('labib.acct.keepPlan', { plan: opts.plan })}</Button> : undefined}>{t('labib.acct.sentences', { text: opts.scheduled.join(t('labib.acct.sentenceJoin')) })}</Band>;
      }
      // on its free trial: nothing charged yet, the first charge the day it ends
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      fact = opts.noCard && opts.periodEnd ? { label: t('labib.acct.fact.paidUntil'), value: dateWords(opts.periodEnd, now), sub: t('labib.acct.fact.noCard') }
        : opts.trialEndsAt ? { label: t('labib.acct.fact.firstCharge'), value: dateWords(opts.trialEndsAt, now), sub: t('labib.acct.fact.freeUntil') }
        : opts.periodEnd ? { label: t('labib.acct.fact.nextCharge'), value: dateWords(opts.periodEnd, now), sub: t('labib.acct.fact.renews') } : null;
  }
  return { band, fact };
}

function OwnPlanCard({ view, phase, onChange, onYearly }: { view: CloudAccountView; phase: CloudPhase; onChange: () => void; onYearly: () => void }) {
  const now = useNow();
  const busy = useCloud((s) => s.busy);
  const back = useAgentsComeBack(); // LABIB
  const card = planCard(view, phase, now);
  const sub = view.account?.subscription;
  if (!card || !sub) return null;
  const name = view.computer?.plan ? planWords(view.computer.plan.id, view.computer.plan.name) : planName(view, sub.plan); // LABIB: as the site names it
  const ended = phase === 'export-only' || phase === 'suspended';
  const price = view.computer?.plan?.price;
  const save = sub.interval === 'monthly' && phase !== 'ending' && !card.attention ? yearlySaving(view, sub.plan) : '';
  const status = planStatus(phase, !!sub.trialEndsAt);
  const credit = view.computer?.credit;
  const { band, fact } = phaseParts(phase, {
    plan: name, periodEnd: sub.periodEnd, ...(sub.noCard ? { noCard: true } : {}), ...(sub.trialEndsAt ? { trialEndsAt: sub.trialEndsAt } : {}), ...(sub.pastDueEndsAt ? { pastDueEndsAt: sub.pastDueEndsAt } : {}), ...(view.account?.exportUntil ? { exportUntil: view.account.exportUntil } : {}),
    scheduled: card.scheduled ? [card.scheduled] : [], onKeep: () => void cancelPlanChange(), keepLoading: !!busy.cancelPlanChange, portalLoading: !!busy.portal, back,
    onPay: () => void buyCloud(sub.plan, sub.interval), payLoading: !!busy.checkout, // LABIB
  }, now);
  const offer = subscriptionOfferWords(sub.offer); // LABIB
  const facts: Fact[] = ended ? [] : [
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    // LABIB: held at the pre-launch offer's price: the plan's own struck through, and how long the offer's lasts (no "save with yearly" beside it)
    { label: t('labib.acct.fact.price'), value: price ? perText(price) : card.price || name, sub: offer ? <><s>{offer.struck}</s> · {offer.line}</> : sub.interval === 'yearly' ? t('labib.acct.fact.billedYearly') : <>{t('labib.acct.fact.billedMonthly')}{save ? <> · <QuietLink onClick={onYearly}>{t('labib.acct.saveYearly', { amount: save })}</QuietLink></> : null}</> },
    ...(fact ? [fact] : []),
    ...(credit ? [(() => { const c = creditFact(credit, now); return { label: t('labib.acct.fact.bonus'), value: c.value, meter: c.fraction, accent: true, sub: c.sub } satisfies Fact; })()] : []),
  ];
  const kept = view.computer?.copy ? view.computer : null; // LABIB: stopped by its plan, and there to be downloaded or deleted
  const menu: (MenuItem | 'separator')[] = ended ? [] : [
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    { label: t('labib.acct.manageBilling'), icon: ExternalLink, onSelect: () => void openBilling() },
    ...(kept || !view.computer?.computer || !canTakeOut() ? [] : [{ label: t('labib.acct.takeout.button'), icon: Download, onSelect: () => void startTakeout() }]), // LABIB
    ...(save ? [{ label: t('labib.acct.switchYearlySave', { amount: save }), onSelect: onYearly }] : []),
    ...(phase !== 'ending' ? ['separator' as const, { label: t('labib.acct.cancelPlan'), danger: true, onSelect: () => void openBilling() }] : []),
  ];
  return (
    <PlanCardBox
      band={band}
      tile={<CloudTile size={44} />}
      title={ownComputerName(view)}
      badges={<>
        <Badge>{name}</Badge>
        {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
        {sub.interval === 'yearly' ? <Badge tone="accent">{intervalWords(sub.interval)}</Badge> : null}
        <Badge tone={status.tone} dot>{status.label}</Badge>
      </>}
      line={[t('labib.acct.yourComputerCap'), card.shape].filter(Boolean).join(' · ')}
      actions={ended && !kept ? null : (
        <>
          {kept ? <><DeleteNow computer={kept} /><TakeoutButton /></> : null}
          {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
          {ended || card.attention || phase === 'ending' ? null : <Button size="sm" variant="outline" onClick={onChange}>{t('labib.acct.changePlan')}</Button>}
          <MoreMenu items={menu} label={t('labib.acct.moreOwn')} />
        </>
      )}
      facts={facts}
    >
      {kept ? <TooBigLeft /> : null}
      <TakeoutLine kept={!!kept} />
    </PlanCardBox>
  );
}

/** LABIB: "This Mac" from "this Mac" (Arabic has no capitals) */
const capFirst = (s: string): string => s.replace(/^./, (c) => c.toUpperCase());

function FreePlanCard() {
  return (
    <PlanCardBox
      tile={<MacTile size={44} />}
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      title={t('labib.acct.free')}
      badges={<Badge>{capFirst(machineParams().thisMachine)}</Badge>}
      line={t('labib.acct.freeLine', machineParams())}
    />
  );
}

function TeamPlanCard({ view, t: tm, onChange, onSeats }: { view: CloudAccountView; t: CloudTeamView; onChange: () => void; onSeats: () => void }) {
  const now = useNow();
  const busy = useCloud((s) => s.busy);
  const team = tm.team; // LABIB: `t` is the strings
  const card = teamCard(view, tm, now);
  const plan = team.plan ? planName(view, team.plan) : '';
  if (!team.canManage) {
    return (
      <PlanCardBox
        tile={<CloudTile team={team.name} size={44} />}
        title={computerWords({ team: team.name })}
        badges={plan ? <Badge>{plan}</Badge> : null}
        // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
        line={team.yourCard ? `${t('labib.acct.memberLine', { people: peopleWords(team.members) })}. ${t('labib.acct.yourCardPays')}` : t('labib.acct.memberLine', { people: peopleWords(team.members) })}
        actions={(
          <>
            {/* LABIB: whoever's card pays can take it off, whatever their place on the team is now */}
            {team.yourCard ? <Button size="sm" variant="outline" iconRight={ExternalLink} loading={!!busy[busyKey('portal', team.id)]} onClick={() => void openBilling(team.id)}>{t('labib.acct.takeCardOff')}</Button> : null}
            <Button size="sm" variant="ghost" onClick={() => ui.openSettings('team')}>{t('labib.acct.openTeam')}<Icon icon={ChevronRight} size={12} className="text-muted" /></Button>
          </>
        )}
      />
    );
  }
  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
  const tv = teamAsView(view, tm);
  // LABIB: a plan that ended and can be started again reads as ended, also when its computer isn't stopped yet or is gone
  const phase = team.startAgain ? 'export-only' : cloudPhase(tv);
  const ended = phase === 'export-only' || phase === 'suspended';
  const sub = team.subscription;
  const status = planStatus(phase, !!sub?.trialEndsAt);
  const free = seatsFree(team);
  const work = team.plan ? view.catalog?.work?.plans.find((p) => p.id === team.plan) : undefined;
  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
  const credit = tm.computer?.credit;
  const { band, fact } = phaseParts(phase, {
    plan: plan || t('labib.acct.teamPlanFallback'), team: team.id, ...(sub ? { periodEnd: sub.periodEnd } : {}), ...(sub?.noCard ? { noCard: true } : {}), ...(sub?.trialEndsAt ? { trialEndsAt: sub.trialEndsAt } : {}), ...(sub?.pastDueEndsAt ? { pastDueEndsAt: sub.pastDueEndsAt } : {}), ...(tm.computer?.exportUntil ? { exportUntil: tm.computer.exportUntil } : {}),
    ...(team.startAgain ? { again: { run: () => void startTeamAgain(team.id), loading: !!busy[busyKey('startAgain', team.id)], gone: !tm.computer || tm.computer.state === 'none' || tm.computer.state === 'deleted' } } : {}), // LABIB
    scheduled: card.scheduled, onKeep: () => void cancelPlanChange(team.id), keepLoading: !!busy[busyKey('cancelPlanChange', team.id)], portalLoading: !!busy[busyKey('portal', team.id)],
  }, now);
  const price = card.per || card.price; // LABIB: "SAR 499 / month" in the interface's language (was a regex on the English)
  const facts: Fact[] = team.plan && !ended ? [ // LABIB: `ended`, here and in the menu and the actions
    { label: t('labib.acct.fact.price'), value: price || plan, sub: seatsBreakdown(view, team) || (work ? '' : undefined) },
    ...(team.seats ? [{
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      label: t('labib.acct.fact.seats'), value: t('labib.acct.seatsUsedShort', { used: team.used, seats: team.seats }), meter: team.used / team.seats,
      sub: <><QuietLink onClick={onSeats}>{t('labib.acct.changeSeats')}</QuietLink>{free ? ` · ${tn('labib.acct.seatsOpen', free)}` : ''}</>,
    } satisfies Fact] : []),
    ...(fact ? [fact] : []),
    ...(credit ? [(() => { const c = creditFact(credit, now); return { label: t('labib.acct.fact.bonus'), value: c.value, meter: c.fraction, accent: true, sub: c.sub } satisfies Fact; })()] : []),
  ] : [];
  const menu: (MenuItem | 'separator')[] = [
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    { label: t('labib.acct.manageBilling'), icon: ExternalLink, onSelect: () => void openBilling(team.id) },
    ...(team.plan && team.seats && !ended ? [{ label: t('labib.acct.changeSeats'), icon: Users, onSelect: onSeats }] : []),
    { label: t('labib.acct.peopleRoles'), onSelect: () => ui.openSettings('team') },
    ...(team.plan && phase !== 'ending' && !ended ? ['separator' as const, { label: t('labib.acct.cancelTeamPlan'), danger: true, onSelect: () => void openBilling(team.id) }] : []),
  ];
  return (
    <PlanCardBox
      band={band}
      tile={<CloudTile team={team.name} size={44} />}
      title={computerWords({ team: team.name })}
      badges={<>
        {plan ? <Badge>{plan}</Badge> : null}
        {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
        {team.interval === 'yearly' ? <Badge tone="accent">{intervalWords(team.interval)}</Badge> : null}
        {team.plan ? <Badge tone={status.tone} dot>{status.label}</Badge> : null}
      </>}
      line={`${teamComputerLong(team.name)} · ${t('labib.acct.youAdmin')}`}
      actions={(
        <>
          {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
          {team.plan && !card.attention && phase !== 'ending' && !ended ? <Button size="sm" variant="outline" onClick={onChange}>{t('labib.acct.changePlan')}</Button> : null}
          {tm.computer?.copy ? <TakeoutButton team={team.id} /> : null}
          <MoreMenu items={menu} label={t('labib.acct.moreFor', { name: computerWords({ team: team.name }) })} />
        </>
      )}
      facts={facts}
    >
      <TakeoutLine team={team.id} kept={!!tm.computer?.copy} />
    </PlanCardBox>
  );
}

/** The cards for a plan being changed (or a new team): opened from a card's Change plan or Start a team. */
function ChooserGroup({ view, chooser, onClose, onPending }: { view: CloudAccountView; chooser: NonNullable<Chooser>; onClose: () => void; onPending: (p: Pending) => void }) {
  const sub = view.account?.subscription;
  const tv = chooser.kind === 'team' ? (view.teams ?? []).find((x) => x.team.id === chooser.team) : undefined; // LABIB: `t` is the strings
  const seats = tv?.team.seats ?? tv?.team.used;
  const current: CurrentPlan | undefined = chooser.kind === 'own' && sub ? { plan: sub.plan, interval: sub.interval }
    : tv?.team.plan ? { plan: tv.team.plan, interval: tv.team.interval ?? 'monthly', ...(seats ? { seats } : {}) } : undefined;
  const choice = usePlanChoice({ kind: chooser.kind === 'own' ? 'personal' : 'work', ...(current ? { interval: current.interval } : {}), ...(seats ? { members: seats } : {}) });
  const [asking, setAsking] = useState<string | null>(null);
  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
  const title = chooser.kind === 'own' ? t('labib.acct.chooser.own') : chooser.kind === 'team' ? (tv ? t('labib.acct.chooser.team', { team: tv.team.name }) : t('labib.acct.chooser.theTeam')) : t('labib.acct.startTeam');
  const used = tv?.team.used ?? 0;
  const blocked = tv && choice.members < used ? t('labib.acct.chooser.blocked', { people: peopleWords(used), team: tv.team.name }) : undefined;

  const pick = async (c: PaywallCard, interval: CloudInterval, members: number) => {
    if (chooser.kind === 'new-team' || !current) { setAsking(c.id); await buyCloud(c.id, interval, choice.kind === 'work' ? members : undefined, choice.company.trim()); setAsking(null); return; }
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    const team = tv?.team.id;
    const order = (team ? view.catalog?.work?.plans : view.catalog?.plans)?.map((p) => p.id) ?? [];
    const move = planMove(order, current, { plan: c.id, interval, ...(team ? { seats: members } : {}) });
    setAsking(c.id);
    const preview = await previewPlanChange(c.id, interval, team, team ? members : undefined);
    setAsking(null);
    if (!preview) return;
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    const label = move === 'seats' ? t('labib.acct.changeTo', { people: peopleWords(members) }) : moveLabel(move, c.name, interval);
    onPending({ title: question(label), confirm: label, preview, run: () => changePlan(c.id, interval, team, team ? members : undefined) });
  };

  return (
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    <Section id="billing-chooser" title={title} action={<Button size="icon-sm" variant="ghost" icon={X} aria-label={t('labib.acct.closePlans')} onClick={onClose} />}>
      {view.catalog ? (
        <PlanCards
          view={view}
          choice={choice}
          mode={chooser.kind === 'own' ? 'personal' : chooser.kind === 'team' ? 'team' : 'buy'}
          current={current}
          blocked={blocked}
          loadingId={asking}
          onPick={(c, i, m) => void pick(c, i, m)}
        />
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      ) : <SettingsEmptyState>{t('labib.acct.plansOffline')}</SettingsEmptyState>}
    </Section>
  );
}

export function BillingSection() {
  const view = useCloud((s) => s.view);
  const supported = useCloud((s) => s.supported);
  const busy = useCloud((s) => s.busy);
  const now = useNow();
  const choice = usePlanChoice();
  const [chooser, setChooser] = useState<Chooser>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [buying, setBuying] = useState<string | null>(null);
  const [showPlans, setShowPlans] = useState(false);
  const [seatsFor, setSeatsFor] = useState<string | null>(null);
  useCloudRefresh();
  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
  if (supported === false) return <SettingsEmptyState>{t('labib.acct.updateToSee')}</SettingsEmptyState>;
  if (!view) return <SectionLoading />;

  const phase = cloudPhase(view);
  const sub = view.account?.subscription;
  const personal = view.signedIn && hasPersonalPlan(view) && !!sub;
  const live = personal && phase !== 'export-only' && phase !== 'suspended';
  const teams = view.signedIn ? (view.teams ?? []) : [];
  const managed = teams.filter((t) => t.team.canManage && t.team.plan);
  const invites = view.signedIn ? (view.account?.invites ?? []) : [];
  const email = view.account?.email;
  const seatsTeam = teams.find((t) => t.team.id === seatsFor);
  const cheapest = (view.catalog?.plans ?? []).map((p) => p.monthly).filter((p) => !!p).sort((a, b) => a!.amount - b!.amount)[0];

  const open = (c: NonNullable<Chooser>) => { setChooser(c); scrollTo('billing-chooser'); };
  const startTeam = () => {
    if (!live) { choice.setKind('work'); setShowPlans(true); scrollTo(settingAnchorId(BILLING_PLANS_TITLE)); return; }
    open({ kind: 'new-team' });
  };
  const buy = async (c: PaywallCard, interval: CloudInterval, members: number) => {
    setBuying(c.id);
    await buyCloud(c.id, interval, choice.kind === 'work' ? members : undefined, choice.company.trim());
    setBuying(null);
  };
  const yearly = async () => {
    if (!sub) return;
    const preview = await previewPlanChange(sub.plan, 'yearly');
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    if (preview) setPending({ title: question(t('labib.acct.switchYearly')), confirm: t('labib.acct.switchYearly'), preview, run: () => changePlan(sub.plan, 'yearly') });
  };
  const confirm = async () => {
    if (!pending) return;
    if (await pending.run()) { setPending(null); setChooser(null); }
  };
  // the person's own plan cards: always without a plan, behind one quiet row for someone already on a team
  // signed out too: the plans are public, and picking one signs in first, then opens its checkout (`buyCloud`)
  const plansOpen = !live && (!teams.length || showPlans || choice.kind === 'work');
  // on Free (signed in, no plan of their own, no team) the plans lead and "Your plan · Free" follows them
  const freeFirst = plansOpen && !personal && !teams.length;

  // the anchor the search and the switcher land on, whatever the group's title says
  const planGroup = (
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    <Section id={settingAnchorId(BILLING_PLAN_TITLE)} title={t(teams.length ? 'labib.acct.yourPlans' : 'labib.acct.yourPlan')}>
      <div className="flex flex-col gap-3">
        {personal ? <OwnPlanCard view={view} phase={phase} onChange={() => open({ kind: 'own' })} onYearly={() => void yearly()} /> : <FreePlanCard />}
        {teams.map((t) => (
          <TeamPlanCard key={t.team.id} view={view} t={t} onChange={() => open({ kind: 'team', team: t.team.id })} onSeats={() => setSeatsFor(t.team.id)} />
        ))}
        {!view.signedIn ? <SettingsCard><CloudSignIn /></SettingsCard> : null}
      </div>
    </Section>
  );

  const plansGroup = plansOpen ? (
    <Section id={settingAnchorId(BILLING_PLANS_TITLE)} title={t(personal ? 'labib.acct.startAgain' : 'labib.acct.getComputer')} description={t('labib.acct.getComputerLine')}>
      {view.catalog ? (
        <PlanCards view={view} choice={choice} mode="buy" soldOut={phase === 'sold-out'} loadingId={busy.checkout ? buying : null} onPick={(c, i, m) => void buy(c, i, m)} />
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      ) : <SettingsEmptyState>{t('labib.acct.plansOffline')}</SettingsEmptyState>}
    </Section>
  ) : view.signedIn && !live ? (
    <div id={settingAnchorId(BILLING_PLANS_TITLE)} className="scroll-mt-24"><SettingsCard>
      <LinkRow
        lead={<CloudTile size={32} />}
        // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
        title={t('labib.acct.ownRow')}
        description={cheapest ? `${t('labib.acct.ownRowLine')} ${t('labib.acct.fromAMonth', { price: priceWords(cheapest) })}` : t('labib.acct.ownRowLine')}
        action={<Button size="sm" variant="outline" onClick={() => setShowPlans(true)}>{t('labib.cloudPromo.seePlans')}</Button>}
      />
    </SettingsCard></div>
  ) : null;

  return (
    <div className="space-y-8">
      {/* LABIB: signed in, but the account couldn't be read (the plans still show): one quiet line, not "Free" alone */}
      {view.signedIn && view.error && !view.account ? <p role="status" className="text-start text-[12px] text-muted-foreground">{t('labib.acct.accountUnread')}</p> : null}
      {invites.length ? <div className="flex flex-col gap-2.5">{invites.map((i) => <InviteCard key={i.id} invite={i} />)}</div> : null}

      {freeFirst ? plansGroup : planGroup}

      {chooser && view.signedIn ? (
        <ChooserGroup key={chooser.kind === 'team' ? chooser.team : chooser.kind} view={view} chooser={chooser} onClose={() => setChooser(null)} onPending={setPending} />
      ) : null}

      {freeFirst ? planGroup : plansGroup}

      {view.signedIn ? (
        // LABIB: what is left of the account's photos and voice minutes, and buying more of either
        <ExtrasCard section={(card) => <Section id={settingAnchorId(BILLING_EXTRAS_TITLE)} title={t('labib.extras.title')} description={t('labib.extras.about')}>{card}</Section>} />
      ) : null}

      {live || managed.length ? (
        // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
        <Section id={settingAnchorId('Payments')} title={t('labib.acct.payments')}>
          <SettingsCard>
            {live ? (
              <>
                <LinkRow
                  lead={<RowIcon><Icon icon={CreditCard} size={16} /></RowIcon>}
                  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
                  title={t('labib.acct.paymentMethod')}
                  description={t('labib.acct.paymentMethodLine')}
                  action={<Button size="sm" variant="outline" iconRight={ExternalLink} loading={!!busy.portal} onClick={() => void openBilling()}>{t('labib.acct.update')}</Button>}
                />
                <LinkRow
                  lead={<RowIcon><Icon icon={FileText} size={16} /></RowIcon>}
                  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
                  title={t('labib.acct.invoices')}
                  description={t('labib.acct.invoicesLine')}
                  action={<Button size="sm" variant="outline" iconRight={ExternalLink} loading={!!busy.portal} onClick={() => void openBilling()}>{t('labib.acct.view')}</Button>}
                />
              </>
            ) : null}
            {managed.map((tv) => (
              <LinkRow
                // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
                key={tv.team.id}
                lead={<TeamTile name={tv.team.name} size={32} />}
                title={t('labib.acct.teamPayments', { team: tv.team.name })}
                description={t('labib.acct.teamPaymentsLine')}
                action={<Button size="sm" variant="outline" iconRight={ExternalLink} loading={!!busy[busyKey('portal', tv.team.id)]} onClick={() => void openBilling(tv.team.id)}>{t('labib.acct.manageBilling')}</Button>}
              />
            ))}
          </SettingsCard>
          {/* LABIB: Labib's billing page, not Dodo Payments; its words through t() in both languages */}
          <p className="-mt-1 text-note leading-5 text-muted">{t('labib.billing.portalNote')}</p>
        </Section>
      ) : null}

      {view.signedIn ? (
        // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
        <Section id={settingAnchorId(BILLING_TEAMS_TITLE)} title={t('labib.acct.teams')}>
          <SettingsCard>
            <LinkRow
              lead={<RowIcon><Icon icon={Users} size={16} /></RowIcon>}
              // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
              title={t(teams.length ? 'labib.acct.startAnother' : 'labib.acct.startTeam')}
              description={`${t(teams.length ? 'labib.acct.startAnotherLine' : 'labib.acct.startTeamLine')}${workFrom(view)}`}
              action={<Button size="sm" variant="outline" onClick={startTeam}>{t('labib.acct.seeWorkPlans')}</Button>}
            />
          </SettingsCard>
          {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
          {teams.length ? null : <p className="-mt-1 text-note leading-5 text-muted">{joinAsk(email)}</p>}
        </Section>
      ) : null}

      {seatsTeam?.team.plan ? <SeatsDialog view={view} t={seatsTeam} open={!!seatsFor} onClose={() => setSeatsFor(null)} /> : null}
      <Dialog
        open={!!pending}
        onClose={() => setPending(null)}
        size="md"
        title={pending?.title ?? ''}
        description={pending ? changeWords(pending.preview, now) : ''}
        footer={(
          <>
            {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
            <Button variant="ghost" onClick={() => setPending(null)}>{t('labib.acct.cancel')}</Button>
            <Button variant="primary" loading={Object.keys(busy).some((k) => k.startsWith('changePlan'))} onClick={() => void confirm()}>{pending?.confirm ?? t('labib.acct.confirm')}</Button>
          </>
        )}
      />
    </div>
  );
}

/** " From $29 a month." for Start a team ('' without the catalog) */
function workFrom(view: CloudAccountView): string {
  const p = (view.catalog?.work?.plans ?? []).map((w) => w.base.monthly).filter((x) => !!x).sort((a, b) => a!.amount - b!.amount)[0];
  return p ? ` ${t('labib.acct.fromAMonth', { price: priceWords(p) })}` : ''; // LABIB: in the interface's language
}

/** LABIB: "Joining one? Ask its admin to invite <email>." with the email set apart (its own colour, left to right) */
function joinAsk(email: string | undefined): ReactNode {
  if (!email) return t('labib.acct.joinAsk', { email: t('labib.acct.yourEmail') });
  const [before, after] = t('labib.acct.joinAsk').split('{email}');
  return <>{before}<bdi dir="ltr" className="text-fg-2">{email}</bdi>{after}</>;
}

/** LABIB: a plan card's button in the interface's language (chat-core `planMoveLabel` is English) */
function moveLabel(move: PlanMove, name: string, interval: CloudInterval): string {
  switch (move) {
    case 'upgrade': return t('labib.acct.move.upgrade', { plan: name });
    case 'downgrade': return t('labib.acct.move.downgrade', { plan: name });
    case 'interval': return t(interval === 'yearly' ? 'labib.acct.switchYearly' : 'labib.acct.switchMonthly');
    case 'seats': return t('labib.acct.changeSeats');
    default: return t('labib.acct.move.yours');
  }
}

/** "$30 is charged now, less what's left of this period. From then on: $89 a month." / "It changes on 5 Dec. …" */
function changeWords(p: CloudPlanChangePreview, now: number): string {
  // LABIB: in the interface's language
  const when = p.when === 'immediate'
    ? (p.chargeNow ? t('labib.acct.change.chargeNow', { amount: priceWords(p.chargeNow) }) : t('labib.acct.change.now'))
    : t('labib.acct.change.on', { date: dateWords(p.effectiveAt, now) });
  return p.recurring ? `${when} ${t('labib.acct.change.then', { price: priceAWord(p.recurring) })}` : when;
}
