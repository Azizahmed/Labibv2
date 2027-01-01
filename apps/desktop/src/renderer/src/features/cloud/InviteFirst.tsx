import { useEffect, useState } from 'react';
import { useCloud } from './cloudAccount';
import { useCloudLink } from './cloudClient';
import { InviteDialog } from './CloudTeams';
import { asksToInvite } from './webRules';

const key = (team: string): string => `labib:invited:${team}`;
const asked = (team: string): boolean => { try { return localStorage.getItem(key(team)) !== null; } catch { return true; } };

/**
 * LABIB: a company's computer opened for the first time by the person who bought it, with nobody else on it yet: the
 * invitations come up by themselves, once (the hands-on review of 2027-01-01, #13: after paying, nothing said that the
 * next step is to invite people). Closed, it stays in Settings › Team as before.
 */
export function InviteFirst() {
  const view = useCloud((s) => s.view);
  const team = useCloudLink((s) => (s.computer === 'cloud' && s.ready ? s.team : undefined));
  const mine = team ? view?.teams?.find((x) => x.team.id === team) : undefined;
  const due = !!team && !!mine && asksToInvite(mine.team) && !asked(team);
  const [open, setOpen] = useState<string>();
  useEffect(() => {
    if (!due || !team) return;
    // the window's own first paint first
    const later = setTimeout(() => setOpen(team), 1200);
    return () => clearTimeout(later);
  }, [due, team]);
  const t = open ? view?.teams?.find((x) => x.team.id === open) : undefined;
  if (!view || !t) return null;
  return <InviteDialog view={view} t={t} open onClose={() => { try { localStorage.setItem(key(t.team.id), '1'); } catch { /* asked again next time */ } setOpen(undefined); }} />;
}
