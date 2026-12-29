/**
 * What the phone keeps. Secrets (a computer's token) go to the secure store (iOS Keychain, Android Keystore), and so do
 * each computer's last task list (core/tasksKept.ts) and agents (core/rosterKept.ts); the rest (the computers' addresses, the settings, this phone's own
 * id) is plain app storage.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { TaskSchema, WorkspaceSchema, newId, type DeviceIdentity, type Workspace } from '@appubot/protocol';
import { parseComputersFile, serializeComputersFile, tokenKey, type ComputersFile } from '../core/computers';
import { parseSettings, serializeSettings, type PhoneSettings } from '../core/settings';
import { parseLists } from '../core/workspaces';
import { rosterKeeper } from '../core/rosterKept';
import { tasksKeeper, type KeptStore } from '../core/tasksKept';
import { sealedCache } from './localCache';

export { sealedCache };

const K = { computers: 'labib.computers.v1', settings: 'labib.settings.v1', device: 'labib.device.v1', workspaces: 'labib.workspaces.v1' } as const;

export async function loadComputers(): Promise<ComputersFile> {
  return parseComputersFile(await AsyncStorage.getItem(K.computers));
}
export const saveComputers = (file: ComputersFile): Promise<void> => AsyncStorage.setItem(K.computers, serializeComputersFile(file));

export async function loadSettings(): Promise<PhoneSettings> {
  return parseSettings(await AsyncStorage.getItem(K.settings));
}
export const saveSettings = (s: PhoneSettings): Promise<void> => AsyncStorage.setItem(K.settings, serializeSettings(s));

/** each paired computer's workspaces as it last listed them (the switcher shows at once at the next start) */
export async function loadWorkspaceLists(): Promise<Record<string, Workspace[]>> {
  return parseLists(await AsyncStorage.getItem(K.workspaces), (w) => { const r = WorkspaceSchema.safeParse(w); return r.success ? r.data : null; });
}
export const saveWorkspaceLists = (lists: Record<string, Workspace[]>): Promise<void> => AsyncStorage.setItem(K.workspaces, JSON.stringify(lists));

export const getToken = (id: string): Promise<string | null> => SecureStore.getItemAsync(tokenKey(id));
export const setToken = (id: string, token: string): Promise<void> => SecureStore.setItemAsync(tokenKey(id), token);
export const deleteToken = (id: string): Promise<void> => SecureStore.deleteItemAsync(tokenKey(id));

const secure: KeptStore = { get: (k) => SecureStore.getItemAsync(k), set: (k, v) => SecureStore.setItemAsync(k, v), delete: (k) => SecureStore.deleteItemAsync(k) };

/** each computer's agents as last seen, in the secure store: Home shows them dimmed until it answers (core/rosterKept.ts) */
export const keptRoster = rosterKeeper(secure);

/** each computer's last task list, in the secure store, shown at once at the next launch (core/tasksKept.ts) */
export const keptTasks = tasksKeeper(
  secure,
  (raw) => { const r = TaskSchema.safeParse(raw); return r.success ? r.data : null; },
);

/**
 * This phone as a computer sees it. The id is made once per install and kept (a computer that pairs this phone again
 * puts it in the same place); the name is what the person sees in the computer's device list.
 */
let cachedDevice: DeviceIdentity | null = null;
export async function deviceIdentity(): Promise<DeviceIdentity> {
  if (cachedDevice) return cachedDevice;
  let id = await AsyncStorage.getItem(K.device);
  if (!id) {
    id = newId('ph');
    await AsyncStorage.setItem(K.device, id);
  }
  cachedDevice = {
    id,
    name: Device.deviceName ?? Device.modelName ?? (Platform.OS === 'ios' ? 'iPhone' : 'Android phone'),
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    appVersion: Constants.expoConfig?.version ?? '0',
  };
  return cachedDevice;
}
