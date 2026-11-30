/**
 * A voice call with a bot (the desktop's VoiceView): its face that moves with who is speaking, what you said and what
 * it is reading as captions, mute, end, and a tap on the face to interrupt it. Above the controls, what it waits on
 * (questions, forms, approvals) is answered without ending the call. Says where speech runs (this phone, or the
 * computer while the phone's models aren't downloaded yet).
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Alert, Animated, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { CallCards } from '../../src/ui/voice/CallCards';
import { VoiceIcon } from '../../src/ui/voice/VoiceIcon';
import { callStore, callThread, endCall, interruptCall, muteCall, retryCall, startCall } from '../../src/platform/voiceCall';
import { computerHears } from '../../src/core/voice/speechRoute';
import { currentPackState, currentRoute, loadVoice, micPermission, needsSetup, refreshComputerVoice, speaker, voiceStore } from '../../src/platform/voice';
import { PackStatus, pct, useVoiceModel, useVoiceSetup } from '../../src/ui/voice/VoiceSetup';
import { BotFace } from '../../src/ui/BotFace';
import { useApp, useWords } from '../../src/ui/hooks';
import { AppText, Button, Header, Screen } from '../../src/ui/kit';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';

const ERRORS = ['no-engine', 'not-ready', 'mic-denied', 'mic-blocked', 'speak', 'vad'] as const;

function useCall() { return useSyncExternalStore(callStore.subscribe, callStore.get, callStore.get); }
function useReading() { return useSyncExternalStore((fn) => speaker.watch(fn), () => speaker.state, () => speaker.state); }

/**
 * Says why the microphone is needed before Android asks (once per install, while it may still ask). Android's own
 * prompt comes next, before the call looks at the speech models (platform/voiceCall.ts, core/voice/speechRoute.ts).
 */
