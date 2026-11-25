/** The bots: one row per bot with its face, its latest words, and whether it is working or needs the person. */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { buildRoster, type BotPresence, type RosterRow } from '@appubot/chat-core';
import { shownPreview, stripMarkdown } from '@appubot/protocol';
import { activeComputer } from '../../src/core/computers';
import { useApp, useWords } from '../../src/ui/hooks';
import { BotFace } from '../../src/ui/BotFace';
import { Icon } from '../../src/ui/Icon';
import { AppText, Dot, Empty, Header, Screen } from '../../src/ui/kit';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { color, radius, space } from '../../src/ui/theme';

export default function Bots() {
  const router = useRouter();
  const { t } = useWords();
  const bots = useApp((m) => m.data.bots);
  const threads = useApp((m) => m.data.threads);
  const unread = useApp((m) => m.data.unread);
  const pending = useApp((m) => m.data.pending);
  const hydrated = useApp((m) => m.data.hydrated);
  const computers = useApp((m) => m.computers);
  const name = activeComputer(computers)?.name ?? '';

  const rows = useMemo(
    () => buildRoster(bots, threads, { unread, waiting: new Set(pending.map((p) => p.threadId)) }),
    [bots, threads, unread, pending],
  );

  const line = (r: RosterRow, presence: BotPresence): string => {
    if (presence === 'needs-you') return t('bots.needsYou');
    const last = shownPreview(r.latest?.lastMessagePreview);
    if (presence === 'working' && !last) return t('bots.working');
    return (last ? stripMarkdown(last) : r.bot.job) || t('bots.sayHi');
  };

  return (
    <Screen>
      <Header
        title={t('tabs.bots')}
        subtitle={name}
        trailing={(
          <Pressable accessibilityRole="button" accessibilityLabel={t('computers.title')} onPress={() => router.push('/computers')} hitSlop={10} style={styles.computers}>
            <Icon name="monitor" size={20} color={color.text} />
          </Pressable>
        )}
      />
      <StatusStrip />
      {!hydrated ? (
        <View style={styles.center}><ActivityIndicator color={color.accentHi} /></View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.bot.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.sm, flexGrow: 1 }}
          ListEmptyComponent={<Empty icon="bots" title={t('bots.empty.title')} body={t('bots.empty.body')} />}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/bot/[id]', params: { id: item.bot.id } })}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}
            >
              <BotFace bot={item.bot} size={52} activity={{ turn: item.presence === 'working' ? 'thinking' : null, waiting: item.presence === 'needs-you', unread: item.unread }} />
              <View style={{ flex: 1, gap: 2 }}>
                <AppText weight="semibold" numberOfLines={1} auto>{item.bot.name}</AppText>
                <AppText size="small" tone={item.presence === 'needs-you' ? 'accent' : 'dim'} numberOfLines={1} auto>{line(item, item.presence)}</AppText>
              </View>
              {item.unread ? <Dot tone="accent" /> : null}
            </Pressable>
          )}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: color.raised, borderRadius: radius.lg, padding: space.md },
  computers: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: color.raised },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
