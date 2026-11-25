import { describe, expect, it } from 'vitest';
import { VmUnavailableError } from './backend';
import { KEY_PREFIX, UNAVAILABLE_TEXTS, describeUnavailable, unavailableText } from './unavailable';
import type { UnavailableKind } from './types';

// every kind labib-vmd can report (Rust: Unavailable::kind; the Rust test pins the same list)
const REPORTED: UnavailableKind[] = ['no_kvm', 'kvm_denied', 'missing_tool', 'not_this_platform', 'macos_too_old', 'virtualization_unsupported', 'not_entitled', 'windows_home', 'hyperv_off', 'hyperv_denied'];

describe('unavailable texts', () => {
  it('has an English and an Arabic sentence and a key for every kind labib-vmd reports', () => {
    for (const kind of REPORTED) {
      const t = describeUnavailable(kind);
      expect(t.key).toBe(`${KEY_PREFIX}${kind}`);
      expect(t.en.length).toBeGreaterThan(20);
      expect(t.ar).toMatch(/[؀-ۿ]/);
      expect(t.en).not.toMatch(/[؀-ۿ]/);
    }
  });

  it('says "use the cloud computer" exactly when nothing local fixes it', () => {
    const cloud = REPORTED.filter((k) => describeUnavailable(k).cloudInstead);
    expect(cloud).toEqual(['not_this_platform', 'macos_too_old', 'virtualization_unsupported', 'windows_home']);
    for (const k of cloud) {
      expect(unavailableText(k, 'en')).toMatch(/cloud computer/);
      expect(unavailableText(k, 'ar')).toMatch(/السحابي/);
    }
    // a fixable reason does not send the person away
    for (const k of ['hyperv_off', 'hyperv_denied', 'kvm_denied', 'missing_tool', 'not_entitled'] as const) expect(describeUnavailable(k).cloudInstead).toBe(false);
  });

  it('picks the language, and reads an unknown kind as the general one', () => {
    expect(unavailableText('windows_home', 'ar')).toBe(UNAVAILABLE_TEXTS.windows_home.ar);
    expect(unavailableText('windows_home', 'ar-SA')).toBe(UNAVAILABLE_TEXTS.windows_home.ar);
    expect(unavailableText('windows_home', 'en-US')).toBe(UNAVAILABLE_TEXTS.windows_home.en);
    expect(unavailableText('windows_home', 'fr')).toBe(UNAVAILABLE_TEXTS.windows_home.en);
    expect(unavailableText('windows_home')).toBe(UNAVAILABLE_TEXTS.windows_home.en);
    for (const odd of ['from_the_future', undefined, '', 'constructor', '__proto__']) {
      expect(describeUnavailable(odd).key).toBe(`${KEY_PREFIX}not_available`);
    }
  });

  it('is what VmUnavailableError carries, so the app can word the refusal and offer the cloud', () => {
    const home = new VmUnavailableError('Windows Home has no Hyper-V', 'windows_home');
    expect(home).toMatchObject({ kind: 'windows_home', textKey: 'computer.unavailable.windows_home', cloudInstead: true });
    const off = new VmUnavailableError('Hyper-V is off', 'hyperv_off');
    expect(off).toMatchObject({ textKey: 'computer.unavailable.hyperv_off', cloudInstead: false });
    // the status's own cloud_instead wins when labib-vmd says it
    expect(new VmUnavailableError('x', 'hyperv_off', true).cloudInstead).toBe(true);
    expect(new VmUnavailableError('x', 'not_set_up').textKey).toBe('computer.unavailable.not_set_up');
  });
});
