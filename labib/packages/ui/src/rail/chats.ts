/**
 * The chats panel beside the rail (the list of bots and chats) opens and closes from the rail's chats icon (finding
 * #73). Closed, the chat takes the window's whole width beside the rail. The choice is this window's own and outlives a
 * restart and a workspace switch (which reloads the window): it is kept in the window's storage.
 */
import { useSyncExternalStore } from 'react';

/** the storage key: `closed` while the panel is closed; nothing (or anything else) is open, the default */
export const CHATS_PANEL_KEY = 'labib.rail.chatsPanel';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
const storage = (): Storage | null => {
  try { return (globalThis as { localStorage?: Storage }).localStorage ?? null; } catch { return null; }
};

const read = (): boolean => {
  try { return storage()?.getItem(CHATS_PANEL_KEY) !== 'closed'; } catch { return true; }
};

let open = read();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** whether the chats panel is open */
export const chatsPanelOpen = (): boolean => open;

/** whether the chats panel is open, as a hook */
export const useChatsPanelOpen = (): boolean => useSyncExternalStore(subscribe, chatsPanelOpen, chatsPanelOpen);

export function setChatsPanelOpen(next: boolean): void {
  if (next === open) return;
  open = next;
  try { storage()?.setItem(CHATS_PANEL_KEY, next ? 'open' : 'closed'); } catch { /* storage unavailable: this session only */ }
  for (const l of listeners) l();
}

export const toggleChatsPanel = (): void => setChatsPanelOpen(!open);

/** reads the kept choice again (tests, and a window whose storage changed under it) */
export function reloadChatsPanel(): void {
  const was = open;
  open = read();
  if (open !== was) for (const l of listeners) l();
}

/** the shortcut: ⌘B on a Mac, Ctrl+B elsewhere (B as in VS Code's sidebar), with no other modifier */
export const isChatsPanelShortcut = (e: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>, mac: boolean): boolean =>
  (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.shiftKey && !e.altKey
  // `code` too: on an Arabic keyboard layout the B key types «لا»
  && (e.key.toLowerCase() === 'b' || e.code === 'KeyB');
