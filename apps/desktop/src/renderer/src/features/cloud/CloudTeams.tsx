import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  CLOUD_ENDED_KEEP_DAYS, personInitials, profilePhoto,
  TEAM_LOGINS_MEMBER_NOTE, TEAM_LOGINS_OPTIONS, TEAM_LOGINS_TERMS_NOTE, seatDropOffer,
  workPrice,
} from '@appubot/chat-core';
// LABIB: the Team tab in the interface's language. The components take the team as a prop named `t`, so the strings
// function comes in as `tr`; prices, dates, counts and names come from @labib/ui/accountPages, set apart in Arabic.
import { t as tr, tn } from '@appubot/chat-core';
import {
  computerWords, dateWords, iso, keepDaysWords, peopleWords, perWords, priceAWord, priceWords, teamComputerWords,
} from '@labib/ui/accountPages';
import { CLOUD_TEAM_MEMBERS, cloudTeamHasMemberPanel, type CloudAccountView, type CloudInviteForMe, type CloudPlanChangePreview, type CloudTeamLogins, type CloudTeamRole, type CloudTeamView } from '@appubot/protocol';
import { AlertTriangle, ChevronDown, Copy, KeyRound, LogOut, Minus, MoreHorizontal, Pause, Pencil, Play, Plus, RefreshCw, Search, Trash2, User, UserPlus, X } from '../../components/ui/icons';
import { Badge, Button, CachedImg, Dialog, Icon, Input, Menu, SettingsSegmented, Spinner, Switch, cn, type MenuItem } from '../../components/ui';
import { useNow } from '../../lib/hooks';
import { ui } from '../../lib/store';
import { Segmented } from '@labib/ui/segmented'; // LABIB: the app's one bar for a row of choices (wave 4)
import { SettingsGroup } from '../settings/sections/shared';
import { TEAM_LOGINS_TITLE, TEAM_PEOPLE_TITLE } from '../settings/nav';
import {
  acceptInvite, busyKey, changePlan, declineInvite, inviteToTeam, leaveTeam, loadTeam, openBilling, previewPlanChange, removeMember, renameTeam, resendInvite, suspendMember,
  revokeInvite, setMemberRole, setTeamLogins, useCloud,
} from './cloudAccount';
import { forgetTeamCloud } from './cloudClient';
// LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
import { cloudPhase, inviteEmails, memberRows, planCard, planName, seatCheck, seatsFree, teamAsView } from './cloudView';
import { LinkRow, PlanCardBox, QuietLink, RowIcon, TeamTile, type Fact } from './PlanParts';

/*
 * The team's parts of Settings (Work plans, plan §6.11; the 2026-11-05 revamp, direction A "Plan cards"): the team's
 * card (its tile, rename, Invite people, then people and seats, plan and your role), its people as a list (Everyone |
 * Invited, a search, a role menu and a ⋯ menu per row), the invite dialog (several emails at once; when they don't fit
 * the seats left it offers to add seats, previewed and then charged), the remove dialog ("Also drop their seat" with
 * the new price), AI sign-ins as two choice cards and a danger zone (leave; admins cancel the team's plan). Members see
 * everything read-only. Billing uses the seats dialog and the invite card too, Account the invites.
 */

const isBusy = (k: string, team?: string) => (s: { busy: Partial<Record<string, true>> }) => !!s.busy[busyKey(k, team)];

/**
 * A person's round avatar: their profile picture (`CloudAccount.photoUrl`, https only, loaded without a referrer) when
 * there is one and it loads, else their initials (the name's, else the email's) on a soft tint of their own.
 */
export function PersonAvatar({ email, name, size = 32, dashed, photoUrl }: { email: string; name?: string; size?: number; dashed?: boolean; photoUrl?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const initials = personInitials(email, name);
  let h = 0;
  for (const ch of email) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const src = dashed ? null : profilePhoto(photoUrl, size * 2);
  if (src && broken !== src) {
    return (
      <CachedImg
        aria-hidden
        alt=""
        src={src}
        referrerPolicy="no-referrer"
        draggable={false}
        onError={() => setBroken(src)}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size, background: `hsl(${h} 70% 72%)` }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn('flex shrink-0 items-center justify-center rounded-full font-semibold', dashed ? 'border border-dashed border-[color-mix(in_srgb,var(--ab-fg)_28%,transparent)] text-muted' : 'text-[#111]')}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38), ...(dashed ? {} : { background: `hsl(${h} 70% 72%)` }) }}
    >
      {initials}
    </span>
  );
}

