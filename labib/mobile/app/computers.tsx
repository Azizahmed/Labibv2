/** The computers this phone is paired with: switch between them, pair another, or let one go. */
import { PAIRED_COMPUTERS_MAX } from '@appubot/protocol';
import { useRouter } from 'expo-router';
import { Alert, FlatList, Pressable, View } from 'react-native';
import { connLabel, routeLabel } from '../src/core/conn';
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
  const full = file.computers.length >= PAIRED_COMPUTERS_MAX;

  const confirmUnpair = (id: string, name: string) =>
    Alert.alert(t('computers.unpair.title', { name }), t('computers.unpair.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('computers.unpair'), style: 'destructive', onPress: () => { void unpair(id); } },
    ]);

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title={t('computers.title')} />
      <FlatList
        data={file.computers}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm, paddingTop: space.sm }}
        renderItem={({ item }) => {
          const active = item.id === file.activeId;
          const tone = conn.phase === 'connected' ? 'success' : conn.phase === 'offline' || conn.phase === 'unauthorized' ? 'danger' : 'attention';
          return (
            <Pressable
              accessibilityRole="button" accessibilityState={{ selected: active }} accessibilityLabel={item.name}
              onPress={() => { haptics.tick(); void switchComputer(item.id).then(() => router.replace('/')); }}
              style={({ pressed }) => [s.row, active && { borderColor: c.accent }, pressed && { opacity: 0.85 }]}
            >
              <View style={[s.icon, active && { backgroundColor: c.accentSoft }]}><Icon name="monitor" size={22} color={active ? c.accentStrong : c.muted} /></View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText weight="semibold" numberOfLines={1} auto>{item.name}</AppText>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {active ? <Dot tone={tone} size={7} /> : null}
                  <AppText size="small" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {active ? `${t(connLabel(conn))}${'route' in conn && conn.route ? ` · ${t(routeLabel(conn.route))}` : ''}` : t('computers.tapToSwitch')}
                  </AppText>
                </View>
              </View>
              <IconButton icon="x" label={`${t('computers.unpair')}: ${item.name}`} tone="plain" size={36} onPress={() => confirmUnpair(item.id, item.name)} />
            </Pressable>
          );
        }}
      />
      <View style={{ padding: space.lg, gap: space.sm }}>
        {full ? <AppText size="small" tone="muted" style={{ textAlign: 'center' }}>{t('computers.full', { max: PAIRED_COMPUTERS_MAX })}</AppText> : null}
        <Button label={t('computers.add')} icon="plus" disabled={full} onPress={() => router.push('/pair')} />
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: t.c.raised, borderRadius: radius.card, padding: space.md, borderWidth: 1.5, borderColor: t.c.hairline, minHeight: 72 },
  icon: { width: 44, height: 44, borderRadius: radius.controlLg, backgroundColor: t.c.surface2, alignItems: 'center', justifyContent: 'center' },
}));
