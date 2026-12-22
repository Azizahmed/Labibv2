/** The computer the phone shows, as a pill under a tab's title: its name and whether it is connected. Opens the computers. */
import { useRouter } from 'expo-router';
import { Pressable } from 'react-native';
import { shownName } from '../core/oneLabib';
import { haptics } from '../platform/haptics';
import { useApp, useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Dot } from './kit';
import { makeStyles, radius, space, useTheme } from './theme';

export function ComputerPill() {
  const router = useRouter();
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const one = t('one.name');
  const name = useApp((m) => shownName(m.computers, one));
  const conn = useApp((m) => m.conn);
  const tone = conn.phase === 'connected' ? 'success' : conn.phase === 'offline' || conn.phase === 'unauthorized' || conn.phase === 'incompatible' ? 'danger' : 'attention';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${t('computers.title')}: ${name}`} onPress={() => { haptics.tick(); router.push('/computers'); }} hitSlop={8} style={({ pressed }) => [s.pill, pressed && { opacity: 0.7 }]}>
      <Icon name="monitor" size={15} color={c.fg2} />
      <AppText size="small" weight="medium" tone="fg2" numberOfLines={1} auto style={{ flexShrink: 1 }}>{name}</AppText>
      <Dot tone={tone} size={7} />
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, minHeight: 32, borderRadius: radius.pill, backgroundColor: t.c.surface2, maxWidth: '100%' },
}));
