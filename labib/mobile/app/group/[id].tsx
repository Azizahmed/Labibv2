/** A group's room: the person and the member bots talking together, in the bubbles of a chat with one bot. */
import { currentGroupChat } from '@appubot/protocol';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { roomHeads, roomRows } from '../../src/core/chatView';
import { activityOf, doingWords, membersNow } from '../../src/core/doing';
import { roleLine } from '../../src/core/team';
import { groupNoteWords } from '../../src/core/groupNotes';
import { isConnected } from '../../src/core/conn';
import { leadsTeam, teamFaces } from '../../src/core/leaderStar';
import { shownManager, shownRoster } from '../../src/core/rosterKept';
import { loadGroupHistory, sendToGroup, stopGroup } from '../../src/platform/app';
import { RoomView } from '../../src/ui/Bubbles';
import { Announce, NowLine, useNows } from '../../src/ui/doing';
import { BotFace } from '../../src/ui/BotFace';
import { Composer } from '../../src/ui/Composer';
import { useApp, useQuietConn, useWords } from '../../src/ui/hooks';
import { AppText, Empty, Header, KeyboardFrame, Screen } from '../../src/ui/kit';
import { useHomeNote } from '../../src/ui/HomeNote';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';

const NONE: never[] = [];

export default function GroupRoom() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, tn, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  // opened before the computer answered: the group as last seen here (core/rosterKept.ts)
  const group = useApp((m) => shownRoster(m).groups.find((g) => g.id === id));
  const bots = useApp((m) => shownRoster(m).bots);
  const connected = useApp((m) => isConnected(m.conn));
  const { dimRoster: dimmed } = useQuietConn();
  // the room's thread on screen: its own id when the group has only its first thread
  const chat = group ? currentGroupChat(group) : undefined;
  const key = chat?.id ?? id;
  const chatId = group?.chats?.length ? chat?.id : undefined;
  const messages = useApp((m) => (key ? m.data.groupMessages[key] : undefined)) ?? NONE;
  const state = useApp((m) => (key ? m.data.groupChats[key] : undefined));

  useEffect(() => {
    if (id && connected) void loadGroupHistory(id, chatId, { fresh: true });
  }, [id, chatId, connected]);

  // LABIB: the core's own notes in the room ("Goal paused: …", "Stopped.") in the app's language, as on the desktop
  const inOrder = useMemo(() => roomRows(messages, t('chat.you')).map((r) => (r.author === 'system' ? { ...r, text: groupNoteWords(r.text, lang) } : r)), [messages, t, lang]);
  const rows = useMemo(() => [...inOrder].reverse(), [inOrder]);
  // a bot's face and name in its colour over the first of its run (wave 3 #1)
  const heads = useMemo(() => roomHeads(inOrder), [inOrder]);
  const busy = (group?.working.length ?? 0) > 0;
  // nothing is started from here while Labib works elsewhere: the card above says why (core/home.ts)
  const blocked = !!useHomeNote()?.blocks;
  const members = useMemo(() => (group ? teamFaces(group, bots) : []), [group, bots]);
  const managerId = useApp(shownManager);
  // what each member at work in this chat is doing: on its face in the header and on a line under the messages
  const nows = useNows((m) => (group && !dimmed ? membersNow(m.data, group, key) : {}));
  const atWork = bots.flatMap((b) => { const now = nows[b.id]; return now ? [{ bot: b, now }] : []; });
  const leads = (botId: string) => !!group && leadsTeam(botId, group, bots, managerId);

  const head = (
    <View style={s.pill} accessibilityRole="header">
      <View style={{ flexDirection: 'row' }}>{members.map(({ bot: b, leader }, i) => <View key={b.id} style={i ? { marginStart: -10 } : undefined}><BotFace bot={b} size={24} dimmed={dimmed} leader={leader} starEnd activity={activityOf(nows[b.id]?.doing)} /></View>)}</View>
      <AppText weight="semibold" size="small" numberOfLines={1} auto style={{ flexShrink: 0, maxWidth: '60%' }}>{group?.name ?? ''}</AppText>
      {/* its short description on the same line, the first to give way (wave 3 #2, the desktop's header) */}
      {group && roleLine(group) ? <AppText size="note" tone="muted" numberOfLines={1} auto style={{ flexShrink: 1 }}>{roleLine(group)}</AppText> : null}
    </View>
  );

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title={group?.name ?? ''} center={head} />
      <StatusStrip />
      <Announce lines={atWork.map(({ bot: b, now }) => `${b.name}: ${doingWords(now, lang)}`)} />
      <KeyboardFrame>
        {/* nothing said yet: drawn beside the list, not in it (an inverted list turns what it holds upside down) */}
        {!rows.length && state?.loaded ? (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <Empty icon="groups" title={group?.name ?? ''} body={`${t('groups.room.empty')} ${group ? tn('groups.members', group.botIds.length) : ''}`} />
          </View>
        ) : null}
        <FlatList showsVerticalScrollIndicator={false}
          style={!rows.length && state?.loaded ? { flexGrow: 0 } : undefined}
          inverted
          // a new message at the bottom doesn't move what is being read further up; near the bottom, it follows
          maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 120 }}
          data={rows}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md, flexGrow: 1 }}
          // turned upside down, so this is at the bottom, under the newest message
          ListHeaderComponent={atWork.length ? (
            <View style={{ gap: space.sm }}>
              {atWork.map(({ bot: b, now }) => <NowLine key={b.id} now={now} bot={b} name={b.name} color={b.color} leader={leads(b.id)} />)}
            </View>
          ) : undefined}
          ListFooterComponent={state?.loading ? <ActivityIndicator style={{ padding: space.lg }} color={c.muted} /> : undefined}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (id && state?.loaded && state.hasMore) void loadGroupHistory(id, chatId); }}
          renderItem={({ item }) => <RoomView row={item} bots={bots} head={heads.has(item.id)} leader={!!item.botId && leads(item.botId)} />}
          keyboardShouldPersistTaps="handled"
        />
        {blocked ? null : (
          <Composer
            placeholder={t('groups.placeholder')}
            busy={busy}
            onStop={id ? () => { void stopGroup(id); } : undefined}
            onSend={(text) => { if (id) void sendToGroup(id, chatId, text); }}
          />
        )}
      </KeyboardFrame>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingStart: 6, paddingEnd: space.md,
    minHeight: 40, borderRadius: radius.pill, backgroundColor: t.c.raised,
    borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline, maxWidth: '100%',
  },
}));
