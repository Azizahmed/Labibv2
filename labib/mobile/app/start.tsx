/**
 * From nothing to a cloud computer on this phone: sign in or join, choose a plan, pay, wait while the computer is made,
 * and it opens. One screen, which shows wherever the account is now (core/cloudStart.ts `startScreen`): so leaving the
 * app in the middle, paying on another device or a slow payment all come back to the right place.
 */
import { dateWords } from '@labib/ui/planPages';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, View } from 'react-native';
import { asksToInvite, cloudErrorKey, lookAgainMs, pairedWith, pathOf, startScreen, stepsDone } from '../src/core/cloudStart';
import { activeComputer } from '../src/core/computers';
import { en, type MessageKey } from '../src/core/strings';
import { hasComputer, model, switchComputer } from '../src/platform/app';
import { cloud, useCloud } from '../src/platform/cloud';
import { haptics } from '../src/platform/haptics';
import { Front, FrontButton, FrontHead } from '../src/ui/Front';
import { useApp, useWords } from '../src/ui/hooks';
import { AppText, Button } from '../src/ui/kit';
import { Plans } from '../src/ui/start/Plans';
import { ltr, Note, Problem, Steps, Support, Way } from '../src/ui/start/parts';
import { SignIn } from '../src/ui/start/SignIn';
import { space, useTheme } from '../src/ui/theme';

/** what a computer just made or just woken says for a moment: asked again by itself before the person is told */
const SOON: ReadonlySet<MessageKey> = new Set(['start.err.notReady', 'start.err.open', 'start.err.network', 'start.err.provider']);
const TRIES = 3, BETWEEN_MS = 6_000;

const keyOf = (v: string | string[] | undefined): MessageKey | null => (typeof v === 'string' && v.startsWith('start.err.') && v in en ? (v as MessageKey) : null);

