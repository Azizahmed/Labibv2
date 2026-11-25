// The app's entry. The polyfills come first, before anything that loads the shared protocol package: its key
// exchange (@noble) reads `crypto` once, when it is first loaded (src/platform/polyfills.ts). Then Expo Router starts.
import './src/platform/polyfills';
import 'expo-router/entry';