async function explainMic(t: (k: never) => string): Promise<boolean> {
  if ((await micPermission(false)) === 'granted') return true;
  return new Promise((resolve) => {
    Alert.alert(t('voice.mic.title' as never), t('voice.mic.body' as never), [
      { text: t('common.cancel' as never), style: 'cancel', onPress: () => resolve(false) },
      { text: t('voice.mic.go' as never), onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

export default function VoiceCall() {
  const { c } = useTheme();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t, rtl } = useWords();
  const bot = useApp((m) => m.data.bots.find((b) => b.id === id));
  const s = useCall();
  const reading = useReading();
  const pulse = useRef(new Animated.Value(0)).current;
  const setup = useVoiceSetup();
  useVoiceModel();
  const pack = currentPackState();

  useEffect(() => {
    if (!id) return;
    let alive = true;
    void (async () => {
      if (!(await explainMic(t as never))) { if (alive) router.back(); return; }
      // the first call offers the phone's own voice; the call goes on through the computer meanwhile when it hears
      await loadVoice();
      if (alive && needsSetup()) {
        await refreshComputerVoice();
        const choice = await setup.ask({ canComputer: computerHears(voiceStore.get().computer) });
        if (choice === 'later' && !currentRoute().hear) { if (alive) router.back(); return; }
      }
      if (alive) await startCall(id, callThread(id));
    })();
    return () => { alive = false; endCall(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // waiting for the phone's voice to download (the computer can't hear): the call starts once it's here
  useEffect(() => { if (s.error === 'not-ready' && pack.core) retryCall(); }, [s.error, pack.core]);

  // the ring follows whoever makes a sound: your voice while listening, the bot's while it reads
  const level = s.phase === 'speaking' ? reading.level : s.level;
  useEffect(() => { Animated.timing(pulse, { toValue: level, duration: 80, useNativeDriver: true }).start(); }, [level, pulse]);

  const name = bot?.name ?? '';
  const phaseWord = s.muted && s.phase === 'listening' ? t('voice.muted') : t(`voice.phase.${s.phase}` as never, { name });
  const downloading = pack.phase === 'downloading' || (pack.phase !== 'ready' && voiceStore.get().consent?.choice === 'download');
  const percent = pct(pack.total ? pack.have / pack.total : 0);
  // not a failure: the call starts by itself once the phone's voice is in
  const waiting = s.error === 'not-ready' && downloading;
  const error = waiting ? t('voice.err.waiting', { percent })
    : s.error ? (ERRORS as readonly string[]).includes(s.error) ? t(`voice.err.${s.error}` as never) : t('voice.err.generic') : null;
  const phase = waiting ? t('voice.phase.starting') : phaseWord;
  const where = s.where.hear && s.where.speak
    ? s.where.hear === s.where.speak ? t(s.where.hear === 'phone' ? 'voice.where.phone' : 'voice.where.computer')
      : t('voice.where.mixed', { hear: t(`voice.place.${s.where.hear}` as never), speak: t(`voice.place.${s.where.speak}` as never) })
    : '';
  // through the computer only because the phone's models aren't there yet (not when the person chose the computer)
  const away = (s.where.hear === 'computer' || s.where.speak === 'computer') && s.where.why === 'not-downloaded';
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] });

  return (
    <Screen edges={['top', 'bottom']}>
      {setup.sheet}
      <Header back title={name} subtitle={t('voice.call')} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={s.phase === 'speaking' ? t('voice.interrupt') : name}
          onPress={() => { if (s.phase === 'speaking' || s.phase === 'thinking') interruptCall(); }}
          style={styles.orbWrap}
        >
          <Animated.View style={[styles.ring, { transform: [{ scale }], borderColor: s.phase === 'speaking' ? c.accentStrong : c.accent, opacity: s.muted ? 0.3 : 0.9 }]} />
          {bot ? <BotFace bot={bot} size={150} activity={{ turn: s.phase === 'thinking' ? 'thinking' : s.phase === 'speaking' ? 'writing' : null, waiting: false }} /> : null}
        </Pressable>
        <AppText weight="semibold" size="heading" style={{ textAlign: 'center' }}>{phase}</AppText>
        {s.phase === 'speaking' ? <AppText size="small" tone="muted" style={{ textAlign: 'center' }}>{t('voice.interrupt')}</AppText> : null}
        {where ? <AppText size="note" tone="faint" style={{ textAlign: 'center' }}>{where}</AppText> : null}

        <View style={styles.captions}>
          {s.heard ? (
            <View style={{ gap: 2 }}>
              <AppText size="note" tone="faint">{t('voice.you')}</AppText>
              <AppText auto>{s.heard}</AppText>
            </View>
          ) : null}
          {s.said ? (
            <View style={{ gap: 2 }}>
              <AppText size="note" tone="faint">{name}</AppText>
              <AppText auto tone="accent">{s.said}</AppText>
            </View>
          ) : null}
        </View>

        {away ? (
          <View style={styles.notice}>
            <AppText size="small" tone="muted" auto>{downloading ? t('voice.fallback.downloading', { percent }) : t('voice.fallback')}</AppText>
            {downloading ? <PackStatus compact onStart={() => router.push('/voice-settings')} /> : <Button variant="ghost" label={t('voice.fallback.download')} onPress={() => router.push('/voice-settings')} />}
          </View>
        ) : null}

        {error ? (
          <View style={styles.notice}>
            <AppText size="small" tone={waiting ? 'muted' : 'danger'} auto>{error}</AppText>
            {s.error === 'mic-blocked' ? <Button variant="ghost" label={t('voice.openSettings')} onPress={() => { void Linking.openSettings(); }} /> : null}
            {s.error === 'not-ready' && downloading ? <PackStatus compact onStart={() => router.push('/voice-settings')} /> : null}
            {s.error === 'not-ready' && !downloading ? <Button label={t('voice.err.download')} onPress={() => router.push('/voice-settings')} /> : null}
            {s.phase === 'error' && !waiting ? <Button variant="secondary" label={t('voice.retry')} onPress={retryCall} /> : null}
          </View>
        ) : null}

        {bot ? <CallCards bot={bot} threadId={s.threadId} /> : null}
      </ScrollView>

      <View style={[styles.controls, { flexDirection: rtl ? 'row-reverse' : 'row' }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={s.muted ? t('voice.unmute') : t('voice.mute')} accessibilityState={{ selected: s.muted }} onPress={() => muteCall(!s.muted)} style={[styles.round, { backgroundColor: s.muted ? c.fg : c.raised }]}>
          <VoiceIcon name={s.muted ? 'mic-off' : 'mic'} size={26} color={s.muted ? c.bg : c.fg} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('voice.end')} onPress={() => { endCall(); router.back(); }} style={[styles.round, { backgroundColor: c.danger }]}>
          <VoiceIcon name="phone-off" size={26} color="#fff" />
        </Pressable>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(({ c }) => ({
  body: { paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md },
  orbWrap: { alignSelf: 'center', width: 230, height: 230, alignItems: 'center', justifyContent: 'center', marginTop: space.lg },
  ring: { position: 'absolute', width: 180, height: 180, borderRadius: 90, borderWidth: 3 },
  captions: { gap: space.md, minHeight: 60, paddingVertical: space.md },
  notice: { backgroundColor: c.raised, borderRadius: radius.card, padding: space.md, gap: space.sm },
  controls: { justifyContent: 'center', gap: space.xxl, paddingVertical: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
  round: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
}));
