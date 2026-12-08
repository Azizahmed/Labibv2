/**
 * Hire a bot (getstream.io/blog/build-grok-bot's "Hire a bot" modal, from Team): the starters of Labib's catalogue,
 * each with its face, name, role and skills, in the app's language. A tap opens one: how it works, its skills, the apps
 * it connects to and its routines (the desktop Marketplace's brief), how it runs (its approval level), and Hire, which makes it the way the desktop's new-agent page does (`hireStarter`: the
 * starter's soul, face and skills, all or nothing), then opens its chat. Under the starters, Add a shared agent
 * (app/agent/add).
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { faceToStyle, type StarterCard } from '@labib/catalogue';
import { errorKey, isConnected } from '../src/core/conn';
import { appWords, hireables, hireEngineOf, NoEngine, whenWords, type Engine, type Level } from '../src/core/team';
import { haptics } from '../src/platform/haptics';
import { bundledCatalogue } from '../src/platform/catalogue';
import { canChange, engines, hire } from '../src/platform/team';
import { BotFace } from '../src/ui/BotFace';
import { useApp, useWords } from '../src/ui/hooks';
import { Icon } from '../src/ui/Icon';
import { AppText, Button, Header, Pill, Screen } from '../src/ui/kit';
import { Sheet } from '../src/ui/Sheet';
import { LevelChoice, LevelWarning } from '../src/ui/team';
import { makeStyles, radius, space, useTheme } from '../src/ui/theme';
import type { MessageKey } from '../src/core/i18n';

/** A starter's face as a bot's: the catalogue's face line as the avatar style hiring gives it. */
const faceOf = (card: StarterCard) => ({ id: `starter-${card.id}`, color: '', avatarStyle: faceToStyle(card.face) });

