import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { devScreensAllowed } from './devOnly';

const APP = join(__dirname, '..', '..', 'app');

describe('the voice test screen is for developers only', () => {
  test('there in development or a debug build, never in a release build', () => {
    expect(devScreensAllowed({ dev: true })).toBe(true);
    expect(devScreensAllowed({ dev: false, nativeDebug: true })).toBe(true);
    expect(devScreensAllowed({ dev: false, nativeDebug: false })).toBe(false);
    expect(devScreensAllowed({ dev: false, nativeDebug: null })).toBe(false);
    expect(devScreensAllowed({ dev: false })).toBe(false);
  });

  test('its route sends a release build to the start, and only a debug build links to it', () => {
    const route = readFileSync(join(APP, 'voice-test.tsx'), 'utf8');
    expect(route).toMatch(/export default function VoiceTestRoute\(\) \{\n\s+return devScreensAllowed\(\{ dev: __DEV__, nativeDebug: engineInfo\?\.debug \}\) \? <VoiceTest \/> : <Redirect href="\/" \/>;/);
    expect(route).not.toMatch(/export default function VoiceTest\(\)/);
    const settings = readFileSync(join(APP, 'voice-settings.tsx'), 'utf8');
    const link = settings.indexOf("router.push('/voice-test')");
    expect(link).toBeGreaterThan(0);
    expect(settings.slice(link - 200, link)).toContain('devScreensAllowed({ dev: __DEV__, nativeDebug: engineInfo?.debug }) ? (');
  });
});
