/**
 * Signing in or joining: Google in the browser, or a code sent to an email and typed here. One form for both ways in,
 * since the backend makes the account of a new email by itself; only the title follows what the person chose.
 */
import { useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { privacyPage, termsPage } from '../../core/about';
import { cloudErrorKey, isEmail, type StartPath } from '../../core/cloudStart';
import type { MessageKey } from '../../core/i18n';
import { cloud, signInWithGoogle } from '../../platform/cloud';
import { haptics } from '../../platform/haptics';
import { CodeField, FrontButton, FrontHead, Or } from '../Front';
import { useWords } from '../hooks';
import { AppText, Button, Field } from '../kit';
import { makeStyles, radius, space, tap } from '../theme';
import { ltr, Problem } from './parts';

/** Google's own mark, as its sign-in button has to show it (labib/server look.ts draws the same) */
const GOOGLE_G = '<svg viewBox="0 0 18 18"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"/><path fill="#FBBC05" d="M3.97 10.72a5.41 5.41 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33Z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"/></svg>';
/** the backend sends one code in this time (auth.ts RESEND_MS) */
const AGAIN_S = 30;

export function SignIn({ path, step, onStep, first }: { path: StartPath; step: 'start' | 'code'; onStep: (s: 'start' | 'code') => void; /** what a sign-in in the browser came back with */ first: MessageKey | null }) {
  const { t, lang } = useWords();
  const s = useStyles();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'google' | 'send' | 'code' | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(first);
  const [wait, setWait] = useState(0);
  useEffect(() => { if (first) setProblem(first); }, [first]);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const run = async (what: NonNullable<typeof busy>, f: () => Promise<unknown>) => {
    setBusy(what); setProblem(null);
    try { await f(); } catch (e) { haptics.error(); setProblem(cloudErrorKey(e)); } finally { setBusy(null); }
  };
  const send = () => {
    if (!isEmail(email.trim())) { setProblem('start.err.email'); return; }
    void run('send', async () => {
      try { await cloud.askCode(email); setWait(AGAIN_S); } catch (e) {
        // one was sent a moment ago, and it still works: type it
        const after = (e as { retryAfter?: number }).retryAfter;
        if ((e as { code?: string }).code !== 'rate_limited' || !after || after > AGAIN_S) throw e;
        setWait(Math.ceil(after));
      }
      setCode('');
      onStep('code');
    });
  };
  const enter = (digits: string) => void run('code', async () => {
    try { await cloud.signInWithCode(email, digits); haptics.success(); } catch (e) { setCode(''); throw e; }
  });

  if (step === 'code') {
    return (
      <>
        <FrontHead title={t('start.code.title')} line={t('start.code.sent', { email: ltr(email.trim()) })} />
        <Problem k={problem} />
        <CodeField autoFocus label={t('start.code.label')} value={code} bad={problem === 'start.err.code'} onChange={(v) => { setCode(v); setProblem(null); if (v.length === 6 && !busy) enter(v); }} />
        <FrontButton label={t('start.code.go')} busy={busy === 'code'} disabled={code.length !== 6} onPress={() => enter(code)} />
        <AppText size="small" tone="muted">{t('start.code.spam')}</AppText>
        <View style={{ gap: space.xs }}>
          <Button size="sm" variant="ghost" label={wait > 0 ? t('start.code.wait', { n: wait }) : t('start.code.again')} disabled={wait > 0} busy={busy === 'send'} onPress={send} />
          <Button size="sm" variant="ghost" label={t('start.code.change')} onPress={() => { setProblem(null); onStep('start'); }} />
        </View>
      </>
    );
  }
  return (
    <>
      <FrontHead title={t(path === 'new' ? 'start.signIn.new' : 'start.signIn.existing')} line={t('start.signIn.line')} />
      <Problem k={problem} />
      <Pressable accessibilityRole="button" accessibilityState={{ busy: busy === 'google', disabled: !!busy }} onPress={busy ? undefined : () => { haptics.press(); void run('google', signInWithGoogle); }} style={({ pressed }) => [s.google, { opacity: busy ? 0.5 : pressed ? 0.75 : 1 }]}>
        <SvgXml xml={GOOGLE_G} width={20} height={20} />
        <AppText weight="semibold">{t('start.google')}</AppText>
      </Pressable>
      <Or label={t('start.or')} />
      <View style={{ gap: space.sm }}>
        <AppText weight="semibold" size="small">{t('start.email')}</AppText>
        <Field
          value={email} onChangeText={(v) => { setEmail(v); setProblem(null); }} autoCapitalize="none" autoCorrect={false} autoComplete="email" keyboardType="email-address" inputMode="email" returnKeyType="send" onSubmitEditing={send}
          placeholder="name@example.com" invalid={problem === 'start.err.email'} style={{ writingDirection: 'ltr', textAlign: 'left' }} accessibilityLabel={t('start.email')}
        />
      </View>
      <FrontButton label={t('start.sendCode')} busy={busy === 'send'} disabled={!email.trim() || (!!busy && busy !== 'send')} onPress={send} />
      <View style={{ gap: space.xs }}>
        <AppText size="small" tone="muted">{t('start.agree')}</AppText>
        <View style={{ flexDirection: 'row', gap: space.lg }}>
          {([['start.terms', termsPage], ['start.privacy', privacyPage]] as const).map(([k, page]) => (
            <Pressable key={k} accessibilityRole="link" onPress={() => { void Linking.openURL(page(lang)); }} style={{ minHeight: tap, justifyContent: 'center' }}>
              <AppText size="small" weight="medium" style={{ textDecorationLine: 'underline' }}>{t(k)}</AppText>
            </Pressable>
          ))}
        </View>
      </View>
    </>
  );
}

const useStyles = makeStyles((t) => ({
  google: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md, minHeight: 50, borderRadius: radius.control, borderWidth: 1, borderColor: t.c.border, backgroundColor: t.c.raised },
}));
