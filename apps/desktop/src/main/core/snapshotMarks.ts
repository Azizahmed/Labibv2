/**
 * LABIB: what the gateway remembers of the snapshots it sent, so that a device coming back is sent what changed since
 * (protocol snapshotPatch.ts has the whole idea). Hashes only, for the newest few; a device whose snapshot is no longer
 * here is sent a whole one, as always. An id opens nothing by itself: it counts only for who it was made for (`who`:
 * the device, its role, its team member), and what goes out is compared with the snapshot that device may see now.
 */
import { createHash, randomUUID } from 'node:crypto';
import { diffSnapshot, marksOf, type SnapshotMarks, type SnapshotPatch } from '@appubot/protocol';

/** about 5 KB each for forty chats, 60 KB for several hundred */
const KEPT = 64;
const hash = (json: string): string => createHash('sha256').update(json).digest('base64').slice(0, 22);

interface Kept { who: string; marks: SnapshotMarks; before?: string }

export class SentSnapshots {
  private kept = new Map<string, Kept>();

  /** A whole snapshot goes to `who`: the id to send with it. */
  sent(who: string, snapshot: object): string {
    return this.keep({ who, marks: marksOf(snapshot, hash) });
  }

  /** What turns the snapshot `id` into `snapshot`, and the id of that; null when `id` isn't one of `who`'s kept here. */
  since(id: string | undefined, who: string, snapshot: object): { patch: SnapshotPatch; id: string } | null {
    const had = id ? this.kept.get(id) : undefined;
    if (!id || !had || had.who !== who) return null;
    // it has this one, so it won't ask from the one before; this one stays until it comes back with the next
    if (had.before) { this.kept.delete(had.before); had.before = undefined; }
    this.kept.delete(id);
    this.kept.set(id, had);
    const marks = marksOf(snapshot, hash);
    return { patch: diffSnapshot(id, had.marks, marks, snapshot), id: this.keep({ who, marks, before: id }) };
  }

  private keep(k: Kept): string {
    const id = randomUUID();
    this.kept.set(id, k);
    for (const old of this.kept.keys()) { if (this.kept.size <= KEPT) break; this.kept.delete(old); }
    return id;
  }
}
