/**
 * Agent Details (AppuBot screen-03 pattern): centered hero (88px BotFace, name, role), 3-tab pill switcher
 * (Threads · Computer · Advanced), and under Advanced secondary pill tabs (Details · Skills · Routines · Apps).
 */
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, View } from 'react-native';
import { isDefaultThreadTitle } from '@appubot/chat-core';
import { placeWords } from '@labib/outward';
import { shownPreview, stripMarkdown, type AppConnection, type Routine, type Skill } from '@appubot/protocol';
import { PLAN_MONTHLY_HALALAS, sarPrice } from '@labib/brand';
import { pricingPage } from '../../src/core/about';
import { activeComputer } from '../../src/core/computers';
import { connLabel, isConnected, routeLabel } from '../../src/core/conn';
import { hasCloud, shownName } from '../../src/core/oneLabib';
import { cloudAddress } from '../../src/core/route';
import { shownRoster } from '../../src/core/rosterKept';
import { previewLine } from '../../src/core/chatView';
import { levelOf, pluginsOf, roleLine, routineRows, scheduleWords, type Level } from '../../src/core/team';
import { bundledCatalogue } from '../../src/platform/catalogue';
import { haptics } from '../../src/platform/haptics';
import {
  appsView, botRoutines, botSkills, canChange, removeSkill, runRoutine, setAppOn, setLevel, setRoutineOn, startThread, type AppsView,
} from '../../src/platform/team';
import { BotFace, useLeaderWords } from '../../src/ui/BotFace';
import { useApp, useWords } from '../../src/ui/hooks';
import { Icon } from '../../src/ui/Icon';
import { AppText, Button, Dot, Header, Row, Screen, Section, Switch } from '../../src/ui/kit';
import { Segmented } from '../../src/ui/Segmented';
import { agoText, LevelChoice, LevelWarning } from '../../src/ui/team';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';

type MainTab = 'threads' | 'computer' | 'advanced';
type SubTab = 'details' | 'skills' | 'routines' | 'apps';

