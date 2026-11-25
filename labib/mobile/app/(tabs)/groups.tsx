/** The groups: rooms where several bots work and talk together. */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import type { Group } from '@appubot/protocol';
import { useApp, useWords } from '../../src/ui/hooks';
import { BotFace } from '../../src/ui/BotFace';
import { AppText, Empty, Header, Screen } from '../../src/ui/kit';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { color, radius, space } from '../../src/ui/theme';

export default function Groups() {
  const router = useRouter();
  const { t, tn } = useWords();
  const groups = useApp((m) => m.data.groups);
  const bots = useApp((m) => m.data.bots);
  // the latest room first
  const list = useMemo(() => [...groups].sort((a, b) => (b.lastActiveAt ?? b.createdAt) - (a.lastActiveAt ?? a.createdAt)), [groups]);

  const faces = (g: Group) => g.botIds.slice(0, 3).flatMap((id) => bots.find((b) => b.id === id) ?? []);

  return (
    <Screen>
      <Header title={t('tabs.groups')} />
      <StatusStrip />
      <FlatList
        data={list}
        keyExtractor={(g) => g.id}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.sm, flexGrow: 1 }}
        ListEmptyComponent={<Empty icon="groups" title={t('groups.empty.title')} body={t('groups.empty.body')} />}
        renderItem={({ item }) => (
          <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/group/[id]', params: { id: item.id } })} style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}>
            <View style={styles.faces}>
              {faces(item).map((b, i) => (
                <View key={b.id} style={[styles.face, i > 0 && { marginStart: -16 }]}><BotFace bot={b} size={36} /></View>
              ))}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText weight="semibold" numberOfLines={1} auto>{item.name}</AppText>
              <AppText size="small" tone={item.working.length ? 'accent' : 'dim'} numberOfLines={1} auto>
                {item.working.length ? t('groups.working') : item.lastMessagePreview || tn('groups.members', item.botIds.length)}
              </AppText>
            </View>
          </Pressable>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: color.raised, borderRadius: radius.lg, padding: space.md },
  faces: { flexDirection: 'row', alignItems: 'center', minWidth: 52 },
  face: { borderRadius: 20, borderWidth: 2, borderColor: color.raised },
});
