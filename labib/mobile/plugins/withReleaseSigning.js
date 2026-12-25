/**
 * Signs the release APK with Labib's own private key. Expo's template signs it with a key that is public (it comes with
 * the template), so anyone could make an APK that installs over Labib. The key and its password stay outside the
 * repository: LABIB_ANDROID_KEYSTORE and LABIB_ANDROID_KEYSTORE_PASSWORD_FILE are the full paths of the two files
 * (scripts/build-android.sh sets them). Without them a release build stops instead of using the public key.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const CONFIG = `    signingConfigs {
        release {
            def key = System.getenv('LABIB_ANDROID_KEYSTORE')
            def secret = System.getenv('LABIB_ANDROID_KEYSTORE_PASSWORD_FILE')
            if (key && secret) {
                storeFile file(key)
                storePassword file(secret).text.trim()
                keyAlias 'labib'
                keyPassword file(secret).text.trim()
            }
        }
`;

/** the app's build.gradle with the release build signed by Labib's key; throws when the template isn't the one it knows */
function signRelease(gradle) {
  if (gradle.includes('LABIB_ANDROID_KEYSTORE')) return gradle;
  const withKey = gradle.replace(/^ {4}signingConfigs \{\r?\n/m, () => CONFIG);
  const out = withKey.replace(/(\n {8}release \{(?:(?!\n {8}\})[\s\S])*?signingConfig )signingConfigs\.debug/, '$1signingConfigs.release');
  if (withKey === gradle || out === withKey) throw new Error('withReleaseSigning: the template of build.gradle changed; the release build would keep the public key');
  return out;
}

module.exports = (config) => withAppBuildGradle(config, (c) => {
  c.modResults.contents = signRelease(c.modResults.contents);
  return c;
});
module.exports.signRelease = signRelease;
