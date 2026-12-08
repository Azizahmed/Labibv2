/**
 * A bot's settings and plugins (getstream.io/blog/build-grok-bot's bot settings): its face and job; how it runs (its
 * approval level); its plugins (the catalogue's skills on it, the apps connected on the computer, each on or off for
 * it) and the marketplace; its routines (taught from a message, or scheduled on the computer); Share agent (a link
 * anyone with Labib adds it from, app/agent/share); a new thread. A phone paired to view only sees it all and changes
 * nothing.
 */
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import type { AppConnection, Routine, Skill } from '@appubot/protocol';
import { levelOf, pluginsOf, routineRows, scheduleWords, type Level } from '../../src/core/team';
import { isConnected } from '../../src/core/conn';
import { haptics } from '../../src/platform/haptics';
import { bundledCatalogue } from '../../src/platform/catalogue';
import {
  appsView, botRoutines, botSkills, canChange, removeSkill, runRoutine, setAppOn, setLevel, setRoutineOn, startThread, type AppsView,
} from '../../src/platform/team';
import { BotFace } from '../../src/ui/BotFace';
import { useApp, useWords } from '../../src/ui/hooks';
import { Icon } from '../../src/ui/Icon';
import { AppText, Header, Row, Screen, Section, Switch } from '../../src/ui/kit';
import { LevelChoice, LevelWarning } from '../../src/ui/team';
import { makeStyles, space, useTheme } from '../../src/ui/theme';
import { LabibAgentBadge } from '../../src/ui/LabibAgentBadge';

