/**
 * An app's sign-in came back to this phone (`labib://apps/signed-in?code=…&state=…`, opened by Labib's site): what it
 * brought goes to the computer this phone is on, which started it and keeps the sign-in, and this says how it went.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { appSignInFromParams } from '../../src/core/appSignIn';
import { isConnected } from '../../src/core/conn';
import { haptics } from '../../src/platform/haptics';
import { finishAppSignIn } from '../../src/platform/team';
import { useApp, useWords } from '../../src/ui/hooks';
import { Icon } from '../../src/ui/Icon';
import { AppText, Button, Header, Screen } from '../../src/ui/kit';
import { space, useTheme } from '../../src/ui/theme';

/** how long the computer's line may take to come back (the browser was in front) before this gives up */
const WAIT_MS = 45_000;

export default function AppSignedIn() {
  const params = useLocalSearchParams<{ code?: string; state?: string; error?: string }>();
  const router = useRouter();
  const { t } = useWords();
  const { c } = useTheme();
  const connected = useApp((m) => isConnected(m.conn));
  const [how, setHow] = useState<'working' | 'done' | 'failed'>('working');
  // once for each return: a code is good for one use
  const sent = useRef('');
  const back = appSignInFromParams(params);
  const key = back ? JSON.stringify(back) : '';

  useEffect(() => {
    if (!back) { setHow('failed'); return; }
    if (sent.current === key) return;
    setHow('working');
    if (!connected) {
      const timer = setTimeout(() => setHow('failed'), WAIT_MS);
      return () => clearTimeout(timer);
    }
    sent.current = key;
    void finishAppSignIn(back).catch(() => false).then((ok) => {
      setHow(ok ? 'done' : 'failed');
      if (ok) haptics.success(); else haptics.error();
    });
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, connected]);

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back={false} title={t('appSignIn.title')} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl }} accessibilityLiveRegion="polite">
        {how === 'working' ? <ActivityIndicator size="large" color={c.accent} /> : <Icon name={how === 'done' ? 'check' : 'info'} size={40} color={how === 'done' ? c.success : c.muted} />}
        <AppText weight="semibold" size="lead" style={{ textAlign: 'center' }}>{t(how === 'working' ? 'appSignIn.working' : how === 'done' ? 'appSignIn.done' : 'appSignIn.failed')}</AppText>
        {how === 'working' ? null : <AppText tone="muted" style={{ textAlign: 'center' }}>{t(how === 'done' ? 'appSignIn.doneBody' : 'appSignIn.failedBody')}</AppText>}
        {how === 'working' ? null : <Button label={t('appSignIn.toApps')} onPress={() => router.replace('/plugins/all')} style={{ marginTop: space.sm }} />}
      </View>
    </Screen>
  );
}
