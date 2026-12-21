/**
 * What the chat channels' host needs of AppuBot's core, as a structural type: the host stays Labib's own and the core
 * (apps/desktop/src/main/core) never imports it back. The app's `CoreCtx` satisfies this; the desktop's and the
 * headless computer's type-checks hold that (they hand the host their `CoreCtx` through `CoreDeps.chatChannels`).
 */
import type { Bot, FileAttachment, Message, MethodParams, Thread } from '@appubot/protocol';

export interface ChannelsLog {
  info(msg: string, meta?: unknown): void;
  warn(msg: string, meta?: unknown): void;
}

/** A turn's end, as the chat service tells it (`ChatService.onTurnCompleted`). */
export interface TurnDone { threadId: string; message: Message; status: 'complete' | 'cancelled' | 'error' }

export interface ChannelsCore {
  paths: { dataDir: string };
  deps: {
    /** a cloud computer: its public address (where WhatsApp and Teams can deliver) */
    cloud?: { publicUrl: string };
    /** tests: every platform's API goes through it */
    fetch?: typeof fetch;
    /** the OS keychain (Electron safeStorage); absent: credentials are kept in a file only this user can read */
    secretBox?: { encrypt(plain: string): string; decrypt(sealed: string): string };
  };
  log: ChannelsLog;
  bus: { on(fn: (e: { event: string; payload: unknown }) => void): () => void };
  s: {
    bots: { get(id: string): Bot | undefined; list(): Bot[] };
    threads: {
      get(id: string): Thread | undefined;
      create(o: { botId: string; title?: string; source?: Thread['source']; channel?: string }): Thread;
    };
    chat: {
      send(p: MethodParams<'chat.send'>, via?: Message['via']): { agentMessageId: string };
      onTurnCompleted(fn: (e: TurnDone) => void): () => void;
      cancel(threadId: string): Promise<unknown>;
      respondPermission(id: string, optionId: string, by?: string): unknown;
    };
    agentBridge: { answer(questionId: string, answer: string): unknown };
    files: {
      getRecord(id: string): { storedPath: string; name: string; mimeType: string; size: number } | undefined;
      upload(data: Uint8Array, name: string, mimeType: string | undefined, threadId?: string): FileAttachment;
      markVoice?(id: string): void;
    };
    voice: {
      ready(kind: 'stt' | 'tts'): boolean;
      transcribe(o: { audio: Uint8Array; format: 'pcm16' | 'ogg' | 'encoded'; mimeType?: string }): Promise<{ text: string }>;
    };
    /** several copies of one synced Labib (docs/SYNC-PLAN.md, Phase 4): whether there are, and whether this one listens */
    channels?: { readonly shared: boolean; mayListen(how: 'socket' | 'webhook', botId?: string): boolean };
    notifications: { notify(o: { title: string; body?: string; level?: 'info' | 'success' | 'warning' | 'error' }): void };
  };
}
