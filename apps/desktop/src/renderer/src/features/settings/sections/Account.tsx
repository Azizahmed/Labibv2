import { useEffect, useState, type ReactNode } from 'react';
import { repairActive, fixOffer, t } from '@appubot/chat-core';
// LABIB: the page in both languages (t('labib.acct.*')), names and counts through Labib's words
import { computerWords, dateWords, iso, joinWords, peopleWords, planWords } from '@labib/ui/accountPages';
import { machineParams, tn } from '../../../lib/i18n';
import type { CloudAccountView, CloudComputer, CloudTeamView } from '@appubot/protocol';
import { ChevronDown, ChevronRight, Cloud, Laptop, LogOut } from '../../../components/ui/icons';
import {
  Badge, Button, Icon, SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, Spinner, cn, type BadgeTone,
} from '../../../components/ui';
// LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
import { useNow } from '../../../lib/hooks';
import { useMacName } from '../../../lib/macName';
import { ui } from '../../../lib/store';
import { fixStart, openDeleteAccount, signOutOfCloud, useCloud } from '../../cloud/cloudAccount'; // LABIB: openDeleteAccount
import { forgetCloud, switchComputer, useCloudLink } from '../../cloud/cloudClient';
import { setCloudOnly, useCloudOnly } from '../../cloud/cloudOnly';
import { runsWords, useSync } from '../../cloud/oneLabib'; // LABIB: one Labib on the person's computers
import { homeAccountLine } from '../../cloud/homeView'; // LABIB: the home (docs/HOME-DESIGN.md)
import { useAgentsComeBack, useHomeInCloud } from '../../cloud/home';
import { TooBigFiles } from '../../cloud/TooBigFiles';
import { askHome } from '../../cloud/HomeStrip';
import { ConfirmEmailForm } from '../../cloud/ConfirmEmail'; // LABIB
import { emailStatus } from '../../cloud/emailAsk'; // LABIB
import { CloudSignIn } from '../../cloud/CloudSignIn';
import { InvitesGroup, PersonAvatar } from '../../cloud/CloudTeams';
import { CloudTile, MacTile, RowIcon } from '../../cloud/PlanParts';
import { FixComputerGroup } from '../../cloud/FixComputer';
import { canWork, cloudPhase, hasPersonalPlan, ownComputerName, phaseWords, planName, teamAsView, type CloudPhase } from '../../cloud/cloudView';
// LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
import { useCloudRefresh } from '../../cloud/useCloudRefresh';
import { errorMessage, localGateway } from '../../../lib/gateway';
import { native } from '../../../lib/native';
import { pushToast } from '../../../lib/store';
import { listWords } from '@labib/ui/appWords';
import { ACCOUNT_BEFORE_TITLE, ACCOUNT_COMPUTERS_TITLE, ACCOUNT_DELETE_TITLE, ACCOUNT_WHERE_TITLE, ACCOUNT_YOU_TITLE, FIX_COMPUTER_TITLE, settingAnchorId } from '../nav';
import { SectionLoading, SettingsEmptyState, SettingsGroup } from './shared';

/*
 * Settings › Account (the redesign, PROPOSAL.md §3.2): who you are (the email, Sign out), your computers (the AppuBot
 * computer with Awake / Asleep, each team's, this Mac by its own name), each with a Manage that holds Fix your computer (Update /
 * Recover / Reset) and nothing else. No "Download my bots" (owner's call, 2026-11-07).
 * LABIB: Delete your account, last, leads to the account's own page (2026-12-25). Watching a computer's screen
 * lives in the right panel's Computer tab, switching computers in the sidebar's switcher; money is Billing's.
 */

const TONE: Partial<Record<CloudPhase, BadgeTone>> = {
  running: 'success', waking: 'accent', provisioning: 'accent', 'past-due': 'warning', ending: 'warning', 'on-hold': 'warning', suspended: 'danger', failed: 'warning',
};
const SPINS: CloudPhase[] = ['provisioning', 'waking'];

