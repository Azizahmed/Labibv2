/**
 * The call's canvas, under the bot's face (the desktop's features/voice/CallCanvas.tsx): what the bot builds while you
 * talk (core/voice/callCanvas.ts `canvasItems`), each drawn by the chat's own card (ui/cards BotCard for a table, a
 * chart or an option card with Approve and Reject, whose presses go back to the bot; ui/forms; FileTile), then every
 * approval of the bot (ApprovalCard). Oldest first; a new one scrolls into view unless you scrolled up to an older one,
 * when a "Newest" pill takes you there. A reply the voice couldn't speak (signed out, the minutes ran out, the voice
 * can't be reached) is written out here in full with why in one line. Before the first card: a quiet sketch of what
 * can appear.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Animated, Pressable, ScrollView, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import type { Bot, Message } from '@appubot/protocol';
import { cards as approvalCards } from '../../core/approvals';
import { callCutoff, canvasItems, isUnspoken, type CanvasItem, type UnspokenItem } from '../../core/voice/callCanvas';
import { botApprovals } from '../../core/voice/voiceCards';
import { isConnected } from '../../core/conn';
import { loadHistory } from '../../platform/app';
import { callStore, callThread } from '../../platform/voiceCall';
import { Markdown } from '../Markdown';
import { ApprovalCard } from '../ApprovalCard';
import { BotCard } from '../cards/BotCard';
import { FormCard, QuestionCard } from '../forms';
import { useApp, useWords } from '../hooks';
import { Icon } from '../Icon';
import { AppText } from '../kit';
import { FileTile } from '../Media';
import { makeStyles, radius, space, useTheme } from '../theme';

const NONE: Message[] = [];
/** how close to the end still counts as following the newest card */
const NEAR_END = 64;
/** the room left above a card scrolled to */
const ABOVE = 12;

/** A reply the voice couldn't speak: why, in one line, then the whole reply as the chat would draw it. */
function UnspokenReply({ item, bot, tint }: { item: UnspokenItem; bot: Bot; tint: string }) {
  const { t } = useWords();
  const s = useStyles();
  const why = t(`speech.why.${item.why}` as never);
  return (
    <View style={s.reply} accessibilityLabel={t('speech.board.reply', { name: bot.name })}>
      <View style={s.replyNotice} accessibilityRole="alert">
        <View style={[s.replyDot, { backgroundColor: tint }]} />
        <AppText size="small" tone="muted" style={{ flex: 1 }} auto>{t('speech.board.notice', { why })}</AppText>
      </View>
      <Markdown text={item.reply} />
    </View>
  );
}

function Item({ item, bot, threadId, tint }: { item: CanvasItem; bot: Bot; threadId: string; tint: string }) {
  const { t } = useWords();
  if (isUnspoken(item)) return <UnspokenReply item={item} bot={bot} tint={tint} />;
  const { block, messageId, live } = item;
  switch (block.kind) {
    case 'card': return <BotCard part={block.part} threadId={threadId} messageId={messageId} />;
    case 'form': return <FormCard part={block.part} botName={bot.name} expired={!live && block.part.answer === undefined} />;
    case 'question': return <QuestionCard question={block.question} botName={bot.name} expired={!live && !block.question.answered} />;
    case 'page': return <FileTile file={block.file} title={block.title || t('chat.page', { name: bot.name })} />;
    case 'app': return <AppText size="small" tone="muted" auto>{block.text}</AppText>;
  }
}

