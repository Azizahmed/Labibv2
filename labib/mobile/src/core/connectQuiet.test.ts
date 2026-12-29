import { describe, expect, test } from 'vitest';
import { CONNECT_QUIET_MS, isConnectingPhase, isTroublePhase, shouldDimRoster, shouldShowConnStrip } from './connectQuiet';
import type { Conn } from './conn';

describe('quiet connecting on the phone', () => {
  test('uses the same 30 s quiet window as desktop', () => {
    expect(CONNECT_QUIET_MS).toBe(30_000);
  });

  test('stays quiet while finding, connecting, or reconnecting when a saved copy is already on screen', () => {
    const phases: Conn[] = [
      { phase: 'finding' },
      { phase: 'connecting', route: 'cloud' },
      { phase: 'reconnecting', route: 'cloud' },
    ];
    for (const c of phases) {
      expect(isConnectingPhase(c.phase)).toBe(true);
      expect(shouldShowConnStrip(c, { hasCached: true, late: false })).toBe(false);
      expect(shouldDimRoster(c, { hasCached: true, late: false })).toBe(false);
      // once the wait passes CONNECT_QUIET_MS, the strip calmly appears
      expect(shouldShowConnStrip(c, { hasCached: true, late: true })).toBe(true);
      expect(shouldDimRoster(c, { hasCached: true, late: true })).toBe(true);
      // when nothing is cached yet (fresh pair), show immediately
      expect(shouldShowConnStrip(c, { hasCached: false, late: false })).toBe(true);
      expect(shouldDimRoster(c, { hasCached: false, late: false })).toBe(true);
    }
  });

  test('always shows real trouble immediately (offline, unauthorized, incompatible)', () => {
    const troubles: Conn[] = [
      { phase: 'offline', code: 'unreachable' },
      { phase: 'unauthorized' },
      { phase: 'incompatible', update: 'client' },
    ];
    for (const c of troubles) {
      expect(isTroublePhase(c.phase)).toBe(true);
      expect(shouldShowConnStrip(c, { hasCached: true, late: false })).toBe(true);
      expect(shouldDimRoster(c, { hasCached: true, late: false })).toBe(true);
    }
  });

  test('never shows or dims when connected or unpaired', () => {
    const calm: Conn[] = [
      { phase: 'none' },
      { phase: 'connected', route: 'cloud', protocolVersion: 3 },
    ];
    for (const c of calm) {
      expect(shouldShowConnStrip(c, { hasCached: false, late: true })).toBe(false);
      expect(shouldDimRoster(c, { hasCached: false, late: true })).toBe(false);
    }
  });
});
