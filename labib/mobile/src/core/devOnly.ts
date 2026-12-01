/**
 * Screens for developers only (app/voice-test.tsx): there in a development or debug build, gone from a release build,
 * where a `labib://voice-test` link lands on the app's start instead. `nativeDebug` is the native module's own
 * BuildConfig.DEBUG (a debug APK that carries its JS bundle is still a debug build).
 */
export function devScreensAllowed(o: { dev: boolean; nativeDebug?: boolean | null }): boolean {
  return o.dev || o.nativeDebug === true;
}
