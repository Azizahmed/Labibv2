/**
 * Which agent's page Settings › Agents shows (contract 4B): none (the list of agents), or one agent's (Claude Code,
 * Codex, OpenCode). A row's Accounts button opens it, its back button closes it, and so does leaving Settings › Agents. The
 * preview opens it with `?accounts=1`.
 */
import { useEffect, useSyncExternalStore } from 'react';

let open: string | null = null;
const listeners = new Set<() => void>();

export function openAgentPage(providerId: string | null): void {
  if (open === providerId) return;
  open = providerId;
  for (const l of listeners) l();
}

const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => listeners.delete(fn); };
const read = (): string | null => open;

/** the agent whose page is open, read by Settings › Agents; closed once the page of agents is left */
export function useAgentPage(): string | null {
  useEffect(() => {
    mounted += 1;
    return () => {
      mounted -= 1;
      // a remount at once (React's strict mode, a re-render of Settings) keeps it; leaving the page closes it
      setTimeout(() => { if (!mounted) openAgentPage(null); }, 0);
    };
  }, []);
  return useSyncExternalStore(subscribe, read, read);
}
let mounted = 0;
