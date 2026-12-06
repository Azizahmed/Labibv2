// LABIB: Settings › Shared pages (@labib/ui/shares): the links bots shared on the cloud computer on screen, drawn with
// Settings' own parts; `rpc` reaches the computer on screen, which decides which links this device sees
import { Copy, Trash2 } from '../../../components/ui/icons';
import { Button } from '../../../components/ui';
import { confirm, toastCallError } from '../../../lib/actions';
import { rpc } from '../../../lib/gateway';
import { SharesSettings, type SharesBridge, type SharesKit } from '@labib/ui/shares';
import { t } from '../../../lib/i18n';
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SettingsGroup } from './shared';

const KIT: SharesKit = {
  SettingsGroup, Button, icons: { copy: Copy, revoke: Trash2 },
  row: SETTINGS_ROW, rowTitle: SETTINGS_ROW_TITLE, rowDescription: SETTINGS_ROW_DESCRIPTION,
};

const BRIDGE: SharesBridge = {
  list: async () => (await rpc('shares.list', {})).items,
  revoke: async (id) => {
    try { await rpc('shares.revoke', { id }); return true; } catch (e) { toastCallError(e, t('labib.shares.revokeFailed')); return false; }
  },
  copy: (text) => navigator.clipboard.writeText(text).catch(() => undefined),
  confirm,
};

export function SharesSection() {
  return <SharesSettings kit={KIT} bridge={BRIDGE} />;
}
