/** The computers this phone is paired with: switch between them, pair another, or let one go. */
import { PAIRED_COMPUTERS_MAX } from '@appubot/protocol';
import { useRouter } from 'expo-router';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { connLabel, routeLabel } from '../src/core/conn';
import { switchComputer, unpair } from '../src/platform/app';
import { useApp, useWords } from '../src/ui/hooks';
import { Icon } from '../src/ui/Icon';
import { AppText, Button, Dot, Header, Screen } from '../src/ui/kit';
import { color, radius, space } from '../src/ui/theme';

export default function Computers() {
  const router = useRouter();
  const { t } = useWords();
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
        keyExtractor={(c) => c.id}
        contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm }}
        renderItem={({ item }) => {
          const active = item.id === file.activeId;
          return (
            <Pressable accessibilityRole="button" onPress={() => { void switchComputer(item.id).then(() => router.replace('/')); }} style={[styles.row, active && styles.active]}>
              <View style={styles.icon}><Icon name="monitor" size={22} color={active ? color.accentHi : color.dim} /></View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText weight="semibold" numberOfLines={1} auto>{item.name}</AppText>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  {active ? <Dot tone={conn.phase === 'connected' ? 'ok' : conn.phase === 'offline' || conn.phase === 'unauthorized' ? 'danger' : 'accent'} /> : null}
                  <AppText size="small" tone="dim" numberOfLines={1}>
                    {active ? `${t(connLabel(conn))}${'route' in conn && conn.route ? ` · ${t(routeLabel(conn.route))}` : ''}` : t('computers.tapToSwitch')}
                  </AppText>
                </View>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={t('computers.unpair')} hitSlop={12} onPress={() => confirmUnpair(item.id, item.name)} style={styles.remove}>
                <Icon name="x" size={18} color={color.faint} />
              </Pressable>
            </Pressable>
          );
        }}
      />
      <View style={{ padding: space.lg, gap: space.sm }}>
        {full ? <AppText size="small" tone="dim" style={{ textAlign: 'center' }}>{t('computers.full', { max: PAIRED_COMPUTERS_MAX })}</AppText> : null}
        <Button label={t('computers.add')} icon="plus" disabled={full} onPress={() => router.push('/pair')} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: color.raised, borderRadius: radius.lg, padding: space.md, borderWidth: 1, borderColor: 'transparent' },
  active: { borderColor: color.accent },
  icon: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.sunken, alignItems: 'center', justifyContent: 'center' },
  remove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
});
