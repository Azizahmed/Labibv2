import { useEffect, useState } from 'react';
import { PhoneAppCodes } from '../PhoneApps';
import { Check, Globe, Laptop, MonitorSmartphone, Pencil, QrCode, Smartphone, Terminal, X, type LucideIcon } from '../../../components/ui/icons';
import type { ConnectStatus, Device, NetRoute } from '@appubot/protocol';
import { Badge, Button, EmptyState, Icon, Input, StatusDot, Switch, cn, type BadgeTone } from '../../../components/ui';
import { call, confirm } from '../../../lib/actions';
import { optimisticCall } from '../../../lib/optimistic';
import { useNow } from '../../../lib/hooks';
// LABIB: Labib's change, registered in docs/UPSTREAM.md
import { useT } from '../../../lib/i18n'; // LABIB: in the interface's language
import { activeComputer, localGateway } from '../../../lib/gateway';
import { native } from '../../../lib/native';
import { setState, ui, useStore } from '../../../lib/store';
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SettingRow, SettingsGroup, updateSettings } from './shared';
import { TailscaleGuide } from '../TailscaleGuide';
import { TailscaleSettingRow } from '../TailscaleSettingRow';
import { useThisComputer } from '../../cloud/thisComputer';
import { settingAnchorId } from '../nav';
// LABIB: the page in the interface's language (labib.set.dev.*, العربية 6)
import { here, keep, st, thisMachineCap, titleWords } from '../settingsWords';
import { agoWords } from '@labib/ui/appWords';
import { t as say } from '../../../lib/i18n';

const PLATFORM_ICON: Partial<Record<Device['platform'], LucideIcon>> = {
  ios: Smartphone, android: Smartphone, desktop: Laptop, web: Globe, cli: Terminal,
};
/** How a device reaches this Mac (its latest connection). */
// LABIB: said when drawn, in the interface's language
const routeLabel = (r: NetRoute): string => (r === 'lan' ? st('dev.route.lan') : r === 'cloud' ? st('dev.route.cloud') : r === 'local' ? here().thisMachine : r === 'connect' ? 'Labib Connect' : 'Tailscale');

const ROLE: Record<Device['role'], { readonly label: string; tone: BadgeTone }> = {
  owner: { get label() { return st('dev.role.owner'); }, tone: 'accent' },
  full: { get label() { return st('dev.role.full'); }, tone: 'indigo' },
  limited: { get label() { return st('dev.role.limited'); }, tone: 'neutral' },
};

