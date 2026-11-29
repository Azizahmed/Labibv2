/**
 * A debug APK that runs on its own: with LABIB_BUNDLE_DEBUG=1 at prebuild, the debug variant carries its JS bundle
 * (`debuggableVariants = []`), so it installs and starts without Metro, and still is a debug build (the voice test
 * paths, `run-as`). Without the variable the debug build loads its JS from Metro as usual. scripts/build-android.sh
 * sets it.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

module.exports = function withBundledDebug(config) {
  if (process.env.LABIB_BUNDLE_DEBUG !== '1') return config;
  return withAppBuildGradle(config, (c) => {
    if (!c.modResults.contents.includes('debuggableVariants = []')) {
      c.modResults.contents = c.modResults.contents.replace(
        /\/\/ debuggableVariants = \["liteDebug", "prodDebug"\]/,
        '// debuggableVariants = ["liteDebug", "prodDebug"]\n    debuggableVariants = []',
      );
    }
    return c;
  });
};
