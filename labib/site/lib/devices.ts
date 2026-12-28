/** Where Labib can be had, in the order the pages show it, with its words. Its logo: components/DeviceLogo.tsx. */
import { t, type Key, type Lang } from './strings';

export type DeviceId = 'windows' | 'mac' | 'linux' | 'android' | 'iphone' | 'web' | 'chrome';
export type DeviceState = 'devices.now' | 'devices.subscribers' | 'devices.soon';
/** `runs`: Labib and the agents work on it. The others connect to that computer, or to the cloud one */
export interface Device { id: DeviceId; runs: boolean; name: string | Key; line: Key; state: DeviceState }

export const DEVICES: readonly Device[] = [
  { id: 'windows', runs: true, name: 'Windows', line: 'devices.windows', state: 'devices.now' },
  { id: 'mac', runs: true, name: 'Mac', line: 'download.mac.needs', state: 'devices.now' },
  { id: 'linux', runs: true, name: 'Linux', line: 'devices.linux', state: 'devices.now' },
  { id: 'android', runs: false, name: 'Android', line: 'devices.android', state: 'devices.now' },
  { id: 'iphone', runs: false, name: 'iPhone', line: 'devices.iphone.line', state: 'devices.soon' },
  { id: 'web', runs: false, name: 'devices.web', line: 'devices.web.line', state: 'devices.subscribers' },
  { id: 'chrome', runs: false, name: 'devices.chrome', line: 'devices.chrome.line', state: 'devices.soon' },
];

export const device = (id: DeviceId): Device => DEVICES.find((d) => d.id === id)!;
/** a product's own name stays as it is; the rest are words */
export const deviceName = (lang: Lang, d: Device) => (d.name.startsWith('devices.') ? t(lang, d.name as Key) : d.name);
