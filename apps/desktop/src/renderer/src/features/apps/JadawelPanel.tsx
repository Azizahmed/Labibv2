// LABIB: Jadawel above the other apps on the Apps page: the panel is Labib's (@labib/ui/jadawel), joined here to this
// window's connections and connect flow, which its page from the rail uses too (JadawelPage.tsx).
import { useEffect, useState } from 'react';
import { JADAWEL_ORIGIN, JADAWEL_SLUG, JadawelPanel as Panel, jadawelState, type JadawelPanelProps } from '@labib/ui/jadawel';
import { Button } from '../../components/ui';
import { useT } from '../../lib/i18n';
import { native } from '../../lib/native';
import { useStore } from '../../lib/store';
import { disconnect, loadConnections, startConnect, useAppsUi, useCatalog } from './appsData';

/** a development run beside a copy of Jadawel on this computer (`LABIB_JADAWEL_URL`) opens that copy */
const ORIGIN: string = (import.meta.env.DEV && import.meta.env.VITE_JADAWEL_ORIGIN) || JADAWEL_ORIGIN;

/** how long Try again shows it is trying: the answer comes by itself, as a change to the connections */
const TRYING_MS = 2500;
/** a list that didn't come (asked in the moment the window reached its computer) is asked for again */
const ASK_AGAIN_MS = 2000;

/**
 * How Jadawel is doing on this computer and what its buttons do. `loading` while that is on its way (no guess that it
 * isn't connected), and `missing` where this computer can't connect it (one with an older Labib doesn't know it).
 */
export function useJadawel(): JadawelPanelProps | 'loading' | 'missing' {
  const list = useCatalog({ slugs: [JADAWEL_SLUG] });
  const it = list.toolkits.find((x) => x.slug === JADAWEL_SLUG);
  const conns = useAppsUi((s) => s.connections);
  const starting = useAppsUi((s) => !!s.starting[JADAWEL_SLUG]);
  const pending = useStore((s) => !!s.apps?.pending.includes(JADAWEL_SLUG));
  const t = useT();
  const [trying, setTrying] = useState(false);
  const { error, reload } = list;
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(reload, ASK_AGAIN_MS);
    return () => clearTimeout(timer);
    // `reload` is made anew on every draw
  }, [error, list.loading]);
  if (!it) return list.loading || error ? 'loading' : 'missing';
  if (conns === null) return 'loading';
  const mine = conns.filter((c) => c.slug === JADAWEL_SLUG);
  return {
    Button, state: jadawelState(mine[0], pending || starting), workspace: mine[0]?.label, hasPassword: mine[0]?.hasPassword, trying,
    onConnect: () => void startConnect(it),
    onDisconnect: () => disconnect({ name: t('labib.jadawel.name') }, mine),
    onOpen: () => void native().openExternal(ORIGIN),
    onRetry: () => {
      setTrying(true);
      setTimeout(() => setTrying(false), TRYING_MS);
      void loadConnections();
    },
  };
}

export function JadawelPanel() {
  const it = useJadawel();
  return typeof it === 'string' ? null : <Panel {...it} />;
}
