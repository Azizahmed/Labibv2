/**
 * Home (AppuBot screen-01 pattern in Labib's palette): top-end circular action bar (Approvals, My Tasks, Computer,
 * Settings, New agent), centered pinned agents hero (a leader wears its star), unified Agents + Groups roster below, and a
 * floating bottom dock (Connect apps + Search pill).
 */
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from 'react-native';
import type { Bot, Group } from '@appubot/protocol';
import { botWaits, type RosterRow } from '@appubot/chat-core';
import { placeWords } from '@labib/outward';
import { activeComputer } from '../../src/core/computers';
import { activityOf, listNows } from '../../src/core/doing';
import { isConnected } from '../../src/core/conn';
import { cloudAddress } from '../../src/core/route';
import { buildHomeRoster, type HomeListItem } from '../../src/core/rosterHome';
import { hasRoster, shownManager, shownRoster } from '../../src/core/rosterKept';
import { previewLine } from '../../src/core/chatView';
import { teamFaces } from '../../src/core/leaderStar';
import { dayKey, dueNowCount } from '../../src/core/tasks';
import { roleLine } from '../../src/core/team';
import { refresh } from '../../src/platform/app';
import { haptics } from '../../src/platform/haptics';
import { BotActionsSheet } from '../../src/ui/BotActionsSheet';
import { BotFace, useLeaderWords } from '../../src/ui/BotFace';
import { ComputersSheet } from '../../src/ui/ComputersSheet';
import { useNows } from '../../src/ui/doing';
import { useApp, useQuietConn, useWords } from '../../src/ui/hooks';
import { Icon } from '../../src/ui/Icon';
import { AppText, Button, CircleButton, Dot, Empty, KeyboardFrame, Screen, SearchPill } from '../../src/ui/kit';
import { NewAgentSheet } from '../../src/ui/NewAgentSheet';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { agoText } from '../../src/ui/team';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';
import { WorkspaceSheet } from '../../src/ui/WorkspaceSheet';