export default function Hire() {
  const router = useRouter();
  const { t, tn, lang } = useWords();
  // the brief's words by a key built at run time (a routine's schedule, an app's name)
  const say = (key: string, p?: Record<string, string | number>) => t(key as MessageKey, p);
  const { c } = useTheme();
  const s = useStyles();
  const bots = useApp((m) => m.data.bots);
  const connected = useApp((m) => isConnected(m.conn));
  const allowed = useApp(canChange);
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const list = useMemo(() => hireables(catalogue, lang, bots), [catalogue, lang, bots]);
  const [open, setOpen] = useState<StarterCard | null>(null);
  const [level, setLevel] = useState<Level>('auto');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // the computer's agents, so "Runs on its own" can say when the engine's commands skip the countdown
  const [engineList, setEngineList] = useState<{ providers: Engine[]; defaultProviderId: string | undefined } | null>(null);
  useEffect(() => {
    if (!connected) return;
    let live = true;
    engines().then((e) => { if (live) setEngineList(e); }, () => undefined);
    return () => { live = false; };
  }, [connected]);

  const show = (card: StarterCard) => {
    haptics.tick();
    setOpen(card);
    // the starter's own: one that asks before it writes or runs anything asks; one that never needs to runs on its own
    setLevel(card.asks.length > 0 ? 'auto' : 'bypassPermissions');
    setError(null);
  };
  // opened on one starter (the marketplace's Agents): its sheet comes up at once
  const { starter } = useLocalSearchParams<{ starter?: string }>();
  useEffect(() => {
    const card = starter ? list.find((h) => h.card.id === starter)?.card : undefined;
    if (card) show(card);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [starter]);

  const go = async (card: StarterCard) => {
    setBusy(true);
    setError(null);
    try {
      const id = await hire(card.id, level);
      haptics.success();
      setOpen(null);
      router.replace({ pathname: '/bot/[id]', params: { id } });
    } catch (e) {
      haptics.error();
      setError(e instanceof NoEngine ? t('hire.noEngine') : t('hire.failed', { error: t(errorKey(e)) }));
    } finally {
      setBusy(false);
    }
  };

  const work = (open?.work ?? '').split('\n').map((l) => l.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean);
  const blocked = !connected ? t('hire.offline') : !allowed ? t('hire.limited') : null;
  const hiredAlready = open ? list.find((h) => h.card.id === open.id)?.hired : false;

  return (
    <Screen edges={['top', 'bottom']}>
      <Stack.Screen options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      <Header back title={t('hire.title')} subtitle={t('hire.subtitle')} />
      <FlatList
        data={list}
        keyExtractor={(h) => h.card.id}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md }}
        ListFooterComponent={
          <Pressable accessibilityRole="button" accessibilityLabel={t('agentShare.add.row')} onPress={() => router.push('/agent/add')} style={({ pressed }) => [s.card, s.shared, pressed && { backgroundColor: c.surface2 }]}>
            <Icon name="link" size={22} color={c.fg2} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText weight="semibold">{t('agentShare.add.row')}</AppText>
              <AppText size="small" tone="muted">{t('agentShare.add.row.hint')}</AppText>
            </View>
            <Icon name="chevron-right" size={18} color={c.faint} />
          </Pressable>
        }
        renderItem={({ item: { card, hired } }) => (
          <Pressable accessibilityRole="button" accessibilityLabel={`${card.name}. ${card.role}`} onPress={() => show(card)} style={({ pressed }) => [s.card, pressed && { backgroundColor: c.surface2 }]}>
            <BotFace bot={faceOf(card)} size={56} />
            <View style={{ flex: 1, gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <AppText weight="semibold" auto numberOfLines={1} style={{ flexShrink: 1 }}>{card.name}</AppText>
                {hired ? <Pill tone="success" label={t('hire.onTeam')} /> : null}
              </View>
              <AppText size="small" tone="muted" auto numberOfLines={2}>{card.role}</AppText>
              <View style={s.chips}>
                {card.skills.slice(0, 3).map((sk) => <View key={sk.id} style={s.chip}><AppText size="note" tone="fg2" auto numberOfLines={1}>{sk.title}</AppText></View>)}
              </View>
            </View>
          </Pressable>
        )}
      />
      <Sheet open={!!open} onClose={() => { if (!busy) setOpen(null); }}>
        {open ? (
          <>
            <View style={{ alignItems: 'center', gap: space.sm }}>
              <BotFace bot={faceOf(open)} size={88} />
              <AppText weight="bold" size="heading" auto style={{ textAlign: 'center' }}>{open.name}</AppText>
              <AppText tone="muted" auto style={{ textAlign: 'center' }}>{open.role}</AppText>
            </View>
            {work.length ? (
              <View style={{ gap: space.xs }}>
                <AppText size="small" weight="semibold" tone="muted">{t('hire.work', { name: open.name })}</AppText>
                {work.map((w, i) => (
                  <View key={i} style={{ flexDirection: 'row', gap: space.sm }}>
                    <AppText tone="muted">•</AppText>
                    <AppText size="small" tone="fg2" auto style={{ flex: 1 }}>{w}</AppText>
                  </View>
                ))}
              </View>
            ) : null}
            {open.skills.length ? (
              <View style={{ gap: space.xs }}>
                <AppText size="small" weight="semibold" tone="muted">{t('hire.skills')}</AppText>
                <View style={s.chips}>{open.skills.map((sk) => <View key={sk.id} style={s.chip}><AppText size="small" tone="fg2" auto>{sk.title}</AppText></View>)}</View>
              </View>
            ) : null}
            {open.apps.length ? (
              <View style={{ gap: space.xs }}>
                <AppText size="small" weight="semibold" tone="muted">{t('brief.apps')}</AppText>
                <View style={s.chips}>{open.apps.map((a) => <View key={a} style={s.chip}><AppText size="small" tone="fg2" auto>{appWords(a, say)}</AppText></View>)}</View>
              </View>
            ) : null}
            {open.routines.length ? (
              <View style={{ gap: space.sm }}>
                <AppText size="small" weight="semibold" tone="muted">{t('brief.routines')}</AppText>
                {open.routines.map((r, i) => (
                  <View key={i} style={{ gap: 1 }}>
                    <AppText size="small" weight="semibold" auto>{r.name || r.what}</AppText>
                    <AppText size="note" tone="muted">{whenWords(r.when, say, tn)}</AppText>
                    {r.name && r.what ? <AppText size="small" tone="fg2" auto numberOfLines={3}>{r.what}</AppText> : null}
                  </View>
                ))}
              </View>
            ) : null}
            <View style={{ gap: space.xs }}>
              <AppText size="small" weight="semibold" tone="muted">{t('hire.level', { name: open.name })}</AppText>
              <LevelChoice value={level} onChange={setLevel} disabled={busy} />
              <AppText size="note" tone="muted">{t('level.desktop')}</AppText>
              {engineList ? <LevelWarning level={level} providerId={hireEngineOf(open, engineList.providers, engineList.defaultProviderId)} providers={engineList.providers} /> : null}
            </View>
            {error ? <AppText size="small" tone="danger">{error}</AppText> : null}
            {blocked ? <AppText size="small" tone="muted">{blocked}</AppText> : null}
            {hiredAlready ? <AppText size="small" tone="muted">{t('hire.onTeam')}</AppText> : null}
            <Button label={busy ? t('hire.hiring', { name: open.name }) : t('hire.hireName', { name: open.name })} busy={busy} disabled={!!blocked} onPress={() => { void go(open); }} />
            {busy ? <ActivityIndicator color={c.muted} /> : null}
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
  // LABIB: Add a shared agent, under the starters
  shared: { marginTop: space.md, backgroundColor: 'transparent', borderStyle: 'dashed', borderWidth: 1.5, borderColor: t.c.border },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  chip: { backgroundColor: t.c.surface2, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2, maxWidth: 180 },
}));
