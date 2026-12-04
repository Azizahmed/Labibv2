/**
 * The agent builder's interview over the gateway. The builder is a short-lived agent of its own: made on one of the
 * person's usable engines when the interview starts (`bots.create`, no greeting, no computer use), spoken to through
 * its chat (`chat.send`, then `threads.get` until its reply is finished), and deleted with its folder when the
 * interview ends, however it ends. The gateway has no one-off model call, so this is the way to ask an engine the
 * person already set up. What it drafts is read by `readBuilt` and only ever fills the page for review.
 */
import type { Message, MethodName, MethodParams, MethodResult } from '@appubot/protocol';
import { builderInstructions, type Lang, type SkillChip } from '@labib/catalogue';

/** The window's gateway call for any method (the bridge's `call` is the client's own, typed for hiring only). */
export type AnyCall = <M extends MethodName>(method: M, params: MethodParams<M>) => Promise<MethodResult<M>>;

export interface BuilderOptions {
  providerId: string;
  lang: Lang;
  skills: readonly SkillChip[];
  /** the builder's name and job, in the interface's language */
  name: string;
  job: string;
}

/** Makes the builder agent; its id is what `askBuilder` and `endBuilder` take. */
export async function startBuilder(call: AnyCall, o: BuilderOptions): Promise<string> {
  const bot = await call('bots.create', {
    name: o.name, job: o.job, instructions: builderInstructions(o.lang, o.skills), providerId: o.providerId,
    // it only talks: no hello of its own, no hands on the computer
    greet: false, computerUse: false,
  });
  return bot.id;
}

/** The text of an agent's message (its text parts, in order). */
export const textOf = (m: Message): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('').trim();

export class BuilderStopped extends Error {}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new BuilderStopped('stopped')); }, { once: true });
});

/** Sends the person's words to the builder and waits for its whole reply (its text). Throws when the turn fails. */
export async function askBuilder(
  call: AnyCall, botId: string, text: string, o: { signal?: AbortSignal; pollMs?: number; timeoutMs?: number; now?: () => number } = {},
): Promise<string> {
  const now = o.now ?? Date.now;
  const sent = await call('chat.send', { botId, text, attachments: [], images: [] });
  const until = now() + (o.timeoutMs ?? 180_000);
  for (;;) {
    if (o.signal?.aborted) throw new BuilderStopped('stopped');
    const { messages } = await call('threads.get', { id: sent.userMessage.threadId });
    const reply = messages.find((m) => m.id === sent.agentMessageId);
    if (reply && reply.status !== 'streaming') {
      if (reply.status === 'complete') return textOf(reply);
      throw new Error(reply.error || reply.stopReason || reply.status);
    }
    if (now() > until) throw new Error('no answer in time');
    await sleep(o.pollMs ?? 700, o.signal);
  }
}

/** Deletes the builder and its folder; a failure is let go (the person can delete it from the sidebar). */
export async function endBuilder(call: AnyCall, botId: string): Promise<void> {
  await call('bots.delete', { id: botId, deleteWorkspace: true }).catch(() => undefined);
}

/** A builder's reply as the page shows it: its draft block left out (the page shows the draft itself). */
export const replyText = (reply: string): string => reply.replace(/```labib-agent[\s\S]*?```/g, '').trim();
