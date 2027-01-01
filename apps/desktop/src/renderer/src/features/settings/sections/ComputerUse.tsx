import { useEffect } from 'react';
import type { Settings } from '@appubot/protocol';
import { Badge, Button, Switch } from '../../../components/ui';
import { IS_MAC, PLATFORM } from '../../../lib/platform';
import { here, st, titleWords } from '../settingsWords'; // LABIB: in the interface's language (العربية 6)
import { ui, useStore } from '../../../lib/store';
import { refreshComputerStatus } from '../../computer/PermissionRows';
import { PERMISSIONS_TITLE, WORK_IN_BACKGROUND_TITLE, settingAnchorId } from '../nav';
import { useCloudLacks } from '../../cloud/useCloudLacks';
import { useCloudLink } from '../../cloud/cloudClient'; // LABIB
import { PcControlGroup } from './PcControl'; // LABIB
import { InfoRow, SectionLoading, SettingRow, SettingsGroup, updateSettings } from './shared';

type ComputerSettings = Settings['computer'];
// LABIB: said in the interface's language when drawn
const backendLabel = (b: 'cua-driver' | 'native' | 'none'): string => st(`cu.backend.${b}`);
/** Linux draws the cursor only on X11 desktops that composite, and can't keep it out of screenshots */
const cursorDescription = (): string => st(PLATFORM === 'linux' ? 'cu.cursorLinux' : 'cu.cursor');
const backgroundDescription = (): string => st('cu.background', here());

function updateComputer(current: ComputerSettings, patch: Partial<ComputerSettings>): void {
  void updateSettings({ computer: { ...current, ...patch } });
}

export function ComputerUseSection() {
  const settings = useStore((s) => s.settings);
  const status = useStore((s) => s.computer);
  // the cloud computer draws no cursor and has no system permissions to give (SystemInfo.cloud)
  const lacks = useCloudLacks();
  const inCloud = useCloudLink((s) => s.computer === 'cloud'); // LABIB

  useEffect(() => { void refreshComputerStatus(); }, []);

  // LABIB: agents in the cloud use the person's own computer, never the cloud one: its switch and its settings instead
  if (inCloud) return <div className="space-y-6"><PcControlGroup /></div>;
  if (!settings) return <SectionLoading />;
  // Input Monitoring is only for Teach mode, so it counts once it's known to be missing
  const p = status?.permissions;
  const allGranted = !!p && p.accessibility && p.screenRecording && p.inputMonitoring !== false;
  const c = settings.computer;

  return (
    <div className="space-y-6">
      {/* LABIB: in the interface's language; the titles stay the anchors */}
      <SettingsGroup title="Control" description={st('cu.controlDesc')}>
        <SettingRow title="Allow computer use" description={st('cu.allowDesc')}>
          <Switch label={titleWords('Allow computer use')} checked={c.enabled} onChange={(enabled) => updateComputer(c, { enabled })} />
        </SettingRow>
        {/* LABIB: in the interface's language (العربية 6) */}
        <SettingRow title="Live view" description={st('cu.liveDesc')}>
          <Switch label={titleWords('Live view')} checked={c.liveView} disabled={!c.enabled} onChange={(liveView) => updateComputer(c, { liveView })} />
        </SettingRow>
        {/* your AppuBot computer: the bots always work on its real screen (it is theirs); people step in with live view's Take control */}
        {lacks.background ? null : (
          // LABIB: in the interface's language
          <SettingRow title={WORK_IN_BACKGROUND_TITLE} description={backgroundDescription()}>
            <Switch label={titleWords(WORK_IN_BACKGROUND_TITLE)} checked={c.background} disabled={!c.enabled} onChange={(background) => updateComputer(c, { background })} />
          </SettingRow>
        )}
        {lacks.agentCursor ? null : (
          // LABIB: in the interface's language
          <SettingRow title="Show the bot's cursor" description={cursorDescription()}>
            <Switch label={titleWords("Show the bot's cursor")} checked={c.agentCursor} disabled={!c.enabled} onChange={(agentCursor) => updateComputer(c, { agentCursor })} />
          </SettingRow>
        )}
      </SettingsGroup>

      {/* both only show while something needs fixing: a missing permission (granted in About), or no backend */}
      {!allGranted && !lacks.permissions ? (
        <SettingsGroup>
          <SettingRow
            title={IS_MAC ? 'Permissions needed' : 'Access to your apps'}
            description={st(IS_MAC ? 'cu.permsMac' : 'cu.perms') /* LABIB: in the interface's language */}
          >
            <Button size="sm" variant="secondary" onClick={() => ui.openSettings('permissions', settingAnchorId(PERMISSIONS_TITLE))}>{st('cu.openPerms')}</Button>
          </SettingRow>
        </SettingsGroup>
      ) : null}

      {/* LABIB: in the interface's language; the screen's size reads left to right */}
      {status && !status.available ? <SettingsGroup title="Status">
        <InfoRow label={st('cu.backendLabel')}>
          {status ? backendLabel(status.backend) : '-'}
        </InfoRow>
        {/* LABIB: in the interface's language (العربية 6) */}
        <InfoRow label={st('cu.available')}>
          {status ? (status.available ? <Badge tone="success">{st('cu.ready')}</Badge> : <Badge tone="warning">{st('cu.unavailable')}</Badge>) : '-'}
        </InfoRow>
        {status?.screen ? (
          // LABIB: in the interface's language (العربية 6)
          <InfoRow label={st('cu.screen')} mono>
            <span dir="ltr">{status.screen.width} × {status.screen.height} @{status.screen.scale}x</span>
          </InfoRow>
        ) : null}
        {status ? (
          // LABIB: in the interface's language (العربية 6)
          <InfoRow label={st('cu.activity')}>
            {status.paused ? <Badge tone="warning">{st('cu.paused')}</Badge> : status.busy ? <Badge tone="accent">{st('voice.inUse')}</Badge> : <Badge tone="neutral">{st('cu.idle')}</Badge>}
          </InfoRow>
        ) : null}
      </SettingsGroup> : null}
    </div>
  );
}
