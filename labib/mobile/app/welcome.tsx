/**
 * The first run: what Labib is (bots that work on your computer; this phone is their screen), what the phone does for
 * you, and one button to pair. Shown whenever no computer is paired; the pairing screen does the rest.
 */
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { haptics } from '../src/platform/haptics';
import { useWords } from '../src/ui/hooks';
import { Front, FrontButton, FrontHead } from '../src/ui/Front';
import { Icon, type IconName } from '../src/ui/Icon';
import { AppText } from '../src/ui/kit';
import { makeStyles, radius, space, useTheme } from '../src/ui/theme';

const POINTS: { icon: IconName; key: 'welcome.point.chat' | 'welcome.point.approve' | 'welcome.point.private' }[] = [
  { icon: 'bots', key: 'welcome.point.chat' },
  { icon: 'approvals', key: 'welcome.point.approve' },
  { icon: 'lock', key: 'welcome.point.private' },
];

export default function Welcome() {
  const router = useRouter();
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  return (
    <Front>
      <FrontHead title={t('welcome.title')} line={t('welcome.body')} />
      <View style={s.points}>
        {POINTS.map((p) => (
          <View key={p.key} style={s.point}>
            <Icon name={p.icon} size={20} color={c.accentStrong} />
            <AppText style={{ flex: 1 }} weight="medium">{t(p.key)}</AppText>
          </View>
        ))}
      </View>
      <FrontButton label={t('welcome.start')} icon="qr" onPress={() => { haptics.press(); router.push('/pair'); }} haptic={false} />
      <AppText size="small" tone="muted">{t('welcome.needs')}</AppText>
    </Front>
  );
}

const useStyles = makeStyles((t) => ({
  points: { gap: space.md, padding: space.md, borderRadius: radius.control, backgroundColor: t.c.surface2 },
  point: { flexDirection: 'row', alignItems: 'center', gap: space.md },
}));
