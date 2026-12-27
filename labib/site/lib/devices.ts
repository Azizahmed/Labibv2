/** Where Labib can be had, in the order the pages show it: the mark that stands for each, its colour, and its words. */
import type { MarkKind } from '@labib/brand';
import { t, type Key, type Lang } from './strings';

export interface Device { id: string; kind: MarkKind; color: string; name: string | Key; line: Key; state: 'devices.now' | 'devices.subscribers' | 'devices.soon' }

export const DEVICES: readonly Device[] = [
  { id: 'windows', kind: 'computer', color: '#6cb7d8', name: 'Windows', line: 'devices.windows', state: 'devices.now' },
  { id: 'mac', kind: 'computer', color: '#4bb5a8', name: 'Mac', line: 'devices.mac', state: 'devices.now' },
  { id: 'linux', kind: 'computer', color: '#dcb583', name: 'Linux', line: 'devices.linux', state: 'devices.now' },
  { id: 'android', kind: 'phone', color: '#e2b948', name: 'Android', line: 'devices.android', state: 'devices.now' },
  { id: 'web', kind: 'cloud', color: '#74bd83', name: 'devices.web', line: 'devices.web.line', state: 'devices.subscribers' },
  { id: 'chrome', kind: 'labib', color: '#a894e0', name: 'devices.chrome', line: 'devices.chrome.line', state: 'devices.soon' },
  { id: 'iphone', kind: 'phone', color: '#e98390', name: 'iPhone', line: 'devices.iphone.line', state: 'devices.soon' },
];

/** a product's own name stays as it is; the rest are words */
export const deviceName = (lang: Lang, d: Device) => (d.name.startsWith('devices.') ? t(lang, d.name as Key) : d.name);
