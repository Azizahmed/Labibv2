/**
 * What the phone keeps. Secrets (a computer's token) go to the secure store (iOS Keychain, Android Keystore); the rest
 * (the computers' addresses, the settings, this phone's own id) is plain app storage.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { newId, type DeviceIdentity } from '@appubot/protocol';
import { parseComputersFile, serializeComputersFile, tokenKey, type ComputersFile } from '../core/computers';
import { parseSettings, serializeSettings, type PhoneSettings } from '../core/settings';

const K = { computers: 'labib.computers.v1', settings: 'labib.settings.v1', device: 'labib.device.v1' } as const;

export async function loadComputers(): Promise<ComputersFile> {
  return parseComputersFile(await AsyncStorage.getItem(K.computers));
}
export const saveComputers = (file: ComputersFile): Promise<void> => AsyncStorage.setItem(K.computers, serializeComputersFile(file));

export async function loadSettings(): Promise<PhoneSettings> {
  return parseSettings(await AsyncStorage.getItem(K.settings));
}
export const saveSettings = (s: PhoneSettings): Promise<void> => AsyncStorage.setItem(K.settings, serializeSettings(s));

export const getToken = (id: string): Promise<string | null> => SecureStore.getItemAsync(tokenKey(id));
export const setToken = (id: string, token: string): Promise<void> => SecureStore.setItemAsync(tokenKey(id), token);
export const deleteToken = (id: string): Promise<void> => SecureStore.deleteItemAsync(tokenKey(id));

/**
 * This phone as a computer sees it. The id is made once per install and kept (a computer that pairs this phone again
 * puts it in the same place); the name is what the person sees in the computer's device list.
 */
export async function deviceIdentity(): Promise<DeviceIdentity> {
  let id = await AsyncStorage.getItem(K.device);
  if (!id) {
    id = newId('ph');
    await AsyncStorage.setItem(K.device, id);
  }
  return {
    id,
    name: Device.deviceName ?? Device.modelName ?? (Platform.OS === 'ios' ? 'iPhone' : 'Android phone'),
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    appVersion: Constants.expoConfig?.version ?? '0',
  };
}