export default function Start() {
  const router = useRouter();
  const params = useLocalSearchParams<{ path?: string; err?: string }>();
  const { t } = useWords();
  const { c } = useTheme();
  const signedIn = useCloud((s) => s.signedIn);
  const view = useCloud((s) => s.view);
  const paying = useCloud((s) => s.paying);
  const pick = useCloud((s) => s.pick);
  const kept = useCloud((s) => s.path);
  const paired = useApp(hasComputer);
  const path = pathOf(params.path) ?? kept ?? 'existing';

  const [step, setStep] = useState<'start' | 'code'>('start');
  const [problem, setProblem] = useState<MessageKey | null>(keyOf(params.err));
  const [chosen, setChosen] = useState<string | null>(null);
  const [notNow, setNotNow] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<MessageKey | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  /** a link opened while this was under another screen: only the one in front acts */
  const front = useIsFocused();
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => { setProblem(keyOf(params.err)); }, [params.err]);

  const screen = startScreen({ signedIn, view, paying, chosen, notNow, now: Math.max(now, paying?.backAt ?? 0) });

  // the account as it is now: on opening this, and again for as long as something is on its way
  useEffect(() => { void cloud.refresh(); }, []);
  const wait = lookAgainMs(screen, paying, now);
  useEffect(() => {
    if (wait === null || !front) return;
    const timer = setTimeout(() => { void cloud.refresh().finally(() => { if (live.current) setNow(Date.now()); }); }, wait);
    return () => clearTimeout(timer);
  }, [wait, now, front]);

  // another account starts clean
  useEffect(() => { if (!signedIn) { setChosen(null); setNotNow(false); setFailed(null); setStep('start'); } }, [signedIn]);

  const home = () => { if (router.canDismiss()) router.dismissAll(); router.replace('/'); };

  // a computer that can be opened is opened by itself
  const openKey = screen.kind === 'open' ? `own:${screen.team ?? ''}` : null;
  const team = screen.kind === 'open' ? screen.team : undefined;
  useEffect(() => {
    if (!openKey || failed || !front) return;
    let over = false;
    void (async () => {
      const m = model.get();
      const mine = pairedWith(cloud.store.get().view, team, m.computers.computers);
      // here already, unless it has let go of this phone
      if (mine && !(activeComputer(m.computers)?.id === mine.id && m.conn.phase === 'unauthorized')) {
        await switchComputer(mine.id);
        if (!over) home();
        return;
      }
      for (let n = 1; ; n++) {
        try {
          const gone = await cloud.connect(team);
          if (gone.length) Alert.alert(t('start.madeRoom', { names: gone.join(t('start.comma')) }));
          if (over) return;
          haptics.success();
          home();
          // a team just bought, with nobody else on it yet: inviting them is the next step
          const mine = team ? cloud.store.get().view?.teams?.find((x) => x.team.id === team)?.team : undefined;
          if (mine && asksToInvite(mine)) router.push({ pathname: '/team-invite', params: { team: mine.id, first: '1' } });
          return;
        } catch (e) {
          if (over) return;
          const key = cloudErrorKey(e);
          if (n < TRIES && SOON.has(key)) { await new Promise((r) => setTimeout(r, BETWEEN_MS)); if (over) return; continue; }
          haptics.error();
          setFailed(key);
          if (!cloud.store.get().signedIn) setProblem(key);
          void cloud.refresh();
          return;
        }
      }
    })();
    return () => { over = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey, attempt, front]);

  const back = () => {
    if (!signedIn && step === 'code') { setStep('start'); return; }
    if (notNow && view?.account?.invites?.length) { setNotNow(false); return; }
    if (router.canGoBack()) router.back(); else router.replace(paired ? '/' : '/welcome');
  };
  const inside = (!signedIn && step === 'code') || (notNow && !!view?.account?.invites?.length);
  useEffect(() => {
    if (!inside) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inside]);

  const again = (id: string, f: () => Promise<unknown>) => { setBusy(id); setProblem(null); void f().catch((e: unknown) => { haptics.error(); setProblem(cloudErrorKey(e)); }).finally(() => { if (live.current) setBusy(null); }); };
  const email = view?.account?.email;
  const who = signedIn ? (
    <View style={{ gap: space.xs }}>
      {email ? <AppText size="small" tone="muted">{t('start.as', { email: ltr(email) })}</AppText> : null}
      <Button size="sm" variant="ghost" label={t('start.signOut')} busy={busy === 'out'} onPress={() => again('out', () => cloud.signOut())} style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }} />
    </View>
  ) : null;
  const retry = <FrontButton label={t('common.retry')} icon="refresh" busy={busy === 'retry'} onPress={() => again('retry', () => cloud.refresh())} />;

  switch (screen.kind) {
    case 'sign-in': return (
      <Front top={{ eyes: step === 'code' ? 'down' : 'open' }} onBack={back}>
        <SignIn path={path} step={step} onStep={setStep} first={problem} />
      </Front>
    );
    case 'wait': return (
      <Front onBack={back}>
        <FrontHead title={t('start.reading')} />
        <ActivityIndicator color={c.accent} size="large" />
      </Front>
    );
    case 'error': return (
      <Front top={{ eyes: 'closed' }} onBack={back}>
        <FrontHead title={t('start.cantRead')} line={t(cloudErrorKey({ code: view?.error }))} />
        {retry}<Support />{who}
      </Front>
    );
    case 'invited': return (
      <Front onBack={back}>
        <FrontHead title={t('start.invited')} line={t('start.invited.line')} />
        <Problem k={problem} />
        {(view?.account?.invites ?? []).map((i) => (
          <View key={i.id} style={{ gap: space.sm }}>
            {i.invitedBy ? <AppText tone="fg2" auto fontText={i.invitedBy}>{t('start.invited.by', { name: i.invitedBy })}</AppText> : null}
            <FrontButton label={t('start.invited.join', { team: i.teamName })} busy={busy === i.id} disabled={!!busy && busy !== i.id} onPress={() => again(i.id, () => cloud.acceptInvite(i.id))} />
          </View>
        ))}
        <Button variant="secondary" label={t('start.invited.own')} onPress={() => { setProblem(null); setNotNow(true); }} />
        {who}
      </Front>
    );
    case 'choose': return (
      <Front top={{ find: 'cloud' }} onBack={back}>
        <FrontHead title={t('start.choose')} line={t('start.choose.line')} />
        {screen.spots.map((s) => <Way key={s.team ?? 'own'} icon={s.team ? 'groups' : 'cloud'} title={s.team ? s.name ?? t('start.choose.team') : t('start.choose.own')} {...(s.team && s.name ? { hint: t('start.choose.team') } : {})} onPress={() => { setFailed(null); setChosen(s.team ?? ''); }} />)}
        {who}
      </Front>
    );
    case 'open': return failed ? (
      <Front top={{ eyes: 'closed' }} onBack={back}>
        <FrontHead title={t('start.notOpened')} line={t(failed)} />
        <FrontButton label={t('common.retry')} icon="refresh" onPress={() => { setFailed(null); setAttempt((n) => n + 1); }} />
        {failed === 'start.err.full' ? <Button variant="secondary" label={t('computers.title')} onPress={() => router.push('/computers')} /> : null}
        {chosen !== null ? <Button variant="secondary" label={t('start.choose')} onPress={() => { setFailed(null); setChosen(null); }} /> : null}
        <Support />{who}
      </Front>
    ) : (
      <Front top={{ find: 'cloud' }} onBack={back}>
        <FrontHead title={t('start.opening')} line={t('start.opening.line')} />
        <Steps done={stepsDone(screen)} />
      </Front>
    );
    case 'confirming': return (
      <Front top={{ find: 'cloud' }} onBack={back}>
        <FrontHead title={t('start.confirming')} line={t('start.confirming.line')} />
        <Steps done={stepsDone(screen)} />
        <Button variant="secondary" label={t('start.confirming.plans')} onPress={() => cloud.dropPaying()} />
        <Support />{who}
      </Front>
    );
    case 'setting-up': return (
      <Front top={{ find: 'cloud' }} onBack={back}>
        <FrontHead title={t('start.setup')} line={t('start.setup.line')} />
        <Steps done={stepsDone(screen)} />
        {who}
      </Front>
    );
    case 'on-computer': return (
      <Front top={{ find: 'computer' }} onBack={back}>
        <FrontHead title={screen.name ? t('start.onComputer.named', { name: screen.name }) : t('start.onComputer')} line={t('start.onComputer.line')} />
        {paired ? <FrontButton label={t('start.back.title')} onPress={home} /> : <FrontButton label={t('pair.scan')} icon="qr" onPress={() => router.push('/pair')} />}
        {who}
      </Front>
    );
    case 'suspended': case 'failed': return (
      <Front top={{ eyes: 'closed' }} onBack={back}>
        <FrontHead title={t(`start.${screen.kind}`)} line={t(`start.${screen.kind}.line`)} />
        {screen.kind === 'failed' ? retry : null}<Support />{who}
      </Front>
    );
    case 'plans': case 'stopped': {
      const stopped = screen.kind === 'stopped' ? screen : null;
      const plans = screen.kind === 'plans' ? screen : null;
      const line = stopped ? [t(stopped.why === 'hold' ? 'start.plans.hold' : 'start.plans.ended'), stopped.until ? t('start.plans.kept', { date: dateWords(stopped.until) }) : ''].filter(Boolean).join(' ')
        : plans?.onComputer ? t('start.plans.moves') : path === 'existing' && !paying ? t('start.plans.none') : undefined;
      const note = paying?.back === 'failure' ? <Problem k="start.pay.failed" /> : paying?.back === 'refunded' ? <Note>{t('start.pay.refunded')}</Note> : paying && !paying.back ? <Note>{t('start.pay.open')}</Note> : null;
      return <Plans view={view!} pick={pick} title={t('start.plans')} {...(line ? { line } : {})} note={note} soldOut={!!plans?.soldOut} offerFree={!paired && !plans?.onComputer && !stopped} {...(stopped ? { top: { eyes: 'down' as const } } : {})} onBack={back} foot={who} />;
    }
  }
}
