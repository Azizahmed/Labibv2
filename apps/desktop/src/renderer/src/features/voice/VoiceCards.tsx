// LABIB: the bot's open questions and cards in voice mode, above the controls, drawn by the chat's own cards
// (FormCard, QuestionCard), so a form, a Vault item or an Allow card is answered without ending the call.
import { useMemo } from 'react';
import type { Bot } from '@appubot/protocol';
import { useStore } from '../../lib/store';
import { FormCard } from '../chat/FormCard';
import { QuestionCard } from '../chat/QuestionCard';
import { openCards } from './voiceCards';

/** The open cards of a chat (voiceCards.ts `openCards`), kept up to date. */
export function useOpenCards(threadId: string | undefined) {
  const conv = useStore((s) => (threadId ? s.convo[threadId] : undefined));
  return useMemo(() => (conv ? openCards(conv.ids.map((id) => conv.byId[id]!).filter(Boolean)) : []), [conv]);
}

export function VoiceCards({ bot, threadId }: { bot: Bot; threadId: string | undefined }) {
  const cards = useOpenCards(threadId);
  if (!cards.length) return null;
  return (
    <div className="flex max-h-[45vh] w-full flex-col gap-2 overflow-y-auto" aria-label={`What ${bot.name} needs from you`}>
      {cards.map(({ part }) => (
        <div key={part.questionId} className="w-full text-start">
          {part.form
            ? <FormCard part={part} botName={bot.name} botId={bot.id} botColor={bot.color} expired={false} />
            : <QuestionCard part={part} botName={bot.name} expired={false} />}
        </div>
      ))}
    </div>
  );
}
