// LABIB: whole file. The chat's tabs per agent (wave 5, changes 1-6): Home, the agent's chat, which never closes, then
// the threads opened as tabs after it (a new one from the bar's "+", or any thread opened from the agent panel's
// Threads tab, the sidebar or the palette), and its Conversation tab (the voice conversation, wave 4) among them as the
// entry `VOICE`. Closing a tab closes the tab only: the thread stays in the Threads tab and opens again from there.
// Each agent keeps its own open tabs and the one on screen, and they are kept on this device across launches with
// Home's thread (`threadPick`), so coming back to an agent, or to the app, finds them as they were.
//
// Pure: the store (lib/store.ts) holds the state and calls these; the tests drive them directly.
import { currentChat, type Thread } from '@appubot/protocol';

/** The Conversation tab's entry in an agent's list (its thread is the agent's voice conversation, `Thread.voice`). */
export const VOICE = 'voice';

/** One agent's tabs after Home: thread ids (or `VOICE`) in the order they opened, and the one on screen (null: Home). */
export interface AgentTabs {
  open: string[];
  on: string | null;
}
export type ChatTabs = Record<string, AgentTabs>;

const NONE: AgentTabs = { open: [], on: null };

export function tabsOf(all: ChatTabs, botId: string): AgentTabs {
  return all[botId] ?? NONE;
}
export function hasTab(all: ChatTabs, botId: string, id: string): boolean {
  return tabsOf(all, botId).open.includes(id);
}

/** The map with one agent's tabs replaced (the same map when nothing changed; an agent with none leaves it). */
function put(all: ChatTabs, botId: string, next: AgentTabs): ChatTabs {
  const prev = all[botId] ?? NONE;
  if (prev.on === next.on && prev.open.length === next.open.length && prev.open.every((x, i) => x === next.open[i])) return all;
  const out = { ...all };
  if (!next.open.length) delete out[botId];
  else out[botId] = next;
  return out;
}

/** Opens a tab (at the end, or the one already open) and puts it on screen. */
export function openTab(all: ChatTabs, botId: string, id: string): ChatTabs {
  const t = tabsOf(all, botId);
  return put(all, botId, { open: t.open.includes(id) ? t.open : [...t.open, id], on: id });
}

/** Home on screen; the other tabs stay open (a call in the Conversation tab goes on). */
export function showHome(all: ChatTabs, botId: string): ChatTabs {
  const t = tabsOf(all, botId);
  return t.on === null ? all : put(all, botId, { open: t.open, on: null });
}

/** Puts an open tab on screen (nothing when it isn't open). */
export function showTab(all: ChatTabs, botId: string, id: string): ChatTabs {
  const t = tabsOf(all, botId);
  return t.open.includes(id) ? put(all, botId, { open: t.open, on: id }) : all;
}

/**
 * Closes a tab: the tab only, never its thread. Home has no entry, so it can't be closed. When the closed tab was on
 * screen, the one after it shows, else the one before, else Home (as a browser does).
 */
export function closeTab(all: ChatTabs, botId: string, id: string): ChatTabs {
  const t = tabsOf(all, botId);
  const at = t.open.indexOf(id);
  if (at < 0) return all;
  const open = t.open.filter((x) => x !== id);
  const on = t.on !== id ? t.on : (open[at] ?? open[at - 1] ?? null);
  return put(all, botId, { open, on });
}

/** A thread that's gone (deleted, or refused by the computer) leaves every agent's tabs. */
export function dropThreadTabs(all: ChatTabs, threadId: string): ChatTabs {
  let out = all;
  for (const botId of Object.keys(all)) out = closeTab(out, botId, threadId);
  return out;
}

/**
 * A thread shown here before the computer made it (`local:` id) takes the computer's id. Where that is Home's thread
 * (a computer that handed back the empty chat it had), its tab goes and Home shows.
 */
export function renameTab(all: ChatTabs, botId: string, from: string, to: string, homeId: string | null): ChatTabs {
  const t = tabsOf(all, botId);
  if (!t.open.includes(from)) return all;
  if (to === homeId) {
    const closed = closeTab(all, botId, from);
    return t.on === from ? showHome(closed, botId) : closed;
  }
  const open = t.open.includes(to) ? t.open.filter((x) => x !== from) : t.open.map((x) => (x === from ? to : x));
  return put(all, botId, { open, on: t.on === from ? to : t.on });
}

