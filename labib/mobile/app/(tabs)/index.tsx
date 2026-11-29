/**
 * The bots, as the desktop's sidebar lists them: each bot's face (a blue dot for a reply not read yet, an amber one
 * when it needs the person), its name, and its latest words or what it is doing. Pull down to refresh.
 */
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from 'react-native';
import { buildRoster, type BotPresence, type RosterRow } from '@appubot/chat-core';
import { shownPreview, stripMarkdown } from '@appubot/protocol';
import { isConnected } from '../../src/core/conn';
import { refresh } from '../../src/platform/app';
import { haptics } from '../../src/platform/haptics';
import { BotFace } from '../../src/ui/BotFace';
import { useApp, useWords } from '../../src/ui/hooks';
import { ComputerPill } from '../../src/ui/ComputerPill';
import { AppText, Button, Dot, Empty, Header, Pill, Screen } from '../../src/ui/kit';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';

export default function Bots() {
  const router = useRouter();
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const bots = useApp((m) => m.data.bots);
  const threads = useApp((m) => m.data.threads);
  const unread = useApp((m) => m.data.unread);
  const pending = useApp((m) => m.data.pending);
  const hydrated = useApp((m) => m.data.hydrated);
  const connected = useApp((m) => isConnected(m.conn));
  // still on its way (not when the computer can't be reached: the strip above says so, and why)
  const coming = useApp((m) => m.conn.phase === 'finding' || m.conn.phase === 'connecting' || m.conn.phase === 'reconnecting');
  const [pulling, setPulling] = useState(false);

  const rows = useMemo(
    () => buildRoster(bots, threads, { unread, waiting: new Set(pending.map((p) => p.threadId)) }),
    [bots, threads, unread, pending],
  );

  const line = (r: RosterRow, presence: BotPresence): string => {
    const last = shownPreview(r.latest?.lastMessagePreview);
    if (presence === 'working' && !last) return t('bots.working');
    // needing the person shows as the pill beside the name; the line keeps the latest words
    return (last ? stripMarkdown(last) : presence === 'needs-you' ? t('bots.needsYou') : r.bot.job) || t('bots.sayHi');
  };

  const onRefresh = async () => {
    setPulling(true);
    haptics.tick();
    await refresh().finally(() => setPulling(false));
  };

  return (
    <Screen>
      <Header title={t('tabs.bots')} />
      <View style={{ paddingHorizontal: space.lg, marginTop: -space.sm, marginBottom: space.sm, flexDirection: 'row' }}><ComputerPill /></View>
      <StatusStrip />
      {!hydrated ? (
        <View style={s.center}>{coming ? <ActivityIndicator color={c.muted} /> : null}</View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.bot.id}
          contentContainerStyle={{ paddingHorizontal: space.sm, paddingBottom: space.xl, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { void onRefresh(); }} colors={[c.accent]} tintColor={c.accent} progressBackgroundColor={c.raised} />}
          ListEmptyComponent={(
            <Empty icon="bots" title={t('bots.empty.title')} body={t('bots.empty.body')}>
              {connected ? <Button variant="secondary" icon="refresh" label={t('common.retry')} onPress={() => { void onRefresh(); }} /> : null}
            </Empty>
          )}
          renderItem={({ item }) => {
            const needs = item.presence === 'needs-you';
            const working = item.presence === 'working';
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.bot.name}. ${line(item, item.presence)}${item.unread ? `. ${t('bots.status.unread')}` : ''}`}
                onPress={() => { haptics.tick(); router.push({ pathname: '/bot/[id]', params: { id: item.bot.id } }); }}
                style={({ pressed }) => [s.row, pressed && { backgroundColor: c.surface2 }]}
              >
                <View>
                  <BotFace bot={item.bot} size={50} activity={{ turn: working ? 'thinking' : null, waiting: needs, unread: item.unread }} />
                  {item.unread ? <View style={[s.badge, s.badgeTop]}><Dot tone="unread" size={10} /></View> : null}
                  {needs ? <View style={[s.badge, s.badgeBottom]}><Dot tone="attention" size={10} /></View> : null}
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    <AppText weight="semibold" numberOfLines={1} auto style={{ flexShrink: 1 }}>{item.bot.name}</AppText>
                    {needs ? <Pill tone="warning" label={t('bots.status.needsYou')} /> : working ? <ActivityIndicator size="small" color={c.muted} style={{ transform: [{ scale: 0.75 }] }} /> : null}
                  </View>
                  <AppText size="small" tone={item.unread ? 'fg2' : 'muted'} weight={item.unread ? 'medium' : 'regular'} numberOfLines={1} auto>{line(item, item.presence)}</AppText>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: 10, borderRadius: radius.card, minHeight: 72 },
  badge: { position: 'absolute', width: 14, height: 14, borderRadius: 7, backgroundColor: t.c.bg, alignItems: 'center', justifyContent: 'center' },
  badgeTop: { top: -1, end: -1 },
  badgeBottom: { bottom: -1, end: -1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
}));
