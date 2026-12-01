/**
 * The first run: what Labib is (bots that work on your computer; this phone is their screen), what the phone does for
 * you, and one button to pair. Shown whenever no computer is paired; the pairing screen does the rest.
 */
import { useRouter } from 'expo-router';
import { Image, ScrollView, View } from 'react-native';
import { haptics } from '../src/platform/haptics';
import { useWords } from '../src/ui/hooks';
import { Icon, type IconName } from '../src/ui/Icon';
import { AppText, Button, Screen } from '../src/ui/kit';
import { makeStyles, radius, space, useTheme } from '../src/ui/theme';

const POINTS: { icon: IconName; key: 'welcome.point.chat' | 'welcome.point.approve' | 'welcome.point.private' }[] = [
  { icon: 'bots', key: 'welcome.point.chat' },
  { icon: 'approvals', key: 'welcome.point.approve' },
  { icon: 'lock', key: 'welcome.point.private' },
];

export default function Welcome() {
  const router = useRouter();
  const { t } = useWords();
  const { c, scheme } = useTheme();
  const s = useStyles();
  return (
    <Screen edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={s.page}>
        <View style={s.hero}>
          <Image
            source={scheme === 'dark' ? require('@labib/brand/assets/labib-logo-transparent.png') : require('../assets/brand/logo-on-light.png')}
            style={s.logo} resizeMode="contain" accessibilityLabel={t('welcome.logo')}
          />
          <AppText weight="bold" size="hero" style={{ textAlign: 'center' }}>{t('welcome.title')}</AppText>
          <AppText tone="muted" size="lead" style={{ textAlign: 'center' }}>{t('welcome.body')}</AppText>
        </View>
        <View style={s.points}>
          {POINTS.map((p) => (
            <View key={p.key} style={s.point}>
              <View style={s.pointIcon}><Icon name={p.icon} size={20} color={c.accentStrong} /></View>
              <AppText style={{ flex: 1 }} weight="medium">{t(p.key)}</AppText>
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={s.foot}>
        <Button label={t('welcome.start')} icon="qr" onPress={() => { haptics.press(); router.push('/pair'); }} haptic={false} />
        <AppText size="small" tone="muted" style={{ textAlign: 'center' }}>{t('welcome.needs')}</AppText>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  page: { flexGrow: 1, justifyContent: 'center', padding: space.xl, gap: space.xxl },
  hero: { alignItems: 'center', gap: space.md },
  logo: { width: 230, height: 128 },
  points: { gap: space.md },
  point: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: t.c.surface2 },
  pointIcon: { width: 40, height: 40, borderRadius: radius.controlLg, backgroundColor: t.c.accentSoft, alignItems: 'center', justifyContent: 'center' },
  foot: { paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.sm },
}));
