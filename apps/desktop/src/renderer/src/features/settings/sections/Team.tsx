import { useEffect, useState } from 'react';
// LABIB: the Team tab in the interface's language
import { t as tr } from '@appubot/chat-core';
import { computerWords } from '@labib/ui/accountPages';
import { SettingsSegmented } from '../../../components/ui';
import { loadTeam, useCloud } from '../../cloud/cloudAccount';
import { DangerGroup, InviteDialog, PeopleGroup, SeatsDialog, TeamHeader } from '../../cloud/CloudTeams';
// LABIB: a team's computer always gives each person their own AI logins (shared logins are retired): no choice to make
import { TeamLogins } from '@labib/ui/accounts';
import { useCloudRefresh } from '../../cloud/useCloudRefresh';
import { SectionLoading, SettingsEmptyState, SettingsGroup /* LABIB */ } from './shared';
import { useStore } from '../../../lib/store';
import { invitedTeam } from '../nav';

/*
 * Settings › Team (only while the person is on a team; the 2026-11-05 revamp, direction A "Plan cards"): the team's
 * card on top (its tile, rename, Invite people; people and seats, plan, your role), its people as a list (Everyone |
 * Invited, search, roles, ⋯), the team's AI sign-ins as two choice cards and a danger zone (leave; admins close the
 * team by cancelling its plan). Admins invite several people at once and change the seats from here; members read.
 * Several teams: a picker on top.
 */
export function TeamSection() {
  const view = useCloud((s) => s.view);
  const teams = view?.signedIn ? (view.teams ?? []) : [];
  // the account menu's Invite teammates opens the page on that team's invite
  const [picked, setPicked] = useState<string | null>(() => invitedTeam(useStore.getState().settingsTarget));
  const [inviting, setInviting] = useState(() => !!invitedTeam(useStore.getState().settingsTarget));
  const [seats, setSeats] = useState(false);
  const t = teams.find((x) => x.team.id === picked) ?? teams[0];
  useCloudRefresh();
  // the team itself (its people and invites) fresh when it is opened
  useEffect(() => { if (t) void loadTeam(t.team.id); }, [t?.team.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!view) return <SectionLoading />;
  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
  if (!t) return <SettingsEmptyState>{tr('labib.team.notOnTeam')}</SettingsEmptyState>;
  const admin = t.team.canManage;
  return (
    <div className="space-y-8">
      {teams.length > 1 ? (
        // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
        <SettingsSegmented label={tr('labib.team.picker')} value={t.team.id} onChange={setPicked} options={teams.map((x) => ({ value: x.team.id, label: computerWords({ team: x.team.name }) }))} />
      ) : null}
      <TeamHeader view={view} t={t} onInvite={() => setInviting(true)} onSeats={() => setSeats(true)} />
      <PeopleGroup view={view} t={t} />
      {/* LABIB: each person's own AI logins, stated (no Own/Shared choice) */}
      <TeamLogins SettingsGroup={SettingsGroup} />
      <DangerGroup t={t} />
      {admin ? (
        <>
          <InviteDialog view={view} t={t} open={inviting} onClose={() => setInviting(false)} />
          {t.team.plan ? <SeatsDialog view={view} t={t} open={seats} onClose={() => setSeats(false)} /> : null}
        </>
      ) : null}
    </div>
  );
}
