/**
 * Create / hire an agent or team sheet: the chosen character, name pill with dice randomizer,
 * the twenty characters & the twelve backgrounds (Custom), or searchable Marketplace Agents and Teams.
 */
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { BACKDROPS, BACKDROP_WORDS, COLOURS, PORTRAITS, PORTRAIT_COLOUR, PORTRAIT_WORDS, followName, genderOfName, portraitStyle, surpriseRandom, swatchOf, type AvatarStyle, type Portrait } from '@labib/avatar/core';
import { faceToStyle, foldForSearch } from '@labib/catalogue';
import { errorKey, isConnected } from '../core/conn';
import { hireables, hireableTeams, NoEngine } from '../core/team';
import { bundledCatalogue } from '../platform/catalogue';
import { haptics } from '../platform/haptics';
import { canChange, createCustomBot } from '../platform/team';
import { BotFace } from './BotFace';
import { useApp, useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Button, CircleButton, Field, Pill, SearchPill } from './kit';
import { Segmented } from './Segmented';
import { Sheet } from './Sheet';
import { makeStyles, radius, space, useTheme } from './theme';

type Tab = 'custom' | 'agents' | 'teams';

const NAMES_EN = ['Noor', 'Sama', 'Rami', 'Zayd', 'Lina', 'Fares', 'Tala', 'Tariq'] as const;
const NAMES_AR = ['نور', 'سما', 'رامي', 'زيد', 'لينا', 'فارس', 'تالا', 'طارق'] as const;

