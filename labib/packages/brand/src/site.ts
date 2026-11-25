/**
 * Where Labib lives on the internet. One place for every address, so moving from the trial domain
 * (labib.azoz.cloud) to the launch domain is a change to `SITE_ROOT` only (docs/PLAN.md, phase 10).
 */
export const SITE_ROOT = 'labib.azoz.cloud';

export const SITE = {
  /** the website: downloads, pricing, legal pages */
  web: `https://${SITE_ROOT}`,
  /** the thin backend: accounts, billing (EdfaPay), cloud computers, pairing (docs/PLAN.md, phase 5) */
  api: `https://api.${SITE_ROOT}`,
  /** the relay between devices and computers; it carries end-to-end encrypted traffic it cannot read */
  relay: `wss://relay.${SITE_ROOT}`,
} as const;

/** The desktop app's identity (TRADEMARKS.md of AppuBot: a build that isn't theirs needs its own). */
export const APP = {
  name: 'Labib',
  nameAr: 'لبيب',
  appId: 'sa.labib.desktop',
  scheme: 'labib',
} as const;
