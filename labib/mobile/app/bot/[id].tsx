/**
 * Bot chat (AppuBot screen-02 pattern): floating < back, centered [avatar + name] pill, ... popover menu
 * (Find in chat, Agent details, Voice call, Share agent, Pin/Unpin, New thread), accent user bubbles & surface
 * assistant cards, quick suggestion pills on fresh chats, and floating pill Composer (+ attach sheet, dictate, voice).
 */
import { currentChat } from '@appubot/protocol';
import { openQuestion } from '@appubot/chat-core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { cards } from '../../src/core/approvals';
import { isBusy, onlyOpening, replyHeads, rowsOf } from '../../src/core/chatView';
import { activityOf, chatNow, doingWords, type Now } from '../../src/core/doing';
import { isConnected } from '../../src/core/conn';
import { isLocalThreadId, localThreadIdFor } from '../../src/core/outbox';
import { shownRoster } from '../../src/core/rosterKept';
import { loadHistory, openThread, sendToBot, stopTurn, warmBotChat } from '../../src/platform/app';
import { liveMeetingStore } from '../../src/platform/meetings';
import { haptics } from '../../src/platform/haptics';
import { canChange, startThread, togglePinBot } from '../../src/platform/team';
import { useHomeNote } from '../../src/ui/HomeNote';
import { ApprovalCard } from '../../src/ui/ApprovalCard';
import { BotFace, useLeaderWords } from '../../src/ui/BotFace';
import { RowView } from '../../src/ui/Bubbles';
import { Composer } from '../../src/ui/Composer';
import { Announce, useNows } from '../../src/ui/doing';
import { useApp, useQuietConn, useWords } from '../../src/ui/hooks';
import { Icon, type IconName } from '../../src/ui/Icon';
import { AppText, CircleButton, Dot, Header, KeyboardFrame, PopoverMenu, Screen, SearchPill, type PopoverItem } from '../../src/ui/kit';
import { PlaceNoteView } from '../../src/ui/PlaceNote';
import { OutwardCard } from '../../src/ui/OutwardCard';
import { Sheet } from '../../src/ui/Sheet';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { TeachSheet } from '../../src/ui/TeachSheet';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';
import { DictateButton } from '../../src/ui/voice/DictateButton';

const NONE: never[] = [];

