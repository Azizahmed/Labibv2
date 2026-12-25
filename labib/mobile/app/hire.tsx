/**
 * Marketplace for Agents & Teams (starter bots + multi-agent teams from @labib/catalogue): search, filter by
 * category, inspect skills/apps/routines/members in a detail sheet, choose permission level, and hire all-or-nothing.
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, View } from 'react-native';
import { CATEGORIES, faceToStyle, foldForSearch, type Category, type StarterCard } from '@labib/catalogue';
import { errorKey, isConnected } from '../src/core/conn';
import { appWords, hireables, hireableTeams, hireEngineOf, NoEngine, whenWords, type Engine, type Level, type TeamCard } from '../src/core/team';
import { haptics } from '../src/platform/haptics';
import { bundledCatalogue } from '../src/platform/catalogue';
import { canChange, engines, hire, hireTeamPack } from '../src/platform/team';
import { BotFace } from '../src/ui/BotFace';
import { useApp, useWords } from '../src/ui/hooks';
import { Icon } from '../src/ui/Icon';
import { AppText, Button, Header, Pill, Screen, SearchPill } from '../src/ui/kit';
import { Segmented } from '../src/ui/Segmented';
import { Sheet } from '../src/ui/Sheet';
import { LevelChoice, LevelWarning } from '../src/ui/team';
import { makeStyles, radius, space, useTheme } from '../src/ui/theme';
import type { MessageKey } from '../src/core/i18n';

type HireTab = 'agents' | 'teams';

const CATEGORY_KEY: Record<Category, MessageKey> = {
  creators: 'hire.category.creators',
  business: 'hire.category.business',
  work: 'hire.category.work',
  study: 'hire.category.study',
  home: 'hire.category.home',
};

/** A starter's face as a bot's: the catalogue's face line as the avatar style hiring gives it. */
const faceOf = (card: StarterCard) => ({ id: `starter-${card.id}`, color: '', avatarStyle: faceToStyle(card.face) });

