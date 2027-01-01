/** The people of a team's computer on a task: who is meant, in a few letters a colleague knows. */
import { t } from '@appubot/chat-core';

export type TaskTeam = { me: string; people: readonly { id: string; email: string }[] } | null;

/** "Me", a colleague by what stands before the @ of their email (the whole of it when two share that), or "Team member" when they are gone */
export function personName(id: string | undefined, team: TaskTeam): string {
  if (!id || id === team?.me) return t('labib.tasks.me');
  const email = team?.people.find((p) => p.id === id)?.email;
  if (!email) return t('labib.tasks.member');
  const short = (e: string) => e.split('@')[0]!;
  return team!.people.filter((p) => short(p.email) === short(email)).length > 1 ? email : short(email);
}
