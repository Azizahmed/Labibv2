/**
 * Marketplace / Connect apps (AppuBot screen-06 pattern): floating < header, horizontal pill filters (Apps / Agents /
 * Skills + skill tags), grouped 20px card list with circular icons + pill Add/Connect buttons, and floating bottom
 * Search pill inside KeyboardFrame.
 */
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { faceToStyle, skillUsers } from '@labib/catalogue';
import type { AppToolkit, Skill } from '@appubot/protocol';
import { isConnected } from '../../src/core/conn';
import type { MessageKey } from '../../src/core/i18n';
import { hireables, marketplace, shelves, type Plugin } from '../../src/core/team';
import { bundledCatalogue } from '../../src/platform/catalogue';
import { haptics } from '../../src/platform/haptics';
import { addPlugin, appsCatalog, appsView, botSkills, canChange, connectApp, removeSkill, type AppsView } from '../../src/platform/team';
import { JADAWEL_SLUG } from '../../src/core/appSignIn';
import { AppLogo } from '../../src/ui/AppLogo';
import { BotFace } from '../../src/ui/BotFace';
import { useApp, useWords } from '../../src/ui/hooks';
import { Icon } from '../../src/ui/Icon';
import { AppText, Button, Empty, Header, KeyboardFrame, Pill, Screen, SearchPill } from '../../src/ui/kit';
import { Sheet } from '../../src/ui/Sheet';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';

type Tab = 'apps' | 'agents' | 'skills';
const TABS: readonly Tab[] = ['apps', 'agents', 'skills'];
const TAB_LABEL = { apps: 'plugins.apps', agents: 'plugins.agents', skills: 'plugins.skills' } as const;

