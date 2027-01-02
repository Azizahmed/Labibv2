/** The browser came back from signing in (`labib://cloud/signed-in?code=…&state=…`): the sign-in is finished, then app/start.tsx goes on. */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator } from 'react-native';
import { cloudErrorKey, signedInFromParams } from '../../src/core/cloudStart';
import { cloud } from '../../src/platform/cloud';
import { Front, FrontHead } from '../../src/ui/Front';
import { useWords } from '../../src/ui/hooks';
import { useTheme } from '../../src/ui/theme';

export default function SignedIn() {
  const params = useLocalSearchParams<{ code?: string; state?: string; error?: string }>();
  const router = useRouter();
  const { t } = useWords();
  const { c } = useTheme();
  const back = signedInFromParams(params);
  const key = back ? `${back.state}:${back.code}` : '';
  useEffect(() => {
    let live = true;
    const go = (err?: string) => { if (live) router.dismissTo({ pathname: '/start', params: err ? { err } : {} }); };
    if (!back) { go('start.err.stale'); return; }
    cloud.finishSignIn(back).then(() => go(), (e: unknown) => go(cloud.store.get().signedIn ? undefined : cloudErrorKey(e)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (
    <Front top={{ eyes: 'open' }}>
      <FrontHead title={t('start.signingIn')} />
      <ActivityIndicator color={c.accent} size="large" />
    </Front>
  );
}
