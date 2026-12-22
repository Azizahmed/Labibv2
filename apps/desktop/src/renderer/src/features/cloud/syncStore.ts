// LABIB: this computer's sync status (`sync.status` / `sync.updated`), followed by oneLabib.ts. Kept apart so cloudOnly.ts
// reads it without the two importing each other.
import { create } from 'zustand';
import type { SyncStatus } from '@appubot/protocol';

/** null until read, or from a core without it */
export const useSync = create<{ status: SyncStatus | null }>(() => ({ status: null }));
