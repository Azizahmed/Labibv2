/**
 * Notification permission and the phone's push token (expo-notifications). core/push.ts is the logic; this is the
 * platform. What reaches the computer is `devices.setPush` (platform/app.ts `syncPush`).
 *
 * TODO(labib/server): the relay that sends the pushes (relay.labib.azoz.cloud: `POST /push`, protocol push.ts) and the
 * Firebase project behind it are Labib's own server work, not built yet (docs/PLAN.md, phase 5). The owner creates the
 * Firebase project, adds `google-services.json` (Android) and `GoogleService-Info.plist` (iOS) to labib/mobile (see
 * app.config.js and README.md), and gives the relay the project's service account.
 *
 * TODO(ios): the relay sends through Firebase Cloud Messaging, whose token on iOS is not the raw APNs token that
 * `getDevicePushTokenAsync` gives. Getting it takes the Firebase iOS SDK (`@react-native-firebase/messaging`, which needs a
 * development build and its config plugin). Until it is added `IOS_FCM_READY` stays false and an iPhone does not
 * register (the app says notifications are not available yet there) instead of registering a token Firebase would refuse.
 */
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { COLORS } from '@labib/brand';

export const IOS_FCM_READY = false;

export type PushAvailability =
  | { state: 'ready'; token: string; platform: 'ios' | 'android' }
  /** the OS has not been asked yet (it is, when the person pairs, or switches notifications on) */
  | { state: 'undetermined' }
  | { state: 'denied' }
  | { state: 'unsupported'; reason: 'simulator' | 'ios_fcm' | 'no_token' };

let handled = false;
/** How a notification that arrives while the app is open shows: the computer sends none for what the phone is showing, so any that comes is wanted. */
export function setupNotifications(): void {
  if (handled) return;
  handled = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
  if (Platform.OS === 'android') {
    void Notifications.setNotificationChannelAsync('default', {
      name: 'Labib', importance: Notifications.AndroidImportance.HIGH, lightColor: COLORS.amber,
    });
  }
}

/** Whether the OS lets this app notify, without asking. */
export async function pushPermission(): Promise<'granted' | 'denied' | 'undetermined'> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

/**
 * The token to register with a computer. `ask`: show the OS's permission prompt if it hasn't been answered (only when
 * the person switched notifications on, never at startup).
 */
export async function ensurePush(ask: boolean): Promise<PushAvailability> {
  if (!Device.isDevice) return { state: 'unsupported', reason: 'simulator' };
  let p = await Notifications.getPermissionsAsync();
  if (!p.granted && ask && p.canAskAgain) p = await Notifications.requestPermissionsAsync();
  if (!p.granted) return p.canAskAgain && !ask ? { state: 'undetermined' } : { state: 'denied' };
  if (Platform.OS === 'ios' && !IOS_FCM_READY) return { state: 'unsupported', reason: 'ios_fcm' };
  try {
    const t = await Notifications.getDevicePushTokenAsync();
    return typeof t.data === 'string' && t.data ? { state: 'ready', token: t.data, platform: Platform.OS === 'ios' ? 'ios' : 'android' } : { state: 'unsupported', reason: 'no_token' };
  } catch {
    // Android without a Firebase project in the build: no token to give
    return { state: 'unsupported', reason: 'no_token' };
  }
}
