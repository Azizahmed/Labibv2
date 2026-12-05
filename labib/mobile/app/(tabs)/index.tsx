/**
 * Threads: every bot's threads in one list, the latest first, where the person gives work, watches it and approves it
 * (getstream.io/blog/build-grok-bot's Threads list, on Labib's own threads). Each row is the bot's face (a blue dot for
 * a reply not read yet, an amber one when it needs the person), its name and when, the thread's name and its latest
 * words. Pull down to refresh; + starts a new thread with a teammate. A long press on a row gives its bot's actions (its
 * settings, and Copy to… another workspace: BotActionsSheet).
 */
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from 'react-native';
import type { Bot } from '@appubot/protocol';
import { isConnected } from '../../src/core/conn';
import { threadRows, type ThreadRow } from '../../src/core/team';
import { refresh } from '../../src/platform/app';
import { haptics } from '../../src/platform/haptics';
import { startThread } from '../../src/platform/team';
import { BotActionsSheet } from '../../src/ui/BotActionsSheet';
import { BotFace } from '../../src/ui/BotFace';
import { ComputerPill } from '../../src/ui/ComputerPill';
import { WorkspaceBar } from '../../src/ui/WorkspacePill';
import { useApp, useWords } from '../../src/ui/hooks';
import { AppText, Button, Dot, Empty, Header, IconButton, Pill, Screen } from '../../src/ui/kit';
import { Sheet } from '../../src/ui/Sheet';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { agoText } from '../../src/ui/team';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';
import { LabibAgentBadge } from '../../src/ui/LabibAgentBadge';

