/** A group's room: the person and the member bots talking together. */
import { currentGroupChat } from '@appubot/protocol';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, View } from 'react-native';
import { roomRows } from '../../src/core/chatView';
import { isConnected } from '../../src/core/conn';
import { loadGroupHistory, sendToGroup, stopGroup } from '../../src/platform/app';
import { RoomView } from '../../src/ui/Bubbles';
import { Composer } from '../../src/ui/Composer';
import { useApp, useWords } from '../../src/ui/hooks';
import { Empty, Header, Screen } from '../../src/ui/kit';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { space } from '../../src/ui/theme';

const NONE: never[] = [];

export default function GroupRoom() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, tn } = useWords();
  const group = useApp((m) => m.data.groups.find((g) => g.id === id));
  const connected = useApp((m) => isConnected(m.conn));
  // the room's thread on screen: its own id when the group has only its first thread
  const chat = group ? currentGroupChat(group) : undefined;
  const key = chat?.id ?? id;
  const chatId = group?.chats?.length ? chat?.id : undefined;
  const messages = useApp((m) => (key ? m.data.groupMessages[key] : undefined)) ?? NONE;
  const state = useApp((m) => (key ? m.data.groupChats[key] : undefined));

  useEffect(() => {
    if (id && connected) void loadGroupHistory(id, chatId, { fresh: true });
  }, [id, chatId, connected]);

  const rows = useMemo(() => roomRows(messages, t('chat.you')).reverse(), [messages, t]);
  const busy = (group?.working.length ?? 0) > 0;

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title={group?.name ?? ''} subtitle={group ? (busy ? t('groups.working') : tn('groups.members', group.botIds.length)) : undefined} />
      <StatusStrip />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          inverted
          data={rows}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.lg, flexGrow: 1 }}
          ListFooterComponent={state?.loading ? <ActivityIndicator style={{ padding: space.lg }} /> : undefined}
          ListEmptyComponent={state?.loaded ? <View style={{ transform: [{ scaleY: -1 }] }}><Empty icon="groups" title={group?.name ?? ''} body={t('groups.room.empty')} /></View> : undefined}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (id && state?.loaded && state.hasMore) void loadGroupHistory(id, chatId); }}
          renderItem={({ item }) => <RoomView row={item} />}
          keyboardShouldPersistTaps="handled"
        />
        <Composer
          placeholder={t('groups.placeholder')}
          busy={busy}
          onStop={id ? () => { void stopGroup(id); } : undefined}
          onSend={(text) => { if (id) void sendToGroup(id, chatId, text); }}
        />
      </KeyboardAvoidingView>
    </Screen>
  );
}