/** One invite addressed to this person: the team's tile, who asked, Decline / Join. */
export function InviteCard({ invite: i }: { invite: CloudInviteForMe }) {
  const busy = useCloud((s) => s.busy);
  const now = useNow();
  return (
    <div className="flex flex-col gap-3 rounded-card border border-[color-mix(in_srgb,var(--ab-accent)_35%,transparent)] bg-[color-mix(in_srgb,var(--ab-accent)_7%,transparent)] p-4 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        <TeamTile name={i.teamName} size={40} />
        <div className="min-w-0">
          {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
          <p className="text-copy leading-5 font-semibold text-fg">{i.invitedBy ? tr('labib.team.invite.by', { who: iso(i.invitedBy), team: iso(i.teamName) }) : tr('labib.team.invite.you', { team: iso(i.teamName) })}</p>
          <p className="text-ui leading-5 text-muted">{tr(i.role === 'admin' ? 'labib.team.invite.asAdmin' : 'labib.team.invite.asMember', { computer: teamComputerWords(i.teamName), date: dateWords(i.expiresAt, now) })}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
        <Button size="sm" variant="ghost" loading={!!busy[busyKey(`decline-${i.id}`)]} onClick={() => void declineInvite(i.id)}>{tr('labib.team.decline')}</Button>
        <Button size="sm" variant="primary" loading={!!busy[busyKey(`accept-${i.id}`)]} onClick={() => void acceptInvite(i.id)}>{tr('labib.team.join', { team: iso(i.teamName) })}</Button>
      </div>
    </div>
  );
}

/** Invites addressed to this person (Settings › Account). */
export function InvitesGroup({ view }: { view: CloudAccountView }) {
  const invites = view.account?.invites ?? [];
  if (!invites.length) return null;
  return (
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    <SettingsGroup title={tr('labib.team.invites')} anchor="Team invites" bare>
      <div className="flex flex-col gap-2.5">{invites.map((i) => <InviteCard key={i.id} invite={i} />)}</div>
    </SettingsGroup>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Seats

/** "−  5 seats  +" */
function SeatStepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="ab-pill squircle inline-flex h-8 items-center overflow-hidden rounded-control bg-surface-2">
      {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
      <Button size="icon-sm" variant="ghost" icon={Minus} aria-label={tr('labib.team.seatFewer')} disabled={value <= min} onClick={() => onChange(value - 1)} className="rounded-e-none" />
      <output className="min-w-[84px] border-x border-[var(--ab-hairline)] px-2 text-center text-copy leading-[30px] font-medium text-fg tabular-nums">{tn('labib.team.seats', value)}</output>
      <Button size="icon-sm" variant="ghost" icon={Plus} aria-label={tr('labib.team.seatMore')} disabled={value >= max} onClick={() => onChange(value + 1)} className="rounded-s-none" />
    </div>
  );
}

/**
 * Admins: change the seats, a preview of what it costs before anything changes (more apply now and are charged for the
 * time left; fewer wait for the renewal).
 */
export function SeatsDialog({ view, t, open, onClose }: { view: CloudAccountView; t: CloudTeamView; open: boolean; onClose: () => void }) {
  const team = t.team;
  const plans = view.catalog?.work?.plans ?? [];
  const work = plans.find((p) => p.id === team.plan);
  const interval = team.interval ?? 'monthly';
  const seatsNow = team.scheduledSeats ?? team.seats ?? team.used;
  const [seats, setSeats] = useState(seatsNow);
  const [preview, setPreview] = useState<CloudPlanChangePreview | null>(null);
  const previewing = useCloud(isBusy('previewPlanChange', team.id));
  const changing = useCloud(isBusy('changePlan', team.id));
  useEffect(() => { if (open) { setSeats(seatsNow); setPreview(null); } }, [open, seatsNow]);
  const check = seatCheck(team, seats, plans);
  const per = work?.perMember[interval];
  const after = work ? workPrice(work, seats, interval) : undefined;
  const dirty = seats !== seatsNow;
  const ask = async () => { const p = await previewPlanChange(team.plan!, interval, team.id, seats); if (p) setPreview(p); };
  const confirm = async () => { if (await changePlan(team.plan!, interval, team.id, seats)) { void loadTeam(team.id); onClose(); } };
  const more = seats > seatsNow;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={preview ? tr(more ? 'labib.team.seats.addQ' : 'labib.team.seats.removeQ', { seats: tn('labib.team.seats', Math.abs(seats - seatsNow)) }) : tr('labib.team.seats.title', { team: iso(team.name) })}
      description={preview
        ? (preview.when === 'immediate'
          // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
          ? (preview.chargeNow
            ? tr('labib.team.seats.nowCharge', { team: iso(team.name), n: seats, charge: priceWords(preview.chargeNow) })
            : tr('labib.team.seats.now', { team: iso(team.name), n: seats }))
          : tr('labib.team.seats.later', { team: iso(team.name), from: seatsNow, date: dateWords(preview.effectiveAt), n: seats }))
        : per ? tr('labib.team.seats.introPer', { price: priceAWord(per) }) : tr('labib.team.seats.intro')}
      footer={(
        <>
          <Button variant="ghost" onClick={preview ? () => setPreview(null) : onClose}>{tr(preview ? 'labib.team.back' : 'labib.acct.cancel')}</Button>
          {preview
            // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
            ? <Button variant="primary" loading={changing} onClick={() => void confirm()}>{tr(preview.when === 'immediate' ? 'labib.team.addSeats' : 'labib.team.lowerAtRenewal')}</Button>
            : <Button variant="primary" disabled={!dirty || !check.ok} loading={previewing} onClick={() => void ask()}>{tr('labib.team.review')}</Button>}
        </>
      )}
    >
      {preview ? (
        // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
        (preview.recurring ?? after) ? <p className="text-copy text-fg-2 tabular-nums">{tr('labib.team.fromThen', { price: priceAWord((preview.recurring ?? after)!) })}</p> : null
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
            <span className="text-copy text-fg-2">{tr('labib.team.onTeamOrInvited', { people: peopleWords(team.used) })}</span>
            <SeatStepper value={seats} min={Math.max(team.minMembers, CLOUD_TEAM_MEMBERS.min)} max={CLOUD_TEAM_MEMBERS.max} onChange={setSeats} />
          </div>
          {dirty ? (
            <p className={cn('text-ui leading-5 tabular-nums', check.ok ? 'text-muted' : 'text-warning')}>
              {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
              {check.ok ? (after ? tr('labib.team.fromThen', { price: priceAWord(after) }) : '') : check.reason}
            </p>
          ) : null}
          {!check.ok && seats > team.maxMembers ? (
            // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
            <div><Button size="sm" variant="outline" onClick={() => { onClose(); ui.openSettings('billing'); }}>{tr('labib.team.changePlanInBilling')}</Button></div>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The team's card

/** The team at the top of Settings › Team: tile, name (admins rename it), Invite people, then people, plan and role. */
export function TeamHeader({ view, t, onInvite, onSeats }: { view: CloudAccountView; t: CloudTeamView; onInvite: () => void; onSeats: () => void }) {
  const team = t.team;
  const admin = team.canManage;
  const now = useNow();
  const [renaming, setRenaming] = useState(false);
  const active = team.people.filter((p) => p.status === 'active').length || team.members;
  const invited = team.people.filter((p) => p.status === 'invited').length;
  const tv = teamAsView(view, t);
  const card = planCard(tv, cloudPhase(tv), now);
  const work = team.plan ? view.catalog?.work?.plans.find((p) => p.id === team.plan) : undefined;
  const interval = team.interval ?? 'monthly';
  const price = work && team.seats ? workPrice(work, team.seats, interval) : undefined;
  const plan = team.plan ? planName(view, team.plan) : '';
  const facts: Fact[] = admin ? [
    {
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      label: tr('labib.team.people'),
      value: invited ? tr('labib.team.peopleInvited', { active, invited }) : peopleWords(active),
      ...(team.seats ? { meter: team.used / team.seats } : {}),
      sub: team.seats ? <>{tr('labib.team.seatsOf', { used: team.used, seats: team.seats })} · <QuietLink onClick={onSeats}>{tr('labib.acct.changeSeats')}</QuietLink></> : undefined,
    },
    {
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      label: tr('labib.team.plan'),
      value: plan ? `${plan}${price ? ` · ${perWords(price)}` : ''}` : tr('labib.team.noPlan'),
      sub: <>{card?.billing ? `${card.billing.replace(/ on /, ' ')} · ` : ''}<QuietLink onClick={() => ui.openSettings('billing')}>{tr('labib.team.billing')}</QuietLink></>,
    },
    { label: tr('labib.team.yourRole'), value: tr('labib.acct.role.admin'), sub: tr('labib.team.adminSub') },
  ] : [
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    { label: tr('labib.team.people'), value: String(active), sub: tr('labib.team.onTeam', { team: iso(team.name) }) },
    { label: tr('labib.team.plan'), value: plan || tr('labib.team.noPlan'), sub: tr('labib.team.adminsBilling') },
    { label: tr('labib.team.yourRole'), value: tr('labib.acct.role.member'), sub: tr('labib.team.memberSub') },
  ];
  return (
    <>
      <PlanCardBox
        tile={<TeamTile name={team.name} size={52} />}
        // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
        title={<span className="text-[17px]">{computerWords({ team: team.name })}</span>}
        badges={admin ? <Button size="icon-xs" variant="ghost" icon={Pencil} aria-label={tr('labib.team.renameAria', { team: iso(team.name) })} onClick={() => setRenaming(true)} /> : null}
        line={tr('labib.team.line', { computer: teamComputerWords(team.name) })}
        actions={admin ? <Button size="md" variant="primary" icon={UserPlus} onClick={onInvite}>{tr('labib.team.invitePeople')}</Button> : null}
        facts={facts}
      />
      {admin ? <RenameDialog t={t} open={renaming} onClose={() => setRenaming(false)} /> : null}
    </>
  );
}

function RenameDialog({ t, open, onClose }: { t: CloudTeamView; open: boolean; onClose: () => void }) {
  const [name, setName] = useState(t.team.name);
  const busy = useCloud(isBusy('rename', t.team.id));
  useEffect(() => { if (open) setName(t.team.name); }, [open, t.team.name]);
  const ok = !!name.trim() && name.trim().length <= 60 && name.trim() !== t.team.name;
  const save = async () => { if (ok && await renameTeam(t.team.id, name.trim())) onClose(); };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      title={tr('labib.team.rename.title')}
      description={tr('labib.team.rename.line')}
      footer={<><Button variant="ghost" onClick={onClose}>{tr('labib.acct.cancel')}</Button><Button variant="primary" disabled={!ok} loading={busy} onClick={() => void save()}>{tr('labib.team.save')}</Button></>}
    >
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label={tr('labib.team.name')} autoFocus className="w-full" />
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// People

/** The role picker on a person's row (admins): "Member ⌄" / "Admin ⌄". */
function RolePicker({ team, id, role, email }: { team: string; id: string; role: CloudTeamRole; email: string }) {
  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
  const label = tr(role === 'admin' ? 'labib.acct.role.admin' : 'labib.acct.role.member');
  return (
    <Menu
      align="start"
      items={(['member', 'admin'] as const).map((r) => ({
        // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
        label: tr(r === 'admin' ? 'labib.acct.role.admin' : 'labib.acct.role.member'),
        hint: <span className="text-[11px] text-muted">{tr(r === 'admin' ? 'labib.team.adminSub' : 'labib.team.memberHint')}</span>,
        current: r === role,
        onSelect: () => { if (r !== role) void setMemberRole(team, id, r); },
      }))}
      trigger={(p) => (
        // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
        <Button {...p} size="sm" variant="outline" aria-label={tr('labib.team.roleOf', { email: iso(email), role: label })}>
          {label}
          <Icon icon={ChevronDown} size={12} className="text-muted" />
        </Button>
      )}
    />
  );
}

const copy = (text: string) => { void navigator.clipboard?.writeText(text).catch(() => {}); };
const ROW_GRID = 'grid grid-cols-[minmax(0,1fr)_104px_112px_28px] items-center gap-3 px-4 py-2.5';
// LABIB: the members panel (item 80, Business and Scale): role, status and last activity each in a column of its own
const PANEL_GRID = 'grid grid-cols-[minmax(0,1fr)_104px_92px_104px_28px] items-center gap-3 px-4 py-2.5';

/** The team's people: everyone sees the list; admins change roles, remove people, resend and take invites back. */
export function PeopleGroup({ view, t }: { view: CloudAccountView; t: CloudTeamView }) {
  const team = t.team;
  const now = useNow();
  const admin = team.canManage;
  const busy = useCloud((s) => s.busy);
  const rows = memberRows(team, now);
  const invitedCount = rows.filter((r) => r.invited).length;
  // LABIB: the members panel (item 80): the admins of a Business or Scale team (by the plan's id) get each member's
  // status and last activity and may suspend one; Team keeps this list as it was. The backend checks both by id.
  const panel = admin && cloudTeamHasMemberPanel(team.plan);
  const suspendedCount = rows.filter((r) => r.suspended).length;
  const [tab, setTab] = useState<'all' | 'invited' | 'suspended'>('all');
  const [query, setQuery] = useState('');
  const [removing, setRemoving] = useState<{ id: string; email: string; invited: boolean } | null>(null);
  const [suspending, setSuspending] = useState<{ id: string; email: string } | null>(null);
  const shown = rows
    .filter((r) => (tab === 'invited' ? r.invited : tab === 'suspended' ? r.suspended : admin || !r.invited))
    .filter((r) => !query.trim() || r.email.toLowerCase().includes(query.trim().toLowerCase()));
  const everyone = admin ? rows.length : rows.filter((r) => !r.invited).length;
  return (
    <SettingsGroup title={tr('labib.team.people')} anchor={TEAM_PEOPLE_TITLE} bare>
      {/* LABIB: the person asking is suspended on this team (item 80) */}
      {team.suspended ? (
        <p role="status" className="mb-3 flex items-start gap-2 rounded-card bg-surface-2 px-4 py-3 text-copy leading-5 text-fg">
          <Icon icon={AlertTriangle} size={15} className="mt-0.5 shrink-0 text-warning" />
          <span>{tr('labib.team.youSuspended')}</span>
        </p>
      ) : null}
      <div className="squircle overflow-hidden rounded-card bg-surface shadow-raised">
        <div className="flex items-center gap-2 border-b border-[color-mix(in_srgb,var(--ab-fg)_6%,transparent)] px-3 py-2.5">
          {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
          {/* LABIB: the app's one bar (@labib/ui Segmented, wave 4) */}
          <Segmented kind="tabs" size="sm" label={tr('labib.team.people')} value={tab} onChange={setTab}
            items={[
              { id: 'all' as const, label: tr('labib.team.everyone'), extra: <span className="text-muted tabular-nums">{everyone}</span> },
              ...(admin && invitedCount ? [{ id: 'invited' as const, label: tr('labib.team.invited'), extra: <span className="text-muted tabular-nums">{invitedCount}</span> }] : []),
              ...(admin && suspendedCount ? [{ id: 'suspended' as const, label: tr('labib.team.suspendedTab'), extra: <span className="text-muted tabular-nums">{suspendedCount}</span> }] : []),
            ]} />
          <span className="flex-1" />
          <label className="relative w-56 max-w-[45%]">
            {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
            <Icon icon={Search} size={14} className="pointer-events-none absolute top-1/2 start-3 -translate-y-1/2 text-muted" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr('labib.team.search')} aria-label={tr('labib.team.search')} className="h-7 w-full ps-8 text-ui" spellCheck={false} />
          </label>
        </div>
        {panel && shown.length ? (
          <div className={cn(PANEL_GRID, 'border-b border-[color-mix(in_srgb,var(--ab-fg)_6%,transparent)] py-1.5 text-note text-muted')}>
            <span>{tr('labib.team.col.member')}</span>
            <span>{tr('labib.team.col.role')}</span>
            <span>{tr('labib.team.col.status')}</span>
            <span>{tr('labib.team.col.lastActive')}</span>
            <span />
          </div>
        ) : null}
        {shown.map((r) => {
          const role = team.people.find((m) => m.id === r.id)?.role ?? 'member';
          const spin = !!(busy[busyKey(`suspend-${r.id}`, team.id)] || busy[busyKey(`role-${r.id}`, team.id)] || busy[busyKey(`remove-${r.id}`, team.id)] || busy[busyKey(`resend-${r.id}`, team.id)] || busy[busyKey(`revoke-${r.id}`, team.id)]);
          const menu: (MenuItem | 'separator')[] = r.invited ? [
            { label: tr('labib.team.resend'), icon: RefreshCw, onSelect: () => void resendInvite(team.id, r.id) },
            { label: tr('labib.team.copyEmail'), icon: Copy, onSelect: () => copy(r.email) },
            'separator',
            // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
            { label: tr('labib.team.takeBackInvite'), icon: X, danger: true, onSelect: () => setRemoving({ id: r.id, email: r.email, invited: true }) },
          ] : [
            { label: tr(role === 'admin' ? 'labib.team.makeMember' : 'labib.team.makeAdmin'), icon: User, onSelect: () => void setMemberRole(team.id, r.id, role === 'admin' ? 'member' : 'admin') },
            { label: tr('labib.team.copyEmail'), icon: Copy, onSelect: () => copy(r.email) },
            'separator',
            // LABIB: the members panel: suspend (never the owner), and let back in on any plan (a team that moved down keeps the way back)
            ...(r.suspended ? [{ label: tr('labib.team.unsuspend'), icon: Play, onSelect: () => void suspendMember(team.id, r.id, false) }]
              : panel && !r.owner ? [{ label: tr('labib.team.suspend'), icon: Pause, onSelect: () => setSuspending({ id: r.id, email: r.email }) }] : []),
            // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
            { label: tr('labib.team.removeFrom', { team: iso(team.name) }), icon: Trash2, danger: true, onSelect: () => setRemoving({ id: r.id, email: r.email, invited: false }) },
          ];
          const status = r.invited ? <Badge tone={r.expired ? 'danger' : 'warning'}>{tr(r.expired ? 'labib.team.expired' : 'labib.team.pending')}</Badge>
            : r.suspended ? <Badge tone="danger">{tr('labib.team.suspended')}</Badge>
            : <Badge tone="success">{tr('labib.team.active')}</Badge>;
          return (
            <div key={r.id} className={cn(panel ? PANEL_GRID : ROW_GRID, 'border-t border-[color-mix(in_srgb,var(--ab-fg)_5%,transparent)] first-of-type:border-t-0')}>
              <div className="flex min-w-0 items-center gap-3">
                <PersonAvatar email={r.email} dashed={r.invited} {...(r.you && view.account ? { name: view.account.name, photoUrl: view.account.photoUrl } : {})} />
                <div className="min-w-0">
                  <p className="flex min-w-0 items-center gap-1.5 text-copy leading-5 font-medium text-fg">
                    {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
                    <bdi dir="ltr" className="selectable truncate">{r.email}</bdi>
                    {r.you ? <span className="shrink-0 font-normal text-muted">{tr('labib.team.you')}</span> : null}
                  </p>
                  {r.invited || panel ? <p className={cn('truncate text-note leading-4', r.expired ? 'text-warning' : 'text-muted')}>{r.line}</p> : null}
                </div>
              </div>
              <div className="justify-self-start">
                {admin && !r.invited ? <RolePicker team={team.id} id={r.id} role={role} email={r.email} />
                  : admin ? <span className="text-ui text-muted">{r.role}</span>
                  : <Badge tone={role === 'admin' ? 'accent' : 'neutral'}>{r.role}</Badge>}
              </div>
              <div className="justify-self-start">
                {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
                {panel || r.invited || r.suspended ? status : <span className="text-ui text-muted tabular-nums">{r.line}</span>}
              </div>
              {panel ? <span className="truncate text-ui text-muted tabular-nums">{r.invited ? '—' : r.lastActive || tr('labib.team.neverActive')}</span> : null}
              <div className="flex justify-end">
                {spin ? <Spinner size={14} className="text-muted" /> : admin && !r.you ? (
                  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
                  <Menu align="end" items={menu} trigger={(p) => <Button {...p} size="icon-xs" variant="ghost" icon={MoreHorizontal} aria-label={tr('labib.team.moreFor', { email: iso(r.email) })} />} />
                ) : null}
              </div>
            </div>
          );
        })}
        {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
        {!shown.length ? <p className="px-4 py-6 text-center text-copy text-muted">{query ? tr('labib.team.noMatch', { query: iso(query) }) : tr('labib.team.empty')}</p> : null}
      </div>
      <RemoveDialog view={view} t={t} removing={removing} onClose={() => setRemoving(null)} />
      <SuspendDialog team={team} suspending={suspending} onClose={() => setSuspending(null)} />
    </SettingsGroup>
  );
}

/** LABIB: the members panel (item 80): suspending someone says what they lose and keep, and is undone from the same menu. */
function SuspendDialog({ team, suspending, onClose }: { team: CloudTeamView['team']; suspending: { id: string; email: string } | null; onClose: () => void }) {
  const busy = useCloud((s) => s.busy);
  const confirm = async () => { if (suspending && await suspendMember(team.id, suspending.id, true)) onClose(); };
  return (
    <Dialog
      open={!!suspending}
      onClose={onClose}
      size="md"
      title={tr('labib.team.suspendQ', { email: iso(suspending?.email ?? '') })}
      description={tr('labib.team.suspendLoses', { team: iso(team.name) })}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{tr('labib.acct.cancel')}</Button>
          <Button variant="danger" loading={!!(suspending && busy[busyKey(`suspend-${suspending.id}`, team.id)])} onClick={() => void confirm()}>{tr('labib.team.suspend')}</Button>
        </>
      )}
    />
  );
}

/** Remove someone or take an invite back, with "Also drop their seat" (on by default) and what the team then pays. */
function RemoveDialog({ view, t, removing, onClose }: { view: CloudAccountView; t: CloudTeamView; removing: { id: string; email: string; invited: boolean } | null; onClose: () => void }) {
  const team = t.team;
  const now = useNow();
  const busy = useCloud((s) => s.busy);
  const [dropSeat, setDropSeat] = useState(true);
  useEffect(() => { if (removing) setDropSeat(true); }, [removing]);
  const plans = view.catalog?.work?.plans ?? null;
  const drop = seatDropOffer(team, plans, now);
  const interval = team.subscription?.interval ?? team.interval ?? 'monthly';
  const per = plans?.find((p) => p.id === team.plan)?.perMember[interval];
  const confirm = async () => {
    if (!removing) return;
    const drops = drop.offer && dropSeat;
    const ok = removing.invited ? await revokeInvite(team.id, removing.id, drops) : await removeMember(team.id, removing.id, drops);
    if (ok) onClose();
  };
  const loading = !!(removing && (busy[busyKey(`remove-${removing.id}`, team.id)] || busy[busyKey(`revoke-${removing.id}`, team.id)]));
  return (
    <Dialog
      open={!!removing}
      onClose={onClose}
      size="md"
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      title={removing?.invited ? tr('labib.team.takeBackQ', { email: iso(removing.email) }) : tr('labib.team.removeQ', { email: iso(removing?.email ?? '') })}
      description={removing?.invited ? tr('labib.team.linkStops') : tr('labib.team.loses', { team: iso(team.name) })}
      footer={(
        <>
          {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
          <Button variant="ghost" onClick={onClose}>{tr('labib.acct.cancel')}</Button>
          <Button variant="danger" loading={loading} onClick={() => void confirm()}>{tr(removing?.invited ? 'labib.team.takeBack' : 'labib.team.remove')}</Button>
        </>
      )}
    >
      {drop.offer ? (
        <label className="flex cursor-pointer items-start gap-3 rounded-card bg-surface-2 p-3">
          {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
          <Switch checked={dropSeat} onChange={setDropSeat} label={tr('labib.team.dropSeatQ')} className="mt-0.5" />
          <span className="min-w-0">
            <span className="block text-copy font-medium text-fg">{tr('labib.team.dropSeat')}</span>
            <span className="block text-note leading-5 text-muted tabular-nums">
              {dropSeat
                // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
                ? tr('labib.team.drop.on', {
                  when: drop.at ? dateWords(drop.at, now) : tr('labib.team.drop.renewal'),
                  seats: drop.to,
                  price: drop.price ? tr('labib.team.drop.price', { price: priceAWord(drop.price) }) : '',
                  saves: per ? tr('labib.team.drop.saves', { price: priceWords(per) }) : '',
                })
                : tr('labib.team.drop.keep', { from: drop.from })}
            </span>
          </span>
        </label>
      ) : (
        // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
        <p className="text-note text-muted">{drop.reason ? tr('labib.team.drop.staysWhy', { why: iso(drop.reason) }) : tr('labib.team.drop.stays')}</p>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Inviting

/**
 * Invite several people at once: emails as chips (commas, spaces or Enter), a role, and when they don't fit the seats
 * left, an offer to add the seats (previewed, then charged for the time left) or a way to a bigger plan.
 */
export function InviteDialog({ view, t, open, onClose }: { view: CloudAccountView; t: CloudTeamView; open: boolean; onClose: () => void }) {
  const team = t.team;
  const [text, setText] = useState('');
  const [emails, setEmails] = useState<string[]>([]);
  const [bad, setBad] = useState<string[]>([]);
  const [role, setRole] = useState<CloudTeamRole>('member');
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState<CloudPlanChangePreview | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const previewing = useCloud(isBusy('previewPlanChange', team.id));
  const changing = useCloud(isBusy('changePlan', team.id));
  useEffect(() => { if (open) { setText(''); setEmails([]); setBad([]); setRole('member'); setPreview(null); } }, [open]);

  const onTeam = useMemo(() => new Set(team.people.map((p) => p.email.toLowerCase())), [team.people]);
  const pending = inviteEmails(text);
  const all = [...emails, ...pending.emails.filter((e) => !emails.includes(e) && !onTeam.has(e))];
  const free = seatsFree(team);
  const short = Math.max(0, all.length - free);
  const plans = view.catalog?.work?.plans ?? [];
  const interval = team.interval ?? 'monthly';
  const per = plans.find((p) => p.id === team.plan)?.perMember[interval];
  const target = (team.scheduledSeats ?? team.seats ?? team.used) + short;
  const check = seatCheck(team, target, plans);

  const commit = (raw = text) => {
    const { emails: got, bad: wrong } = inviteEmails(raw);
    const fresh = got.filter((e) => !emails.includes(e));
    const already = fresh.filter((e) => onTeam.has(e));
    setEmails((cur) => [...cur, ...fresh.filter((e) => !onTeam.has(e) && !cur.includes(e))]);
    setBad((cur) => [...cur, ...wrong, ...already].filter((b, i, a) => a.indexOf(b) === i));
    setText('');
    setPreview(null);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ' ' || e.key === 'Tab') {
      if (text.trim()) { e.preventDefault(); commit(); }
    } else if (e.key === 'Backspace' && !text) {
      if (bad.length) setBad((b) => b.slice(0, -1)); else setEmails((m) => m.slice(0, -1));
    }
  };
  const addSeats = async () => { const p = await previewPlanChange(team.plan!, interval, team.id, target); if (p) setPreview(p); };
  const confirmSeats = async () => { if (await changePlan(team.plan!, interval, team.id, target)) { setPreview(null); await loadTeam(team.id); } };
  const send = async () => {
    commit();
    const list = all;
    if (!list.length || short > 0) return;
    setSending(true);
    const failed: string[] = [];
    for (const email of list) if (!(await inviteToTeam(team.id, email, role))) failed.push(email);
    setSending(false);
    if (failed.length) setEmails(failed); else onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      title={tr('labib.team.inviteTitle', { team: iso(team.name) })}
      description={tr('labib.team.inviteLine', {
        left: free ? tn('labib.team.seatsLeft', free) : tr('labib.team.noSeatsLeft'),
        per: per ? tr('labib.team.eachExtra', { price: priceAWord(per) }) : '',
      })}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{tr('labib.acct.cancel')}</Button>
          <Button variant="primary" disabled={!all.length || short > 0} loading={sending} onClick={() => void send()}>
            {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
            {all.length > 1 ? tn('labib.team.sendInvites', all.length) : tr('labib.team.sendInvite')}
          </Button>
        </>
      )}
    >
      <div className="flex flex-col gap-4">
        <div
          className="flex min-h-16 cursor-text flex-wrap content-start items-center gap-1.5 squircle rounded-control-lg bg-surface-2 p-2 transition-shadow focus-within:shadow-[0_0_0_2px_var(--ab-ring)]"
          onClick={() => input.current?.focus()}
        >
          {emails.map((e) => <Chip key={e} label={e} onRemove={() => setEmails((m) => m.filter((x) => x !== e))} />)}
          {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
          {bad.map((e) => <Chip key={`bad-${e}`} label={e} bad title={tr(onTeam.has(e) ? 'labib.team.alreadyOn' : 'labib.team.notEmail')} onRemove={() => setBad((m) => m.filter((x) => x !== e))} />)}
          <input
            ref={input}
            value={text}
            onChange={(e) => { const v = e.target.value; if (/[,;\s]/.test(v.slice(-1)) && v.trim()) commit(v); else setText(v); }}
            onKeyDown={onKey}
            onBlur={() => { if (text.trim()) commit(); }}
            onPaste={(e) => { const v = e.clipboardData.getData('text'); if (/[,;\s]/.test(v.trim())) { e.preventDefault(); commit(`${text} ${v}`); } }}
            // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
            placeholder={emails.length || bad.length ? '' : tr('labib.team.emailsPlaceholder')}
            aria-label={tr('labib.team.emailsAria')}
            dir="auto"
            spellCheck={false}
            autoComplete="off"
            className="h-7 min-w-40 flex-1 bg-transparent px-1 text-copy text-fg outline-none placeholder:text-muted"
          />
        </div>
        {bad.length ? <p className="-mt-2 text-note text-warning">{badWords(bad.some((b) => onTeam.has(b)), bad.some((b) => !onTeam.has(b)))}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
          <span className="text-copy font-medium text-fg">{tr('labib.team.role')}</span>
          <SettingsSegmented label={tr('labib.team.role')} value={role} onChange={setRole} options={[{ value: 'member', label: tr('labib.acct.role.member') }, { value: 'admin', label: tr('labib.acct.role.admin') }]} />
          <span className="text-note text-muted">{tr(role === 'admin' ? 'labib.team.adminNote' : 'labib.team.memberNote')}</span>
        </div>
        {short > 0 ? (
          <div className="flex items-start gap-2.5 rounded-card bg-warning-soft p-3 text-ui leading-5 text-warning">
            <Icon icon={AlertTriangle} size={15} className="mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              {!check.ok ? check.reason
                // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
                : preview ? `${preview.chargeNow ? tr('labib.team.chargedNow', { price: priceWords(preview.chargeNow) }) : ''}${preview.recurring ? tr('labib.team.fromThen', { price: priceAWord(preview.recurring) }) : ''}`
                : tr('labib.team.short', {
                  people: peopleWords(all.length),
                  left: free ? tn('labib.team.seatsLeft', free) : tr('labib.team.noSeatsLeft'),
                  seats: tn('labib.team.seats', short),
                  each: per ? tr('labib.team.shortEach', { price: priceAWord(per) }) : '',
                })}
            </div>
            {!check.ok ? (
              // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
              <Button size="xs" variant="outline" className="shrink-0" onClick={() => { onClose(); ui.openSettings('billing'); }}>{tr('labib.team.changePlan')}</Button>
            ) : preview ? (
              <Button size="xs" variant="primary" className="shrink-0" loading={changing} onClick={() => void confirmSeats()}>{tr('labib.team.addN', { seats: tn('labib.team.seats', short) })}</Button>
            ) : (
              // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
              <Button size="xs" variant="primary" className="shrink-0" loading={previewing} onClick={() => void addSeats()}>{tr('labib.team.addN', { seats: tn('labib.team.seats', short) })}</Button>
            )}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

/** LABIB: why some typed addresses won't be invited, as one sentence in the interface's language */
function badWords(on: boolean, notEmail: boolean): string {
  return tr(on && notEmail ? 'labib.team.bad.both' : on ? 'labib.team.bad.on' : 'labib.team.bad.email');
}

function Chip({ label, bad, title, onRemove }: { label: string; bad?: boolean; title?: string; onRemove: () => void }) {
  return (
    <span title={title} className={cn('ab-pill squircle inline-flex h-6 max-w-full items-center gap-1 rounded-md pe-0.5 ps-2 text-ui', bad ? 'bg-warning-soft text-warning' : 'bg-surface-3 text-fg')}>
      <span className="truncate">{label}</span>
      <button type="button" aria-label={tr('labib.ft.teams.removeChip', { name: label }) /* LABIB: in the interface's language */} onClick={(e) => { e.stopPropagation(); onRemove(); }} className="ab-pill flex size-5 items-center justify-center rounded text-current opacity-60 hover:opacity-100">
        <Icon icon={X} size={11} />
      </button>
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// AI sign-ins, leaving

const LOGIN_CARDS: Record<CloudTeamLogins, { title: string; icon: typeof User }> = {
  own: { title: 'Each person’s own', icon: User },
  shared: { title: 'Shared for the team', icon: KeyRound },
};

/**
 * AI sign-ins (§6.11): each person's own (the default), or one shared set an admin signs in, as two choice cards.
 * Admins pick; members see which it is. Switching loses nothing: every bot carries on under the other set.
 */
export function LoginsGroup({ t }: { t: CloudTeamView }) {
  const team = t.team;
  const admin = team.canManage;
  const logins: CloudTeamLogins = team.logins ?? 'own';
  const busy = useCloud(isBusy('logins', team.id));
  return (
    <SettingsGroup title={TEAM_LOGINS_TITLE} description={tr('labib.ft.teams.loginsLine') /* LABIB: in the interface's language */} bare>
      <div role="radiogroup" aria-label={TEAM_LOGINS_TITLE} className="grid gap-2.5 sm:grid-cols-2">
        {TEAM_LOGINS_OPTIONS.map((o) => {
          const on = o.id === logins;
          const card = LOGIN_CARDS[o.id];
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={!admin || busy}
              onClick={() => { if (!on) void setTeamLogins(team.id, o.id); }}
              className={cn(
                'ab-press squircle relative flex flex-col items-start gap-2.5 rounded-card p-4 text-start outline-none focus-visible:ring-2 focus-visible:ring-[var(--ab-ring)]',
                on ? 'bg-[color-mix(in_srgb,var(--ab-accent)_8%,var(--ab-surface))] shadow-[inset_0_0_0_2px_var(--ab-accent)]'
                  : 'bg-surface shadow-raised',
                admin && !on && 'hover:shadow-raised-hover',
                !admin && !on && 'opacity-55',
                admin && 'cursor-pointer disabled:cursor-default',
              )}
            >
              <RowIcon><Icon icon={card.icon} size={16} /></RowIcon>
              {admin ? (
                <span aria-hidden className={cn('absolute top-4 end-4 size-4 rounded-full border-[1.5px]', on ? 'border-[5px] border-accent' : 'border-[color-mix(in_srgb,var(--ab-fg)_25%,transparent)]')} />
              ) : null}
              {on && busy ? <Spinner size={14} className="absolute top-4 end-4 text-muted" /> : null}
              <span>
                <span className="block text-copy font-semibold text-fg">{card.title}</span>
                <span className="mt-1 block text-ui leading-5 text-muted">{o.description}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-note leading-5 text-muted">{admin ? TEAM_LOGINS_TERMS_NOTE : TEAM_LOGINS_MEMBER_NOTE}</p>
    </SettingsGroup>
  );
}

/** Leaving the team, and for admins closing it (cancelling its plan in the billing portal). */
export function DangerGroup({ t }: { t: CloudTeamView }) {
  const team = t.team;
  const [open, setOpen] = useState(false);
  const leaving = useCloud(isBusy('leave', team.id));
  const portal = useCloud(isBusy('portal', team.id));
  const leave = async () => { if (await leaveTeam(team.id)) { forgetTeamCloud(team.id); setOpen(false); } };
  const closes = team.canManage && !!team.plan && !team.subscription?.cancelAtPeriodEnd;
  return (
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    <SettingsGroup title={tr('labib.team.dangerZone')} anchor="Danger zone" bare>
      <div className="divide-y divide-[color-mix(in_srgb,var(--ab-danger)_18%,transparent)] overflow-hidden rounded-card border border-[color-mix(in_srgb,var(--ab-danger)_32%,transparent)]">
        <LinkRow
          lead={null}
          // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
          title={tr('labib.team.leave', { team: iso(team.name) })}
          description={tr('labib.team.leaveLine', { computer: teamComputerWords(team.name) })}
          action={<Button size="sm" variant="danger" icon={LogOut} onClick={() => setOpen(true)}>{tr('labib.team.leaveTeam')}</Button>}
        />
        {closes ? (
          <LinkRow
            lead={null}
            // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
            title={tr('labib.team.close', { team: iso(team.name) })}
            description={tr('labib.team.closeLine', { days: keepDaysWords(CLOUD_ENDED_KEEP_DAYS) })}
            action={<Button size="sm" variant="danger" loading={portal} onClick={() => void openBilling(team.id)}>{tr('labib.team.cancelTeamPlan')}</Button>}
          />
        ) : null}
      </div>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="md"
        // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
        title={tr('labib.team.leaveQ', { team: iso(team.name) })}
        description={tr('labib.team.leaveDesc', { computer: teamComputerWords(team.name) })}
        footer={(
          <>
            {/* LABIB: said in the interface's language, numbers and names set apart (billing-arabic) */}
            <Button variant="ghost" onClick={() => setOpen(false)}>{tr('labib.acct.cancel')}</Button>
            <Button variant="danger" icon={LogOut} loading={leaving} onClick={() => void leave()}>{tr('labib.team.leaveTeam')}</Button>
          </>
        )}
      />
    </SettingsGroup>
  );
}