type HomeThread = Pick<Thread, 'id' | 'botId' | 'source' | 'createdAt' | 'lastActiveAt'> & { voice?: boolean };

/**
 * The thread Home shows: the agent's pick (the chat it had on screen, kept), unless that one is open as a tab of its
 * own; else its current chat among the threads that aren't, so Home and a tab never show the same thread. Null before
 * its first message.
 */
export function homeThreadOf<T extends HomeThread>(threads: readonly T[], botId: string, pick: string | undefined, tabs: AgentTabs): string | null {
  const own = (t: T) => t.botId === botId && !t.voice && t.source !== 'group' && !tabs.open.includes(t.id);
  const picked = pick ? threads.find((t) => t.id === pick) : undefined;
  if (picked && own(picked)) return picked.id;
  return currentChat(threads.filter(own), botId)?.id ?? null;
}

/* ---------- kept on this device ---------- */

export const CHAT_TABS_KEY = 'labib:chatTabs:v1';
/** wave 4's Conversation tab alone (`open` or `shown` per agent), read once into the tabs */
const VOICE_TAB_KEY = 'labib:voiceTab:v1';

/** What is kept per agent: its tabs, and Home's thread (`home`, the agent's pick). */
interface Kept { open?: unknown; on?: unknown; home?: unknown }

/** The tabs and Home's threads as kept (`raw`: the stored JSON), wave 4's Conversation tabs read in when there's none. */
export function readKept(raw: string | null, oldVoice: string | null): { tabs: ChatTabs; picks: Record<string, string> } {
  const tabs: ChatTabs = {};
  const picks: Record<string, string> = {};
  let kept: Record<string, Kept> = {};
  try { kept = raw ? (JSON.parse(raw) as Record<string, Kept>) : {}; } catch { kept = {}; }
  if (!raw) {
    try {
      const voice = JSON.parse(oldVoice ?? '{}') as Record<string, unknown>;
      for (const [botId, v] of Object.entries(voice)) if (v === 'open' || v === 'shown') kept[botId] = { open: [VOICE], on: v === 'shown' ? VOICE : null };
    } catch { /* nothing kept */ }
  }
  for (const [botId, k] of Object.entries(kept ?? {})) {
    if (!k || typeof k !== 'object') continue;
    const open = Array.isArray(k.open) ? [...new Set(k.open.filter((x): x is string => typeof x === 'string' && !x.startsWith('local:')))] : [];
    if (open.length) tabs[botId] = { open, on: typeof k.on === 'string' && open.includes(k.on) ? k.on : null };
    if (typeof k.home === 'string' && !k.home.startsWith('local:')) picks[botId] = k.home;
  }
  return { tabs, picks };
}

/** What to keep: every agent with tabs or a Home thread (threads not made yet on the computer aren't kept). */
export function writeKept(tabs: ChatTabs, picks: Record<string, string>): string {
  const out: Record<string, { open: string[]; on: string | null; home?: string }> = {};
  for (const botId of new Set([...Object.keys(tabs), ...Object.keys(picks)])) {
    const t = tabsOf(tabs, botId);
    const open = t.open.filter((x) => !x.startsWith('local:'));
    const home = picks[botId];
    out[botId] = { open, on: t.on && open.includes(t.on) ? t.on : null, ...(home && !home.startsWith('local:') ? { home } : {}) };
  }
  return JSON.stringify(out);
}

export function loadChatTabs(): { tabs: ChatTabs; picks: Record<string, string> } {
  try {
    return readKept(localStorage.getItem(CHAT_TABS_KEY), localStorage.getItem(VOICE_TAB_KEY));
  } catch {
    return { tabs: {}, picks: {} };
  }
}
export function saveChatTabs(tabs: ChatTabs, picks: Record<string, string>): void {
  try {
    localStorage.setItem(CHAT_TABS_KEY, writeKept(tabs, picks));
    localStorage.removeItem(VOICE_TAB_KEY);
  } catch { /* storage unavailable */ }
}