/** Fades and rises in once, when it first appears. */
function Arrive({ children, onLayout }: { children: React.ReactNode; onLayout?: (e: LayoutChangeEvent) => void }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(a, { toValue: 1, duration: 260, useNativeDriver: true }).start(); }, [a]);
  return (
    <Animated.View onLayout={onLayout} style={{ opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}

/** Before the first card: three faint sketches (a table, a chart, an approval) and what will appear here. */
function EmptyCanvas({ bot, tint }: { bot: Bot; tint: string }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const line = (width: number | `${number}%`, color = c.surface3) => <View style={[s.line, { width, backgroundColor: color }]} />;
  return (
    <View style={s.empty}>
      <View style={s.sketches} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[s.tile, { transform: [{ rotate: '-3deg' }] }]}>
          {line('60%', tint)}
          {[0, 1, 2].map((r) => <View key={r} style={{ flexDirection: 'row', gap: 5 }}><View style={[s.line, { flex: 1 }]} /><View style={[s.line, { width: 16 }]} /></View>)}
        </View>
        <View style={[s.tile, { height: 92, justifyContent: 'flex-end' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 5, height: '100%' }}>
            {[45, 70, 35, 90, 60].map((h, i) => <View key={i} style={{ flex: 1, height: `${h}%`, borderTopLeftRadius: 3, borderTopRightRadius: 3, backgroundColor: i === 3 ? tint : c.surface3 }} />)}
          </View>
        </View>
        <View style={[s.tile, { justifyContent: 'space-between', transform: [{ rotate: '3deg' }] }]}>
          <View style={{ gap: 5 }}>{line('80%')}{line('50%')}</View>
          <View style={{ flexDirection: 'row', gap: 5 }}>
            <View style={[s.pill, { backgroundColor: tint }]}><Icon name="check" size={10} color="#fff" strokeWidth={2.4} /></View>
            <View style={[s.pill, { backgroundColor: c.surface3 }]}><Icon name="x" size={10} color={c.muted} strokeWidth={2.4} /></View>
          </View>
        </View>
      </View>
      <AppText weight="semibold" style={{ textAlign: 'center' }} tone="muted">{t('voice.canvas.empty', { name: bot.name })}</AppText>
      <AppText size="small" tone="faint" style={{ textAlign: 'center', maxWidth: 300 }}>{t('voice.canvas.hint')}</AppText>
    </View>
  );
}

/** The call's canvas: what the bot made in this call, then what waits on you. */
export function CallCanvas({ bot, threadId, tint }: { bot: Bot; threadId: string | null; /** the face's colour */ tint: string }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const messages = useApp((m) => (threadId ? m.data.messages[threadId] : undefined)) ?? NONE;
  const pending = useApp((m) => m.data.pending);
  const bots = useApp((m) => m.data.bots);
  // where the call begins, taken once per chat: in the chat the call is for (the bot's current one), once its newest
  // messages are in, so a history that arrives later is not taken for new cards; in a chat the call made, from nothing
  const loaded = useApp((m) => (threadId ? !!m.data.chats[threadId]?.loaded : false));
  const [start] = useState(() => ({ thread: callThread(bot.id), cutoffs: new Map<string, number>() }));
  const connected = useApp((m) => isConnected(m.conn));
  useEffect(() => { if (threadId && threadId === start.thread && !loaded && connected) void loadHistory(threadId, { fresh: true }); }, [threadId, loaded, connected, start.thread]);
  if (threadId && !start.cutoffs.has(threadId)) {
    if (threadId !== start.thread) start.cutoffs.set(threadId, 0);
    else if (loaded) start.cutoffs.set(threadId, callCutoff(messages));
  }
  const from = threadId ? start.cutoffs.get(threadId) : 0;
  const unspoken = useSyncExternalStore(callStore.subscribe, () => callStore.get().unspoken, () => callStore.get().unspoken);
  const items = useMemo(() => (from === undefined ? [] : canvasItems(messages, from, unspoken)), [messages, from, unspoken]);
  const approvals = useMemo(() => approvalCards(botApprovals(pending, bot.id), bots), [pending, bot.id, bots]);

  const scroller = useRef<ScrollViewInstance>(null);
  const view = useRef({ height: 0, content: 0, y: 0, lastTop: 0 });
  const following = useRef(true);
  const [unseen, setUnseen] = useState(false);
  const newestKey = approvals.length ? `approval:${approvals[approvals.length - 1]!.id}` : items[items.length - 1]?.key;
  const seen = useRef<string | undefined>(undefined);

  const toNewest = (animated: boolean) => {
    const v = view.current;
    const top = Math.max(0, Math.min(v.content - v.height, v.lastTop - ABOVE));
    scroller.current?.scrollTo({ y: top, animated });
    following.current = true;
    setUnseen(false);
  };
  // the newest card has laid out: into view, or the pill when you are reading an older one
  const onNewestLayout = (key: string) => (e: LayoutChangeEvent) => {
    view.current.lastTop = e.nativeEvent.layout.y;
    if (key === seen.current) { if (following.current) toNewest(false); return; }
    const first = seen.current === undefined;
    seen.current = key;
    if (first || following.current) setTimeout(() => toNewest(!first), 0);
    else setUnseen(true);
  };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    following.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - NEAR_END;
    if (following.current) setUnseen(false);
  };

  const count = items.length + approvals.length;
  return (
    <View style={{ flex: 1 }}>
      <ScrollView showsVerticalScrollIndicator={false}
        ref={scroller}
        contentContainerStyle={count ? s.list : { flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        onScroll={onScroll}
        scrollEventThrottle={64}
        onLayout={(e) => { view.current.height = e.nativeEvent.layout.height; }}
        onContentSizeChange={(_, h) => { view.current.content = h; if (following.current && count) toNewest(false); }}
        accessibilityLabel={t('voice.canvas', { name: bot.name })}
      >
        {!count ? <EmptyCanvas bot={bot} tint={tint} /> : null}
        {threadId ? items.map((item) => (
          <Arrive key={item.key} {...(item.key === newestKey ? { onLayout: onNewestLayout(item.key) } : {})}>
            <Item item={item} bot={bot} threadId={threadId} tint={tint} />
          </Arrive>
        )) : null}
        {approvals.map((a) => {
          const key = `approval:${a.id}`;
          return <Arrive key={key} {...(key === newestKey ? { onLayout: onNewestLayout(key) } : {})}><ApprovalCard card={a} bot={bot} /></Arrive>;
        })}
      </ScrollView>
      {unseen ? (
        <View pointerEvents="box-none" style={s.newestWrap}>
          <Pressable accessibilityRole="button" onPress={() => toNewest(true)} style={[s.newest, { backgroundColor: c.fg }]}>
            <Icon name="chevron-down" size={14} color={c.bg} />
            <AppText size="small" weight="semibold" style={{ color: c.bg }}>{t('voice.canvas.newest')}</AppText>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ c }) => ({
  list: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.xl, paddingVertical: space.xl },
  sketches: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, marginBottom: space.md, opacity: 0.85 },
  tile: { width: 84, height: 68, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.raised, padding: 9, gap: 5 },
  line: { height: 5, borderRadius: 3, backgroundColor: c.surface3 },
  pill: { flex: 1, height: 15, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  reply: { borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.raised, padding: space.md, gap: space.sm },
  replyNotice: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  replyDot: { width: 7, height: 7, borderRadius: 4, marginTop: 6 },
  newestWrap: { position: 'absolute', left: 0, right: 0, bottom: space.sm, alignItems: 'center' },
  newest: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, paddingVertical: 7, borderRadius: radius.pill },
}));
