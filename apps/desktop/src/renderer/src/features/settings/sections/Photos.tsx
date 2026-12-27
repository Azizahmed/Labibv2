// LABIB: the whole file is Labib's (registered in docs/UPSTREAM.md)
// Settings › Agent capabilities › Photos (@labib/ui/photos): the account's included photos, and photos by API, with the person's own key for a photo
// service (labib/packages/photos), drawn with Settings' own parts
import { Badge, Button, Input, Select } from '../../../components/ui';
import { call, confirm } from '../../../lib/actions';
import { native } from '../../../lib/native';
import { useStore } from '../../../lib/store';
import { buyExtra, useCloud } from '../../cloud/cloudAccount';
import { Meter } from '../../cloud/PlanParts';
import { PhotosSettings, type PhotosBridge, type PhotosKit } from '@labib/ui/photos';
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SettingRow, SettingsGroup } from './shared';

const KIT: PhotosKit = { SettingsGroup, SettingRow, Button, Input, Select, Badge, Meter, row: SETTINGS_ROW, rowTitle: SETTINGS_ROW_TITLE, rowDescription: SETTINGS_ROW_DESCRIPTION };
const BRIDGE: PhotosBridge = { call, confirm, openLink: (url) => { void native().openExternal(url); } };
const BUYING: PhotosBridge = { ...BRIDGE, buyPhotos: () => buyExtra('photos') };

export function PhotosSection() {
  const given = useStore((s) => s.settings?.photos);
  const online = useStore((s) => s.conn === 'connected');
  // bought with the account signed in here
  const signedIn = useCloud((s) => !!s.view?.signedIn);
  return <PhotosSettings kit={KIT} bridge={signedIn ? BUYING : BRIDGE} online={online} {...(given ? { given } : {})} />;
}
