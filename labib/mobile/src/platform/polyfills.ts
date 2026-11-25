/**
 * What the shared packages expect of the runtime and Hermes lacks. Imported first of all (app/_layout.tsx): the key
 * exchange's library (@noble) takes `crypto` when it is first loaded, so this has to be there before the protocol
 * package is.
 *
 * - `crypto.getRandomValues`: expo-crypto's (the platform's secure random).
 * - `URL` and `URLSearchParams`, `TextEncoder`, `TextDecoder`, `queueMicrotask`, `WebSocket`: Expo and React Native bring them.
 */
import { getRandomValues } from 'expo-crypto';

const g = globalThis as unknown as { crypto?: Record<string, unknown> };
if (typeof g.crypto?.getRandomValues !== 'function') {
  g.crypto = { ...(g.crypto ?? {}), getRandomValues };
}
