import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const { signRelease } = createRequire(import.meta.url)('../../plugins/withReleaseSigning.js') as { signRelease: (gradle: string) => string };

/** the part of Expo's template that signs (android/app/build.gradle) */
const TEMPLATE = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            signingConfig signingConfigs.debug
            minifyEnabled enableMinifyInReleaseBuilds
        }
    }
}
`;

describe('the APK people download is signed with Labib’s own key', () => {
  it('the release build takes the private key, the debug build keeps the template’s', () => {
    const out = signRelease(TEMPLATE);
    expect(out.slice(out.indexOf('buildTypes'))).toMatch(/debug \{\s+signingConfig signingConfigs\.debug\s+\}\s+release \{[^}]*signingConfig signingConfigs\.release/);
    expect(out).toContain("System.getenv('LABIB_ANDROID_KEYSTORE')");
    expect(signRelease(out)).toBe(out);
  });

  it('refuses a template it doesn’t know rather than keep the public key', () => {
    expect(() => signRelease(TEMPLATE.replace('signingConfig signingConfigs.debug\n            minify', 'minify'))).toThrow(/public key/);
    expect(() => signRelease('android {}')).toThrow(/public key/);
  });
});
