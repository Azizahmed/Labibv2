/**
 * The marketplace, opened from a bot's settings, in the desktop Marketplace's three sections and order (the owner's
 * design, 2026-11-30): Apps, the computer's app catalogue (Composio), connected from the phone's own browser, then on for
 * every bot unless switched off in its settings; Agents, the catalogue's ready-made teammates, each opening the phone's
 * hire sheet (app/hire.tsx); Skills, the 30 of Labib's catalogue, on shelves by their tags, each added to this bot as
 * hiring adds a starter's (`skills.save`) or taken off; a tap on one opens its brief (what it does, the catalogue's
 * teams and agents that come with it, Add), as the desktop Marketplace's side panel does. Teams are hired on the computer (their wizard picks a folder
 * there).
 */
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Linking, Pressable, ScrollView, View } from 'react-native';
import { faceToStyle, skillUsers } from '@labib/catalogue';
import type { AppToolkit, Skill } from '@appubot/protocol';
import { hireables, marketplace, shelves, type Plugin } from '../../src/core/team';
import { isConnected } from '../../src/core/conn';
import { haptics } from '../../src/platform/haptics';
import { bundledCatalogue } from '../../src/platform/catalogue';
import { addPlugin, appsCatalog, appsView, botSkills, canChange, connectApp, removeSkill, type AppsView } from '../../src/platform/team';
import { AppLogo } from '../../src/ui/AppLogo';
import { BotFace } from '../../src/ui/BotFace';
import { useApp, useWords } from '../../src/ui/hooks';
import { Icon } from '../../src/ui/Icon';
import { AppText, Button, Chip, Empty, Field, Header, Pill, Screen } from '../../src/ui/kit';
import { Segmented } from '../../src/ui/Segmented';
import { Sheet } from '../../src/ui/Sheet';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';
import type { MessageKey } from '../../src/core/i18n';

/** the desktop Marketplace's sections, in its order */
type Tab = 'apps' | 'agents' | 'skills';
const TABS: readonly Tab[] = ['apps', 'agents', 'skills'];
const TAB_LABEL = { apps: 'plugins.apps', agents: 'plugins.agents', skills: 'plugins.skills' } as const;

