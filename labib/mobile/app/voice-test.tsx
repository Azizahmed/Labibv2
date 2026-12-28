/**
 * Debug builds only: the phone's speech checked on a phone (or an emulator, which has no voice to hear). Opened with
 * `adb shell am start -d labib://voice-test` (`?run=1` runs it at once). It hears the test WAVs in
 * `<files>/voice-test/` (en.wav, ar.wav: `run-as sa.labib.app` copies them there; scripts/voice-test.sh) with the speech
 * model, and prints every result and its time to the screen and to logcat (`[voice-test]`). `?mic=<name>` makes
 * `<files>/voice-test/<name>.wav` the microphone (`real`: the microphone again); `&call=<bot id>` then opens a call.
 */
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { devScreensAllowed } from '../src/core/devOnly';
import { PHONE_HEARING, hearingLanguage } from '../src/core/voice/phoneModels';
import { engineInfo, loadVoice, models, native, setDebugWav, voiceStore } from '../src/platform/voice';
import { AppText, Button, Header, Screen } from '../src/ui/kit';
import { space } from '../src/ui/theme';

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
    say(`voice ${JSON.stringify(v)} stt=${models.state(PHONE_HEARING).phase}`);
    const dir = `${engineInfo.modelsRoot}/../voice-test`;
    const model = { dir: models.dir(PHONE_HEARING), language: hearingLanguage(v) };
    try {
      const t0 = Date.now();
      const w = await native.warmStt(model);
      say(`stt load ${w.ms} ms (${Date.now() - t0} ms round trip)`);
    } catch (e) { say(`stt load failed: ${String(e)}`); }
    for (const l of ['en', 'ar']) {
      try {
        const r = await native.transcribeWav({ ...model, path: `${dir}/${l}.wav` });
        say(`stt ${l} ${Math.round(r.ms)} ms for ${Math.round(r.audioMs)} ms of audio (x${(r.audioMs / r.ms).toFixed(1)} real time): ${r.text}`);
      } catch (e) { say(`stt ${l} failed: ${String(e)}`); }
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
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: space.lg, gap: space.sm }}>
        <Button label="Run" onPress={() => { setLines([]); void go(); }} />
        <Button variant="secondary" label="Use voice-test/en.wav as the microphone" onPress={() => { setDebugWav(`${engineInfo?.modelsRoot}/../voice-test/en.wav`); say('mic: en.wav'); }} />
        <Button variant="secondary" label="Use voice-test/ar.wav as the microphone" onPress={() => { setDebugWav(`${engineInfo?.modelsRoot}/../voice-test/ar.wav`); say('mic: ar.wav'); }} />
        <Button variant="secondary" label="Use the real microphone" onPress={() => { setDebugWav(null); say('mic: real'); }} />
        {lines.map((l, i) => <AppText key={i} size="small" auto selectable>{l}</AppText>)}
      </ScrollView>
    </Screen>
  );
}
