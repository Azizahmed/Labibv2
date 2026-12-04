import { useState } from 'react';
import { Plus } from '../../../components/ui/icons';
import { Button } from '../../../components/ui';
import { ConnectorDialog, ConnectorRow, type ConnectorStep } from '../../apps/ConnectorDialog';
import { useConnectors, type ConnectorsUnavailable } from '../../apps/connectorsData';
import type { ComputerId } from '../../../lib/gateway';
import { here, st } from '../settingsWords'; // LABIB: in the interface's language (العربية 6)
import { CONNECTORS_TITLE } from '../nav';
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SettingsCard, SettingsGroup } from './shared';

/** What the section says in place of the list when the computer on screen can't have connectors. */
function unavailableText(why: ConnectorsUnavailable, on: ComputerId): string {
  // LABIB: in the interface's language
  if (why === 'notAllowed') return st('conn.notAllowed');
  return on === 'local' ? st('conn.restart', here()) : st('conn.older');
}

/** Settings › Apps › Custom connectors: the person's own MCP servers, an Add for more, each opening its page. */
export function ConnectorsGroup() {
  const { list, loaded, unavailable, on } = useConnectors();
  const [open, setOpen] = useState<ConnectorStep | null>(null);
  return (
    <SettingsGroup
      title={CONNECTORS_TITLE}
      // LABIB: in the interface's language
      description={st('conn.desc')}
      action={<Button size="sm" variant="secondary" icon={Plus} disabled={!!unavailable} onClick={() => setOpen({ kind: 'menu' })}>{st('add')}</Button>}
      bare
    >
      <SettingsCard>
        {list.length ? list.map((c) => <ConnectorRow key={c.id} connector={c} onOpen={() => setOpen({ kind: 'view', id: c.id })} />) : (
          <p className={`${SETTINGS_ROW} ${SETTINGS_ROW_DESCRIPTION}`}>{unavailable ? unavailableText(unavailable, on) : loaded ? st('conn.none') : st('loading') /* LABIB: in the interface's language */}</p>
        )}
      </SettingsCard>
      {open ? <ConnectorDialog start={open} onClose={() => setOpen(null)} /> : null}
    </SettingsGroup>
  );
}