export default function Home() {
  const router = useRouter();
  const words = useWords();
  const { t, tn, lang } = words;
  const leaderWords = useLeaderWords();
  const { c } = useTheme();
  const s = useStyles();

  // until the computer answers: its agents as last seen here (core/rosterKept.ts), dimmed
  const bots = useApp((m) => shownRoster(m).bots);
  const threads = useApp((m) => shownRoster(m).threads);
  const groups = useApp((m) => shownRoster(m).groups);
  const unread = useApp((m) => m.data.unread);
  const pending = useApp((m) => m.data.pending);
  const outward = useApp((m) => m.data.outward);
  const managerId = useApp(shownManager);
  const hydrated = useApp((m) => m.data.hydrated);
  const known = useApp(hasRoster);
  const conn = useApp((m) => m.conn);
  const computers = useApp((m) => m.computers);
  const tasks = useApp((m) => m.tasks);

  const connected = isConnected(conn);
  const { dimRoster: dimmed } = useQuietConn();
  const coming = conn.phase === 'finding' || conn.phase === 'connecting' || conn.phase === 'reconnecting';
  const current = activeComputer(computers);
  const isCloud = !!current && !!cloudAddress(current);
  const due = dueNowCount(tasks.items, dayKey(new Date()));
  const waiting = pending.length;

  const [query, setQuery] = useState('');
  const [pulling, setPulling] = useState(false);
  const [computersOpen, setComputersOpen] = useState(false);
  const [workspacesOpen, setWorkspacesOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [held, setHeld] = useState<Bot | null>(null);

  const waitingThreads = useMemo(() => new Set(pending.map((p) => p.threadId)), [pending]);
  const { pinned, items } = useMemo(
    () => buildHomeRoster({ bots, threads, groups, unread, waiting: waitingThreads, managerId, query }),
    [bots, threads, groups, unread, waitingThreads, managerId, query],
  );

  // what an agent does now isn't known until connected
  const nows = useNows((m) => (connected ? listNows(m.data, [...pinned, ...items.flatMap((it) => (it.kind === 'bot' ? [it.row] : []))], groups) : {}));

  const onRefresh = async () => {
    setPulling(true);
    haptics.tick();
    await refresh().finally(() => setPulling(false));
  };

  const openBot = (r: RosterRow) => {
    haptics.tick();
    const tid = r.latest?.id ?? r.chat?.id;
    router.push(tid ? { pathname: '/bot/[id]', params: { id: r.bot.id, thread: tid } } : { pathname: '/bot/[id]', params: { id: r.bot.id } });
  };

  const openGroup = (g: Group) => {
    haptics.tick();
    router.push({ pathname: '/group/[id]', params: { id: g.id } });
  };

  const deviceIcon = isCloud ? 'cloud' : 'laptop';

  const renderPinnedTile = (r: RosterRow) => {
    const needs = connected && r.presence === 'needs-you';
    const now = nows[r.bot.id];
    const word = now ? t(`state.${now.doing}`) : '';
    return (
      <Pressable
        key={r.bot.id}
        accessibilityRole="button"
        accessibilityLabel={`${[r.bot.name, leaderWords(r.bot), word].filter(Boolean).join('. ')}${r.unread ? `. ${t('bots.status.unread')}` : ''}`}
        onPress={() => openBot(r)}
        onLongPress={hydrated ? () => { haptics.press(); setHeld(r.bot); } : undefined}
        style={({ pressed }) => [s.pinTile, pressed && { opacity: 0.75 }]}
      >
        <View style={s.pinAvatarWrap}>
          <BotFace bot={r.bot} size={72} dimmed={dimmed} activity={{ ...activityOf(now?.doing), unread: r.unread }} />
          {needs ? <View style={s.pinDot}><Dot tone="attention" size={11} /></View> : r.unread ? <View style={s.pinDot}><Dot tone="unread" size={11} /></View> : null}
        </View>
        <AppText weight="medium" numberOfLines={1} auto style={{ textAlign: 'center', maxWidth: '100%' }}>{r.bot.name}</AppText>
        {/* its line is always there, so nothing below moves when it starts to work */}
        <AppText size="note" tone="muted" numberOfLines={1} style={{ textAlign: 'center' }}>{word || '\u00a0'}</AppText>
      </Pressable>
    );
  };

  const renderItem = ({ item }: { item: HomeListItem }) => {
    if (item.kind === 'group') {
      const g = item.group;
      const working = connected && g.working.length > 0;
      const asks = g.botIds.some((b) => nows[`${g.id}:${b}`]?.doing === 'waiting');
      const subtitle = asks ? t('state.waiting') : working ? t('groups.working') : item.preview || tn('groups.members', g.botIds.length);
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${g.name}. ${subtitle}`}
          onPress={() => openGroup(g)}
          style={({ pressed }) => [s.row, pressed && { backgroundColor: c.surface2 }]}
        >
          <View style={s.groupFaces}>
            {teamFaces(g, bots).map(({ bot: b, leader }, i) => {
              const now = nows[`${g.id}:${b.id}`];
              return (
                // a face showing what it does comes to the front, or the next one would cover its mark
                <View key={b.id} style={[i > 0 && { marginStart: -14 }, now && { zIndex: 1 }]}>
                  <BotFace bot={b} size={32} dimmed={dimmed} leader={leader} starEnd activity={activityOf(now?.doing)} />
                </View>
              );
            })}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={s.rowTop}>
              <AppText weight="semibold" numberOfLines={1} auto style={{ flexShrink: 1 }}>{g.name}</AppText>
              <View style={{ flex: 1 }} />
              <AppText size="note" tone="faint">{agoText(item.at, words)}</AppText>
            </View>
            <AppText size="small" tone="muted" numberOfLines={1} auto>{subtitle}</AppText>
          </View>
        </Pressable>
      );
    }

    const r = item.row;
    const needs = connected && r.presence === 'needs-you';
    const now = nows[r.bot.id];
    const line = botWaits(threads, r.bot.id) && !needs ? placeWords(lang).short
      : now ? t(`state.${now.doing}`)
      : previewLine(item.preview, lang, (r.latest ?? r.chat)?.status === 'error') || roleLine(r.bot) || t('home.sayHi');
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${[r.bot.name, leaderWords(r.bot), line].filter(Boolean).join('. ')}${r.unread ? `. ${t('bots.status.unread')}` : ''}`}
        onPress={() => openBot(r)}
        onLongPress={hydrated ? () => { haptics.press(); setHeld(r.bot); } : undefined}
        style={({ pressed }) => [s.row, pressed && { backgroundColor: c.surface2 }]}
      >
        <BotFace bot={r.bot} size={52} dimmed={dimmed} activity={{ ...activityOf(now?.doing), unread: r.unread }} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={s.rowTop}>
            <AppText weight="semibold" numberOfLines={1} auto style={{ flexShrink: 1 }}>{r.bot.name}</AppText>
            <View style={{ flex: 1 }} />
            {needs ? <Dot tone="attention" size={9} /> : r.unread ? <Dot tone="unread" size={9} /> : null}
            <AppText size="note" tone={r.unread ? 'accentStrong' : 'faint'}>{agoText(item.at, words)}</AppText>
          </View>
          <AppText size="small" tone={r.unread ? 'fg2' : 'muted'} weight={r.unread ? 'medium' : 'regular'} numberOfLines={1} auto>
            {line}
          </AppText>
        </View>
      </Pressable>
    );
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardFrame>
        <View style={s.topBar}>
          <View style={{ flex: 1 }} />
          {waiting > 0 ? (
            <CircleButton icon="approvals" label={t('tabs.approvals')} onPress={() => router.push('/approvals')} badge={waiting} />
          ) : null}
          <CircleButton icon="tasks" label={t('tasks.tab')} onPress={() => router.push('/tasks')} badge={due > 0 ? due : undefined} />
          <CircleButton
            icon={deviceIcon}
            label={t('computers.title')}
            onPress={() => setComputersOpen(true)}
          />
          <CircleButton icon="gear" label={t('tabs.settings')} onPress={() => router.push('/settings')} />
          <CircleButton icon="plus" label={t('newAgent.title')} onPress={() => setNewOpen(true)} />
        </View>

        <StatusStrip />

        {waiting > 0 || outward.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('tabs.approvals')}
            onPress={() => { haptics.tick(); router.push('/approvals'); }}
            style={({ pressed }) => [s.urgentBanner, pressed && { opacity: 0.8 }]}
          >
            <Icon name="approvals" size={18} color={c.warning} />
            <AppText size="small" weight="semibold" tone="fg" style={{ flex: 1 }}>
              {waiting > 0 ? tn('approvals.waiting', waiting) : t('tabs.approvals')}
            </AppText>
            <Icon name={words.rtl ? 'chevron-left' : 'chevron-right'} size={16} color={c.muted} />
          </Pressable>
        ) : null}

        {!known ? (
          <View style={s.center}>{coming ? <ActivityIndicator color={c.muted} /> : null}</View>
        ) : (
          <FlatList showsVerticalScrollIndicator={false}
            data={items}
            keyExtractor={(it) => (it.kind === 'bot' ? `b:${it.row.bot.id}` : `g:${it.group.id}`)}
            contentContainerStyle={s.listContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { void onRefresh(); }} colors={[c.accent]} tintColor={c.accent} progressBackgroundColor={c.raised} />}
            ListHeaderComponent={!query.trim() && pinned.length > 0 ? (
              <View style={s.pinnedGrid}>
                {pinned.map(renderPinnedTile)}
              </View>
            ) : undefined}
            ListEmptyComponent={pinned.length === 0 ? (
              <Empty icon="bots" title={query.trim() ? t('plugins.none') : t('team.empty.title')} body={query.trim() ? undefined : t('team.empty.body')}>
                {!query.trim() ? <Button label={t('newAgent.title')} icon="plus" onPress={() => setNewOpen(true)} /> : null}
              </Empty>
            ) : undefined}
            renderItem={renderItem}
          />
        )}

        <View style={s.bottomDock}>
          <CircleButton
            icon="apps-plus"
            label={t('plugins.title')}
            onPress={() => router.push({ pathname: '/plugins/[id]', params: { id: bots[0]?.id ?? 'all' } })}
            size={48}
          />
          <SearchPill
            value={query}
            onChangeText={setQuery}
            placeholder={t('home.search')}
            style={{ flex: 1 }}
          />
        </View>
      </KeyboardFrame>

      <ComputersSheet
        open={computersOpen}
        onClose={() => setComputersOpen(false)}
        onOpenWorkspaces={() => setWorkspacesOpen(true)}
      />
      <WorkspaceSheet open={workspacesOpen} onClose={() => setWorkspacesOpen(false)} />
      <NewAgentSheet open={newOpen} onClose={() => setNewOpen(false)} />
      <BotActionsSheet bot={held} onClose={() => setHeld(null)} onSettings={(id) => router.push({ pathname: '/bot-settings/[id]', params: { id } })} />
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  topBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md,
  },
  urgentBanner: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    marginHorizontal: space.lg, marginBottom: space.sm, paddingHorizontal: space.md, paddingVertical: 10,
    borderRadius: radius.controlLg, backgroundColor: t.c.warningSoft,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { paddingBottom: space.lg, flexGrow: 1 },
  pinnedGrid: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 28,
    paddingHorizontal: space.xl, paddingTop: space.md, paddingBottom: space.sm,
  },
  pinTile: { alignItems: 'center', gap: space.sm, width: 92 },
  pinAvatarWrap: { position: 'relative', width: 72, height: 72 },
  pinDot: {
    position: 'absolute', bottom: -1, end: -2, width: 15, height: 15, borderRadius: 7.5,
    backgroundColor: t.c.bg, alignItems: 'center', justifyContent: 'center',
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingHorizontal: space.lg, paddingVertical: 12, minHeight: 74,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  groupFaces: { flexDirection: 'row', alignItems: 'center', width: 52, justifyContent: 'center' },
  bottomDock: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.sm,
  },
}));
