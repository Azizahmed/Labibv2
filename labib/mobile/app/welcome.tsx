/**
 * The first screen, shown while this phone has no computer: the two ways in with a Labib account (a new one, with a
 * cloud computer of their own; or the one they have), and, below them, a code from Labib on the person's own computer.
 */
import { Redirect, useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { StartPath } from '../src/core/cloudStart';
import { hasComputer } from '../src/platform/app';
import { cloud } from '../src/platform/cloud';
import { haptics } from '../src/platform/haptics';
import { Front, FrontHead, Or } from '../src/ui/Front';
import { useApp, useWords } from '../src/ui/hooks';
import { Icon } from '../src/ui/Icon';
import { AppText } from '../src/ui/kit';
import { Way } from '../src/ui/start/parts';
import { makeStyles, space, useTheme } from '../src/ui/theme';

export default function Welcome() {
  const router = useRouter();
  const { t, rtl } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const paired = useApp(hasComputer);
  const start = (path: StartPath) => { cloud.choosePath(path); router.push('/start'); };
  if (paired) return <Redirect href="/" />;
  return (
    <Front>
      <FrontHead title={t('welcome.title')} line={t('welcome.body')} />
      <View style={{ gap: space.md }}>
        <Way main icon="sparkle" title={t('welcome.new')} hint={t('welcome.new.hint')} onPress={() => start('new')} />
        <Way icon="cloud" title={t('welcome.existing')} hint={t('welcome.existing.hint')} onPress={() => start('existing')} />
      </View>
      <Or label={t('start.or')} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('welcome.pair')} accessibilityHint={t('welcome.pair.hint')} onPress={() => { haptics.press(); router.push('/pair'); }} style={({ pressed }) => [s.pair, pressed && { opacity: 0.6 }]}>
        <Icon name="qr" size={20} color={c.fg2} />
        <View style={{ flex: 1 }}>
          <AppText weight="medium">{t('welcome.pair')}</AppText>
          <AppText size="small" tone="muted">{t('welcome.pair.hint')}</AppText>
        </View>
        <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />
      </Pressable>
    </Front>
  );
}

const useStyles = makeStyles(() => ({
  pair: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48, paddingHorizontal: space.xs },
}));
