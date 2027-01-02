/**
 * The phone's Labib account (core/cloudAccount.ts), with what this phone gives it: the secure store for the session, its
 * random bytes, and the browser. Google's page and the payment page open in the system's own browser tab over the app
 * (never a web view: the person sees whose page it is, and their saved cards and accounts are there), and come back by
 * `labib://cloud/…` (app/cloud/*).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { CryptoDigestAlgorithm, digest, getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { useSyncExternalStore } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { CLOUD_SIGNED_IN_LINK } from '@appubot/protocol';
import { SITE } from '@labib/brand';
import { CloudAccount, type CloudState } from '../core/cloudAccount';
import { signedInFromParams, type PlanPick } from '../core/cloudStart';
import { installPlanWords } from '../core/planWords';
import { model, pairWith } from './app';
import * as storage from './storage';

installPlanWords();

/** the backend: Labib's own, or the one a development build names (`LABIB_API_URL`, app.config.js) */
const BASE = (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl || SITE.api;

export const cloud = new CloudAccount({
  baseUrl: BASE,
  secret: { get: (k) => SecureStore.getItemAsync(k), set: (k, v) => SecureStore.setItemAsync(k, v), delete: (k) => SecureStore.deleteItemAsync(k) },
  plain: { get: (k) => AsyncStorage.getItem(k), set: (k, v) => AsyncStorage.setItem(k, v), delete: (k) => AsyncStorage.removeItem(k) },
  device: storage.deviceIdentity,
  language: () => model.get().lang,
  crypto: { randomBytes: (n) => getRandomBytes(n), sha256: async (b) => new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, new Uint8Array(b))) },
  pairWith: (info) => pairWith(info),
});

/** A slice of the account's state: a field as it is, never a copy (ui/hooks.ts `useApp`'s rule). */
export function useCloud<T>(select: (s: CloudState) => T): T {
  return useSyncExternalStore(cloud.store.subscribe, () => select(cloud.store.get()), () => select(cloud.store.get()));
}

/** The account is read again when the app comes back to the front: a payment or a change made in the browser shows at once. */
export function watchCloud(): () => void {
  const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void cloud.refresh(); });
  return () => sub.remove();
}

const query = (url: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const part of (url.split('?')[1] ?? '').split('#')[0]!.split('&')) {
    const at = part.indexOf('=');
    if (at > 0) { try { out[decodeURIComponent(part.slice(0, at))] = decodeURIComponent(part.slice(at + 1)); } catch { /* not ours */ } }
  }
  return out;
};

/**
 * Sign in with Google in the browser. `false`: the person closed the page. On iOS the answer comes here; on Android the
 * link also opens app/cloud/signed-in.tsx: `finishSignIn` does it once whichever is first.
 */
export async function signInWithGoogle(): Promise<boolean> {
  const url = await cloud.startGoogle();
  const r = await WebBrowser.openAuthSessionAsync(url, CLOUD_SIGNED_IN_LINK);
  if (r.type !== 'success') return cloud.store.get().signedIn;
  const back = signedInFromParams(query(r.url));
  if (!back) return false;
  await cloud.finishSignIn(back);
  return true;
}

const openPage = async (url: string): Promise<void> => {
  try { await WebBrowser.openBrowserAsync(url, { showTitle: true }); } catch { await Linking.openURL(url); }
};

/** The payment page for a plan, over the app. */
export async function pay(pick: PlanPick & { plan: string }): Promise<void> {
  await openPage(await cloud.checkout(pick));
  void cloud.refresh();
}

/** The account's own page: the plan, the card, cancelling. */
export async function openAccountPage(): Promise<void> {
  await openPage(await cloud.portal());
  void cloud.refresh();
}

/** iOS keeps the payment page over the app after its link came back: put it away. Android's closes by itself. */
export function closePage(): void {
  if (Platform.OS === 'ios') void WebBrowser.dismissBrowser();
}