export default function Plugins() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t, lang, rtl } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const bot = useApp((m) => m.data.bots.find((b) => b.id === id));
  const connected = useApp((m) => isConnected(m.conn));
  const allowed = useApp(canChange);
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const [tab, setTab] = useState<Tab>('apps');
  const bots = useApp((m) => m.data.bots);
  const [query, setQuery] = useState('');
  const [shelf, setShelf] = useState<string | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [apps, setApps] = useState<AppsView | null>(null);
  const [toolkits, setToolkits] = useState<AppToolkit[] | null>(null);
  // the skill whose brief is open (what it does, the catalogue's teams and agents that come with it)
  const [brief, setBrief] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id || !connected) return;
    const sk = await botSkills(id).catch(() => null);
    if (sk) setSkills(sk);
  }, [id, connected]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  // the apps' catalogue, once the Apps tab is open (and again for a search)
  useEffect(() => {
    if (tab !== 'apps' || !connected) return;
    let gone = false;
    void appsView().then(async (v) => {
      if (gone) return;
      setApps(v);
      if (!v.status?.configured && !v.status?.direct) { setToolkits([]); return; }
      const list = await appsCatalog(query).catch(() => [] as AppToolkit[]);
      if (!gone) setToolkits(list);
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
  /** a ready agent named in a brief: its hire sheet */
  const openStarter = (id: string) => { setBrief(null); router.push({ pathname: '/hire', params: { starter: id } }); };

  return (
    <Screen edges={['top', 'bottom']}>
      <Stack.Screen options={{ animation: 'slide_from_bottom' }} />
      <Header back title={t('plugins.title')} subtitle={bot ? t('plugins.for', { name: bot.name }) : undefined} />
      <View style={{ paddingHorizontal: space.lg, gap: space.md, paddingBottom: space.sm }}>
        {/* Apps, Agents, Skills in the app's one bar (ui/Segmented, wave 4), as on the computer */}
        <Segmented kind="tabs" fill label={t('plugins.title')} value={tab} onChange={setTab} items={TABS.map((k) => ({ id: k, label: t(TAB_LABEL[k]) }))} />
        <Field value={query} onChangeText={setQuery} placeholder={t('plugins.search')} returnKeyType="search" autoCorrect={false} />
        {tab === 'skills' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
            <Chip label={t('plugins.all')} on={!shelf} onPress={() => setShelf(null)} />
            {tags.map((tag) => <Chip key={tag} label={tagName(tag)} on={shelf === tag} onPress={() => setShelf(shelf === tag ? null : tag)} />)}
          </ScrollView>
        ) : null}
        {failed ? <AppText size="small" tone="danger">{failed}</AppText> : null}
      </View>
      {tab === 'agents' ? (
        <FlatList
          data={agentsShown}
          keyExtractor={(h) => h.card.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md }}
          ListHeaderComponent={<AppText size="small" tone="muted">{t('plugins.agents.hint')}</AppText>}
          ListEmptyComponent={<AppText tone="muted" style={{ textAlign: 'center', padding: space.xl }}>{t('plugins.none')}</AppText>}
          ListFooterComponent={<AppText size="note" tone="muted" style={{ paddingTop: space.sm }}>{t('plugins.agents.teams')}</AppText>}
          renderItem={({ item: { card, hired } }) => {
            // the phone's hire flow: the starter's sheet in Hire a bot (how it works, its skills, how it runs, Hire)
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
                <Button size="sm" variant="soft" icon="plus" label={t('plugins.agents.hire')} disabled={!allowed || !connected} onPress={open} />
              </Pressable>
            );
          }}
        />
      ) : tab === 'skills' ? (
        <FlatList
          data={shown}
          keyExtractor={(p) => p.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md }}
          ListEmptyComponent={<AppText tone="muted" style={{ textAlign: 'center', padding: space.xl }}>{t('plugins.none')}</AppText>}
          renderItem={({ item: p }) => (
            <Pressable
              accessibilityRole="button" accessibilityLabel={`${p.title}. ${p.description}`} accessibilityHint={t('brief.does')}
              onPress={() => openBrief(p)} style={({ pressed }) => [s.card, pressed && { backgroundColor: c.surface2 }]}
            >
              <View style={[s.icon, p.added && { backgroundColor: c.accent }]}><Icon name="puzzle" size={20} color={p.added ? c.onAccent : c.accentStrong} /></View>
              <View style={{ flex: 1, gap: 3 }}>
                <AppText weight="semibold" auto>{p.title}</AppText>
                <AppText size="small" tone="muted" auto numberOfLines={3}>{p.description}</AppText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: 2 }}>
                  <View style={s.tag}><AppText size="note" tone="fg2">{t('plugins.kind.skill')}</AppText></View>
                  {p.tags.slice(0, 2).map((tag) => <View key={tag} style={s.tag}><AppText size="note" tone="muted">{tagName(tag)}</AppText></View>)}
                </View>
              </View>
              <Button
                size="sm"
                variant={p.added ? 'secondary' : 'soft'}
                icon={p.added ? 'check' : 'plus'}
                label={p.added ? t('plugins.added') : t('plugins.add')}
                busy={busy === p.id}
                disabled={!allowed || !connected || (busy !== null && busy !== p.id)}
                onPress={() => { void toggle(p); }}
              />
            </Pressable>
          )}
        />
      ) : toolkits === null ? (
        <View style={{ padding: space.xl }}><ActivityIndicator color={c.muted} /></View>
      ) : !apps?.status?.configured && !apps?.status?.direct ? (
        <Empty icon="link" title={t('plugins.apps')} body={t('plugins.apps.off')} />
      ) : (
        <FlatList
          data={toolkits}
          keyExtractor={(a) => a.slug}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md }}
          ListEmptyComponent={<AppText tone="muted" style={{ textAlign: 'center', padding: space.xl }}>{t('plugins.none')}</AppText>}
          renderItem={({ item: a }) => {
            const on = connectedSlugs.has(a.slug);
            return (
              <View style={s.card}>
                <AppLogo uri={a.logo} />
                <View style={{ flex: 1, gap: 3 }}>
                  <AppText weight="semibold" auto>{a.name}</AppText>
                  {a.description ? <AppText size="small" tone="muted" auto numberOfLines={2}>{a.description}</AppText> : null}
                </View>
                {on ? (
                  <View style={s.tag}><AppText size="note" tone="success">{t('plugins.apps.connected')}</AppText></View>
                ) : (
                  <Button size="sm" variant="soft" label={t('plugins.apps.connect')} busy={busy === a.slug} disabled={!allowed || (busy !== null && busy !== a.slug)} onPress={() => { void connect(a.slug); }} />
                )}
              </View>
            );
          }}
        />
      )}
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
                const words = (
                  <View style={{ flex: 1, gap: 1 }}>
                    <AppText weight="semibold" auto numberOfLines={1}>{u.name}</AppText>
                    <AppText size="note" tone="muted">{u.kind === 'team' ? t('brief.team') : t('brief.agent')}</AppText>
                  </View>
                );
                // a ready agent opens its hire sheet; a team is hired on the computer
                return u.kind === 'agent' ? (
                  <Pressable key={`${u.kind}:${u.id}`} accessibilityRole="button" accessibilityLabel={u.name} onPress={() => openStarter(u.id)} style={({ pressed }) => [s.user, pressed && { backgroundColor: c.surface2 }]}>
                    {face}{words}<Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={16} color={c.faint} />
                  </Pressable>
                ) : <View key={`${u.kind}:${u.id}`} style={s.user}>{face}{words}</View>;
              }) : <AppText size="small" tone="muted">{t('brief.usedByNone')}</AppText>}
              {users.some((u) => u.kind === 'team') ? <AppText size="note" tone="muted">{t('brief.teamHint')}</AppText> : null}
            </View>
            <Button
              variant={briefed.added ? 'secondary' : 'primary'}
              icon={briefed.added ? 'check' : 'plus'}
              label={briefed.added ? t('plugins.added') : t('plugins.add')}
              busy={busy === briefed.id}
              disabled={!allowed || !connected || (busy !== null && busy !== briefed.id)}
              onPress={() => { void toggle(briefed); }}
            />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card,
    backgroundColor: t.c.raised, borderWidth: 0.5, borderColor: t.c.hairline,
  },
  icon: { width: 40, height: 40, borderRadius: radius.control, backgroundColor: t.c.accentSoft, alignItems: 'center', justifyContent: 'center' },
  iconBig: { width: 64, height: 64, borderRadius: radius.card },
  user: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs, borderRadius: radius.control },
  tag: { backgroundColor: t.c.surface2, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 1 },
}));
