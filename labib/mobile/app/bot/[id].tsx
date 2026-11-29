/** A bot's chat: say something, watch the reply arrive, see what the bot did as a compact line, answer its requests. */
import { currentChat } from '@appubot/protocol';
import { openQuestion } from '@appubot/chat-core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';
import { cards } from '../../src/core/approvals';
import { isBusy, rowsOf } from '../../src/core/chatView';
import { isConnected } from '../../src/core/conn';
import { loadHistory, openThread, sendToBot, stopTurn } from '../../src/platform/app';
import { ApprovalCard } from '../../src/ui/ApprovalCard';
import { RowView } from '../../src/ui/Bubbles';
import { BotFace } from '../../src/ui/BotFace';
import { Composer } from '../../src/ui/Composer';
import { useApp, useWords } from '../../src/ui/hooks';
import { Empty, Header, Screen } from '../../src/ui/kit';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { color, space } from '../../src/ui/theme';
import { DictateButton } from '../../src/ui/voice/DictateButton';
import { VoiceIcon } from '../../src/ui/voice/VoiceIcon';

const NONE: never[] = [];

export default function BotChat() {
  const { id, thread: wanted } = useLocalSearchParams<{ id: string; thread?: string }>();
  const { t } = useWords();
  const router = useRouter();
  const bot = useApp((m) => m.data.bots.find((b) => b.id === id));
  const threads = useApp((m) => m.data.threads);
  const pending = useApp((m) => m.data.pending);
  const bots = useApp((m) => m.data.bots);
  const failedSends = useApp((m) => m.failedSends);
  const connected = useApp((m) => isConnected(m.conn));
  const threadId = wanted || (id ? currentChat(threads, id)?.id : undefined);
  const messages = useApp((m) => (threadId ? m.data.messages[threadId] : undefined)) ?? NONE;
  const chat = useApp((m) => (threadId ? m.data.chats[threadId] : undefined));

  // this thread is on screen: a reply that finishes here is not "unread"; its history is read (again when the line comes back)
  useEffect(() => {
    if (!threadId) return;
    openThread(threadId);
    return () => openThread(null);
  }, [threadId]);
  useEffect(() => {
    if (threadId && connected) void loadHistory(threadId, { fresh: true });
  }, [threadId, connected]);

  const failed = useMemo(() => new Set(Object.keys(failedSends)), [failedSends]);
  // newest first: the list is inverted, so the newest sits at the bottom and older pages load as one scrolls up
  const rows = useMemo(() => rowsOf(messages, failed).reverse(), [messages, failed]);
  const busy = isBusy(messages);
  const asking = useMemo(() => !!openQuestion(messages), [messages]);
  const waiting = useMemo(() => cards(pending.filter((p) => p.threadId === threadId), bots), [pending, threadId, bots]);

  return (
    <Screen edges={['top', 'bottom']}>
      <Header
        back
        title={bot?.name ?? ''}
        subtitle={busy ? t('chat.working') : undefined}
        trailing={bot ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            {/* a voice call with the bot (app/voice/[id].tsx) */}
            <Pressable accessibilityRole="button" accessibilityLabel={t('voice.call')} hitSlop={8} onPress={() => router.push(`/voice/${bot.id}`)} style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.raised }}>
              <VoiceIcon name="phone" size={20} color={color.text} />
            </Pressable>
            <BotFace bot={bot} size={40} activity={{ turn: busy ? 'thinking' : null, waiting: waiting.length > 0 }} />
          </View>
        ) : undefined}
      />
      <StatusStrip />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          inverted
          data={rows}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.lg, flexGrow: 1 }}
          ListHeaderComponent={waiting.length ? <View style={{ gap: space.md }}>{waiting.map((c) => <ApprovalCard key={c.id} card={c} />)}</View> : undefined}
          ListFooterComponent={chat?.loading ? <ActivityIndicator style={{ padding: space.lg }} /> : undefined}
          ListEmptyComponent={chat?.loaded || !threadId ? <View style={{ transform: [{ scaleY: -1 }] }}><Empty icon="bots" title={bot?.name ?? ''} body={bot?.job || t('chat.empty')} /></View> : undefined}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (threadId && chat?.loaded && chat.hasMore) void loadHistory(threadId); }}
          renderItem={({ item }) => <RowView row={item} />}
          keyboardShouldPersistTaps="handled"
        />
        <Composer
          placeholder={asking ? t('chat.placeholder.answer') : t('chat.placeholder')}
          busy={busy}
          onStop={threadId ? () => { void stopTurn(threadId); } : undefined}
          onSend={(text) => { if (id) void sendToBot(id, text); }}
          accessory={(draft) => <DictateButton {...draft} />}
        />
      </KeyboardAvoidingView>
    </Screen>
  );
}
