/**
 * The Meetings side of the Tasks tab («الاجتماعات»): live meeting banner when one is active, search, Start button,
 * Pull from Zoom/Teams action, and saved meetings list (newest first). Tap a row to open app/meeting/[id].
 */
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, View } from 'react-native';
import type { MeetingMode, MeetingSummary } from '@appubot/protocol';
import { isConnected } from '../core/conn';
import { shortDate } from '../core/i18n';
import { formatMeetingClock, meetingTitle } from '../core/meetings';
import { shownRoster } from '../core/rosterKept';
import { loadMeetings, pullPhoneComposioMeetings } from '../platform/app';
import { liveMeetingStore } from '../platform/meetings';
import { BotFace } from './BotFace';
import { useApp, useWords } from './hooks';
import { AppText, Button, Dot, Empty, Field, Pill } from './kit';
import { makeStyles, radius, space, useTheme } from './theme';

const MODE_KEY: Record<MeetingMode, 'meetings.mode.inPerson' | 'meetings.mode.online' | 'meetings.mode.screen' | 'meetings.mode.composio'> = {
  'in-person': 'meetings.mode.inPerson',
  online: 'meetings.mode.online',
  screen: 'meetings.mode.screen',
  composio: 'meetings.mode.composio',
};

export function MeetingsList() {
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const router = useRouter();
  const meetings = useApp((m) => m.meetings);
  const bots = useApp((m) => shownRoster(m).bots);
  const connected = useApp((m) => isConnected(m.conn));
  const live = useSyncExternalStore(liveMeetingStore.subscribe, liveMeetingStore.get, liveMeetingStore.get);
  const [query, setQuery] = useState(meetings.query);
  const [pulling, setPulling] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { if (!meetings.opened || connected) void loadMeetings(query); }, [meetings.opened, connected]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const shownItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || connected) return meetings.items;
    return meetings.items.filter((x) =>
      x.title.toLowerCase().includes(q)
      || x.preview.toLowerCase().includes(q),
    );
  }, [meetings.items, query, connected]);

  const search = (q: string) => {
    setQuery(q);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void loadMeetings(q), 250);
  };

  const pullComposio = () => {
    const bot = bots[0];
    if (!bot) {
      Alert.alert(t('meetings.title'), t('meetings.live.noBot'));
      return;
    }
    void pullPhoneComposioMeetings(bot.id, lang);
    Alert.alert(t('meetings.detail.pullComposio'), t('meetings.detail.pullSent', { bot: bot.name }));
  };

  if (meetings.unavailable) {
    return <Empty icon="video" title={t('meetings.title')} body={t('meetings.unavailable')} />;
  }

  const row = ({ item }: { item: MeetingSummary }) => {
    const bot = item.botId ? bots.find((b) => b.id === item.botId) : undefined;
    const isLive = live?.meetingId === item.id || item.status === 'live';
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push(isLive && live?.meetingId === item.id ? '/meeting/live' : { pathname: '/meeting/[id]', params: { id: item.id } })}
        style={({ pressed }) => [s.row, pressed && { backgroundColor: c.surface2 }]}
      >
        <View style={{ flex: 1, gap: 4 }}>
          <View style={s.titleLine}>
            {isLive ? <Dot tone="danger" size={8} /> : null}
            <AppText auto own weight="semibold" numberOfLines={1} style={{ flex: 1 }}>
              {meetingTitle(item, t('meetings.untitled'))}
            </AppText>
            <AppText size="note" tone="muted">{formatMeetingClock(item.durationMs)}</AppText>
          </View>
          {item.preview ? (
            <AppText auto own size="small" tone="muted" numberOfLines={2}>{item.preview}</AppText>
          ) : null}
          <View style={s.meta}>
            <Pill tone={isLive ? 'danger' : 'muted'} label={t(MODE_KEY[item.mode])} />
            <AppText size="note" tone="muted">{shortDate(item.startedAt, lang)}</AppText>
            {bot ? (
              <View style={s.by}>
                <BotFace bot={bot} size={16} />
                <AppText size="note" tone="muted" numberOfLines={1}>{t('meetings.detail.byBot', { bot: bot.name })}</AppText>
              </View>
            ) : null}
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <FlatList
      showsVerticalScrollIndicator={false}
      data={shownItems}
      keyExtractor={(x) => x.id}
      renderItem={row}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: space.xl, flexGrow: 1 }}
      refreshControl={(
        <RefreshControl
          refreshing={pulling}
          onRefresh={() => { setPulling(true); void loadMeetings().finally(() => setPulling(false)); }}
          colors={[c.accent]}
          tintColor={c.accent}
          progressBackgroundColor={c.raised}
        />
      )}
      ListHeaderComponent={(
        <View style={s.header}>
          {live ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('meetings.live.backToLive')}
              onPress={() => router.push('/meeting/live')}
              style={({ pressed }) => [s.liveBanner, { backgroundColor: c.dangerSoft, borderColor: c.danger }, pressed && { opacity: 0.85 }]}
            >
              <Dot tone="danger" size={9} />
              <View style={{ flex: 1, gap: 1 }}>
                <AppText weight="semibold" numberOfLines={1}>{live.title || t('meetings.untitled')}</AppText>
                <AppText size="note" style={{ color: c.danger }}>{t('meetings.live.backToLive')}</AppText>
              </View>
              <AppText size="small" weight="semibold" style={{ color: c.danger }}>{formatMeetingClock(live.elapsedMs)}</AppText>
            </Pressable>
          ) : null}
          <View style={s.head}>
            <Field
              value={query}
              onChangeText={search}
              placeholder={t('meetings.search')}
              accessibilityLabel={t('meetings.search')}
              returnKeyType="search"
              style={{ flex: 1 }}
            />
            <Button label={t('meetings.start')} icon="video" size="sm" onPress={() => router.push('/meeting/live')} />
          </View>
          <View style={s.subRow}>
            <Button variant="secondary" size="sm" label={t('meetings.detail.pullComposio')} onPress={pullComposio} />
          </View>
        </View>
      )}
      ListEmptyComponent={!meetings.loaded
        ? <AppText tone="muted" style={{ paddingHorizontal: space.lg }}>{t('meetings.loading')}</AppText>
        : query.trim()
          ? <AppText tone="muted" style={{ paddingHorizontal: space.lg }}>{t('meetings.noMatch')}</AppText>
          : <Empty icon="video" title={t('meetings.empty.title')} body={t('meetings.empty.body')} />}
    />
  );
}

const useStyles = makeStyles((th) => ({
  header: { gap: space.sm, paddingBottom: space.sm },
  liveBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginHorizontal: space.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
    borderRadius: radius.card,
    borderWidth: 1,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg },
  subRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: 12,
    borderBottomWidth: 0.5,
    borderBottomColor: th.c.hairline,
  },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  by: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
}));
