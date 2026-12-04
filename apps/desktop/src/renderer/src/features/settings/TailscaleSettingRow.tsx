import { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw } from '../../components/ui/icons';
import { Badge, Button, cn } from '../../components/ui';
import { call } from '../../lib/actions';
import { native } from '../../lib/native';
import { here, keep, rich, st } from './settingsWords'; // LABIB: in the interface's language (labib.set.ts.*)
import { setState, useStore } from '../../lib/store';
import { TailscaleMark } from './brandLogos';
import { settingAnchorId } from './nav';
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE } from './sections/shared';

export async function loadSystemInfo(): Promise<void> {
  const info = await call('system.info', {}, { errorTitle: st('ts.couldNotLoad') }); // LABIB: in the interface's language
  if (info) setState({ system: info });
}

/** Settings row for Tailscale, how the phone reaches this computer: installed / running, and its name on the tailnet. */
export function TailscaleSettingRow() {
  const ts = useStore((s) => s.system?.tailscale);
  const loaded = useStore((s) => !!s.system);
  const [loading, setLoading] = useState(false);
  useEffect(() => { if (!loaded) void loadSystemInfo(); }, [loaded]);

  const address = ts?.dnsName?.replace(/\.$/, '') || ts?.ips[0];
  const meta = [ts?.tailnet && keep(ts.tailnet), ts?.loginName && st('ts.signedInMeta', { name: keep(ts.loginName) })].filter(Boolean).join(' · '); // LABIB: in the interface's language

  return (
    <div id={settingAnchorId('Tailscale')} className={cn(SETTINGS_ROW, 'flex scroll-mt-24 items-center gap-3')}>
      <TailscaleMark />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={SETTINGS_ROW_TITLE}>Tailscale</h3>
          {/* LABIB: in the interface's language, the address kept whole */}
          {!ts ? null : !ts.installed ? <Badge tone="neutral">{st('notInstalled')}</Badge> : ts.running ? <Badge tone="success">{st('running')}</Badge> : <Badge tone="warning">{st('stopped')}</Badge>}
        </div>
        <p className={cn('mt-0.5', SETTINGS_ROW_DESCRIPTION)}>
          {ts?.installed && ts.running && address
            // LABIB: in the interface's language (العربية 6)
            ? rich('ts.reaches', { address: <bdi className="selectable font-mono text-fg-2">{address}</bdi>, meta: meta ? `. ${meta}` : '' }, here())
            : ts?.installed
              // LABIB: in the interface's language (العربية 6)
              ? st('ts.turnOn', here())
              : st('ts.lets', here())}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          size="icon-sm" variant="ghost" icon={RefreshCw} loading={loading} aria-label={st('refresh') /* LABIB: in the interface's language */}
          onClick={async () => { setLoading(true); await loadSystemInfo(); setLoading(false); }}
        />
        {ts && !ts.installed ? (
          <Button size="sm" variant="secondary" icon={ExternalLink} onClick={() => void native().openExternal('https://tailscale.com/download')}>{st('getTailscale') /* LABIB: in the interface's language */}</Button>
        ) : null}
      </div>
    </div>
  );
}
