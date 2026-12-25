// first: Intl.PluralRules for Hermes, before anything counts a word (src/core/pluralRules.ts)
import '../src/platform/intl';
import { useFonts } from 'expo-font';
import * as Localization from 'expo-localization';
import * as Notifications from 'expo-notifications';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { Appearance, AppState, I18nManager, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { pushTarget } from '../src/core/push';
import { boot, model, setForeground, showsNotice, switchComputer } from '../src/platform/app';
import { installCipher } from '../src/platform/cipher';
import { setupNotifications } from '../src/platform/push';
import { appearanceOverride } from '../src/core/theme';
import { useApp, useWords } from '../src/ui/hooks';
import { SignInSheet } from '../src/ui/SignInCard';
import { useTheme } from '../src/ui/theme';

installCipher();
setupNotifications(showsNotice);
void SplashScreen.preventAutoHideAsync();

const FONTS = {
  // the Labib theme's English (IBM Plex Sans Arabic, SIL OFL 1.1)
  'PlexArabic-Regular': require('@labib/brand/assets/fonts/IBMPlexSansArabic-Regular.ttf'),
  'PlexArabic-Medium': require('@labib/brand/assets/fonts/IBMPlexSansArabic-Medium.ttf'),
  'PlexArabic-SemiBold': require('@labib/brand/assets/fonts/IBMPlexSansArabic-SemiBold.ttf'),
  'PlexArabic-Bold': require('@labib/brand/assets/fonts/IBMPlexSansArabic-Bold.ttf'),
  // Arabic text (Noto Naskh Arabic, SIL OFL 1.1: assets/fonts/NotoNaskhArabic-OFL.txt), its static weights
  'NaskhArabic-Regular': require('../assets/fonts/NotoNaskhArabic-Regular.ttf'),
  'NaskhArabic-Medium': require('../assets/fonts/NotoNaskhArabic-Medium.ttf'),
  'NaskhArabic-SemiBold': require('../assets/fonts/NotoNaskhArabic-SemiBold.ttf'),
  'NaskhArabic-Bold': require('../assets/fonts/NotoNaskhArabic-Bold.ttf'),
  // the desktop's Latin face (Geist, SIL OFL 1.1: assets/fonts/Geist-OFL.txt), static weights cut from its variable font
  'Geist-Regular': require('../assets/fonts/Geist-Regular.ttf'),
  'Geist-Medium': require('../assets/fonts/Geist-Medium.ttf'),
  'Geist-SemiBold': require('../assets/fonts/Geist-SemiBold.ttf'),
  'Geist-Bold': require('../assets/fonts/Geist-Bold.ttf'),
};

export default function RootLayout() {
  const [fontsReady, fontError] = useFonts(FONTS);
  const booted = useApp((m) => m.booted);
  const { rtl } = useWords();
  const router = useRouter();
  const theme = useTheme();
  const themeSetting = useApp((m) => m.settings.theme);

  useEffect(() => {
    void boot(Localization.getLocales().map((l) => l.languageTag));
    const sub = AppState.addEventListener('change', (s) => setForeground(s === 'active'));
    return () => sub.remove();
  }, []);

  // Arabic mirrors the system's own parts too (the back swipe, the screens' slide) from the next launch on; the app's
  // screens and the tab bar follow the language at once (ui/kit.tsx `Screen`, (tabs)/_layout.tsx)
  // (only once the saved language is read: before that the model says English, which would undo Arabic at every start)
  useEffect(() => {
    if (booted && I18nManager.isRTL !== rtl) {
      I18nManager.allowRTL(rtl);
      I18nManager.forceRTL(rtl);
    }
  }, [booted, rtl]);

  // light or dark: the system's own parts (alerts, the keyboard) follow the person's choice, and the window behind the
  // app takes the page's tone so nothing flashes the other colour between screens
  useEffect(() => {
    if (!booted) return;
    try { Appearance.setColorScheme(appearanceOverride(themeSetting)); } catch { /* an older React Native */ }
  }, [booted, themeSetting]);
  useEffect(() => { void SystemUI.setBackgroundColorAsync(theme.c.bg).catch(() => undefined); }, [theme.c.bg]);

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
      <View style={{ flex: 1, backgroundColor: theme.c.bg }}>
        <StatusBar style={theme.c.statusBar} />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.c.bg }, animation: 'slide_from_right' }} />
        {/* a browser asking to sign in ends within minutes: it is asked about over whatever screen is open */}
        <SignInSheet />
      </View>
    </SafeAreaProvider>
  );
}
