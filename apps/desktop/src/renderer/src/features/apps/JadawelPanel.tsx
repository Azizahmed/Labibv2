// LABIB: Jadawel above the other apps on the Apps page: the panel is Labib's (@labib/ui/jadawel), joined here to this
// window's connections and connect flow.
import { useState } from 'react';
import { JADAWEL_ORIGIN, JADAWEL_SLUG, JadawelPanel as Panel, jadawelState } from '@labib/ui/jadawel';
import { Button } from '../../components/ui';
import { useT } from '../../lib/i18n';
import { native } from '../../lib/native';
import { useStore } from '../../lib/store';
import { disconnect, loadConnections, startConnect, useAppsUi, useCatalog } from './appsData';

/** how long Try again shows it is trying: the answer comes by itself, as a change to the connections */
const TRYING_MS = 2500;

export function JadawelPanel() {
  // only where this computer can connect it (its directory has it): one with an older Labib doesn't
  const it = useCatalog({ slugs: [JADAWEL_SLUG] }).toolkits.find((x) => x.slug === JADAWEL_SLUG);
  const conns = useAppsUi((s) => s.connections);
  const starting = useAppsUi((s) => !!s.starting[JADAWEL_SLUG]);
  const pending = useStore((s) => !!s.apps?.pending.includes(JADAWEL_SLUG));
  const t = useT();
  const [trying, setTrying] = useState(false);
  // while the connections are on their way, no guess that it isn't connected
  if (!it || conns === null) return null;
  const mine = conns.filter((c) => c.slug === JADAWEL_SLUG);
  const retry = () => {
    setTrying(true);
    setTimeout(() => setTrying(false), TRYING_MS);
    void loadConnections();
  };
  return (
    <Panel
      Button={Button} state={jadawelState(mine[0], pending || starting)} workspace={mine[0]?.label} trying={trying}
      onConnect={() => void startConnect(it)} onDisconnect={() => disconnect({ name: t('labib.jadawel.name') }, mine)} onOpen={() => void native().openExternal(JADAWEL_ORIGIN)} onRetry={retry}
    />
  );
}
