/**
 * LABIB: where the person's one Labib works, as their computer knows it (docs/HOME-DESIGN.md): in the cloud while they
 * subscribe, on their computer otherwise. The backend keeps it; this follows it, keeps the last word on disk, and makes
 * the moves.
 */
export class Home {
  /** the home is elsewhere: this computer starts no turn, routine, workflow or chat channel (`SystemService.cloudWorking`) */
  get away(): boolean { return false; }
}
