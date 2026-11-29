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

// `structuredClone`: the cards' logic (@labib/genui `setAt`, `applyOps`) copies a card's props with it, and Hermes may
// not have it. A card's props are JSON (they crossed the wire as JSON), so a JSON copy is the same thing.
const sc = globalThis as unknown as { structuredClone?: <T>(v: T) => T };
if (typeof sc.structuredClone !== 'function') {
  sc.structuredClone = <T,>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
}
