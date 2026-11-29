/**
 * One prompt to a bot's agent, apart from its chats: a session of the agent's own in an empty folder (so it reads no
 * bot's files and instructions), with no MCP servers (none of Labib's tools), at low effort and on the agent's
 * cheapest model where it offers one, closed after the answer. The core's `listenSession` takes what it says, so
 * nothing of it reaches a chat, and its permission requests are refused like any session's that isn't a chat's. This
 * is how limits.ts asks Antigravity its quota and characters.ts draws.
 */
import type { CreateSessionOptions, PromptBlock, PromptResult, SessionInfo, TurnOp } from '@appubot/agent-runtime';
import { freeModelsToTry, isFreeAgent } from '@appubot/protocol';

export interface SideCore {
  runtime: {
    createSession(opts: CreateSessionOptions): Promise<SessionInfo>;
    prompt(sessionId: string, blocks: PromptBlock[]): Promise<PromptResult>;
    setModel(sessionId: string, modelId: string): Promise<SessionInfo>;
    cancel(sessionId: string): Promise<void>;
    closeSession(sessionId: string): Promise<void>;
  };
  chat: { listenSession(sessionId: string, fn: (op: TurnOp) => void): () => void };
}

export interface SideRequest {
  providerId: string;
  cwd: string;
  prompt: string;
  /** the bot's own model, used when the agent offers nothing cheaper */
  modelId?: string;
  login?: { loginHome?: string; loginScope?: string };
  timeoutMs: number;
}

export interface SideAnswer {
  text: string;
  /** the model it ran on, when the agent said */
  modelId?: string;
  usage?: PromptResult['usage'];
}

/** A word in a model's id or name that says it is the small, cheap one of its family. */
const CHEAP = /(?:^|[-_\s/.:])(?:haiku|mini|flash|lite|small|nano)(?:[-_\s/.:]|$)/i;

/** The model to reflect on: a cheap one the session offers (Haiku first), else the bot's own, else the agent's default. */
export function cheapModel(models: readonly { id: string; name?: string }[], botModel?: string): string | undefined {
  const haiku = models.find((m) => /haiku/i.test(m.id) || /haiku/i.test(m.name ?? ''));
  if (haiku) return haiku.id;
  const cheap = models.find((m) => CHEAP.test(m.id) || CHEAP.test(m.name ?? ''));
  if (cheap) return cheap.id;
  return botModel && models.some((m) => m.id === botModel) ? botModel : undefined;
}

/** Run `prompt` once in a session of its own and return what the agent wrote (its text, not its thoughts). */
export async function sidePrompt(core: SideCore, r: SideRequest): Promise<SideAnswer> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('the agent took too long to answer')), r.timeoutMs); });
  late.catch(() => undefined);
  const opening = core.runtime.createSession({ providerId: r.providerId, cwd: r.cwd, effortId: 'low', ...(r.login ?? {}) });
  let info: SessionInfo | undefined;
  try {
    info = await Promise.race([opening, late]);
    const pick = isFreeAgent(r.providerId) ? freeModelsToTry(r.providerId, info.currentModelId, info.models) : [cheapModel(info.models, r.modelId)].filter((m): m is string => !!m && m !== info!.currentModelId);
    for (const want of pick) {
      try { info = await Promise.race([core.runtime.setModel(info.id, want), late]); break; } catch { /* the next, or the agent's own */ }
    }
    let text = '';
    let part = -1;
    const off = core.chat.listenSession(info.id, (op) => {
      if (op.op !== 'delta' || op.partType !== 'text') return;
      if (part !== op.partIndex && text) text += '\n';
      part = op.partIndex;
      text += op.delta;
    });
    try {
      const result = await Promise.race([core.runtime.prompt(info.id, [{ type: 'text', text: r.prompt }]), late]);
      return { text, ...(info.currentModelId ? { modelId: info.currentModelId } : {}), ...(result.usage ? { usage: result.usage } : {}) };
    } catch (e) {
      void core.runtime.cancel(info.id).catch(() => undefined);
      throw e;
    } finally {
      off();
    }
  } finally {
    clearTimeout(timer);
    // a session that opens after the wait gave up is closed all the same
    void opening.then((s) => core.runtime.closeSession(s.id).catch(() => undefined), () => undefined);
  }
}
