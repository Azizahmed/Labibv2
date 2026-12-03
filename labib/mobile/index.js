// The app's entry. The polyfills come first, before anything that loads the shared protocol package: its key
// exchange (@noble) reads `crypto` once, when it is first loaded (src/platform/polyfills.ts). Then Expo Router starts.
import './src/platform/polyfills';
// then plain http/ws only to the local network, before anything connects (src/core/netGuard.ts)
import './src/platform/plainGuard';
import 'expo-router/entry';
