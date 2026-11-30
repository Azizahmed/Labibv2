/**
 * @labib/hibernate: resting when idle. After `settings.rest.afterMinutes` (two hours by default) with nothing going on,
 * Labib quits Electron and leaves labib-sleeper (labib/vmd/crates/labib-sleeper, a few MB), which starts Labib again when
 * a routine is due, a device connects, a Telegram message or a phone on Labib Connect arrives, or the tray icon is
 * clicked. The Electron glue is `@labib/hibernate/electron`; this entry is what tests and the wiring use without Electron.
 */
export { IdleDetector, type IdleOptions } from './idle';
export { ACTIVE_EVENTS, Activity, RECENT_MS, RESTLESS_MS, activity, coreBusy, type RestCore } from './signals';
export { PASS_LEAD_MS, PLAN_VERSION, ROUTINE_LEAD_MS, TELEGRAM_API, buildWakePlan, gatherWake, relayUrlOf, type PlanPlaces, type WakeInput, type WakePlan } from './plan';
export { SLEEPER_NAME, launchOf, locateSleeper, portFree, prepareSleeper, restPlaces, sleeperCandidates, sleeperEnv, startSleeper, stepAside, writePrivate, type RestPlaces, type StepAside } from './sleeper';
