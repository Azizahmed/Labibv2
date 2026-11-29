/**
 * The window's half of the permission gate: before an app acts for the person (calling its server's tools, writing
 * into the chat), the person says yes once for that app in that chat. The core keeps their yes and refuses without
 * it (`mcpApps.permission`, host.ts); this asks for it in the card, once, however many requests wait on it.
 *
 * A no holds for as long as the frame is open (the app can't ask again and again); the next time the chat is opened
 * the person is asked again.
 */
import { AppRpcError, RPC_DENIED } from './session';

export interface GateDeps {
  /** whether the person already allowed the app in this chat (the core's record) */
  check(): Promise<boolean>;
  /** records their yes (the core) */
  grant(): Promise<void>;
  /** asks the person in the card: true for Allow */
  ask(): Promise<boolean>;
}

export class PermissionGate {
  private state: 'unknown' | 'allowed' | 'denied' = 'unknown';
  private asking: Promise<boolean> | null = null;

  constructor(private d: GateDeps) {}

  get allowed(): boolean { return this.state === 'allowed'; }

  /** Resolves when the app may act; a JSON-RPC refusal (-32000) for the view when the person said no. */
  async ensure(): Promise<void> {
    if (this.state === 'allowed') return;
    if (this.state === 'denied') throw new AppRpcError(RPC_DENIED, 'The person didn’t allow this app to act in the chat');
    this.asking ??= (async () => {
      if (await this.d.check().catch(() => false)) return true;
      if (!(await this.d.ask())) return false;
      await this.d.grant();
      return true;
    })().finally(() => { this.asking = null; });
    let yes: boolean;
    try { yes = await this.asking; }
    catch (e) { throw new AppRpcError(RPC_DENIED, `The app’s permission couldn’t be recorded: ${e instanceof Error ? e.message : String(e)}`); }
    this.state = yes ? 'allowed' : 'denied';
    if (!yes) throw new AppRpcError(RPC_DENIED, 'The person didn’t allow this app to act in the chat');
  }

  /** The core refused all the same (the yes was taken back, or the app's record is gone): ask again next time. */
  reset(): void { if (this.state === 'allowed') this.state = 'unknown'; }
}
