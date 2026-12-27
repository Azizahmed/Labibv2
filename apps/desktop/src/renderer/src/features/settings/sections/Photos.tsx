// LABIB: the whole file is Labib's (registered in docs/UPSTREAM.md)
// Settings › Agent capabilities › Photos (@labib/ui/photos): photos by API, with the person's own key for a photo
// service (labib/packages/photos), drawn with Settings' own parts
import { Badge, Button, Input, Select } from '../../../components/ui';
import { call, confirm } from '../../../lib/actions';
import { native } from '../../../lib/native';
import { useStore } from '../../../lib/store';
import { PhotosSettings, type PhotosBridge, type PhotosKit } from '@labib/ui/photos';
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SettingRow, SettingsGroup } from './shared';

const KIT: PhotosKit = { SettingsGroup, SettingRow, Button, Input, Select, Badge, row: SETTINGS_ROW, rowTitle: SETTINGS_ROW_TITLE, rowDescription: SETTINGS_ROW_DESCRIPTION };
const BRIDGE: PhotosBridge = { call, confirm, openLink: (url) => { void native().openExternal(url); } };

export function PhotosSection() {
  const given = useStore((s) => s.settings?.photos);
  const online = useStore((s) => s.conn === 'connected');
  return <PhotosSettings kit={KIT} bridge={BRIDGE} online={online} {...(given ? { given } : {})} />;
}
