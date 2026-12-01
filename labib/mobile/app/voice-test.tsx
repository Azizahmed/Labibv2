/**
 * Debug builds only: the phone's speech checked on a phone (or an emulator, which has no voice to hear). Opened with
 * `adb shell am start -d labib://voice-test` (`?run=1` runs it at once). It hears the test WAVs in
 * `<files>/voice-test/` (en.wav, ar.wav: `run-as sa.labib.app` copies them there; scripts/voice-test.sh) with the speech
 * model picked, reads an Arabic sentence with the voice picked, saves that reading next to them and plays it, and
 * prints every result and its time to the screen and to logcat (`[voice-test]`). `?mic=<name>` makes
 * `<files>/voice-test/<name>.wav` the microphone (`real`: the microphone again); `&call=<bot id>` then opens a call.
 */
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { VOICE_STT_ENGINES, voiceTtsVoice } from '@appubot/protocol';
import { nabraInput, nabraPhonemes, phonemePieces } from '../src/core/voice/shared';
import { devScreensAllowed } from '../src/core/devOnly';
import { hearingLanguage } from '../src/core/voice/phoneModels';
import { engineInfo, loadVoice, models, native, readHere, setDebugWav, voiceStore } from '../src/platform/voice';
import { AppText, Button, Header, Screen } from '../src/ui/kit';
import { space } from '../src/ui/theme';

const TEST_SENTENCE = 'مرحبا! كيف حالك اليوم؟ أنا لبيب، وأقدر أساعدك في شغلك.';
/** read with the voice for each language, then heard back by the speech model (Kokoro for English once downloaded) */
const ROUND_TRIP = {
  en: 'Good morning! I booked your meeting with the design team for 3 PM on Tuesday.',
  ar: 'صباح الخير! حجزت لك اجتماعًا مع فريق التصميم يوم الثلاثاء الساعة الثالثة.',
} as const;

/** Release builds have no voice test: the link lands on the app's start (core/devOnly.ts). */
export default function VoiceTestRoute() {
  return devScreensAllowed({ dev: __DEV__, nativeDebug: engineInfo?.debug }) ? <VoiceTest /> : <Redirect href="/" />;
}

function VoiceTest() {
  const { run, mic, call } = useLocalSearchParams<{ run?: string; mic?: string; call?: string }>();
  const router = useRouter();
  const [lines, setLines] = useState<string[]>([]);
  const say = (s: string) => { console.log(`[voice-test] ${s}`); setLines((l) => [...l, s]); };

  const go = async () => {
    if (!native || !engineInfo?.debug) { say('not a debug build with the voice module'); return; }
    await loadVoice(true);
    const v = voiceStore.get().voice;
    say(`info ${JSON.stringify(engineInfo)}`);
    say(`voice ${JSON.stringify(v)} stt=${models.state(v.sttModel).phase} tts=${models.state(v.ttsModel).phase}`);
    const dir = `${engineInfo.modelsRoot}/../voice-test`;
    const { engine, leadMs } = VOICE_STT_ENGINES[v.sttModel];
    try {
      const t0 = Date.now();
      const w = await native.warmStt({ engine, dir: models.dir(v.sttModel), language: hearingLanguage(v) });
      say(`stt load ${w.ms} ms (${Date.now() - t0} ms round trip)`);
    } catch (e) { say(`stt load failed: ${String(e)}`); }
    for (const l of ['en', 'ar']) {
      try {
        const r = await native.transcribeWav({ engine, dir: models.dir(v.sttModel), language: hearingLanguage(v), path: `${dir}/${l}.wav`, ...(leadMs ? { leadMs } : {}) });
        say(`stt ${l} ${Math.round(r.ms)} ms for ${Math.round(r.audioMs)} ms of audio (x${(r.audioMs / r.ms).toFixed(1)} real time): ${r.text}`);
      } catch (e) { say(`stt ${l} failed: ${String(e)}`); }
    }
    const t = voiceTtsVoice(v.ttsModel, v.voice);
    try {
      const t0 = Date.now();
      const w = await native.warmTts({ engine: t.engine, dir: models.dir(v.ttsModel), ...(t.variant ? { variant: t.variant } : {}) });
      say(`tts load ${w.ms} ms (${Date.now() - t0} ms), ${w.sampleRate} Hz`);
      const p0 = Date.now();
      const sentences = await native.phonemize({ dataDir: `${models.dir(v.ttsModel)}/piper-phonemize`, text: nabraInput(TEST_SENTENCE), voice: 'ar' });
      const pieces = phonemePieces(nabraPhonemes(sentences));
      say(`phonemes ${Date.now() - p0} ms: ${pieces.join(' | ')}`);
      const clip = await native.synthesize({ engine: t.engine, dir: models.dir(v.ttsModel), ...(t.variant ? { variant: t.variant } : {}), speakerId: t.speakerId, phonemes: pieces });
      say(`tts ${Math.round(clip.ms ?? 0)} ms for ${clip.durationMs} ms of speech (x${(clip.durationMs / (clip.ms || 1)).toFixed(1)} real time)`);
      await native.saveClip(clip.clip, `${dir}/nabra-phone.wav`);
      say(`saved ${dir}/nabra-phone.wav`);
      native.play(clip.clip);
    } catch (e) { say(`tts failed: ${String(e)}`); }
    // each language read as a call reads it (its own voice: Kokoro for English once it's here), then heard back
    for (const [l, text] of [['en', ROUND_TRIP.en], ['ar', ROUND_TRIP.ar]] as const) {
      try {
        const t0 = Date.now();
        const clip = await readHere(text, l);
        const ms = Date.now() - t0;
        const path = `${dir}/read-${l}.wav`;
        await native.saveClip(clip.clip, path);
        const r = await native.transcribeWav({ engine, dir: models.dir(v.sttModel), language: hearingLanguage(v), path, ...(leadMs ? { leadMs } : {}) });
        native.dropClip(clip.clip);
        say(`read ${l} in ${ms} ms for ${clip.durationMs} ms of speech (x${(clip.durationMs / (ms || 1)).toFixed(1)} real time), heard back: ${r.text}`);
      } catch (e) { say(`read ${l} failed: ${String(e)}`); }
    }
    say('done');
  };

  useEffect(() => { if (run) void go(); }, [run]);
  useEffect(() => {
    if (!mic) return;
    setDebugWav(mic === 'real' ? null : `${engineInfo?.modelsRoot}/../voice-test/${mic}.wav`);
    say(`mic: ${mic}`);
    if (call) router.replace(`/voice/${call}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mic, call]);

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title="Voice test" />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm }}>
        <Button label="Run" onPress={() => { setLines([]); void go(); }} />
        <Button variant="secondary" label="Use voice-test/en.wav as the microphone" onPress={() => { setDebugWav(`${engineInfo?.modelsRoot}/../voice-test/en.wav`); say('mic: en.wav'); }} />
        <Button variant="secondary" label="Use voice-test/ar.wav as the microphone" onPress={() => { setDebugWav(`${engineInfo?.modelsRoot}/../voice-test/ar.wav`); say('mic: ar.wav'); }} />
        <Button variant="secondary" label="Use the real microphone" onPress={() => { setDebugWav(null); say('mic: real'); }} />
        {lines.map((l, i) => <AppText key={i} size="small" auto selectable>{l}</AppText>)}
      </ScrollView>
    </Screen>
  );
}
