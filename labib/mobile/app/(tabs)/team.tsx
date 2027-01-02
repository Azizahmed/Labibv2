/**
 * Team: the bots as a grid of teammates (getstream.io/blog/build-grok-bot's Team grid): each one's face, name, job and
 * how it runs (its approval level), with a dot for a reply not read and one for a request waiting. A tap opens its
 * chat, the gear its settings, a long press its actions (its settings, and Copy to… another workspace:
 * BotActionsSheet); the last tile hires a bot from Labib's catalogue. The pinned bots sit
 * on top as the computer's sidebar has them: the Office manager first, a short row centred (`teamPinned`).
 */
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { buildRoster, type RosterRow } from '@appubot/chat-core';
import type { Bot } from '@appubot/protocol';
import { BotActionsSheet } from '../../src/ui/BotActionsSheet';
import { isConnected } from '../../src/core/conn';
import { activityOf, listNows } from '../../src/core/doing';
import { hasRoster, shownManager, shownRoster } from '../../src/core/rosterKept';
import { levelOf, roleLine, teamPinned } from '../../src/core/team';
import { haptics } from '../../src/platform/haptics';
import { BotFace, useLeaderWords } from '../../src/ui/BotFace';
import { useNows } from '../../src/ui/doing';
import { useApp, useQuietConn, useWords } from '../../src/ui/hooks';
import { Icon } from '../../src/ui/Icon';
import { AppText, Dot, Header, Screen } from '../../src/ui/kit';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { WorkspaceBar } from '../../src/ui/WorkspacePill';
import { LevelPill } from '../../src/ui/team';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';

type Tile = { kind: 'bot'; row: RosterRow } | { kind: 'hire' };