export default function BotChat() {
  const { id, thread: wanted } = useLocalSearchParams<{ id: string; thread?: string }>();
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const router = useRouter();
  const hydrated = useApp((m) => m.data.hydrated);
  // opened before the computer answered: the agent as last seen here (core/rosterKept.ts)
  const bot = useApp((m) => shownRoster(m).bots.find((b) => b.id === id));
  const threads = useApp((m) => shownRoster(m).threads);
  const pending = useApp((m) => m.data.pending);
  const bots = useApp((m) => shownRoster(m).bots);
  const failedSends = useApp((m) => m.failedSends);
  const connected = useApp((m) => isConnected(m.conn));
  const { dimRoster: dimmed } = useQuietConn();
  // Labib works elsewhere, or nowhere for now: nothing is started from here, and the card above says why (core/home.ts)
  const blocked = !!useHomeNote()?.blocks;
  const allowed = useApp(canChange);
  const realThreadId = wanted || (id ? currentChat(threads, id)?.id : undefined);
  const threadId = realThreadId ?? (id ? localThreadIdFor(id) : undefined);
  const messages = useApp((m) => (threadId ? m.data.messages[threadId] : undefined)) ?? NONE;
  const chat = useApp((m) => (threadId ? m.data.chats[threadId] : undefined));
  const outwardAll = useApp((m) => m.data.outward);
  const outward = useMemo(() => outwardAll.filter((o) => o.threadId === threadId), [outwardAll, threadId]);

  const [longPressed, setLongPressed] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [finding, setFinding] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const liveMeeting = useSyncExternalStore(liveMeetingStore.subscribe, liveMeetingStore.get, liveMeetingStore.get);

  useEffect(() => {
    if (!threadId) return;
    openThread(threadId);
    return () => openThread(null);
  }, [threadId]);
  useEffect(() => {
    if (threadId && connected && !isLocalThreadId(threadId)) void loadHistory(threadId, { fresh: true });
  }, [threadId, connected]);
  // Pre-warm the agent's ACP session while reading/typing so the first message avoids cold-start latency (desktop parity)
  useEffect(() => {
    if (!id || !connected || !hydrated) return;
    const timer = setTimeout(() => { warmBotChat(id, realThreadId); }, 350);
    return () => clearTimeout(timer);
  }, [id, realThreadId, connected, hydrated]);

  const failed = useMemo(() => new Set(Object.keys(failedSends)), [failedSends]);
  const inOrder = useMemo(() => rowsOf(messages, failed), [messages, failed]);
  const filtered = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return inOrder;
    return inOrder.filter((r) => {
      if (r.kind === 'notice') return r.text.toLowerCase().includes(q);
      if (r.kind === 'user') return r.text.toLowerCase().includes(q);
      return r.blocks.some((b) => b.kind === 'text' && b.text.toLowerCase().includes(q));
    });
  }, [inOrder, findQuery]);
  const rows = useMemo(() => [...filtered].reverse(), [filtered]);
  const heads = useMemo(() => replyHeads(inOrder), [inOrder]);
  const busy = isBusy(messages);
  // its message waits for a free place on the cloud computer
  const place = useMemo(() => threads.find((x) => x.id === threadId)?.place, [threads, threadId]);
  const asking = useMemo(() => !!openQuestion(messages), [messages]);
  const waiting = useMemo(() => cards(pending.filter((p) => p.threadId === threadId), bots), [pending, threadId, bots]);
  // what its face and the word beside the reply say; a message waiting for a free place isn't being worked on
  const nows = useNows((m): Record<string, Now> => {
    if (!threadId) return {};
    const approval = m.data.pending.some((p) => p.threadId === threadId);
    const doing = chatNow(m.data.messages[threadId] ?? NONE, approval);
    return doing && (approval || !shownRoster(m).threads.find((x) => x.id === threadId)?.place) ? { chat: doing } : {};
  });
  const now = dimmed ? undefined : nows.chat;

  const menuItems: PopoverItem[] = useMemo(() => {
    if (!bot) return [];
    const list: PopoverItem[] = [
      { id: 'find', label: t('chat.menu.find'), icon: 'search', onPress: () => { setFinding(true); } },
      { id: 'details', label: t('bot.settings'), icon: 'gear', onPress: () => { router.push({ pathname: '/bot-settings/[id]', params: { id: bot.id } }); } },
      ...(blocked ? [] : [
        { id: 'attend', label: t('meetings.attend'), icon: 'video' as const, onPress: () => { router.push({ pathname: '/meeting/live', params: { botId: bot.id, ...(realThreadId ? { threadId: realThreadId } : {}) } }); } },
        { id: 'voice', label: t('voice.call'), icon: 'waveform' as const, onPress: () => { router.push(`/voice/${bot.id}`); } },
      ]),
      { id: 'new', label: t('threads.new'), icon: 'threads', onPress: () => {
        if (!connected) return;
        void startThread(bot.id).then((tid) => router.push({ pathname: '/bot/[id]', params: { id: bot.id, thread: tid } })).catch(() => undefined);
      } },
    ];
    if (allowed) {
      list.push({ id: 'share', label: t('agentShare.row'), icon: 'link', onPress: () => { router.push({ pathname: '/agent/share/[id]', params: { id: bot.id } }); } });
      list.push({ id: 'pin', label: t(bot.pinned ? 'chat.menu.unpin' : 'chat.menu.pin'), icon: 'pin', onPress: () => { void togglePinBot(bot).catch(() => undefined); } });
    }
    return list;
  }, [bot, allowed, blocked, connected, router, t]);

  const prompts: { icon: IconName; label: string }[] = useMemo(() => [
    { icon: 'sparkle', label: t('chat.suggest.1') },
    { icon: 'file', label: t('chat.suggest.2') },
    { icon: 'cloud', label: t('chat.suggest.3') },
  ], [t]);

  const attachNotYet = () => {
    setAttachOpen(false);
    Alert.alert(t('chat.attach'), t('chat.attach.desktopOnly'));
  };

  const leaderWords = useLeaderWords();
  const head = (
    <Pressable
      style={({ pressed }) => [s.pill, pressed && { opacity: 0.78 }]}
      accessibilityRole="button"
      accessibilityLabel={bot ? [t('team.settings', { name: bot.name }), leaderWords(bot), now ? t(`state.${now.doing}`) : ''].filter(Boolean).join('. ') : undefined}
      onPress={bot ? () => { haptics.tick(); router.push({ pathname: '/bot-settings/[id]', params: { id: bot.id } }); } : undefined}
    >
      {bot ? <BotFace bot={bot} size={30} dimmed={dimmed} activity={activityOf(now?.doing)} /> : null}
      <AppText weight="semibold" size="small" numberOfLines={1} auto style={{ flexShrink: 1 }}>{bot?.name ?? ''}</AppText>
      {now ? <AppText size="note" tone="muted" numberOfLines={1}>{t(`state.${now.doing}`)}</AppText> : null}
    </Pressable>
  );

  return (
    <Screen edges={['top', 'bottom']}>
      <Header
        back
        title={bot?.name ?? ''}
        center={head}
        trailing={bot ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            {!blocked ? (
              <CircleButton
                icon="video"
                label={t('meetings.attend')}
                onPress={() => router.push({ pathname: '/meeting/live', params: { botId: bot.id, ...(realThreadId ? { threadId: realThreadId } : {}) } })}
                size={42}
              />
            ) : null}
            <CircleButton icon="more" label={t('chat.menu')} onPress={() => setMenuOpen(true)} size={42} />
          </View>
        ) : undefined}
      />

      {finding ? (
        <View style={s.findBar}>
          <SearchPill value={findQuery} onChangeText={setFindQuery} placeholder={t('chat.menu.find')} autoFocus style={{ flex: 1 }} />
          <CircleButton icon="x" label={t('common.close')} onPress={() => { setFinding(false); setFindQuery(''); }} size={42} />
        </View>
      ) : null}

      <StatusStrip />
      <Announce lines={now ? [doingWords(now, lang)] : []} />
      {liveMeeting ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('meetings.live.backToLive')}
          onPress={() => router.push('/meeting/live')}
          style={[s.liveStrip, { backgroundColor: c.dangerSoft, borderBottomColor: c.danger }]}
        >
          <Dot tone="danger" size={8} />
          <AppText size="small" weight="semibold" style={{ color: c.danger, flex: 1 }} numberOfLines={1}>
            {t('meetings.live.backToLive')}
          </AppText>
        </Pressable>
      ) : null}

      <KeyboardFrame>
        {!rows.length && (chat?.loaded || !realThreadId || !connected) && !findQuery.trim() ? (
          <View style={s.emptyWrap}>
            <View style={s.empty}>
              {bot ? <BotFace bot={bot} size={84} dimmed={dimmed} /> : null}
              <AppText weight="semibold" size="heading" auto style={{ textAlign: 'center' }}>{t('chat.empty.title', { name: bot?.name ?? '' })}</AppText>
              <AppText tone="muted" auto style={{ textAlign: 'center' }}>{bot?.job || t('chat.empty')}</AppText>
            </View>
            <View style={s.prompts}>
              {(blocked ? [] : prompts).map((p) => (
                <Pressable
                  key={p.label}
                  accessibilityRole="button"
                  accessibilityLabel={p.label}
                  disabled={!id}
                  onPress={() => { haptics.press(); if (id) void sendToBot(id, p.label, undefined, realThreadId); }}
                  style={({ pressed }) => [s.promptPill, pressed && { opacity: 0.75 }]}
                >
                  <Icon name={p.icon} size={16} color={c.fg2} />
                  <AppText size="small" weight="medium" auto>{p.label}</AppText>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        <FlatList showsVerticalScrollIndicator={false}
          style={!rows.length && (chat?.loaded || !realThreadId || !connected) && !findQuery.trim() ? { flexGrow: 0 } : undefined}
          inverted
          maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 120 }}
          data={rows}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.lg, flexGrow: 1 }}
          ListHeaderComponent={waiting.length || outward.length ? <View style={{ gap: space.md }}>{outward.map((o) => <OutwardCard key={o.id} item={o} bot={bot} />)}{waiting.map((w) => <ApprovalCard key={w.id} card={w} bot={bot} />)}</View> : undefined}
          ListFooterComponent={chat?.loading ? <ActivityIndicator style={{ padding: space.lg }} color={c.muted} /> : undefined}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (threadId && chat?.loaded && chat.hasMore) void loadHistory(threadId); }}
          renderItem={({ item }) => (
            <Pressable onLongPress={item.kind === 'notice' ? undefined : () => { haptics.press(); setLongPressed(item.id); }} delayLongPress={350} accessibilityHint={t('msg.teach')}>
              <RowView row={item} bot={bot} threadId={threadId} place={!!place?.messages.includes(item.id)} head={heads.has(item.id)} {...(now && item.id === now.replyId ? { now } : {})} {...(item.kind === 'agent' && item.fromId ? { from: bots.find((b) => b.id === item.fromId) } : {})} />
            </Pressable>
          )}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        />

        {place ? <PlaceNoteView place={place} /> : null}
        {blocked ? null : (
          <Composer
            placeholder={asking ? t('chat.placeholder.answer') : bot ? t('chat.placeholder.bot', { name: bot.name }) : t('chat.placeholder')}
            busy={busy && !(chat && onlyOpening({ messages, loaded: chat.loaded, hasMore: chat.hasMore }))}
            onAttach={() => setAttachOpen(true)}
            onVoice={bot ? () => router.push(`/voice/${bot.id}`) : undefined}
            onStop={realThreadId ? () => { void stopTurn(realThreadId); } : undefined}
            onSend={(text) => { if (id) void sendToBot(id, text, undefined, realThreadId); }}
            accessory={(draft) => <DictateButton {...draft} />}
          />
        )}
      </KeyboardFrame>

      <PopoverMenu open={menuOpen} onClose={() => setMenuOpen(false)} items={menuItems} />

      <Sheet open={attachOpen} onClose={() => setAttachOpen(false)} hideHeader>
        <Pressable accessibilityRole="button" accessibilityLabel={t('chat.attach.photos')} onPress={attachNotYet} style={({ pressed }) => [s.attachRow, pressed && { backgroundColor: c.surface2 }]}>
          <Icon name="image" size={20} color={c.fg} />
          <AppText weight="medium">{t('chat.attach.photos')}</AppText>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('chat.attach.camera')} onPress={attachNotYet} style={({ pressed }) => [s.attachRow, pressed && { backgroundColor: c.surface2 }]}>
          <Icon name="camera" size={20} color={c.fg} />
          <AppText weight="medium">{t('chat.attach.camera')}</AppText>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('chat.attach.file')} onPress={attachNotYet} style={({ pressed }) => [s.attachRow, pressed && { backgroundColor: c.surface2 }]}>
          <Icon name="file" size={20} color={c.fg} />
          <AppText weight="medium">{t('chat.attach.file')}</AppText>
        </Pressable>
      </Sheet>

      {bot ? <TeachSheet messageId={longPressed} messages={messages} bot={bot} threadId={threadId} onClose={() => setLongPressed(null)} /> : null}
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingStart: 6, paddingEnd: space.md,
    minHeight: 40, borderRadius: radius.pill, backgroundColor: t.c.raised,
    borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline, maxWidth: '100%',
  },
  findBar: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.lg, paddingBottom: space.sm,
  },
  emptyWrap: { flex: 1, justifyContent: 'space-between', paddingHorizontal: space.lg, paddingBottom: space.md },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, paddingHorizontal: space.xl },
  prompts: { alignItems: 'flex-start', gap: space.sm },
  promptPill: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.md, minHeight: 42, borderRadius: radius.pill,
    backgroundColor: t.c.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline,
  },
  attachRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm,
    minHeight: 54, borderRadius: radius.card,
  },
  liveStrip: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth,
  },
}));
