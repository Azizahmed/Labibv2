import { vi } from 'vitest';

// LABIB: a fresh Labib opens in Arabic (lib/i18n.ts); the window's tests that draw in a DOM read AppuBot's English words, so
// they start as a person who chose English does. A test that sets the language itself still does.
if (typeof document !== 'undefined') localStorage.setItem('appubot:language', 'en');

// LABIB: a test's own home is its only home. GitHub's machines (and some people's Linux) name another folder for settings
// here, and a test would write its made-up sign-ins into the real one.
for (const k of ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME']) delete process.env[k];

// LABIB: `vi.waitFor` gives up after a second by itself, which a slow machine takes now and then for one turn of a chat.
// What it waits for must still come; a test that names its own time keeps it.
const { waitFor } = vi;
vi.waitFor = (check, o) => waitFor(check, typeof o === 'number' ? o : { timeout: 10_000, ...o });
