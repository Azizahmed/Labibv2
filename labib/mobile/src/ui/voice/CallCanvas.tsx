/**
 * What the bot waits on during a call, above the controls (the desktop's VoiceCards): its open questions and forms
 * (core/voice/voiceCards.ts `openCards`) and every approval of the bot, drawn by the chat's own cards (ui/forms,
 * ui/ApprovalCard.tsx), so the call never has to end to answer them and they look as they do in the chat.
 */
import { useMemo } from 'react';
import { View } from 'react-native';
import type { Bot, Message } from '@appubot/protocol';
import { cards as approvalCards } from '../../core/approvals';
import { botApprovals, openCards } from '../../core/voice/voiceCards';
import { ApprovalCard } from '../ApprovalCard';
import { FormCard, QuestionCard } from '../forms';
import { useApp, useWords } from '../hooks';
import { AppText } from '../kit';
import { space } from '../theme';

const NONE: Message[] = [];

/** The cards and approvals that wait on you in this call; null when nothing does. */
export function CallCards({ bot, threadId }: { bot: Bot; threadId: string | null }) {
  const { t } = useWords();
  const messages = useApp((m) => (threadId ? m.data.messages[threadId] : undefined)) ?? NONE;
  const pending = useApp((m) => m.data.pending);
  const bots = useApp((m) => m.data.bots);
  const open = useMemo(() => openCards(messages), [messages]);
  const approvals = useMemo(() => approvalCards(botApprovals(pending, bot.id), bots), [pending, bot.id, bots]);
  if (!open.length && !approvals.length) return null;
  return (
    <View style={{ gap: space.md }} accessibilityLabel={t('voice.cards', { name: bot.name })}>
      <AppText size="small" weight="semibold" tone="muted">{t('voice.cards', { name: bot.name })}</AppText>
      {approvals.map((c) => <ApprovalCard key={c.id} card={c} bot={bot} />)}
      {open.map(({ part }) => (part.form
        ? <FormCard key={part.questionId} part={part} botName={bot.name} />
        : <QuestionCard key={part.questionId} question={{ id: part.questionId, text: part.question, options: part.options, answered: false }} botName={bot.name} />))}
    </View>
  );
}
