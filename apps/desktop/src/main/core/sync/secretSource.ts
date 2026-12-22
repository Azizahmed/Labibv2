/** LABIB: how the synced log reads and writes a service's secrets (docs/SYNC-PLAN.md, Phase 4; secretSources.ts has them all). */

/** One record in the clear (a channel, a Vault item, an app's sign-in). */
export interface SecretRecord {
  id: string;
  fields: Record<string, unknown>;
  /** fields that are kept but can't be opened on this computer: on writing, what is kept stays */
  locked?: readonly string[];
}

export interface SecretSource {
  /** everything the service keeps, opened */
  read(): SecretRecord[];
  /** everything it is to keep now, written at once and sealed its own way; `changed`: the records that did */
  write(records: SecretRecord[], changed: ReadonlySet<string>): void;
  /** told after each change the service makes itself */
  onWrite: (() => void) | null;
  /** writes still waiting are made now */
  flush?(): void;
}

export interface SecretSpec {
  /** the collection in the log (syncOps.ts `SEALED`) */
  c: string;
  source: SecretSource;
  /** fields that are this computer's own (a status, a tool list it read itself) */
  local?: readonly string[];
  /** what those start as on a computer the record is new to */
  defaults?: Record<string, unknown>;
  /** records that stay on this computer (an address only it can reach, a phone linked to it) */
  mine?: (r: SecretRecord) => boolean;
  /** what makes two records the same thing entered twice: at the first merge the one already there is kept (firstMerge.ts) */
  twin?: (r: SecretRecord) => string | undefined;
}
