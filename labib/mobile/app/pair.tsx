/**
 * Pairing: connect this phone to a computer. The computer shows a QR code and a 6-digit code (Settings > Devices on
 * the computer); the QR holds everything the phone needs (its addresses, its key, its Labib Connect room and the
 * code), so scanning is the way. The same text can be pasted as a link, and where the computer answers plain requests
 * (itself, over Tailscale) an address and the code do. Opened by a `labib://pair?...` link, it asks before pairing.
 */
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Image, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { errorCode, errorKey, pairingDetail } from '../src/core/conn';
import type { MessageKey } from '../src/core/i18n';
import { isAbort, manualPairing, pairBack, pairLinkFromParams, parsePairingText, type PairInfo, type PairParse } from '../src/core/pairing';
import { cloudAddress } from '../src/core/route';
import { pairWith, hasComputer, type PairStep } from '../src/platform/app';
import { useApp, useWords } from '../src/ui/hooks';
import { AppText, Button, Card, Header, Screen } from '../src/ui/kit';
import { color, font, radius, space } from '../src/ui/theme';

type Mode = 'home' | 'scan' | 'paste' | 'manual';
type Phase =
  | { kind: 'idle' }
  | { kind: 'confirm'; info: PairInfo }
  | { kind: 'working'; step: PairStep; name: string; cloud: boolean }
  | { kind: 'error'; key: MessageKey; /** the computer's own words for a refusal */ detail?: string };

const PARSE_ERRORS: Record<Exclude<PairParse, { ok: true }>['reason'], MessageKey> = {
  empty: 'pair.err.empty', code_only: 'pair.err.code_only', not_a_link: 'pair.err.not_a_link', bad_link: 'pair.err.bad_link', bad_address: 'pair.err.bad_address', bad_code: 'pair.err.bad_code_format',
};