export function NewAgentSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { t, tn, lang, rtl } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const bots = useApp((m) => m.data.bots);
  const groups = useApp((m) => m.data.groups);
  const connected = useApp((m) => isConnected(m.conn));
  const allowed = useApp(canChange);
  const catalogue = useMemo(() => bundledCatalogue(), []);
  const starters = useMemo(() => hireables(catalogue, lang, bots), [catalogue, lang, bots]);
  const teams = useMemo(() => hireableTeams(catalogue, lang, groups, bots), [catalogue, lang, groups, bots]);

  const [tab, setTab] = useState<Tab>('custom');
  const [previewStyle, setPreviewStyle] = useState<AvatarStyle>(() => surpriseRandom());
  // the face drawn or picked last: a typed name takes a face of its gender from it (@labib/avatar gender.ts)
  const [chosen, setChosen] = useState<AvatarStyle>(previewStyle);
  const [named, setNamed] = useState('');
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // its background: the one picked, else the one the character was drawn on
  const previewColour = previewStyle.colour !== null ? COLOURS[previewStyle.colour]! : PORTRAIT_COLOUR[previewStyle.character as Portrait];

  const q = foldForSearch(query);
  const filteredStarters = useMemo(
    () => (q ? starters.filter(({ card }) => foldForSearch(`${card.name} ${card.role} ${card.tags.join(' ')}`).includes(q)) : starters),
    [starters, q],
  );
  const filteredTeams = useMemo(
    () => (q
      ? teams.filter(({ card }) => foldForSearch(`${card.title} ${card.description} ${card.members.map((m) => m.name).join(' ')} ${card.tags.join(' ')}`).includes(q))
      : teams),
    [teams, q],
  );

  const wear = (style: AvatarStyle) => { setChosen(style); setPreviewStyle(style); };
  const type = (next: string) => {
    setName(next);
    setError(null);
    if (!genderOfName(next)) return;
    setPreviewStyle(followName(previewStyle, chosen, named, next));
    setNamed(next);
  };

  const roll = () => {
    haptics.tick();
    const pool = lang === 'ar' ? NAMES_AR : NAMES_EN;
    const nextName = pool[Math.floor(Math.random() * pool.length)] ?? 'Noor';
    wear(surpriseRandom(previewStyle, Math.random, genderOfName(nextName)));
    setName(nextName);
    setNamed(nextName);
    setError(null);
  };

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const id = await createCustomBot({ name: trimmed, avatarStyle: previewStyle, color: previewColour, level: 'auto' });
      haptics.success();
      setName('');
      onClose();
      router.push({ pathname: '/bot/[id]', params: { id } });
    } catch (e) {
      haptics.error();
      setError(e instanceof NoEngine ? t('hire.noEngine') : t('newAgent.failed', { error: t(errorKey(e)) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={() => { if (!busy) onClose(); }} title={t('newAgent.title')}>
      <Segmented
        kind="tabs"
        fill
        label={t('newAgent.title')}
        value={tab}
        onChange={setTab}
        items={[
          { id: 'custom', label: t('newAgent.tab.custom') },
          { id: 'agents', label: t('newAgent.tab.agents') },
          { id: 'teams', label: t('newAgent.tab.teams') },
        ]}
      />

      {tab === 'custom' ? (
        <View style={{ gap: space.md }}>
          <View style={s.preview}>
            <BotFace bot={{ id: 'new-preview', color: previewColour, avatarStyle: previewStyle }} size={88} />
          </View>

          <View style={s.nameRow}>
            <Field
              value={name}
              onChangeText={type}
              placeholder={t('newAgent.namePlaceholder')}
              style={s.nameField}
              returnKeyType="done"
            />
            <CircleButton icon="dice" label={t('newAgent.randomize')} onPress={roll} size={46} />
          </View>

          <View style={s.shapeGrid}>
            {PORTRAITS.map((p) => {
              const active = p === previewStyle.character;
              return (
                <Pressable
                  key={p}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  accessibilityLabel={PORTRAIT_WORDS[lang][p]}
                  onPress={() => { haptics.tick(); wear(portraitStyle(p)); }}
                  style={[s.shapeTile, active && { backgroundColor: c.surface2, borderColor: c.accent }]}
                >
                  <BotFace bot={{ id: `pick-${p}`, color: PORTRAIT_COLOUR[p], avatarStyle: portraitStyle(p) }} size={48} />
                </Pressable>
              );
            })}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.swatchRow}>
            {BACKDROPS.map((n) => {
              const active = n === swatchOf(previewStyle);
              return (
                <Pressable
                  key={n}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  accessibilityLabel={BACKDROP_WORDS[lang][n]}
                  onPress={() => { haptics.tick(); wear({ ...previewStyle, colour: n }); }}
                  style={[s.swatch, { backgroundColor: COLOURS[n], borderWidth: 1, borderColor: c.border }, active && { borderWidth: 2.5, borderColor: c.fg }]}
                >
                  {active ? <Icon name="check" size={14} color={n === 23 || n === 20 ? '#26262c' : '#ffffff'} strokeWidth={2.6} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>

          {!connected ? <AppText size="small" tone="muted">{t('hire.offline')}</AppText> : !allowed ? <AppText size="small" tone="muted">{t('hire.limited')}</AppText> : null}
          {error ? <AppText size="small" tone="danger">{error}</AppText> : null}

          <Button
            label={busy ? t('newAgent.creating') : t('newAgent.create')}
            busy={busy}
            disabled={!name.trim() || !connected || !allowed}
            onPress={() => { void create(); }}
            style={{ borderRadius: radius.pill }}
          />
        </View>
      ) : tab === 'agents' ? (
        <View style={{ gap: space.sm }}>
          <SearchPill value={query} onChangeText={setQuery} placeholder={t('newAgent.searchAgents')} />
          {filteredStarters.map(({ card, hired }) => (
            <Pressable
              key={card.id}
              accessibilityRole="button"
              accessibilityLabel={`${card.name}. ${card.role}`}
              onPress={() => {
                haptics.tick();
                onClose();
                router.push({ pathname: '/hire', params: { starter: card.id, tab: 'agents' } });
              }}
              style={({ pressed }) => [s.starterRow, pressed && { backgroundColor: c.surface2 }]}
            >
              <BotFace bot={{ id: `starter-${card.id}`, color: '', avatarStyle: faceToStyle(card.face) }} size={44} />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <AppText weight="semibold" auto numberOfLines={1} style={{ flexShrink: 1 }}>{card.name}</AppText>
                  {hired ? <Pill tone="success" label={t('hire.onTeam')} /> : null}
                </View>
                <AppText size="small" tone="muted" auto numberOfLines={2}>{card.role}</AppText>
              </View>
              <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />
            </Pressable>
          ))}
          {filteredStarters.length === 0 ? <AppText tone="muted" style={{ textAlign: 'center', padding: space.md }}>{t('plugins.none')}</AppText> : null}
          <Button
            variant="secondary"
            icon="apps-plus"
            label={t('newAgent.browseMarketplace')}
            onPress={() => {
              haptics.tick();
              onClose();
              router.push({ pathname: '/hire', params: { tab: 'agents' } });
            }}
            style={{ borderRadius: radius.pill }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('agentShare.add.row')}
            onPress={() => {
              haptics.tick();
              onClose();
              router.push('/agent/add');
            }}
            style={({ pressed }) => [s.starterRow, pressed && { backgroundColor: c.surface2 }]}
          >
            <View style={s.linkIcon}><Icon name="link" size={18} color={c.fg2} /></View>
            <View style={{ flex: 1, gap: 1 }}>
              <AppText weight="semibold">{t('agentShare.add.row')}</AppText>
              <AppText size="small" tone="muted">{t('agentShare.add.row.hint')}</AppText>
            </View>
            <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />
          </Pressable>
        </View>
      ) : (
        <View style={{ gap: space.sm }}>
          <SearchPill value={query} onChangeText={setQuery} placeholder={t('newAgent.searchTeams')} />
          {filteredTeams.map(({ card, hired }) => (
            <Pressable
              key={card.id}
              accessibilityRole="button"
              accessibilityLabel={`${card.title}. ${card.description}`}
              onPress={() => {
                haptics.tick();
                onClose();
                router.push({ pathname: '/hire', params: { team: card.id, tab: 'teams' } });
              }}
              style={({ pressed }) => [s.starterRow, pressed && { backgroundColor: c.surface2 }]}
            >
              <View style={s.teamFaces}>
                {card.members.slice(0, 3).map((m, i) => (
                  <View key={`${card.id}-${m.name}-${i}`} style={i > 0 ? { marginStart: -14 } : undefined}>
                    <BotFace bot={{ id: `team-${card.id}-${i}`, color: '', avatarStyle: faceToStyle(m.face) }} size={34} />
                  </View>
                ))}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' }}>
                  <AppText weight="semibold" auto numberOfLines={1} style={{ flexShrink: 1 }}>{card.title}</AppText>
                  <Pill tone="muted" label={tn('groups.members', card.members.length)} />
                  {hired ? <Pill tone="success" label={t('hire.onTeam')} /> : null}
                </View>
                <AppText size="small" tone="muted" auto numberOfLines={2}>{card.description}</AppText>
              </View>
              <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />
            </Pressable>
          ))}
          {filteredTeams.length === 0 ? <AppText tone="muted" style={{ textAlign: 'center', padding: space.md }}>{t('plugins.none')}</AppText> : null}
          <Button
            variant="secondary"
            icon="groups"
            label={t('hire.team.browseTeams')}
            onPress={() => {
              haptics.tick();
              onClose();
              router.push({ pathname: '/hire', params: { tab: 'teams' } });
            }}
            style={{ borderRadius: radius.pill }}
          />
        </View>
      )}
    </Sheet>
  );
}

const useStyles = makeStyles((t) => ({
  preview: { alignItems: 'center', paddingVertical: space.xs },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  nameField: { flex: 1, borderRadius: radius.pill, textAlign: 'center' },
  shapeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, justifyContent: 'center' },
  shapeTile: {
    width: 58, height: 58, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.5, borderColor: 'transparent',
  },
  swatchRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs, paddingHorizontal: space.xs },
  swatch: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  starterRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm,
    paddingVertical: space.sm, borderRadius: radius.card, minHeight: 60,
  },
  teamFaces: { flexDirection: 'row', alignItems: 'center', minWidth: 56, justifyContent: 'center' },
  linkIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: t.c.surface2, alignItems: 'center', justifyContent: 'center' },
}));