export default function BotSettings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const words = useWords();
  const { t, lang, rtl } = words;
  const leaderWords = useLeaderWords();
  const { c } = useTheme();
  const s = useStyles();

  const bot = useApp((m) => shownRoster(m).bots.find((b) => b.id === id));
  const threads = useApp((m) => shownRoster(m).threads);
  const computers = useApp((m) => m.computers);
  const conn = useApp((m) => m.conn);
  const connected = isConnected(conn);
  const allowed = useApp(canChange);

  const [mainTab, setMainTab] = useState<MainTab>('threads');
  const [subTab, setSubTab] = useState<SubTab>('details');
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [apps, setApps] = useState<AppsView>({ status: null, connections: [] });
  const [busyLevel, setBusyLevel] = useState<Level | null>(null);
  const [failed, setFailed] = useState(false);
  const [ran, setRan] = useState<string | null>(null);
  const catalogue = useMemo(() => bundledCatalogue(), []);

  const load = useCallback(async () => {
    if (!id || !connected) return;
    const [sk, rs, ap] = await Promise.all([
      botSkills(id).catch(() => null),
      botRoutines().catch(() => [] as Routine[]),
      appsView(),
    ]);
    if (sk) setSkills(sk);
    setRoutines(rs);
    setApps(ap);
  }, [id, connected]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const act = async (f: () => Promise<void>) => {
    setFailed(false);
    try { await f(); } catch { setFailed(true); haptics.error(); }
    await load();
  };

  const botThreads = useMemo(
    () => (bot ? threads.filter((x) => x.botId === bot.id && x.source !== 'group').sort((a, b) => Math.max(b.updatedAt, b.lastActiveAt ?? 0) - Math.max(a.updatedAt, a.lastActiveAt ?? 0)) : []),
    [threads, bot],
  );

  if (!bot) return <Screen><Header back title={t('bot.settings')} /></Screen>;

  const computer = activeComputer(computers);
  const onCloud = !!computer && !!cloudAddress(computer);
  const starterPrice = sarPrice(PLAN_MONTHLY_HALALAS.starter, 'month').display;
  const connTone = conn.phase === 'connected' ? 'success' : conn.phase === 'offline' || conn.phase === 'unauthorized' || conn.phase === 'incompatible' ? 'danger' : 'attention';

  const level = levelOf(bot);
  const plugins = skills ? pluginsOf(catalogue, lang, skills) : [];
  const rows = skills ? routineRows(bot.id, skills, routines) : [];
  const dayNames = t('schedule.dayNames').split(',');
  const sched = { hourly: t('schedule.hourly'), daily: t('schedule.daily'), weekdays: t('schedule.weekdays'), days: t('schedule.days'), monthly: t('schedule.monthly'), custom: t('schedule.custom') };
  const appName = (a: AppConnection) => a.alias || a.label || a.slug.replace(/[-_]/g, ' ');
  const appSlugs = [...new Map(apps.connections.map((a) => [a.slug, a])).values()];
  const chevron = <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />;

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title="" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.scroll}>
        <View style={s.hero}>
          <BotFace bot={bot} size={88} />
          <AppText weight="bold" size="title" auto numberOfLines={1} style={{ textAlign: 'center', maxWidth: '100%' }} accessibilityLabel={[bot.name, leaderWords(bot)].filter(Boolean).join('. ')}>{bot.name}</AppText>
          {roleLine(bot) || bot.job ? (
            <AppText tone="muted" auto numberOfLines={2} style={{ textAlign: 'center' }}>{roleLine(bot) || bot.job}</AppText>
          ) : null}
        </View>

        <View style={s.tabCenter}>
          <Segmented
            kind="tabs"
            label={t('bot.settings')}
            value={mainTab}
            onChange={setMainTab}
            items={[
              { id: 'threads', label: t('tabs.threads') },
              { id: 'computer', label: t('settings.computer') },
              { id: 'advanced', label: t('bot.tab.advanced') },
            ]}
          />
        </View>

        {!allowed ? <AppText size="small" tone="muted" style={{ textAlign: 'center' }}>{t('bot.limited')}</AppText> : null}
        {failed ? <AppText size="small" tone="danger" style={{ textAlign: 'center' }}>{t('bot.saveFailed')}</AppText> : null}

        {mainTab === 'threads' ? (
          <View style={{ gap: space.md }}>
            {botThreads.length ? (
              <Section>
                {botThreads.map((tr, i) => {
                  const title = isDefaultThreadTitle(tr.title) || tr.title.trim() === bot.name ? '' : tr.title.trim();
                  const preview = tr.place ? placeWords(lang).short : previewLine(stripMarkdown(shownPreview(tr.lastMessagePreview) ?? '').replace(/\s+/g, ' ').trim(), lang, tr.status === 'error');
                  const at = Math.max(tr.updatedAt, tr.lastActiveAt ?? 0);
                  return (
                    <Row
                      key={tr.id}
                      bareIcon
                      icon="threads"
                      label={title || preview || t('threads.new')}
                      value={title && preview ? preview : undefined}
                      trailing={<AppText size="note" tone="faint">{agoText(at, words)}</AppText>}
                      onPress={() => router.push({ pathname: '/bot/[id]', params: { id: bot.id, thread: tr.id } })}
                      last={i === botThreads.length - 1}
                    />
                  );
                })}
              </Section>
            ) : (
              <AppText tone="muted" style={{ textAlign: 'center', paddingVertical: space.lg }}>{t('threads.empty.title')}</AppText>
            )}
            <Button
              variant="secondary"
              icon="plus"
              label={t('threads.new')}
              disabled={!connected}
              onPress={() => {
                void startThread(bot.id).then((thread) => router.push({ pathname: '/bot/[id]', params: { id: bot.id, thread } })).catch(() => setFailed(true));
              }}
              style={{ borderRadius: radius.pill }}
            />
          </View>
        ) : null}

        {mainTab === 'computer' ? (
          <View style={{ gap: space.lg }}>
            <Section>
              <Row
                bareIcon
                icon={onCloud ? 'cloud' : 'laptop'}
                label={shownName(computers, t('one.name')) || '—'}
                value={`${t(connLabel(conn))}${'route' in conn && conn.route ? ` · ${t(routeLabel(conn.route))}` : ''}`}
                trailing={<Dot tone={connTone} />}
                last
              />
            </Section>

            {!hasCloud(computer) ? (
              <View style={s.cloudCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                  <View style={s.cloudBadge}><Icon name="cloud" size={22} color={c.onAccent} /></View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText weight="bold" size="heading">{t('cloud.card.title')}</AppText>
                    <AppText size="small" tone="muted">{t('cloud.card.body')}</AppText>
                  </View>
                </View>

                <Button
                  label={t('cloud.card.cta', { price: starterPrice })}
                  onPress={() => { void Linking.openURL(pricingPage(lang)); }}
                  style={{ borderRadius: radius.pill }}
                />

                <View style={{ gap: space.md, paddingTop: space.xs }}>
                  <View style={s.featureRow}>
                    <View style={s.featureIcon}><Icon name="clock" size={18} color={c.accentStrong} /></View>
                    <View style={{ flex: 1, gap: 1 }}>
                      <AppText weight="semibold">{t('cloud.feat.always.title')}</AppText>
                      <AppText size="small" tone="muted">{t('cloud.feat.always.body')}</AppText>
                    </View>
                  </View>
                  <View style={s.featureRow}>
                    <View style={s.featureIcon}><Icon name="monitor" size={18} color={c.accentStrong} /></View>
                    <View style={{ flex: 1, gap: 1 }}>
                      <AppText weight="semibold">{t('cloud.feat.screen.title')}</AppText>
                      <AppText size="small" tone="muted">{t('cloud.feat.screen.body')}</AppText>
                    </View>
                  </View>
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        {mainTab === 'advanced' ? (
          <View style={{ gap: space.lg }}>
            <View style={s.tabCenter}>
              <Segmented
                kind="tabs"
                size="sm"
                label={t('bot.tab.advanced')}
                value={subTab}
                onChange={setSubTab}
                items={[
                  { id: 'details', label: t('bot.tab.details') },
                  { id: 'skills', label: t('plugins.skills') },
                  { id: 'routines', label: t('bot.routines') },
                  { id: 'apps', label: t('bot.apps') },
                ]}
              />
            </View>

            {subTab === 'details' ? (
              <View style={{ gap: space.lg }}>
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

                {allowed ? (
                  <Section>
                    <Row
                      last
                      bareIcon
                      icon="link"
                      label={t('agentShare.row')}
                      value={t('agentShare.row.hint')}
                      onPress={connected ? () => { haptics.press(); router.push({ pathname: '/agent/share/[id]', params: { id: bot.id } }); } : undefined}
                      trailing={chevron}
                    />
                  </Section>
                ) : null}
              </View>
            ) : null}

            {subTab === 'skills' ? (
              <Section>
                {skills === null ? <View style={{ padding: space.lg }}><ActivityIndicator color={c.muted} /></View> : null}
                {skills !== null && !plugins.length ? <Row label={t('bot.plugins.none')} /> : null}
                {plugins.map((p) => (
                  <Row
                    key={p.id}
                    bareIcon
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
                  bareIcon
                  icon="plus"
                  label={t('bot.plugins.browse')}
                  value={t('bot.plugins.browse.hint')}
                  onPress={() => router.push({ pathname: '/plugins/[id]', params: { id: bot.id } })}
                  trailing={chevron}
                />
              </Section>
            ) : null}

            {subTab === 'routines' ? (
              <Section footer={t('bot.routines.hint')}>
                {!rows.length ? <Row last label={t('bot.routines.none')} /> : null}
                {rows.map((r, i) => (
                  <Row
                    key={r.id}
                    last={i === rows.length - 1}
                    bareIcon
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
            ) : null}

            {subTab === 'apps' ? (
              <Section footer={t('bot.apps.hint')}>
                {!appSlugs.length ? (
                  <Row
                    last
                    bareIcon
                    icon="apps-plus"
                    label={t('bot.plugins.browse')}
                    value={t('plugins.apps.off')}
                    onPress={() => router.push({ pathname: '/plugins/[id]', params: { id: bot.id } })}
                    trailing={chevron}
                  />
                ) : appSlugs.map((a, i) => (
                  <Row
                    key={a.slug}
                    last={i === appSlugs.length - 1}
                    label={appName(a)}
                    trailing={<Switch label={appName(a)} value={!bot.appsOff.includes(a.slug)} disabled={!allowed} onValueChange={(on) => { void act(() => setAppOn(bot, a.slug, on)); }} />}
                  />
                ))}
              </Section>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  scroll: { paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.lg },
  hero: { alignItems: 'center', gap: space.sm, paddingTop: space.xs },
  tabCenter: { alignItems: 'center' },
  cloudCard: {
    borderRadius: 22, padding: space.lg, gap: space.lg,
    backgroundColor: t.c.accentSoft, borderWidth: 1, borderColor: t.c.accent,
  },
  cloudBadge: {
    width: 46, height: 46, borderRadius: 23, backgroundColor: t.c.accent,
    alignItems: 'center', justifyContent: 'center',
  },
  featureRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  featureIcon: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: t.c.raised,
    alignItems: 'center', justifyContent: 'center',
  },
}));
