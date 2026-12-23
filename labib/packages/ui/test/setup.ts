import { vi } from 'vitest';

// `vi.waitFor` gives up after a second by itself, which a slow machine takes now and then. What it waits for must still
// come; a test that names its own time keeps it (as in apps/desktop/vitest.setup.ts).
const { waitFor } = vi;
vi.waitFor = (check, o) => waitFor(check, typeof o === 'number' ? o : { timeout: 10_000, ...o });
