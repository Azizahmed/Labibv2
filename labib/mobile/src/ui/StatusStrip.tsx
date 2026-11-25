/** A line under the header while the phone is not connected to its computer: what is happening, and Try again when it can help. */
import { Pressable, StyleSheet, View } from 'react-native';
import { connLabel } from '../core/conn';
import { retryConnection } from '../platform/app';
import { useApp, useWords } from './hooks';
import { AppText, Dot } from './kit';
import { color, space } from './theme';

export function StatusStrip() {
  const conn = useApp((m) => m.conn);
  const { t } = useWords();
  if (conn.phase === 'connected' || conn.phase === 'none') return null;
  const tone = conn.phase === 'offline' || conn.phase === 'unauthorized' || conn.phase === 'incompatible' ? 'danger' : 'accent';
  const canRetry = conn.phase === 'offline' || conn.phase === 'reconnecting';
  return (
    <View style={styles.strip} accessibilityRole="alert">
      <Dot tone={tone} />
      <AppText size="small" tone="dim" style={{ flex: 1 }}>{t(connLabel(conn))}</AppText>
      {canRetry ? (
        <Pressable onPress={retryConnection} hitSlop={10} accessibilityRole="button">
          <AppText size="small" weight="semibold" tone="accent">{t('common.retry')}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginHorizontal: space.lg, marginBottom: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, backgroundColor: color.raised, borderRadius: 10 },
});