export default function BotSettings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const bot = useApp((m) => m.data.bots.find((b) => b.id === id));
  const connected = useApp((m) => isConnected(m.conn));
  const allowed = useApp(canChange);
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [apps, setApps] = useState<AppsView>({ status: null, connections: [] });
  const [busyLevel, setBusyLevel] = useState<Level | null>(null);
  const [failed, setFailed] = useState(false);
  const [ran, setRan] = useState<string | null>(null);
  const catalogue = useMemo(() => bundledCatalogue(), []);

  const load = useCallback(async () => {
    if (!id || !connected) return;
    const [sk, rs, ap] = await Promise.all([botSkills(id).catch(() => null), botRoutines().catch(() => [] as Routine[]), appsView()]);
    if (sk) setSkills(sk);
    setRoutines(rs);
    setApps(ap);
  }, [id, connected]);
  // read again each time the screen comes back (from the marketplace, or after a routine was taught)
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const act = async (f: () => Promise<void>) => {
    setFailed(false);
    try { await f(); } catch { setFailed(true); haptics.error(); }
    await load();
  };

  if (!bot) return <Screen><Header back title={t('bot.settings')} /></Screen>;

  const level = levelOf(bot);
  const plugins = skills ? pluginsOf(catalogue, lang, skills) : [];
  const rows = skills ? routineRows(bot.id, skills, routines) : [];
  const dayNames = t('schedule.dayNames').split(',');
  const sched = { hourly: t('schedule.hourly'), daily: t('schedule.daily'), weekdays: t('schedule.weekdays'), days: t('schedule.days'), monthly: t('schedule.monthly'), custom: t('schedule.custom') };
  const appName = (a: AppConnection) => a.alias || a.label || a.slug.replace(/[-_]/g, ' ');
  // one row per app (an app with two accounts is one switch)
  const appSlugs = [...new Map(apps.connections.map((a) => [a.slug, a])).values()];

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title={bot.name} subtitle={t('bot.settings')} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.xl }}>
        <View style={s.head}>
          <BotFace bot={bot} size={76} />
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <AppText weight="bold" size="heading" auto numberOfLines={1} style={{ flexShrink: 1 }}>{bot.name}</AppText>
              <LabibAgentBadge botId={bot.id} size={18} />
            </View>
            {bot.job ? <AppText tone="muted" auto numberOfLines={3}>{bot.job}</AppText> : null}
          </View>
        </View>
        {!allowed ? <AppText size="small" tone="muted">{t('bot.limited')}</AppText> : null}
        {failed ? <AppText size="small" tone="danger">{t('bot.saveFailed')}</AppText> : null}

        <View style={{ gap: space.sm }}>
          <AppText size="small" weight="semibold" tone="muted" style={{ paddingHorizontal: space.xs }}>{t('bot.level')}</AppText>
          <LevelChoice
            value={busyLevel ?? level}
            busy={busyLevel}
            disabled={!allowed || !connected || !!busyLevel}
            onChange={(l) => { setBusyLevel(l); void act(() => setLevel(bot, l)).finally(() => setBusyLevel(null)); }}
          />
          <AppText size="note" tone="muted" style={{ paddingHorizontal: space.xs }}>{t('level.desktop')}</AppText>
          <LevelWarning level={busyLevel ?? level} providerId={bot.providerId} />
        </View>

        <Section title={t('bot.plugins')}>
          {skills === null ? <View style={{ padding: space.lg }}><ActivityIndicator color={c.muted} /></View> : null}
          {skills !== null && !plugins.length ? <Row label={t('bot.plugins.none')} /> : null}
          {plugins.map((p) => (
            <Row
              key={p.id}
              icon="puzzle"
              label={p.title}
              value={p.description}
              trailing={allowed ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t('bot.plugins.remove', { name: p.title })} hitSlop={10} onPress={() => { haptics.tick(); void act(() => removeSkill(bot.id, p.id)); }}>
                  <Icon name="x" size={18} color={c.muted} />
                </Pressable>
              ) : undefined}
            />
          ))}
          <Row
            last
            icon="plus"
            label={t('bot.plugins.browse')}
            value={t('bot.plugins.browse.hint')}
            onPress={() => router.push({ pathname: '/plugins/[id]', params: { id: bot.id } })}
            trailing={<Icon name="chevron-right" size={18} color={c.faint} />}
          />
        </Section>

        {appSlugs.length ? (
          <Section title={t('bot.apps')} footer={t('bot.apps.hint')}>
            {appSlugs.map((a, i) => (
              <Row
                key={a.slug}
                last={i === appSlugs.length - 1}
                label={appName(a)}
                trailing={<Switch label={appName(a)} value={!bot.appsOff.includes(a.slug)} disabled={!allowed} onValueChange={(on) => { void act(() => setAppOn(bot, a.slug, on)); }} />}
              />
            ))}
          </Section>
        ) : null}

        <Section title={t('bot.routines')} footer={t('bot.routines.hint')}>
          {!rows.length ? <Row label={t('bot.routines.none')} /> : null}
          {rows.map((r, i) => (
            <Row
              key={r.id}
              last={i === rows.length - 1}
              icon={r.kind === 'taught' ? 'sparkle' : 'clock'}
              label={r.name}
              value={r.kind === 'taught' ? (r.detail ? t('bot.routines.when', { trigger: r.detail }) : undefined) : scheduleWords(r.routine!.schedule, sched, dayNames)}
              trailing={r.kind === 'scheduled' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                  {ran === r.id ? <AppText size="note" tone="success">{t('bot.routines.ran')}</AppText> : allowed ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('bot.routines.runNow')} hitSlop={10} onPress={() => { haptics.press(); void act(() => runRoutine(r.routine!.id)).then(() => setRan(r.id)); }}>
                      <Icon name="play" size={18} color={c.fg2} />
                    </Pressable>
                  ) : null}
                  <Switch label={r.name} value={r.routine!.enabled} disabled={!allowed} onValueChange={(on) => { void act(() => setRoutineOn(r.routine!.id, on)); }} />
                </View>
              ) : allowed ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t('bot.routines.delete', { name: r.name })} hitSlop={10} onPress={() => { haptics.tick(); void act(() => removeSkill(bot.id, r.id.slice('skill:'.length))); }}>
                  <Icon name="trash" size={18} color={c.muted} />
                </Pressable>
              ) : undefined}
            />
          ))}
        </Section>

        {allowed ? (
          <Section>
            <Row
              last
              icon="link"
              label={t('agentShare.row')}
              value={t('agentShare.row.hint')}
              onPress={connected ? () => { haptics.press(); router.push({ pathname: '/agent/share/[id]', params: { id: bot.id } }); } : undefined}
              trailing={<Icon name="chevron-right" size={18} color={c.faint} />}
            />
          </Section>
        ) : null}

        <Section title={t('bot.threads')}>
          <Row
            last
            icon="threads"
            label={t('threads.new')}
            onPress={connected ? () => { void startThread(bot.id).then((thread) => router.push({ pathname: '/bot/[id]', params: { id: bot.id, thread } })).catch(() => setFailed(true)); } : undefined}
            trailing={<Icon name="chevron-right" size={18} color={c.faint} />}
          />
        </Section>
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingTop: space.sm },
}));