/** One computer: its tile, name, state badge and one line; Manage opens its Fix your computer rows under it. */
function ComputerRow({ tile, name, phase, view, line, computer, team, admin = true, action }: {
  tile: ReactNode; name: string; phase?: CloudPhase; view?: CloudAccountView; line: string;
  computer?: CloudComputer; team?: string; admin?: boolean; action?: ReactNode;
}) {
  const now = useNow();
  const back = useAgentsComeBack(team); // LABIB
  const offer = fixOffer(computer, admin);
  // opens by itself while a fix runs, or when asked (a notice's "Fix it", the dev mock's &fixdialog=)
  const [open, setOpen] = useState(() => (!team && !!fixStart.kind) || repairActive(computer?.repair));
  useEffect(() => { if (repairActive(computer?.repair)) setOpen(true); }, [computer?.repair]);
  const words = phase ? phaseWords(phase, view, now, back) : null; // LABIB
  return (
    <>
      <div className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
        {tile}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className={cn(SETTINGS_ROW_TITLE, 'truncate')}>{name}</h3>
            {words ? (
              <Badge tone={TONE[phase!] ?? 'neutral'}>
                {SPINS.includes(phase!) ? <Spinner size={10} /> : null}{words.label}
              </Badge>
            ) : null}
          </div>
          <p className={cn('mt-0.5', SETTINGS_ROW_DESCRIPTION)}>{line}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {action}
          {offer.show ? (
            <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
              {t('labib.acct.manage')}
              <Icon icon={open ? ChevronDown : ChevronRight} size={12} className="text-muted" />
            </Button>
          ) : null}
        </div>
      </div>
      {open && offer.show ? (
        <div id={team ? undefined : settingAnchorId(FIX_COMPUTER_TITLE)} className="scroll-mt-24 bg-[color-mix(in_srgb,var(--ab-fg)_2%,transparent)]">
          {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
          <p className={cn(SETTINGS_ROW, 'pb-0 text-note font-medium text-fg')}>{t('labib.acct.fixTitle')}</p>
          <FixComputerGroup computer={computer} team={team} admin={admin} inline />
        </div>
      ) : null}
    </>
  );
}


/** what the computer row says under its name: the plan and the benefit, or what's going on */
function ownLine(view: CloudAccountView, phase: CloudPhase, one: boolean, home?: 'cloud' | 'computer', back = false): string {
  const sub = view.account?.subscription;
  // LABIB: the plan as the site names it
  const plan = view.computer?.plan ? planWords(view.computer.plan.id, view.computer.plan.name) : (sub ? planName(view, sub.plan) : '');
  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
  if (phase === 'running' || phase === 'asleep' || phase === 'stopped') return joinWords([plan, home === 'cloud' ? t('labib.acct.home.cloudLine') : home ? '' : t(one ? 'labib.acct.one.cloudLine' : 'labib.acct.ownLine')]); // LABIB
  return phaseWords(phase, view, Date.now(), back).line || plan;
}

function ComputersGroup({ view }: { view: CloudAccountView }) {
  const phase = cloudPhase(view);
  const personal = view.signedIn && hasPersonalPlan(view) && phase !== 'deleted';
  const teams = view.signedIn ? (view.teams ?? []) : [];
  const macName = useMacName();
  const cloudOnly = useCloudOnly().inEffect;
  // LABIB: one Labib on the person's computers: that it is one, and where it runs now; before that, what it waits for
  const sync = useSync((s) => s.status);
  const one = !!sync?.one && personal;
  const onOwn = useCloudLink((s) => s.computer === 'cloud' && !s.team);
  // LABIB: with a home there is one line, where Labib works, and nothing to open or choose (docs/HOME-DESIGN.md)
  const home = sync?.home;
  const back = useAgentsComeBack();
  const inCloud = useHomeInCloud();
  const about = home ? homeAccountLine(sync, inCloud || home.where !== 'cloud') : one ? [t('labib.acct.one.line'), runsWords(sync) ? `${runsWords(sync)}.` : ''].filter(Boolean).join(' ')
    : personal && sync?.waiting ? t(sync.waiting === 'busy' ? 'labib.acct.one.waitBusy' : 'labib.acct.one.waitCloud') : undefined;
  const m = machineParams();
  const macLine = home ? t(home.here ? 'labib.acct.home.macWorks' : 'labib.acct.home.macCopy')
    : t(one ? (cloudOnly ? 'labib.acct.one.macCloudOnly' : 'labib.acct.one.macLine') : cloudOnly ? 'labib.acct.macCloudOnly' : 'labib.acct.macFree');
  return (
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    <SettingsGroup title={t('labib.acct.computers')} anchor={ACCOUNT_COMPUTERS_TITLE} description={sync?.tooBig?.count ? <>{about}<TooBigFiles className={about ? 'mt-1' : undefined} /></> : about}>
      {personal ? (
        <ComputerRow
          tile={<CloudTile size={36} />}
          name={ownComputerName(view)}
          phase={phase}
          view={view}
          line={ownLine(view, phase, one && !cloudOnly, home?.where, back)} // LABIB: `home`, `back`
          computer={view.computer}
          // LABIB: it isn't in the switcher then: this is the way to its screen and its agents' sign-ins, and back
          action={!home && one && !cloudOnly && canWork(phase) ? (
            <Button size="sm" variant="ghost" disabled={onOwn} title={t('labib.acct.one.openHint')} onClick={() => void switchComputer('cloud')}>{t('labib.acct.one.open')}</Button>
          ) : undefined}
        />
      ) : null}
      {teams.map((t) => <TeamComputerRow key={t.team.id} view={view} t={t} />)}
      <ComputerRow
        tile={<MacTile size={36} />}
        name={macName}
        // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
        line={macLine}
        // LABIB: "Not now" said to the question at the top of the window: it can be said yes to here
        action={sync?.move?.step === 'ask' ? <Button size="sm" variant="outline" onClick={() => void askHome(true)}>{t('labib.acct.home.useThis', m)}</Button> : undefined}
      />
    </SettingsGroup>
  );
}

/**
 * Where your bots work (2026-11-15): "Only in the cloud" or "Cloud and this Mac", for someone with a cloud computer
 * that can work (and always while it is on, so it can be turned off from either computer). Only in the cloud, this Mac
 * leaves the switchers, its routines and Telegram bots pause and AppuBot opens on the cloud computer; nothing is
 * deleted, and turning it off brings it all back as it was (features/cloud/cloudOnly.ts, chat-core `cloudOnly.ts`).
 */
function WhereGroup() {
  const c = useCloudOnly();
  const macName = useMacName();
  const onMac = useCloudLink((s) => s.computer !== 'cloud');
  const [busy, setBusy] = useState(false);
  const one = useSync((s) => !!s.status?.one); // LABIB: the same agents either way: the choice is what runs them
  if (!c.offered) return null;
  const pick = async (cloudOnly: boolean) => {
    if (busy || cloudOnly === c.chosen) return;
    setBusy(true);
    const saved = await setCloudOnly(cloudOnly);
    setBusy(false);
    // turned on from this Mac's screen: over to the cloud computer at once (Settings stays open)
    const to = c.usable[0];
    if (saved && cloudOnly && onMac && to) void switchComputer('cloud', to.team);
  };
  // LABIB: in the interface's language, the computer's own name set apart
  const m = machineParams();
  const mac = iso(macName);
  const cards = [
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    { on: true, icon: Cloud, title: t('labib.acct.where.cloud'), line: t(one ? 'labib.acct.one.whereCloudLine' : 'labib.acct.where.cloudLine', { mac }) },
    { on: false, icon: Laptop, title: t(one ? 'labib.acct.one.whereBoth' : 'labib.acct.where.both', m), line: t(one ? 'labib.acct.one.whereBothLine' : 'labib.acct.where.bothLine') },
  ];
  const note = c.chosen && !c.inEffect ? t('labib.acct.where.noneCan', { mac }) : t(one ? 'labib.acct.one.whereNote' : 'labib.acct.where.nothingDeleted', m);
  const title = t('labib.acct.where.title');
  return (
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    <SettingsGroup title={title} anchor={ACCOUNT_WHERE_TITLE} description={t(one ? 'labib.acct.one.whereLine' : 'labib.acct.where.line', m)} bare>
      <div role="radiogroup" aria-label={title} className="grid gap-2.5 sm:grid-cols-2">
        {cards.map((o) => {
          const on = o.on === c.chosen;
          return (
            <button
              key={o.title}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={busy}
              onClick={() => void pick(o.on)}
              className={cn(
                // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
                'ab-press squircle relative flex cursor-pointer flex-col items-start gap-2.5 rounded-card p-4 text-start outline-none focus-visible:ring-2 focus-visible:ring-[var(--ab-ring)] disabled:cursor-default',
                on ? 'bg-[color-mix(in_srgb,var(--ab-accent)_8%,var(--ab-surface))] shadow-[inset_0_0_0_2px_var(--ab-accent)]'
                  : 'bg-surface shadow-raised hover:shadow-raised-hover',
              )}
            >
              <RowIcon><Icon icon={o.icon} size={16} /></RowIcon>
              {/* LABIB: the radio at the card's end in either direction (was right-4) */}
              {on && busy ? <Spinner size={14} className="absolute top-4 end-4 text-muted" />
                : <span aria-hidden className={cn('absolute top-4 end-4 size-4 rounded-full border-[1.5px]', on ? 'border-[5px] border-accent' : 'border-[color-mix(in_srgb,var(--ab-fg)_25%,transparent)]')} />}
              <span>
                <span className="block text-copy font-semibold text-fg">{o.title}</span>
                <span className="mt-1 block text-ui leading-5 text-muted">{o.line}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-note leading-5 text-muted">{note}</p>
    </SettingsGroup>
  );
}

/**
 * LABIB: this computer's own agents from before it and the cloud computer became one Labib (docs/SYNC-PLAN.md, Phase 5),
 * while their backup is there: where it is, and bringing them back.
 */
function BeforeGroup() {
  const merged = useSync((s) => s.status?.merged);
  const [busy, setBusy] = useState(false);
  const b = merged?.backup;
  if (!b) return null;
  const count = [b.agents ? tn('labib.app.count.bot', b.agents) : '', b.groups ? tn('labib.app.count.group', b.groups) : ''].filter(Boolean);
  const bring = async () => {
    setBusy(true);
    try {
      const r = await localGateway().call('sync.bringBack', {}, { timeoutMs: 30 * 60_000 });
      if (r.failed.length) pushToast({ level: 'warning', title: t('labib.acct.before.failed'), body: t('labib.acct.before.failedBody', { names: listWords(r.failed) }) });
      else pushToast({ level: 'success', title: t('labib.acct.before.ok') });
    } catch (e) { pushToast({ level: 'error', title: t('labib.acct.before.failed'), body: errorMessage(e) }); }
    setBusy(false);
  };
  return (
    <SettingsGroup title={t('labib.acct.before.title')} anchor={ACCOUNT_BEFORE_TITLE} description={t('labib.acct.before.line', machineParams())}>
      <div className={cn(SETTINGS_ROW, 'flex flex-wrap items-center gap-3')}>
        <div className="min-w-0 flex-1 basis-60">
          <h3 className={SETTINGS_ROW_TITLE}>{t('labib.acct.before.has', { what: listWords(count) })}</h3>
          <p className={cn('mt-0.5', SETTINGS_ROW_DESCRIPTION)}>{merged.broughtBack ? t('labib.acct.before.done', { date: dateWords(merged.broughtBack) }) : t('labib.acct.before.backLine')}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => void native().showInFolder(b.path)}>{t('labib.acct.before.show')}</Button>
          {merged.broughtBack ? null : <Button size="sm" variant="outline" loading={busy} onClick={() => void bring()}>{t('labib.acct.before.back')}</Button>}
        </div>
      </div>
    </SettingsGroup>
  );
}

function TeamComputerRow({ view, t: tm }: { view: CloudAccountView; t: CloudTeamView }) {
  const tv = teamAsView(view, tm); // LABIB: `t` is the strings
  const phase = cloudPhase(tv);
  const plan = tm.team.plan ? planName(view, tm.team.plan) : '';
  const people = tm.team.members;
  const line = joinWords([plan, t('labib.acct.sharedWith', { people: peopleWords(people) }), tm.team.canManage ? t('labib.acct.youAdmin') : '']); // LABIB
  return (
    <ComputerRow
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      tile={<CloudTile team={tm.team.name} size={36} />}
      name={computerWords({ team: tm.team.name })}
      phase={tm.computer ? phase : undefined}
      view={tv}
      line={line}
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      computer={tm.computer}
      team={tm.team.id}
      admin={tm.team.canManage}
      action={(
        <Button size="sm" variant="ghost" onClick={() => ui.openSettings('team')}>
          {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
          {t('labib.acct.team')}
          <Icon icon={ChevronRight} size={12} className="text-muted" />
        </Button>
      )}
    />
  );
}

function YouGroup({ view }: { view: CloudAccountView }) {
  const busy = useCloud((s) => !!s.busy.signOut);
  const email = view.account?.email;
  const name = view.account?.name;
  // LABIB: whether the address is confirmed, and confirming it here
  const status = emailStatus(view.account);
  const badge = status ? <Badge tone={status === 'verified' ? 'success' : 'warning'}>{t(status === 'verified' ? 'labib.acct.email.yes' : 'labib.acct.email.no')}</Badge> : null;
  return (
    <section id={settingAnchorId(ACCOUNT_YOU_TITLE)} className="scroll-mt-24">
      <div className="overflow-hidden rounded-card border border-[color-mix(in_srgb,var(--ab-fg)_6%,transparent)] bg-[color-mix(in_srgb,var(--ab-fg)_1.5%,transparent)]">
        {view.signedIn ? (
          <div className={cn(SETTINGS_ROW, 'flex items-center gap-3 py-4')}>
            {email ? <PersonAvatar email={email} name={name} size={40} photoUrl={view.account?.photoUrl} /> : null}
            <div className="min-w-0 flex-1">
              {/* LABIB: the name or email set apart, the lines in the interface's language */}
              <div className="flex min-w-0 items-center gap-2"><h3 className={cn(SETTINGS_ROW_TITLE, 'selectable truncate')}><bdi>{name ?? email ?? t('labib.acct.signedIn')}</bdi></h3>{name ? null : badge}</div>
              {name && email ? <div className="flex min-w-0 items-center gap-2"><p className={cn('selectable truncate', SETTINGS_ROW_DESCRIPTION)}><bdi dir="ltr">{email}</bdi></p>{badge}</div> : null}
              <p className={cn('mt-0.5', SETTINGS_ROW_DESCRIPTION)}>{t('labib.acct.sameAccount', machineParams())}</p>
            </div>
            {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
            <Button size="sm" variant="outline" icon={LogOut} loading={busy} onClick={async () => { forgetCloud(); await signOutOfCloud(); }}>{t('labib.acct.signOut')}</Button>
          </div>
        ) : <CloudSignIn />}
        {/* LABIB: said calmly under the person, with the code entered right here */}
        {view.signedIn && status === 'unverified' ? (
          <div className={cn(SETTINGS_ROW, 'border-t border-[color-mix(in_srgb,var(--ab-fg)_6%,transparent)] py-4')}>
            <h3 className={SETTINGS_ROW_TITLE}>{t('labib.acct.email.title')}</h3>
            <p className={cn('mt-0.5 mb-3', SETTINGS_ROW_DESCRIPTION)}>{t('labib.acct.email.why')}</p>
            <ConfirmEmailForm />
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** LABIB: deleting the account happens on its page in the browser, which asks again who it is (labib/server http/deletion.ts) */
function DeleteGroup() {
  const busy = useCloud((s) => !!s.busy.deletePage);
  return (
    <SettingsGroup title={t('labib.acct.deleteAccount.title')} anchor={ACCOUNT_DELETE_TITLE}>
      <div className={cn(SETTINGS_ROW, 'flex flex-wrap items-center gap-3')}>
        <p className={cn('min-w-0 flex-1 basis-60', SETTINGS_ROW_DESCRIPTION)}>{t('labib.acct.deleteAccount.line')}</p>
        <Button size="sm" variant="outline" loading={busy} onClick={() => void openDeleteAccount()}>{t('labib.acct.deleteAccount.open')}</Button>
      </div>
    </SettingsGroup>
  );
}

export function AccountSection() {
  const view = useCloud((s) => s.view);
  const supported = useCloud((s) => s.supported);
  useCloudRefresh();
  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
  if (supported === false) return <SettingsEmptyState>{t('labib.acct.updateToSignIn')}</SettingsEmptyState>;
  if (!view) return <SectionLoading />;
  return (
    <div className="space-y-6">
      <YouGroup view={view} />
      {view.signedIn ? <InvitesGroup view={view} /> : null}
      <ComputersGroup view={view} />
      <WhereGroup />
      <BeforeGroup />
      {view.signedIn ? <DeleteGroup /> : null}
    </div>
  );
}