export default function Team() {
  const router = useRouter();
  const { t, tn } = useWords();
  const leaderWords = useLeaderWords();
  const { c } = useTheme();
  const s = useStyles();
  // until the computer answers: its agents as last seen here (core/rosterKept.ts), dimmed
  const bots = useApp((m) => shownRoster(m).bots);
  const threads = useApp((m) => shownRoster(m).threads);
  const unread = useApp((m) => m.data.unread);
  const pending = useApp((m) => m.data.pending);
  const managerId = useApp(shownManager);
  const hydrated = useApp((m) => m.data.hydrated);
  const known = useApp(hasRoster);
  const connected = useApp((m) => isConnected(m.conn));
  const { dimRoster: dimmed } = useQuietConn();
  const coming = useApp((m) => m.conn.phase === 'finding' || m.conn.phase === 'connecting' || m.conn.phase === 'reconnecting');

  const { pinned, tiles } = useMemo(() => {
    const grid = teamPinned(buildRoster(bots, threads, { unread, waiting: new Set(pending.map((p) => p.threadId)) }), managerId);
    return { pinned: grid.pinned, tiles: [...grid.rest.map((row): Tile => ({ kind: 'bot', row })), { kind: 'hire' } as Tile] };
  }, [bots, threads, unread, pending, managerId]);

  const nows = useNows((m) => (connected ? listNows(m.data, [...pinned.flatMap((r) => r.tiles), ...tiles.flatMap((x) => (x.kind === 'bot' ? [x.row] : []))], []) : {}));

  const settings = (id: string) => { haptics.press(); router.push({ pathname: '/bot-settings/[id]', params: { id } }); };
  const [held, setHeld] = useState<Bot | null>(null);

  const botTile = ({ bot, presence, unread: dot }: RosterRow) => {
    const needs = connected && presence === 'needs-you';
    const now = nows[bot.id];
    const word = now ? t(`state.${now.doing}`) : '';
    return (
      <Pressable
        key={bot.id}
        accessibilityRole="button"
        accessibilityLabel={[bot.name, leaderWords(bot), word || roleLine(bot)].filter(Boolean).join('. ')}
        accessibilityHint={t('team.settings', { name: bot.name })}
        onPress={() => { haptics.tick(); router.push({ pathname: '/bot/[id]', params: { id: bot.id } }); }}
        onLongPress={hydrated ? () => { haptics.press(); setHeld(bot); } : undefined}
        style={({ pressed }) => [s.tile, pressed && { backgroundColor: c.surface2 }]}
      >
        {hydrated ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('team.settings', { name: bot.name })} hitSlop={10} onPress={() => settings(bot.id)} style={s.gear}>
            <Icon name="gear" size={16} color={c.muted} />
          </Pressable>
        ) : null}
        <View>
          <BotFace bot={bot} size={68} dimmed={dimmed} activity={activityOf(now?.doing)} />
          {/* one mark, at the bottom: the top corner is for a leader's star */}
          {needs || dot ? <View style={s.badge}><Dot tone={needs ? 'attention' : 'unread'} size={11} /></View> : null}
        </View>
        <AppText weight="semibold" auto numberOfLines={1} style={{ textAlign: 'center', maxWidth: '100%' }}>{bot.name}</AppText>
        {/* its role line (wave 2 item 3), as the computer's agents list shows it; what it does while it does it */}
        <AppText size="note" tone="muted" auto numberOfLines={2} style={{ textAlign: 'center', minHeight: 32 }}>{word || roleLine(bot)}</AppText>
        <LevelPill level={levelOf(bot)} />
      </Pressable>
    );
  };

  return (
    <Screen>
      <Header back title={t('tabs.team')} subtitle={known ? tn('team.subtitle', bots.length) : undefined} />
      <WorkspaceBar />
      <StatusStrip />
      {!known ? (
        <View style={s.center}>{coming ? <ActivityIndicator color={c.muted} /> : null}</View>
      ) : (
        <FlatList showsVerticalScrollIndicator={false}
          data={tiles}
          numColumns={2}
          keyExtractor={(x) => (x.kind === 'bot' ? x.row.bot.id : 'hire')}
          columnWrapperStyle={{ gap: space.md }}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md }}
          // the pinned bots, the Office manager first: rows of two, a short one centred
          ListHeaderComponent={pinned.length ? (
            <View style={{ gap: space.md }}>
              {pinned.map((row, i) => (
                <View key={i} style={[s.pinnedRow, row.centred && { justifyContent: 'center' }]}>{row.tiles.map(botTile)}</View>
              ))}
            </View>
          ) : undefined}
          renderItem={({ item }) => {
            if (item.kind === 'hire') {
              return (
                <Pressable accessibilityRole="button" accessibilityLabel={t('team.hire')} onPress={() => { haptics.press(); router.push('/hire'); }} style={({ pressed }) => [s.tile, s.hire, pressed && { opacity: 0.7 }]}>
                  <View style={s.plus}><Icon name="plus" size={28} color={c.accentStrong} strokeWidth={2.2} /></View>
                  <AppText weight="semibold" style={{ textAlign: 'center' }}>{t('team.hire')}</AppText>
                  <AppText size="note" tone="muted" style={{ textAlign: 'center' }}>{t('team.hire.hint')}</AppText>
                </Pressable>
              );
            }
            return botTile(item.row);
          }}
        />
      )}
      <BotActionsSheet bot={held} onClose={() => setHeld(null)} onSettings={settings} />
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  tile: {
    flex: 1, maxWidth: '48.5%', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, paddingTop: space.lg, paddingBottom: space.md,
    borderRadius: radius.card, backgroundColor: t.c.raised, borderWidth: 0.5, borderColor: t.c.hairline, minHeight: 196,
  },
  /** a row of pinned tiles, laid out as the grid's own rows are (two across, the same gap) */
  pinnedRow: { flexDirection: 'row', gap: space.md },
  hire: { justifyContent: 'center', backgroundColor: 'transparent', borderStyle: 'dashed', borderWidth: 1.5, borderColor: t.c.border },
  plus: { width: 68, height: 68, borderRadius: 34, backgroundColor: t.c.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: space.xs },
  gear: { position: 'absolute', top: space.sm, end: space.sm, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', bottom: 0, end: 0, width: 15, height: 15, borderRadius: 8, backgroundColor: t.c.raised, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
}));
