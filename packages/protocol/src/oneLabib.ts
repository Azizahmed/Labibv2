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
  /**
   * Where this Labib works (docs/HOME-DESIGN.md), on a person's computer; absent while it never moved. `here` false: this
   * computer starts nothing, and what it holds is the last daily copy (`lastAt`), to read.
   */
  home: z.object({
    where: z.enum(['cloud', 'computer']), here: z.boolean(),
    /** the computer it is, by name, when that is another one */
    name: z.string().optional(),
  }).optional(),
  /** a move under way, or one that waits; absent when there is none */
  move: z.object({
    to: z.enum(['cloud', 'computer']),
    /**
     * `waiting`: for the agents to finish, or for the other side to answer; `copying` (`part` 0..1 when known);
     * `checking` both sides hold the same; `ask`: the home is another computer, and the person has to say whether this
     * one takes its place (`sync.home`); `room`: too little space where it goes (`needs` bytes); `failed`: tried again by itself
     */
    step: z.enum(['waiting', 'copying', 'checking', 'ask', 'room', 'failed']),
    part: z.number().min(0).max(1).optional(),
    needs: z.number().int().nonnegative().optional(),
    error: z.string().optional(),
  }).optional(),
  /** how the first merge went on this computer */
  merged: z.object({
    at: Ms,
    /** whose agents stayed (`both`: the copies had met before) */
    kept: z.enum(['cloud', 'computer', 'both']),
    /** this computer's own agents, while the backup is there */
    backup: z.object({ path: z.string(), agents: z.number().int(), groups: z.number().int() }).optional(),
    seen: z.boolean().optional(),
    broughtBack: Ms.optional(),
    /** both sets stayed: what the person may notice, by name */
    changed: z.object({
      /** this computer's agents that took another name */
      agents: z.array(z.object({ from: z.string(), to: z.string() })).max(200).optional(),
      /** its routines switched off, as the cloud ran the same one already */
      routines: z.array(z.string()).max(200).optional(),
      /** its keys and passwords kept under another name, as the cloud had another value for the same one */
      keys: z.array(z.object({ from: z.string(), to: z.string() })).max(200).optional(),
    }).optional(),
  }).optional(),
  /** files too big to copy: they stay where they are. `away`: those of them that aren't on this computer (the cloud has them) */
  tooBig: z.object({
    count: z.number().int(), names: z.array(z.string()).max(20), limit: z.number().int(),
    away: z.object({ count: z.number().int(), names: z.array(z.string()).max(20) }).optional(),
  }).optional(),
});
export type SyncStatus = z.infer<typeof SyncStatusSchema>;

export const OneLabibMethods = {
  'sync.status': { params: z.object({}), result: SyncStatusSchema },
  /** "Make this computer Labib's home": the answer to `move.step` `ask`; or a failed move tried again now */
  'sync.home': { params: z.object({ here: z.literal(true).optional() }), result: SyncStatusSchema },
  /** the person read what became of this computer's agents */
  'sync.seen': { params: z.object({}), result: SyncStatusSchema },
  /** this computer's own agents again, from the backup, as new ones beside those that are here; `failed`: the ones that couldn't */
  'sync.bringBack': { params: z.object({}), result: z.object({ agents: z.number().int(), failed: z.array(z.string()) }) },
} as const;

export const OneLabibEvents = { 'sync.updated': SyncStatusSchema } as const;
