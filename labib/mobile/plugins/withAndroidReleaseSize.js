/**
 * Persists release APK size optimizations (arm64-v8a ABI filter + native .so / JS bundle compression + resource
 * shrinking) across `expo prebuild` regenerations of `android/`.
 */
const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

const GRADLE_PROPS = [
  ['reactNativeArchitectures', 'arm64-v8a'],
  ['expo.useLegacyPackaging', 'true'],
  ['android.enableBundleCompression', 'true'],
  ['android.enableShrinkResourcesInReleaseBuilds', 'true'],
];

const NDK_BLOCK = `        ndk {
            abiFilters(*(findProperty('reactNativeArchitectures') ?: 'arm64-v8a').split(',').collect { it.trim() }.findAll { it })
        }`;

module.exports = function withAndroidReleaseSize(config) {
  config = withGradleProperties(config, (c) => {
    for (const [key, value] of GRADLE_PROPS) {
      const existing = c.modResults.find((item) => item.type === 'property' && item.key === key);
      if (existing) existing.value = value;
      else c.modResults.push({ type: 'property', key, value });
    }
    return c;
  });

  return withAppBuildGradle(config, (c) => {
    if (!c.modResults.contents.includes('abiFilters(')) {
      c.modResults.contents = c.modResults.contents.replace(
        /(versionName\s+"[^"]+"[^\r\n]*\r?\n)/,
        `$1\n${NDK_BLOCK}\n`,
      );
    }
    return c;
  });
};
