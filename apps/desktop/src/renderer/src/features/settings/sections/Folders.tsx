// LABIB: the whole file is Labib's (registered in docs/UPSTREAM.md)
// Settings › Agent capabilities › Folders (@labib/ui/folders): the folders agents may use on this computer, drawn with
// Settings' own parts; the core enforces them (labib/packages/file-access)
import { useMemo } from 'react';
import { AlertTriangle, FolderOpen, Plus, Trash2 } from '../../../components/ui/icons';
import { Button, Icon, Select, cn } from '../../../components/ui';
import { toastCallError } from '../../../lib/actions';
import { rpc } from '../../../lib/gateway';
import { native } from '../../../lib/native';
import { useStore } from '../../../lib/store';
import { t } from '../../../lib/i18n';
import { useCloudLink } from '../../cloud/cloudClient';
import { FoldersSettings, folderToAllow, type FoldersBridge, type FoldersKit } from '@labib/ui/folders';
import { carryOnStarter, waitingStarter } from './folderStarter';
import { ROW_DIVIDERS, SETTINGS_CARD, SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SettingsGroup, updateSettings } from './shared';

const KIT: FoldersKit = {
  SettingsGroup, Button, Select, Icon, icons: { add: Plus, remove: Trash2, folder: FolderOpen, warn: AlertTriangle },
  card: cn(SETTINGS_CARD, ROW_DIVIDERS), row: SETTINGS_ROW, rowTitle: SETTINGS_ROW_TITLE, rowDescription: SETTINGS_ROW_DESCRIPTION,
};

export function FoldersSection() {
  const rules = useStore((s) => s.settings?.fileAccess?.folders) ?? [];
  const bots = useStore((s) => s.bots);
  const agents = useMemo(() => bots.map((b) => ({ id: b.id, name: b.name })), [bots]);
  // folders are picked on this computer: while a cloud computer is on screen its own setting isn't this one
  const here = useCloudLink((s) => s.computer) !== 'cloud';
  const bridge = useMemo<FoldersBridge>(() => ({
    save: async (folders) => {
      try { return !!(await updateSettings({ fileAccess: { folders } })); } catch (e) { toastCallError(e, t('labib.folders.saveFailed')); return false; }
    },
    ...(here ? { pick: async () => (await native().pickFiles({ directories: true }).catch(() => [] as string[]))[0] ?? null } : {}),
    status: () => rpc('fileAccess.status', {}),
  }), [here]);
  // a folder a starter needs, ready to add ("Tidy my Downloads": folderStarter.ts), for the starter's agent
  const target = useStore((s) => s.settingsTarget);
  const path = here ? folderToAllow(target) : null;
  const starter = waitingStarter();
  const ready = useMemo(() => (path ? { path, ...(starter?.path === path ? { botId: starter.botId } : {}) } : null), [path, starter]);
  return <FoldersSettings key={path ?? ''} kit={KIT} bridge={bridge} rules={rules} agents={agents} ready={ready} onAllowed={() => { if (path) carryOnStarter(path); }} />;
}
