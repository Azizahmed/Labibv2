/**
 * Where Labib lives on the internet. One place for every address. The backend and the relay run on CranL under
 * Labib's own domain (`SITE_ROOT`); the website stays on the trial domain until it moves there too (docs/PLAN.md,
 * phase 10). The app's copies of these addresses are written by labib/scripts/rebrand.mjs (`API_HOST`, `RELAY_HOST`).
 */
export const SITE_ROOT = 'labib.bot';
/** the trial domain, still the website's */
export const WEB_ROOT = 'labib.azoz.cloud';

export const SITE = {
  /** the website: downloads, pricing, legal pages */
  web: `https://${WEB_ROOT}`,
  /** the thin backend: accounts, billing (EdfaPay), cloud computers, pairing (docs/PLAN.md, phase 5) */
  api: `https://run.${SITE_ROOT}`,
  /** the relay between devices and computers; it carries end-to-end encrypted traffic it cannot read */
  relay: `wss://relay.${SITE_ROOT}`,
  /** where a person writes for help: support is email only (the owner's decision, 2026-12-01), no chat service */
  support: `support@${SITE_ROOT}`,
} as const;

/** The desktop app's identity (TRADEMARKS.md of AppuBot: a build that isn't theirs needs its own). */
export const APP = {
  name: 'Labib',
  nameAr: 'لبيب',
  appId: 'sa.labib.desktop',
  scheme: 'labib',
} as const;
