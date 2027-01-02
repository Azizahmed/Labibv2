/**
 * Pairing: connect this phone to a computer. The computer shows a QR code and a 6-digit code (Settings > Devices on
 * the computer); the QR holds everything the phone needs (its addresses, its key, its Labib Connect room and the
 * code), so scanning is the way. The same text can be pasted as a link, and where the computer answers plain requests
 * (itself, over Tailscale) an address and the code do. Opened by a `labib://pair?...` link, it asks before pairing.
 */
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Linking, StyleSheet, View } from 'react-native';
import { errorCode, errorKey, pairingDetail } from '../src/core/conn';
import type { MessageKey } from '../src/core/i18n';
import { isAbort, isPairLink, manualPairing, pairBack, pairShown, pairLinkFromParams, parsePairingText, type PairInfo, type PairParse } from '../src/core/pairing';
import { cloudAddress } from '../src/core/route';
import { pairWith, hasComputer, type PairStep } from '../src/platform/app';
import { haptics } from '../src/platform/haptics';
import { CodeField, Front, FrontButton, FrontHead, Or, type FrontTop } from '../src/ui/Front';
import { useApp, useWords } from '../src/ui/hooks';
import { Icon } from '../src/ui/Icon';
import { AppText, Button, Field, Header, Screen } from '../src/ui/kit';
import { makeStyles, radius, space, useTheme } from '../src/ui/theme';

type Mode = 'home' | 'scan' | 'paste' | 'manual';
type Phase =
  | { kind: 'idle' }
  | { kind: 'confirm'; info: PairInfo }
  | { kind: 'working'; step: PairStep; name: string; cloud: boolean }
  | { kind: 'error'; key: MessageKey; /** the computer's own words for a refusal */ detail?: string; /** what to try again with */ retry?: PairInfo };

const PARSE_ERRORS: Record<Exclude<PairParse, { ok: true }>['reason'], MessageKey> = {
  empty: 'pair.err.empty', code_only: 'pair.err.code_only', not_a_link: 'pair.err.not_a_link', bad_link: 'pair.err.bad_link', bad_address: 'pair.err.bad_address', bad_code: 'pair.err.bad_code_format',
};

