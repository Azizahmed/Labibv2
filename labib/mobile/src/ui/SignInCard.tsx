/**
 * A browser asking to sign in to the person's account (Labib in Chrome): which browser, the code it shows, the time left,
 * and the two answers. In the approvals, and as a sheet over any screen, since a request ends within three minutes.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { signInView, timeLeft } from '../core/signIn';
import type { SignInItem } from '../core/store';
import { answerSignIn } from '../platform/app';
import { haptics } from '../platform/haptics';
import { useApp, useWords } from './hooks';
import { AppText, Button } from './kit';
import { Sheet } from './Sheet';
import { makeStyles, radius, space } from './theme';

export function SignInCard({ item }: { item: SignInItem }) {
  const { t } = useWords();
  const s = useStyles();
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null);
  const [failed, setFailed] = useState<'gone' | 'failed' | null>(null);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const v = signInView(item);
  const left = timeLeft(item.expiresAt, now);
  const answer = async (approve: boolean) => {
    setBusy(approve ? 'yes' : 'no');
    setFailed(null);
    const r = await answerSignIn(item.id, approve);
    // answered: the card goes with the computer's `signin.changed`
    if (r === 'ok') { if (approve) haptics.success(); else haptics.tick(); } else { haptics.error(); setFailed(r); setBusy(null); }
  };
  const over = !left || failed === 'gone';
  return (
    <View style={{ gap: space.md }} accessibilityLiveRegion="polite">
      <View style={{ gap: 2 }}>
        <AppText weight="semibold" size="heading">{t(v.title)}</AppText>
        <AppText>{t(v.body, { device: v.device })}</AppText>
        {v.detail ? <AppText size="small" tone="muted">{v.detail}</AppText> : null}
      </View>
      <View style={s.code}>
        <AppText style={s.digits} weight="semibold" accessibilityLabel={item.code.split('').join(' ')}>{v.code}</AppText>
        <AppText size="small" tone="muted" style={{ textAlign: 'center' }}>{t('signIn.code')}</AppText>
      </View>
      <AppText size="small" tone="muted">{t('signIn.warn')}</AppText>
      {failed || !left ? <AppText size="small" tone="danger">{t(failed === 'failed' ? 'signIn.failed' : 'signIn.gone')}</AppText> : <AppText size="note" tone="muted">{t('signIn.left', { time: left })}</AppText>}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button style={{ flex: 1 }} variant="secondary" label={t('signIn.refuse')} haptic={false} busy={busy === 'no'} disabled={!!busy || over} onPress={() => void answer(false)} />
        <Button style={{ flex: 1 }} variant="strong" label={t('signIn.approve')} haptic={false} busy={busy === 'yes'} disabled={!!busy || over} onPress={() => void answer(true)} />
      </View>
    </View>
  );
}

export function SignInSheet() {
  const first = useApp((m) => m.data.signIns[0]);
  // put aside by the person: it stays in the approvals until it ends
  const [aside, setAside] = useState<string | null>(null);
  return (
    <Sheet open={!!first && aside !== first.id} onClose={() => setAside(first?.id ?? null)} hideHeader>
      {first ? <SignInCard key={first.id} item={first} /> : null}
    </Sheet>
  );
}

const useStyles = makeStyles((t) => ({
  code: { backgroundColor: t.c.surface2, borderRadius: radius.controlLg, paddingVertical: space.lg, paddingHorizontal: space.md, alignItems: 'center', gap: space.sm },
  // digits read left to right in either language
  digits: { fontSize: 34, lineHeight: 42, letterSpacing: 2, writingDirection: 'ltr', fontVariant: ['tabular-nums'] },
}));
