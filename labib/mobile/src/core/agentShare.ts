/**
 * A shared agent on the phone: which link a screen was opened with or the person pasted (a share link on a Labib cloud
 * computer, `https://<id>.c.labib.bot/p/<key>`, or the app's own `labib://agent/add?link=…`), and which words a
 * refusal of the computer reads as. The computer fetches and checks the agent itself (bots.share.open): the phone only
 * hands it a link that is one.
 */
import { parseAgentDeepLink, parseAgentShareUrl } from '@appubot/protocol';
import type { agentShareEn } from './agentShareStrings';

type Key = keyof typeof agentShareEn;

/** a pasted share link, or the app's own link to one; null for anything else */
export function pastedAgentLink(text: string | null | undefined): string | null {
  const s = (text ?? '').trim();
  if (!s) return null;
  return s.toLowerCase().startsWith('labib://') ? parseAgentDeepLink(s) : parseAgentShareUrl(s);
}

/** the link a `labib://agent/add?link=…` opened the add screen with (expo-router hands the query over as params) */
export function agentLinkFromParams(params: { link?: string | string[] }): string | null {
  const v = Array.isArray(params.link) ? params.link[0] : params.link;
  return v ? parseAgentShareUrl(v) : null;
}

const KNOWN = new Set<string>([
  'agent_share_link', 'agent_share_gone', 'agent_share_waking', 'agent_share_unreachable', 'agent_share_busy',
  'agent_share_too_large', 'agent_share_invalid', 'agent_share_secret', 'limit', 'forbidden',
]);

/** the words for a refusal: `unavailable` (no cloud computer) is its own; anything not known reads as `fallback` */
export function agentShareErrorKey(e: unknown, fallback: Key): Key | 'unavailable' {
  const code = (e as { code?: unknown } | null)?.code;
  if (code === 'unavailable') return 'unavailable';
  return typeof code === 'string' && KNOWN.has(code) ? (`agentShare.error.${code}` as Key) : fallback;
}
