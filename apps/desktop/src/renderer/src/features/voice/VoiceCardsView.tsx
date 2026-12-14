// LABIB: the bot's open questions and cards in voice mode. They are drawn in the call's canvas (CallCanvas.tsx) by the
// chat's own cards; what is left here is whether one is open, so Escape answers it rather than ending the call.
import { useMemo } from 'react';
import { useStore } from '../../lib/store';
import { openCards } from './voiceCards';

/** The open cards of a chat (voiceCards.ts `openCards`), kept up to date. */
export function useOpenCards(threadId: string | undefined) {
  const conv = useStore((s) => (threadId ? s.convo[threadId] : undefined));
  return useMemo(() => (conv ? openCards(conv.ids.map((id) => conv.byId[id]!).filter(Boolean)) : []), [conv]);
}
