/**
 * What keeps Labib awake, read from AppuBot's core (apps/desktop/src/main/core) and Labib's own parts. `RestCore` is the
 * little of `CoreCtx` this needs, so tests hand in fakes; the real `CoreCtx` fits it as it is.
 *
 * Busy means any of:
 *  - a turn running or queued (`chat.busyThreads`), a bot working or waiting on you (a thread not idle: an approval or
 *    a question that would expire), a goal on
 *  - computer use on a thread (`computer.activeThreadId`), live view watched, teach mode recording
 *  - voice: a transcription or a reading, a voice model downloading
 *  - a device connected to the gateway (a phone, over the Wi-Fi, Tailscale or Labib Connect: relay streams are gateway
 *    sockets too), a pairing code shown, an agent's sign-in running for a phone
 *  - OpenCode being installed, an app update downloading
 *  - learning: a reflection running or due within RESTLESS_MS (labib/packages/learning)
 *  - Slack or Discord listening (labib/packages/channels): Discord's gateway never replays an event to a new session and
 *    Slack's Socket Mode only retries an unacknowledged one a few times, so a sleeper couldn't wake Labib without the
 *    message being lost or raced; while one is connected Labib stays awake
 *  - the Inspector read, or an MCP app's frame calling in, within RECENT_MS (`activity`, stamped by the wiring)
 *  - a routine due within RESTLESS_MS (resting would only wake again)
 *  - Labib moving between this computer and the cloud (its files being copied or checked)
 * The window, the voice bar and WebMCP's windows are the Electron side's (electron.ts).
 */

/** what happens soon enough counts as now: a reflection or routine due within this long */
export const RESTLESS_MS = 10 * 60_000;
/** a call this recent (the Inspector's reads, an MCP app's frame) means someone is looking */
export const RECENT_MS = 2 * 60_000;

export interface RestCore {
  deps: { cloud?: unknown; version: string; connect?: { relayUrl?: string }; systemLanguage?: () => string | undefined };
  paths: { dataDir: string; logsDir: string; systemDir?: string };
  gateway: { port: number; onlineDevices(): Set<string> };
  bus: { on(fn: (e: { event: string; payload?: unknown }) => void): () => void };
  log: { info(m: string, d?: unknown): void; warn(m: string, d?: unknown): void };
  s: {
    settings: { get(): { gateway: { port: number; bind: string; allowLan: boolean }; rest?: { enabled: boolean; afterMinutes: number } } };
    chat: { busyThreads(): number };
    threads: { list(o: { limit: number }): { id: string; status: string; goal?: { status: string } }[] };
    voice: { status(): { busy: { stt: boolean; tts: boolean }; models: { phase: string }[] } };
    liveView: { watcherCount(): number };
    computer: { status(): { activeThreadId?: string } };
    teach: { status(): { status: string } | null };
    devices: { pairingInfo(): unknown };
    freeAgent: { busy(): boolean };
    appUpdate: { status(): { state: string } };
    routines: { nextRunAt(): number | undefined };
    channels: { all(): { id: string; enabled: boolean; token?: string; error?: string }[]; paused(): boolean };
    connect: { active(): boolean; keys: { edSecret: Uint8Array }; relayPass(): Promise<string | null> };
    cloudAccount?: { cloudOnly(): boolean };
    /** where the account's Labib works (core sync/home.ts) */
    home?: { quiet: boolean; status(): { move?: { step: string } } };
    notifications: { notify(o: { title: string; body?: string; level?: 'info' | 'warning' | 'error'; native?: boolean }): void };
    /** Labib's learning host (`LearningHostApi.activity`) */
    learning?: unknown;
    /** Labib's chat channels (`ChatChannelsHost.listening`) */
    chatChannels?: { listening(): string[] };
  };
}

/** Calls into Labib's parts, stamped as they come (the wiring wraps the Inspector's reads and MCP Apps' calls). */
export class Activity {
  private last = new Map<string, number>();
  constructor(private now: () => number = Date.now) {}
  stamp(what: string): void { this.last.set(what, this.now()); }
  /** what was stamped within `ms` */
  recent(ms = RECENT_MS): string[] {
    const t = this.now();
    return [...this.last].filter(([, at]) => t - at < ms).map(([k]) => k);
  }
}

/** the one the app's parts stamp (`@labib/wiring/main`) */
export const activity = new Activity();

/** Events that mean someone or something is at work, whatever the state looks like at the next look. */
export const ACTIVE_EVENTS = new Set([
  'message.created', 'message.completed', 'permission.requested', 'permission.resolved', 'question.asked',
  'computer.action', 'computer.live', 'teach.updated', 'pairing.updated', 'device.updated', 'group.message',
  'file.created', 'settings.updated', 'bot.updated', 'routine.updated', 'learning.updated',
]);

const safe = <T>(f: () => T, fallback: T): T => { try { return f(); } catch { return fallback; } };

/** What is going on in the core now; empty: nothing. */
export function coreBusy(c: RestCore, o: { now?: number; marks?: Activity; restlessMs?: number } = {}): string[] {
  const now = o.now ?? Date.now();
  const restless = o.restlessMs ?? RESTLESS_MS;
  const s = c.s;
  const out: string[] = [];
  const turns = safe(() => s.chat.busyThreads(), 0);
  if (turns) out.push(`${turns} turn(s) running or queued`);
  const threads = safe(() => s.threads.list({ limit: 100_000 }), []);
  const working = threads.filter((t) => t.status !== 'idle').length;
  if (working) out.push(`${working} bot(s) working or waiting on you`);
  const goals = threads.filter((t) => t.goal?.status === 'active').length;
  if (goals) out.push(`${goals} goal(s) on`);
  if (safe(() => s.computer.status().activeThreadId, undefined)) out.push('computer use');
  if (safe(() => s.liveView.watcherCount(), 0)) out.push('live view watched');
  if (safe(() => s.teach.status()?.status === 'recording', false)) out.push('teach mode recording');
  const voice = safe(() => s.voice.status(), null);
  if (voice && (voice.busy.stt || voice.busy.tts)) out.push('voice');
  if (voice?.models.some((m) => m.phase === 'downloading')) out.push('a voice model downloading');
  const devices = safe(() => c.gateway.onlineDevices().size, 0);
  if (devices) out.push(`${devices} device(s) connected`);
  if (safe(() => s.devices.pairingInfo(), null)) out.push('a pairing code is shown');
  if (safe(() => s.freeAgent.busy(), false)) out.push('installing OpenCode');
  if (safe(() => s.appUpdate.status().state === 'downloading', false)) out.push('an update downloading');
  const learning = safe(() => (s.learning as { activity?: () => { running: boolean; nextAt?: number } } | undefined)?.activity?.(), undefined);
  if (learning?.running) out.push('a learning reflection running');
  else if (learning?.nextAt !== undefined && learning.nextAt - now < restless) out.push('a learning reflection due');
  const chats = safe(() => s.chatChannels?.listening() ?? [], []);
  if (chats.length) out.push(`${chats.length} Slack or Discord channel(s) connected`);
  for (const k of o.marks?.recent() ?? []) out.push(k);
  const moving = safe(() => s.home?.status().move?.step, undefined);
  if (moving === 'copying' || moving === 'checking') out.push('Labib is moving');
  const next = safe(() => s.routines.nextRunAt(), undefined);
  // none runs here while Labib works elsewhere, or only in the cloud
  if (next !== undefined && next - now < restless && !safe(() => !!s.cloudAccount?.cloudOnly() || !!s.home?.quiet, false)) out.push('a routine due soon');
  return out;
}
