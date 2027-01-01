// LABIB: a team's member on the team's computer. Its settings are the company's, so a page or a switch the computer would
// refuse them is not shown to them (features/settings): only what is theirs to change.
import { useCloud } from './cloudAccount';
import { useCloudLink } from './cloudClient';

/** whether the person is an employee (not a manager) on the team's computer on screen */
export function useTeamMember(): boolean {
  const team = useCloudLink((s) => (s.computer === 'cloud' ? s.team : undefined));
  return useCloud((s) => !!team && s.view?.teams?.find((x) => x.team.id === team)?.team.role === 'member');
}