export default function Threads() {
  const router = useRouter();
  const words = useWords();
  const { t } = words;
  const { c } = useTheme();
  const s = useStyles();
  const bots = useApp((m) => m.data.bots);
  const threads = useApp((m) => m.data.threads);
  const unread = useApp((m) => m.data.unread);
  const pending = useApp((m) => m.data.pending);
  const hydrated = useApp((m) => m.data.hydrated);
  const connected = useApp((m) => isConnected(m.conn));
  const coming = useApp((m) => m.conn.phase === 'finding' || m.conn.phase === 'connecting' || m.conn.phase === 'reconnecting');
  const [pulling, setPulling] = useState(false);
  const [picking, setPicking] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [held, setHeld] = useState<Bot | null>(null);

  const rows = useMemo(() => threadRows(threads, bots, { unread, waiting: new Set(pending.map((p) => p.threadId)) }), [threads, bots, unread, pending]);

  const onRefresh = async () => {
    setPulling(true);
    haptics.tick();
    await refresh().finally(() => setPulling(false));
  };

  const open = (r: ThreadRow) => {
    haptics.tick();
    router.push({ pathname: '/bot/[id]', params: { id: r.bot.id, thread: r.thread.id } });
  };

  const start = async (botId: string) => {
    setStarting(botId);
    setFailed(false);
    try {
      const id = await startThread(botId);
      setPicking(false);
      router.push({ pathname: '/bot/[id]', params: { id: botId, thread: id } });
    } catch {
      setFailed(true);
    } finally {
      setStarting(null);
    }
  };

  return (
    <Screen>
      <Header
        title={t('tabs.threads')}
        trailing={hydrated && bots.length ? <IconButton icon="plus" label={t('threads.new')} onPress={() => { haptics.tick(); setFailed(false); setPicking(true); }} disabled={!connected} /> : undefined}
      />
      <WorkspaceBar leading={<ComputerPill />} />
      <StatusStrip />
      {!hydrated ? (
        <View style={s.center}>{coming ? <ActivityIndicator color={c.muted} /> : null}</View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.thread.id}
          contentContainerStyle={{ paddingHorizontal: space.sm, paddingBottom: space.xl, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { void onRefresh(); }} colors={[c.accent]} tintColor={c.accent} progressBackgroundColor={c.raised} />}
          ListEmptyComponent={(
            <Empty icon="threads" title={t('threads.empty.title')} body={t('threads.empty.body')}>
              <Button variant="secondary" icon="grid" label={t('threads.openTeam')} onPress={() => router.navigate('/team')} />
            </Empty>
          )}
          renderItem={({ item }) => {
            const needs = item.presence === 'needs-you';
            const working = item.presence === 'working';
            const line = item.preview || (working ? t('bots.working') : needs ? t('bots.needsYou') : '');
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.bot.name}. ${item.title ? `${item.title}. ` : ''}${line}${item.unread ? `. ${t('bots.status.unread')}` : ''}`}
                onPress={() => open(item)}
                onLongPress={() => { haptics.press(); setHeld(item.bot); }}
                style={({ pressed }) => [s.row, pressed && { backgroundColor: c.surface2 }]}
              >
                <View>
                  <BotFace bot={item.bot} size={48} activity={{ turn: working ? 'thinking' : null, waiting: needs, unread: item.unread }} />
                  {item.unread ? <View style={[s.badge, s.badgeTop]}><Dot tone="unread" size={10} /></View> : null}
                  {needs ? <View style={[s.badge, s.badgeBottom]}><Dot tone="attention" size={10} /></View> : null}
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    <AppText weight="semibold" numberOfLines={1} auto style={{ flexShrink: 1 }}>{item.bot.name}</AppText>
                    <LabibAgentBadge botId={item.bot.id} />
                    {item.thread.source === 'channel' ? <Pill tone="muted" label={t('threads.telegram')} /> : null}
                    {needs ? <Pill tone="warning" label={t('bots.status.needsYou')} /> : working ? <ActivityIndicator size="small" color={c.muted} style={{ transform: [{ scale: 0.75 }] }} /> : null}
                    <View style={{ flex: 1 }} />
                    <AppText size="note" tone={item.unread ? 'accentStrong' : 'faint'}>{agoText(item.at, words)}</AppText>
                  </View>
                  {item.title ? <AppText size="small" weight="medium" tone="fg2" numberOfLines={1} auto>{item.title}</AppText> : null}
                  <AppText size="small" tone={item.unread ? 'fg2' : 'muted'} weight={item.unread ? 'medium' : 'regular'} numberOfLines={item.title ? 1 : 2} auto>{line}</AppText>
                </View>
              </Pressable>
            );
          }}
        />
      )}
      <Sheet open={picking} onClose={() => setPicking(false)} title={t('threads.new.title')}>
        {bots.map((b) => (
          <Pressable key={b.id} accessibilityRole="button" accessibilityLabel={b.name} onPress={() => { haptics.tick(); void start(b.id); }} disabled={!!starting} style={({ pressed }) => [s.pick, pressed && { backgroundColor: c.surface2 }]}>
            <BotFace bot={b} size={40} />
            <View style={{ flex: 1 }}>
              <AppText weight="semibold" auto numberOfLines={1}>{b.name}</AppText>
              {b.job ? <AppText size="small" tone="muted" auto numberOfLines={1}>{b.job}</AppText> : null}
            </View>
            {starting === b.id ? <ActivityIndicator color={c.muted} /> : null}
          </Pressable>
        ))}
        {failed ? <AppText size="small" tone="danger">{t('threads.new.failed')}</AppText> : null}
      </Sheet>
      <BotActionsSheet bot={held} onClose={() => setHeld(null)} onSettings={(id) => router.push({ pathname: '/bot-settings/[id]', params: { id } })} />
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: 10, borderRadius: radius.card, minHeight: 72 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm, paddingVertical: space.sm, borderRadius: radius.card, minHeight: 56 },
  badge: { position: 'absolute', width: 14, height: 14, borderRadius: 7, backgroundColor: t.c.bg, alignItems: 'center', justifyContent: 'center' },
  badgeTop: { top: -1, end: -1 },
  badgeBottom: { bottom: -1, end: -1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
}));
