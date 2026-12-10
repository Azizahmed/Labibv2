/**
 * No espeak-ng (GPL-3.0) in the phone app: the owner's decision, 2026-12-01 (Jadawel 1171 #37). These checks fail if it
 * comes back through the native module, its build, the build script, the JS bridge or the voice the phone downloads.
 * modules/labib-voice/android/build.gradle's `checkNoEspeak` checks the JNI libraries themselves at build time.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, test } from 'vitest';
import { defaultPhoneVoice, phoneModel, type PhoneEngine } from './phoneModels';
import { phonePack } from './phonePack';
import { VOICE_OFFER_BEFORE as BEFORE } from '@appubot/protocol'; // the models people picked from before the offer (items 76, 77), still in the code

const MOBILE = join(__dirname, '..', '..', '..');
const ANDROID = join(MOBILE, 'modules', 'labib-voice', 'android');
const read = (...p: string[]) => readFileSync(join(MOBILE, ...p), 'utf8');

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === 'libs' || n === 'build' || n === 'node_modules') return [];
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

describe('no espeak-ng in the phone app (#37)', () => {
  test('the native module has no phonemizer: no piper-phonemize source, class, library or call', () => {
    // build.gradle names espeak-ng's functions to look for them; it has its own test below
    const sources = files(ANDROID).filter((f) => /\.(kt|java|gradle|pro|cpp|h|txt)$/.test(f) && !f.endsWith('build.gradle'));
    expect(sources.length).toBeGreaterThan(5);
    const bad = sources.filter((f) => /piper\.phonemize|PiperPhonemize|piperPhonemize|libpiper|espeak_|Phonemes\.get|"phonemize"/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(MOBILE, f));
    expect(bad).toEqual([]);
    expect(existsSync(join(ANDROID, 'src', 'phonemizer'))).toBe(false);
  });

  test('the module downloads only sherpa-onnx, and its build fails on a library with espeak-ng in it', () => {
    const gradle = read('modules', 'labib-voice', 'android', 'build.gradle');
    expect([...gradle.matchAll(/url: '([^']+)'/g)].map((m) => m[1])).toEqual(['https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.0/sherpa-onnx-2.0.0.aar']);
    expect(gradle).not.toMatch(/piper-phonemize-|PHONEMIZER|labibVoicePhonemizer/);
    expect(gradle).toContain("tasks.register('checkNoEspeak')");
    expect(gradle).toContain("dependsOn checkNoEspeak");
    for (const sym of ['espeak_Initialize', 'espeak_ng_Initialize', 'espeak_TextToPhonemes']) expect(gradle).toContain(`'${sym}'`);
  });

  test('the build script has no switch to put it back', () => {
    const script = read('scripts', 'build-android.sh');
    expect(script).not.toMatch(/PHONEMIZER/);
  });

  test('the JS bridge has no phonemize, and the app never asks for it', () => {
    expect(read('modules', 'labib-voice', 'index.ts')).not.toMatch(/phonemize\(|phonemizer:/);
    expect(read('src', 'platform', 'voice.ts')).not.toMatch(/\.phonemize\(|piper-phonemize/);
    expect(read('app', 'voice-test.tsx')).not.toMatch(/\.phonemize\(/);
  });

  test('Nabra Saudi reads through the computer, so its espeak-ng data never downloads to the phone', () => {
    const engine: PhoneEngine = { available: true, memoryBytes: 6e9, offer: BEFORE };
    expect(phoneModel('nabra-saudi', engine).unavailable).toBe('computer-reads');
    expect(phoneModel('nabra-saudi-7m', engine).unavailable).toBe('computer-reads');
    expect(phonePack(defaultPhoneVoice(BEFORE), engine).map((x) => x.id)).toEqual(['nemotron-3.5-asr']);
  });
});