export default function Pair() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const paired = useApp(hasComputer);
  const [mode, setMode] = useState<Mode>('home');
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [pasted, setPasted] = useState('');
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [permission, requestPermission] = useCameraPermissions();
  const scanned = useRef(false);
  /** the pairing under way, so the person can give up on it */
  const pairing = useRef<AbortController | null>(null);

  const run = async (info: PairInfo) => {
    const cloud = !!info.connectKey && !!cloudAddress(info);
    const ctl = new AbortController();
    pairing.current = ctl;
    setPhase({ kind: 'working', step: 'finding', name: info.hostName, cloud });
    try {
      await pairWith(info, (step) => setPhase({ kind: 'working', step, name: info.hostName, cloud }), ctl.signal);
      haptics.success();
      if (router.canDismiss()) router.dismissAll();
      router.replace('/');
    } catch (e) {
      scanned.current = false;
      // the person gave up (`stopPairing` has put the screen back)
      if (ctl.signal.aborted || isAbort(e)) return;
      // a wrong or expired code is the likeliest failure and the one the person can fix: say how
      haptics.error();
      const code = errorCode(e);
      // a refused or expired code needs a new one from the computer; a computer out of reach may answer a moment later
      const detail = pairingDetail(e);
      setPhase({ kind: 'error', key: code === 'bad_code' ? 'pair.err.code' : errorKey(e), ...(detail ? { detail } : {}), ...(code === 'bad_code' || code === 'pair_failed' || code === 'limit' ? {} : { retry: info }) });
    } finally {
      if (pairing.current === ctl) pairing.current = null;
    }
  };

  /** Give up on the pairing under way (the button, or Android's back): the request stops and nothing is kept. */
  const stopPairing = () => {
    pairing.current?.abort();
    pairing.current = null;
    scanned.current = false;
    setPhase({ kind: 'idle' });
  };

  // Android's back: on this screen, often the app's only one, it goes one step in (core/pairing.ts `pairBack`) and leaves only from the first view
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const step = pairBack({ mode, phase: phase.kind });
      if (step === 'leave') return false;
      if (step === 'cancel') stopPairing();
      else {
        scanned.current = false;
        if (step === 'home') setMode('home');
        setPhase({ kind: 'idle' });
      }
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, phase.kind]);

  const start = (parsed: PairParse) => {
    if (!parsed.ok) { setPhase({ kind: 'error', key: PARSE_ERRORS[parsed.reason] }); return; }
    void run(parsed.info);
  };

  // opened by a link (`labib://pair?...`, the system camera or a message): ask first, since anyone can send one
  const link = typeof params.c === 'string' ? pairLinkFromParams(params as Record<string, string>) : '';
  useEffect(() => {
    if (!link) return;
    const parsed = parsePairingText(link);
    setPhase(parsed.ok ? { kind: 'confirm', info: parsed.info } : { kind: 'error', key: PARSE_ERRORS[parsed.reason] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);
  // a link that reaches the app while this screen is already open (the same link again after Cancel or a failure)
  // leaves the route's params as they were, so the effect above doesn't run again: read the link as it arrives
  useEffect(() => {
    const sub = Linking.addEventListener('url', ({ url }) => {
      if (!isPairLink(url) || pairing.current) return;
      const parsed = parsePairingText(url);
      scanned.current = false;
      setMode('home');
      setPhase(parsed.ok ? { kind: 'confirm', info: parsed.info } : { kind: 'error', key: PARSE_ERRORS[parsed.reason] });
    });
    return () => sub.remove();
  }, []);

  const working = phase.kind === 'working';
  const confirmCloud = phase.kind === 'confirm' && !!phase.info.connectKey && !!cloudAddress(phase.info);
  const confirmShown = phase.kind === 'confirm' ? pairShown(phase.info) : null;
  const back = () => (router.canGoBack() ? router.back() : router.replace(paired ? '/' : '/welcome'));

  if (working) {
    return (
      <Front top={{ find: phase.cloud ? 'cloud' : 'computer' }} onBack={stopPairing}>
        <FrontHead title={t(phase.step === 'finding' ? 'pair.step.finding' : 'pair.step.pairing', { name: phase.name })} line={t(phase.cloud ? 'pair.step.hint.cloud' : 'pair.step.hint')} />
        <ActivityIndicator color={c.accent} size="large" />
        <Button variant="secondary" label={t('common.cancel')} onPress={stopPairing} />
      </Front>
    );
  }

  if (mode === 'scan') {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header back={false} title={t('pair.scan')} trailing={<Button size="sm" variant="secondary" label={t('common.cancel')} onPress={() => { scanned.current = false; setMode('home'); }} />} />
        {permission?.granted ? (
          <View style={s.camera}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => {
                if (scanned.current) return;
                scanned.current = true;
                haptics.success();
                setMode('home');
                start(parsePairingText(data));
              }}
            />
            <View style={s.frame} pointerEvents="none" />
          </View>
        ) : (
          <View style={s.center}>
            <View style={s.bigIcon}><Icon name="camera" size={30} color={c.accentStrong} /></View>
            <AppText tone="muted" style={{ textAlign: 'center' }}>{t('pair.camera.need')}</AppText>
            {permission && !permission.canAskAgain
              ? <Button label={t('settings.push.openSettings')} onPress={() => { void Linking.openSettings(); }} />
              : <Button label={t('pair.camera.allow')} icon="camera" onPress={() => { void requestPermission(); }} />}
          </View>
        )}
        <AppText tone="muted" size="small" style={{ textAlign: 'center', padding: space.lg }}>{t('pair.scan.hint')}</AppText>
      </Screen>
    );
  }

  const home = () => { setMode('home'); setPhase({ kind: 'idle' }); };
  const top: FrontTop = phase.kind === 'error' ? { eyes: 'closed' } : phase.kind === 'confirm' ? { find: confirmCloud ? 'cloud' : 'computer' } : { eyes: mode === 'home' ? 'open' : 'down' };
  return (
    <Front top={top} onBack={mode === 'home' ? back : home}>
      {phase.kind === 'confirm' ? (
        <>
          {/* a cloud computer's link says so: the phone reaches it at its public address, end to end encrypted */}
          <FrontHead title={t(confirmCloud ? 'pair.confirm.cloud' : 'pair.confirm', { name: confirmShown!.name })} line={t(confirmCloud ? 'pair.confirm.cloud.hint' : 'pair.confirm.hint')} />
          {/* where the link really points: its name is only what the link says */}
          <AppText size="small">{confirmShown!.where ? t('pair.confirm.where', { where: confirmShown!.where }) : t('pair.confirm.relay')}</AppText>
          <FrontButton label={t('pair.confirm.go')} onPress={() => void run(phase.info)} />
          <Button variant="ghost" label={t('common.cancel')} onPress={() => setPhase({ kind: 'idle' })} />
        </>
      ) : mode === 'home' ? <FrontHead title={t(paired ? 'computers.add' : 'pair.title')} line={t('pair.subtitle')} />
        : mode === 'paste' ? <FrontHead title={t('pair.paste')} line={t('pair.paste.hint')} />
          : <FrontHead title={t('pair.manual')} line={t('pair.manual.hint')} />}

      {phase.kind === 'error' ? (
        <View style={s.error} accessibilityRole="alert">
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
            <Icon name="alert" size={18} color={c.danger} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText weight="medium" style={{ color: c.danger }}>{t(phase.key)}</AppText>
              {phase.detail ? <AppText size="small" tone="fg2" auto>{phase.detail}</AppText> : null}
            </View>
          </View>
          <AppText size="small" weight="semibold">{t('pair.help.title')}</AppText>
          {(['pair.help.open', 'pair.help.network', 'pair.help.new'] as const).map((k) => (
            <View key={k} style={{ flexDirection: 'row', gap: space.sm }}>
              <AppText size="small" tone="muted">•</AppText>
              <AppText size="small" tone="fg2" style={{ flex: 1 }}>{t(k)}</AppText>
            </View>
          ))}
          {phase.retry ? <Button size="sm" variant="secondary" icon="refresh" label={t('pair.tryAgain')} onPress={() => void run(phase.retry!)} style={{ alignSelf: 'flex-start' }} /> : null}
        </View>
      ) : null}

      {mode === 'home' && phase.kind !== 'confirm' ? (
        <>
          <View style={s.steps}>
            {(['pair.how.1', 'pair.how.2', 'pair.how.3'] as const).map((k, i) => (
              <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <View style={s.num}><AppText size="small" weight="bold" style={{ color: c.accentStrong }}>{i + 1}</AppText></View>
                <AppText style={{ flex: 1 }}>{t(k)}</AppText>
              </View>
            ))}
          </View>
          <FrontButton label={t('pair.scan')} icon="camera" onPress={() => { setPhase({ kind: 'idle' }); setMode('scan'); }} />
          <Or label={t('pair.or')} />
          <View style={{ gap: space.sm }}>
            <Button variant="secondary" label={t('pair.paste')} icon="link" onPress={() => { setPhase({ kind: 'idle' }); setMode('paste'); }} />
            <Button variant="secondary" label={t('pair.manual')} icon="keyboard" onPress={() => { setPhase({ kind: 'idle' }); setMode('manual'); }} />
          </View>
          <Button variant="ghost" icon="cloud" label={t('pair.cloud')} onPress={() => router.push({ pathname: '/start', params: { path: 'existing' } })} />
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
            <Icon name="lock" size={14} color={c.muted} />
            <AppText size="small" tone="muted" style={{ flex: 1 }}>{t('pair.where')}</AppText>
          </View>
        </>
      ) : null}

      {mode === 'paste' ? (
        <>
          <Field
            value={pasted} onChangeText={setPasted} multiline autoCapitalize="none" autoCorrect={false} placeholder="labib://pair?…"
            style={{ minHeight: 110, writingDirection: 'ltr', textAlign: 'left' }} accessibilityLabel={t('pair.paste')}
          />
          <FrontButton label={t('pair.go')} onPress={() => start(parsePairingText(pasted))} disabled={!pasted.trim()} />
        </>
      ) : null}

      {mode === 'manual' ? (
        <>
          <Field
            value={address} onChangeText={setAddress} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder={t('pair.address')}
            style={{ writingDirection: 'ltr', textAlign: 'left' }} accessibilityLabel={t('pair.address')}
          />
          <CodeField label={t('pair.code')} value={code} bad={phase.kind === 'error' && (phase.key === 'pair.err.code' || phase.key === 'pair.err.bad_code_format')} onChange={(v) => { setCode(v); if (phase.kind === 'error') setPhase({ kind: 'idle' }); }} />
          <FrontButton label={t('pair.go')} onPress={() => start(manualPairing(address, code))} disabled={!address.trim() || code.length !== 6} />
        </>
      ) : null}
    </Front>
  );
}

const useStyles = makeStyles((t) => ({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl },
  camera: { flex: 1, marginHorizontal: space.lg, borderRadius: radius.sheet, overflow: 'hidden', backgroundColor: '#000' },
  frame: { position: 'absolute', top: '25%', alignSelf: 'center', width: 240, height: 240, borderWidth: 3, borderColor: t.c.accent, borderRadius: radius.sheet },
  error: { gap: space.sm, padding: space.lg, borderRadius: radius.control, backgroundColor: t.c.dangerSoft },
  steps: { gap: space.md, padding: space.md, borderRadius: radius.control, backgroundColor: t.c.surface2 },
  num: { width: 28, height: 28, borderRadius: 14, backgroundColor: t.c.accentSoft, alignItems: 'center', justifyContent: 'center' },
  bigIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: t.c.accentSoft, alignItems: 'center', justifyContent: 'center' },
}));