export default function Pair() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { t } = useWords();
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
      router.replace('/');
    } catch (e) {
      scanned.current = false;
      // the person gave up (`stopPairing` has put the screen back)
      if (ctl.signal.aborted || isAbort(e)) return;
      // a wrong or expired code is the likeliest failure and the one the person can fix: say how
      setPhase({ kind: 'error', key: errorCode(e) === 'bad_code' ? 'pair.err.code' : errorKey(e), detail: pairingDetail(e) });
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

  const working = phase.kind === 'working';
  const confirmCloud = phase.kind === 'confirm' && !!phase.info.connectKey && !!cloudAddress(phase.info);

  if (working) {
    return (
      <Screen edges={['top', 'bottom']}>
        <View style={styles.center}>
          <Image source={require('@labib/brand/assets/labib-logo-transparent.png')} style={styles.logo} resizeMode="contain" />
          <AppText weight="semibold" size="heading">{t(phase.step === 'finding' ? 'pair.step.finding' : 'pair.step.pairing', { name: phase.name })}</AppText>
          <AppText tone="dim" style={{ textAlign: 'center' }}>{t(phase.cloud ? 'pair.step.hint.cloud' : 'pair.step.hint')}</AppText>
          <Button variant="ghost" label={t('common.cancel')} onPress={stopPairing} />
        </View>
      </Screen>
    );
  }

  if (mode === 'scan') {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header back={false} title={t('pair.scan')} trailing={<Button variant="ghost" label={t('common.cancel')} onPress={() => { scanned.current = false; setMode('home'); }} />} />
        {permission?.granted ? (
          <View style={styles.camera}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => {
                if (scanned.current) return;
                scanned.current = true;
                setMode('home');
                start(parsePairingText(data));
              }}
            />
            <View style={styles.frame} pointerEvents="none" />
          </View>
        ) : (
          <View style={styles.center}>
            <AppText tone="dim" style={{ textAlign: 'center' }}>{t('pair.camera.need')}</AppText>
            {permission && !permission.canAskAgain
              ? <Button label={t('settings.push.openSettings')} onPress={() => { void Linking.openSettings(); }} />
              : <Button label={t('pair.camera.allow')} icon="camera" onPress={() => { void requestPermission(); }} />}
          </View>
        )}
        <AppText tone="dim" size="small" style={{ textAlign: 'center', padding: space.lg }}>{t('pair.scan.hint')}</AppText>
      </Screen>
    );
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          {paired ? <Header back title={t('computers.add')} /> : null}
          <View style={styles.hero}>
            <Image source={require('@labib/brand/assets/labib-logo-transparent.png')} style={styles.logo} resizeMode="contain" />
            <AppText weight="bold" size="title" style={{ textAlign: 'center' }}>{t('pair.title')}</AppText>
            <AppText tone="dim" style={{ textAlign: 'center' }}>{t('pair.subtitle')}</AppText>
          </View>

          {phase.kind === 'confirm' ? (
            <Card>
              {/* a cloud computer's link says so: the phone reaches it at its public address, end to end encrypted */}
              <AppText weight="semibold" auto>{t(confirmCloud ? 'pair.confirm.cloud' : 'pair.confirm', { name: phase.info.hostName })}</AppText>
              <AppText size="small" tone="dim">{t(confirmCloud ? 'pair.confirm.cloud.hint' : 'pair.confirm.hint')}</AppText>
              <Button label={t('pair.confirm.go')} onPress={() => void run(phase.info)} />
              <Button variant="ghost" label={t('common.cancel')} onPress={() => setPhase({ kind: 'idle' })} />
            </Card>
          ) : null}

          {phase.kind === 'error' ? (
            <Card style={{ borderColor: color.danger, borderWidth: 1 }}>
              <AppText tone="danger" auto>{t(phase.key)}</AppText>
              {phase.detail ? <AppText size="small" tone="dim" auto>{phase.detail}</AppText> : null}
            </Card>
          ) : null}

          {mode === 'home' ? (
            <View style={{ gap: space.md }}>
              <Button label={t('pair.scan')} icon="camera" onPress={() => { setPhase({ kind: 'idle' }); setMode('scan'); }} />
              <Button variant="secondary" label={t('pair.paste')} icon="link" onPress={() => { setPhase({ kind: 'idle' }); setMode('paste'); }} />
              <Button variant="ghost" label={t('pair.manual')} onPress={() => { setPhase({ kind: 'idle' }); setMode('manual'); }} />
              <AppText size="small" tone="faint" style={{ textAlign: 'center' }}>{t('pair.where')}</AppText>
              <AppText size="small" tone="faint" style={{ textAlign: 'center' }}>{t('pair.cloud')}</AppText>
            </View>
          ) : null}

          {mode === 'paste' ? (
            <View style={{ gap: space.md }}>
              <AppText tone="dim" size="small">{t('pair.paste.hint')}</AppText>
              <TextInput
                value={pasted} onChangeText={setPasted} multiline autoCapitalize="none" autoCorrect={false} placeholder="labib://pair?…" placeholderTextColor={color.faint}
                style={[styles.input, { minHeight: 110, textAlignVertical: 'top', textAlign: 'left', writingDirection: 'ltr' }]}
              />
              <Button label={t('pair.go')} onPress={() => start(parsePairingText(pasted))} />
              <Button variant="ghost" label={t('common.back')} onPress={() => setMode('home')} />
            </View>
          ) : null}

          {mode === 'manual' ? (
            <View style={{ gap: space.md }}>
              <AppText tone="dim" size="small">{t('pair.manual.hint')}</AppText>
              <TextInput
                value={address} onChangeText={setAddress} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder={t('pair.address')} placeholderTextColor={color.faint}
                style={[styles.input, { textAlign: 'left', writingDirection: 'ltr' }]}
              />
              <TextInput
                value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={7} placeholder={t('pair.code')} placeholderTextColor={color.faint}
                style={[styles.input, { textAlign: 'center', letterSpacing: 6, fontSize: 22 }]}
              />
              <Button label={t('pair.go')} onPress={() => start(manualPairing(address, code))} />
              <Button variant="ghost" label={t('common.back')} onPress={() => setMode('home')} />
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.xl, flexGrow: 1, justifyContent: 'center' },
  hero: { alignItems: 'center', gap: space.md },
  logo: { width: 220, height: 124 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl },
  camera: { flex: 1, marginHorizontal: space.lg, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#000' },
  frame: { position: 'absolute', top: '25%', alignSelf: 'center', width: 240, height: 240, borderWidth: 3, borderColor: color.accentHi, borderRadius: radius.lg },
  input: { backgroundColor: color.sunken, color: color.text, borderRadius: radius.md, paddingHorizontal: space.lg, paddingVertical: space.md, fontFamily: font.regular, fontSize: 16, minHeight: 50 },
});
