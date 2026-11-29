/**
 * What every platform's connector is to the host (host.ts): it connects with the credentials, hands over the
 * messages meant for the bot (not its own, not other people's chatter), and sends text and files back. Everything about
 * who may talk to the bot, threads, turns and replies is the host's, the same for every platform.
 */
import type { ChatPlatform } from '@appubot/protocol';
import type { ChannelsLog } from './core';

/** Where a reply goes, as the connector knows it (a Slack channel and thread, a WhatsApp number…). Opaque to the host. */
export type Target = Readonly<Record<string, string | undefined>>;

export interface IncomingFile {
  name: string;
  mime?: string;
  size?: number;
  /** a voice note (WhatsApp's and Discord's are OGG/Opus): heard on this computer when it can */
  voice?: { seconds?: number };
  /** its bytes, fetched from the platform with the channel's credentials */
  fetch(): Promise<Uint8Array>;
}

/** A message for the bot, already stripped of the bot's own @mention. */
export interface Incoming {
  /** the platform's id for this message (a platform that delivers twice is heard once) */
  id: string;
  /** who wrote it: the platform's user id, what `allowedUsers` holds */
  userId: string;
  userName?: string;
  /** the conversation its thread is for (a DM, a channel's thread, a phone number) */
  conversation: string;
  /** a name for that thread, after the platform's name */
  title: string;
  target: Target;
  text: string;
  /** a direct message (a stranger is answered here; in a shared channel only when they addressed the bot) */
  direct: boolean;
  files: IncomingFile[];
}

export interface OutFile {
  name: string;
  mime: string;
  bytes: Uint8Array;
  caption?: string;
}

export interface Connector {
  /** connects, checking the credentials on the way; what the platform calls the bot */
  start(): Promise<{ handle: string }>;
  stop(): Promise<void>;
  /** Markdown, in the platform's own format and within its length limit (several messages when longer) */
  sendText(target: Target, markdown: string): Promise<void>;
  /** false: the platform can't take this file from a bot (the host says where it is instead) */
  sendFile(target: Target, file: OutFile): Promise<boolean>;
  /** "typing…", where the platform has it; called again every `typingEveryMs` while a turn runs */
  typing?(target: Target): Promise<void>;
  typingEveryMs?: number;
  /** a delivery to this channel's webhook (WhatsApp, Teams) */
  webhook?(req: Request): Promise<Response>;
}

/** A WebSocket as the connectors use it (the `ws` package in the app, a fake in tests). */
export interface SocketHandlers {
  open(): void;
  message(text: string): void;
  close(code: number, reason: string): void;
  error(e: Error): void;
}
export interface Socket { send(text: string): void; close(code?: number): void }
export type SocketFactory = (url: string, h: SocketHandlers) => Socket;

export interface ConnectorEnv {
  /** the channel's id */
  id: string;
  creds: Readonly<Record<string, string>>;
  fetch: typeof fetch;
  socket: SocketFactory;
  log: ChannelsLog;
  /** a message for the bot */
  receive(m: Incoming): void;
  /** the connection is gone for good after it started (a revoked token): the host marks the channel down */
  down(e: Error): void;
  /** WhatsApp: what Meta must echo back when it verifies the webhook */
  verifyToken?: string;
  /** the waits between reconnects (tests shorten them) */
  backoffMs?: readonly number[];
}

/**
 * A failure with whether it may pass by itself (the network, the platform's 5xx or rate limit): the host tries such a
 * start again later; a refused credential waits for the person.
 */
export class ChannelError extends Error {
  constructor(message: string, readonly transient = false) {
    super(message);
    this.name = 'ChannelError';
  }
}

/** A fetch that failed before any answer (DNS, a cut connection, a timeout) is a passing failure. */
export function isTransient(e: unknown): boolean {
  if (e instanceof ChannelError) return e.transient;
  return e instanceof TypeError || (e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError'));
}

/** One credential a platform takes: its key, and how a value is checked before anything is sent with it. */
export interface CredentialSpec {
  key: string;
  required: boolean;
  /** shown in the settings field (never a value) */
  secret: boolean;
  pattern?: RegExp;
  /** why a value was refused, in words */
  hint?: string;
}

export interface PlatformSpec {
  platform: ChatPlatform;
  name: string;
  credentials: CredentialSpec[];
  /** it delivers to a webhook: only a computer with a public address can take it */
  webhook: boolean;
  make(env: ConnectorEnv): Connector;
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); });

/** The default waits between reconnects of a socket (then every last one). */
export const BACKOFF_MS = [1000, 2000, 5000, 15_000, 30_000, 60_000] as const;

export type { ChannelsLog };
