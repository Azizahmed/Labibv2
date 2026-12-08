/**
 * A voice call with a bot (the desktop's VoiceView): at the top, its face in a ring of the face's colour that moves with
 * who is speaking, what the call is doing, and what you said or what it is reading as a caption; a tap on the face
 * interrupts it. Under it, the call's canvas (ui/voice/CallCanvas.tsx): the cards the bot builds while you talk
 * (tables, charts, Approve and Reject, its questions and forms) and its approvals, answered without ending the call.
 * Mute and end at the bottom. Says where speech runs (this phone, or the computer while the phone's models aren't
 * downloaded yet).
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { Alert, Animated, Linking, Pressable, StyleSheet, View } from 'react-native';
import { CallCanvas } from '../../src/ui/voice/CallCanvas';
import { VoiceIcon } from '../../src/ui/voice/VoiceIcon';
import { callStore, callThreadFor, endCall, interruptCall, muteCall, retryCall, startCall } from '../../src/platform/voiceCall';
import { callNotices, callWaiting } from '../../src/core/voice/callNotice';
import { computerHears } from '../../src/core/voice/speechRoute';
import { currentPackState, currentRoute, loadVoice, micPermission, needsSetup, refreshComputerVoice, speaker, voiceStore } from '../../src/platform/voice';
import { PackStatus, pct, useVoiceModel, useVoiceSetup } from '../../src/ui/voice/VoiceSetup';
import { BotFace, faceColourOf } from '../../src/ui/BotFace';
import { useApp, useWords } from '../../src/ui/hooks';
import { AppText, Button, Header, KeyboardFrame, Screen } from '../../src/ui/kit';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';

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
  const { t } = useWords();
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
      // LABIB: in the bot's voice conversation (wave 4), made now when it has none
      const thread = alive ? await callThreadFor(id) : null;
      if (alive) await startCall(id, thread);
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
  const waiting = callWaiting({ error: s.error, downloading });
  const notices = callNotices({ error: s.error, phase: s.phase, where: s.where, downloading, percent, fallback: s.fallback });
  const phase = waiting ? t('voice.phase.starting') : phaseWord;
  const where = s.where.hear && s.where.speak
    ? s.where.hear === s.where.speak ? t(s.where.hear === 'phone' ? 'voice.where.phone' : 'voice.where.computer')
      : t('voice.where.mixed', { hear: t(`voice.place.${s.where.hear}` as never), speak: t(`voice.place.${s.where.speak}` as never) })
    : '';
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.3] });
  // the face's own colour: the ring and the canvas's sketches
  const tint = useMemo(() => (bot ? faceColourOf(bot) : c.accent), [bot, c.accent]);
  const caption = s.phase === 'speaking' ? s.said : s.heard;
  // LABIB: the call's thread when it is the bot's voice conversation (wave 4)
  const conversation = useApp((m) => (s.threadId && m.data.threads.some((x) => x.id === s.threadId && x.voice) ? s.threadId : null));

  return (
    <Screen edges={['top', 'bottom']}>
      {setup.sheet}
      {/* LABIB: what was said in this and earlier calls: the voice conversation, in the chat screen (wave 4) */}
      <Header
        back title={name} subtitle={t('voice.call')}
        trailing={conversation ? (
          <Button size="sm" variant="ghost" label={t('voice.conversation')} accessibilityLabel={t('voice.conversation.hint', { name })} onPress={() => router.push({ pathname: '/bot/[id]', params: { id: id!, thread: conversation } })} />
        ) : undefined}
      />
      <View style={styles.top}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={s.phase === 'speaking' ? t('voice.interrupt') : name}
          onPress={() => { if (s.phase === 'speaking' || s.phase === 'thinking') interruptCall(); }}
          style={styles.orbWrap}
        >
          <Animated.View style={[styles.ring, { transform: [{ scale }], borderColor: tint, opacity: s.muted ? 0.3 : s.phase === 'speaking' ? 1 : 0.75 }]} />
          {bot ? <BotFace bot={bot} size={78} activity={{ turn: s.phase === 'thinking' ? 'thinking' : s.phase === 'speaking' ? 'writing' : null, waiting: false }} /> : null}
        </Pressable>
        <AppText weight="semibold" style={{ textAlign: 'center' }}>{phase}</AppText>
        {where ? <AppText size="note" tone="faint" style={{ textAlign: 'center' }}>{where}</AppText> : null}
        {/* what you said, or the sentence being read (two lines; the last of it) */}
        <View style={styles.caption}>
          {caption ? <AppText auto numberOfLines={2} tone={s.phase === 'speaking' ? 'accent' : 'muted'} style={{ textAlign: 'center' }}>{caption}</AppText>
            : s.phase === 'speaking' ? <AppText size="small" tone="faint" style={{ textAlign: 'center' }}>{t('voice.interrupt')}</AppText> : null}
        </View>

        {notices.map((n) => (
          <View key={n.key} style={styles.notice}>
            <AppText size="small" tone={n.tone} auto>{t(n.words.key as never, n.words.params)}</AppText>
            {/* the computer's own line (its cloud voice's name and what went wrong), in the computer's language */}
            {n.detail ? <AppText size="note" tone="faint" auto>{n.detail}</AppText> : null}
            {/* the download's progress, a whole line (in the row of buttons its words got no width and pushed the canvas off the screen) */}
            {n.progress ? <PackStatus compact onStart={() => router.push('/voice-settings')} /> : null}
            {/* small buttons in a row: the canvas under them keeps its room */}
            {n.actions.length ? (
              <View style={styles.noticeActions}>
                {n.actions.map((a) => {
                  switch (a) {
                    case 'open-settings': return <Button key={a} size="sm" variant="ghost" label={t('voice.openSettings')} onPress={() => { void Linking.openSettings(); }} />;
                    case 'download': return <Button key={a} size="sm" label={t('voice.err.download')} onPress={() => router.push('/voice-settings')} />;
                    case 'download-them': return <Button key={a} size="sm" variant="ghost" label={t('voice.fallback.download')} onPress={() => router.push('/voice-settings')} />;
                    case 'retry': return <Button key={a} size="sm" variant="secondary" label={t('voice.retry')} onPress={retryCall} />;
                  }
                })}
              </View>
            ) : null}
          </View>
        ))}
      </View>

      {/* the canvas: what the bot builds while you talk, then what waits on you; a form's field stays above the keyboard */}
      <KeyboardFrame>
        {bot ? <CallCanvas bot={bot} threadId={s.threadId} tint={tint} /> : <View style={{ flex: 1 }} />}

        {/* `Screen` sets the direction, so a plain row already starts on the reading side in Arabic */}
        <View style={styles.controls}>
          <Pressable accessibilityRole="button" accessibilityLabel={s.muted ? t('voice.unmute') : t('voice.mute')} accessibilityState={{ selected: s.muted }} onPress={() => muteCall(!s.muted)} style={[styles.round, { backgroundColor: s.muted ? c.fg : c.raised }]}>
            <VoiceIcon name={s.muted ? 'mic-off' : 'mic'} size={26} color={s.muted ? c.bg : c.fg} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('voice.end')} onPress={() => { endCall(); router.back(); }} style={[styles.round, { backgroundColor: c.danger }]}>
            <VoiceIcon name="phone-off" size={26} color="#fff" />
          </Pressable>
        </View>
      </KeyboardFrame>
    </Screen>
  );
}

const useStyles = makeStyles(({ c }) => ({
  top: { paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border },
  orbWrap: { alignSelf: 'center', width: 124, height: 124, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 100, height: 100, borderRadius: 50, borderWidth: 3 },
  caption: { minHeight: 44, justifyContent: 'center', paddingBottom: space.sm },
  notice: { backgroundColor: c.raised, borderRadius: radius.card, padding: space.md, gap: space.sm, marginBottom: space.sm },
  noticeActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: space.xxl, paddingVertical: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
  round: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
}));
