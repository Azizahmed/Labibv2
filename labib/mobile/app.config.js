/**
 * The phone app's identity and native setup (docs/PLAN.md, phase 9). Plain JS so `expo` reads it without a loader.
 * Names mirror @labib/brand's `APP` (labib/packages/brand/src/site.ts): Labib / لبيب, scheme `labib`.
 *
 * Push (Firebase Cloud Messaging) needs the owner's own Firebase project: put its files at the paths below, or point
 * the environment variables at them (EAS secrets of type "file"). Without them the app builds and runs; it only
 * cannot register for notifications (labib/mobile/README.md, "Push notifications").
 */
const fs = require('node:fs');
const path = require('node:path');

/** the tile of Labib's mark (the owner's logo, 2026-12-28; @labib/brand LOGO_COLORS): charcoal, with white eyes */
const MARK_TILE = '#2e3136';
/** the app's page, light and dark (src/core/theme.ts MONO): the splash and the window behind the app */
const PAGE_LIGHT = '#fcfcfc';
const PAGE_DARK = '#262624';

const fileFor = (envName, fallback) => {
  const fromEnv = process.env[envName];
  if (fromEnv) return fromEnv;
  return fs.existsSync(path.join(__dirname, fallback)) ? fallback : undefined;
};
const googleServicesFile = fileFor('GOOGLE_SERVICES_JSON', './google-services.json');
const iosServicesFile = fileFor('GOOGLE_SERVICE_INFO_PLIST', './GoogleService-Info.plist');

/** @type {import('expo/config').ExpoConfig} */
module.exports = {
  name: 'Labib',
  slug: 'labib',
  scheme: 'labib',
  version: '0.2.16',
  orientation: 'portrait',
  icon: './assets/icon.png',
  // light, dark or like the phone, chosen in Settings > Appearance; before the app has read it, the splash is the phone's
  userInterfaceStyle: 'automatic',
  backgroundColor: PAGE_LIGHT,
  // Arabic and English only (docs/PLAN.md, decision 12); the OS shows the app's name and the permission texts in either
  locales: { ar: './locales/ar.json', en: './locales/en.json' },
  ios: {
    bundleIdentifier: 'sa.labib.app',
    supportsTablet: false,
    ...(iosServicesFile ? { googleServicesFile: iosServicesFile } : {}),
    infoPlist: {
      CFBundleAllowMixedLocalizations: true,
      // the computer's own address is on the same Wi-Fi: iOS asks once before an app talks to the local network
      NSLocalNetworkUsageDescription: 'Labib connects to your computer on the same Wi-Fi.',
      // voice calls and dictation: mic + on-device AR/EN speech language detection
      NSMicrophoneUsageDescription: 'Labib hears you through the microphone during a voice call or dictation, only while it is on.',
      NSSpeechRecognitionUsageDescription: 'Labib uses on-device speech recognition to automatically tell Arabic and English apart during voice calls and dictation.',
    },
  },
  android: {
    package: 'sa.labib.app',
    // one higher for every APK that is given out: Android refuses one with a lower number than the installed app's
    versionCode: 18,
    ...(googleServicesFile ? { googleServicesFile } : {}),
    adaptiveIcon: {
      // the icons are made by scripts/make-assets.py from the brand's master picture of the mark
      foregroundImage: './assets/adaptive-icon.png',
      monochromeImage: './assets/adaptive-icon-mono.png',
      backgroundColor: MARK_TILE,
    },
    // RECORD_AUDIO: voice calls and dictation (modules/labib-voice); the app says why before Android asks
    permissions: ['android.permission.CAMERA', 'android.permission.POST_NOTIFICATIONS', 'android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS'],
    // what libraries ask for and the app never needs
    blockedPermissions: ['android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE', 'android.permission.SYSTEM_ALERT_WINDOW'],
  },
  plugins: [
    // plain http/ws only for the computer on the local network; Labib's servers TLS-only (plugins/networkSecurity.js)
    './plugins/withLocalNetwork',
    'expo-router',
    'expo-secure-store',
    'expo-localization',
    [
      'expo-camera',
      { cameraPermission: 'Labib uses the camera to scan the pairing code on your computer.', recordAudioAndroid: false },
    ],
    [
      'expo-notifications',
      { icon: './assets/notification-icon.png', color: MARK_TILE },
    ],
    [
      'expo-splash-screen',
      {
        // Labib's mark on the app's page: the charcoal tile in light, reversed to a white one in dark (scripts/make-assets.py)
        image: './assets/brand/splash-mark.png',
        imageWidth: 128,
        resizeMode: 'contain',
        backgroundColor: PAGE_LIGHT,
        dark: { image: './assets/brand/splash-mark-dark.png', backgroundColor: PAGE_DARK },
      },
    ],
    // a debug APK that carries its JS (LABIB_BUNDLE_DEBUG=1, scripts/build-android.sh)
    './plugins/withBundledDebug',
    // iOS 18.0 deployment target for on-device Core ML voice
    './plugins/withIosDeploymentTarget',
    // Keep release APK small (arm64-v8a ABI filter + compressed .so / bundle + resource shrinking)
    './plugins/withAndroidReleaseSize',
    // the APK people download is signed with Labib's own key, never the template's public one
    './plugins/withReleaseSigning',
  ],
  experiments: { typedRoutes: false },
  extra: {
    // the EAS project is created by the owner (`eas init`); until then builds are local
    eas: { projectId: process.env.EAS_PROJECT_ID },
    accent: MARK_TILE,
    accentLight: MARK_TILE,
    // a development build's own backend (src/platform/cloud.ts); a release is always Labib's
    ...(process.env.LABIB_API_URL ? { apiUrl: process.env.LABIB_API_URL } : {}),
  },
};
