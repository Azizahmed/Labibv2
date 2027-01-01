/**
 * LABIB: who opens the cloud computer's screen. On a person's own it is theirs. A company's computer has one screen for
 * everyone, and whoever holds it acts there as the computer itself, so it is its admins' (the backend and the computer
 * refuse anyone else): an employee's window shows no Computer tab, no screen button and no sign-in on that screen.
 */
import type { CloudAccountView } from '@appubot/protocol';
import { useCloud } from './cloudAccount';
import { useCloudLink } from './cloudClient';

/** whether the person may open the screen of their own cloud computer (no `team`) or of `team`'s */
export function mayOpenScreen(view: Pick<CloudAccountView, 'teams'> | null | undefined, team: string | undefined): boolean {
  return !team || !!view?.teams?.find((t) => t.team.id === team)?.team.canManage;
}

/** the app is on a cloud computer whose screen this person may open */
export function useCloudScreen(): boolean {
  const cloud = useCloudLink((s) => s.computer === 'cloud');
  const team = useCloudLink((s) => s.team);
  return useCloud((s) => cloud && mayOpenScreen(s.view, team));
}

/** the same, asked once */
export function cloudScreenNow(): boolean {
  const link = useCloudLink.getState();
  return link.computer === 'cloud' && mayOpenScreen(useCloud.getState().view, link.team);
}
