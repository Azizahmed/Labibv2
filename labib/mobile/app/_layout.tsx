// first: Intl.PluralRules for Hermes, before anything counts a word (src/core/pluralRules.ts)
import '../src/platform/intl';
import { useFonts } from 'expo-font';
import * as Localization from 'expo-localization';
import * as Notifications from 'expo-notifications';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, I18nManager, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { pushTarget } from '../src/core/push';
import { boot, model, setForeground, switchComputer } from '../src/platform/app';
import { installCipher } from '../src/platform/cipher';
import { setupNotifications } from '../src/platform/push';
import { useApp, useWords } from '../src/ui/hooks';
import { color } from '../src/ui/theme';

installCipher();
setupNotifications();
void SplashScreen.preventAutoHideAsync();

const FONTS = {
  'PlexArabic-Regular': require('@labib/brand/assets/fonts/IBMPlexSansArabic-Regular.ttf'),
  'PlexArabic-Medium': require('@labib/brand/assets/fonts/IBMPlexSansArabic-Medium.ttf'),
  'PlexArabic-SemiBold': require('@labib/brand/assets/fonts/IBMPlexSansArabic-SemiBold.ttf'),
  'PlexArabic-Bold': require('@labib/brand/assets/fonts/IBMPlexSansArabic-Bold.ttf'),
};

export default function RootLayout() {
  const [fontsReady, fontError] = useFonts(FONTS);
  const booted = useApp((m) => m.booted);
  const { rtl } = useWords();
  const router = useRouter();

  useEffect(() => {
    void boot(Localization.getLocales().map((l) => l.languageTag));
    const sub = AppState.addEventListener('change', (s) => setForeground(s === 'active'));
    return () => sub.remove();
  }, []);

  // Arabic mirrors the system's own parts too (tab order, the back swipe) from the next launch on; the app's screens
  // follow the language at once (ui/kit.tsx `Screen`)
  useEffect(() => {
    if (I18nManager.isRTL !== rtl) {
      I18nManager.allowRTL(rtl);
      I18nManager.forceRTL(rtl);
    }
  }, [rtl]);

  // a tap on a notification opens that computer's chat or the approvals
  useEffect(() => {
    if (!booted) return;
    const open = async (response: Notifications.NotificationResponse) => {
      const target = pushTarget(response.notification.request.content.data, model.get().computers.computers);
      if (!target) return;
      await switchComputer(target.computerId);
      router.push(target.href as never);
    };
    const sub = Notifications.addNotificationResponseReceivedListener((r) => { void open(r); });
    void Notifications.getLastNotificationResponseAsync().then((r) => { if (r) { void open(r); Notifications.clearLastNotificationResponse(); } });
    return () => sub.remove();
  }, [booted, router]);

  const ready = booted && (fontsReady || !!fontError);
  useEffect(() => { if (ready) void SplashScreen.hideAsync(); }, [ready]);
  if (!ready) return null;

  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: color.bg }}>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg }, animation: 'slide_from_right' }} />
      </View>
    </SafeAreaProvider>
  );
}
