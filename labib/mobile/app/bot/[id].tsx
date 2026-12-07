/**
 * A bot's chat, as the desktop's answers view: its face and name in a pill at the top, your messages in its colour,
 * its replies in bubbles with its cards, pictures, files and forms in order, its work folded to one line; requests
 * waiting for you sit above the composer.
 */
import { currentChat } from '@appubot/protocol';
import { openQuestion } from '@appubot/chat-core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { cards } from '../../src/core/approvals';
import { isBusy, replyHeads, rowsOf } from '../../src/core/chatView';
import { roleLine } from '../../src/core/team';
import { isConnected } from '../../src/core/conn';
import { loadHistory, openThread, sendToBot, stopTurn } from '../../src/platform/app';
import { haptics } from '../../src/platform/haptics';
import { ApprovalCard } from '../../src/ui/ApprovalCard';
import { OutwardCard } from '../../src/ui/OutwardCard';
import { RowView } from '../../src/ui/Bubbles';
import { BotFace } from '../../src/ui/BotFace';
import { Composer } from '../../src/ui/Composer';
import { useApp, useWords } from '../../src/ui/hooks';
import { AppText, Header, KeyboardFrame, Screen } from '../../src/ui/kit';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';
import { TeachSheet } from '../../src/ui/TeachSheet';
import { Icon } from '../../src/ui/Icon';
import { DictateButton } from '../../src/ui/voice/DictateButton';
import { VoiceIcon } from '../../src/ui/voice/VoiceIcon';
import { LabibAgentBadge } from '../../src/ui/LabibAgentBadge';

const NONE: never[] = [];

export default function BotChat() {
  const { id, thread: wanted } = useLocalSearchParams<{ id: string; thread?: string }>();
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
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
  // a long-pressed message: its sheet (Teach as a routine)
  const [longPressed, setLongPressed] = useState<string | null>(null);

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
  const inOrder = useMemo(() => rowsOf(messages, failed), [messages, failed]);
  const rows = useMemo(() => [...inOrder].reverse(), [inOrder]);
  // the replies that start an agent's run: its face and name go over them (wave 3 #1)
  const heads = useMemo(() => replyHeads(inOrder), [inOrder]);
  const busy = isBusy(messages);
  const asking = useMemo(() => !!openQuestion(messages), [messages]);
  const waiting = useMemo(() => cards(pending.filter((p) => p.threadId === threadId), bots), [pending, threadId, bots]);
  // this chat's outward actions counting down with Undo, above what waits for an answer
  const outwardAll = useApp((m) => m.data.outward);
  const outward = useMemo(() => outwardAll.filter((o) => o.threadId === threadId), [outwardAll, threadId]);

  // the bot's face and name: a tap opens its settings and plugins (app/bot-settings/[id].tsx)
  const head = (
    <Pressable
      style={({ pressed }) => [s.pill, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
      accessibilityLabel={bot ? t('team.settings', { name: bot.name }) : undefined}
      onPress={bot ? () => { haptics.tick(); router.push({ pathname: '/bot-settings/[id]', params: { id: bot.id } }); } : undefined}
    >
      {bot ? <BotFace bot={bot} size={24} activity={{ turn: busy ? 'thinking' : null, waiting: waiting.length > 0 }} /> : null}
      <AppText weight="semibold" size="small" numberOfLines={1} auto style={{ flexShrink: 0, maxWidth: '60%' }}>{bot?.name ?? ''}</AppText>
      <LabibAgentBadge botId={bot?.id} />
      {/* its short description on the same line, the first to give way (wave 3 #2, the desktop's header) */}
      {bot && roleLine(bot) ? <AppText size="note" tone="muted" numberOfLines={1} auto style={{ flexShrink: 1 }}>{roleLine(bot)}</AppText> : null}
      {busy ? <ActivityIndicator size="small" color={c.muted} style={{ transform: [{ scale: 0.7 }], marginStart: -4 }} /> : <Icon name="chevron-down" size={14} color={c.muted} />}
    </Pressable>
  );

  return (
    <Screen edges={['top', 'bottom']}>
      <Header
        back
        title={bot?.name ?? ''}
        center={head}
        trailing={bot ? (
          // a voice call with the bot (app/voice/[id].tsx)
          <Pressable accessibilityRole="button" accessibilityLabel={t('voice.call')} hitSlop={8} onPress={() => router.push(`/voice/${bot.id}`)} style={s.call}>
            <VoiceIcon name="phone" size={20} color={c.fg} />
          </Pressable>
        ) : undefined}
      />
      <StatusStrip />
      <KeyboardFrame>
        {/* nothing said yet: drawn beside the list, not in it (an inverted list turns what it holds upside down) */}
        {!rows.length && (chat?.loaded || !threadId) ? (
          <View style={s.empty}>
            {bot ? <BotFace bot={bot} size={88} /> : null}
            <AppText weight="semibold" size="heading" auto style={{ textAlign: 'center' }}>{t('chat.empty.title', { name: bot?.name ?? '' })}</AppText>
            <AppText tone="muted" auto style={{ textAlign: 'center' }}>{bot?.job || t('chat.empty')}</AppText>
          </View>
        ) : null}
        <FlatList
          style={!rows.length && (chat?.loaded || !threadId) ? { flexGrow: 0 } : undefined}
          inverted
          // a new message at the bottom doesn't move what is being read further up; near the bottom, it follows
          maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 120 }}
          data={rows}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.lg, flexGrow: 1 }}
          ListHeaderComponent={waiting.length || outward.length ? <View style={{ gap: space.md }}>{outward.map((o) => <OutwardCard key={o.id} item={o} bot={bot} />)}{waiting.map((w) => <ApprovalCard key={w.id} card={w} bot={bot} />)}</View> : undefined}
          ListFooterComponent={chat?.loading ? <ActivityIndicator style={{ padding: space.lg }} color={c.muted} /> : undefined}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (threadId && chat?.loaded && chat.hasMore) void loadHistory(threadId); }}
          renderItem={({ item }) => (
            // a long press on a message: its sheet (Teach as a routine); a card's own buttons keep their taps
            <Pressable onLongPress={item.kind === 'notice' ? undefined : () => { haptics.press(); setLongPressed(item.id); }} delayLongPress={350} accessibilityHint={t('msg.teach')}>
              <RowView row={item} bot={bot} threadId={threadId} head={heads.has(item.id)} {...(item.kind === 'agent' && item.fromId ? { from: bots.find((b) => b.id === item.fromId) } : {})} />
            </Pressable>
          )}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        />
        <Composer
          placeholder={asking ? t('chat.placeholder.answer') : t('chat.placeholder')}
          busy={busy}
          onStop={threadId ? () => { void stopTurn(threadId); } : undefined}
          onSend={(text) => { if (id) void sendToBot(id, text, undefined, threadId); }}
          accessory={(draft) => <DictateButton {...draft} />}
        />
      </KeyboardFrame>
      {bot ? <TeachSheet messageId={longPressed} messages={messages} bot={bot} threadId={threadId} onClose={() => setLongPressed(null)} /> : null}
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  pill: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingStart: 6, paddingEnd: space.md, minHeight: 36, borderRadius: radius.pill, backgroundColor: t.c.surface2, maxWidth: '100%' },
  call: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surface2 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, paddingHorizontal: space.xxl, paddingVertical: space.xxl },
}));
