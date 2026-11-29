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
const { withAndroidManifest } = require('expo/config-plugins');

const NAVY = '#192732';
const GOLD = '#E8B868';
const AMBER = '#C88840';
/** the desktop's page tones (packages/theme tokens.css `--ab-tone-page`), light and dark: the splash and the window behind the app */
const PAGE_LIGHT = '#FDFDFD';
const PAGE_DARK = '#121212';

const fileFor = (envName, fallback) => {
  const fromEnv = process.env[envName];
  if (fromEnv) return fromEnv;
  return fs.existsSync(path.join(__dirname, fallback)) ? fallback : undefined;
};
const googleServicesFile = fileFor('GOOGLE_SERVICES_JSON', './google-services.json');
const iosServicesFile = fileFor('GOOGLE_SERVICE_INFO_PLIST', './GoogleService-Info.plist');

/**
 * The phone reaches a computer on the same Wi-Fi (or over Tailscale) at its own address, with plain `http://` and
 * `ws://`: what goes over them is the end-to-end encrypted channel (X25519 and AES-256-GCM, the computer's key pinned
 * from the QR), so the transport needn't be TLS, and a computer's address has no certificate to give. Android blocks
 * plain traffic in release builds unless the app says so (debug builds always allow it, which hid this).
 */
const withLocalNetwork = (config) => withAndroidManifest(config, (c) => {
  const app = c.modResults.manifest.application?.[0];
  if (app) app.$['android:usesCleartextTraffic'] = 'true';
  return c;
});

/** @type {import('expo/config').ExpoConfig} */
module.exports = {
  name: 'Labib',
  slug: 'labib',
  scheme: 'labib',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  // light and dark like the desktop, following the phone (Settings > Appearance overrides it inside the app)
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
      // voice calls and dictation (on an iPhone they hear through the paired computer)
      NSMicrophoneUsageDescription: 'Labib hears you through the microphone during a voice call or dictation, only while it is on.',
    },
  },
  android: {
    package: 'sa.labib.app',
    ...(googleServicesFile ? { googleServicesFile } : {}),
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      monochromeImage: './assets/adaptive-icon-mono.png',
      backgroundColor: NAVY,
    },
    // RECORD_AUDIO: voice calls and dictation (modules/labib-voice); the app says why before Android asks
    permissions: ['android.permission.CAMERA', 'android.permission.POST_NOTIFICATIONS', 'android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS'],
    // what libraries ask for and the app never needs
    blockedPermissions: ['android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE', 'android.permission.SYSTEM_ALERT_WINDOW'],
  },
  plugins: [
    withLocalNetwork,
    'expo-router',
    'expo-secure-store',
    'expo-localization',
    [
      'expo-camera',
      { cameraPermission: 'Labib uses the camera to scan the pairing code on your computer.', recordAudioAndroid: false },
    ],
    [
      'expo-notifications',
      { icon: './assets/notification-icon.png', color: AMBER },
    ],
    [
      'expo-splash-screen',
      {
        // the brand's wordmark on the desktop's page tone: dark letters on light (assets/brand/logo-on-light.png, the
        // same art with its letters inked), the brand's own light letters on dark
        image: './assets/brand/logo-on-light.png',
        imageWidth: 240,
        resizeMode: 'contain',
        backgroundColor: PAGE_LIGHT,
        dark: { image: '../packages/brand/assets/labib-logo-transparent.png', backgroundColor: PAGE_DARK },
      },
    ],
    // a debug APK that carries its JS (LABIB_BUNDLE_DEBUG=1, scripts/build-android.sh)
    './plugins/withBundledDebug',
  ],
  experiments: { typedRoutes: false },
  extra: {
    // the EAS project is created by the owner (`eas init`); until then builds are local
    eas: { projectId: process.env.EAS_PROJECT_ID },
    accent: GOLD,
    accentLight: AMBER,
  },
};