function DeviceRow({ device: d, self, now }: { device: Device; self: boolean; now: number }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(d.name);

  const save = async () => {
    const next = name.trim();
    if (!next || next === d.name) { setEditing(false); setName(d.name); return; }
    // the new name shows at once; a refusal puts the old one back
    setEditing(false);
    const res = await optimisticCall('devices.rename', { id: d.id, name: next }, [{ kind: 'patch', coll: 'devices', id: d.id, fields: { name: next } }], {
      errorTitle: st('dev.couldNotRename'), answered /* LABIB: in the interface's language */: (x) => ({ coll: 'devices', entity: x }),
    });
    if (!res) setName(d.name);
  };

  const revoke = () => {
    const onCloud = activeComputer() === 'cloud'; // LABIB
    return confirm({
      // LABIB: in the interface's language
      title: st('dev.revokeQ', { name: keep(d.name) }),
      body: st('dev.revokeBody'),
      confirmLabel: st('dev.revoke'),
      danger: true,
      onConfirm: () => {
        // LABIB: in the interface's language (العربية 6)
        void optimisticCall('devices.revoke', { id: d.id }, [{ kind: 'remove', coll: 'devices', id: d.id }], { errorTitle: st('dev.couldNotRevoke') })
          // LABIB: removed from the cloud computer, the person's own computer removes it too, now rather than at its next look
          .then((r) => { if (r && onCloud) return localGateway().call('cloudAccount.phonesChanged', {}); return undefined; }).catch(() => undefined);
      },
    });
  };

  // a phone's notifications from here: it registers for them itself (AppuBot on the phone › Settings › Notifications);
  // this switch only stops or allows them, and the computer-wide one in General stops every phone's
  const phone = d.platform === 'ios' || d.platform === 'android';
  const pushSetUp = d.pushOn !== undefined || !!d.pushOff;
  const mobileOn = useStore((s) => s.settings?.notifications.mobile ?? true);
  const setNotifications = (on: boolean) => {
    void optimisticCall('devices.setNotifications', { id: d.id, on }, [{ kind: 'patch', coll: 'devices', id: d.id, fields: { pushOn: on, pushOff: on ? undefined : true } }], {
      errorTitle: st('dev.couldNotNotify'), answered /* LABIB: in the interface's language */: (x) => ({ coll: 'devices', entity: x }),
    });
  };

  // LABIB: in the interface's language ("Seen 4m ago": شوهد منذ 4 د)
  const seen = d.online ? st('dev.onlineNow') : d.lastSeenAt ? st('dev.seen', { ago: agoWords(d.lastSeenAt, now) }) : st('dev.never');
  const meta = [d.tailscaleUser, d.lastIp].filter(Boolean).join(' · ');
  const via = d.route && d.route !== 'local' ? st(d.online ? 'dev.via' : 'dev.lastVia', { route: routeLabel(d.route) }) : null;

  return (
    <div className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
      <div className="relative ab-pill squircle flex size-9 shrink-0 items-center justify-center rounded-control bg-surface-2 text-fg-2">
        <Icon icon={PLATFORM_ICON[d.platform] ?? MonitorSmartphone} size={18} />
        {/* LABIB: in the interface's language, on the corner the row ends */}
        <StatusDot tone={d.online ? 'online' : 'idle'} className="absolute -end-0.5 -bottom-0.5 size-2.5 ring-2 ring-[var(--ab-bg)]" title={st(d.online ? 'dev.online' : 'dev.offline')} />
      </div>
      <div className="min-w-0 flex-1">
        {editing ? (
          <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {/* LABIB: in the interface's language */}
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="h-8 max-w-64 text-copy" aria-label={st('dev.name')} dir="auto" />
            <Button type="submit" size="icon-sm" variant="ghost" icon={Check} aria-label={st('dev.saveName')} />
            <Button size="icon-sm" variant="ghost" icon={X} aria-label={say('common.cancel')} onClick={() => { setEditing(false); setName(d.name); }} />
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn(SETTINGS_ROW_TITLE, 'truncate')}>{d.name}</span>
            <Badge tone={ROLE[d.role].tone}>{ROLE[d.role].label}</Badge>
            {self ? <Badge tone="neutral">{thisMachineCap() /* LABIB: in the interface's language */}</Badge> : null}
          </div>
        )}
        <div className={cn('mt-0.5 flex flex-wrap items-center gap-x-2', SETTINGS_ROW_DESCRIPTION)}>
          <span>{seen}</span>
          {/* LABIB: in the interface's language; addresses kept whole */}
          {via ? <span title={d.route === 'lan' ? st('dev.sameWifiTip', here()) : st('dev.tailscaleTip')}>{via}</span> : null}
          {d.appVersion && !self ? <span title={st('dev.versionTip')}>{st('dev.version', { version: keep(d.appVersion) })}</span> : null}
          {meta ? <bdi className="selectable font-mono text-note">{meta}</bdi> : null}
          {phone && !self && !pushSetUp ? <span title={st('dev.pushTip')}>{st('dev.pushNotSet')}</span> : null}
        </div>
      </div>
      {!editing ? (
        <div className="flex shrink-0 items-center gap-1">
          {phone && !self && pushSetUp ? (
            // LABIB: in the interface's language, the gap on the side the switch ends
            <label className="me-2 flex items-center gap-2 text-ui text-fg-2" title={st(mobileOn ? 'dev.pushOnTip' : 'dev.pushOffTip')}>
              {st('dev.notifications')}
              <Switch label={st('dev.notificationsOn', { name: keep(d.name) })} checked={!d.pushOff && mobileOn} disabled={!mobileOn} onChange={(on) => void setNotifications(on)} />
            </label>
          ) : null}
          {/* LABIB: in the interface's language */}
          <Button size="icon-sm" variant="ghost" icon={Pencil} aria-label={st('renameName', { name: keep(d.name) })} title={st('rename')} onClick={() => { setName(d.name); setEditing(true); }} />
          {!self ? <Button size="sm" variant="danger" onClick={revoke}>{st('dev.revoke')}</Button> : null}
        </div>
      ) : null}
    </div>
  );
}

/** What AppuBot Connect's state means, in the row's words. */
function connectDescription(c: ConnectStatus | undefined, enabled: boolean, paired: boolean): string {
  // LABIB: in the interface's language
  if (!enabled) return st('dev.connect.off', here());
  if (!paired) return st('dev.connect.unpaired');
  switch (c?.state) {
    // LABIB: in the interface's language (العربية 6)
    case 'up': return st('dev.connect.up');
    case 'starting': return st('dev.connect.connecting');
    case 'down': return st('dev.connect.down');
    case 'error': return c.error ?? st('somethingWrong');
    default: return st('dev.connect.starting');
  }
}