export default function Plugins() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t, lang, rtl } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const bots = useApp((m) => m.data.bots);
  const bot = useMemo(() => (id === 'all' ? bots[0] : bots.find((b) => b.id === id) ?? bots[0]), [bots, id]);
  const connected = useApp((m) => isConnected(m.conn));
  const allowed = useApp(canChange);
  const catalogue = useMemo(() => bundledCatalogue(), []);

  const [tab, setTab] = useState<Tab>('apps');
  const [query, setQuery] = useState('');
  const [shelf, setShelf] = useState<string | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [apps, setApps] = useState<AppsView | null>(null);
  const [toolkits, setToolkits] = useState<AppToolkit[] | null>(null);
  const [brief, setBrief] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!bot?.id || !connected) return;
    const sk = await botSkills(bot.id).catch(() => null);
    if (sk) setSkills(sk);
  }, [bot?.id, connected]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  useEffect(() => {
    if (tab !== 'apps' || !connected) return;
    let gone = false;
    void appsView().then(async (v) => {
      if (gone) return;
      setApps(v);
      if (!v.status?.configured && !v.status?.direct) { setToolkits([]); return; }
      const list = await appsCatalog(query).catch(() => [] as AppToolkit[]);
      // Jadawel first: it is where the apps agents make live
      if (!gone) setToolkits([...list.filter((a) => a.slug === JADAWEL_SLUG), ...list.filter((a) => a.slug !== JADAWEL_SLUG)]);
    });
    return () => { gone = true; };
  }, [tab, query, connected]);

  const all = useMemo(() => marketplace(catalogue, lang, skills), [catalogue, lang, skills]);
  const agents = useMemo(() => hireables(catalogue, lang, bots), [catalogue, lang, bots]);
  const tags = useMemo(() => shelves(all), [all]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const agentsShown = agents.filter(({ card }) => words.every((w) => `${card.name} ${card.role} ${card.id}`.toLowerCase().includes(w)));
  const shown = all.filter((p) => (!shelf || p.tags.includes(shelf)) && words.every((w) => `${p.title} ${p.description} ${p.id}`.toLowerCase().includes(w)));
  const tagName = (tag: string): string => {
    const key = `tag.${tag}` as MessageKey;
    const said = t(key);
    return said === key ? tag : said;
  };

  const toggle = async (p: Plugin) => {
    if (!bot) return;
    setBusy(p.id);
    setFailed(null);
    try {
      if (p.added) await removeSkill(bot.id, p.id);
      else { await addPlugin(bot.id, p.id, lang); haptics.success(); }
    } catch {
      setFailed(t('bot.saveFailed'));
    }
    await load();
    setBusy(null);
  };

  const connect = async (slug: string) => {
    setBusy(slug);
    setFailed(null);
    try {
      const url = await connectApp(slug);
      if (url) await Linking.openURL(url);
    } catch {
      setFailed(t('plugins.apps.failed'));
    }
    setBusy(null);
  };

  const connectedSlugs = new Set(apps?.connections.map((a) => a.slug) ?? []);
  const briefed = brief ? all.find((p) => p.id === brief) : undefined;
  const users = useMemo(() => (brief ? skillUsers(catalogue, brief, lang) : []), [catalogue, brief, lang]);
  const openBrief = (p: Plugin) => { haptics.tick(); setBrief(p.id); };
  const openStarter = (starterId: string) => { setBrief(null); router.push({ pathname: '/hire', params: { starter: starterId } }); };

  const filterPill = (label: string, on: boolean, onPress: () => void, key: string) => (
    <Pressable
      key={key}
      accessibilityRole="tab"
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
      <Stack.Screen options={{ animation: 'slide_from_bottom' }} />
      <Header
        back
        title={id === 'all' ? t('plugins.apps') : t('plugins.title')}
        subtitle={id !== 'all' && bot ? t('plugins.for', { name: bot.name }) : undefined}
      />

      <View style={{ paddingBottom: space.sm, gap: space.xs }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipsRow}>
          {TABS.map((k) => filterPill(t(TAB_LABEL[k]), tab === k && !shelf, () => { setTab(k); setShelf(null); }, k))}
          {tab === 'skills' ? tags.map((tag) => filterPill(tagName(tag), shelf === tag, () => setShelf(shelf === tag ? null : tag), `tag:${tag}`)) : null}
        </ScrollView>
        {failed ? <AppText size="small" tone="danger" style={{ paddingHorizontal: space.lg }}>{failed}</AppText> : null}
      </View>

      <KeyboardFrame>
        {tab === 'agents' ? (
          <FlatList showsVerticalScrollIndicator={false}
            data={agentsShown}
            keyExtractor={(h) => h.card.id}
            contentContainerStyle={s.listPad}
            ListHeaderComponent={<AppText size="small" tone="muted">{t('plugins.agents.hint')}</AppText>}
            ListEmptyComponent={<AppText tone="muted" style={{ textAlign: 'center', padding: space.xl }}>{t('plugins.none')}</AppText>}
            ListFooterComponent={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('hire.team.browseTeams')}
                onPress={() => { haptics.tick(); router.push({ pathname: '/hire', params: { tab: 'teams' } }); }}
                style={({ pressed }) => [s.card, { marginTop: space.xs }, pressed && { backgroundColor: c.surface2 }]}
              >
                <Icon name="groups" size={22} color={c.accentStrong} />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText weight="semibold">{t('hire.team.browseTeams')}</AppText>
                  <AppText size="small" tone="muted">{t('hire.team.browseTeamsHint')}</AppText>
                </View>
                <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />
              </Pressable>
            }
            renderItem={({ item: { card, hired } }) => {
              const open = () => { haptics.tick(); router.push({ pathname: '/hire', params: { starter: card.id } }); };
              return (
                <Pressable accessibilityRole="button" accessibilityLabel={`${card.name}. ${card.role}`} onPress={open} style={({ pressed }) => [s.card, pressed && { backgroundColor: c.surface2 }]}>
                  <BotFace bot={{ id: `starter-${card.id}`, color: '', avatarStyle: faceToStyle(card.face) }} size={44} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                      <AppText weight="semibold" auto numberOfLines={1} style={{ flexShrink: 1 }}>{card.name}</AppText>
                      {hired ? <Pill tone="success" label={t('hire.onTeam')} /> : null}
                    </View>
                    <AppText size="small" tone="muted" auto numberOfLines={2}>{card.role}</AppText>
                  </View>
                  <Button size="sm" variant="secondary" icon="plus" label={t('plugins.agents.hire')} disabled={!allowed || !connected} onPress={open} style={{ borderRadius: radius.pill }} />
                </Pressable>
              );
            }}
          />
        ) : tab === 'skills' ? (
          <FlatList showsVerticalScrollIndicator={false}
            data={shown}
            keyExtractor={(p) => p.id}
            contentContainerStyle={s.listPad}
            ListEmptyComponent={<AppText tone="muted" style={{ textAlign: 'center', padding: space.xl }}>{t('plugins.none')}</AppText>}
            renderItem={({ item: p }) => (
              <Pressable
                accessibilityRole="button" accessibilityLabel={`${p.title}. ${p.description}`} accessibilityHint={t('brief.does')}
                onPress={() => openBrief(p)} style={({ pressed }) => [s.card, pressed && { backgroundColor: c.surface2 }]}
              >
                <View style={[s.icon, p.added && { backgroundColor: c.accent }]}><Icon name="puzzle" size={20} color={p.added ? c.onAccent : c.accentStrong} /></View>
                <View style={{ flex: 1, gap: 3 }}>
                  <AppText weight="semibold" auto>{p.title}</AppText>
                  <AppText size="small" tone="muted" auto numberOfLines={2}>{p.description}</AppText>
                </View>
                <Button
                  size="sm"
                  variant={p.added ? 'secondary' : 'soft'}
                  icon={p.added ? 'check' : 'plus'}
                  label={p.added ? t('plugins.added') : t('plugins.add')}
                  busy={busy === p.id}
                  disabled={!bot || !allowed || !connected || (busy !== null && busy !== p.id)}
                  onPress={() => { void toggle(p); }}
                  style={{ borderRadius: radius.pill }}
                />
              </Pressable>
            )}
          />
        ) : toolkits === null ? (
          <View style={{ flex: 1, padding: space.xl }}><ActivityIndicator color={c.muted} /></View>
        ) : !apps?.status?.configured && !apps?.status?.direct ? (
          <View style={{ flex: 1 }}><Empty icon="link" title={t('plugins.apps')} body={t('plugins.apps.off')} /></View>
        ) : (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.listPad} keyboardShouldPersistTaps="handled">
            {toolkits.length === 0 ? (
              <AppText tone="muted" style={{ textAlign: 'center', padding: space.xl }}>{t('plugins.none')}</AppText>
            ) : (
              <View style={s.appsGroup}>
                <AppText size="small" weight="semibold" tone="muted" style={s.appsHeading}>{t('plugins.apps.recommended')}</AppText>
                {toolkits.map((a, idx) => {
                  const on = connectedSlugs.has(a.slug);
                  const conn = apps?.connections.find((x) => x.slug === a.slug);
                  const note = conn?.unreachable ? t('plugins.apps.away') : conn?.readOnly ? t('plugins.apps.readOnly') : undefined;
                  const mine = a.slug === JADAWEL_SLUG;
                  const about = mine ? t('plugins.jadawel.about') : a.description;
                  return (
                    <View key={a.slug} style={[s.appRow, idx < toolkits.length - 1 && s.appLine]}>
                      <AppLogo uri={a.logo} size={42} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <AppText weight="semibold" auto numberOfLines={1}>{mine ? t('plugins.jadawel') : a.name}</AppText>
                        {note ? <AppText size="small" tone="muted">{note}</AppText> : about ? <AppText size="small" tone="muted" auto numberOfLines={1}>{about}</AppText> : null}
                      </View>
                      {on && !conn?.readOnly ? (
                        <Pill tone="success" label={t('plugins.apps.connected')} />
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          label={t(on ? 'plugins.apps.change' : 'plugins.apps.connect')}
                          busy={busy === a.slug}
                          disabled={!allowed || (busy !== null && busy !== a.slug)}
                          onPress={() => { void connect(a.slug); }}
                          style={{ borderRadius: radius.pill }}
                        />
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </ScrollView>
        )}

        <View style={s.bottomSearch}>
          <SearchPill value={query} onChangeText={setQuery} placeholder={t('plugins.search')} />
        </View>
      </KeyboardFrame>

      <Sheet open={!!briefed} onClose={() => setBrief(null)}>
        {briefed ? (
          <>
            <View style={{ alignItems: 'center', gap: space.sm }}>
              <View style={[s.icon, s.iconBig, briefed.added && { backgroundColor: c.accent }]}><Icon name="puzzle" size={28} color={briefed.added ? c.onAccent : c.accentStrong} /></View>
              <AppText weight="bold" size="heading" auto style={{ textAlign: 'center' }}>{briefed.title}</AppText>
              <AppText size="small" tone="muted">{t('brief.skill')}</AppText>
            </View>
            <View style={{ gap: space.xs }}>
              <AppText size="small" weight="semibold" tone="muted">{t('brief.does')}</AppText>
              <AppText size="small" tone="fg2" auto>{briefed.description}</AppText>
            </View>
            <View style={{ gap: space.xs }}>
              <AppText size="small" weight="semibold" tone="muted">{t('brief.usedBy')}</AppText>
              {users.length ? users.map((u) => {
                const face = <BotFace bot={{ id: `${u.kind}-${u.id}`, color: '', avatarStyle: faceToStyle(u.faces[0]!) }} size={36} />;
                const wordsNode = (
                  <View style={{ flex: 1, gap: 1 }}>
                    <AppText weight="semibold" auto numberOfLines={1}>{u.name}</AppText>
                    <AppText size="note" tone="muted">{u.kind === 'team' ? t('brief.team') : t('brief.agent')}</AppText>
                  </View>
                );
                return u.kind === 'agent' ? (
                  <Pressable key={`${u.kind}:${u.id}`} accessibilityRole="button" accessibilityLabel={u.name} onPress={() => openStarter(u.id)} style={({ pressed }) => [s.user, pressed && { backgroundColor: c.surface2 }]}>
                    {face}{wordsNode}<Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={16} color={c.faint} />
                  </Pressable>
                ) : <View key={`${u.kind}:${u.id}`} style={s.user}>{face}{wordsNode}</View>;
              }) : <AppText size="small" tone="muted">{t('brief.usedByNone')}</AppText>}
              {users.some((u) => u.kind === 'team') ? <AppText size="note" tone="muted">{t('brief.teamHint')}</AppText> : null}
            </View>
            <Button
              variant={briefed.added ? 'secondary' : 'primary'}
              icon={briefed.added ? 'check' : 'plus'}
              label={briefed.added ? t('plugins.added') : t('plugins.add')}
              busy={busy === briefed.id}
              disabled={!bot || !allowed || !connected || (busy !== null && busy !== briefed.id)}
              onPress={() => { void toggle(briefed); }}
            />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  chipsRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.xs },
  filterChip: {
    paddingHorizontal: space.lg, minHeight: 38, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth,
  },
  listPad: { paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md },
  appsGroup: {
    backgroundColor: t.c.raised, borderRadius: 20, overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline,
  },
  appsHeading: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xs },
  appRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 68 },
  appLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.c.borderSubtle },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: 20,
    backgroundColor: t.c.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline,
  },
  icon: { width: 42, height: 42, borderRadius: 21, backgroundColor: t.c.accentSoft, alignItems: 'center', justifyContent: 'center' },
  iconBig: { width: 64, height: 64, borderRadius: 32 },
  user: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs, borderRadius: radius.control },
  bottomSearch: { paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.sm },
}));