export default function Hire() {
  const router = useRouter();
  const { t, tn, lang, rtl } = useWords();
  const say = (key: string, p?: Record<string, string | number>) => t(key as MessageKey, p);
  const { c } = useTheme();
  const s = useStyles();
  const bots = useApp((m) => m.data.bots);
  const groups = useApp((m) => m.data.groups);
  const connected = useApp((m) => isConnected(m.conn));
  const allowed = useApp(canChange);
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const agentList = useMemo(() => hireables(catalogue, lang, bots), [catalogue, lang, bots]);
  const teamList = useMemo(() => hireableTeams(catalogue, lang, groups, bots), [catalogue, lang, groups, bots]);

  const params = useLocalSearchParams<{ starter?: string; team?: string; tab?: string }>();
  const [tab, setTab] = useState<HireTab>(params.team || params.tab === 'teams' ? 'teams' : 'agents');
  const [category, setCategory] = useState<Category | null>(null);
  const [query, setQuery] = useState('');
  const [openStarter, setOpenStarter] = useState<StarterCard | null>(null);
  const [openTeam, setOpenTeam] = useState<TeamCard | null>(null);
  const [level, setLevel] = useState<Level>('auto');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [engineList, setEngineList] = useState<{ providers: Engine[]; defaultProviderId: string | undefined } | null>(null);

  useEffect(() => {
    if (!connected) return;
    let live = true;
    engines().then((e) => { if (live) setEngineList(e); }, () => undefined);
    return () => { live = false; };
  }, [connected]);

  const showStarter = (card: StarterCard) => {
    haptics.tick();
    setOpenTeam(null);
    setOpenStarter(card);
    setLevel('auto');
    setError(null);
  };

  const showTeam = (card: TeamCard) => {
    haptics.tick();
    setOpenStarter(null);
    setOpenTeam(card);
    setLevel('auto');
    setError(null);
  };

  useEffect(() => {
    if (params.tab === 'teams' || params.team) setTab('teams');
    else if (params.tab === 'agents' || params.starter) setTab('agents');
    if (params.starter) {
      const card = agentList.find((h) => h.card.id === params.starter)?.card;
      if (card) showStarter(card);
    } else if (params.team) {
      const card = teamList.find((h) => h.card.id === params.team)?.card;
      if (card) showTeam(card);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.starter, params.team, params.tab]);

  const q = foldForSearch(query);
  const filteredAgents = useMemo(
    () => agentList.filter(({ card }) => {
      if (category && card.category !== category && !card.tags.includes(category)) return false;
      if (q && !foldForSearch(`${card.name} ${card.role} ${card.tags.join(' ')}`).includes(q)) return false;
      return true;
    }),
    [agentList, category, q],
  );
  const filteredTeams = useMemo(
    () => teamList.filter(({ card }) => {
      if (category && card.category !== category && !card.tags.includes(category)) return false;
      if (q && !foldForSearch(`${card.title} ${card.description} ${card.members.map((m) => m.name).join(' ')} ${card.tags.join(' ')}`).includes(q)) return false;
      return true;
    }),
    [teamList, category, q],
  );

  const goStarter = async (card: StarterCard) => {
    setBusy(true);
    setError(null);
    try {
      const id = await hire(card.id, level);
      haptics.success();
      setOpenStarter(null);
      router.replace({ pathname: '/bot/[id]', params: { id } });
    } catch (e) {
      haptics.error();
      setError(e instanceof NoEngine ? t('hire.noEngine') : t('hire.failed', { error: t(errorKey(e)) }));
    } finally {
      setBusy(false);
    }
  };

  const goTeam = async (card: TeamCard) => {
    setBusy(true);
    setError(null);
    try {
      const res = await hireTeamPack(card.id, level);
      haptics.success();
      setOpenTeam(null);
      if (res.groupId) router.replace({ pathname: '/group/[id]', params: { id: res.groupId } });
      else if (res.firstBotId) router.replace({ pathname: '/bot/[id]', params: { id: res.firstBotId } });
      else router.replace('/');
    } catch (e) {
      haptics.error();
      setError(e instanceof NoEngine ? t('hire.noEngine') : t('hire.failed', { error: t(errorKey(e)) }));
    } finally {
      setBusy(false);
    }
  };

  const work = (openStarter?.work ?? '').split('\n').map((l) => l.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean);
  const blocked = !connected ? t('hire.offline') : !allowed ? t('hire.limited') : null;
  const starterHired = openStarter ? agentList.find((h) => h.card.id === openStarter.id)?.hired : false;
  const teamHired = openTeam ? teamList.find((h) => h.card.id === openTeam.id)?.hired : false;
  const defaultTeamEngine = engineList ? engineForOrFirst(engineList) : undefined;

  const filterPill = (label: string, on: boolean, onPress: () => void, key: string) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      onPress={() => { haptics.tick(); onPress(); }}
      style={({ pressed }) => [
        s.filterChip,
        { backgroundColor: on ? c.primary : c.raised, borderColor: on ? c.primary : c.hairline },
        pressed && { opacity: 0.78 },
      ]}
    >
      <AppText size="small" weight="semibold" style={{ color: on ? c.primaryFg : c.fg }}>{label}</AppText>
    </Pressable>
  );

  return (
    <Screen edges={['top', 'bottom']}>
      <Stack.Screen options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      <Header back title={t('hire.title')} subtitle={t('hire.subtitle')} />

      <View style={s.controls}>
        <Segmented
          kind="tabs"
          fill
          label={t('hire.title')}
          value={tab}
          onChange={setTab}
          items={[
            { id: 'agents', label: t('hire.tab.agents') },
            { id: 'teams', label: t('hire.tab.teams') },
          ]}
        />
        <SearchPill value={query} onChangeText={setQuery} placeholder={t('hire.search')} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipsRow}>
          {filterPill(t('hire.category.all'), category === null, () => setCategory(null), 'all')}
          {CATEGORIES.map((cat) => filterPill(t(CATEGORY_KEY[cat]), category === cat, () => setCategory(category === cat ? null : cat), cat))}
        </ScrollView>
      </View>

      {tab === 'agents' ? (
        <FlatList showsVerticalScrollIndicator={false}
          data={filteredAgents}
          keyExtractor={(h) => h.card.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md }}
          ListEmptyComponent={<AppText tone="muted" style={{ textAlign: 'center', padding: space.xl }}>{t('plugins.none')}</AppText>}
          ListFooterComponent={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('agentShare.add.row')}
              onPress={() => router.push('/agent/add')}
              style={({ pressed }) => [s.card, s.shared, pressed && { backgroundColor: c.surface2 }]}
            >
              <Icon name="link" size={22} color={c.fg2} />
              <View style={{ flex: 1, gap: 2 }}>
                <AppText weight="semibold">{t('agentShare.add.row')}</AppText>
                <AppText size="small" tone="muted">{t('agentShare.add.row.hint')}</AppText>
              </View>
              <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />
            </Pressable>
          }
          renderItem={({ item: { card, hired } }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${card.name}. ${card.role}`}
              onPress={() => showStarter(card)}
              style={({ pressed }) => [s.card, pressed && { backgroundColor: c.surface2 }]}
            >
              <BotFace bot={faceOf(card)} size={54} />
              <View style={{ flex: 1, gap: 3 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <AppText weight="semibold" auto numberOfLines={1} style={{ flexShrink: 1 }}>{card.name}</AppText>
                  {hired ? <Pill tone="success" label={t('hire.onTeam')} /> : null}
                </View>
                <AppText size="small" tone="muted" auto numberOfLines={2}>{card.role}</AppText>
                <View style={s.chips}>
                  {card.skills.slice(0, 3).map((sk) => (
                    <View key={sk.id} style={s.chip}><AppText size="note" tone="fg2" auto numberOfLines={1}>{sk.title}</AppText></View>
                  ))}
                </View>
              </View>
            </Pressable>
          )}
        />
      ) : (
        <FlatList showsVerticalScrollIndicator={false}
          data={filteredTeams}
          keyExtractor={(item) => item.card.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md }}
          ListEmptyComponent={<AppText tone="muted" style={{ textAlign: 'center', padding: space.xl }}>{t('plugins.none')}</AppText>}
          renderItem={({ item: { card, hired } }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${card.title}. ${card.description}`}
              onPress={() => showTeam(card)}
              style={({ pressed }) => [s.card, pressed && { backgroundColor: c.surface2 }]}
            >
              <View style={s.teamStack}>
                {card.members.slice(0, 3).map((m, i) => (
                  <View key={`${card.id}-${m.name}-${i}`} style={i > 0 ? { marginStart: -14 } : undefined}>
                    <BotFace bot={{ id: `team-${card.id}-${i}`, color: '', avatarStyle: faceToStyle(m.face) }} size={38} />
                  </View>
                ))}
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' }}>
                  <AppText weight="semibold" auto numberOfLines={1} style={{ flexShrink: 1 }}>{card.title}</AppText>
                  <Pill tone="muted" label={tn('groups.members', card.members.length)} />
                  {hired ? <Pill tone="success" label={t('hire.onTeam')} /> : null}
                </View>
                <AppText size="small" tone="muted" auto numberOfLines={2}>{card.description}</AppText>
                <View style={s.chips}>
                  {card.members.slice(0, 3).map((m, i) => (
                    <View key={`${card.id}-m-${i}`} style={s.chip}>
                      <AppText size="note" tone="fg2" auto numberOfLines={1}>{m.name}</AppText>
                    </View>
                  ))}
                </View>
              </View>
            </Pressable>
          )}
        />
      )}

      <Sheet open={!!openStarter} onClose={() => { if (!busy) setOpenStarter(null); }}>
        {openStarter ? (
          <>
            <View style={{ alignItems: 'center', gap: space.sm }}>
              <BotFace bot={faceOf(openStarter)} size={88} />
              <AppText weight="bold" size="heading" auto style={{ textAlign: 'center' }}>{openStarter.name}</AppText>
              <AppText tone="muted" auto style={{ textAlign: 'center' }}>{openStarter.role}</AppText>
            </View>
            {work.length ? (
              <View style={{ gap: space.xs }}>
                <AppText size="small" weight="semibold" tone="muted">{t('hire.work', { name: openStarter.name })}</AppText>
                {work.map((w, i) => (
                  <View key={i} style={{ flexDirection: 'row', gap: space.sm }}>
                    <AppText tone="muted">•</AppText>
                    <AppText size="small" tone="fg2" auto style={{ flex: 1 }}>{w}</AppText>
                  </View>
                ))}
              </View>
            ) : null}
            {openStarter.skills.length ? (
              <View style={{ gap: space.xs }}>
                <AppText size="small" weight="semibold" tone="muted">{t('hire.skills')}</AppText>
                <View style={s.chips}>{openStarter.skills.map((sk) => <View key={sk.id} style={s.chip}><AppText size="small" tone="fg2" auto>{sk.title}</AppText></View>)}</View>
              </View>
            ) : null}
            {openStarter.apps.length ? (
              <View style={{ gap: space.xs }}>
                <AppText size="small" weight="semibold" tone="muted">{t('brief.apps')}</AppText>
                <View style={s.chips}>{openStarter.apps.map((a) => <View key={a} style={s.chip}><AppText size="small" tone="fg2" auto>{appWords(a, say)}</AppText></View>)}</View>
              </View>
            ) : null}
            {openStarter.routines.length ? (
              <View style={{ gap: space.sm }}>
                <AppText size="small" weight="semibold" tone="muted">{t('brief.routines')}</AppText>
                {openStarter.routines.map((r, i) => (
                  <View key={i} style={{ gap: 1 }}>
                    <AppText size="small" weight="semibold" auto>{r.name || r.what}</AppText>
                    <AppText size="note" tone="muted">{whenWords(r.when, say, tn)}</AppText>
                    {r.name && r.what ? <AppText size="small" tone="fg2" auto numberOfLines={3}>{r.what}</AppText> : null}
                  </View>
                ))}
              </View>
            ) : null}
            <View style={{ gap: space.xs }}>
              <AppText size="small" weight="semibold" tone="muted">{t('hire.level', { name: openStarter.name })}</AppText>
              <LevelChoice value={level} onChange={setLevel} disabled={busy} />
              <AppText size="note" tone="muted">{t('level.desktop')}</AppText>
              {engineList ? <LevelWarning level={level} providerId={hireEngineOf(openStarter, engineList.providers, engineList.defaultProviderId)} providers={engineList.providers} /> : null}
            </View>
            {error ? <AppText size="small" tone="danger">{error}</AppText> : null}
            {blocked ? <AppText size="small" tone="muted">{blocked}</AppText> : null}
            {starterHired ? <AppText size="small" tone="muted">{t('hire.onTeam')}</AppText> : null}
            <Button label={busy ? t('hire.hiring', { name: openStarter.name }) : t('hire.hireName', { name: openStarter.name })} busy={busy} disabled={!!blocked} onPress={() => { void goStarter(openStarter); }} style={{ borderRadius: radius.pill }} />
            {busy ? <ActivityIndicator color={c.muted} /> : null}
          </>
        ) : null}
      </Sheet>

      <Sheet open={!!openTeam} onClose={() => { if (!busy) setOpenTeam(null); }}>
        {openTeam ? (
          <>
            <View style={{ alignItems: 'center', gap: space.sm }}>
              <View style={s.teamHeroFaces}>
                {openTeam.members.map((m, i) => (
                  <View key={`${openTeam.id}-hero-${i}`} style={i > 0 ? { marginStart: -12 } : undefined}>
                    <BotFace bot={{ id: `team-${openTeam.id}-h-${i}`, color: '', avatarStyle: faceToStyle(m.face) }} size={56} />
                  </View>
                ))}
              </View>
              <AppText weight="bold" size="heading" auto style={{ textAlign: 'center' }}>{openTeam.title}</AppText>
              <AppText tone="muted" auto style={{ textAlign: 'center' }}>{openTeam.description}</AppText>
              {openTeam.room ? <Pill tone="muted" label={t('hire.team.room', { name: openTeam.room })} /> : null}
            </View>

            <View style={{ gap: space.sm }}>
              <AppText size="small" weight="semibold" tone="muted">{t('hire.team.members')}</AppText>
              {openTeam.members.map((m, i) => (
                <View key={`${openTeam.id}-mem-${i}`} style={s.memberRow}>
                  <BotFace bot={{ id: `team-${openTeam.id}-m-${i}`, color: '', avatarStyle: faceToStyle(m.face) }} size={40} />
                  <View style={{ flex: 1, gap: 1 }}>
                    <AppText weight="semibold" auto numberOfLines={1}>{m.name}</AppText>
                    <AppText size="small" tone="muted" auto numberOfLines={2}>{m.role}</AppText>
                  </View>
                </View>
              ))}
            </View>

            <View style={{ gap: space.xs }}>
              <AppText size="small" weight="semibold" tone="muted">{t('hire.level', { name: openTeam.title })}</AppText>
              <LevelChoice value={level} onChange={setLevel} disabled={busy} />
              <AppText size="note" tone="muted">{t('level.desktop')}</AppText>
              {engineList ? <LevelWarning level={level} providerId={defaultTeamEngine} providers={engineList.providers} /> : null}
            </View>
            {error ? <AppText size="small" tone="danger">{error}</AppText> : null}
            {blocked ? <AppText size="small" tone="muted">{blocked}</AppText> : null}
            {teamHired ? <AppText size="small" tone="muted">{t('hire.onTeam')}</AppText> : null}
            <Button label={busy ? t('hire.team.hiring', { name: openTeam.title }) : t('hire.team.hireName', { name: openTeam.title })} busy={busy} disabled={!!blocked} onPress={() => { void goTeam(openTeam); }} style={{ borderRadius: radius.pill }} />
            {busy ? <ActivityIndicator color={c.muted} /> : null}
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

function engineForOrFirst(e: { providers: Engine[]; defaultProviderId: string | undefined }): string | undefined {
  const usable = e.providers.filter((p) => p.installed && p.enabled);
  return usable.find((p) => p.id === e.defaultProviderId)?.id ?? usable[0]?.id;
}

const useStyles = makeStyles((t) => ({
  controls: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.sm },
  chipsRow: { gap: space.xs, paddingVertical: 2 },
  filterChip: {
    paddingHorizontal: space.md, paddingVertical: 7, borderRadius: radius.pill,
    borderWidth: 0.5, minHeight: 34, justifyContent: 'center',
  },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card,
    backgroundColor: t.c.raised, borderWidth: 0.5, borderColor: t.c.hairline,
  },
  shared: { marginTop: space.xs, backgroundColor: 'transparent', borderStyle: 'dashed', borderWidth: 1.5, borderColor: t.c.border },
  teamStack: { flexDirection: 'row', alignItems: 'center', minWidth: 64, justifyContent: 'center' },
  teamHeroFaces: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' },
  memberRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm,
    borderRadius: radius.controlLg, backgroundColor: t.c.surface2,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  chip: { backgroundColor: t.c.surface2, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2, maxWidth: 180 },
}));
