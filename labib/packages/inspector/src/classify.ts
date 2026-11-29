/**
 * What one ACP message is, for the Inspector's list: its kind (the filter it falls under), a one-line label, and for a
 * `session/update` its own kind. Reads the message loosely: an agent may send more or less than the schema says.
 */

/** the kinds the panel filters by */
export const KINDS = ['prompt', 'message', 'thought', 'tool', 'plan', 'update', 'permission', 'result', 'error', 'rpc', 'gateway', 'life'] as const;
export type Kind = (typeof KINDS)[number];

export interface JsonRpc {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

export interface Classified {
  kind: Kind;
  label: string;
  /** a session/update's own kind (`agent_message_chunk`, `tool_call`…) */
  update?: string;
  /** text a chunk adds (message and thought chunks are merged into one entry) */
  chunk?: string;
  error?: string;
}

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {});
const str = (x: unknown): string => (typeof x === 'string' ? x : '');
/** one line, at most `n` characters */
export const oneLine = (s: string, n = 140): string => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

export function isRequest(m: JsonRpc): boolean { return typeof m.method === 'string' && m.id !== undefined && m.id !== null; }
export function isResponse(m: JsonRpc): boolean { return m.method === undefined && m.id !== undefined && ('result' in m || 'error' in m); }

/** the text of a prompt's blocks (a picture or a file says so) */
function promptText(blocks: unknown): string {
  if (!Array.isArray(blocks)) return '';
  return blocks.map((b) => {
    const o = obj(b);
    if (o.type === 'text') return str(o.text);
    if (o.type === 'image') return '[image]';
    if (o.type === 'resource_link') return `[${str(o.name) || 'file'}]`;
    if (o.type === 'resource') return `[${str(obj(o.resource).uri) || 'resource'}]`;
    return `[${str(o.type) || 'block'}]`;
  }).join(' ');
}

function updateOf(u: Record<string, unknown>): Classified {
  const kind = str(u.sessionUpdate) || 'update';
  const content = obj(u.content);
  switch (kind) {
    case 'agent_message_chunk': return { kind: 'message', label: str(content.text) || `[${str(content.type) || 'content'}]`, update: kind, chunk: str(content.text) };
    case 'user_message_chunk': return { kind: 'message', label: `user: ${str(content.text) || `[${str(content.type) || 'content'}]`}`, update: kind, chunk: str(content.text) };
    case 'agent_thought_chunk': return { kind: 'thought', label: str(content.text), update: kind, chunk: str(content.text) };
    case 'tool_call': return { kind: 'tool', label: `tool_call ${str(u.title) || str(u.toolCallId)}${u.kind ? ` (${str(u.kind)})` : ''}${u.status ? ` · ${str(u.status)}` : ''}`, update: kind };
    case 'tool_call_update': return { kind: 'tool', label: `tool_call_update ${str(u.title) || str(u.toolCallId)}${u.status ? ` · ${str(u.status)}` : ''}`, update: kind };
    case 'plan': {
      const entries = Array.isArray(u.entries) ? u.entries : [];
      const done = entries.filter((e) => obj(e).status === 'completed').length;
      return { kind: 'plan', label: `plan · ${done}/${entries.length} done`, update: kind };
    }
    case 'current_mode_update': return { kind: 'update', label: `mode → ${str(u.currentModeId)}`, update: kind };
    case 'available_commands_update': return { kind: 'update', label: `commands · ${Array.isArray(u.availableCommands) ? u.availableCommands.length : 0}`, update: kind };
    case 'usage_update': return { kind: 'update', label: `usage · ${String(u.used ?? '?')}/${String(u.size ?? '?')}`, update: kind };
    default: return { kind: 'update', label: kind, update: kind };
  }
}

/**
 * `dir`: `send` to the agent, `recv` from it. `requestMethod`: for an answer, the method of the request it answers
 * (when the Inspector saw it).
 */
export function classify(dir: 'send' | 'recv', m: JsonRpc, requestMethod?: string): Classified {
  if (m.error && isResponse(m)) {
    const e = obj(m.error);
    const msg = `${requestMethod ? `${requestMethod}: ` : ''}${str(e.message) || 'error'}${typeof e.code === 'number' ? ` (${e.code})` : ''}`;
    return { kind: 'error', label: msg, error: str(e.message) || 'error' };
  }
  if (isResponse(m)) {
    const r = obj(m.result);
    if (requestMethod === 'session/prompt') return { kind: 'result', label: `stop: ${str(r.stopReason) || '?'}` };
    if (requestMethod === 'session/request_permission') {
      const o = obj(r.outcome);
      return { kind: 'permission', label: `answer: ${o.outcome === 'selected' ? str(o.optionId) : str(o.outcome) || '?'}` };
    }
    if (requestMethod === 'session/new' || requestMethod === 'session/load' || requestMethod === 'session/resume') {
      return { kind: 'rpc', label: `${requestMethod} ✓${r.sessionId ? ` ${str(r.sessionId)}` : ''}` };
    }
    return { kind: 'rpc', label: `${requestMethod ?? `#${String(m.id)}`} ✓` };
  }
  const method = m.method ?? '';
  const p = obj(m.params);
  if (method === 'session/update') return updateOf(obj(p.update));
  if (method === 'session/prompt' || method === '_session/steering') return { kind: 'prompt', label: `${method === '_session/steering' ? 'steer: ' : ''}${promptText(p.prompt)}` };
  if (method === 'session/request_permission') {
    const tc = obj(p.toolCall);
    return { kind: 'permission', label: `asks: ${str(tc.title) || str(tc.toolCallId) || 'permission'}` };
  }
  if (method === 'session/cancel') return { kind: 'rpc', label: 'session/cancel' };
  if (method === 'session/new' || method === 'session/load' || method === 'session/resume') {
    const servers = Array.isArray(p.mcpServers) ? p.mcpServers.map((s) => str(obj(s).name)).filter(Boolean) : [];
    return { kind: 'rpc', label: `${method}${servers.length ? ` · MCP: ${servers.join(', ')}` : ''}` };
  }
  if (method === 'session/set_mode') return { kind: 'rpc', label: `${method} → ${str(p.modeId)}` };
  if (method === 'session/set_model') return { kind: 'rpc', label: `${method} → ${str(p.modelId)}` };
  if (method === 'session/set_config_option') return { kind: 'rpc', label: `${method} ${str(p.configId)} → ${String(p.value ?? '')}` };
  if (method.startsWith('fs/')) return { kind: 'rpc', label: `${method} ${str(p.path)}` };
  if (method === 'terminal/create') return { kind: 'rpc', label: `${method} ${str(p.command)} ${Array.isArray(p.args) ? p.args.join(' ') : ''}` };
  return { kind: 'rpc', label: method || (dir === 'send' ? 'message' : 'message from the agent') };
}
