/**
 * Imported by index.js right after the polyfills (it loads the protocol package, which needs their `crypto` first), and
 * before anything opens a connection: plain `http://` and `ws://` go only to the local network (core/netGuard.ts).
 */
import { installPlainGuard } from '../core/netGuard';

installPlainGuard();
