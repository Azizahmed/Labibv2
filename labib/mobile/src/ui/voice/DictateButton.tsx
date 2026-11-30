/**
 * Dictation in the chat's composer: the mic beside Send. A tap listens (on this phone, or through the computer while
 * the phone's speech model isn't downloaded), the words fill the draft as they are heard, a second tap stops and
 * leaves them there to edit or send. The first time, it offers to download the phone's own voice (ui/voice/VoiceSetup.tsx).
 */
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable } from 'react-native';
import { computerHears } from '../../core/voice/speechRoute';
import { useRouter } from 'expo-router';
import { currentPackState, currentRoute, loadVoice, micPermission, needsSetup, refreshComputerVoice, startDictation, voiceStore } from '../../platform/voice';
import { useWords } from '../hooks';
import { makeStyles, useTheme } from '../theme';
import { VoiceIcon } from './VoiceIcon';
import { pct, useVoiceSetup } from './VoiceSetup';

type Stop = Awaited<ReturnType<typeof startDictation>>;

export function DictateButton({ text, setText }: { text: string; setText: (t: string) => void }) {
  const { c } = useTheme();
  const styles = useStyles();
  const { t } = useWords();
  const [state, setState] = useState<'idle' | 'listening' | 'finishing'>('idle');
  const [level, setLevel] = useState(0);
  const session = useRef<Stop | null>(null);
  const base = useRef('');
  const setup = useVoiceSetup();
  const router = useRouter();

  useEffect(() => () => session.current?.cancel(), []);

  const join = (words: string) => [base.current.trim(), words.trim()].filter(Boolean).join(' ');

  const start = async () => {
    await loadVoice();
    if (!currentRoute().hear) await refreshComputerVoice();
    // the first time: offer the phone's own voice (dictation goes on through the computer meanwhile, when it hears)
    if (needsSetup()) {
      const choice = await setup.ask({ canComputer: computerHears(voiceStore.get().computer) });
      if (choice === 'later' && !currentRoute().hear) return;
    }
    if (!currentRoute().hear) {
      // the phone's voice is on its way (or waits for Wi-Fi): say so, with where to follow it
      if (voiceStore.get().consent?.choice === 'download') {
        const p = currentPackState();
        Alert.alert(t('dictation.start'), t('dictation.waiting', { percent: pct(p.total ? p.have / p.total : 0) }), [
          { text: t('common.close'), style: 'cancel' },
          { text: t('vs.title'), onPress: () => router.push('/voice-settings') },
        ]);
      } else Alert.alert(t('dictation.start'), t('voice.err.not-ready'));
      return;
    }
    let perm = await micPermission(false);
    if (perm !== 'granted') {
      const go = await new Promise<boolean>((resolve) => Alert.alert(t('voice.mic.title'), t('voice.mic.body'), [
        { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('voice.mic.go'), onPress: () => resolve(true) },
      ], { cancelable: true, onDismiss: () => resolve(false) }));
      if (!go) return;
      perm = await micPermission(true);
    }
    if (perm !== 'granted') { Alert.alert(t('dictation.start'), t(perm === 'blocked' ? 'voice.err.mic-blocked' : 'voice.err.mic-denied')); return; }
    base.current = text;
    try {
      session.current = await startDictation((d) => { setText(join(d.text)); setLevel(d.level); });
      setState('listening');
    } catch (e) {
      Alert.alert(t('dictation.start'), t((e as { code?: string }).code === 'vad' ? 'voice.err.vad' : 'dictation.failed'));
    }
  };

  const stop = async () => {
    const s = session.current;
    session.current = null;
    if (!s) return;
    setState('finishing');
    try {
      const words = await s.stop();
      setText(join(words));
    } catch {
      Alert.alert(t('dictation.start'), t('dictation.failed'));
    }
    setState('idle');
    setLevel(0);
  };

  const listening = state === 'listening';
  return (
    <>
    {setup.sheet}
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={listening ? t('dictation.stop') : t('dictation.start')}
      accessibilityHint={listening ? t('dictation.listening') : undefined}
      onPress={() => { if (state === 'idle') void start(); else if (listening) void stop(); }}
      style={[styles.mic, { backgroundColor: listening ? c.accent : c.raised, transform: [{ scale: listening ? 1 + level * 0.25 : 1 }] }]}
    >
      {state === 'finishing' ? <ActivityIndicator color={c.fg} /> : <VoiceIcon name="mic" size={20} color={listening ? c.onAccent : c.fg} />}
    </Pressable>
    </>
  );
}

const useStyles = makeStyles(({ c }) => ({
  mic: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
}));
