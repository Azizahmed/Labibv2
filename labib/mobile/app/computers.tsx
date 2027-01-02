/** The computers this phone is paired with: switch between them, pair another, or let one go. */
import { PAIRED_COMPUTERS_MAX } from '@appubot/protocol';
import { useRouter } from 'expo-router';
import { Alert, FlatList, Pressable, View } from 'react-native';
import { connLabel, routeLabel } from '../src/core/conn';
import { entriesOf, isCloudCopy, runsLine } from '../src/core/oneLabib';
import { switchComputer, unpair } from '../src/platform/app';
import { haptics } from '../src/platform/haptics';
import { useApp, useWords } from '../src/ui/hooks';
import { Icon } from '../src/ui/Icon';
import { AppText, Button, Dot, Header, IconButton, Screen } from '../src/ui/kit';
import { makeStyles, radius, space, useTheme } from '../src/ui/theme';

export default function Computers() {
  const router = useRouter();
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const file = useApp((m) => m.computers);
  const conn = useApp((m) => m.conn);
  const runs = runsLine(useApp((m) => m.runs));
  const full = file.computers.length >= PAIRED_COMPUTERS_MAX;

  const confirmUnpair = (id: string, name: string, one: boolean) =>
    Alert.alert(t('computers.unpair.title', { name }), t(one ? 'one.unpair.body' : 'computers.unpair.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('computers.unpair'), style: 'destructive', onPress: () => { void unpair(id); } },
    ]);

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title={t('computers.title')} />
      <FlatList showsVerticalScrollIndicator={false}
        data={entriesOf(file)}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm, paddingTop: space.sm }}
        renderItem={({ item }) => {
          const active = item.computers.some((x) => x.id === file.activeId);
          const first = item.computers[0]!;
          const name = item.one ? t('one.name') : first.name;
          const tone = conn.phase === 'connected' ? 'success' : conn.phase === 'offline' || conn.phase === 'unauthorized' ? 'danger' : 'attention';
          return (
            <Pressable
              accessibilityRole="button" accessibilityState={{ selected: active }} accessibilityLabel={name}
              onPress={() => { haptics.tick(); void (active ? Promise.resolve() : switchComputer(first.id)).then(() => router.replace('/')); }}
              style={({ pressed }) => [s.card, active && { borderColor: c.accent }, pressed && { opacity: 0.85 }]}
            >
              <View style={s.row}>
                <View style={[s.icon, active && { backgroundColor: c.accentSoft }]}><Icon name="monitor" size={22} color={active ? c.accentStrong : c.muted} /></View>
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText weight="semibold" numberOfLines={1} auto>{name}</AppText>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {active ? <Dot tone={tone} size={7} /> : null}
                    <AppText size="small" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
                      {active ? `${t(connLabel(conn))}${'route' in conn && conn.route ? ` · ${t(routeLabel(conn.route))}` : ''}` : t('computers.tapToSwitch')}
                    </AppText>
                  </View>
                  {active && runs ? <AppText size="small" tone="muted" numberOfLines={1}>{t(runs.key, runs.params)}</AppText> : null}
                </View>
                {item.one ? null : <IconButton icon="x" label={`${t('computers.unpair')}: ${name}`} tone="plain" size={36} onPress={() => confirmUnpair(first.id, name, false)} />}
              </View>
              {item.one ? (
                <View style={s.copies}>
                  <AppText size="small" tone="muted">{t(item.computers.some((x) => x.home) ? 'one.copies.home' : 'one.copies')}</AppText>
                  {item.computers.map((x) => (
                    <View key={x.id} style={s.copy}>
                      <Icon name={isCloudCopy(x) ? 'cloud' : 'laptop'} size={18} color={x.id === file.activeId ? c.accentStrong : c.muted} />
                      <AppText size="small" weight="medium" numberOfLines={1} auto style={{ flex: 1 }}>{x.name}</AppText>
                      <IconButton icon="x" label={`${t('computers.unpair')}: ${x.name}`} tone="plain" size={36} onPress={() => confirmUnpair(x.id, x.name, true)} />
                    </View>
                  ))}
                </View>
              ) : null}
            </Pressable>
          );
        }}
      />
      <View style={{ padding: space.lg, gap: space.sm }}>
        {full ? <AppText size="small" tone="muted" style={{ textAlign: 'center' }}>{t('computers.full', { max: PAIRED_COMPUTERS_MAX })}</AppText> : null}
        <Button label={t('computers.add')} icon="plus" disabled={full} onPress={() => router.push('/pair')} />
        {file.computers.some(isCloudCopy) ? null : <Button variant="secondary" label={t('account.cloud')} icon="cloud" disabled={full} onPress={() => router.push('/start')} />}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  card: { backgroundColor: t.c.raised, borderRadius: radius.card, padding: space.md, borderWidth: 1.5, borderColor: t.c.hairline, gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  copies: { gap: space.xs, borderTopWidth: 1, borderTopColor: t.c.hairline, paddingTop: space.md },
  copy: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  icon: { width: 44, height: 44, borderRadius: radius.controlLg, backgroundColor: t.c.surface2, alignItems: 'center', justifyContent: 'center' },
}));
