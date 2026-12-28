/**
 * Notification permission and the phone's push token (expo-notifications). core/push.ts is the logic; this is the
 * platform. What reaches the computer is `devices.setPush` (platform/app.ts `syncPush`).
 *
 * The relay sends the pushes (relay.labib.bot: `POST /push`, labib/relay/src/push.ts) through the owner's Firebase
 * project: the app is built with that project's `google-services.json` and the relay holds its service account
 * (README.md, "Push notifications").
 *
 * TODO(ios): the relay sends through Firebase Cloud Messaging, whose token on iOS is not the raw APNs token that
 * `getDevicePushTokenAsync` gives. Getting it takes the Firebase iOS SDK (`@react-native-firebase/messaging`, which needs a
 * development build and its config plugin). Until it is added `IOS_FCM_READY` stays false and an iPhone does not
 * register (the app says notifications are not available yet there) instead of registering a token Firebase would refuse.
 */
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { LOGO_COLORS } from '@labib/brand';

export const IOS_FCM_READY = false;

export type PushAvailability =
  | { state: 'ready'; token: string; platform: 'ios' | 'android' }
  /** the OS has not been asked yet (it is, when the person pairs, or switches notifications on) */
  | { state: 'undetermined' }
  | { state: 'denied' }
  | { state: 'unsupported'; reason: 'simulator' | 'ios_fcm' | 'no_token' };

let handled = false;
/** How a notification that arrives while the app is open shows: as a banner, unless its chat is the one on screen (`onScreen`): computers send it either way. */
export function setupNotifications(onScreen: (data: unknown) => boolean): void {
  if (handled) return;
  handled = true;
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const show = !onScreen(n.request.content.data);
      return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: false, shouldSetBadge: false };
    },
  });
  if (Platform.OS === 'android') {
    void Notifications.setNotificationChannelAsync('default', {
      name: 'Labib', importance: Notifications.AndroidImportance.HIGH, lightColor: LOGO_COLORS.eyes, // the logo's white: a light can't shine charcoal
    });
  }
}

/** Whether the OS lets this app notify, without asking. */
export async function pushPermission(): Promise<'granted' | 'denied' | 'undetermined'> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

let forgetting: Promise<void> = Promise.resolve();
/**
 * End this phone's token, so no computer that was told it can notify the phone any more: when the person unpairs one
 * (it may be off, or not Labib as we made it, and keep the token), or switches notifications off. The next
 * registration gets a new token; a computer still holding the old one is told it is dead and forgets it.
 */
export function forgetPushToken(): Promise<void> {
  // iPhones give no token yet, and an Android build without Firebase has none to end
  if (Platform.OS === 'android') forgetting = forgetting.then(() => Notifications.unregisterForNotificationsAsync()).catch(() => undefined);
  return forgetting;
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
  // never the token that is being ended
  await forgetting;
  try {
    const t = await Notifications.getDevicePushTokenAsync();
    return typeof t.data === 'string' && t.data ? { state: 'ready', token: t.data, platform: Platform.OS === 'ios' ? 'ios' : 'android' } : { state: 'unsupported', reason: 'no_token' };
  } catch {
    // Android without a Firebase project in the build: no token to give
    return { state: 'unsupported', reason: 'no_token' };
  }
}
