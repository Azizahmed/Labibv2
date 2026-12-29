/** The groups: rooms where several bots work and talk together, their faces stacked as the desktop shows them. */
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from 'react-native';
import { refresh } from '../../src/platform/app';
import { isConnected } from '../../src/core/conn';
import { teamFaces } from '../../src/core/leaderStar';
import { shownRoster } from '../../src/core/rosterKept';
import { roleLine } from '../../src/core/team';
import { haptics } from '../../src/platform/haptics';
import { BotFace } from '../../src/ui/BotFace';
import { useApp, useQuietConn, useWords } from '../../src/ui/hooks';
import { AppText, Empty, Header, Screen } from '../../src/ui/kit';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { WorkspaceBar } from '../../src/ui/WorkspacePill';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';

export default function Groups() {
  const router = useRouter();
  const { t, tn } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  // until the computer answers: its groups as last seen here (core/rosterKept.ts), dimmed
  const groups = useApp((m) => shownRoster(m).groups);
  const bots = useApp((m) => shownRoster(m).bots);
  const connected = useApp((m) => isConnected(m.conn));
  const { dimRoster: dimmed } = useQuietConn();
  const [pulling, setPulling] = useState(false);
  // the latest room first
  const list = useMemo(() => [...groups].sort((a, b) => (b.lastActiveAt ?? b.createdAt) - (a.lastActiveAt ?? a.createdAt)), [groups]);


  return (
    <Screen>
      <Header back title={t('tabs.groups')} />
      <WorkspaceBar />
      <StatusStrip />
      <FlatList showsVerticalScrollIndicator={false}
        data={list}
        keyExtractor={(g) => g.id}
        contentContainerStyle={{ paddingHorizontal: space.sm, paddingBottom: space.xl, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { setPulling(true); void refresh().finally(() => setPulling(false)); }} colors={[c.accent]} tintColor={c.accent} progressBackgroundColor={c.raised} />}
        ListEmptyComponent={<Empty icon="groups" title={t('groups.empty.title')} body={t('groups.empty.body')} />}
        renderItem={({ item }) => {
          const working = connected && item.working.length > 0;
          return (
            <Pressable
              accessibilityRole="button" accessibilityLabel={item.name}
              onPress={() => { haptics.tick(); router.push({ pathname: '/group/[id]', params: { id: item.id } }); }}
              style={({ pressed }) => [s.row, pressed && { backgroundColor: c.surface2 }]}
            >
              <View style={s.faces}>
                {teamFaces(item, bots).map(({ bot: b, leader }, i) => (
                  <View key={b.id} style={[s.face, i > 0 && { marginStart: -18 }]}><BotFace bot={b} size={36} dimmed={dimmed} leader={leader} starEnd /></View>
                ))}
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <AppText weight="semibold" numberOfLines={1} auto style={{ flexShrink: 1 }}>{item.name}</AppText>
                  {working ? <ActivityIndicator size="small" color={c.muted} style={{ transform: [{ scale: 0.75 }] }} /> : null}
                </View>
                <AppText size="small" tone="muted" numberOfLines={1} auto>
                  {/* the team's role line in place of the room's last message (wave 2 item 3) */}
                  {working ? t('groups.working') : roleLine(item) || tn('groups.members', item.botIds.length)}
                </AppText>
              </View>
            </Pressable>
          );
        }}
      />
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: 10, borderRadius: radius.card, minHeight: 72 },
  faces: { flexDirection: 'row', alignItems: 'center', minWidth: 72 },
  face: {},
}));