/** AppuBot Connect: its switch, state and key (settings.connect.enabled, SystemInfo.connect). */
function ConnectRow() {
  const enabled = useStore((s) => s.settings?.connect.enabled ?? true);
  const status = useStore((s) => s.system?.connect);
  const paired = useStore((s) => s.devices.length > 0);
  const [busy, setBusy] = useState(false);
  const setOn = async (on: boolean) => {
    setBusy(true);
    const res = await call('connect.set', { enabled: on }, { errorTitle: st(on ? 'dev.connect.couldNotOn' : 'dev.connect.couldNotOff') }); // LABIB: in the interface's language
    setBusy(false);
    if (res) setState((s) => (s.system ? { system: { ...s.system, connect: res } } : {}));
  };
  const reset = () =>
    confirm({
      // LABIB: in the interface's language
      title: st('dev.connect.newKeyQ'),
      body: st('dev.connect.newKeyBody', { computer: thisMachineCap() }),
      confirmLabel: st('dev.connect.newKey'),
      onConfirm: async () => {
        // LABIB: in the interface's language (العربية 6)
        const res = await call('connect.reset', {}, { errorTitle: st('dev.connect.couldNotReset') });
        if (res) setState((s) => (s.system ? { system: { ...s.system, connect: res } } : {}));
      },
    });
  const tone: BadgeTone = status?.state === 'up' ? 'success' : status?.state === 'error' ? 'danger' : status?.state === 'down' ? 'warning' : 'neutral';
  // LABIB: in the interface's language
  const label = !enabled ? null : st(status?.state === 'up' ? 'dev.connect.connected' : status?.state === 'error' ? 'dev.connect.problem' : status?.state === 'down' ? 'dev.connect.reconnecting' : status?.state === 'off' ? 'dev.connect.startingBadge' : 'dev.connect.connectingBadge');
  const shown = status?.state === 'off' && !paired ? null : label;
  return (
    <div id={settingAnchorId('Labib Connect')} className={cn(SETTINGS_ROW, 'flex scroll-mt-24 items-center gap-3')}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={SETTINGS_ROW_TITLE}>Labib Connect</h3>
          {shown ? <Badge tone={tone}>{shown}</Badge> : null /* LABIB: in the interface's language */}
        </div>
        <p className={cn('mt-0.5', SETTINGS_ROW_DESCRIPTION)}>{connectDescription(status, enabled, paired)}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {enabled && status?.connectId && status.state !== 'off' ? <Button size="xs" variant="ghost" onClick={reset}>{st('dev.connect.newKey') /* LABIB: in the interface's language */}</Button> : null}
        <Switch label="Labib Connect" checked={enabled} disabled={busy} onChange={(on) => void setOn(on)} />
      </div>
    </div>
  );
}

/** AppuBot Connect, local-network access (settings.gateway.allowLan) and the Tailscale guide. */
function ConnectionGroup() {
  const gateway = useStore((s) => s.settings?.gateway);
  if (!gateway) return null;
  return (
    <SettingsGroup
      title="Connection"
      description={st('dev.connectionDesc', here()) /* LABIB: in the interface's language */}
    >
      <ConnectRow />
      <SettingRow
        title="Same Wi-Fi without Tailscale"
        description={st('dev.sameWifiDesc', here()) /* LABIB: in the interface's language */}
      >
        <Switch
          label={titleWords('Same Wi-Fi without Tailscale') /* LABIB: in the interface's language */}
          checked={gateway.allowLan}
          disabled={gateway.bind !== 'tailscale'}
          onChange={(allowLan) => void updateSettings({ gateway: { ...gateway, allowLan } })}
        />
      </SettingRow>
      <TailscaleSettingRow />
      <TailscaleGuide onPair={() => ui.openModal({ kind: 'pair' })} />
    </SettingsGroup>
  );
}

export function DevicesSection() {
  const devices = useStore((s) => s.devices);
  // a remote computer's devices are paired through the account; its Connect, Wi-Fi and Tailscale settings don't apply
  const computer = useThisComputer();
  // LABIB: Labib's change, registered in docs/UPSTREAM.md
  const t = useT(); // LABIB: in the interface's language
  const now = useNow(30_000);
  const [selfId, setSelfId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    native().getGateway().then((g) => { if (alive) setSelfId(g.deviceId); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const sorted = [...devices].sort(
    (a, b) => Number(b.id === selfId) - Number(a.id === selfId) || Number(b.online) - Number(a.online) || (b.lastSeenAt ?? b.pairedAt) - (a.lastSeenAt ?? a.pairedAt),
  );
  const others = sorted.filter((d) => d.id !== selfId);

  return (
    <div className="space-y-6">
      <SettingsGroup
        title="Paired devices"
        // LABIB: Labib's change, registered in docs/UPSTREAM.md
        description={computer.remote ? t('labib.pair.cloud.devices') : st('dev.desc')}
        action={<Button size="xs" variant="outline" icon={QrCode} onClick={() => ui.openModal({ kind: 'pair' })}>{st('pairPhone')}</Button>}
      >
        {sorted.map((d) => <DeviceRow key={d.id} device={d} self={d.id === selfId} now={now} />)}
        {!others.length ? (
          <EmptyState
            icon={Smartphone}
            title={st('dev.noPhones') /* LABIB: in the interface's language */}
            // LABIB: Labib's change, registered in docs/UPSTREAM.md
            body={computer.remote ? t('labib.pair.cloud.none') : st('dev.noPhonesBody')}
            action={<Button size="sm" variant="secondary" icon={QrCode} onClick={() => ui.openModal({ kind: 'pair' })}>{st('pairPhone')}</Button>}
          />
        ) : null}
        {!others.length ? (
          <div className="flex flex-col items-center gap-1 px-4 pb-4">
            <div className="text-note text-muted">{st('dev.getApp') /* LABIB: in the interface's language */}</div>
            <PhoneAppCodes size={64} />
          </div>
        ) : null}
      </SettingsGroup>
      {computer.remote ? null : <ConnectionGroup />}
    </div>
  );
}
