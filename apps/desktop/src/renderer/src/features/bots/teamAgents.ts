/**
 * LABIB: an agent on a team's computer, as the person at this window stands to it: theirs, a colleague's they share
 * (`Bot.shared`), or one left by someone who is no longer on the team. Words only: the computer decides who may do what
 * (core/memberAccess.ts). Nothing here on a person's own computer.
 */
import { useMemo } from 'react';
import type { Bot } from '@appubot/protocol';
import { useStore } from '../../lib/store';
import { useCloud } from '../cloud/cloudAccount';
import { useCloudLink } from '../cloud/cloudClient';

export interface TeamPeople {
  /** the person at this window */
  me: string;
  admin: boolean;
  /** everyone on the team, by their email (this computer's own list where the account's isn't read yet) */
  people: readonly { id: string; email: string }[];
  /** those who have opened this computer: an agent can be given only to one of them */
  here: readonly { id: string; email: string }[];
}

/** the team whose computer is on screen; null on a person's own */
export function useTeamPeople(): TeamPeople | null {
  const team = useCloudLink((s) => (s.computer === 'cloud' ? s.team : undefined));
  const view = useCloud((s) => s.view);
  const paired = useStore((s) => s.system?.cloud?.members);
  const me = view?.account?.id;
  const t = view?.teams?.find((x) => x.team.id === team)?.team;
  return useMemo(() => {
    if (!team || !me) return null;
    const active = (t?.people ?? []).filter((p) => p.status === 'active').map((p) => ({ id: p.id, email: p.email }));
    const people = active.length ? active : paired ?? [];
    return { me, admin: !!t?.canManage, people, here: people.filter((p) => p.id === me || paired?.some((x) => x.id === p.id)) };
  }, [team, me, t, paired]);
}

export type AgentStanding = { kind: 'mine' } | { kind: 'shared'; by: string } | { kind: 'left'; by: string };

/** whose `bot` is on a team's computer: shared by a colleague, left by someone gone (only an admin is shown those), or the person's own */
export function standingOf(bot: Pick<Bot, 'memberId' | 'shared'>, team: TeamPeople | null): AgentStanding {
  if (!team || !bot.memberId || bot.memberId === team.me) return { kind: 'mine' };
  const who = team.people.find((p) => p.id === bot.memberId);
  return bot.shared && who ? { kind: 'shared', by: who.email } : bot.shared && !team.people.length ? { kind: 'shared', by: '' } : { kind: 'left', by: who?.email ?? '' };
}
