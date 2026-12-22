/**
 * LABIB: one Labib on several computers, as the app shows it (docs/SYNC-PLAN.md, Phase 5): whether this computer is one of
 * its copies, where it runs now, and what became of this computer's own agents when the copies first met.
 */
import { z } from 'zod';

const Ms = z.number().int().nonnegative();

export const SyncStatusSchema = z.object({
  /** sync is on on this computer */
  on: z.boolean(),
  /** this computer is one of the copies: its agents are the cloud computer's too */
  one: z.boolean(),
  /** which Labib it is a copy of: the same on each of its computers, so the phone app shows them as one */
  labib: z.string().max(80).optional(),
  /** what runs routines and answers the chat channels now; absent while the account service hasn't said */
  runs: z.object({
    where: z.enum(['computer', 'cloud']),
    /** it is this very computer */
    here: z.boolean(),
    /** the person's own computer that runs, by name */
    name: z.string().optional(),
  }).optional(),
  /** the copies haven't met yet: waiting for the agents here to finish (`busy`), or for the cloud computer (`cloud`) */
  waiting: z.enum(['busy', 'cloud']).optional(),
  /** the copies last swapped changes */
  lastAt: Ms.optional(),
  /** how the first merge went on this computer */
  merged: z.object({
    at: Ms,
    /** whose agents stayed (`both`: the copies had met before) */
    kept: z.enum(['cloud', 'computer', 'both']),
    /** this computer's own agents, while the backup is there */
    backup: z.object({ path: z.string(), agents: z.number().int(), groups: z.number().int() }).optional(),
    seen: z.boolean().optional(),
    broughtBack: Ms.optional(),
  }).optional(),
});
export type SyncStatus = z.infer<typeof SyncStatusSchema>;

export const OneLabibMethods = {
  'sync.status': { params: z.object({}), result: SyncStatusSchema },
  /** the person read what became of this computer's agents */
  'sync.seen': { params: z.object({}), result: SyncStatusSchema },
  /** this computer's own agents again, from the backup, as new ones beside those that are here; `failed`: the ones that couldn't */
  'sync.bringBack': { params: z.object({}), result: z.object({ agents: z.number().int(), failed: z.array(z.string()) }) },
} as const;

export const OneLabibEvents = { 'sync.updated': SyncStatusSchema } as const;
